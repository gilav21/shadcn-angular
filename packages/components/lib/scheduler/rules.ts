/**
 * The rules engine. A rule is a plain object whose `check(ctx)` returns
 * violations; the built-in factories (`rules-builtin.ts`) are rules like any
 * other. `evaluateRules` runs them over occurrences, `previewChange` re-runs
 * only what a proposed change can affect, so it is cheap enough for every
 * drag frame.
 */
import type { ItemRecurrence, SchedulerAdapter, SchedulerWrite } from './adapter';
import type { SchedulerChange, SchedulerItemChange } from './changes';
import { devWarn } from './dev';
import type { SchedulerItemType } from './item-types';
import { expandMarkings, expandWindows, intersects } from './markings';
import type { Interval, MarkingOccurrence, SchedulerMarking, SchedulerWindow } from './markings';
import { originalStartOf, recurs, toOccurrences } from './occurrences';
import type { Occurrence, OccurrenceResult } from './occurrences';
import { MINUTE, keysIn, measurePerPeriod } from './rule-measures';
import type { MeasurePerPeriodOptions, PeriodValue } from './rule-measures';
import { ruleMessages } from './rules.locales';
import type { RuleMessages } from './rules.locales';
import type { Weekday } from './types';
import { weekStartFor } from './week-start';
import { addDays } from './zoned';


// ── Types ──

export type SchedulerSeverity = 'error' | 'warning' | 'info';

/**
 * What a violation asks the scheduler to do: `mark` (stays on the item and in
 * the conflicts panel), `notify`, `confirm`, `block`, or a developer's own
 * action name.
 */
export type RuleAction = 'mark' | 'notify' | 'confirm' | 'block' | (string & {});

/** A length of time; days and weeks are calendar days of the display zone. */
export interface Duration {
    weeks?: number;
    days?: number;
    hours?: number;
    minutes?: number;
}

/** What a measured value is counted in. `minutes` are shown as hours and minutes. */
export type RuleUnit = 'count' | 'minutes' | (string & {});

/** A level's bound: fixed, a function of the group key and the instant, or a field of the key's record (`keyData`). */
export type RuleBound = number | ((groupKey: string, at: number) => number) | { fromKey: string; plus?: number };

/**
 * One level of a measurable rule: a range of values and what it means. All
 * given bounds must hold; `atLeast`/`atMost` are inclusive, `above`/`below`
 * exclusive.
 */
export interface RuleLevel {
    atLeast?: RuleBound;
    atMost?: RuleBound;
    above?: RuleBound;
    below?: RuleBound;
    severity: SchedulerSeverity;
    label?: string;
    /** Default `['mark']`. */
    actions?: readonly RuleAction[];
    /** Replaces the rule's message for this level. */
    message?: string | ((violation: SchedulerViolation) => string);
    /** What reaching the level costs a candidate (UC-43): `scoreChange` sums it, so a preference ranks options without blocking any. Default 0. */
    penalty?: number;
}

/**
 * Which way a measured value goes further past its level: `up` for a cap (more
 * hours, more at once), `down` for a minimum (a shorter rest, fewer staff).
 */
export type LevelDirection = 'up' | 'down';

/** The level a violation reached: its place in the rule's list, its label, and which way its value goes further past it. */
export interface ViolationLevel {
    index: number;
    label?: string;
    direction?: LevelDirection;
}

/** A rule broken somewhere: what, where, by which items. */
export interface SchedulerViolation {
    ruleId: string;
    ruleLabel?: string;
    severity: SchedulerSeverity;
    message: string;
    /** Keys of the occurrences involved; empty for a violation of a key alone. */
    occurrenceKeys: string[];
    /** The dimension the rule groups by, when it groups by one. */
    dimension?: string;
    /** The group key (a worker, a room) the violation belongs to. */
    key?: string;
    /** The time range where the rule is broken. */
    range?: Interval;
    actions: RuleAction[];
    /** The level reached, for rules with levels. */
    level?: ViolationLevel;
    /** The measured value and the level edge it crossed, both in `unit`. */
    value?: number;
    bound?: number;
    unit?: RuleUnit;
    /** Stable identity of this violation: rule, level, key and where it starts. */
    instanceId: string;
    /** The level's `penalty`, for `scoreChange`. */
    penalty?: number;
}

/** What `ctx.violation()` takes; the engine fills in the rule, severity and actions. */
export interface ViolationInput<T> {
    message?: string;
    occurrences?: readonly Occurrence<T>[];
    key?: string;
    dimension?: string;
    range?: Interval;
    severity?: SchedulerSeverity;
    actions?: readonly RuleAction[];
    level?: ViolationLevel;
    value?: number;
    bound?: number;
    unit?: RuleUnit;
    instanceId?: string;
    penalty?: number;
}

/** The rule's view of the schedule. */
export interface RuleContext<T> {
    /** The occurrences the rule selects, in the visible range widened by its lookaround. */
    readonly occurrences: readonly Occurrence<T>[];
    /** The evaluation range: the visible range widened by the rule's lookaround. */
    readonly range: Interval;
    /** The visible range; violations wholly outside it are dropped. */
    readonly visible: Interval;
    readonly zone: string;
    readonly weekStartsOn: Weekday;
    readonly now: number;
    readonly locale: string;
    readonly messages: RuleMessages;
    /** The markings expanded over the evaluation range. */
    readonly markings: readonly MarkingOccurrence[];
    readonly adapter: SchedulerAdapter<T>;
    /** Occurrences per key of a dimension, each list sorted by start. Unassigned occurrences are left out. */
    byKey(dimension: string): readonly (readonly [string, readonly Occurrence<T>[]])[];
    /** A mapped field or a property of the item; times in the display zone. */
    get(item: T, field: string): unknown;
    dimensionKeys(item: T, dimension: string): string[];
    /** The key universe of a dimension (the options' `keys`), or undefined when none was given. */
    keys(dimension: string): readonly string[] | undefined;
    /**
     * In a preview, the keys of the rule's `groupBy` whose violations are
     * compared; undefined in a full evaluation. A grouped rule may skip every
     * other key, since what it reports for them is dropped.
     */
    readonly comparedKeys: ReadonlySet<string> | undefined;
    /** The rule's `during` windows over its range, merged; undefined without `during`. Items are already cut to them. */
    readonly during: readonly Interval[] | undefined;
    /** The record of a key (the options' `keyData`). */
    keyData(dimension: string, key: string): unknown;
    /**
     * `measurePerPeriod` over the rule's occurrences, in the display zone and
     * week. They are the visible range's (and the rule's lookaround's), so a
     * rule that needs whole periods sets
     * `lookaround: (range, clock) => periodRange(range, period, clock)`.
     */
    measure(options: Omit<MeasurePerPeriodOptions, 'zone' | 'weekStartsOn'>): Map<string, PeriodValue[]>;
    violation(input: ViolationInput<T>): SchedulerViolation;
}

/**
 * One occurrence a change touches, as it was (`before`, none for one the
 * change creates) and as it becomes (`after`, none for one it deletes): at
 * least one of them. What a change rule judges (UC-42).
 */
export type Touched<T> = { readonly before: Occurrence<T>; readonly after?: Occurrence<T> } | { readonly before?: never; readonly after: Occurrence<T> };

