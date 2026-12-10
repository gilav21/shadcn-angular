/**
 * The built-in rules. Each factory returns a plain `SchedulerRule<T>`; they
 * take `types` and `when` filters, a `severity`, `actions` and a `message`
 * override, and report violations with localized default messages.
 */
import { expandWindows, markingsOn } from './markings';
import type { Interval, MarkingOccurrence } from './markings';
import type { Occurrence } from './occurrences';
import { MINUTE, periodRange, periodStart, segments, splitByPeriod } from './rule-measures';
import type { RulePeriod, Segment } from './rule-measures';
import { compareLevels, formatDays, formatMinutes, formatSpan, formatValue, highestLevel, keysIn, levelEdge, resolveLevels } from './rules';
import type { Duration, ResolvedLevel, RuleAction, RuleContext, RuleLevel, RuleUnit, SchedulerRule, SchedulerSeverity, SchedulerViolation } from './rules';
import type { RuleMessageParams, RuleMessages } from './rules.locales';

/** Options every built-in rule takes. */
export interface BuiltinRuleOptions<T> {
    /** Default: the factory name and its dimension, e.g. `noDoubleBooking:worker`. */
    id?: string;
    label?: string;
    /** Default `'warning'` (`'error'` for `respectBlocks`). */
    severity?: SchedulerSeverity;
    /** Default `['mark']`. */
    actions?: readonly RuleAction[];
    /** Replaces the default message. */
    message?: string | ((violation: SchedulerViolation) => string);
    /** Only items of these types count. */
    types?: readonly string[];
    /** Only items this accepts count. */
    when?: (item: T) => boolean;
}

type MessageKind = Exclude<keyof RuleMessages, 'hours' | 'minutes'>;
type Override = RuleLevel['message'];

/** The rule fields every factory fills the same way. */
function base<T>(options: BuiltinRuleOptions<T>, id: string): Omit<SchedulerRule<T>, 'check'> {
    return { id: options.id ?? id, label: options.label, severity: options.severity, actions: options.actions, types: options.types, when: options.when };
}

function text<T>(ctx: RuleContext<T>, kind: MessageKind, params: Partial<RuleMessageParams>): string {
    return ctx.messages[kind]({ key: '', value: '', bound: '', when: '', label: '', ...params });
}

/** The first given override (a level's, then the rule's) replaces the default message. */
function withMessage(violation: SchedulerViolation, ...overrides: Override[]): SchedulerViolation {
    const override = overrides.find(candidate => candidate !== undefined);
    if (override === undefined) return violation;
    return { ...violation, message: typeof override === 'string' ? override : override(violation) };
}

/** A value that reached a level: what a levelled violation is built from. */
interface Reached<T> {
    level: ResolvedLevel;
    key: string | undefined;
    value: number;
    range: Interval;
    occurrences: readonly Occurrence<T>[];
    unit: RuleUnit;
    message: string;
    instanceId?: string;
}

function levelViolation<T>(ctx: RuleContext<T>, options: BuiltinRuleOptions<T>, reached: Reached<T>): SchedulerViolation {
    const { level } = reached;
    const violation = ctx.violation({
        message: reached.message,
        occurrences: reached.occurrences,
        key: reached.key,
        range: reached.range,
        value: reached.value,
        bound: levelEdge(level),
        unit: reached.unit,
        severity: level.level.severity,
        actions: level.level.actions ?? options.actions,
        level: { index: level.index, label: level.level.label },
        instanceId: reached.instanceId,
    });
    return withMessage(violation, level.level.message, options.message);
}

// ── Concurrency ──

/** Options of `concurrency`. */
export interface ConcurrencyOptions<T> extends BuiltinRuleOptions<T> {
    dimension: string;
    /** What each level means; the highest level reached wins for each stretch of time. */
    levels: readonly RuleLevel[];
    /** Sums this per item instead of counting items (students in a lecture). */
    weight?: (item: T) => number;
}

interface Stretch<T> extends Segment<T> {
    value: number;
    levels: ResolvedLevel[];
}

interface LevelSpan<T> {
    level: ResolvedLevel;
    start: number;
    end: number;
    value: number;
    active: Set<Occurrence<T>>;
}

function extend<T>(span: LevelSpan<T>, stretch: Stretch<T>): void {
    span.end = stretch.end;
    span.value = Math.max(span.value, stretch.value);
    for (const occurrence of stretch.active) span.active.add(occurrence);
}

