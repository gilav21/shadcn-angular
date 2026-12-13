/**
 * Changes to the developer's own items, as plain data. A change names what it
 * removes (`before`) and what it puts in its place (`after`), so the same
 * object is applied in the browser, sent to a server, applied there with the
 * same code, and inverted for undo. The builders turn a user's edit of one
 * occurrence (this one, this and following, or all) into such a change, using
 * the time library for overrides, EXDATEs and series splits. A batch (a copied
 * week, an import, a bulk assign) is one change of several, undone as one step.
 */
import { utcOf } from './civil';
import { DEFAULT_DURATION, newItemId } from './adapter';
import type { ItemRecurrence, SchedulerAdapter, SchedulerWrite } from './adapter';
import type { Interval } from './markings';
import { recurs } from './occurrences';
import type { Occurrence } from './occurrences';
import { expandRecurrence, splitSeries } from './recurrence';
import { formatRRule, parseRRule } from './rrule';
import type { RRule, RRuleUntil, RecurrenceSource, Weekday } from './types';
import { resolveItemType } from './item-types';
import type { SchedulerItemType } from './item-types';
import { addDays, fromZoned, isDayStart, startOfDay, startOfDayAfter, zonedParts } from './zoned';

/** Which occurrences of a recurring item an edit applies to. */
export type SchedulerScope = 'this' | 'following' | 'all';

/** What the user asked for. */
export type SchedulerChangeKind = 'create' | 'update' | 'delete';

/** A rule level a change was let past although it refused it (UC-46): who, why, and which instance. */
export interface RuleOverride {
    /** The level instance overridden (`SchedulerViolation.instanceId`). */
    readonly instanceId: string;
    /** The rule's id. */
    readonly rule: string;
    /** What the user gave as the reason; none when `canOverride` allowed it outright. */
    readonly reason?: string;
    /** Who overrode it: the `user` the change is checked as (a server's own), else the one the override carried. */
    readonly user?: unknown;
}

/** What travels with a change for audit and for the server. */
export interface SchedulerChangeMeta {
    /** The rule levels overridden to let the change through, for the server to accept or refuse (`validateChange`). */
    readonly overrides?: readonly RuleOverride[];
}

/**
 * A change of some items, as data. Applying it replaces the items of `before`
 * with the items of `after` that share their id, removes the others and adds
 * the new ones; the inverse swaps the two lists.
 */
export interface SchedulerItemChange<T> {
    readonly kind: SchedulerChangeKind;
    /** For an edit of a recurring item: which occurrences it applies to. */
    readonly scope?: SchedulerScope;
    /** The occurrence the user acted on (`Occurrence.key`). */
    readonly occurrenceKey?: string;
    /** The stored items as they were. */
    readonly before: readonly T[];
    /** The stored items as they become. */
    readonly after: readonly T[];
    readonly meta?: SchedulerChangeMeta;
}

/** Several changes as one step: applied in order, undone in reverse order. */
export interface SchedulerBatchChange<T> {
    readonly kind: 'batch';
    readonly changes: readonly SchedulerChange<T>[];
    readonly meta?: SchedulerChangeMeta;
}

/** A change as data: of some items, or a batch of changes. */
export type SchedulerChange<T> = SchedulerItemChange<T> | SchedulerBatchChange<T>;

/** An edit of one occurrence: `changes.start`/`end` are where that occurrence goes. */
export interface OccurrenceEdit<T> {
    occurrence: Occurrence<T>;
    /** Default: `this` for a recurring occurrence; ignored for a single item. */
    scope?: SchedulerScope;
    changes: SchedulerWrite<T>;
}

/** A delete of one occurrence. */
export interface OccurrenceDelete<T> {
    occurrence: Occurrence<T>;
    /** Default: `this` for a recurring occurrence; ignored for a single item. */
    scope?: SchedulerScope;
}

/**
 * Applies `change` to `items` without mutating them: an item whose id is in
 * `after` is replaced in place, one only in `before` is removed, and the
 * rest of `after` is added at the end. `before` is not compared with the
 * stored items: a server that may hold newer versions checks that itself
 * before applying.
 *
 * @example
 * this.items.update(items => applySchedulerChange(items, change, shiftAdapter));
 */
export function applySchedulerChange<T>(items: readonly T[], change: SchedulerChange<T>, adapter: SchedulerAdapter<T>): T[] {
    if (change.kind === 'batch') return change.changes.reduce<T[]>((current, part) => applySchedulerChange(current, part, adapter), [...items]);
    const removed = new Set(change.before.map(item => adapter.id(item)));
    const replacements = new Map(change.after.map(item => [adapter.id(item), item]));
    const result: T[] = [];
    for (const item of items) {
        const id = adapter.id(item);
        const replacement = replacements.get(id);
        if (replacement !== undefined) {
            result.push(replacement);
            replacements.delete(id);
        } else if (!removed.has(id)) {
            result.push(item);
        }
    }
    result.push(...replacements.values());
    return result;
}

const INVERSE_KIND: Readonly<Record<SchedulerChangeKind, SchedulerChangeKind>> = { create: 'delete', update: 'update', delete: 'create' };

/**
 * The change that undoes `change`. Applying a change and then its inverse
 * gives back the same items; an item the change removed comes back at the
 * end of the array, since a change carries no positions. A batch is undone
 * part by part, last part first.
 *
 * @example
 * const undo = invertSchedulerChange(change);
 * this.shifts.update(items => applySchedulerChange(items, undo, shiftAdapter));
 */