/** The occurrence a touched pair is about: as it becomes, or as it was for one the change deletes. */
export function touchedOccurrence<T>(touched: Touched<T>): Occurrence<T> {
    return touched.before === undefined ? touched.after : (touched.after ?? touched.before);
}

/** What a change rule reads besides the occurrence. */
export interface ChangeAbout<T> {
    /** The change, when the caller has one; a preview of a drag has only occurrences. */
    readonly change?: SchedulerChange<T>;
    /** Who makes the change: the host's `user`. */
    readonly user?: unknown;
}

/** What a change rule judges: one touched occurrence, the change, when and by whom. */
export type ChangeRuleInput<T> = Touched<T> & ChangeAbout<T> & { readonly now: number };

/** How far a rule looks beyond the visible range: a duration either side, or a function of the range. */
export type RuleLookaround = Duration | ((range: Interval, clock: { zone: string; weekStartsOn: Weekday }) => Interval);

/** Where a rule came from: a preset's name (`concurrency`) and the options it was built with. */
export interface RuleSource {
    readonly preset: string;
    readonly options: object;
}

/** A rule: any code can be one. */
export interface SchedulerRule<T> {
    id: string;
    label?: string;
    /** Default severity of the violations it reports. Default `'warning'`. */
    severity?: SchedulerSeverity;
    /** Default actions of its violations. Default `['mark']`. */
    actions?: readonly RuleAction[];
    lookaround?: RuleLookaround;
    /** Only items of these types are in `ctx.occurrences`. */
    types?: readonly string[];
    /** Only items this accepts are in `ctx.occurrences`. */
    when?: (item: T) => boolean;
    /**
     * The rule counts only inside these windows (UC-36): each item is cut to
     * the parts of it inside them, and one outside them all is not seen. An
     * item through two windows is two parts with the same key.
     */
    during?: readonly SchedulerWindow[];
    /**
     * The dimension the rule groups by: each violation it returns carries the
     * `key` it belongs to and depends only on that key's occurrences, so
     * `previewChange` re-runs it for the keys a change touches.
     */
    groupBy?: string;
    /**
     * The rule judges each occurrence on its own (a duration, a missing key,
     * a block), so `previewChange` runs it on the changed occurrences only.
     */
    perItem?: boolean;
    check(ctx: RuleContext<T>): readonly SchedulerViolation[];
    /**
     * Judges a proposed change (UC-42), once for each occurrence it touches
     * that the rule selects. It runs in `previewChange`, `applyWithRules` and
     * `validateChange`, never in an evaluation of stored items, so what it
     * reports gates or marks the change and is gone once the change is done.
     */
    judge?(input: ChangeRuleInput<T>, ctx: RuleContext<T>): readonly SchedulerViolation[];
    /**
     * For a change rule: how far after `now` it can refuse an occurrence
     * (`freezeBefore`'s hours). A series the change writes is judged from its
     * first occurrence to `now` plus the longest of these, whatever range the
     * caller checks.
     */
    judgesAhead?: Duration;
    /** The preset that built the rule and the options it was given (UC-50): what `ruleToConfig` stores. Absent on a hand-written rule. */
    readonly source?: RuleSource;
}

/** Options of the rules engine. */
export interface RulesOptions<T> {
    adapter: SchedulerAdapter<T>;
    /** Display zone: days, weeks and months are counted here. */
    zone: string;
    /** The visible range; violations wholly outside it are not reported. */
    range: Interval;
    /** Default: the locale's first day of the week. */
    weekStartsOn?: Weekday;
    /** "Now" for rules relative to it. Default `Date.now()`. */
    now?: number;
    /** Language of the default messages. Default `'en'`. */
    locale?: string;
    /** Replaces the default messages of `locale`. */
    messages?: RuleMessages;
    /** Markings; each rule sees them expanded over its own evaluation range. */
    markings?: readonly SchedulerMarking[];
    /** The key universe of a dimension, so rules can see keys with no items. */
    keys?: (dimension: string, range: Interval) => readonly string[];
    /** The record of a key, read by `{ fromKey }` bounds. */
    keyData?: (dimension: string, key: string) => unknown;
    /** A rule id listed in some types' `rules` applies only to items of those types. */
    itemTypes?: readonly SchedulerItemType<T>[];
}

/** Result of `evaluateRules`. */
export interface RuleEvaluation {
    violations: SchedulerViolation[];
    /** Each occurrence's violations by occurrence key. */
    byOccurrence: ReadonlyMap<string, readonly SchedulerViolation[]>;
    /**
     * The violations of a key alone (no occurrences, such as a coverage gap),
     * by dimension and then key, for a view to draw in the key's row. A
     * violation is listed when it names its dimension: the rule's `groupBy`,
     * or `dimension` in `ctx.violation`.
     */
    byKey: ReadonlyMap<string, ReadonlyMap<string, readonly SchedulerViolation[]>>;
}

// ── Engine ──

interface Env<T> {
    adapter: SchedulerAdapter<T>;
    zone: string;
    visible: Interval;
    weekStartsOn: Weekday;
    now: number;
    locale: string;
    messages: RuleMessages;
    markings: readonly SchedulerMarking[];
    keys: RulesOptions<T>['keys'];
    keyData: RulesOptions<T>['keyData'];
    /** Rule id → the item types it is restricted to. */
    typesByRule: ReadonlyMap<string, ReadonlySet<string>>;
}

function typesByRule<T>(itemTypes: readonly SchedulerItemType<T>[]): Map<string, Set<string>> {
    const restricted = new Map<string, Set<string>>();
    for (const type of itemTypes) {
        for (const ruleId of type.rules ?? []) {
            const types = restricted.get(ruleId) ?? new Set<string>();
            types.add(type.id);
            restricted.set(ruleId, types);
        }
    }
    return restricted;
}

/**
 * The locale as Intl takes it: `zh_TW` becomes `zh-TW`, and a tag Intl
 * rejects falls back to English, so a bad locale never stops the rules.
 */
function canonicalLocale(locale = 'en'): string {
    try {
        return Intl.getCanonicalLocales(locale.replaceAll('_', '-'))[0];
    } catch {
        // Not a language tag: messages and dates fall back to English.
        return 'en';
    }
}

/** The first day of the week: the options' own, or the locale's. */
function weekStartOf<T>(options: Pick<RulesOptions<T>, 'weekStartsOn' | 'locale'>): Weekday {
    return options.weekStartsOn ?? weekStartFor(canonicalLocale(options.locale));
}

/** How a rule is named in messages. */
const ruleName = <T>(rule: SchedulerRule<T>): string => rule.label ?? rule.id;

function environment<T>(options: RulesOptions<T>): Env<T> {
    const locale = canonicalLocale(options.locale);
    return {
        adapter: options.adapter,
        zone: options.zone,
        visible: options.range,
        weekStartsOn: weekStartOf(options),
        now: options.now ?? Date.now(),
        locale,
        messages: options.messages ?? ruleMessages(locale),
        markings: options.markings ?? [],
        keys: options.keys,
        keyData: options.keyData,
        typesByRule: typesByRule(options.itemTypes ?? []),
    };
}

/** What a rule's range is read from: the visible range and the clock. */
export type RangeOptions<T> = Pick<RulesOptions<T>, 'range' | 'zone' | 'weekStartsOn' | 'locale'>;

