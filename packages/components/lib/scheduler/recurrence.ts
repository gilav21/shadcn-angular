import { utcOf } from './civil';
import { formatRRule, parseRRule } from './rrule';
import type {
    ByDay,
    ExpandedOccurrence,
    ExpansionResult,
    RecurrenceOverride,
    RecurrenceSource,
    RRule,
    RRuleUntil,
    TimeWindow,
    ZonedParts,
} from './types';
import { assertTimeZone, daysInMonth, fromZoned, isDayStart, startOfDayAfter, weekdayOf, zonedParts } from './zoned';

const SECOND = 1000;
const DAY = 86_400_000;
const DEFAULT_MAX_OCCURRENCES = 5000;
/**
 * Periods walked per series in one call. Independent of the occurrence cap: a
 * rule that rarely or never matches (`BYMONTH=2;BYMONTHDAY=30` walked daily)
 * yields nothing, so only this stops it over a huge range.
 */
const MAX_PERIODS = 100_000;

/** The latest instant a `Date` can hold: the bound an open window or walk is clamped to. */
const MAX_INSTANT = 8.64e15;

interface CalendarDate {
    year: number;
    month: number;
    day: number;
}

/** Days since 1970-01-01 of a calendar date: local dates as plain integers. */
const dayNumber = ({ year, month, day }: CalendarDate): number => utcOf(year, month, day) / DAY;

function dateOf(dayNo: number): CalendarDate {
    // Arithmetic, not a Date: expansion calls this for every candidate day. The
    // civil-from-days algorithm (H. Hinnant), in 400-year eras starting 1 March.
    const shifted = dayNo + 719_468;
    const era = Math.floor(shifted / 146_097);
    const dayOfEra = shifted - era * 146_097;
    const yearOfEra = Math.floor((dayOfEra - Math.floor(dayOfEra / 1460) + Math.floor(dayOfEra / 36_524) - Math.floor(dayOfEra / 146_096)) / 365);
    const dayOfYear = dayOfEra - (365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100));
    const monthFromMarch = Math.floor((5 * dayOfYear + 2) / 153);
    const month = monthFromMarch < 10 ? monthFromMarch + 3 : monthFromMarch - 9;
    return { year: yearOfEra + era * 400 + (month <= 2 ? 1 : 0), month, day: dayOfYear - Math.floor((153 * monthFromMarch + 2) / 5) + 1 };
}

/** Everything one series' expansion needs, resolved once. */
interface Plan {
    rule: RRule;
    interval: number;
    zone: string;
    /** DTSTART instant and its wall-clock fields. */
    start: number;
    first: ZonedParts;
    /** Period 0: a day number (DAILY, WEEKLY: the week's first day), a month index (MONTHLY) or a year. */
    anchor: number;
    /** First period worth walking (periods wholly before the window are jumped). */
    skip: number;
    /** Instants at or after this are never yielded (window end, or just past UNTIL). */
    stop: number;
    /** Last local day number a period may start on. */
    lastDay: number;
}

/**
 * RFC 5545 fills a rule with no BYDAY/BYMONTHDAY from DTSTART: a YEARLY rule
 * repeats DTSTART's month and day, a MONTHLY one its day, a WEEKLY one its
 * weekday. Making that explicit lets one filter serve every frequency.
 *
 * @example withStartDefaults(parseRRule('FREQ=YEARLY'), zonedParts('2027-06-15T09:00:00Z', 'UTC')) // { freq: 'YEARLY', byMonth: [6], byMonthDay: [15] }
 */
export function withStartDefaults(rule: RRule, first: ZonedParts): RRule {
    if (rule.byDay || rule.byMonthDay) return rule;
    switch (rule.freq) {
        case 'YEARLY':
            return { ...rule, byMonth: rule.byMonth ?? [first.month], byMonthDay: [first.day] };
        case 'MONTHLY':
            return { ...rule, byMonthDay: [first.day] };
        case 'WEEKLY':
            return { ...rule, byDay: [{ weekday: weekdayOf(first.year, first.month, first.day) }] };
        default:
            return rule;
    }
}