export function invertSchedulerChange<T>(change: SchedulerItemChange<T>): SchedulerItemChange<T>;
export function invertSchedulerChange<T>(change: SchedulerChange<T>): SchedulerChange<T>;
export function invertSchedulerChange<T>(change: SchedulerChange<T>): SchedulerChange<T> {
    if (change.kind === 'batch') return { kind: 'batch', changes: change.changes.map(part => invertSchedulerChange(part)).reverse() };
    // An undo is a change of its own: the overrides that let the change through do not carry over.
    const { scope, occurrenceKey } = change;
    return { kind: INVERSE_KIND[change.kind], scope, occurrenceKey, before: change.after, after: change.before };
}

/** A change that adds a new item (from `adapter.create`, `createItem`, a copy…). */
export function createChange<T>(item: T): SchedulerItemChange<T> {
    return { kind: 'create', before: [], after: [item] };
}

// ── Series lookup ──

/**
 * A series source whose EXDATE and RDATE lists are always there. `dateOnly`:
 * an all-day series, whose UNTIL must be a DATE (RFC 5545 3.3.10: UNTIL has
 * DTSTART's value type).
 */
type SeriesSource = RecurrenceSource & SeriesDates & { dateOnly?: boolean };

interface Series<T> {
    item: T;
    source: SeriesSource;
    /** Its override items, each with the start it replaces. */
    overrides: { item: T; recurrenceId: number }[];
    /** The start the rule generated for the occurrence acted on. */
    at: number;
}

/**
 * Splits a series; `splitSeries` filters each list it is given, so both halves
 * keep their lists. A series of RDATEs alone has no rule to cut: its dates are
 * divided at `at`, which starts the following half.
 */
function splitAt(source: SeriesSource, at: number, seriesId: string): { original: SeriesSource; following: SeriesSource } {
    const { original, following } = cutAt(source, at, seriesId);
    return { original: stillSeries(original), following: stillSeries(following) };
}

/**
 * A half left with only its start (no rule, no RDATE) stays a series with a
 * one-occurrence rule, so an override of that start still replaces it rather
 * than showing beside a single item.
 */
function stillSeries(half: SeriesSource): SeriesSource {
    return half.rrule || half.rdates.length > 0 ? half : { ...half, rrule: 'FREQ=DAILY;COUNT=1' };
}

function cutAt(source: SeriesSource, at: number, seriesId: string): { original: SeriesSource; following: SeriesSource } {
    if (!source.rrule) {
        const [before, from] = [(date: number): boolean => date < at, (date: number): boolean => date > at];
        return {
            original: { ...source, exdates: source.exdates.filter(before), rdates: source.rdates.filter(before) },
            following: { ...source, seriesId, start: at, end: endAfter(source, at), exdates: source.exdates.filter(from), rdates: source.rdates.filter(from) },
        };
    }
    const { original, following } = splitSeries(source, at, seriesId);
    if (!source.dateOnly) return { original: original as SeriesSource, following: following as SeriesSource };
    const rrule = original.rrule ? dateUntil(original.rrule, source.timeZone) : original.rrule;
    return { original: { ...original, rrule } as SeriesSource, following: { ...following, end: endAfter(source, following.start) } as SeriesSource };
}

/** The end of an occurrence of `source` starting at `start`: whole local days for an all-day series (a day lasts 23 to 25 hours), else its milliseconds. */
function endAfter(source: SeriesSource, start: number): number {
    if (!source.dateOnly) return start + source.end - source.start;
    // The end moves by the days the start did: whole days end on a day start, a span over times of day keeps its end's time.
    return dayStep(source.start, source.end, source.timeZone)(source.end, daysBetween(source.start, start, source.timeZone), source.timeZone);
}

/** A UTC UNTIL as the series' local date it falls on: the last day an all-day series keeps. */
function dateUntil(text: string, zone: string): string {
    const rule = parseRRule(text);
    if (rule.until?.kind !== 'utc') return text;
    const { year, month, day } = zonedParts(rule.until.epoch, zone);
    return formatRRule({ ...rule, until: { kind: 'date', year, month, day } });
}

/** Whether `item` is the recurring item of series `seriesId` (its series id is its own id unless it names one). */
function isMasterOf<T>(seriesId: string, item: T, recurrence: ItemRecurrence | undefined, adapter: SchedulerAdapter<T>): recurrence is ItemRecurrence {
    return recurrence !== undefined && recurs(recurrence) && (recurrence.seriesId ?? adapter.id(item)) === seriesId;
}

/**
 * The series an occurrence belongs to, with its overrides, read from
 * `items`; undefined for a single item.
 */
function findSeries<T>(items: readonly T[], adapter: SchedulerAdapter<T>, occurrence: Occurrence<T>, zone: string): Series<T> | undefined {
    const { seriesId, originalStart } = occurrence;
    if (seriesId === undefined || originalStart === undefined) return undefined;
    let found: { item: T; recurrence: ItemRecurrence } | undefined;
    const overrides: Series<T>['overrides'] = [];
    for (const item of items) {
        const recurrence = adapter.recurrence(item, zone);
        if (recurrence?.recurrenceId !== undefined && recurrence.seriesId === seriesId) overrides.push({ item, recurrenceId: recurrence.recurrenceId });
        else if (isMasterOf(seriesId, item, recurrence, adapter)) found ??= { item, recurrence };
    }
    // An override whose series is gone is shown on its own (task 3), so it is edited as a single item.
    if (found === undefined && occurrence.isOverride) return undefined;
    if (found === undefined) throw new RangeError(`The series "${seriesId}" of occurrence "${occurrence.key}" is not among the items`);
    const { item, recurrence } = found;
    const source: SeriesSource = {
        seriesId, start: adapter.start(item, zone), end: adapter.end(item, zone), allDay: false, dateOnly: adapter.allDay(item),
        timeZone: adapter.timeZone(item) ?? zone, rrule: recurrence.rrule, exdates: recurrence.exdates, rdates: recurrence.rdates,
        // Expanded as the scheduler shows it: a whole-day series repeats at each day's start, which a check of its dates must see.
        wholeDays: adapter.allDay(item),
    };
    return { item, source, overrides, at: originalStart };
}