/**
 * The range a rule reads: the visible range widened by its lookaround, so a
 * conflict at the edge of the view is still found.
 *
 * @example ruleRange(minGap({ dimension: 'worker', minutes: 660 }), options) // the view ± 11 h
 */
export function ruleRange<T>(rule: Pick<SchedulerRule<T>, 'lookaround'>, options: RangeOptions<T>): Interval {
    const { lookaround } = rule;
    const { range, zone } = options;
    if (lookaround === undefined) return range;
    if (typeof lookaround === 'function') return lookaround(range, { zone, weekStartsOn: weekStartOf(options) });
    return widenBy(range, lookaround, zone);
}

/** Whether `at` is a time a `Date` can hold. */
const isInstant = (at: number): boolean => !Number.isNaN(new Date(at).getTime());

/** A rule's range, checked: a lookaround that throws or reaches past the times a `Date` can hold is the rule's own error. */
function readRange<T>(rule: Pick<SchedulerRule<T>, 'lookaround'>, options: RangeOptions<T>): Interval {
    const range = ruleRange(rule, options);
    if (!isInstant(range.start) || !isInstant(range.end)) throw new RangeError('The rule\'s lookaround reaches past the times a Date can hold');
    return range;
}

/** A rule's range, or none when it cannot be read. */
function readableRange<T>(rule: Pick<SchedulerRule<T>, 'lookaround'>, options: RangeOptions<T>): Interval[] {
    try {
        return [readRange(rule, options)];
    } catch {
        // The rule reports this failure itself when it runs; the other rules' ranges still count.
        return [];
    }
}

/**
 * `range` widened by a duration either side: weeks and days as calendar
 * days of the zone (a DST day is still a day), then hours and minutes.
 *
 * @example widenBy(range, { days: 7 }, 'Europe/Berlin') // a week before and after
 */
export function widenBy(range: Interval, duration: Duration, zone: string): Interval {
    const days = (duration.weeks ?? 0) * 7 + (duration.days ?? 0);
    const extra = ((duration.hours ?? 0) * 60 + (duration.minutes ?? 0)) * MINUTE;
    return { start: addDays(range.start, -days, zone) - extra, end: addDays(range.end, days, zone) + extra };
}

/**
 * The range whose occurrences every rule needs: load (or expand) occurrences
 * over this, then evaluate with the visible range.
 *
 * @example toOccurrences(items, adapter, evaluationRange(rules, options), zone)
 */
export function evaluationRange<T>(rules: readonly SchedulerRule<T>[], options: RangeOptions<T>): Interval {
    return rules.flatMap(rule => readableRange(rule, options)).reduce(
        (union, range) => ({ start: Math.min(union.start, range.start), end: Math.max(union.end, range.end) }),
        options.range,
    );
}

/**
 * Whether `rule` reads `item` of type `type`: its `types` and `when`, and
 * the item types (`itemTypes[].rules`) that limit it.
 *
 * @example ruleSelects(rule, shift, shiftAdapter.type(shift), itemTypes)
 */
export function ruleSelects<T>(rule: Pick<SchedulerRule<T>, 'id' | 'types' | 'when'>, item: T, type: string | undefined, itemTypes: readonly SchedulerItemType<T>[] = []): boolean {
    return selectedBy(rule, item, type, typesByRule(itemTypes).get(rule.id));
}

function selectedBy<T>(rule: Pick<SchedulerRule<T>, 'types' | 'when'>, item: T, type: string | undefined, restricted: ReadonlySet<string> | undefined): boolean {
    if (rule.types && (type === undefined || !rule.types.includes(type))) return false;
    if (restricted && (type === undefined || !restricted.has(type))) return false;
    return rule.when?.(item) ?? true;
}

function selects<T>(rule: SchedulerRule<T>, occurrence: Occurrence<T>, env: Env<T>): boolean {
    return selectedBy(rule, occurrence.item, occurrence.type, env.typesByRule.get(rule.id));
}

const compareText = (a: string, b: string): number => (a < b ? -1 : Number(a > b));
const byStartThenKey = <T>(a: Occurrence<T>, b: Occurrence<T>): number => a.start - b.start || compareText(a.key, b.key);

function groupByKey<T>(occurrences: readonly Occurrence<T>[], dimension: string): [string, Occurrence<T>[]][] {
    const groups = new Map<string, Occurrence<T>[]>();
    for (const occurrence of occurrences) {
        for (const key of keysIn(occurrence, dimension)) {
            const list = groups.get(key) ?? [];
            list.push(occurrence);
            groups.set(key, list);
        }
    }
    return [...groups];
}

function earliestStart<T>(occurrences: readonly Occurrence<T>[]): number | undefined {
    // Folded: a spread of every occurrence a violation names can overflow the stack.
    return occurrences.length === 0 ? undefined : occurrences.reduce((first, occurrence) => Math.min(first, occurrence.start), Infinity);
}

/** Rule, level, key and where the violation starts: the same violation keeps its id across evaluations. */
function defaultInstanceId<T>(rule: SchedulerRule<T>, input: ViolationInput<T>, occurrences: readonly Occurrence<T>[]): string {
    const start = input.range?.start ?? earliestStart(occurrences) ?? '';
    return [rule.id, input.level?.index ?? '', input.key ?? '', start].join('|');
}

/**
 * The occurrences a per-item rule's violation is known by. A per-item rule
 * judges an item, so one item cut by `during` is known by its whole start and
 * its parts merge into one violation. Any other rule judges a window, so its
 * violations keep their parts' starts: one per window, however many items
 * they name.
 */
function identifying<T>(occurrences: readonly Occurrence<T>[], whole: ReadonlyMap<string, Occurrence<T>> | undefined): readonly Occurrence<T>[] {
    if (whole === undefined || new Set(occurrences.map(occurrence => occurrence.key)).size !== 1) return occurrences;
    return occurrences.map(occurrence => whole.get(occurrence.key) ?? occurrence);
}

/** `whole`: the occurrences `during` cut, by key, so one item's parts make one violation. */
function makeViolation<T>(rule: SchedulerRule<T>, input: ViolationInput<T>, whole?: ReadonlyMap<string, Occurrence<T>>): SchedulerViolation {
    const occurrences = input.occurrences ?? [];
    return {
        ruleId: rule.id,
        ruleLabel: rule.label,
        severity: input.severity ?? rule.severity ?? 'warning',
        message: input.message ?? ruleName(rule),
        // Parts of one item (cut by `during`) are still one item of the violation.
        occurrenceKeys: [...new Set(occurrences.map(occurrence => occurrence.key))],
        dimension: input.dimension ?? rule.groupBy,
        key: input.key,
        range: input.range,
        actions: [...(input.actions ?? rule.actions ?? ['mark'])],
        level: input.level,
        value: input.value,
        bound: input.bound,
        unit: input.unit,
        instanceId: input.instanceId ?? defaultInstanceId(rule, input, rule.perItem ? identifying(occurrences, whole) : occurrences),
        penalty: input.penalty,
    };
}

