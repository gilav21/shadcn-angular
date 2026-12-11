/**
 * The built-in rules. `defineRule` builds a rule from its shape (what it
 * selects, groups, measures and the levels it reaches); every built-in with
 * levels is a preset of it. Each factory returns a plain `SchedulerRule<T>`;
 * they take `types` and `when` filters, a `severity`, `actions` and a
 * `message` override, and report violations with localized default messages.
 */
import { expandWindows, markingsOn } from './markings';
import type { Interval, MarkingOccurrence, SchedulerWindow } from './markings';
import type { Occurrence } from './occurrences';
import { MINUTE, daysOf, distinctOf, firstParts, idleOf, keysIn, nextPeriod, partsReader, periodRange, periodStart, periodsIn, segments, spanOf, totalOf, totalUnit } from './rule-measures';
import type { PeriodClock, PartsReader, PeriodMeasure, RuleAttribution, RulePeriod, Segment, TotalOf, WindowValue } from './rule-measures';
import { devWarn } from './dev';
import { compareLevels, formatDays, formatMinutes, formatSpan, formatValue, levelEdge, reachedLevels, resolveLevels, widenBy } from './rules';
import type { Duration, ResolvedLevel, RuleAction, RuleBound, RuleCombine, RuleContext, RuleLevel, RuleLookaround, RuleUnit, SchedulerRule, SchedulerSeverity, SchedulerViolation } from './rules';
import type { RuleMessageParams, RuleMessages } from './rules.locales';
import { addDays, startOfDay, zonedParts } from './zoned';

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
    /** Counts only inside these windows: items are cut to them (UC-36). */
    during?: readonly SchedulerWindow[];
    /** Which reached levels apply: the highest (default) or all (UC-35). */
    combine?: RuleCombine;
}

type MessageKind = Exclude<keyof RuleMessages, 'hours' | 'minutes'>;
type Override = RuleLevel['message'];

/** The rule fields every factory fills the same way. */
function base<T>(options: BuiltinRuleOptions<T>, id: string): Omit<SchedulerRule<T>, 'check'> {
    return { id: options.id ?? id, label: options.label, severity: options.severity, actions: options.actions, types: options.types, when: options.when, during: options.during };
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
    /** The dimension of `key`, when the rule's own `groupBy` does not name it. */
    dimension?: string;
    /** The bound named in the violation; default: the level's edge. */
    bound?: number;
    instanceId?: string;
}

/** What a levelled violation falls back to when its level gives no message (its actions fall back to the rule's). */
type RuleDefaults = Pick<BuiltinRuleOptions<unknown>, 'message'>;

function levelViolation<T>(ctx: RuleContext<T>, options: RuleDefaults, reached: Reached<T>): SchedulerViolation {
    const { level } = reached;
    const violation = ctx.violation({
        message: reached.message,
        occurrences: reached.occurrences,
        key: reached.key,
        range: reached.range,
        value: reached.value,
        bound: reached.bound ?? levelEdge(level),
        unit: reached.unit,
        severity: level.level.severity,
        actions: level.level.actions,
        level: { index: level.index, label: level.level.label },
        instanceId: reached.instanceId,
        dimension: reached.dimension,
    });
    return withMessage(violation, level.level.message, options.message);
}

/** A measured value at a level, worded against the level's bound: "4 of max 3", "below the minimum of 16 h". */
function measuredViolation<T>(ctx: RuleContext<T>, options: RuleDefaults, found: Omit<Reached<T>, 'message' | 'unit'> & { unit: RuleUnit; when: string }): SchedulerViolation {
    const { when, ...reached } = found;
    const { unit, value } = reached;
    const wording = limitWording(reached.level, unit);
    const message = text(ctx, wording.kind === 'max' ? 'perPeriod' : wording.kind, {
        key: reached.key ?? '', value: formatValue(value, unit, ctx.messages), bound: formatValue(wording.bound, unit, ctx.messages), when,
    });
    return levelViolation(ctx, options, { ...reached, message });
}

// ── defineRule ──

/** Which items a rule sees (UC-37). */
export interface RuleSelect<T> {
    /** Only items of these types count. */
    types?: readonly string[];
    /** Only items this accepts count. */
    when?: (item: T) => boolean;
    /** Counts only inside these windows: items are cut to them (UC-36). */
    during?: readonly SchedulerWindow[];
}

/** A rule's levels, or each key's own (the `overlap` shorthand's per-key thresholds). */
export type RuleLevels = readonly RuleLevel[] | ((key: string) => readonly RuleLevel[]);

/** What every rule shape takes, whatever it measures. */
export interface RuleDefinitionBase<T> {
    id: string;
    label?: string;
    select?: RuleSelect<T>;
    /** Which reached levels apply: the highest (default) or all (UC-35). */
    combine?: RuleCombine;
    /** The actions of a level that names none. Default `['mark']`. */
    actions?: readonly RuleAction[];
    /** Replaces the default message of a level that has no message of its own. */
    message?: string | ((violation: SchedulerViolation) => string);
}

/**
 * What a rule groups items by (UC-37): a dimension's keys, a key (or keys)
 * computed from the item (`${ward}/${role}`), or, omitted, the whole schedule
 * as one group (licences, a budget). Only a dimension has a key universe and
 * key records.
 */
export type RuleGroupBy<T> = string | ((item: T) => string | readonly string[]);

/** Calendar periods of a zone: the display zone's, or each key's own (a worker's). */
export interface PeriodWindow {
    period: RulePeriod;
    /** Default the display zone. */
    zone?: 'display' | ((key: string) => string);
    /**
     * Where an item counts: its share of each period (`'split'`, the default
     * for time), or all of it in the period it starts (the default for counts
     * and weights) or ends in.
     */
    attribute?: RuleAttribution;
    /** Averages each period with the ones before it over this reference time (EU: 17 weeks). */
    average?: Duration;
}

/** Every window of this length ("any 7 days"): a level reached in any of them is reported once per run of items. */
export interface RollingWindow {
    rolling: Duration;
    attribute?: RuleAttribution;
}

/** A window a measure is read over. */
export type RuleWindow = PeriodWindow | RollingWindow;

type MeasureName = 'concurrent' | 'total' | 'distinct' | 'days' | 'span' | 'idleGap' | 'custom' | 'balance' | 'streak' | 'gap' | 'duration' | 'leadTime' | 'ratio';

/** A measure that names `K` and none of the others, so a definition cannot carry two. */
type Only<K extends MeasureName, M> = M & { [N in Exclude<MeasureName, K>]?: never };

/** How many items of a key overlap at each instant, or the sum of their `weight` (students in a room). */
export interface ConcurrentShape<T> {
    measure: Only<'concurrent', {
        concurrent: 'count' | { weight: (item: T) => number };
        /**
         * Measures the time with no items too (`coverage`): a level with an
         * upper edge and no lower one (too few at once) is then reported as
         * runs of time with no items, empty time included, for the key
         * universe and every key with items. Without it every level is
         * reported on the stretches that have items.
         */
        includeEmpty?: boolean;
    }>;
    groupBy?: RuleGroupBy<T>;
    window?: 'instant';
    /** What each level means; each value reports the levels it reaches. */
    levels: RuleLevels;
}

/** What a rule measures in each window of a key (UC-38). */
export type WindowMeasure<T> =
    /** Minutes, items, or a weight per item. */
    | Only<'total', { total: TotalOf<T> }>
    /** Distinct values of a field (buildings a day). */
    | Only<'distinct', { distinct: string }>
    /** Days with items, in the window's zone. */
    | Only<'days', { days: 'withItems' }>
    /** Minutes from the first start to the last end. */
    | Only<'span', { span: 'minutes' }>
    /** Minutes between consecutive items with none in between, summed over the window: per day, the idle time of a split shift. */
    | Only<'idleGap', { idleGap: 'minutes' }>
    /** Anything: the value of a key (none without `groupBy`) in a window. */
    | Only<'custom', { custom: (ctx: RuleContext<T>, key: string | undefined, window: Interval) => number }>;

/**
 * A value per key and window. With a key universe (the options' `keys`),
 * every key in it and every period of the view is measured, so a key or
 * period with no items reads 0 (UC-40); without one, only windows with items.
 */
export interface WindowedShape<T> {
    measure: WindowMeasure<T>;
    groupBy?: RuleGroupBy<T>;
    window: RuleWindow;
    levels: RuleLevels;
}

/** How far each key's total in a period is from the median of all keys' (fairness, G1): a level flags the outliers. */
export interface BalanceShape<T> {
    measure: Only<'balance', { balance: { of: TotalOf<T> } }>;
    groupBy: RuleGroupBy<T>;
    /** Periods of the display zone: keys are compared with each other, so they share one clock. */
    window: Pick<PeriodWindow, 'period' | 'attribute'>;
    levels: RuleLevels;
}

/** The length of each run of consecutive working days, or of consecutive items that `when` accepts (nights in a row). */
export interface StreakShape<T> {
    measure: Only<'streak', {
        streak: {
            unit: 'day' | 'item';
            when?: (item: T) => boolean;
            /**
             * How far either side of the view a run is read. Default a month, or a day more than the largest
             * fixed bound; a run reaching further is cut there. Sparse items (a weekly duty) need more.
             */
            reach?: Duration;
        };
    }>;
    groupBy?: RuleGroupBy<T>;
    window?: undefined;
    levels: RuleLevels;
}