/** The scope an edit really has: a single item has none; "following" from the first occurrence is "all". */
function effectiveScope<T>(scope: SchedulerScope | undefined, series: Series<T> | undefined): SchedulerScope | undefined {
    if (series === undefined) return undefined;
    const asked = scope ?? 'this';
    return asked === 'following' && series.at <= series.source.start ? 'all' : asked;
}

const SERIES_FIELDS = new Set(['rrule', 'exdates', 'rdates', 'seriesId', 'recurrenceId']);

/** An edit without the series fields: an override never recurs, and the following half of a split keeps the split's rule. */
function withoutSeriesFields<T>(changes: SchedulerWrite<T>): SchedulerWrite<T> {
    return Object.fromEntries(Object.entries(changes).filter(([field]) => !SERIES_FIELDS.has(field))) as SchedulerWrite<T>;
}

interface SeriesDates {
    exdates: number[];
    rdates: number[];
}

/** A series' EXDATEs and RDATEs as a write, each list only when the adapter stores it. */
function datesWrite<T>(adapter: SchedulerAdapter<T>, dates: SeriesDates): SchedulerWrite<T> {
    const mapped = adapter.config.recurrence;
    return {
        ...(mapped?.exdates ? { exdates: dates.exdates } : {}),
        ...(mapped?.rdates ? { rdates: dates.rdates } : {}),
    };
}

/** A series' rule and dates as a write. */
function seriesWrite<T>(adapter: SchedulerAdapter<T>, series: Pick<RecurrenceSource, 'rrule'> & SeriesDates): SchedulerWrite<T> {
    return { rrule: series.rrule ?? null, ...datesWrite(adapter, series) };
}

const DAY = 86_400_000;

/** `instant`'s wall-clock reading in `zone`, as if that reading were UTC: differences are calendar days and time of day. */
function wallClock(instant: number, zone: string): number {
    const { year, month, day, hour, minute, second, millisecond } = zonedParts(instant, zone);
    return utcOf(year, month, day, hour, minute, second, millisecond);
}

function fromWallClock(wall: number, zone: string): number {
    const date = new Date(wall);
    return fromZoned({
        year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate(),
        hour: date.getUTCHours(), minute: date.getUTCMinutes(), second: date.getUTCSeconds(), millisecond: date.getUTCMilliseconds(),
    }, zone);
}

/** How far an occurrence moved on the series' wall clock: the whole move, and the calendar days in it. */
interface WallMove {
    zone: string;
    wall: number;
    days: number;
    /** Every date lands on its day's start: an all-day series on day starts, where a day can start at 01:00 (a skipped midnight). */
    dayStarts?: boolean;
}

function wallMove(from: number, to: number, zone: string): WallMove {
    const before = wallClock(from, zone);
    const after = wallClock(to, zone);
    const midnight = (wall: number): number => wall - (((wall % DAY) + DAY) % DAY);
    return { zone, wall: after - before, days: Math.round((midnight(after) - midnight(before)) / DAY) };
}

/** A stored date moved the same way: same days later, same change of time of day, across a DST change too. */
function moveDate(move: WallMove, date: number): number {
    const moved = fromWallClock(wallClock(date, move.zone) + move.wall, move.zone);
    return move.dayStarts ? startOfDay(moved, move.zone) : moved;
}