function createContext<T>(rule: SchedulerRule<T>, selection: Selection<T>, env: Env<T>, affected?: ReadonlySet<string>): RuleContext<T> {
    const { occurrences, range, during } = selection;
    const groups = new Map<string, [string, Occurrence<T>[]][]>();
    let markings: MarkingOccurrence[] | undefined;
    return {
        occurrences,
        range,
        visible: env.visible,
        zone: env.zone,
        weekStartsOn: env.weekStartsOn,
        now: env.now,
        locale: env.locale,
        messages: env.messages,
        adapter: env.adapter,
        get markings(): readonly MarkingOccurrence[] {
            markings ??= expandMarkings(env.markings, range, env.zone);
            return markings;
        },
        byKey(dimension) {
            const cached = groups.get(dimension) ?? groupByKey(occurrences, dimension);
            groups.set(dimension, cached);
            return cached;
        },
        get: (item, field) => env.adapter.get(item, field, env.zone),
        dimensionKeys: (item, dimension) => env.adapter.dimensionKeys(item, dimension),
        keys: dimension => env.keys?.(dimension, range),
        comparedKeys: affected,
        during,
        keyData: (dimension, key) => env.keyData?.(dimension, key),
        measure: options => measurePerPeriod(occurrences, { ...options, zone: env.zone, weekStartsOn: env.weekStartsOn }),
        violation: input => makeViolation(rule, input, selection.whole),
    };
}

/** A rule that threw: one error violation naming it, so one bad rule cannot hide the others. */
function ruleFailure<T>(rule: SchedulerRule<T>, error: unknown, env: Env<T>): SchedulerViolation {
    // String(error) keeps the error's type: "TypeError: …" says more than the message alone.
    const reason = String(error);
    devWarn(`Rule "${rule.id}" threw: ${reason}`);
    const message = env.messages.ruleFailed({ key: '', value: reason, bound: '', when: '', label: ruleName(rule) });
    return makeViolation(rule, { message, severity: 'error', actions: ['mark'], instanceId: failureId(rule) });
}

const failureId = <T>(rule: SchedulerRule<T>): string => `${rule.id}|failed`;

/** Whether a violation shows in the visible range: its range, or one of its occurrences, is inside. */
function inView<T>(violation: SchedulerViolation, byKey: ReadonlyMap<string, Occurrence<T>>, visible: Interval): boolean {
    if (violation.range) return intersects(violation.range, visible);
    const involved = violation.occurrenceKeys.map(key => byKey.get(key)).filter(occurrence => occurrence !== undefined);
    return involved.length === 0 || involved.some(occurrence => intersects(occurrence, visible));
}

/** What a rule reads: its occurrences (cut to its windows), its range and its windows. */
interface Selection<T> {
    readonly occurrences: readonly Occurrence<T>[];
    readonly range: Interval;
    readonly during: readonly Interval[] | undefined;
    /** The whole occurrences, by key, when `during` cut them into parts. */
    readonly whole?: ReadonlyMap<string, Occurrence<T>>;
}

/** Runs one rule; `compared` limits a preview's re-run of a grouped rule to the keys a change touches. */
function runRule<T>(rule: SchedulerRule<T>, occurrences: readonly Occurrence<T>[], env: Env<T>, compared?: ReadonlySet<string>): SchedulerViolation[] {
    let during: Interval[] | undefined;
    let whole: Map<string, Occurrence<T>>;
    let selected: Occurrence<T>[];
    let violations: readonly SchedulerViolation[];
    // Everything the rule brings runs here: its lookaround, its `when`, its windows (a bad time or RRULE) and its check fail the rule alone.
    try {
        const range = readRange(rule, { range: env.visible, zone: env.zone, weekStartsOn: env.weekStartsOn });
        // Sorted by start, then key, so what a rule reports never depends on the order the occurrences came in.
        const inRange = occurrences.filter(occurrence => intersects(occurrence, range) && selects(rule, occurrence, env));
        whole = new Map(inRange.map(occurrence => [occurrence.key, occurrence]));
        // Windows reach as far as the items do, so the parts of an item outside the view count as they would inside it.
        during = rule.during && expandWindows(rule.during, extent(range, inRange), env.zone);
        selected = (during ? clipToWindows(inRange, during) : inRange).sort(byStartThenKey);
        violations = rule.check(createContext(rule, { occurrences: selected, range, during, whole }, env, compared));
    } catch (error) {
        return [ruleFailure(rule, error, env)];
    }
    if (rule.groupBy !== undefined && violations.some(violation => violation.key === undefined)) {
        devWarn(`Rule "${rule.id}" groups by "${rule.groupBy}" but returned a violation without a key; previewChange cannot see it.`);
    }
    // Parts merge before the view filters them, so an item's span does not depend on the view; an item is in view while any of it is.
    return (during ? mergeParts(violations) : violations).filter(violation => inView(violation, whole, env.visible));
}

/** `range` widened to every occurrence's whole span. */
function extent<T>(range: Interval, occurrences: readonly Occurrence<T>[]): Interval {
    return occurrences.reduce((all, occurrence) => ({ start: Math.min(all.start, occurrence.start), end: Math.max(all.end, occurrence.end) }), range);
}

/**
 * One violation per instance and items: a per-item rule under `during` judges
 * each part of an item, so the parts' violations are one, spanning them all.
 */
function mergeParts(violations: readonly SchedulerViolation[]): SchedulerViolation[] {
    const merged = new Map<string, SchedulerViolation>();
    for (const violation of violations) {
        const id = JSON.stringify([violation.instanceId, violation.occurrenceKeys]);
        const held = merged.get(id);
        merged.set(id, held ? { ...held, range: spanOf(held.range, violation.range) } : violation);
    }
    return [...merged.values()];
}

const spanOf = (a?: Interval, b?: Interval): Interval | undefined => (a && b ? { start: Math.min(a.start, b.start), end: Math.max(a.end, b.end) } : a);

/** Each occurrence cut to the windows it meets; one that meets none is dropped. */
function clipToWindows<T>(occurrences: readonly Occurrence<T>[], windows: readonly Interval[]): Occurrence<T>[] {
    return occurrences.flatMap(occurrence => windows
        .filter(open => intersects(occurrence, open))
        .map(open => ({ ...occurrence, start: Math.max(occurrence.start, open.start), end: Math.min(occurrence.end, open.end) })));
}

function indexByKey(violations: readonly SchedulerViolation[]): Map<string, Map<string, SchedulerViolation[]>> {
    const index = new Map<string, Map<string, SchedulerViolation[]>>();
    for (const violation of violations) {
        const { dimension, key } = violation;
        if (violation.occurrenceKeys.length > 0 || dimension === undefined || key === undefined) continue;
        const keys = index.get(dimension) ?? new Map<string, SchedulerViolation[]>();
        const list = keys.get(key) ?? [];
        list.push(violation);
        keys.set(key, list);
        index.set(dimension, keys);
    }
    return index;
}

function indexByOccurrence(violations: readonly SchedulerViolation[]): Map<string, SchedulerViolation[]> {
    const index = new Map<string, SchedulerViolation[]>();
    for (const violation of violations) {
        for (const key of violation.occurrenceKeys) {
            const list = index.get(key) ?? [];
            list.push(violation);
            index.set(key, list);
        }
    }
    return index;
}

/**
 * Runs `rules` over `occurrences` and returns every violation in the visible
 * range, plus each occurrence's violations by key. Each rule reads its own
 * lookaround, so pass occurrences over `evaluationRange(rules, options)`. A
 * rule that throws becomes one `error` violation naming it.
 *
 * @example
 * const { violations, byOccurrence } = evaluateRules(occurrences, [noDoubleBooking({ dimension: 'worker' })], { adapter, zone, range });
 */