/** The last instant UNTIL allows: a DATE includes its whole day; a local DATE-TIME is read in the zone. */
function untilInstant(until: RRuleUntil | undefined, zone: string): number {
    switch (until?.kind) {
        case 'utc':
            return until.epoch;
        case 'local':
            return fromZoned(until, zone);
        case 'date':
            return fromZoned({ year: until.year, month: until.month, day: until.day + 1 }, zone) - 1;
        default:
            return Infinity;
    }
}

function anchorOf(rule: RRule, first: ZonedParts): number {
    const firstDay = dayNumber(first);
    switch (rule.freq) {
        case 'DAILY':
            return firstDay;
        case 'WEEKLY':
            return firstDay - ((weekdayOf(first.year, first.month, first.day) - (rule.wkst ?? 1) + 7) % 7);
        case 'MONTHLY':
            return first.year * 12 + first.month - 1;
        default:
            return first.year;
    }
}

/** Index of the period containing a local day (may be fractional-floored below 0). */
function periodIndexOf(plan: Pick<Plan, 'rule' | 'anchor' | 'interval'>, dayNo: number): number {
    const date = dateOf(dayNo);
    switch (plan.rule.freq) {
        case 'DAILY':
            return Math.floor((dayNo - plan.anchor) / plan.interval);
        case 'WEEKLY':
            return Math.floor((dayNo - plan.anchor) / (7 * plan.interval));
        case 'MONTHLY':
            return Math.floor((date.year * 12 + date.month - 1 - plan.anchor) / plan.interval);
        default:
            return Math.floor((date.year - plan.anchor) / plan.interval);
    }
}

function planOf(source: RecurrenceSource, rrule: string, range: TimeWindow): Plan {
    const zone = expansionZone(source);
    assertTimeZone(zone);
    const first = repeatClock(source, zone);
    const parsed = parseRRule(rrule);
    const rule = withStartDefaults(parsed, first);
    const interval = rule.interval ?? 1;
    const anchor = anchorOf(rule, first);
    const stop = Math.min(range.end, MAX_INSTANT, untilInstant(rule.until, zone) + 1);
    // COUNT counts from DTSTART, so a counted rule is always walked from the start.
    const lookBack = Math.max(range.start - (source.end - source.start), source.start);
    const skip = rule.count === undefined
        ? Math.max(0, periodIndexOf({ rule, anchor, interval }, dayNumber(zonedParts(lookBack, zone)) - 1))
        : 0;
    return { rule, interval, zone, start: source.start, first, anchor, skip, stop, lastDay: dayNumber(zonedParts(stop - 1, zone)) };
}

function monthDays(year: number, month: number): number[] {
    const first = dayNumber({ year, month, day: 1 });
    return Array.from({ length: daysInMonth(year, month) }, (...[, index]) => first + index);
}

/** The local days of period `k`, ascending. */
function periodDays(plan: Plan, k: number): number[] {
    const step = k * plan.interval;
    switch (plan.rule.freq) {
        case 'DAILY':
            return [plan.anchor + step];
        case 'WEEKLY':
            return Array.from({ length: 7 }, (...[, index]) => plan.anchor + 7 * step + index);
        case 'MONTHLY': {
            const index = plan.anchor + step;
            return monthDays(Math.floor(index / 12), (index % 12) + 1);
        }
        default: {
            const year = plan.anchor + step;
            // RFC 5545 lists are sets: BYMONTH=6,1,6 walks January, then June, once each.
            const months = plan.rule.byMonth ? [...new Set(plan.rule.byMonth)].sort((a, b) => a - b) : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
            return months.flatMap(month => monthDays(year, month));
        }
    }
}

/**
 * Whether a day matches a BYDAY entry. An ordinal counts within the month for
 * MONTHLY (and YEARLY with BYMONTH), within the year otherwise (RFC 5545
 * §3.3.10), from the start when positive and from the end when negative.
 */
function matchesByDay(rule: RRule, dayNo: number, date: CalendarDate, entries: ByDay[]): boolean {
    const weekday = weekdayOf(date.year, date.month, date.day);
    const inMonth = rule.freq === 'MONTHLY' || rule.byMonth !== undefined;
    const firstDay = dayNumber({ year: date.year, month: inMonth ? date.month : 1, day: 1 });
    const lastDay = inMonth
        ? dayNumber({ year: date.year, month: date.month, day: daysInMonth(date.year, date.month) })
        : dayNumber({ year: date.year, month: 12, day: 31 });
    const fromStart = Math.floor((dayNo - firstDay) / 7) + 1;
    const fromEnd = -(Math.floor((lastDay - dayNo) / 7) + 1);
    return entries.some(entry => entry.weekday === weekday
        && (entry.ordinal === undefined || entry.ordinal === fromStart || entry.ordinal === fromEnd));
}