/** Joins the stretches where each level holds into connected spans. */
function levelSpans<T>(stretches: readonly Stretch<T>[]): LevelSpan<T>[] {
    const open = new Map<number, LevelSpan<T>>();
    const spans: LevelSpan<T>[] = [];
    for (const stretch of stretches) {
        for (const level of stretch.levels) {
            const current = open.get(level.index);
            if (current?.end === stretch.start) {
                extend(current, stretch);
            } else {
                const span: LevelSpan<T> = { level, start: stretch.start, end: stretch.end, value: stretch.value, active: new Set(stretch.active) };
                open.set(level.index, span);
                spans.push(span);
            }
        }
    }
    return spans;
}

const touching = (a: Interval, b: Interval): boolean => a.start <= b.end && b.start <= a.end;

const holdsAll = <T>(outer: LevelSpan<T>, inner: LevelSpan<T>): boolean => [...inner.active].every(occurrence => outer.active.has(occurrence));

/**
 * Drops a lower level's span next to a higher one that already holds every
 * item in it, so each item reports the highest level it reaches: an item
 * that only reaches the lower level keeps its violation.
 */
function highestSpans<T>(spans: readonly LevelSpan<T>[]): LevelSpan<T>[] {
    return spans.filter(span => !spans.some(other => compareLevels(other.level, span.level) < 0 && touching(other, span) && holdsAll(other, span)));
}

/** The largest value still allowed below a level: "4 of max 3" for a level at 4. */
function allowed(level: ResolvedLevel): number {
    const edge = levelEdge(level);
    return level.atLeast === undefined ? edge : edge - 1;
}

function concurrencyRule<T>(options: ConcurrencyOptions<T>, id: string, kind: MessageKind): SchedulerRule<T> {
    const { dimension, levels, weight } = options;
    const valueOf = (stretch: Segment<T>): number => (weight ? stretch.active.reduce((sum, occurrence) => sum + weight(occurrence.item), 0) : stretch.active.length);
    const keyViolations = (ctx: RuleContext<T>, key: string, list: readonly Occurrence<T>[]): SchedulerViolation[] => {
        const stretches = segments(list).map(segment => {
            const value = valueOf(segment);
            const top = highestLevel(resolveLevels(levels, key, segment.start, ctx.keyData(dimension, key)), value);
            return { ...segment, value, levels: top ? [top] : [] };
        });
        return highestSpans(levelSpans(stretches)).map(span => {
            const range = { start: span.start, end: span.end };
            const message = text(ctx, kind, {
                key, value: formatValue(span.value, 'count', ctx.messages), bound: formatValue(allowed(span.level), 'count', ctx.messages), when: formatSpan(range, ctx.zone, ctx.locale),
            });
            return levelViolation(ctx, options, { level: span.level, key, value: span.value, range, occurrences: [...span.active], unit: 'count', message });
        });
    };
    return {
        ...base(options, id),
        groupBy: dimension,
        check: ctx => ctx.byKey(dimension).flatMap(([key, list]) => keyViolations(ctx, key, list)),
    };
}

/**
 * Counts how many items of each key overlap at every instant (or sums their
 * `weight`) and reports each connected span where a level is the highest
 * reached. A lower level's span is dropped when a touching higher span holds
 * all its items, so each item reports the highest level it reaches. A span
 * reports the bound of its first instant. Touching items do not overlap; a
 * zero-length item counts at its instant. An item with several keys counts
 * for each.
 *
 * @example
 * concurrency({ dimension: 'room', weight: l => groupSize[l.groupId], levels: [{ atLeast: room => seats[room] + 1, severity: 'error' }] })
 */
export function concurrency<T>(options: ConcurrencyOptions<T>): SchedulerRule<T> {
    return concurrencyRule(options, `concurrency:${options.dimension}`, 'concurrent');
}

/** Options of `noDoubleBooking`. */
export interface NoDoubleBookingOptions<T> extends BuiltinRuleOptions<T> {
    dimension: string;
}

/**
 * Two items of the same key at the same time: `concurrency` with one level
 * at 2. An item with several keys (two teachers) counts for each of them.
 *
 * @example noDoubleBooking({ dimension: 'worker', severity: 'error' })
 */
export function noDoubleBooking<T>(options: NoDoubleBookingOptions<T>): SchedulerRule<T> {
    const level: RuleLevel = { atLeast: 2, severity: options.severity ?? 'warning', actions: options.actions };
    return concurrencyRule({ ...options, levels: [level] }, `noDoubleBooking:${options.dimension}`, 'doubleBooked');
}

// ── Gaps ──