export function evaluateRules<T>(occurrences: readonly Occurrence<T>[], rules: readonly SchedulerRule<T>[], options: RulesOptions<T>): RuleEvaluation {
    const env = environment(options);
    const violations = rules.flatMap(rule => runRule(rule, occurrences, env));
    return { violations, byOccurrence: indexByOccurrence(violations), byKey: indexByKey(violations) };
}

/** Options of `validateSchedule`: the rules' options with the rules themselves and the display zone. */
export interface ValidateScheduleOptions<T> extends Omit<RulesOptions<T>, 'zone'> {
    rules: readonly SchedulerRule<T>[];
    /** The zone days and weeks are counted in, as the scheduler's `timeZone`. */
    timeZone: string;
}

/**
 * Checks stored items against rules in one call, with no Angular: places them
 * over the range the rules read (skip markings applied) and evaluates. A
 * server runs it on the same items, rules and options as the scheduler, so it
 * reports the violations the UI shows; with no cap on the occurrences placed,
 * it also reports those past the 5000 a view places. A series' walk still
 * stops after 100,000 periods (a daily rule counted from centuries back); its
 * later occurrences are then not placed. With no rules it reads no item and
 * reports nothing.
 *
 * @example
 * const { violations } = validateSchedule(shifts, { adapter: shiftAdapter, rules: shiftRules, range: week, timeZone: 'Europe/Berlin' });
 * if (violations.some(v => v.severity === 'error')) throw new Error(violations[0].message);
 */
export function validateSchedule<T>(items: readonly T[], options: ValidateScheduleOptions<T>): RuleEvaluation {
    const { rules, timeZone, ...rest } = options;
    const rulesOptions: RulesOptions<T> = { ...rest, zone: timeZone };
    // UC-26: with no rules the scheduler is a plain calendar; no item is even placed.
    if (rules.length === 0) return evaluateRules([], rules, rulesOptions);
    // Every occurrence the rules read, not the first 5000 a view places: a server's verdict is whole.
    const { occurrences } = toOccurrences(items, options.adapter, evaluationRange(rules, rulesOptions), timeZone, options.markings, Number.POSITIVE_INFINITY);
    return evaluateRules(occurrences, rules, rulesOptions);
}

// ── Preview ──

/** The schedule a change is previewed against. */
export interface RulesState<T> {
    occurrences: readonly Occurrence<T>[];
    rules: readonly SchedulerRule<T>[];
    options: RulesOptions<T>;
}

/** A proposed change in occurrences: the keys it takes away and the occurrences it puts in their place. */
export interface OccurrenceDelta<T> {
    remove?: readonly string[];
    add?: readonly Occurrence<T>[];
    /** The change itself, for change rules that read it. */
    change?: SchedulerChange<T>;
    /** Who makes the change, for change rules. */
    user?: unknown;
}

/** What a change would do to the violations. */
export interface ViolationDiff {
    added: SchedulerViolation[];
    removed: SchedulerViolation[];
}

function signature(violation: SchedulerViolation): string {
    const { ruleId, instanceId, severity, key, range, value, bound, message } = violation;
    return JSON.stringify([ruleId, instanceId, severity, key, range?.start, range?.end, value, bound, message, [...violation.occurrenceKeys].sort(compareText)]);
}

/**
 * The violations of `after` that `before` does not have, and the other way
 * round: a violation is the same when its rule, instance, key, range, value,
 * bound, message and set of occurrences are.
 *
 * @example const { added, removed } = diffViolations(validateSchedule(stored, options).violations, validateSchedule(next, options).violations);
 */
export function diffViolations(before: readonly SchedulerViolation[], after: readonly SchedulerViolation[]): ViolationDiff {
    const was = new Set(before.map(signature));
    const is = new Set(after.map(signature));
    return { added: after.filter(violation => !was.has(signature(violation))), removed: before.filter(violation => !is.has(signature(violation))) };
}

interface PreviewSides<T> {
    before: readonly Occurrence<T>[];
    after: readonly Occurrence<T>[];
    removed: readonly Occurrence<T>[];
    added: readonly Occurrence<T>[];
}

/** One dimension's side of a preview: the keys the change touches and, on each side, the occurrences that carry one. */
interface TouchedSlice<T> {
    affected: ReadonlySet<string>;
    before: readonly Occurrence<T>[];
    after: readonly Occurrence<T>[];
}

/**
 * The touched occurrences of each dimension, found once per preview and shared by
 * every rule grouped by it: a drag frame then scans the schedule once per
 * dimension, not once per rule.
 */
function touchedSlices<T>(sides: PreviewSides<T>): (dimension: string) => TouchedSlice<T> {
    const slices = new Map<string, TouchedSlice<T>>();
    return dimension => {
        const known = slices.get(dimension);
        if (known) return known;
        const affected = new Set([...sides.removed, ...sides.added].flatMap(occurrence => keysIn(occurrence, dimension)));
        const touches = (occurrence: Occurrence<T>): boolean => keysIn(occurrence, dimension).some(key => affected.has(key));
        // A change with no key in this dimension re-runs none of its rules: nothing to scan for.
        const slice = affected.size === 0 ? { affected, before: [], after: [] } : { affected, before: sides.before.filter(touches), after: sides.after.filter(touches) };
        slices.set(dimension, slice);
        return slice;
    };
}

/** A grouped rule run on the touched keys alone, before and after the change. */
function groupedRuns<T>(rule: SchedulerRule<T>, { affected, before, after }: TouchedSlice<T>, env: Env<T>): [SchedulerViolation[], SchedulerViolation[]] {
    if (affected.size === 0) return [[], []];
    // Only the affected keys' violations are kept (a grouped rule's violations carry their key: see `groupBy`),
    // plus the rule's own failure. Another key's would be the same on both sides and cancel in the diff anyway:
    // the filter only spares the diff that work.
    const failed = failureId(rule);
    const ofAffected = (violation: SchedulerViolation): boolean => (violation.key === undefined ? violation.instanceId === failed : affected.has(violation.key));
    return [runRule(rule, before, env, affected).filter(ofAffected), runRule(rule, after, env, affected).filter(ofAffected)];
}

/**
 * Whether the rule's `when` throws on an item of `list`. Every item is asked, even one outside
 * the rule's range that a full run would not read: comparing whole is exact either way.
 */
function selectionFails<T>(rule: SchedulerRule<T>, list: readonly Occurrence<T>[], env: Env<T>): boolean {
    if (rule.when === undefined) return false;
    try {
        for (const occurrence of list) selects(rule, occurrence, env);
        return false;
    } catch {
        // The full run reports this failure itself; here it only says the shortcut cannot stand in for it.
        return true;
    }
}