/** BYMONTH, BYMONTHDAY (negative counts from the month's end) and BYDAY, each a limit when present. */
function matchesRule(rule: RRule, dayNo: number): boolean {
    const date = dateOf(dayNo);
    if (rule.byMonth && !rule.byMonth.includes(date.month)) return false;
    const length = daysInMonth(date.year, date.month);
    if (rule.byMonthDay && !rule.byMonthDay.some(day => day === date.day || length + 1 + day === date.day)) return false;
    return !rule.byDay || matchesByDay(rule, dayNo, date, rule.byDay);
}

/** BYSETPOS: the n-th (or n-th from last) of the period's matching days, in date order. */
function selectPositions(days: number[], positions: number[]): number[] {
    const picked = positions
        .filter(position => Math.abs(position) <= days.length)
        .map(position => (position > 0 ? days[position - 1] : days[days.length + position]));
    return [...new Set(picked)].sort((a, b) => a - b);
}

/**
 * The instants a period contributes after DTSTART, at DTSTART's wall-clock
 * time in the series' zone. BYSETPOS picks from the whole period first, so
 * the matches before DTSTART are dropped only afterwards.
 */
function periodInstants(plan: Plan, days: number[]): number[] {
    const { rule, first, zone } = plan;
    const matching = days.filter(day => matchesRule(rule, day));
    const selected = rule.bySetPos ? selectPositions(matching, rule.bySetPos) : matching;
    return selected
        .map(day => fromZoned({ ...dateOf(day), hour: first.hour, minute: first.minute, second: first.second, millisecond: first.millisecond }, zone))
        .filter(instant => instant > plan.start);
}

/** Outcome flags of a walk. */
interface Walk {
    /** The iteration cap stopped it before the window was covered. */
    capped: boolean;
}

/**
 * The series' original starts in order: DTSTART first (RFC 5545 counts it as
 * the first occurrence even off the pattern), then every rule match after it,
 * until COUNT, UNTIL or the window ends.
 */
function* walk(plan: Plan, state: Walk): Generator<number> {
    yield plan.start;
    let emitted = 1;
    const { rule } = plan;
    if (rule.count === emitted) return;
    for (let k = plan.skip; k - plan.skip < MAX_PERIODS; k++) {
        const days = periodDays(plan, k);
        if (days[0] > plan.lastDay) return;
        for (const instant of periodInstants(plan, days)) {
            if (instant >= plan.stop) return;
            yield instant;
            emitted++;
            if (rule.count === emitted) return;
        }
    }
    state.capped = true;
}

/** Half-open overlap; a zero-length occurrence counts when it sits inside the range. */
const overlaps = (start: number, end: number, range: TimeWindow): boolean =>
    start < range.end && (end > range.start || start === range.start);

function expandSource(
    source: RecurrenceSource,
    range: TimeWindow,
    cap: number,
    overridden: ReadonlySet<number> | undefined,
): ExpansionResult {
    const endOf = occurrenceEnd(source);
    const excluded = new Set(source.exdates);
    const keep = (start: number): boolean => overlaps(start, endOf(start), range) && !excluded.has(start) && !overridden?.has(start);
    const found = new Map<number, ExpandedOccurrence>();
    const state: Walk = { capped: false };
    let truncated = false;
    const starts = source.rrule ? walk(planOf(source, source.rrule, range), state) : [source.start];
    for (const start of starts) {
        if (!keep(start)) continue;
        if (found.size === cap) {
            truncated = true;
            break;
        }
        found.set(start, { seriesId: source.seriesId, originalStart: start, start, end: endOf(start) });
    }
    for (const start of source.rdates ?? []) {
        if (keep(start) && !found.has(start)) found.set(start, { seriesId: source.seriesId, originalStart: start, start, end: endOf(start) });
    }
    return { occurrences: [...found.values()], truncated: truncated || state.capped };
}