function movedUntil(until: RRuleUntil, move: WallMove): RRuleUntil {
    switch (until.kind) {
        case 'utc': return { kind: 'utc', epoch: moveDate(move, until.epoch) };
        case 'date': {
            const date = new Date(utcOf(until.year, until.month, until.day + move.days));
            return { kind: 'date', year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
        }
        default: {
            const date = new Date(utcOf(until.year, until.month, until.day, until.hour, until.minute, until.second) + move.wall);
            return {
                kind: 'local', year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate(),
                hour: date.getUTCHours(), minute: date.getUTCMinutes(), second: date.getUTCSeconds(),
            };
        }
    }
}

/**
 * A series' zone is not changed by an occurrence edit: keeping its wall clock
 * would also have to move its UTC UNTIL, the dates it stores as instants and
 * the recurrence id of every override, or those would stop matching.
 */
const ZONE_REFUSED = 'Changing the time zone of a whole series, or of its following occurrences, is not supported by an occurrence edit; edit one occurrence, or rewrite the series item';

/** Like a zone change, turning a series all-day or timed would have to retype its UNTIL, EXDATEs, RDATEs and every override's recurrence id. */
const KIND_REFUSED = 'Turning a whole series, or its following occurrences, all-day or timed is not supported by an occurrence edit; edit one occurrence, or rewrite the series item';

/**
 * An all-day series' recurrence ids are dates, an unzoned series' are floating
 * times: each names its occurrence only in the zone the series is read in.
 */
const FIXED_ZONE_REFUSED = 'An occurrence of an all-day or unzoned series keeps the series\' time zone, and one of a zoned series keeps a zone: its recurrence id names the occurrence only there';

/** A rule and its dates are the series': one occurrence has none of its own to change. */
const RULE_REFUSED = 'A repeat rule and its dates belong to the whole series: change them for all occurrences, or the following ones, not for one';

const MOVE_REFUSED = 'Moving this series to another day would change which dates its rule falls on (a month day, a "second Monday", a 29 February…); edit its rule instead';

/** The rule's days moved by `days`: weekdays turn (an ordinal stays) and month days shift. */
function movedDays(rule: RRule, days: number): Pick<RRule, 'byDay' | 'byMonthDay'> {
    if (days === 0) return {};
    if (rule.byMonthDay?.some(day => day < 1 || day + days < 1 || day + days > 31)) throw new RangeError(MOVE_REFUSED);
    const turn = (weekday: Weekday): Weekday => (((weekday + days) % 7) + 7) % 7 as Weekday;
    return {
        ...(rule.byDay ? { byDay: rule.byDay.map(entry => ({ ...entry, weekday: turn(entry.weekday) })) } : {}),
        ...(rule.byMonthDay ? { byMonthDay: rule.byMonthDay.map(day => day + days) } : {}),
    };
}

/**
 * The same edit moved onto a series (or its following half). The rule's
 * occurrences move as the acted-on occurrence moved on the series' wall clock:
 * the start, every EXDATE and RDATE (so a cancelled class stays cancelled),
 * UNTIL and the rule's days, so a class dragged from Saturday 09:00 to Sunday
 * 09:00 recurs on Sundays at 09:00, across a DST change too. The series'
 * length changes by as much as the occurrence's did, so an override's own
 * length never spreads to the series. Dates the edit writes itself win.
 */
function shiftedForSeries<T>(adapter: SchedulerAdapter<T>, changes: SchedulerWrite<T>, occurrence: Occurrence<T>, series: SeriesSource): SchedulerWrite<T> {
    const newStart = changes.start ?? occurrence.start;
    const newEnd = changes.end ?? occurrence.end;
    // Nothing moved (no times, or the occurrence's own re-sent): the series' times are left as stored, never round-tripped through a wall clock (a fall-back hour has two).
    if (newStart === occurrence.start && newEnd === occurrence.end) {
        const unmoved = { ...changes };
        delete unmoved.start;
        delete unmoved.end;
        return unmoved;
    }
    const shown = wallMove(occurrence.start, newStart, series.timeZone);
    // An all-day series moves by whole days only, even when the occurrence dragged is a timed override of it.
    const move = series.dateOnly ? { ...shown, wall: shown.days * DAY, dayStarts: isDayStart(series.start, series.timeZone) && isDayStart(series.end, series.timeZone) } : shown;
    // A resize leaves the start where it is stored: a round trip through the wall clock picks the first of a repeated hour.
    const start = move.wall === 0 ? series.start : moveDate(move, series.start);
    // Only an all-day occurrence stretches an all-day series: a timed override's end crossing midnight is no day more.
    const stretched = occurrence.allDay ? daysBetween(newStart, newEnd, series.timeZone) - daysBetween(occurrence.start, occurrence.end, series.timeZone) : 0;
    const end = series.dateOnly
        ? dayStep(series.start, series.end, series.timeZone)(series.end, move.days + stretched, series.timeZone)
        : start + series.end - series.start + (newEnd - newStart) - (occurrence.end - occurrence.start);
    if (move.wall === 0) return { ...changes, start, end };
    const moved = {
        // The following half of a split may be a single occurrence plus RDATEs, with no rule left.
        // A rule the edit writes itself replaces the series' rule, so there is nothing to move.
        ...(series.rrule && changes.rrule === undefined ? { rrule: movedRule(series, series.rrule, move) } : {}),
        ...datesWrite(adapter, { exdates: series.exdates.map(date => moveDate(move, date)), rdates: series.rdates.map(date => moveDate(move, date)) }),
    };
    return { ...moved, ...changes, start, end };
}

/**
 * The rule moved with its series. Turning weekdays and shifting month days is
 * only a translation when every date moves by the same days: "the second
 * Monday" plus a day is not always "the second Tuesday", and a 30 January start
 * plus a day skips the short months. So a move to another day must generate
 * the original dates moved, checked over the first occurrences, or it is refused.
 */
function movedRule(series: SeriesSource, text: string, move: WallMove): string {
    const rule = parseRRule(text);
    const moved = formatRRule({ ...rule, ...movedDays(rule, move.days), ...(rule.until ? { until: movedUntil(rule.until, move) } : {}) });
    if (move.days === 0) return moved;
    const start = moveDate(move, series.start);
    const expected = ruleStarts(series).map(date => moveDate(move, date));
    // Whole days end on a day start too, which a length in milliseconds from a 01:00 start would miss.
    const end = move.dayStarts ? moveDate(move, series.end) : start + series.end - series.start;
    const actual = ruleStarts({ ...series, start, end, rrule: moved });
    if (actual.length !== expected.length || actual.some((date, index) => date !== expected[index])) throw new RangeError(MOVE_REFUSED);
    return moved;
}

/** Enough occurrences to cover a leap-year cycle of a yearly rule and every month pattern of a monthly one. */
const CHECKED_OCCURRENCES = 100;
const LATEST_INSTANT = 8.64e15;

/** The first occurrences the rule itself generates. */
function ruleStarts(source: SeriesSource): number[] {
    const range = { start: source.start, end: LATEST_INSTANT };
    return expandRecurrence([{ ...source, exdates: [], rdates: [] }], [], range, { maxOccurrences: CHECKED_OCCURRENCES }).occurrences.map(occurrence => occurrence.start);
}

/** Whether a series write changes which occurrences exist or when: the overrides of the old ones no longer match. */
const reshapes = <T>(write: SchedulerWrite<T>, source: SeriesSource): boolean =>
    (write.start !== undefined && write.start !== source.start)
    || (write.end !== undefined && write.end !== source.end)
    || write.rrule !== undefined;

/**
 * Whether the series, as `write` leaves its dates, still generates the
 * occurrence that starts at `at`: an override of one it no longer generates
 * (a new EXDATE, a removed RDATE) would show a date the edit took away. Only
 * a dates change can stop that without a reshape, so others are not checked.
 */
function stillGenerates<T>(source: SeriesSource, write: SchedulerWrite<T>, at: number): boolean {
    if (write.exdates === undefined && write.rdates === undefined) return true;
    const written = { ...source, exdates: [...(write.exdates ?? source.exdates)], rdates: [...(write.rdates ?? source.rdates)] };
    const { occurrences, truncated } = expandRecurrence([written], [], { start: at, end: at + 1 });
    // A walk cut short cannot say: the override is kept, as it was before the edit.
    return truncated || occurrences.some(occurrence => occurrence.originalStart === at);
}

/** The series write of an edit. A series told not to repeat keeps none of its dates either: an RDATE would still repeat it. */
function seriesEdit<T>(adapter: SchedulerAdapter<T>, edit: OccurrenceEdit<T>, source: SeriesSource): SchedulerWrite<T> {
    const write = shiftedForSeries(adapter, withoutIdentity(edit.changes), edit.occurrence, source);
    return write.rrule === null ? { ...write, ...datesWrite(adapter, { exdates: [], rdates: [] }) } : write;
}

/** An edit without the item's identity: a series half keeps its own id and series id, but takes a new rule. */
function withoutIdentity<T>(changes: SchedulerWrite<T>): SchedulerWrite<T> {
    const { id, seriesId, recurrenceId, ...rest } = changes;
    return rest;
}

/**
 * A start without an end is a move: the occurrence keeps its length.
 * `timedLength`: minutes an all-day item lasts once it is made timed without an end, read only then.
 */
function asMove<T>(edit: OccurrenceEdit<T>, dayZone: string, timedLength: () => number): OccurrenceEdit<T> {
    const { changes, occurrence } = edit;
    // A timed item made all-day covers whole days, dragged or not: its hours are dropped.
    if (changes.allDay === true && !occurrence.allDay) {
        // Only a drag (a start without an end) makes it one day; otherwise it keeps every day it spans.
        const end = changes.end ?? (changes.start === undefined ? occurrence.end : undefined);
        return { ...edit, changes: { ...changes, ...wholeDays(changes.start ?? occurrence.start, end, dayZone) } };
    }
    if (changes.allDay === false && occurrence.allDay && changes.end === undefined) {
        // Out of the all-day row an item takes its type's default length (UC-6), not its whole days.
        const start = changes.start ?? occurrence.start;
        return { ...edit, changes: { ...changes, start, end: start + timedLength() * 60_000 } };
    }
    if (changes.start === undefined || changes.end !== undefined) return edit;
    return { ...edit, changes: { ...changes, end: movedEnd(occurrence, changes.start, changes.allDay ?? occurrence.allDay, dayZone) } };
}

/** The zone the edited item is read in after this write: the one it is given, else its own; the calendar's when it has none. */
function writtenZone<T>(adapter: SchedulerAdapter<T>, { occurrence, changes }: OccurrenceEdit<T>, zone: string): string {
    if (changes.timeZone === undefined) return adapter.timeZone(occurrence.item) ?? zone;
    return changes.timeZone ?? zone;
}

/** The days from `start`'s to `end`'s (exclusive; one day when there is no end), from midnight to midnight in `zone`. */
function wholeDays(start: number, end: number | undefined, zone: string): { start: number; end: number } {
    const first = startOfDay(start, zone);
    const last = end === undefined ? first : Math.max(first, startOfDay(end - 1, zone));
    return { start: first, end: startOfDayAfter(last, 1, zone) };
}

/** The end of `occurrence` moved to `start`, as an all-day (`allDay`) or timed item. */
function movedEnd<T>(occurrence: Occurrence<T>, start: number, allDay: boolean, dayZone: string): number {
    if (!allDay) return occurrence.end + (start - occurrence.start);
    // An all-day occurrence keeps its whole days: across a DST change a day is 23 or 25 hours.
    if (isDayStart(occurrence.start, dayZone) && isDayStart(occurrence.end, dayZone)) return startOfDayAfter(occurrence.end, daysBetween(occurrence.start, start, dayZone), dayZone);
    // One over times of day moves its end on the wall clock as its start moved, so it keeps its length in local time.
    return moveDate(wallMove(occurrence.start, start, dayZone), occurrence.end);
}

/** How a span moves by days: from day start to day start when it lies on day starts (whole days), else keeping its times. */
function dayStep(start: number, end: number, zone: string): (instant: number, days: number, zone: string) => number {
    return isDayStart(start, zone) && isDayStart(end, zone) ? startOfDayAfter : addDays;
}

// ── Update ──

/**
 * The change for an edit of one occurrence. A new `start` without an `end`
 * is a move that keeps the occurrence's length, in every scope. A series moves
 * by as much as the occurrence moved from where it was shown, so dragging an
 * override moves the series from the override's place, not from its slot.
 * - A single item, or an override with scope `this`: the item is rewritten.
 * - `this` on a generated occurrence: a new override item replaces it (the
 *   adapter must map `recurrence.seriesId` and `recurrence.recurrenceId`).
 * - `following`: the series is split there (UNTIL or COUNT) and the
 *   following half gets the edit; its overrides move to it, or are dropped
 *   when the time changes, since they no longer match its occurrences.
 * - `all`: the series gets the edit, shifted by as much as this occurrence
 *   moved; a time change drops the overrides, as calendar apps do.
 *
 * `types`: the item types, so an all-day item made timed without an end
 * lasts its type's `defaultDuration` (60 minutes with no type).
 *
 * @example
 * const change = updateChange(lectures, lectureAdapter, { occurrence, scope: 'following', changes: { start, end } }, 'Europe/Berlin');
 */
export function updateChange<T>(items: readonly T[], adapter: SchedulerAdapter<T>, request: OccurrenceEdit<T>, zone: string, types: readonly SchedulerItemType<T>[] = []): SchedulerItemChange<T> {
    // Resolved only when needed: an item of an unknown type warns, and most edits never read its length.
    const timedLength = (): number => resolveItemType(request.occurrence.item, adapter, types)?.defaultDuration ?? DEFAULT_DURATION;
    const moved = asMove(request, writtenZone(adapter, request, zone), timedLength);
    const { occurrence } = moved;
    const series = findSeries(items, adapter, occurrence, zone);
    const scope = effectiveScope(moved.scope, series);
    const base = { kind: 'update' as const, scope, occurrenceKey: occurrence.key };
    const edit = { ...moved, changes: screened(series, moved, scope, adapter, zone) };
    if (series === undefined || (scope === 'this' && occurrence.isOverride)) {
        const changes = series === undefined ? edit.changes : withoutSeriesFields(edit.changes);
        return { ...base, before: [occurrence.item], after: [adapter.write(occurrence.item, changes, zone)] };
    }
    if (scope === 'this') return { ...base, before: [], after: [newOverride(series, occurrence, edit.changes, adapter, zone)] };
    if (scope === 'all') return { ...base, ...updateAll(series, edit, adapter, zone) };
    return { ...base, ...updateFollowing(series, edit, adapter, zone) };
}

/**
 * The changes of an edit, or a refusal. An edit form re-sends what the item
 * holds: that is dropped, so a no-op never pins a zone or writes a field the
 * adapter does not map.
 * - Its zone and whether it is all-day: an override's own, else the series'.
 * - Its rule and dates: the series' for any occurrence of a series, the
 *   override's included, since a form shows the series' repeat rule there as
 *   calendar apps do (an override stores none, so its own empty ones would
 *   read as clearing the series'); a single item's own, or none.
 * Of a series occurrence, a real change is refused for `all` and `following`;
 * for `this`, a zone change on an all-day or unzoned series, or one that
 * leaves the occurrence with no zone.
 */
function screened<T>(series: Series<T> | undefined, edit: OccurrenceEdit<T>, scope: SchedulerScope | undefined, adapter: SchedulerAdapter<T>, zone: string): SchedulerWrite<T> {
    const { timeZone, allDay, ...rest } = edit.changes;
    const held = edit.occurrence.item;
    const zoneChanged = zoneChanges(adapter.timeZone(held), timeZone, zone);
    const kindChanged = allDay !== undefined && allDay !== adapter.allDay(held);
    if (series !== undefined) {
        const fixed = series.source.dateOnly === true || adapter.timeZone(series.item) === undefined || timeZone === null;
        const refused = refusal(zoneChanged, kindChanged, scope, fixed);
        if (refused !== undefined) throw new RangeError(refused);
    }
    const shown = series?.source ?? adapter.recurrence(held, zone) ?? {};
    const kept = withoutStoredShape(rest, shown);
    if (series !== undefined && scope === 'this' && SERIES_SHAPE.some(field => kept[field] !== undefined)) throw new RangeError(RULE_REFUSED);
    return { ...kept, ...(zoneChanged ? { timeZone } : {}), ...(kindChanged ? { allDay } : {}) };
}

/**
 * A rule and dates re-sent as stored (an edit form sends the whole item) are
 * no change: a rule taken as changed drops a series' overrides, stale dates
 * would undo the shift a move gives them, and a single item's empty ones
 * would write fields the adapter may not map.
 */
function withoutStoredShape<T>(changes: SchedulerWrite<T>, stored: StoredShape): SchedulerWrite<T> {
    const kept = { ...changes };
    if (kept.rrule !== undefined && sameRule(kept.rrule, stored.rrule)) delete kept.rrule;
    if (kept.exdates !== undefined && sameDates(kept.exdates, stored.exdates ?? [])) delete kept.exdates;
    if (kept.rdates !== undefined && sameDates(kept.rdates, stored.rdates ?? [])) delete kept.rdates;
    return kept;
}

const SERIES_SHAPE = ['rrule', 'exdates', 'rdates'] as const;

/** A stored rule and its dates: a series' source, or a single item's own recurrence. */
interface StoredShape {
    rrule?: string;
    exdates?: readonly number[];
    rdates?: readonly number[];
}

/**
 * The same rule, however it is spelled: part order, list order, repeated
 * list entries and the RFC defaults `INTERVAL=1` and `WKST=MO` do not count.
 */
function sameRule(sent: string | null, stored: string | undefined): boolean {
    if (sent === null || stored === undefined) return (sent ?? undefined) === stored;
    return canonicalRule(sent) === canonicalRule(stored);
}

function canonicalRule(text: string): string {
    try {
        const parsed = parseRRule(text);
        const { interval, wkst, byDay, byMonthDay, byMonth, bySetPos, ...rest } = parsed;
        // ordinal × 7 + weekday is unique per BYDAY entry, so equal ranks are the same entry.
        const days = byDay && uniqueSorted(byDay, day => (day.ordinal ?? 0) * 7 + day.weekday);
        const numbers = (list: number[] | undefined): number[] | undefined => list && uniqueSorted(list, value => value);
        return formatRRule({
            ...rest,
            interval: interval === 1 ? undefined : interval,
            wkst: wkst === MONDAY ? undefined : wkst,
            byDay: days, byMonthDay: numbers(byMonthDay), byMonth: numbers(byMonth), bySetPos: numbers(bySetPos),
        });
    } catch {
        // A rule that does not parse has no other spelling to match: only the same text is the same rule.
        return text;
    }
}

const MONDAY = 1;

/** `list` ordered by `rank`, each rank once. */
function uniqueSorted<V>(list: readonly V[], rank: (value: V) => number): V[] {
    const byRank = new Map(list.map(value => [rank(value), value]));
    return [...byRank.keys()].sort((a, b) => a - b).map(key => byRank.get(key) as V);
}

/** The same dates, in any order, a repeated one counted once. */
function sameDates(a: readonly number[], b: readonly number[]): boolean {
    const ordered = (dates: readonly number[]): number[] => [...new Set(dates)].sort((x, y) => x - y);
    const [left, right] = [ordered(a), ordered(b)];
    return left.length === right.length && left.every((date, index) => date === right[index]);
}

/**
 * Why an edit is refused, if it is. `fixed`: the occurrence's recurrence id
 * names it only in the zone the series is read in (a date, a floating time of
 * an unzoned series, or one left with no zone, read in the calendar's).
 */
function refusal(zoneChanged: boolean, kindChanged: boolean, scope: SchedulerScope | undefined, fixed: boolean): string | undefined {
    if (scope === 'this') return zoneChanged && fixed ? FIXED_ZONE_REFUSED : undefined;
    if (zoneChanged) return ZONE_REFUSED;
    return kindChanged ? KIND_REFUSED : undefined;
}

/**
 * Whether writing `next` changes the zone a series is read in (`stored`, else
 * the calendar's `zone`), or takes a zoned series' zone away (it would float).
 */
function zoneChanges(stored: string | undefined, next: string | null | undefined, zone: string): boolean {
    if (next === undefined) return false;
    if (next === null) return stored !== undefined;
    return next !== (stored ?? zone);
}

function newOverride<T>(series: Series<T>, occurrence: Occurrence<T>, changes: SchedulerWrite<T>, adapter: SchedulerAdapter<T>, zone: string): T {
    const recurrence = adapter.config.recurrence;
    if (!recurrence?.seriesId || !recurrence.recurrenceId) {
        throw new RangeError('Editing one occurrence of a series needs `recurrence.seriesId` and `recurrence.recurrenceId` in the adapter, to store the moved occurrence');
    }
    return adapter.write(series.item, {
        start: occurrence.start, end: occurrence.end,
        ...withoutSeriesFields(changes),
        ...seriesWrite(adapter, { exdates: [], rdates: [] }),
        id: newItemId(), seriesId: series.source.seriesId, recurrenceId: occurrence.originalStart,
    }, zone);
}

type Sides<T> = Pick<SchedulerItemChange<T>, 'before' | 'after'>;

function updateAll<T>(series: Series<T>, edit: OccurrenceEdit<T>, adapter: SchedulerAdapter<T>, zone: string): Sides<T> {
    const write = seriesEdit(adapter, edit, series.source);
    const rewritten = adapter.write(series.item, write, zone);
    // Decided by what the series is written, not by the drag: an all-day series moved a few hours (from a timed override) keeps its days.
    if (reshapes(write, series.source)) return { before: [series.item, ...series.overrides.map(override => override.item)], after: [rewritten] };
    const orphans = series.overrides.filter(override => !stillGenerates(series.source, write, override.recurrenceId)).map(override => override.item);
    // A value edit started from an override shows on that override too; the other overrides keep their own values.
    const acted = edit.occurrence.isOverride && !orphans.includes(edit.occurrence.item) ? [edit.occurrence.item] : [];
    return { before: [series.item, ...orphans, ...acted], after: [rewritten, ...acted.map(item => adapter.write(item, withoutSeriesFields(edit.changes), zone))] };
}

function updateFollowing<T>(series: Series<T>, edit: OccurrenceEdit<T>, adapter: SchedulerAdapter<T>, zone: string): Sides<T> {
    const { at } = series;
    const followingId = newItemId();
    const { original, following } = splitAt(series.source, at, followingId);
    const kept = adapter.write(series.item, seriesWrite(adapter, original), zone);
    // The new half is its own series: a master that names itself as its series (an ICS UID) must not hand that name on.
    const ownSeries = adapter.config.recurrence?.seriesId ? { seriesId: followingId } : {};
    const split = adapter.write(series.item, { ...seriesWrite(adapter, following), ...ownSeries, id: followingId, start: following.start, end: following.end }, zone);
    const write = seriesEdit(adapter, edit, following);
    const moved = adapter.write(split, write, zone);
    const later = series.overrides.filter(override => override.recurrenceId >= at);
    const acted = (item: T): SchedulerWrite<T> => (edit.occurrence.isOverride && adapter.id(item) === edit.occurrence.id ? withoutSeriesFields(edit.changes) : {});
    const live = reshapes(write, following) ? [] : later.filter(override => stillGenerates(following, write, override.recurrenceId));
    const repointed = live.map(({ item }) => adapter.write(item, { ...acted(item), ...ownSeries }, zone));
    return { before: [series.item, ...later.map(override => override.item)], after: [kept, moved, ...repointed] };
}

// ── Delete ──

/**
 * The change for deleting one occurrence.
 * - A single item: it is removed.
 * - `this`: the occurrence's start becomes an EXDATE of the series (and an
 *   override of it is removed).
 * - `following`: the series ends just before it; later overrides are removed.
 * - `all`: the series and its overrides are removed.
 *
 * @example
 * const change = deleteChange(lectures, lectureAdapter, { occurrence, scope: 'this' }, 'Europe/Berlin');
 */
export function deleteChange<T>(items: readonly T[], adapter: SchedulerAdapter<T>, request: OccurrenceDelete<T>, zone: string): SchedulerItemChange<T> {
    const { occurrence } = request;
    const series = findSeries(items, adapter, occurrence, zone);
    const scope = effectiveScope(request.scope, series);
    const base = { kind: 'delete' as const, scope, occurrenceKey: occurrence.key };
    if (series === undefined) return { ...base, before: [occurrence.item], after: [] };
    const { at } = series;
    const overridesFrom = (from: number): T[] => series.overrides.filter(override => override.recurrenceId >= from).map(override => override.item);
    if (scope === 'all') return { ...base, before: [series.item, ...overridesFrom(-Infinity)], after: [] };
    if (scope === 'following') {
        const { original } = splitAt(series.source, at, newItemId());
        const ended = adapter.write(series.item, seriesWrite(adapter, original), zone);
        return { ...base, before: [series.item, ...overridesFrom(at)], after: [ended] };
    }
    if (!adapter.config.recurrence?.exdates) throw new RangeError('Deleting one occurrence of a series needs `recurrence.exdates` in the adapter, to store the cancelled date');
    const excluded = adapter.write(series.item, { exdates: [...series.source.exdates, at] }, zone);
    const override = series.overrides.filter(candidate => candidate.recurrenceId === at).map(candidate => candidate.item);
    return { ...base, before: [series.item, ...override], after: [excluded] };
}

// ── Copying a range ──

/** Options of `copyRange`. */
export interface CopyRangeOptions<T> {
    /** The display zone: copies move by whole days on its wall clock. */
    zone: string;
    /** Copies only the items this accepts. */
    filter?: (item: T) => boolean;
    /** New keys for the copies, per dimension: `{ worker: { w01: 'w13' } }`. A key not listed stays. */
    dimensionRemap?: Readonly<Record<string, Readonly<Record<string, string>>>>;
}

/** Whole local days from the day of `from` to the day of `to`. */
function daysBetween(from: number, to: number, zone: string): number {
    const dayOf = (at: number): number => {
        const { year, month, day } = zonedParts(at, zone);
        return utcOf(year, month, day);
    };
    // Both are UTC midnights, so the difference is a whole number of days; rounding only absorbs float error.
    return Math.round((dayOf(to) - dayOf(from)) / DAY);
}

/**
 * The dimensions whose keys `dimensionRemap` changes on `item`, each key
 * once: a dimension it leaves as it is is not written, so a remap never
 * touches a field it does not change.
 */
function remappedKeys<T>(item: T, adapter: SchedulerAdapter<T>, dimensionRemap: Readonly<Record<string, Readonly<Record<string, string>>>>): Record<string, string[]> {
    const changed: Record<string, string[]> = {};
    for (const [dimension, remap] of Object.entries(dimensionRemap)) {
        const keys = adapter.dimensionKeys(item, dimension);
        const mapped = [...new Set(keys.map(key => (Object.hasOwn(remap, key) ? remap[key] : key)))].filter(key => key !== '');
        if (mapped.length !== keys.length || mapped.some((key, index) => key !== keys[index])) changed[dimension] = mapped;
    }
    return changed;
}

/** Whether `item` belongs to a series: it recurs, or it overrides one occurrence of a series. */
function inSeries<T>(item: T, adapter: SchedulerAdapter<T>, zone: string): boolean {
    const recurrence = adapter.recurrence(item, zone);
    return recurrence !== undefined && (recurs(recurrence) || recurrence.recurrenceId !== undefined);
}

/**
 * The batch that copies the single items starting in `from` to the range
 * starting on the day of `to` (days counted in the display zone): each copy
 * gets a new id and its start moves by that whole number of days on the wall
 * clock of its own zone (else the display zone), so a 07:00 shift stays at
 * 07:00 across a DST change; it keeps its length, as a repeat of it would:
 * an all-day item its whole days (a 23-hour day stays one day), a timed item
 * its hours. Only single items are copied: a recurring item and
 * its overrides never are, even where the series does not reach the target
 * (an every-other-week rule, a COUNT that ends); copy those occurrences as
 * new items when the target should have them. The copies are created in one
 * step.
 *
 * @example
 * const change = copyRange(shifts, shiftAdapter, thisWeek, nextMonday, { zone: 'Europe/Berlin' });
 * this.shifts.update(items => applySchedulerChange(items, change, shiftAdapter));
 */
export function copyRange<T>(items: readonly T[], adapter: SchedulerAdapter<T>, from: Interval, to: number, options: CopyRangeOptions<T>): SchedulerBatchChange<T> {
    const { zone, filter, dimensionRemap = {} } = options;
    const unmapped = Object.keys(dimensionRemap).filter(dimension => !adapter.dimensions.includes(dimension));
    if (unmapped.length > 0) throw new RangeError(`copyRange: the adapter maps no dimension ${unmapped.join(', ')} to remap`);
    const days = daysBetween(from.start, to, zone);
    // An all-day item on day starts moves from day start to day start; any other keeps its times of day.
    const move = (item: T, at: number): number => {
        const itemZone = adapter.timeZone(item) ?? zone;
        const step = adapter.allDay(item) ? dayStep(adapter.start(item, zone), adapter.end(item, zone), itemZone) : addDays;
        return step(at, days, itemZone);
    };
    const copies = items
        .filter(item => {
            const start = adapter.start(item, zone);
            return start >= from.start && start < from.end && !inSeries(item, adapter, zone) && (filter?.(item) ?? true);
        })
        .map(item => {
            const start = move(item, adapter.start(item, zone));
            // A local day lasts 23 to 25 hours, so whole days move like the start; a timed length stays in hours,
            // which keeps a copy into a skipped hour from ending before it starts.
            const end = adapter.allDay(item) ? move(item, adapter.end(item, zone)) : start + adapter.end(item, zone) - adapter.start(item, zone);
            return adapter.write(item, { id: newItemId(), start, end, dimensions: remappedKeys(item, adapter, dimensionRemap) }, zone);
        });
    return { kind: 'batch', changes: copies.length === 0 ? [] : [{ kind: 'create', before: [], after: copies }] };
}