function previewRule<T>(rule: SchedulerRule<T>, sides: PreviewSides<T>, sliceOf: (dimension: string) => TouchedSlice<T>, env: Env<T>): ViolationDiff {
    const whole = (): ViolationDiff => diffViolations(runRule(rule, sides.before, env), runRule(rule, sides.after, env));
    const { groupBy } = rule;
    let before: SchedulerViolation[];
    let after: SchedulerViolation[];
    if (rule.perItem) [before, after] = [runRule(rule, sides.removed, env), runRule(rule, sides.added, env)];
    else if (groupBy === undefined) return whole();
    else [before, after] = groupedRuns(rule, sliceOf(groupBy), env);
    // A failing rule is one failure violation in place of all its others, on that side only:
    // the shortcut's partial lists cannot show that, so a failure on either side is compared whole.
    const failed = failureId(rule);
    const fails = (violations: readonly SchedulerViolation[]): boolean => violations.some(violation => violation.instanceId === failed);
    if (fails(before) || fails(after) || selectionFails(rule, sides.before, env) || selectionFails(rule, sides.after, env)) return whole();
    return diffViolations(before, after);
}

/**
 * The violations a proposed change would add and remove, without
 * re-evaluating the whole schedule: a rule that groups by a dimension re-runs
 * only for the keys the change touches, a per-item rule only for the changed
 * occurrences. The result equals the difference of two full evaluations,
 * where a violation is the same when its rule, instance, key, range, value,
 * bound, message and set of occurrences are. A rule that fails on either
 * side, or whose `when` throws on any item, is compared whole. One limit:
 * a grouped or per-item rule is re-run on the changed keys or items only, so
 * a check that throws only on other keys' or items' data, on both sides, is
 * not seen; the full evaluations fail alike and differ by nothing, while the
 * preview shows the change. Such a check breaks `groupBy`'s and `perItem`'s
 * own promise to read only that key or item.
 *
 * @example
 * const { added, removed } = previewChange(state, { remove: [dragged.key], add: [{ ...dragged, start, end }] });
 */
export function previewChange<T>(state: RulesState<T>, delta: OccurrenceDelta<T>): ViolationDiff {
    const env = environment(state.options);
    const taken = new Set(delta.remove ?? []);
    const added = delta.add ?? [];
    const kept = state.occurrences.filter(occurrence => !taken.has(occurrence.key));
    const sides: PreviewSides<T> = {
        before: state.occurrences,
        after: [...kept, ...added],
        removed: state.occurrences.filter(occurrence => taken.has(occurrence.key)),
        added,
    };
    const sliceOf = touchedSlices(sides);
    const diffs = state.rules.map(rule => previewRule(rule, sides, sliceOf, env));
    const judged = judgeTouched(state.rules, touchedBy(sides.removed, added, env.adapter, env.zone), env, { change: delta.change, user: delta.user });
    return { added: [...diffs.flatMap(diff => diff.added), ...judged], removed: diffs.flatMap(diff => diff.removed) };
}

const penaltyOf = (violations: readonly SchedulerViolation[]): number => violations.reduce((sum, violation) => sum + (violation.penalty ?? 0), 0);

/** What a previewed change costs: the penalties of the levels it reaches minus those of the levels it ends. */
export const penaltyDiff = ({ added, removed }: ViolationDiff): number => penaltyOf(added) - penaltyOf(removed);

/**
 * What a candidate change costs (UC-43): the penalties of the levels it
 * reaches minus those of the levels it ends. Lower is better; a preference
 * ("prefers mornings") ranks slots and keys without refusing any.
 *
 * @example const best = slots.toSorted((a, b) => scoreChange(state, moveTo(a)) - scoreChange(state, moveTo(b)));
 */
export function scoreChange<T>(state: RulesState<T>, delta: OccurrenceDelta<T>): number {
    return penaltyDiff(previewChange(state, delta));
}

// ── Change rules ──

/** The item changes a change is made of, batches flattened. */
function itemParts<T>(change: SchedulerChange<T>): SchedulerItemChange<T>[] {
    return change.kind === 'batch' ? change.changes.flatMap(part => itemParts(part)) : [change];
}

/** The original start of the occurrence a change acted on, read from the series it writes; none for a single item or no occurrence. */
function actedOn<T>(part: SchedulerItemChange<T>, adapter: SchedulerAdapter<T>, zone: string): number | undefined {
    const key = part.occurrenceKey;
    if (key === undefined) return undefined;
    return [...part.before, ...part.after].map(item => originalStartOf(item, key, adapter, zone)).find(start => start !== undefined);
}

/**
 * The item's own fields a series' shape is stored in: those named for its
 * rule and dates, and any other the adapter writes along with them (a `patch`
 * behind function accessors, an audit stamp). Found by writing `to`'s shape
 * onto `from`: what that changes is shape, not an edit.
 */
function shapeFields<T>(from: T, to: T, adapter: SchedulerAdapter<T>, zone: string): Set<string> {
    const recurrence = adapter.config.recurrence;
    const fields = new Set<string>();
    for (const accessor of [recurrence?.rrule, recurrence?.exdates, recurrence?.rdates]) if (typeof accessor === 'string') fields.add(accessor);
    const shape = adapter.recurrence(to, zone);
    if (shape === undefined) return fields;
    try {
        for (const field of differingFields(from, adapter.write(from, shapeWrite(adapter, shape), zone))) fields.add(field);
    } catch {
        // An adapter that cannot write the shape back has only its named fields to skip.
    }
    return fields;
}

/** A rule and dates as a write of the fields the adapter maps. */
function shapeWrite<T>(adapter: SchedulerAdapter<T>, shape: ItemRecurrence): SchedulerWrite<T> {
    const recurrence = adapter.config.recurrence;
    return {
        ...(recurrence?.rrule ? { rrule: shape.rrule ?? null } : {}),
        ...(recurrence?.exdates ? { exdates: shape.exdates } : {}),
        ...(recurrence?.rdates ? { rdates: shape.rdates } : {}),
    };
}

const sameValue = (a: unknown, b: unknown): boolean => Object.is(a, b) || JSON.stringify(a) === JSON.stringify(b);

/** The own fields two versions of an item hold different values in. */
function differingFields(from: unknown, to: unknown): string[] {
    const [a, b] = [Object(from), Object(to)];
    return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(field => !sameValue(Reflect.get(a, field), Reflect.get(b, field)));
}

/** Whether two versions of an item differ in a field other than `skip`. */
function editedBeyond<T>(from: T, to: T, skip: ReadonlySet<string>): boolean {
    return differingFields(from, to).some(field => !skip.has(field));
}

const generated = <T>(occurrence: Occurrence<T>): boolean => occurrence.isRecurring && !occurrence.isOverride;

/**
 * The occurrences that differ between two placements, by key: moved, gone,
 * new, or with an item edited. Deleting one occurrence of a series (an
 * EXDATE) or splitting it (an UNTIL) rewrites the series item under every
 * sibling, so a generated occurrence counts as edited only when its series
 * item changed in more than its shape. The data decides, not what the change
 * says it is: a change that calls itself scope `this` and renames the series
 * touches every occurrence.
 */