/** The zone `source`'s wall clock is read in: UTC for a zone-less all-day series. */
const expansionZone = (source: RecurrenceSource): string => (source.allDay ? 'UTC' : source.timeZone);

/** Whether `source` repeats as whole local days: flagged so, and spanning from one local day's start to another's. */
function spansWholeDays(source: RecurrenceSource, zone: string): boolean {
    // An all-day flag over times of day keeps those times' length.
    return source.wholeDays === true && isDayStart(source.start, zone) && isDayStart(source.end, zone);
}

/**
 * The wall clock each repeat starts at: the first start's, or a day's start for a whole-day series. A day can start
 * after midnight (Cairo skips 00:00 into 01:00), and the next days start at midnight again.
 */
function repeatClock(source: RecurrenceSource, zone: string): ZonedParts {
    const first = zonedParts(source.start, zone);
    return spansWholeDays(source, zone) ? { ...first, hour: 0, minute: 0, second: 0, millisecond: 0 } : first;
}

/** Where an occurrence of `source` starting at `start` ends: as many whole local days as the first, or its milliseconds. */
function occurrenceEnd(source: RecurrenceSource): (start: number) => number {
    const duration = source.end - source.start;
    const zone = expansionZone(source);
    if (!spansWholeDays(source, zone)) return start => start + duration;
    // Rounded: a first day of 23 or 25 hours is still one day. The end is that later day's start, wherever it falls.
    const days = Math.round(duration / DAY);
    return start => startOfDayAfter(start, days, zone);
}

/** By start, then series; the sort is stable, so ties keep generated-before-override order. */
const byStart = (a: ExpandedOccurrence, b: ExpandedOccurrence): number => a.start - b.start || a.seriesId.localeCompare(b.seriesId);

/**
 * Expands recurring series into the occurrences overlapping `range`
 * (half-open), per RFC 5545: RRULE (FREQ DAILY/WEEKLY/MONTHLY/YEARLY with
 * INTERVAL, COUNT, UNTIL, BYDAY, BYMONTHDAY, BYMONTH, BYSETPOS, WKST), minus
 * EXDATE, plus RDATE, with overrides replacing the occurrence whose original
 * start they name. Wall-clock time is kept in each series' zone, so a 09:00
 * meeting stays 09:00 across DST; durations are kept in absolute time.
 *
 * As RFC 5545 §3.8.5.3 defines, DTSTART is always the first occurrence, even
 * when it does not match the rule, and COUNT includes it. EXDATE is applied
 * after COUNT, so an excluded occurrence still counts. BY* lists are sets:
 * their order and repeats carry no meaning.
 *
 * An override is placed by its own start and end, so it appears in a window
 * its original occurrence was never in, and vanishes from one it moved out of.
 * An override whose series is not among `sources` is still returned (an ICS
 * file may hold a moved instance without its master).
 * Expansion jumps straight to the window for rules without COUNT. At most
 * `maxOccurrences` (default 5,000) earliest occurrences are returned, and
 * `truncated` says when that cap, or the per-series iteration cap, cut the list.
 *
 * @example
 * const nine = Date.parse('2026-06-01T09:00:00-04:00');
 * expandRecurrence(
 *   [{ seriesId: 'standup', start: nine, end: nine + 900_000, allDay: false, timeZone: 'America/New_York', rrule: 'FREQ=WEEKLY;BYDAY=MO,WE' }],
 *   [], { start: nine, end: nine + 7 * 86_400_000 },
 * ).occurrences.length // 2
 * @throws RRuleError for a malformed rule; TimeZoneError for an unknown zone.
 */