/** The minutes between consecutive items of a key, against `levels` or each pair's own. */
export type GapShape<T> = {
    groupBy: RuleGroupBy<T>;
    window?: undefined;
} & (
    | { measure: Only<'gap', { gap: 'minutes'; levelsFor?: undefined }>; levels: RuleLevels }
    | {
        measure: Only<'gap', {
            gap: 'minutes';
            /** Each pair's own levels (travel time between two sites), in place of `levels`. */
            levelsFor: (previous: T, next: T) => readonly RuleLevel[];
        }>;
        levels?: undefined;
    }
);

/** Each item's own length in minutes. */
export interface DurationShape {
    measure: Only<'duration', { duration: 'minutes' }>;
    groupBy?: undefined;
    window?: undefined;
    /** Not grouped, so one list for every item. */
    levels: readonly RuleLevel[];
}

/** Minutes from now to each item's start (book at least a day ahead); negative for one that has started. */
export interface LeadTimeShape {
    measure: Only<'leadTime', { leadTime: 'minutes' }>;
    groupBy?: undefined;
    window?: undefined;
    levels: readonly RuleLevel[];
}

/** At each instant, the items `numerator` accepts per item `denominator` accepts (1 senior per 4 juniors); none with no denominator. */
export interface RatioShape<T> {
    measure: Only<'ratio', { ratio: { numerator: (item: T) => boolean; denominator: (item: T) => boolean } }>;
    groupBy?: RuleGroupBy<T>;
    window?: 'instant';
    levels: RuleLevels;
}

/** What a rule measures, per what, and over which window. */
export type RuleMeasureShape<T> = ConcurrentShape<T> | WindowedShape<T> | BalanceShape<T> | StreakShape<T> | GapShape<T> | DurationShape | LeadTimeShape | RatioShape<T>;

/** One rule: the items it selects, grouped and measured over a window, against its levels (UC-37). */
export type RuleDefinition<T> = RuleDefinitionBase<T> & RuleMeasureShape<T>;

/** Each measure's shape, by the name of its measure. */
interface ShapeOf<T> {
    concurrent: ConcurrentShape<T>;
    balance: BalanceShape<T>;
    streak: StreakShape<T>;
    gap: GapShape<T>;
    duration: DurationShape;
    leadTime: LeadTimeShape;
    ratio: RatioShape<T>;
}

type Defined<T, S> = RuleDefinitionBase<T> & S;

function measures<T, K extends keyof ShapeOf<T>>(definition: RuleDefinition<T>, name: K): definition is RuleDefinition<T> & ShapeOf<T>[K] {
    const measure: Partial<Record<MeasureName, unknown>> = definition.measure;
    return measure[name] !== undefined;
}

/** Each key's levels, whether the rule gives one list or one per key. */
function levelsOf(levels: RuleLevels): (key: string) => readonly RuleLevel[] {
    return typeof levels === 'function' ? levels : () => levels;
}

function ruleBase<T>(definition: RuleDefinitionBase<T>): Omit<SchedulerRule<T>, 'check'> {
    const { select = {} } = definition;
    return { id: definition.id, label: definition.label, actions: definition.actions, types: select.types, when: select.when, during: select.during };
}

/** One group of a rule: its key (`''` for the whole schedule) and its items, by start. */
type Group<T> = readonly [string, readonly Occurrence<T>[]];

/** The groups of a rule: a dimension's keys, the keys a function gives each item (each once), or the whole schedule, even empty. */
function groupsOf<T>(ctx: RuleContext<T>, groupBy: RuleGroupBy<T> | undefined): Group<T>[] {
    if (groupBy === undefined) return [['', ctx.occurrences]];
    if (typeof groupBy === 'string') return [...ctx.byKey(groupBy)];
    const groups = new Map<string, Occurrence<T>[]>();
    for (const occurrence of ctx.occurrences) {
        const keys = groupBy(occurrence.item);
        for (const key of new Set(typeof keys === 'string' ? [keys] : keys)) {
            const list = groups.get(key) ?? [];
            list.push(occurrence);
            groups.set(key, list);
        }
    }
    return [...groups];
}

/** The record of a group's key: only a dimension's keys have one. */
function recordOf<T>(ctx: RuleContext<T>, groupBy: RuleGroupBy<T> | undefined, key: string): unknown {
    return typeof groupBy === 'string' ? ctx.keyData(groupBy, key) : undefined;
}

/** The dimension a preview re-runs the rule by, key by key: only a dimension's; any other grouping is re-run whole. */
function dimensionOf<T>(groupBy: RuleGroupBy<T> | undefined): string | undefined {
    return typeof groupBy === 'string' ? groupBy : undefined;
}

/** A violation's key: none for the whole schedule. */
function keyOf<T>(groupBy: RuleGroupBy<T> | undefined, key: string): string | undefined {
    return groupBy === undefined ? undefined : key;
}

const zeroPasses = {
    atLeast: (bound: number): boolean => bound <= 0,
    above: (bound: number): boolean => bound < 0,
    atMost: (bound: number): boolean => bound >= 0,
    below: (bound: number): boolean => bound > 0,
};

/** Whether nothing at all (a value of 0) reaches a level: every edge it has lets 0 through. A bound read from a record is not known here. */
function reachedByZero(level: RuleLevel): boolean {
    return (['atLeast', 'above', 'atMost', 'below'] as const).every(edge => {
        const bound: RuleBound | undefined = level[edge];
        return bound === undefined || (typeof bound === 'number' && zeroPasses[edge](bound));
    });
}

/** Rules already told they measure keys with no items without a key universe. */
const warnedWithoutKeys = new WeakSet<object>();

/**
 * A level reached by nothing (an empty week, a ward nobody covers) can only
 * see the keys it is told about (UC-40): without the options' `keys` for its
 * dimension, keys with no items are not measured, so dev mode names the rule,
 * once.
 */
function warnWithoutKeys<T>(ctx: RuleContext<T>, rule: RuleDefinitionBase<T> & { levels?: RuleLevels }, groupBy: RuleGroupBy<T> | undefined): void {
    const { levels } = rule;
    if (levels !== undefined && typeof levels !== 'function' && levels.some(reachedByZero)) noteWithoutKeys(ctx, rule, groupBy);
}

/** Names the rule, once, when it groups by a dimension the options give no `keys` for. */
function noteWithoutKeys<T>(ctx: RuleContext<T>, rule: RuleDefinitionBase<T>, groupBy: RuleGroupBy<T> | undefined): void {
    if (typeof groupBy !== 'string' || ctx.keys(groupBy) !== undefined || warnedWithoutKeys.has(rule)) return;
    warnedWithoutKeys.add(rule);
    devWarn(`Rule "${rule.id}" can be reached by a key with no items, but no \`keys\` are given for "${groupBy}": keys with no items are not measured.`);
}

/**
 * Builds a rule from its shape: the items it selects, what it groups them by,
 * what it measures (items at once, a total, distinct values, days, a span,
 * idle time, a balance, a streak, the gap between items, an item's length,
 * the lead time, a ratio, or anything), over which window, and the levels
 * that value reaches. Every built-in factory with levels is a preset of this.
 *
 * @example
 * defineRule<Shift>({ id: 'weekly-hours', groupBy: 'worker', measure: { total: 'minutes' }, window: { period: 'week' },
 *     levels: [{ atLeast: 44 * 60, severity: 'warning' }, { above: 48 * 60, severity: 'error', actions: ['block'] }] })
 */
export function defineRule<T>(definition: RuleDefinition<T>): SchedulerRule<T> {
    if (measures(definition, 'concurrent')) return concurrentRule(definition);
    if (measures(definition, 'gap')) return gapRule(definition);
    if (measures(definition, 'duration')) return durationRule(definition);
    if (measures(definition, 'balance')) return balanceRule(definition);
    if (measures(definition, 'streak')) return streakRule(definition);
    if (measures(definition, 'leadTime')) return leadTimeRule(definition);
    if (measures(definition, 'ratio')) return ratioRule(definition);
    return windowedRule(definition);
}