function touchedBy<T>(before: readonly Occurrence<T>[], after: readonly Occurrence<T>[], adapter: SchedulerAdapter<T>, zone: string): Touched<T>[] {
    // One probe per written series item: every occurrence of it shares the same two versions.
    const shapes = new Map<T, Set<string>>();
    const shapeOf = (from: T, to: T): Set<string> => {
        const fields = shapes.get(to) ?? shapeFields(from, to, adapter, zone);
        shapes.set(to, fields);
        return fields;
    };
    const was = new Set(before.map(occurrence => occurrence.key));
    const is = new Map(after.map(occurrence => [occurrence.key, occurrence]));
    const kept: Touched<T>[] = before.map(occurrence => ({ before: occurrence, after: is.get(occurrence.key) }));
    const created: Touched<T>[] = after.filter(occurrence => !was.has(occurrence.key)).map(occurrence => ({ after: occurrence }));
    const edited = (from: Occurrence<T>, to: Occurrence<T>): boolean => from.item !== to.item && (!generated(from) || !generated(to) || editedBeyond(from.item, to.item, shapeOf(from.item, to.item)));
    const changed = (from: Occurrence<T>, to: Occurrence<T>): boolean => from.start !== to.start || from.end !== to.end || edited(from, to);
    return [...kept, ...created].filter(({ before: from, after: to }) => from === undefined || to === undefined || changed(from, to));
}

function judgeTouched<T>(rules: readonly SchedulerRule<T>[], touched: readonly Touched<T>[], env: Env<T>, about: ChangeAbout<T>): SchedulerViolation[] {
    return rules.flatMap(rule => {
        const { judge } = rule;
        if (judge === undefined) return [];
        // The rule's `when` runs here too, so it fails the rule alone, as its judge does.
        try {
            const judged = touched.filter(({ before, after }) => [before, after].some(occurrence => occurrence !== undefined && selects(rule, occurrence, env)));
            if (judged.length === 0) return [];
            const ctx = createContext(rule, { occurrences: judged.map(touchedOccurrence), range: env.visible, during: undefined }, env);
            return judged.flatMap(each => judge.call(rule, { ...about, ...each, now: env.now }, ctx));
        } catch (error) {
            return [ruleFailure(rule, error, env)];
        }
    });
}

/**
 * Each change rule's refusal of the series whose walk was cut short: what was
 * not placed cannot be judged, so a rule that reads the series refuses the
 * change rather than pass it. A rule reads an item by its type and `when`,
 * so the series item decides, whether or not any of its occurrences was
 * placed. The refusal names the series' first placed occurrence (or its
 * first start), so a `partial` batch can leave out the piece that writes it.
 */
function unjudgedSeries<T>(judges: readonly SchedulerRule<T>[], cut: readonly T[], placed: readonly Occurrence<T>[], env: Env<T>): SchedulerViolation[] {
    return cut.flatMap(series => {
        const id = env.adapter.id(series);
        const named = placed.find(occurrence => !occurrence.isOverride && env.adapter.id(occurrence.item) === id) ?? seriesStart(series, env);
        return judges.filter(rule => readsItem(rule, series, env)).map(rule => makeViolation(rule, {
            message: env.messages.changeUnjudged({ key: '', value: '', bound: '', when: '', label: ruleName(rule) }),
            severity: 'error',
            actions: ['block'],
            occurrences: [named],
            instanceId: `${rule.id}|unjudged|${id}`,
        }));
    });
}

/** Whether `rule` reads `item`; a `when` that throws counts as reading, so a broken filter refuses rather than passes. */
function readsItem<T>(rule: SchedulerRule<T>, item: T, env: Env<T>): boolean {
    try {
        return selectedBy(rule, item, env.adapter.type(item), env.typesByRule.get(rule.id));
    } catch {
        return true;
    }
}

/** A series' first start as an occurrence, to name a series none of whose occurrences was placed. */
function seriesStart<T>(series: T, env: Env<T>): Occurrence<T> {
    const { adapter, zone } = env;
    const id = adapter.id(series);
    const seriesId = adapter.recurrence(series, zone)?.seriesId ?? id;
    const start = adapter.start(series, zone);
    return {
        item: series, id, key: `${seriesId}@${start}`, start, end: adapter.end(series, zone), allDay: adapter.allDay(series), type: adapter.type(series),
        dimensions: {}, isRecurring: true, isOverride: false, seriesId, originalStart: start,
    };
}

/** What a change concerns: the ids of the items it writes and of the series its overrides belong to, and the times its judging must cover. */
interface ChangeFocus {
    ids: Set<string>;
    spans: Interval[];
}

/**
 * Where a change is judged: each item it writes where it lies, the
 * occurrence the user acted on, and each series it writes from its first
 * occurrence to `seriesUntil` (`now` and the rules' reach ahead).
 */
function changeFocus<T>(change: SchedulerChange<T>, adapter: SchedulerAdapter<T>, zone: string, seriesUntil: number): ChangeFocus {
    const focus: ChangeFocus = { ids: new Set(), spans: [] };
    for (const part of itemParts(change)) {
        for (const item of [...part.before, ...part.after]) {
            focus.ids.add(adapter.id(item));
            const recurrence = adapter.recurrence(item, zone);
            if (recurrence?.seriesId !== undefined) focus.ids.add(recurrence.seriesId);
            const span = { start: adapter.start(item, zone), end: adapter.end(item, zone) };
            const series = recurrence !== undefined && recurrence.recurrenceId === undefined && recurs(recurrence);
            focus.spans.push(series ? { start: span.start, end: Math.max(span.end, seriesUntil) } : span);
        }
        const acted = actedOn(part, adapter, zone);
        if (acted !== undefined) focus.spans.push({ start: acted, end: acted + 1 });
    }
    return focus;
}

/**
 * What the change rules of `options.rules` report about a change from the
 * items `before` to the items `after`: each occurrence the change touches,
 * judged by every change rule that selects it. The verdict does not depend
 * on `options.range`: an item the change writes is judged wherever it lies,
 * and a series from its first occurrence to `now` and the rules'
 * `judgesAhead`, so a server's range cannot let a change past. Only the
 * items the change writes, their series and the series' overrides are
 * placed.
 *
 * @example const refused = judgeChange(stored, applySchedulerChange(stored, change, adapter), change, { ...options, user });
 */
export function judgeChange<T>(before: readonly T[], after: readonly T[], change: SchedulerChange<T>, options: ValidateScheduleOptions<T> & { user?: unknown }): SchedulerViolation[] {
    const judges = options.rules.filter(rule => rule.judge !== undefined);
    if (judges.length === 0) return [];
    const { adapter, timeZone } = options;
    const rulesOptions: RulesOptions<T> = { ...options, zone: timeZone };
    const env = environment(rulesOptions);
    // A `judgesAhead` past the times a Date can hold widens nothing; the rule still judges what the change touches.
    const ahead = Math.max(env.now, ...judges.flatMap(rule => readableRange({ lookaround: rule.judgesAhead }, { range: { start: env.now, end: env.now }, zone: timeZone }).map(range => range.end)));
    const focus = changeFocus(change, adapter, timeZone, ahead);
    const range = focus.spans.reduce((union, span) => ({ start: Math.min(union.start, span.start), end: Math.max(union.end, span.end) }), evaluationRange(judges, rulesOptions));
    const familyOf = (item: T): string => adapter.recurrence(item, timeZone)?.seriesId ?? adapter.id(item);
    const touched = (item: T): boolean => focus.ids.has(adapter.id(item)) || focus.ids.has(adapter.recurrence(item, timeZone)?.seriesId ?? '');
    // A series no change rule reads, before or after the change, is not walked: a rule about exams has nothing to say
    // about a lecture series, however long. Judged by family, so an item that changes type is placed on both sides.
    const read = new Set([...before, ...after].filter(item => touched(item) && judges.some(rule => readsItem(rule, item, env))).map(familyOf));
    const concerns = (item: T): boolean => touched(item) && read.has(familyOf(item));
    // Every occurrence, not the first 5000 a view shows: a long series' recent ones are the ones change rules judge.
    const place = (items: readonly T[]): OccurrenceResult<T> => toOccurrences(items.filter(concerns), adapter, range, timeZone, options.markings, Number.POSITIVE_INFINITY);
    const [was, is] = [place(before), place(after)];
    const verdicts = judgeTouched(judges, touchedBy(was.occurrences, is.occurrences, adapter, timeZone), env, { change, user: options.user });
    if (!was.truncated && !is.truncated) return verdicts;
    // Cut short only by the walk's own cap; which series it cut is found by placing each alone, which only this rare case pays for.
    const cutById = new Map([...before, ...after].filter(item => concerns(item) && toOccurrences([item], adapter, range, timeZone, [], Number.POSITIVE_INFINITY).truncated).map(item => [adapter.id(item), item]));
    const cut = [...cutById.values()];
    return [...verdicts, ...unjudgedSeries(judges, cut, [...was.occurrences, ...is.occurrences], env)];
}