/** Options of `minGap`. */
export interface MinGapOptions<T> extends BuiltinRuleOptions<T> {
    dimension: string;
    /** The rest needed between consecutive items of a key, or a function of the pair (travel time). */
    minutes: number | ((previous: T, next: T) => number);
    /** Levels on the gap in minutes (e.g. `below: 660` notify, `below: 480` block). Default: one level below `minutes`. */
    levels?: readonly RuleLevel[];
    /** How far to look for the previous item. Default `minutes` either side, or one day for a pair function. */
    lookaround?: Duration;
}

/** Each item with the item before it, when they do not overlap (an overlap is a double booking, not a gap). */
function consecutivePairs<T>(list: readonly Occurrence<T>[]): [Occurrence<T>, Occurrence<T>][] {
    const pairs: [Occurrence<T>, Occurrence<T>][] = [];
    let previous: Occurrence<T> | undefined;
    for (const occurrence of list) {
        if (previous && occurrence.start >= previous.end) pairs.push([previous, occurrence]);
        if (!previous || occurrence.end > previous.end) previous = occurrence;
    }
    return pairs;
}

/** Far enough back to find the previous item of any gap a level can flag: the largest fixed bound, else a day. */
function gapLookaround<T>(options: MinGapOptions<T>): Duration {
    const bounds = options.levels?.flatMap(level => [level.atLeast, level.atMost, level.above, level.below]) ?? [options.minutes];
    const fixed = bounds.filter(bound => bound !== undefined);
    return fixed.every(bound => typeof bound === 'number') ? { minutes: Math.max(0, ...fixed) } : { days: 1 };
}

/**
 * Too little time between consecutive items of a key (rest between shifts,
 * travel between sites). The gap is measured from the end of the latest
 * earlier item; touching items have a gap of 0.
 *
 * @example minGap({ dimension: 'worker', minutes: 11 * 60 })
 */
export function minGap<T>(options: MinGapOptions<T>): SchedulerRule<T> {
    const { dimension, minutes } = options;
    const levelsFor = (previous: Occurrence<T>, next: Occurrence<T>): readonly RuleLevel[] =>
        options.levels ?? [{ below: typeof minutes === 'number' ? minutes : minutes(previous.item, next.item), severity: options.severity ?? 'warning' }];
    const pairViolation = (ctx: RuleContext<T>, key: string, [previous, next]: [Occurrence<T>, Occurrence<T>]): SchedulerViolation[] => {
        const gap = (next.start - previous.end) / MINUTE;
        const level = highestLevel(resolveLevels(levelsFor(previous, next), key, previous.end, ctx.keyData(dimension, key)), gap);
        if (!level) return [];
        const range = { start: previous.end, end: next.start };
        const message = text(ctx, 'gap', { key, value: formatMinutes(gap, ctx.messages), bound: formatMinutes(levelEdge(level), ctx.messages), when: formatSpan(range, ctx.zone, ctx.locale) });
        return [levelViolation(ctx, options, { level, key, value: gap, range, occurrences: [previous, next], unit: 'minutes', message })];
    };
    return {
        ...base(options, `minGap:${dimension}`),
        groupBy: dimension,
        lookaround: options.lookaround ?? gapLookaround(options),
        check: ctx => ctx.byKey(dimension).flatMap(([key, list]) => consecutivePairs(list).flatMap(pair => pairViolation(ctx, key, pair))),
    };
}

// ── Totals per period ──

/** Options of `maxPerPeriod`. */
export interface MaxPerPeriodOptions<T> extends BuiltinRuleOptions<T> {
    dimension: string;
    /** A day, week or month of the display zone (weeks start on `weekStartsOn`). */
    period: RulePeriod;
    /** More than this is a violation. */
    max: number;
    /** `minutes` (split at period boundaries) or `count` (items by their start). Default `minutes`. */
    measure?: 'minutes' | 'count';
    /** Levels on the total, replacing the single level above `max`. */
    levels?: readonly RuleLevel[];
}

interface PeriodTotal<T> {
    period: Interval;
    value: number;
    occurrences: Occurrence<T>[];
}

function addTo<T>(totals: Map<number, PeriodTotal<T>>, period: Interval, value: number, occurrence: Occurrence<T>): void {
    const total = totals.get(period.start) ?? { period, value: 0, occurrences: [] };
    total.value += value;
    total.occurrences.push(occurrence);
    totals.set(period.start, total);
}

function periodTotals<T>(list: readonly Occurrence<T>[], options: MaxPerPeriodOptions<T>, ctx: RuleContext<T>): PeriodTotal<T>[] {
    const clock = { zone: ctx.zone, weekStartsOn: ctx.weekStartsOn };
    const totals = new Map<number, PeriodTotal<T>>();
    for (const occurrence of list) {
        if (options.measure === 'count') {
            const start = periodStart(occurrence.start, options.period, clock);
            addTo(totals, periodRange({ start, end: start + 1 }, options.period, clock), 1, occurrence);
            continue;
        }
        for (const share of splitByPeriod(occurrence, options.period, clock)) {
            if (share.minutes > 0) addTo(totals, share.period, share.minutes, occurrence);
        }
    }
    return [...totals.values()].sort((a, b) => a.period.start - b.period.start);
}