/** A preset's definition fields from the built-in options every factory takes. */
function presetBase<T>(options: BuiltinRuleOptions<T>, id: string): RuleDefinitionBase<T> {
    return {
        id: options.id ?? id,
        label: options.label,
        select: { types: options.types, when: options.when, during: options.during },
        combine: options.combine,
        actions: options.actions,
        message: options.message,
    };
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

interface Measured<T> extends Segment<T> {
    value: number;
}

interface Stretch<T> extends Measured<T> {
    /** The level this stretch reports at: its highest, or with `combine: 'all'` each one it reaches in turn. */
    top: ResolvedLevel;
}

/** One level's report within a conflict: the items whose highest level it is, over every stretch they share. */
interface LevelReport<T> {
    level: ResolvedLevel;
    start: number;
    end: number;
    value: number;
    occurrences: Occurrence<T>[];
}

/** Splits the stretches where some level holds into conflicts: runs with no gap between them. */
function conflicts<T>(stretches: readonly Stretch<T>[]): Stretch<T>[][] {
    const runs: Stretch<T>[][] = [];
    let run: Stretch<T>[] = [];
    for (const stretch of stretches) {
        if (run.length > 0 && run.at(-1)?.end !== stretch.start) {
            runs.push(run);
            run = [];
        }
        run.push(stretch);
    }
    // Every set of stretches holds at least one, so the last run is never empty.
    runs.push(run);
    return runs;
}

function raise<T>(best: Map<Occurrence<T>, ResolvedLevel>, stretch: Stretch<T>): void {
    for (const occurrence of stretch.active) {
        const held = best.get(occurrence);
        if (held === undefined || compareLevels(stretch.top, held) < 0) best.set(occurrence, stretch.top);
    }
}

function widen<T>(report: LevelReport<T>, stretch: Stretch<T>): void {
    report.start = Math.min(report.start, stretch.start);
    report.end = Math.max(report.end, stretch.end);
    report.value = Math.max(report.value, stretch.value);
}

/**
 * Each item of a conflict reports only the highest level it reaches (UC-28):
 * one report per level, holding the items whose highest level it is and
 * spanning every stretch they are in, so a higher report also covers the
 * lead-up at a lower level.
 */
function levelReports<T>(conflict: readonly Stretch<T>[]): LevelReport<T>[] {
    const best = new Map<Occurrence<T>, ResolvedLevel>();
    for (const stretch of conflict) raise(best, stretch);
    const reports = new Map<number, LevelReport<T>>();
    for (const [occurrence, level] of best) {
        const report = reports.get(level.index) ?? { level, start: Infinity, end: -Infinity, value: -Infinity, occurrences: [] };
        reports.set(level.index, report);
        report.occurrences.push(occurrence);
        for (const stretch of conflict.filter(candidate => candidate.active.includes(occurrence))) widen(report, stretch);
    }
    // The rule orders every report, of every set, by start and then level.
    return [...reports.values()];
}

/** How a value is worded against its level: "4 of max 3", "limit of 1.5 reached", "below the minimum of 16 h". */
function limitWording(level: ResolvedLevel, unit: RuleUnit): { kind: 'max' | 'atLimit' | 'belowMin'; bound: number } {
    if (level.atLeast === undefined && level.above === undefined) return { kind: 'belowMin', bound: levelEdge(level) };
    if (level.atLeast === undefined) return { kind: 'max', bound: levelEdge(level) };
    // A whole count reaching 4 allows 3; a fractional weight or a duration has no "one less".
    if (unit === 'count' && Number.isInteger(level.atLeast)) return { kind: 'max', bound: level.atLeast - 1 };
    return { kind: 'atLimit', bound: level.atLeast };
}

/**
 * The stretches the reports are built from: with `'highest'` one set, each
 * stretch at its highest level; with `'all'` one set per level, holding
 * every stretch that reaches it, so each level reports its own conflicts.
 */
function stretchSets<T>(measured: readonly Measured<T>[], combine: RuleCombine | undefined, reached: (stretch: Measured<T>) => ResolvedLevel[]): Stretch<T>[][] {
    const sets = new Map<number, Stretch<T>[]>();
    for (const stretch of measured) {
        for (const top of reached(stretch)) {
            const set = combine === 'all' ? top.index : 0;
            const list = sets.get(set) ?? [];
            list.push({ ...stretch, top });
            sets.set(set, list);
        }
    }
    return [...sets.values()];
}

/** How a concurrency report is worded: items counted (not weighed) against a limit of one at once are double-booked, whichever rule says so. */
function concurrentKind<T>(wording: { kind: 'max' | 'atLimit' | 'belowMin'; bound: number }, weight: ((item: T) => number) | undefined): MessageKind {
    if (wording.kind !== 'max') return wording.kind;
    return wording.bound === 1 && weight === undefined ? 'doubleBooked' : 'concurrent';
}

/** A level that flags too few at once: an upper edge and no lower one. */
const isAbsence = (level: RuleLevel): boolean => level.atLeast === undefined && level.above === undefined && (level.atMost !== undefined || level.below !== undefined);

/** One run of time a level holds: a conflict of items, or a gap with none. */
interface ConcurrentReport<T> {
    level: ResolvedLevel;
    range: Interval;
    value: number;
    occurrences: readonly Occurrence<T>[];
}

function concurrentRule<T>(definition: Defined<T, ConcurrentShape<T>>): SchedulerRule<T> {
    const { groupBy, combine } = definition;
    const { concurrent, includeEmpty = false } = definition.measure;
    const weight = concurrent === 'count' ? undefined : concurrent.weight;
    const levels = levelsOf(definition.levels);
    const weigh = (occurrence: Occurrence<T>): number => (weight ? weight(occurrence.item) : 1);
    // With `includeEmpty`, too-few levels are runs with no items; every other level is reported on the items' stretches.
    const asGap = (level: ResolvedLevel): boolean => includeEmpty && isAbsence(level.level);
    // The levels a value reaches are chosen from all of them before they are routed, so `'highest'` reports one level per value.
    const reachedAt = (ctx: RuleContext<T>, key: string, keyLevels: readonly RuleLevel[], at: number, value: number): ResolvedLevel[] =>
        reachedLevels(resolveLevels(keyLevels, key, at, recordOf(ctx, groupBy, key)), value, combine);
    const presence = (ctx: RuleContext<T>, key: string, keyLevels: readonly RuleLevel[], list: readonly Occurrence<T>[], scan: () => AbsenceScan): ConcurrentReport<T>[] => {
        // Only too-few levels (`coverage`): no stretch can report, so none is measured.
        if (includeEmpty && keyLevels.every(isAbsence)) return [];
        const reached = (stretch: Measured<T>): ResolvedLevel[] => reachedAt(ctx, key, keyLevels, stretch.start, stretch.value).filter(level => !asGap(level));
        const stretches = includeEmpty ? scannedStretches(segments(list), scan()) : segments(list);
        const measured = stretches.map(segment => ({ ...segment, value: segment.active.reduce((sum, occurrence) => sum + weigh(occurrence), 0) }));
        return stretchSets(measured, combine, reached)
            .flatMap(set => conflicts(set).flatMap(levelReports))
            .map(report => ({ level: report.level, range: { start: report.start, end: report.end }, value: report.value, occurrences: report.occurrences }));
    };
    const absence = (ctx: RuleContext<T>, key: string, keyLevels: readonly RuleLevel[], list: readonly Occurrence<T>[], scan: () => AbsenceScan): ConcurrentReport<T>[] => {
        if (!includeEmpty || !keyLevels.some(isAbsence)) return [];
        const reached = (at: number, value: number): ResolvedLevel[] => reachedAt(ctx, key, keyLevels, at, value).filter(asGap);
        const { ranges, hours } = scan();
        return ranges.flatMap(range => absenceGaps(list, weigh, range, hours, reached)).map(gap => ({ ...gap, occurrences: [] }));
    };
    const report = (ctx: RuleContext<T>, key: string, found: ConcurrentReport<T>): SchedulerViolation => {
        const wording = limitWording(found.level, 'count');
        const message = text(ctx, concurrentKind(wording, weight), {
            key, value: formatValue(found.value, 'count', ctx.messages), bound: formatValue(wording.bound, 'count', ctx.messages), when: formatSpan(found.range, ctx.zone, ctx.locale),
        });
        return levelViolation(ctx, definition, { ...found, key: keyOf(groupBy, key), unit: 'count', message });
    };
    return {
        ...ruleBase(definition),
        groupBy: dimensionOf(groupBy),
        check: ctx => {
            const lists = new Map(groupsOf(ctx, groupBy));
            let scanned: AbsenceScan | undefined;
            const scan = (): AbsenceScan => (scanned ??= absenceScan(ctx));
            if (includeEmpty) warnWithoutKeys(ctx, definition, groupBy);
            // Only a rule that measures empty time reports a dimension's keys with no items.
            const keys = includeEmpty && typeof groupBy === 'string' ? groupKeys(ctx, groupBy, lists) : [...lists.keys()];
            return keys.flatMap(key => {
                const list = lists.get(key) ?? [];
                const keyLevels = levels(key);
                const found = [...(list.length > 0 ? presence(ctx, key, keyLevels, list, scan) : []), ...absence(ctx, key, keyLevels, list, scan)];
                found.sort((a, b) => a.range.start - b.range.start || compareLevels(a.level, b.level));
                return found.map(each => report(ctx, key, each));
            });
        },
    };
}

/**
 * Counts how many items of each key overlap at every instant (or sums their
 * `weight`) and reports each conflict (a run of time where a level holds).
 * Each item in it reports only the highest level it reaches: one violation
 * per level, with the items whose highest level it is, spanning every stretch
 * they are in. A level's bound is read where its first item reached it.
 * Touching items do not overlap; a zero-length item counts at its instant. An
 * item with several keys counts for each.
 *
 * @example
 * concurrency({ dimension: 'room', weight: l => groupSize[l.groupId], levels: [{ atLeast: room => seats[room] + 1, severity: 'error' }] })
 */
export function concurrency<T>(options: ConcurrencyOptions<T>): SchedulerRule<T> {
    const { dimension, weight, levels } = options;
    return defineRule<T>({ ...presetBase(options, `concurrency:${dimension}`), groupBy: dimension, measure: { concurrent: weight ? { weight } : 'count' }, levels });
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
    const { dimension } = options;
    const levels: RuleLevel[] = [{ atLeast: 2, severity: options.severity ?? 'warning' }];
    return defineRule<T>({ ...presetBase(options, `noDoubleBooking:${dimension}`), groupBy: dimension, measure: { concurrent: 'count' }, levels });
}

// ── The overlap shorthand ──

/** What the `overlap` shorthand does from a threshold on (UC-29). */
export type OverlapAction = 'mark' | 'notify' | 'confirm' | 'block';

/** A number of items at once, or one per key (a room's seats). */
export type OverlapThreshold = number | ((key: string) => number);

/** The number of items at once from which each action applies. */
export interface OverlapThresholds {
    markAt?: OverlapThreshold;
    notifyAt?: OverlapThreshold;
    confirmAt?: OverlapThreshold;
    blockAt?: OverlapThreshold;
}

/** Per dimension: an action from two items at once on, or a threshold per action. */
export type OverlapConfig = Readonly<Record<string, OverlapAction | OverlapThresholds>>;

/**
 * Each action's severity and the actions it adds, weakest first. A refused or
 * confirmed overlap that is still stored (loaded data, a confirmed save) stays
 * marked, so `confirm` and `block` mark too.
 */
const OVERLAP_ACTIONS: readonly { action: OverlapAction; severity: SchedulerSeverity; actions: readonly RuleAction[] }[] = [
    { action: 'mark', severity: 'warning', actions: ['mark'] },
    { action: 'notify', severity: 'info', actions: ['notify'] },
    { action: 'confirm', severity: 'warning', actions: ['mark', 'confirm'] },
    { action: 'block', severity: 'error', actions: ['mark', 'block'] },
];

const ACTION_ORDER: readonly RuleAction[] = ['mark', 'notify', 'confirm', 'block'];
const SEVERITY_RANK: Readonly<Record<SchedulerSeverity, number>> = { info: 0, warning: 1, error: 2 };

const isOverlapAction = (name: string): boolean => OVERLAP_ACTIONS.some(spec => spec.action === name);

/**
 * A literal threshold is a whole count of two or more (an overlap needs two
 * items). A function's result is used as it is: it is the key's own limit, and
 * a mistake there (`seats[room]` without `+ 1`) shows on every booking
 * rather than hiding.
 */
const isThreshold = (threshold: unknown): boolean =>
    threshold === undefined || typeof threshold === 'function' || (Number.isInteger(threshold) && Number(threshold) >= 2);

/** Config read from JSON is not type-checked, so a setting the shorthand cannot read throws when the rules are built. */
function checkSetting(dimension: string, setting: unknown): void {
    if (typeof setting === 'string') {
        if (!isOverlapAction(setting)) throw new RangeError(`overlapRules: unknown action '${setting}'`);
        return;
    }
    if (typeof setting !== 'object' || setting === null) throw new RangeError(`overlapRules: ${dimension} needs an action or thresholds`);
    const entries = Object.entries(setting);
    const unknown = entries.filter(([name]) => !name.endsWith('At') || !isOverlapAction(name.slice(0, -2))).map(([name]) => name);
    if (unknown.length > 0) throw new RangeError(`overlapRules: unknown thresholds ${unknown.join(', ')}`);
    const invalid = entries.filter(([, threshold]) => !isThreshold(threshold)).map(([name]) => name);
    if (invalid.length > 0) throw new RangeError(`overlapRules: ${invalid.join(', ')} must be a count of at least 2 or a function of the key`);
}

function thresholdsOf(dimension: string, setting: OverlapAction | OverlapThresholds): OverlapThresholds {
    checkSetting(dimension, setting);
    if (typeof setting !== 'string') return setting;
    const twoAtOnce: OverlapThresholds = {};
    twoAtOnce[`${setting}At`] = 2;
    return twoAtOnce;
}

/**
 * A key's levels. Each action applies from its threshold on (UC-31), so a
 * level per distinct threshold carries every action reached by then, the
 * highest of their severities, and the strongest action as its label: with
 * `{ blockAt: 2, notifyAt: 3 }` three at once still blocks.
 */
function cumulativeLevels(thresholds: OverlapThresholds, key: string): RuleLevel[] {
    const reaches = OVERLAP_ACTIONS.flatMap(spec => {
        const threshold = thresholds[`${spec.action}At`];
        if (threshold === undefined) return [];
        // A per-key lookup that finds nothing is no threshold for that key.
        const count: unknown = typeof threshold === 'number' ? threshold : threshold(key);
        return [{ ...spec, count: typeof count === 'number' ? count : Number.NaN }];
    });
    const counts = [...new Set(reaches.map(reach => reach.count))].sort((a, b) => a - b);
    return counts.map(count => {
        const reached = reaches.filter(reach => reach.count <= count);
        return {
            atLeast: count,
            severity: reached.reduce<SchedulerSeverity>((top, reach) => (SEVERITY_RANK[reach.severity] > SEVERITY_RANK[top] ? reach.severity : top), 'info'),
            label: reached.at(-1)?.action,
            actions: ACTION_ORDER.filter(action => reached.some(reach => reach.actions.includes(action))),
        };
    });
}

/**
 * The rules of the `overlap` shorthand (UC-31): per dimension, one
 * `concurrency` rule in which each action applies from its threshold on
 * (a level reached keeps the actions of the lower ones). A string acts from
 * two items at once (`'block'` refuses a double booking); a threshold may be
 * a function of the key. The scheduler builds the same rules from its
 * `overlap` input, so a server passing them to `validateSchedule` blocks and
 * notifies exactly where the UI does. A dimension with no threshold gives no
 * rule. A setting the shorthand cannot read throws when the rules are built:
 * an unknown action or threshold name, a setting that is neither, a literal
 * threshold that is not a whole count of two or more.
 *
 * @example
 * const rules = overlapRules<Booking>({ teacher: 'block', room: { notifyAt: 3, blockAt: room => seats[room] + 1 } });
 * const { violations } = validateSchedule(bookings, { adapter, rules, range: week, timeZone: 'Europe/Berlin' });
 */
export function overlapRules<T>(config: OverlapConfig): SchedulerRule<T>[] {
    return Object.entries(config).flatMap(([dimension, setting]) => {
        const thresholds = thresholdsOf(dimension, setting);
        if (Object.values(thresholds).every(threshold => threshold === undefined)) return [];
        return [defineRule<T>({ id: `overlap:${dimension}`, groupBy: dimension, measure: { concurrent: 'count' }, levels: key => cumulativeLevels(thresholds, key) })];
    });
}

// ── Gaps ──

/** What every `minGap` takes, whichever of its limit or levels is given. */
export interface MinGapBase<T> extends BuiltinRuleOptions<T> {
    dimension: string;
}

/** Options of `minGap`: `minutes`, or `levels` in its place (one of the two). */
export type MinGapOptions<T> = MinGapBase<T> & (
    | {
        /** The rest needed between consecutive items of a key, or a function of the pair (travel time). */
        minutes: number | ((previous: T, next: T) => number);
        levels?: undefined;
    }
    | {
        minutes?: undefined;
        /** Levels on the gap in minutes (e.g. `below: 660` notify, `below: 480` block). */
        levels: readonly RuleLevel[];
    }
);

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

/** The bounds of fixed levels, when every one is a number: none for per-key or per-pair levels, or a bound read from a record. */
function fixedBounds(levels: RuleLevels = []): number[] {
    if (typeof levels === 'function') return [];
    const bounds = levels.flatMap(level => [level.atLeast, level.atMost, level.above, level.below]).filter(bound => bound !== undefined);
    return bounds.every((bound): bound is number => typeof bound === 'number') ? bounds : [];
}

/**
 * Far enough back to find the previous item of any gap a level can flag
 * (UC-39: derived, never set): the largest fixed bound, else (no bound, one
 * that is not fixed, levels per key or per pair) a day.
 */
function gapLookaround<T>(definition: Defined<T, GapShape<T>>): Duration {
    // Per-pair levels leave `levels` unset: no fixed bound, so a day.
    const bounds = fixedBounds(definition.levels);
    return bounds.length > 0 ? { minutes: Math.max(...bounds) } : { days: 1 };
}

function gapRule<T>(definition: Defined<T, GapShape<T>>): SchedulerRule<T> {
    const { groupBy, combine } = definition;
    const { levelsFor } = definition.measure;
    const levels = levelsOf(definition.levels ?? []);
    const pairViolations = (ctx: RuleContext<T>, key: string, [previous, next]: [Occurrence<T>, Occurrence<T>]): SchedulerViolation[] => {
        const gap = (next.start - previous.end) / MINUTE;
        const pairLevels = levelsFor ? levelsFor(previous.item, next.item) : levels(key);
        return reachedLevels(resolveLevels(pairLevels, key, previous.end, recordOf(ctx, groupBy, key)), gap, combine)
            .map(level => pairViolation(ctx, key, [previous, next], gap, level));
    };
    const pairViolation = (ctx: RuleContext<T>, key: string, [previous, next]: [Occurrence<T>, Occurrence<T>], gap: number, level: ResolvedLevel): SchedulerViolation => {
        const range = { start: previous.end, end: next.start };
        // A gap is too short below a level's upper edge; a band (8 h to 11 h) names that edge, not its floor.
        const needed = level.below ?? level.atMost ?? levelEdge(level);
        const message = text(ctx, 'gap', { key, value: formatMinutes(gap, ctx.messages), bound: formatMinutes(needed, ctx.messages), when: formatSpan(range, ctx.zone, ctx.locale) });
        return levelViolation(ctx, definition, { level, key, value: gap, range, occurrences: [previous, next], unit: 'minutes', message, bound: needed });
    };
    return {
        ...ruleBase(definition),
        groupBy: dimensionOf(groupBy),
        lookaround: gapLookaround(definition),
        // Two parts of one item (cut by `during`) have no gap between them that the item could rest in.
        check: ctx => groupsOf(ctx, groupBy).flatMap(([key, list]) => consecutivePairs(list)
            .filter(([previous, next]) => previous.key !== next.key)
            .flatMap(pair => pairViolations(ctx, key, pair))),
    };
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
    const severity = options.severity ?? 'warning';
    const id = `minGap:${dimension}`;
    if (typeof minutes === 'function') {
        const levelsFor = (previous: T, next: T): RuleLevel[] => {
            // A pair the lookup does not know is no limit, as a bound that finds nothing.
            const needed: unknown = minutes(previous, next);
            return [{ below: typeof needed === 'number' ? needed : Number.NaN, severity }];
        };
        return defineRule<T>({ ...presetBase(options, id), groupBy: dimension, measure: { gap: 'minutes', levelsFor } });
    }
    return defineRule<T>({ ...presetBase(options, id), groupBy: dimension, measure: { gap: 'minutes' }, levels: options.levels ?? [{ below: minutes, severity }] });
}

// ── Totals per period ──

/** What every total per period takes, whichever of its limit or levels is given. */
export interface PerPeriodBase<T> extends BuiltinRuleOptions<T> {
    dimension: string;
    /** A day, week or month of the display zone (weeks start on `weekStartsOn`). */
    period: RulePeriod;
}

/** A total's limit, or levels in its place (one of the two). */
export type PerPeriodLimit =
    | {
        /** More than this is a violation. */
        max: number;
        levels?: undefined;
    }
    | {
        max?: undefined;
        /** Levels on the total. */
        levels: readonly RuleLevel[];
    };

/** Options of `maxPerPeriod`: `max`, or `levels` in its place. */
export type MaxPerPeriodOptions<T> = PerPeriodBase<T> & PerPeriodLimit & {
    /** `minutes` (split at period boundaries) or `count` (items by their start). Default `minutes`. */
    measure?: PeriodMeasure;
};

/**
 * Too many minutes (or items) of a key in a day, week or month of the
 * display zone. Minutes are split at period boundaries, so a night 22:00–06:00
 * gives 2 h to one day and 6 h to the next; items are counted in the period
 * they start in. The rule reads the whole periods the view touches.
 *
 * @example maxPerPeriod({ dimension: 'group', period: 'day', max: 1, measure: 'count' }) // one exam a day
 */
export function maxPerPeriod<T>(options: MaxPerPeriodOptions<T>): SchedulerRule<T> {
    const { dimension, period } = options;
    return defineRule<T>({
        ...presetBase(options, `maxPerPeriod:${dimension}:${period}`),
        groupBy: dimension,
        measure: { total: options.measure === 'count' ? 'count' : 'minutes' },
        window: { period },
        levels: options.levels ?? [{ above: options.max, severity: options.severity ?? 'warning' }],
    });
}

/** A measured window of a group: the value, what it counted, and where its bounds are read. */
interface Reading<T> extends WindowValue<T> {
    range: Interval;
}

/** One level reached in one window, or in a run of rolling windows. */
interface WindowReport<T> {
    level: ResolvedLevel;
    range: Interval;
    value: number;
    counted: readonly Occurrence<T>[];
}


/** The unit a windowed value is in. */
function windowUnit<T>(measure: WindowMeasure<T>): RuleUnit {
    if (measure.total !== undefined) return totalUnit(measure.total);
    if (measure.days !== undefined) return 'days';
    if (measure.custom !== undefined) return 'value';
    return measure.distinct === undefined ? 'minutes' : 'count';
}

/** Where a window counts an item unless told: time is shared out; counts and weights go where the item starts. */
function attributionOf<T>(total: TotalOf<T> | undefined, frame: { attribute?: RuleAttribution }): RuleAttribution {
    if (frame.attribute !== undefined) return frame.attribute;
    return total === undefined || total === 'minutes' ? 'split' : 'start';
}

/**
 * The periods an average of `range` reads: it and the ones before it, back to
 * `average` before its end. Every key in one zone reads the same ones, and
 * zoned calendar arithmetic is the costly part, so a run keeps them in `known`.
 */
function referencePeriods(range: Interval, frame: PeriodWindow & { average: Duration }, clock: PeriodClock, known: Map<string, Interval[]>): Interval[] {
    const id = `${clock.zone}|${range.start}`;
    const cached = known.get(id);
    if (cached) return cached;
    const { period, average } = frame;
    const from = widenBy({ start: range.end, end: range.end }, average, clock.zone).start;
    const references: Interval[] = [];
    for (let start = range.start; start >= from; start = periodStart(start - 1, period, clock)) references.unshift({ start, end: nextPeriod(start, period, clock.zone) });
    known.set(id, references);
    return references;
}

function periodReadings<T>(frame: PeriodWindow, clock: PeriodClock, visible: Interval, read: (range: Interval) => WindowValue<T>, known: Map<string, Interval[]>): Reading<T>[] {
    const { period, average } = frame;
    // Neighbouring averages share all but one reference period: read each once.
    const reads = new Map<number, WindowValue<T>>();
    const readOnce = (range: Interval): WindowValue<T> => {
        const known = reads.get(range.start) ?? read(range);
        reads.set(range.start, known);
        return known;
    };
    return periodsIn(visible, period, clock).map(range => {
        if (average === undefined) return { range, ...read(range) };
        const references = referencePeriods(range, { ...frame, average }, clock, known);
        const values = references.map(readOnce);
        return {
            range: { start: references[0].start, end: range.end },
            value: values.reduce((sum, each) => sum + each.value, 0) / references.length,
            counted: values.flatMap(each => each.counted),
        };
    });
}

/** Where an item anchors the rolling windows a value can peak in. */
type Anchors = (occurrence: Interval, rolling: Duration, zone: string) => Interval[];

const windowFrom = (start: number, rolling: Duration, zone: string): Interval => ({ start, end: widenBy({ start, end: start }, rolling, zone).end });

/** Minutes peak at item edges: a window starting at an item's start, or ending at its end. */
const edgeAnchors: Anchors = (occurrence, rolling, zone) => [
    windowFrom(occurrence.start, rolling, zone),
    { start: widenBy({ start: occurrence.end, end: occurrence.end }, rolling, zone).start, end: occurrence.end },
];

/**
 * Anything else can also peak in a window that keeps only an item's last
 * instant: a count or a day, and a span or idle time, which grow with how far
 * apart the first and last items lie, not with how much time they hold.
 */
const overlapAnchors: Anchors = (occurrence, rolling, zone) => [
    ...edgeAnchors(occurrence, rolling, zone),
    windowFrom(Math.max(occurrence.start, occurrence.end - 1), rolling, zone),
];

/** The rolling windows a value can peak in, each read once: shifts share their start and end times. */
function rollingReadings<T>(list: readonly Occurrence<T>[], rolling: Duration, zone: string, anchors: Anchors, read: (range: Interval) => WindowValue<T>): Reading<T>[] {
    const distinct = new Map(list.flatMap(occurrence => anchors(occurrence, rolling, zone)).map(range => [`${range.start}|${range.end}`, range]));
    return [...distinct.values()].map(range => ({ range, ...read(range) }));
}

/** The span of what a reading counted: where a run of rolling windows is reported. */
function countedSpan<T>(counted: readonly Occurrence<T>[]): Interval {
    return { start: Math.min(...counted.map(part => part.start)), end: Math.max(...counted.map(part => part.end)) };
}

/**
 * Rolling windows at one level whose counted items overlap are one run: its
 * items, its span, and its furthest value (the highest, or the lowest for a
 * level with only an upper bound).
 */
function mergeRuns<T>(reports: readonly WindowReport<T>[]): WindowReport<T>[] {
    const runs: { run: WindowReport<T>; keys: Set<string>; counted: Occurrence<T>[] }[] = [];
    const sorted = reports.filter(report => report.counted.length > 0).map(report => ({ ...report, range: countedSpan(report.counted) }))
        .sort((a, b) => a.level.index - b.level.index || a.range.start - b.range.start);
    for (const report of sorted) {
        const last = runs.at(-1);
        if (last?.run.level.index === report.level.index && report.range.start < last.run.range.end) {
            const { run } = last;
            for (const part of report.counted.filter(each => !last.keys.has(each.key))) {
                last.keys.add(part.key);
                last.counted.push(part);
            }
            run.range = { start: run.range.start, end: Math.max(run.range.end, report.range.end) };
            run.value = isAbsence(run.level.level) ? Math.min(run.value, report.value) : Math.max(run.value, report.value);
        } else {
            runs.push({ run: { ...report }, keys: new Set(report.counted.map(part => part.key)), counted: [...report.counted] });
        }
    }
    return runs.map(({ run, counted }) => ({ ...run, counted })).sort((a, b) => a.range.start - b.range.start || compareLevels(a.level, b.level));
}

/**
 * Under `combine: 'highest'` an item is reported at its highest level only
 * (UC-35): a run whose items all lie in runs of higher levels is dropped.
 */
function highestRuns<T>(runs: readonly WindowReport<T>[], combine: RuleCombine | undefined): WindowReport<T>[] {
    if (combine === 'all') return [...runs];
    const covered = new Set<string>();
    const kept = new Set<WindowReport<T>>();
    for (const run of [...runs].sort((a, b) => compareLevels(a.level, b.level))) {
        if (run.counted.some(part => !covered.has(part.key))) kept.add(run);
        for (const part of run.counted) covered.add(part.key);
    }
    return runs.filter(run => kept.has(run));
}

/** Whether a rule measures a dimension's keys with no items: only when the options' `keys` say which they are. */
function hasUniverse<T>(ctx: RuleContext<T>, groupBy: RuleGroupBy<T> | undefined): groupBy is string {
    return typeof groupBy === 'string' && ctx.keys(groupBy) !== undefined;
}

/** The keys a windowed rule measures: with a key universe, its keys and then any other with items; else the keys with items. */
function windowKeys<T>(ctx: RuleContext<T>, groupBy: RuleGroupBy<T> | undefined, lists: ReadonlyMap<string, unknown>): string[] {
    return hasUniverse(ctx, groupBy) ? groupKeys(ctx, groupBy, lists) : [...lists.keys()];
}

function windowedRule<T>(definition: Defined<T, WindowedShape<T>>): SchedulerRule<T> {
    const { groupBy, combine, measure, window: frame } = definition;
    const levels = levelsOf(definition.levels);
    const unit = windowUnit(measure);
    const attribute = attributionOf(measure.total, frame);
    const anchors = measure.total === 'minutes' ? edgeAnchors : overlapAnchors;
    const zoneOf = (ctx: RuleContext<T>, key: string): string => ('period' in frame && typeof frame.zone === 'function' ? frame.zone(key) : ctx.zone);
    const valueOf = (ctx: RuleContext<T>, key: string, parts: readonly Occurrence<T>[], range: Interval, zone: string): WindowValue<T> => {
        if (measure.total !== undefined) return totalOf(parts, measure.total);
        if (measure.distinct !== undefined) {
            const field = measure.distinct;
            return distinctOf(parts, item => ctx.get(item, field));
        }
        if (measure.days !== undefined) return daysOf(parts, zone);
        if (measure.span !== undefined) return spanOf(parts);
        if (measure.idleGap !== undefined) return idleOf(parts);
        return { value: measure.custom(ctx, keyOf(groupBy, key), range), counted: parts };
    };
    // One evaluation (one context) reads the same reference periods for every key.
    const knownPeriods = new WeakMap<RuleContext<T>, Map<string, Interval[]>>();
    const readings = (ctx: RuleContext<T>, key: string, list: readonly Occurrence<T>[], measureEmpty: boolean): Reading<T>[] => {
        const zone = zoneOf(ctx, key);
        const parts = partsReader(list);
        const read = (range: Interval): WindowValue<T> => valueOf(ctx, key, parts(range, attribute), range, zone);
        if ('rolling' in frame) return rollingReadings(list, frame.rolling, zone, anchors, read);
        const known = knownPeriods.get(ctx) ?? new Map<string, Interval[]>();
        knownPeriods.set(ctx, known);
        const found = periodReadings(frame, { zone, weekStartsOn: ctx.weekStartsOn }, ctx.visible, read, known);
        // Without a key universe, a window with nothing in it is not measured: it reads 0 only where keys say who is absent.
        return measureEmpty ? found : found.filter(reading => reading.counted.length > 0);
    };
    const reportsOf = (ctx: RuleContext<T>, key: string, list: readonly Occurrence<T>[], measureEmpty: boolean): WindowReport<T>[] => {
        const reports = readings(ctx, key, list, measureEmpty).flatMap(reading =>
            reachedLevels(resolveLevels(levels(key), key, reading.range.start, recordOf(ctx, groupBy, key)), reading.value, combine).map(level => ({ level, ...reading })));
        return 'rolling' in frame ? highestRuns(mergeRuns(reports), combine) : reports;
    };
    const report = (ctx: RuleContext<T>, key: string, found: WindowReport<T>): SchedulerViolation => {
        // A key's own zone words its days as that key counts them.
        const when = 'rolling' in frame ? formatSpan(found.range, ctx.zone, ctx.locale) : formatDays(found.range, zoneOf(ctx, key), ctx.locale);
        return measuredViolation(ctx, definition, { level: found.level, key: keyOf(groupBy, key), value: found.value, range: found.range, occurrences: found.counted, unit, when });
    };
    return {
        ...ruleBase(definition),
        groupBy: dimensionOf(groupBy),
        lookaround: windowLookaround(frame),
        check: ctx => {
            // A rolling window is anchored on items, so a key with none is never measured, keys or not.
            if ('period' in frame) warnWithoutKeys(ctx, definition, groupBy);
            const lists = new Map(groupsOf(ctx, groupBy));
            // The whole schedule is always one group; a dimension's keys with no items are measured with a key universe.
            const measureEmpty = groupBy === undefined || hasUniverse(ctx, groupBy);
            return windowKeys(ctx, groupBy, lists).flatMap(key => reportsOf(ctx, key, lists.get(key) ?? [], measureEmpty).map(found => report(ctx, key, found)));
        },
    };
}

/**
 * How far a windowed rule reads beyond the view (UC-39: derived): a rolling
 * window's length either side; the whole periods the view touches, back to
 * the first period an average reads. A key's own zone moves its period
 * boundaries by up to 26 h (UTC-12 to UTC+14) from the display zone's, so the
 * view is widened by two days, rounded out to whole periods, and widened by
 * two days again: that holds every key period the view touches, whichever way
 * its zone lies and wherever in a period the view starts.
 */
function windowLookaround(frame: RuleWindow): RuleLookaround {
    if ('rolling' in frame) {
        const { rolling } = frame;
        return (range, clock) => widenBy(range, rolling, clock.zone);
    }
    const { period, average, zone } = frame;
    const slack: Duration = typeof zone === 'function' ? { days: 2 } : {};
    return (range, clock) => {
        const whole = widenBy(periodRange(widenBy(range, slack, clock.zone), period, clock), slack, clock.zone);
        const start = average === undefined ? whole.start : periodStart(widenBy(whole, average, clock.zone).start, period, clock);
        return { start, end: whole.end };
    };
}

// ── Balance, streaks, lead time, ratios ──

/** The middle value (the mean of the two middle ones for an even count). */
function median(values: readonly number[]): number {
    const sorted = [...values].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function balanceRule<T>(definition: Defined<T, BalanceShape<T>>): SchedulerRule<T> {
    const { groupBy, combine, window: frame } = definition;
    const { of } = definition.measure.balance;
    const levels = levelsOf(definition.levels);
    const unit = totalUnit(of);
    const attribute = attributionOf(of, frame);
    const dimension = dimensionOf(groupBy);
    const periodReports = (ctx: RuleContext<T>, readers: ReadonlyMap<string, PartsReader<T>>, measureEmpty: boolean, period: Interval): SchedulerViolation[] => {
        // Without `keys`, who is absent from a period is unknown: only the keys with items in it are compared.
        const compared = [...readers].map(([key, read]) => ({ key, ...totalOf(read(period, attribute), of) }))
            .filter(total => measureEmpty || total.counted.length > 0);
        const middle = median(compared.map(total => total.value));
        return compared.flatMap(({ key, value: total, counted }) => {
            const value = Math.abs(total - middle);
            const when = formatDays(period, ctx.zone, ctx.locale);
            return reachedLevels(resolveLevels(levels(key), key, period.start, recordOf(ctx, groupBy, key)), value, combine)
                .map(level => measuredViolation(ctx, definition, { level, key, value, range: period, occurrences: counted, unit, when, dimension }));
        });
    };
    return {
        ...ruleBase(definition),
        // No `groupBy` for previews: each key is measured against all the others, so one key's change moves them all.
        lookaround: (range, clock) => periodRange(range, frame.period, clock),
        // Keys are compared period by period in the display zone: each key's total against the median of all of them.
        check: ctx => {
            noteWithoutKeys(ctx, definition, groupBy);
            const lists = new Map(groupsOf(ctx, groupBy));
            const keys = windowKeys(ctx, groupBy, lists);
            const readers = new Map(keys.map(key => [key, partsReader(lists.get(key) ?? [])]));
            const measureEmpty = hasUniverse(ctx, groupBy);
            const periods = periodsIn(ctx.visible, frame.period, { zone: ctx.zone, weekStartsOn: ctx.weekStartsOn });
            const found = periods.flatMap(period => periodReports(ctx, readers, measureEmpty, period));
            // Reported key by key, period by period, as the other windowed rules are.
            return keys.flatMap(key => found.filter(violation => violation.key === key));
        },
    };
}

/** Runs of consecutive items `accepts` takes; an item it refuses ends a run. */
function itemRuns<T>(items: readonly Occurrence<T>[], accepts: (item: T) => boolean): Occurrence<T>[][] {
    let run: Occurrence<T>[] = [];
    const runs = [run];
    for (const occurrence of items) {
        if (accepts(occurrence.item)) {
            run.push(occurrence);
        } else {
            run = [];
            runs.push(run);
        }
    }
    return runs.filter(run => run.length > 0);
}

/** Runs of consecutive days of the zone on which an item starts (`items` by start), each with its days and items. */
function dayRuns<T>(items: readonly Occurrence<T>[], zone: string): { days: Set<number>; items: Occurrence<T>[] }[] {
    const runs: { days: Set<number>; last: number; items: Occurrence<T>[] }[] = [];
    for (const occurrence of items) {
        const day = startOfDay(occurrence.start, zone);
        const run = runs.at(-1);
        // The same day or the next one continues the run.
        if (run !== undefined && day <= addDays(run.last, 1, zone)) {
            run.days.add(day);
            run.last = day;
            run.items.push(occurrence);
        } else {
            runs.push({ days: new Set([day]), last: day, items: [occurrence] });
        }
    }
    return runs;
}

/** Far enough either side to read a whole run a level can flag: a month, or a day more than the largest fixed bound. */
function streakLookaround(levels: RuleLevels): Duration {
    return { days: Math.max(30, ...fixedBounds(levels)) + 1 };
}

function streakRule<T>(definition: Defined<T, StreakShape<T>>): SchedulerRule<T> {
    const { groupBy, combine } = definition;
    const { unit: step, when = () => true, reach } = definition.measure.streak;
    const levels = levelsOf(definition.levels);
    const unit: RuleUnit = step === 'day' ? 'days' : 'count';
    const runsOf = (ctx: RuleContext<T>, list: readonly Occurrence<T>[]): { value: number; items: Occurrence<T>[] }[] => {
        const items = firstParts(list);
        if (step === 'item') return itemRuns(items, when).map(run => ({ value: run.length, items: run }));
        return dayRuns(items.filter(occurrence => when(occurrence.item)), ctx.zone).map(run => ({ value: run.days.size, items: run.items }));
    };
    const keyStreaks = (ctx: RuleContext<T>, key: string, list: readonly Occurrence<T>[]): SchedulerViolation[] => runsOf(ctx, list).flatMap(({ value, items }) => {
        const range = countedSpan(items);
        const when = formatSpan(range, ctx.zone, ctx.locale);
        return reachedLevels(resolveLevels(levels(key), key, range.start, recordOf(ctx, groupBy, key)), value, combine)
            .map(level => measuredViolation(ctx, definition, { level, key: keyOf(groupBy, key), value, range, occurrences: items, unit, when }));
    });
    return {
        ...ruleBase(definition),
        groupBy: dimensionOf(groupBy),
        lookaround: reach ?? streakLookaround(definition.levels),
        check: ctx => groupsOf(ctx, groupBy).flatMap(([key, list]) => keyStreaks(ctx, key, list)),
    };
}

function leadTimeRule<T>(definition: Defined<T, LeadTimeShape>): SchedulerRule<T> {
    const { combine, levels } = definition;
    return {
        ...ruleBase(definition),
        perItem: true,
        // An item that has already started has no lead time left to check.
        check: ctx => itemLengths(ctx.occurrences).filter(({ range }) => range.start >= ctx.now).flatMap(({ occurrence, range }) => {
            const minutes = (range.start - ctx.now) / MINUTE;
            const when = formatSpan(range, ctx.zone, ctx.locale);
            // The default instance (rule, level, start) does not read the value: it stays the same one as `now` moves on.
            return reachedLevels(resolveLevels(levels, '', range.start, undefined), minutes, combine).map(level => measuredViolation(ctx, definition, {
                level, key: undefined, value: minutes, range, occurrences: [occurrence], unit: 'minutes', when,
            }));
        }),
    };
}

/** The latest report at a level, the one a run at that level continues. */
function latestAt<T>(reports: readonly WindowReport<T>[], index: number): WindowReport<T> | undefined {
    for (let at = reports.length - 1; at >= 0; at--) {
        if (reports[at].level.index === index) return reports[at];
    }
    return undefined;
}

function ratioRule<T>(definition: Defined<T, RatioShape<T>>): SchedulerRule<T> {
    const { groupBy, combine } = definition;
    const { numerator, denominator } = definition.measure.ratio;
    const levels = levelsOf(definition.levels);
    const ratioOf = (active: readonly Occurrence<T>[]): number | undefined => {
        const items = firstParts(active);
        const below = items.filter(occurrence => denominator(occurrence.item)).length;
        return below === 0 ? undefined : items.filter(occurrence => numerator(occurrence.item)).length / below;
    };
    const keyReports = (ctx: RuleContext<T>, key: string, list: readonly Occurrence<T>[]): WindowReport<T>[] => {
        const reports: WindowReport<T>[] = [];
        // Only the view: before it, the items that ended earlier are not loaded. An instant holds no time to staff.
        const { visible } = ctx;
        const stretches = segments(list).map(each => ({ ...each, start: Math.max(each.start, visible.start), end: Math.min(each.end, visible.end) }));
        for (const stretch of stretches.filter(each => each.end > each.start)) {
            const value = ratioOf(stretch.active);
            if (value === undefined) continue;
            for (const level of reachedLevels(resolveLevels(levels(key), key, stretch.start, recordOf(ctx, groupBy, key)), value, combine)) {
                const last = latestAt(reports, level.index);
                // A run continues while the ratio holds: the next stretch at the same level and value.
                if (last?.range.end === stretch.start && last.value === value) {
                    last.range = { start: last.range.start, end: stretch.end };
                    last.counted = firstParts([...last.counted, ...stretch.active]);
                } else {
                    reports.push({ level, range: { start: stretch.start, end: stretch.end }, value, counted: firstParts(stretch.active) });
                }
            }
        }
        return reports;
    };
    return {
        ...ruleBase(definition),
        groupBy: dimensionOf(groupBy),
        check: ctx => groupsOf(ctx, groupBy).flatMap(([key, list]) => keyReports(ctx, key, list).map(found => measuredViolation(ctx, definition, {
            level: found.level, key: keyOf(groupBy, key), value: found.value, range: found.range, occurrences: found.counted, unit: 'ratio', when: formatSpan(found.range, ctx.zone, ctx.locale),
        }))),
    };
}

/** Options of `maxMinutesPerPeriod`. */
export type MaxMinutesPerPeriodOptions<T> = PerPeriodBase<T> & PerPeriodLimit;

/**
 * `maxPerPeriod` measuring minutes: "at most 40 h a week".
 *
 * @example maxMinutesPerPeriod({ dimension: 'worker', period: 'week', max: 40 * 60 })
 */
export function maxMinutesPerPeriod<T>(options: MaxMinutesPerPeriodOptions<T>): SchedulerRule<T> {
    return maxPerPeriod({ ...options, id: options.id ?? `maxMinutesPerPeriod:${options.dimension}:${options.period}`, measure: 'minutes' });
}

// ── One item at a time ──

/** Options of `duration`: `min` and `max`, or `levels` in their place. */
export type DurationOptions<T> = BuiltinRuleOptions<T> & (
    | {
        /** Shorter than this many minutes is a violation. */
        min?: number;
        /** Longer than this many minutes is a violation. */
        max?: number;
        levels?: undefined;
    }
    | {
        min?: undefined;
        max?: undefined;
        /** Levels on the length in minutes. */
        levels: readonly RuleLevel[];
    }
);

/**
 * A true statement about a length that reached a level: shorter than its
 * upper edge when below it, else longer than its lower edge when above it,
 * else at an inclusive edge (a band names its upper edge; a level with no
 * edge is "longer than 0").
 */
function lengthWording(level: ResolvedLevel, minutes: number): { kind: 'tooShort' | 'tooLong' | 'lengthAtLimit'; bound: number } {
    const upper = Math.min(level.below ?? Infinity, level.atMost ?? Infinity);
    // A length is never negative, so a level with no upper edge starts at 0 at the latest.
    const lower = Math.max(level.above ?? -Infinity, level.atLeast ?? -Infinity, Number.isFinite(upper) ? -Infinity : 0);
    if (minutes < upper && Number.isFinite(upper)) return { kind: 'tooShort', bound: upper };
    if (minutes > lower && Number.isFinite(lower)) return { kind: 'tooLong', bound: lower };
    return { kind: 'lengthAtLimit', bound: levelEdge(level) };
}

interface ItemLength<T> {
    occurrence: Occurrence<T>;
    range: Interval;
    minutes: number;
}

/** Each item's length and span: an item cut into parts by `during` is the sum of its parts, from the first to the last. */
function itemLengths<T>(occurrences: readonly Occurrence<T>[]): ItemLength<T>[] {
    const lengths = new Map<string, ItemLength<T>>();
    for (const occurrence of occurrences) {
        const minutes = (occurrence.end - occurrence.start) / MINUTE;
        const held = lengths.get(occurrence.key);
        if (held) {
            held.minutes += minutes;
            held.range = { start: held.range.start, end: Math.max(held.range.end, occurrence.end) };
        } else {
            lengths.set(occurrence.key, { occurrence, range: { start: occurrence.start, end: occurrence.end }, minutes });
        }
    }
    return [...lengths.values()];
}

/**
 * An item shorter than `min` or longer than `max` minutes, or the highest of
 * `levels` its length reaches. An end before the start reads as zero length,
 * so `min` catches it.
 *
 * @example duration({ min: 15, max: 4 * 60 })
 * @example duration({ levels: [{ below: 15, severity: 'info', actions: ['notify'] }, { above: 8 * 60, severity: 'error', actions: ['block'] }] })
 */
export function duration<T>(options: DurationOptions<T>): SchedulerRule<T> {
    const severity = options.severity ?? 'warning';
    const limits: RuleLevel[] = [];
    if (options.min !== undefined) limits.push({ below: options.min, severity, label: 'tooShort' });
    if (options.max !== undefined) limits.push({ above: options.max, severity, label: 'tooLong' });
    return defineRule<T>({ ...presetBase(options, 'duration'), measure: { duration: 'minutes' }, levels: options.levels ?? limits });
}

function durationRule<T>(definition: Defined<T, DurationShape>): SchedulerRule<T> {
    const { id, combine, levels } = definition;
    return {
        ...ruleBase(definition),
        perItem: true,
        check: ctx => itemLengths(ctx.occurrences).flatMap(({ occurrence, range, minutes }) =>
            reachedLevels(resolveLevels(levels, '', range.start, undefined), minutes, combine).map(level => {
                const wording = lengthWording(level, minutes);
                const message = text(ctx, wording.kind, { value: formatMinutes(minutes, ctx.messages), bound: formatMinutes(wording.bound, ctx.messages) });
                const instanceId = `${id}|${level.index}|${occurrence.key}`;
                return levelViolation(ctx, definition, { level, key: undefined, value: minutes, range, occurrences: [occurrence], unit: 'minutes', message, instanceId, bound: wording.bound });
            })),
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

/** Options of `coverage`. */
export interface CoverageOptions<T> extends BuiltinRuleOptions<T> {
    dimension: string;
    /**
     * The fewest items a key needs at once (nurses on a ward). A function of
     * the key and the instant is read at every item edge and every whole hour
     * of the display zone, so a minimum may change on the hour (3 at night, 2 by day).
     */
    min: RuleBound;
}

const HOUR = 60 * MINUTE;

/**
 * Every instant strictly inside the range where the display zone's wall-clock
 * hour changes. Clocks change on a whole local hour, so an hourly step from
 * that day's local midnight lands on every hour up to the day's clock change
 * and on the change itself; after a half-hour change (Lord Howe Island) it
 * lands on hh:30, so its floor, the whole hour, is read too. Each day starts
 * the step again from its own midnight, so the drift never reaches the next
 * day's change.
 */
function wholeHours(range: Interval, zone: string): number[] {
    const hours = new Set<number>();
    const inside = (instant: number): boolean => instant > range.start && instant < range.end;
    let day = startOfDay(range.start, zone);
    while (day < range.end) {
        const next = addDays(day, 1, zone);
        for (let at = day; at < next && at < range.end; at += HOUR) {
            const candidates = [at, at - zonedParts(at, zone).minute * MINUTE];
            for (const hour of candidates.filter(inside)) hours.add(hour);
        }
        day = next;
    }
    return [...hours];
}

/** Where the count or the minimum can change: the range's edges, each item's edges and each whole hour in between. */
function coverageEdges<T>(list: readonly Occurrence<T>[], range: Interval, hours: readonly number[]): number[] {
    const inside = (instant: number): boolean => instant > range.start && instant < range.end;
    const edges = new Set([range.start, range.end, ...hours.filter(inside), ...list.flatMap(occurrence => [occurrence.start, occurrence.end]).filter(inside)]);
    return [...edges].sort((a, b) => a - b);
}

/** Where an absence level is scanned: the range, or with `during` the windows in it, and the whole hours a bound may change on. */
interface AbsenceScan {
    ranges: readonly Interval[];
    hours: readonly number[];
}

function absenceScan<T>(ctx: RuleContext<T>): AbsenceScan {
    // With `during`, only the time inside the windows is scanned.
    return { ranges: ctx.during ? insideRange(ctx.during, ctx.range) : [ctx.range], hours: wholeHours(ctx.range, ctx.zone) };
}

/**
 * The keys a grouped rule reports: the key universe (the options' `keys`) and
 * every key with items, each once, so a key with no items at all is measured
 * too; in a preview, only the compared ones.
 */
function groupKeys<T>(ctx: RuleContext<T>, dimension: string, lists: ReadonlyMap<string, unknown>): string[] {
    const keys = [...new Set([...(ctx.keys(dimension) ?? []), ...lists.keys()])];
    const compared = ctx.comparedKeys;
    return compared === undefined ? keys : keys.filter(key => compared.has(key));
}

/** A run of time one absence level holds: the fewest at once in it, and its one bound. */
interface Gap {
    level: ResolvedLevel;
    range: Interval;
    value: number;
    bound: number;
}

/**
 * The runs of time in `range` where the value at once (items counted, or
 * weighed) reaches an absence level; a zero-length item covers no time. Each
 * level reached has its own runs, so with `combine: 'all'` a deeper shortfall
 * is reported inside a shallower one.
 */
function absenceGaps<T>(list: readonly Occurrence<T>[], weigh: (occurrence: Occurrence<T>) => number, range: Interval, hours: readonly number[], reached: (at: number, value: number) => ResolvedLevel[]): Gap[] {
    const runs = new Map<number, Gap[]>();
    const edges = coverageEdges(list, range, hours);
    const activeAt = sweep(list);
    for (const [index, at] of edges.slice(0, -1).entries()) {
        // Summed afresh at each edge: a running sum of fractional weights would leave rounding residue in empty time.
        const value = activeAt(at).reduce((sum, occurrence) => sum + weigh(occurrence), 0);
        for (const level of reached(at, value)) {
            const gaps = runs.get(level.index) ?? [];
            runs.set(level.index, gaps);
            addToGaps(gaps, { level, range: { start: at, end: edges[index + 1] }, value, bound: levelEdge(level) });
        }
    }
    return [...runs.values()].flat();
}

/** The items active at each instant, asked in increasing order; a zero-length item is never active. */
function sweep<T>(list: readonly Occurrence<T>[]): (at: number) => Occurrence<T>[] {
    const starts = [...list].sort((a, b) => a.start - b.start);
    const ends = [...list].sort((a, b) => a.end - b.end);
    const active = new Set<Occurrence<T>>();
    let started = 0;
    let ended = 0;
    return at => {
        for (; started < starts.length && starts[started].start <= at; started++) active.add(starts[started]);
        for (; ended < ends.length && ends[ended].end <= at; ended++) active.delete(ends[ended]);
        return [...active];
    };
}

/**
 * The stretches as a rule measuring empty time reads them, so stretches and
 * gaps read a bound at the same instants and count the same items: each cut
 * on the scanned ranges' edges and whole hours, and a zero-length item's
 * instant dropped (it covers no time, as in a gap).
 */
function scannedStretches<T>(stretches: readonly Segment<T>[], scan: AbsenceScan): Segment<T>[] {
    const cuts = [...scan.hours, ...scan.ranges.flatMap(range => [range.start, range.end])];
    return stretches.filter(stretch => stretch.end > stretch.start).flatMap(stretch => splitAt(stretch, cuts));
}

/** A stretch cut at each of the instants strictly inside it. */
function splitAt<T>(segment: Segment<T>, cuts: readonly number[]): Segment<T>[] {
    const inside = cuts.filter(cut => cut > segment.start && cut < segment.end).sort((a, b) => a - b);
    const bounds = [segment.start, ...inside, segment.end];
    return bounds.slice(0, -1).map((start, index) => ({ ...segment, start, end: bounds[index + 1] }));
}

/** Extends the last run with a slice that continues it under the same bound, keeping its fewest; else starts a run. */
function addToGaps(gaps: Gap[], slice: Gap): void {
    const last = gaps.at(-1);
    // A run spans one bound: where it changes, the shortfall changes, so a new run starts.
    if (last?.range.end === slice.range.start && last.bound === slice.bound) {
        last.range = { start: last.range.start, end: slice.range.end };
        last.value = Math.min(last.value, slice.value);
    } else {
        gaps.push(slice);
    }
}

/** The windows clipped to `range`. */
function insideRange(windows: readonly Interval[], range: Interval): Interval[] {
    return windows.map(open => ({ start: Math.max(open.start, range.start), end: Math.min(open.end, range.end) }));
}

/**
 * Too few items of a key at once: a ward with fewer nurses than it needs, a
 * help desk left unstaffed. It counts items, not people: one nurse booked
 * twice at once counts twice (`noDoubleBooking` reports that). Each run of time below the minimum is one
 * violation of the key alone, with no items (`occurrenceKeys: []`), its
 * `key` and exact `range`; `evaluateRules(...).byKey` lists them so a view
 * draws them in the key's row. The keys checked are the options' `keys` and
 * every key with items, each once, so a ward with no shifts at all is
 * reported too. The minimum is read at
 * every item edge and every whole hour; a run below one minimum reports the
 * fewest items in it. A run is clipped to the visible range, so one crossing
 * its start gets a new `instanceId` when the range moves.
 *
 * @example coverage({ dimension: 'ward', min: (ward, at) => (isNight(at) ? 3 : 2) })
 */
export function coverage<T>(options: CoverageOptions<T>): SchedulerRule<T> {
    const { dimension, min } = options;
    return defineRule<T>({ ...presetBase(options, `coverage:${dimension}`), groupBy: dimension, measure: { concurrent: 'count', includeEmpty: true }, levels: [{ below: min, severity: options.severity ?? 'warning' }] });
}