// ── Levels ──

/**
 * A bound's value for one key at one instant. A `{ fromKey }` bound whose
 * record has no such number, or a function that returns no number, is NaN, so
 * its level never matches: an unknown limit is not a broken one.
 */
export function boundValue(bound: RuleBound | undefined, key: string, at: number, record: unknown): number | undefined {
    if (bound === undefined || typeof bound === 'number') return bound;
    if (typeof bound === 'function') {
        // A lookup that finds nothing (`seats[room]` of an unknown room) is no limit, as a missing `fromKey` is.
        const value: unknown = bound(key, at);
        return typeof value === 'number' ? value : Number.NaN;
    }
    const field = (record as Record<string, unknown> | undefined)?.[bound.fromKey];
    return typeof field === 'number' ? field + (bound.plus ?? 0) : Number.NaN;
}

/** A level's bounds resolved for one key and instant. */
export interface ResolvedLevel {
    index: number;
    level: RuleLevel;
    atLeast?: number;
    atMost?: number;
    above?: number;
    below?: number;
}

/** Resolves every bound of `levels` for `key` at `at`; `record` is the key's `keyData`. */
export function resolveLevels(levels: readonly RuleLevel[], key: string, at: number, record: unknown): ResolvedLevel[] {
    return levels.map((level, index) => ({
        index,
        level,
        atLeast: boundValue(level.atLeast, key, at, record),
        atMost: boundValue(level.atMost, key, at, record),
        above: boundValue(level.above, key, at, record),
        below: boundValue(level.below, key, at, record),
    }));
}

/** Whether `value` lies in the level's range (every given bound holds). */
export function levelMatches(level: ResolvedLevel, value: number): boolean {
    const { atLeast = -Infinity, atMost = Infinity, above = -Infinity, below = Infinity } = level;
    return value >= atLeast && value <= atMost && value > above && value < below;
}

/**
 * Orders levels by how far they reach: the greater lower bound first, then
 * the smaller upper bound (so "under 8 h" outranks "under 11 h"), then the
 * later level in the list.
 */
export function compareLevels(a: ResolvedLevel, b: ResolvedLevel): number {
    const lower = (level: ResolvedLevel): number => Math.max(level.atLeast ?? -Infinity, level.above ?? -Infinity);
    const upper = (level: ResolvedLevel): number => Math.min(level.atMost ?? Infinity, level.below ?? Infinity);
    return lower(b) - lower(a) || upper(a) - upper(b) || b.index - a.index;
}

/** The highest-ranked level `value` reaches, or undefined. */
export function highestLevel(levels: readonly ResolvedLevel[], value: number): ResolvedLevel | undefined {
    return reachedLevels(levels, value)[0];
}

/** Which of the levels a value reaches a rule applies (UC-35): only the highest (the default), or all of them. */
export type RuleCombine = 'highest' | 'all';

/** The levels `value` reaches that a rule applies, highest first: the highest alone, or every one with `'all'`. */
export function reachedLevels(levels: readonly ResolvedLevel[], value: number, combine: RuleCombine = 'highest'): ResolvedLevel[] {
    const reached = levels.filter(level => levelMatches(level, value)).sort(compareLevels);
    return combine === 'all' ? reached : reached.slice(0, 1);
}

/** The edge of a level the value crossed: its lower bound, or else its upper one (0 for a level without bounds). */
export function levelEdge(level: ResolvedLevel): number {
    return level.atLeast ?? level.above ?? level.below ?? level.atMost ?? 0;
}

// ── Formatting ──

/** A duration (never negative) in hours and minutes in the locale's unit words: `46 h`, `8 h 30 min`, `45 min`. */
export function formatMinutes(minutes: number, messages: RuleMessages): string {
    const whole = Math.round(minutes);
    const hours = Math.floor(whole / 60);
    const rest = whole % 60;
    if (hours === 0) return `${rest} ${messages.minutes}`;
    return rest === 0 ? `${hours} ${messages.hours}` : `${hours} ${messages.hours} ${rest} ${messages.minutes}`;
}

/** A value in its unit, for messages. */
export function formatValue(value: number, unit: RuleUnit | undefined, messages: RuleMessages): string {
    return unit === 'minutes' ? formatMinutes(value, messages) : String(Math.round(value * 100) / 100);
}

// Building an Intl.DateTimeFormat costs about 0.1 ms, which is most of a rule run with many violations: keep one per shape, locale and zone.
const formats = new Map<string, Intl.DateTimeFormat>();

function dateFormat(shape: 'span' | 'days', locale: string, zone: string): Intl.DateTimeFormat {
    const id = `${shape}|${locale}|${zone}`;
    let format = formats.get(id);
    if (format === undefined) {
        const parts: Intl.DateTimeFormatOptions = shape === 'span'
            ? { weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }
            : { month: 'short', day: 'numeric' };
        format = new Intl.DateTimeFormat(locale, { ...parts, timeZone: zone });
        formats.set(id, format);
    }
    return format;
}

// `formatRange` costs about 15 µs, and a period rule reports every key over the same few
// periods (800 weekly violations name 4 weeks): keep each text, bounded so a long session cannot grow it.
const texts = new Map<string, string>();
const MAX_TEXTS = 5000;

function rangeText(shape: 'span' | 'days', range: Interval, zone: string, locale: string): string {
    const id = `${shape}|${locale}|${zone}|${range.start}|${range.end}`;
    let text = texts.get(id);
    if (text === undefined) {
        const format = dateFormat(shape, locale, zone);
        if (shape === 'days') text = format.formatRange(range.start, Math.max(range.start, range.end - 1));
        else text = range.end > range.start ? format.formatRange(range.start, range.end) : format.format(range.start);
        if (texts.size >= MAX_TEXTS) texts.clear();
        texts.set(id, text);
    }
    return text;
}

/** A time range in the display zone and locale: `Wed, Mar 18, 10:00 – 12:00`. */
export function formatSpan(range: Interval, zone: string, locale: string): string {
    return rangeText('span', range, zone, locale);
}

/** The days of a period in the display zone and locale: `Mar 16 – 22`. */
export function formatDays(range: Interval, zone: string, locale: string): string {
    return rangeText('days', range, zone, locale);
}