/**
 * Too many minutes (or items) of a key in a day, week or month of the
 * display zone. Minutes are split at period boundaries, so a night 22:00–06:00
 * gives 2 h to one day and 6 h to the next; items are counted in the period
 * they start in. The rule reads the whole periods the view touches.
 *
 * @example maxPerPeriod({ dimension: 'group', period: 'day', max: 1, measure: 'count' }) // one exam a day
 */
export function maxPerPeriod<T>(options: MaxPerPeriodOptions<T>): SchedulerRule<T> {
    const { dimension, period, max } = options;
    const unit: RuleUnit = options.measure === 'count' ? 'count' : 'minutes';
    const levels = options.levels ?? [{ above: max, severity: options.severity ?? 'warning' }];
    const totalViolation = (ctx: RuleContext<T>, key: string, total: PeriodTotal<T>): SchedulerViolation[] => {
        const level = highestLevel(resolveLevels(levels, key, total.period.start, ctx.keyData(dimension, key)), total.value);
        if (!level) return [];
        const message = text(ctx, 'perPeriod', {
            key, value: formatValue(total.value, unit, ctx.messages), bound: formatValue(unit === 'count' ? allowed(level) : levelEdge(level), unit, ctx.messages), when: formatDays(total.period, ctx.zone, ctx.locale),
        });
        return [levelViolation(ctx, options, { level, key, value: total.value, range: total.period, occurrences: total.occurrences, unit, message })];
    };
    return {
        ...base(options, `maxPerPeriod:${dimension}:${period}`),
        groupBy: dimension,
        lookaround: (range, clock) => periodRange(range, period, clock),
        check: ctx => ctx.byKey(dimension).flatMap(([key, list]) => periodTotals(list, options, ctx).flatMap(total => totalViolation(ctx, key, total))),
    };
}

/** Options of `maxMinutesPerPeriod`. */
export type MaxMinutesPerPeriodOptions<T> = Omit<MaxPerPeriodOptions<T>, 'measure'>;

/**
 * `maxPerPeriod` measuring minutes: "at most 40 h a week".
 *
 * @example maxMinutesPerPeriod({ dimension: 'worker', period: 'week', max: 40 * 60 })
 */
export function maxMinutesPerPeriod<T>(options: MaxMinutesPerPeriodOptions<T>): SchedulerRule<T> {
    return maxPerPeriod({ ...options, id: options.id ?? `maxMinutesPerPeriod:${options.dimension}:${options.period}`, measure: 'minutes' });
}

// ── One item at a time ──

/** Options of `duration`. */
export interface DurationOptions<T> extends BuiltinRuleOptions<T> {
    /** Shorter than this many minutes is a violation. */
    min?: number;
    /** Longer than this many minutes is a violation. */
    max?: number;
}

/**
 * An item shorter than `min` or longer than `max` minutes. An end before the
 * start reads as zero length, so `min` catches it.
 *
 * @example duration({ min: 15, max: 4 * 60 })
 */
export function duration<T>(options: DurationOptions<T>): SchedulerRule<T> {
    const severity = options.severity ?? 'warning';
    const levels: RuleLevel[] = [];
    if (options.min !== undefined) levels.push({ below: options.min, severity, label: 'tooShort' });
    if (options.max !== undefined) levels.push({ above: options.max, severity, label: 'tooLong' });
    return {
        ...base(options, 'duration'),
        perItem: true,
        check: ctx => ctx.occurrences.flatMap(occurrence => {
            const minutes = (occurrence.end - occurrence.start) / MINUTE;
            const level = highestLevel(resolveLevels(levels, '', occurrence.start, undefined), minutes);
            if (!level) return [];
            const kind = level.level.label === 'tooShort' ? 'tooShort' : 'tooLong';
            const message = text(ctx, kind, { value: formatMinutes(minutes, ctx.messages), bound: formatMinutes(levelEdge(level), ctx.messages) });
            const instanceId = `${options.id ?? 'duration'}|${level.index}|${occurrence.key}`;
            return [levelViolation(ctx, options, { level, key: undefined, value: minutes, range: occurrence, occurrences: [occurrence], unit: 'minutes', message, instanceId })];
        }),
    };
}