export function expandRecurrence(
    sources: readonly RecurrenceSource[],
    overrides: readonly RecurrenceOverride[],
    range: TimeWindow,
    options: { maxOccurrences?: number } = {},
): ExpansionResult {
    const cap = options.maxOccurrences ?? DEFAULT_MAX_OCCURRENCES;
    const overridden = new Map<string, Set<number>>();
    for (const { seriesId, recurrenceId } of overrides) {
        const ids = overridden.get(seriesId) ?? new Set<number>();
        overridden.set(seriesId, ids.add(recurrenceId));
    }
    let truncated = false;
    const occurrences: ExpandedOccurrence[] = [];
    for (const source of sources) {
        const result = expandSource(source, range, cap, overridden.get(source.seriesId));
        truncated ||= result.truncated;
        occurrences.push(...result.occurrences);
    }
    for (const { seriesId, recurrenceId, start, end, ref } of overrides) {
        if (overlaps(start, end, range)) occurrences.push({ seriesId, originalStart: recurrenceId, start, end, override: ref });
    }
    occurrences.sort(byStart);
    return { occurrences: occurrences.slice(0, cap), truncated: truncated || occurrences.length > cap };
}

/** The largest whole-second UNTIL before `at` (all-day: the previous date). */
function untilBefore(source: RecurrenceSource, at: number): RRuleUntil {
    if (!source.allDay) return { kind: 'utc', epoch: Math.ceil(at / SECOND) * SECOND - SECOND };
    const { year, month, day } = dateOf(Math.floor(at / DAY) - 1);
    return { kind: 'date', year, month, day };
}

/** Where `at` sits in a series: how many occurrences precede it, whether it is one, and the one after it. */
function locate(source: RecurrenceSource, rrule: string, at: number): { before: number; isOccurrence: boolean; next?: number } {
    const state: Walk = { capped: false };
    const starts = walk(planOf(source, rrule, { start: source.start, end: MAX_INSTANT }), state);
    let before = 0;
    let step = starts.next();
    while (!step.done && step.value < at) {
        before++;
        step = starts.next();
    }
    if (step.done && state.capped) {
        throw new RangeError(`Series "${source.seriesId}" reached the iteration limit before ${new Date(at).toISOString()}; split it closer to its start`);
    }
    const isOccurrence = !step.done && step.value === at;
    const after = isOccurrence ? starts.next() : step;
    return { before, isOccurrence, next: after.done ? undefined : after.value };
}

/** Whether two instants show the same time of day in `zone`. */
function sameWallTime(a: number, b: number, zone: string): boolean {
    const [x, y] = [zonedParts(a, zone), zonedParts(b, zone)];
    return x.hour === y.hour && x.minute === y.minute && x.second === y.second && x.millisecond === y.millisecond;
}

/**
 * Whether a series of `source`'s rule starting at `start` repeats on `source`'s clock, so no DST gap moved `start`.
 * A whole-day series always does: it repeats at each day's start, though its first day began after a skipped midnight.
 */
function keepsClock(source: RecurrenceSource, start: number): boolean {
    return source.allDay || spansWholeDays(source, expansionZone(source)) || sameWallTime(start, source.start, source.timeZone);
}

/**
 * Splits a series at one of its occurrences ("this and following"). The
 * original ends just before `at` (UNTIL, or a recomputed COUNT when it was
 * counted); the following series starts at `at` with the same rule (COUNT
 * reduced by the occurrences the original kept). EXDATEs and RDATEs go to the
 * half they fall in. The two together yield exactly the original occurrences.
 * Overrides stay the caller's to re-point.
 *
 * One exception keeps that promise: when a DST gap moved `at` off the series'
 * wall time (a 02:30 series on a spring-forward day occurs at 03:30), a series
 * starting there would repeat at 03:30. The following series then starts at
 * the next occurrence and carries `at` as an RDATE (or, when `at` is the last
 * occurrence, is the single occurrence `at` with no rule).
 *
 * @example
 * const nine = Date.parse('2026-06-01T09:00:00-04:00');
 * const daily = { seriesId: 'standup', start: nine, end: nine + 900_000, allDay: false, timeZone: 'America/New_York', rrule: 'FREQ=DAILY;COUNT=10' };
 * const { original, following } = splitSeries(daily, nine + 3 * 86_400_000, 'standup-2');
 * // original.rrule === 'FREQ=DAILY;COUNT=3', following.rrule === 'FREQ=DAILY;COUNT=7'
 * Splitting at an RDATE the rule does not produce works too: the following
 * series starts at the rule's next occurrence and keeps `at` as an RDATE.
 *
 * @throws RangeError when the series does not recur or `at` is not one of its occurrences (rule or RDATE) after the first.
 */