/** Whether `item` lies wholly inside one of the (merged) windows. */
function insideOne(item: Interval, windows: readonly Interval[]): boolean {
    return windows.some(open => open.start <= item.start && item.end <= open.end);
}

/** Options of `withinWindows`. */
export interface WithinWindowsOptions<T> extends BuiltinRuleOptions<T> {
    /** The dimension whose keys have windows (a doctor's hours). Omit for one set of windows for everything (opening hours). */
    dimension?: string;
    /** The available time of a key (`undefined` without a dimension) over the evaluation range. */
    windows: (key: string | undefined, range: Interval) => readonly Interval[];
}

/**
 * An item that is not wholly inside one of its key's available windows
 * (touching windows count as one). An item without a key in the dimension is
 * left to `requireDimension`.
 *
 * @example withinWindows({ dimension: 'doctor', windows: (doctor, range) => expandWindows(hours[doctor], range, zone) })
 */
export function withinWindows<T>(options: WithinWindowsOptions<T>): SchedulerRule<T> {
    const { dimension } = options;
    const id = options.id ?? (dimension === undefined ? 'withinWindows' : `withinWindows:${dimension}`);
    return {
        ...base(options, id),
        groupBy: dimension,
        perItem: true,
        check(ctx) {
            const merged = new Map<string | undefined, Interval[]>();
            const windowsOf = (key: string | undefined): Interval[] => {
                const windows = merged.get(key) ?? expandWindows(options.windows(key, ctx.range), ctx.range, ctx.zone);
                merged.set(key, windows);
                return windows;
            };
            return ctx.occurrences.flatMap(occurrence => {
                const keys = dimension === undefined ? [undefined] : keysIn(occurrence, dimension);
                return keys
                    .filter(key => !insideOne(occurrence, windowsOf(key)))
                    .map(key => withMessage(ctx.violation({
                        message: text(ctx, 'outsideWindows', { key: key ?? '', when: formatSpan(occurrence, ctx.zone, ctx.locale) }),
                        occurrences: [occurrence], key, dimension, range: occurrence, instanceId: `${id}|${key ?? ''}|${occurrence.key}`,
                    }), options.message));
            });
        },
    };
}

/** Options of `requireDimension`. */
export interface RequireDimensionOptions<T> extends BuiltinRuleOptions<T> {
    dimension: string;
}

/**
 * An item with no key in `dimension`: an unassigned shift, a lecture without a room.
 *
 * @example requireDimension({ dimension: 'worker', severity: 'info' })
 */
export function requireDimension<T>(options: RequireDimensionOptions<T>): SchedulerRule<T> {
    const { dimension } = options;
    const id = options.id ?? `requireDimension:${dimension}`;
    return {
        ...base(options, id),
        perItem: true,
        check: ctx => ctx.occurrences
            .filter(occurrence => keysIn(occurrence, dimension).length === 0)
            .map(occurrence => withMessage(ctx.violation({
                message: text(ctx, 'unassigned', { label: options.label ?? dimension, when: formatSpan(occurrence, ctx.zone, ctx.locale) }),
                occurrences: [occurrence], dimension, range: occurrence, instanceId: `${id}|${occurrence.key}`,
            }), options.message)),
    };
}

function blockViolation<T>(ctx: RuleContext<T>, options: BuiltinRuleOptions<T>, id: string, occurrence: Occurrence<T>, block: MarkingOccurrence): SchedulerViolation {
    const { marking } = block;
    const dimension = marking.dimension;
    // A block on a whole dimension (no keys) is reported against the item's first key in it.
    const key = dimension === undefined ? undefined : keysIn(occurrence, dimension).find(candidate => marking.keys?.includes(candidate) ?? true);
    return withMessage(ctx.violation({
        message: text(ctx, 'blocked', { label: marking.label ?? marking.id, when: formatSpan(occurrence, ctx.zone, ctx.locale) }),
        occurrences: [occurrence], key, dimension, range: occurrence, instanceId: `${id}|${marking.id}|${block.start}|${occurrence.key}`,
    }), options.message);
}

/**
 * An item touching a `block` marking that applies to it (a vacation, a lunch
 * break). `shade` markings are never violations. Default severity `error`.
 *
 * @example respectBlocks()
 */
export function respectBlocks<T>(options: BuiltinRuleOptions<T> = {}): SchedulerRule<T> {
    const id = options.id ?? 'respectBlocks';
    return {
        ...base(options, id),
        severity: options.severity ?? 'error',
        perItem: true,
        check: ctx => ctx.occurrences.flatMap(occurrence => markingsOn(occurrence, ctx.markings, 'block').map(block => blockViolation(ctx, options, id, occurrence, block))),
    };
}