export function splitSeries(
    source: RecurrenceSource,
    at: number,
    seriesId: string,
): { original: RecurrenceSource; following: RecurrenceSource } {
    if (!source.rrule) throw new RangeError(`Series "${source.seriesId}" does not recur, so it cannot be split`);
    if (at <= source.start) throw new RangeError('Splitting at or before the first occurrence would leave nothing behind; edit the whole series instead');
    const rule = parseRRule(source.rrule);
    const { before, isOccurrence, next } = locate(source, source.rrule, at);
    if (!isOccurrence && !source.rdates?.includes(at)) throw new RangeError(`${new Date(at).toISOString()} is not an occurrence of series "${source.seriesId}"`);
    const split = (dates: number[] | undefined, keep: (date: number) => boolean): number[] | undefined => dates?.filter(keep);
    const earlier = { exdates: split(source.exdates, date => date < at), rdates: split(source.rdates, date => date < at) };
    const later = { exdates: split(source.exdates, date => date >= at), rdates: split(source.rdates, date => date >= at) };
    // Each half ends as the series' own repeats do: whole days on day starts, else the first one's length.
    const endOf = occurrenceEnd(source);
    const remaining = rule.count === undefined ? undefined : rule.count - before;
    // A rule with no occurrence left at `at` (`at` is an RDATE past its end) keeps its own end: an UNTIL just before `at` would extend it.
    const ruleEnded = next === undefined && !isOccurrence;
    const original: RecurrenceSource = { ...source, ...earlier, rrule: ruleEnded ? source.rrule : formatRRule(endBefore(source, rule, at, before)) };
    if (!isOccurrence) return { original, following: followingFromExtraDate(source, seriesId, at, { ...later, rule, remaining, next }) };
    const following: RecurrenceSource = {
        ...source,
        ...later,
        seriesId,
        start: at,
        end: endOf(at),
        rrule: formatRRule({ ...rule, count: remaining }),
    };
    return {
        original,
        following: keepsClock(source, at) ? following : startAfterGap(following, { rule, remaining, next, endOf }),
    };
}

/** The rule cut to end just before `at`: UNTIL, or a COUNT of the `before` occurrences that precede it. */
function endBefore(source: RecurrenceSource, rule: RRule, at: number, before: number): RRule {
    return rule.count === undefined ? { ...rule, until: untilBefore(source, at) } : { ...rule, count: before };
}

/**
 * The following half of a split at an RDATE the rule does not produce: it
 * starts at the rule's next occurrence and keeps `at` among its RDATEs, since
 * a series starting at `at` would repeat at the RDATE's time of day. When the
 * rule has no occurrence left, it is the single occurrence `at` plus the later RDATEs.
 */
function followingFromExtraDate(
    source: RecurrenceSource,
    seriesId: string,
    at: number,
    rest: { exdates?: number[]; rdates?: number[]; rule: RRule; remaining: number | undefined; next: number | undefined },
): RecurrenceSource {
    const { exdates, rdates = [], rule, remaining, next } = rest;
    const endOf = occurrenceEnd(source);
    if (next === undefined) {
        return { ...source, seriesId, start: at, end: endOf(at), rrule: undefined, exdates, rdates: rdates.filter(date => date !== at) };
    }
    const following: RecurrenceSource = { ...source, seriesId, start: next, end: endOf(next), rrule: formatRRule({ ...rule, count: remaining }), exdates, rdates };
    if (keepsClock(source, next)) return following;
    // A DST gap moved that next occurrence too: the same remedy as a split at one.
    return startAfterGap(following, { rule, remaining, next: locate(source, formatRRule(rule), next).next, endOf });
}

/** The following half of a split whose first occurrence a DST gap moved: start at the next one, keep `at` as an RDATE. */
function startAfterGap(
    following: RecurrenceSource,
    { rule, remaining, next, endOf }: { rule: RRule; remaining: number | undefined; next: number | undefined; endOf: (start: number) => number },
): RecurrenceSource {
    if (next === undefined || remaining === 1) return { ...following, rrule: undefined };
    const at = following.start;
    return {
        ...following,
        start: next,
        end: endOf(next),
        rrule: formatRRule({ ...rule, count: remaining === undefined ? undefined : remaining - 1 }),
        rdates: [at, ...(following.rdates ?? [])],
    };
}
