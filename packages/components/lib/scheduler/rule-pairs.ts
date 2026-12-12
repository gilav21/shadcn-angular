/**
 * Pair rules (UC-41): what two items break together, not a number. Two items
 * that must not overlap (maintenance and production, an exam and a lecture),
 * an item that must not follow another (a backward rotation), an item linked
 * to another at a set distance (a follow-up), a key not allowed on an item
 * (an untrained nurse), and an item that needs others alongside it (an
 * anaesthetist through a surgery). Their levels count the broken pairs
 * (default: one or more), so they gate and act like any measured rule.
 */
import { intersects } from './markings';
import type { Interval } from './markings';
import type { Occurrence } from './occurrences';
import { base, consecutivePairs, dimensionOf, fromPreset, groupsOf, keyOf, levelViolation, recordOf, text } from './rule-kit';
import type { BuiltinRuleOptions, RuleGroupBy } from './rule-kit';
import { keysIn } from './rule-measures';
import type { SchedulerItemType } from './item-types';
import { formatSpan, levelEdge, reachedLevels, resolveLevels, ruleSelects, widenBy } from './rules';
import type { Duration, RuleContext, RuleLevel, RuleLookaround, SchedulerRule, SchedulerViolation } from './rules';

/**
 * Options of every pair rule: the built-in options, and levels on how many
 * pairs are broken. A pair is of whole items, so there is no `during`.
 * `types` and `when` choose the items the rule reads, on both sides of a
 * pair: a `linked` rule for follow-ups lists the first visits' type too, and
 * `coveredBy` the covering items'.
 */
export interface PairRuleOptions<T> extends Omit<BuiltinRuleOptions<T>, 'during'> {
    /** Default: one broken pair or more, at the rule's severity. */
    levels?: readonly RuleLevel[];
}

type Pair<T> = readonly [Occurrence<T>, Occurrence<T>];

/** Broken pairs whose broken time overlaps: one violation, whose value is how many pairs it holds. */
interface PairRun<T> {
    pairs: Pair<T>[];
    items: Map<string, Occurrence<T>>;
    range: Interval;
}

const defaultLevels = <T>(options: PairRuleOptions<T>): readonly RuleLevel[] => options.levels ?? [{ atLeast: 1, severity: options.severity ?? 'warning' }];

const idOf = <T>(name: string, groupBy: RuleGroupBy<T> | undefined): string => (typeof groupBy === 'string' ? `${name}:${groupBy}` : name);

/** Joins broken pairs into runs where the time they break overlaps (an instant where it sits, as `overlaps` reads it), in order of time. */
function pairRuns<T>(pairs: readonly Pair<T>[], spanOf: (pair: Pair<T>) => Interval): PairRun<T>[] {
    const runs: PairRun<T>[] = [];
    const spanned = pairs.map(pair => ({ pair, span: spanOf(pair) })).sort((a, b) => a.span.start - b.span.start);
    for (const { pair, span } of spanned) {
        const last = runs.at(-1);
        const run = last !== undefined && overlaps(span, last.range) ? last : { pairs: [], items: new Map<string, Occurrence<T>>(), range: span };
        if (run !== last) runs.push(run);
        run.pairs.push(pair);
        run.items.set(pair[0].key, pair[0]).set(pair[1].key, pair[1]);
        run.range = { start: run.range.start, end: Math.max(run.range.end, span.end) };
    }
    return runs;
}

/** Where a pair of items is broken: from the first one's start to the second one's end. */
const itemSpan = <T>([first, second]: Pair<T>): Interval => ({ start: Math.min(first.start, second.start), end: Math.max(first.end, second.end) });

/** A pair rule as its violations need it: its id, options and grouping. */
interface PairSetup<T> {
    id: string;
    options: PairRuleOptions<T>;
    groupBy: RuleGroupBy<T> | undefined;
}

/** What one broken run reports: its key, value, span and items, and its message (or the message for a level's bound). */
interface Broken<T> {
    key: string;
    value: number;
    range: Interval;
    occurrences: readonly Occurrence<T>[];
    message: string | ((bound: number) => string);
    /** What tells its instance apart beyond rule and level; default the key and the span's start. */
    instanceKey?: string;
}

function brokenViolations<T>(ctx: RuleContext<T>, setup: PairSetup<T>, broken: Broken<T>): SchedulerViolation[] {
    const { options, groupBy } = setup;
    const { key, value, range, occurrences, message, instanceKey } = broken;
    return reachedLevels(resolveLevels(defaultLevels(options), key, range.start, recordOf(ctx, groupBy, key)), value, options.combine).map(level => levelViolation(ctx, options, {
        level, key: keyOf(groupBy, key), value, range, occurrences, unit: 'count',
        message: typeof message === 'string' ? message : message(levelEdge(level)),
        instanceId: instanceKey === undefined ? undefined : `${setup.id}|${level.index}|${instanceKey}`,
    }));
}

function pairedMessage<T>(ctx: RuleContext<T>, label: string, range: Interval): string {
    return text(ctx, 'paired', { label, when: formatSpan(range, ctx.zone, ctx.locale) });
}

/** How a pair rule finds its broken pairs in one group, and where a pair is broken. */
interface PairFinder<T> {
    find: (ctx: RuleContext<T>, list: readonly Occurrence<T>[]) => Pair<T>[];
    spanOf: (pair: Pair<T>) => Interval;
}

function runViolations<T>(ctx: RuleContext<T>, setup: PairSetup<T>, finder: PairFinder<T>, [key, list]: readonly [string, readonly Occurrence<T>[]]): SchedulerViolation[] {
    const label = setup.options.label ?? setup.id;
    return pairRuns(finder.find(ctx, list), finder.spanOf).flatMap(({ pairs, items, range }) =>
        brokenViolations(ctx, setup, { key, value: pairs.length, range, occurrences: [...items.values()], message: pairedMessage(ctx, label, range) }));
}

/** A rule over the broken pairs of each group, joined into runs. */
function pairRule<T>(options: PairRuleOptions<T>, name: string, groupBy: RuleGroupBy<T> | undefined, finder: PairFinder<T>): Omit<SchedulerRule<T>, 'lookaround'> {
    const rule = base(options, idOf(name, groupBy));
    const setup: PairSetup<T> = { id: rule.id, options, groupBy };
    return { ...rule, groupBy: dimensionOf(groupBy), check: ctx => groupsOf(ctx, groupBy).flatMap(group => runViolations(ctx, setup, finder, group)) };
}

// ── overlapPairs ──

/** Options of `overlapPairs`. */
export interface OverlapPairsOptions<T> extends PairRuleOptions<T> {
    /** A dimension, a key per item, or omitted for the whole schedule. */
    groupBy?: RuleGroupBy<T>;
    /** Whether two overlapping items of a group conflict; `a` starts no later than `b`. */
    conflict: (a: T, b: T) => boolean;
}

/** Half-open overlap where an instant counts where it sits, inside an item running then or at another instant there: as `segments` counts. */
function overlaps(a: Interval, b: Interval): boolean {
    if (a.start === a.end && b.start === b.end) return a.start === b.start;
    return b.start === b.end ? intersects(b, a) : intersects(a, b);
}

/** Overlapping pairs of a list sorted by start, found within the items still running (the active set). */
function overlappingPairs<T>(list: readonly Occurrence<T>[], conflict: (a: T, b: T) => boolean): Pair<T>[] {
    const pairs: Pair<T>[] = [];
    let active: Occurrence<T>[] = [];
    for (const occurrence of list) {
        // An instant held at this start is still there for it.
        active = active.filter(held => held.end > occurrence.start || held.start === occurrence.start);
        for (const held of active) {
            if (overlaps(held, occurrence) && conflict(held.item, occurrence.item)) pairs.push([held, occurrence]);
        }
        active.push(occurrence);
    }
    return pairs;
}

/** Where two overlapping items conflict: where they overlap. */
const overlapSpan = <T>([a, b]: Pair<T>): Interval => ({ start: Math.max(a.start, b.start), end: Math.min(a.end, b.end) });

/**
 * Items of one group that must not overlap when `conflict` says so: a
 * machine's maintenance and its jobs, a group's exam and its lectures. Pairs
 * that share an item are one violation; its value is how many pairs conflict.
 *
 * @example overlapPairs({ groupBy: 'machine', conflict: (a, b) => a.kind === 'maintenance' || b.kind === 'maintenance' })
 */
export function overlapPairs<T>(options: OverlapPairsOptions<T>): SchedulerRule<T> {
    return fromPreset('overlapPairs', options, overlapPairsRule);
}

function overlapPairsRule<T>(options: OverlapPairsOptions<T>): SchedulerRule<T> {
    const { groupBy, conflict } = options;
    return pairRule(options, 'overlapPairs', groupBy, { find: (...[, list]) => overlappingPairs(list, conflict), spanOf: overlapSpan });
}

// ── consecutive ──

/** Options of `consecutive`. */
export interface ConsecutiveOptions<T> extends PairRuleOptions<T> {
    groupBy?: RuleGroupBy<T>;
    /** Whether `next` must not directly follow `previous`. */
    forbid: (previous: T, next: T) => boolean;
    /** How close `next` must start after `previous` ends to follow it. Default one day. */
    within?: Duration;
}

/**
 * Items of one group that must not follow each other: an early shift right
 * after a late one. Only the next item counts, and only when it starts
 * within `within` of the previous one's end (a weekend off breaks the chain).
 *
 * @example consecutive({ groupBy: 'worker', forbid: (previous, next) => isLate(previous) && isEarly(next) })
 */
export function consecutive<T>(options: ConsecutiveOptions<T>): SchedulerRule<T> {
    return fromPreset('consecutive', options, consecutiveRule);
}

function consecutiveRule<T>(options: ConsecutiveOptions<T>): SchedulerRule<T> {
    const { groupBy, forbid } = options;
    const within = options.within ?? { days: 1 };
    const find = (ctx: RuleContext<T>, list: readonly Occurrence<T>[]): Pair<T>[] => consecutivePairs(list).filter(([previous, next]) =>
        next.start <= widenBy({ start: previous.end, end: previous.end }, within, ctx.zone).end && forbid(previous.item, next.item));
    return { ...pairRule(options, 'consecutive', groupBy, { find, spanOf: itemSpan }), lookaround: within };
}

// ── linked ──

/** The distance a linked item keeps from the one it links to: from the earlier one's end to the later one's start. */
export interface LinkGap {
    atLeast?: Duration;
    atMost?: Duration;
}

/** Options of `linked`. */
export interface LinkedOptions<T> extends PairRuleOptions<T> {
    /** The id of the item this one links to (a follow-up's first visit); none for an unlinked item. */
    link: (item: T) => string | undefined;
    gap: LinkGap;
    /** `'after'`: the item must start after the one it links to ends. */
    order?: 'after';
}

/** The occurrence of a linked item closest to `occurrence`. */
function nearest<T>(candidates: readonly Occurrence<T>[], occurrence: Occurrence<T>): Occurrence<T> {
    return candidates.reduce((best, candidate) => (Math.abs(candidate.start - occurrence.start) < Math.abs(best.start - occurrence.start) ? candidate : best), candidates[0]);
}

function breaksLink<T>(options: LinkedOptions<T>, other: Occurrence<T>, occurrence: Occurrence<T>, zone: string): boolean {
    if (options.order === 'after' && occurrence.start < other.end) return true;
    const [from, to] = other.start <= occurrence.start ? [other, occurrence] : [occurrence, other];
    const edge = (duration: Duration): number => widenBy({ start: from.end, end: from.end }, duration, zone).end;
    const { atLeast, atMost } = options.gap;
    return (atLeast !== undefined && to.start < edge(atLeast)) || (atMost !== undefined && to.start > edge(atMost));
}

/**
 * An item linked to another (`link` gives its id) must keep `gap` from it,
 * and with `order: 'after'` start after it ends: a follow-up a week after the
 * first visit, a course after its prerequisite. The rule reads as far as the
 * gap's bounds reach; a linked item it cannot find there is not judged, so
 * `atMost` holds within that reach: a server checks linked items over a
 * range that holds both ends of each link.
 *
 * @example linked({ link: appt => appt.parentId, gap: { atLeast: { days: 7 } }, order: 'after' })
 */
export function linked<T>(options: LinkedOptions<T>): SchedulerRule<T> {
    return fromPreset('linked', options, linkedRule);
}

function linkedRule<T>(options: LinkedOptions<T>): SchedulerRule<T> {
    const rule = base(options, 'linked');
    const { atLeast = {}, atMost = {} } = options.gap;
    const lookaround: RuleLookaround = (range, clock) => widenBy(widenBy(range, atLeast, clock.zone), atMost, clock.zone);
    const setup: PairSetup<T> = { id: rule.id, options, groupBy: undefined };
    return {
        ...rule,
        lookaround,
        check: ctx => {
            const byId = new Map<string, Occurrence<T>[]>();
            for (const occurrence of ctx.occurrences) byId.set(occurrence.id, [...(byId.get(occurrence.id) ?? []), occurrence]);
            return ctx.occurrences.flatMap(occurrence => {
                const id = options.link(occurrence.item);
                const candidates = id === undefined ? undefined : byId.get(id);
                if (candidates === undefined) return [];
                const other = nearest(candidates, occurrence);
                if (!breaksLink(options, other, occurrence, ctx.zone)) return [];
                const range = { start: Math.min(other.start, occurrence.start), end: Math.max(other.end, occurrence.end) };
                return brokenViolations(ctx, setup, { key: '', value: 1, range, occurrences: [other, occurrence], message: pairedMessage(ctx, rule.label ?? rule.id, range), instanceKey: occurrence.key });
            });
        },
    };
}

// ── eligible ──

/** Options of `eligible`. */
export interface EligibleOptions<T> extends PairRuleOptions<T> {
    dimension: string;
    /** Whether `key` may be on `item`; `record` is the key's record (the options' `keyData`). */
    allowed: (item: T, key: string, record: unknown) => boolean;
}

/**
 * A key not allowed on an item: a nurse without ICU training on an ICU shift,
 * a lecture in a room without a projector. The picker asks `eligibleKeys`
 * with the same options, so it offers exactly the keys the rule accepts.
 *
 * @example eligible({ dimension: 'worker', allowed: (shift, worker, record) => !shift.icu || isIcuTrained(record) })
 */
export function eligible<T>(options: EligibleOptions<T>): SchedulerRule<T> {
    return fromPreset('eligible', options, eligibleRule);
}

function eligibleRule<T>(options: EligibleOptions<T>): SchedulerRule<T> {
    const { dimension } = options;
    const rule = base(options, `eligible:${dimension}`);
    const setup: PairSetup<T> = { id: rule.id, options, groupBy: dimension };
    return { ...rule, groupBy: dimension, perItem: true, check: ctx => ctx.occurrences.flatMap(occurrence => ineligible(ctx, setup, options, occurrence)) };
}

function ineligible<T>(ctx: RuleContext<T>, setup: PairSetup<T>, { dimension, allowed }: EligibleOptions<T>, occurrence: Occurrence<T>): SchedulerViolation[] {
    const when = formatSpan(occurrence, ctx.zone, ctx.locale);
    return keysIn(occurrence, dimension)
        .filter(key => !allowed(occurrence.item, key, ctx.keyData(dimension, key)))
        .flatMap(key => brokenViolations(ctx, setup, {
            key, value: 1, range: { start: occurrence.start, end: occurrence.end }, occurrences: [occurrence],
            message: text(ctx, 'notEligible', { key, when }), instanceKey: `${key}|${occurrence.key}`,
        }));
}

/** What `eligibleKeys` knows of the item and its keys beyond the item itself. */
export interface EligibleKeysContext<T> {
    /** The item's type id (the adapter's `type`), for a rule limited by `types` or by item types. */
    type?: string;
    /** A key's record (the options' `keyData`). */
    record?: (key: string) => unknown;
    /** The scheduler's item types, whose `rules` may limit the rule. */
    itemTypes?: readonly SchedulerItemType<T>[];
}

/**
 * The keys of `keys` that `eligible` with the same options accepts on `item`:
 * what an availability-aware picker offers. An item the rule does not select
 * (`types`, `when`, item types) may have any key.
 *
 * @example eligibleKeys(icuRule, shift, workers, { type: adapter.type(shift), record: worker => workerById[worker], itemTypes })
 */
export function eligibleKeys<T>(options: EligibleOptions<T>, item: T, keys: readonly string[], context: EligibleKeysContext<T> = {}): string[] {
    const { type, record, itemTypes } = context;
    const selected = ruleSelects(eligible(options), item, type, itemTypes);
    return selected ? keys.filter(key => options.allowed(item, key, record?.(key))) : [...keys];
}

// ── coveredBy ──

/** Options of `coveredBy`. */
export interface CoveredByOptions<T> extends PairRuleOptions<T> {
    groupBy?: RuleGroupBy<T>;
    /** The items that need covering (surgeries). */
    items: (item: T) => boolean;
    /** The items that cover them (anaesthetists). */
    by: (item: T) => boolean;
    /** How many covering items each needs at every instant. Default 1. */
    min?: number;
}

/** The fewest of `covers` running at once at any instant of `span`. */
function fewestAtOnce(span: Interval, covers: readonly Interval[]): number {
    const changes = covers.flatMap(cover => [cover.start, cover.end]).filter(at => at > span.start && at < span.end);
    // An instant is held by a cover running then or by another instant there; a stretch only by covers running through it.
    const instant = span.start === span.end;
    const holds = (cover: Interval, at: number): boolean => (cover.start <= at && at < cover.end) || (instant && cover.start === at && cover.end === at);
    return [span.start, ...changes].reduce((least, at) => Math.min(least, covers.filter(cover => holds(cover, at)).length), Infinity);
}

/**
 * Each item `items` selects needs `min` items `by` selects in its group with
 * it for all of its time: an anaesthetist through every surgery. The value is
 * the fewest that cover it at once, so the default level is `below: min`; a
 * covering item that starts late or leaves early leaves a gap.
 *
 * @example coveredBy({ groupBy: 'theatre', items: b => b.kind === 'surgery', by: b => b.kind === 'anaesthesia' })
 */
export function coveredBy<T>(options: CoveredByOptions<T>): SchedulerRule<T> {
    return fromPreset('coveredBy', options, coveredByRule);
}

function coveredByRule<T>(options: CoveredByOptions<T>): SchedulerRule<T> {
    const { groupBy, items, by } = options;
    const min = options.min ?? 1;
    const rule = base(options, idOf('coveredBy', groupBy));
    const levels = options.levels ?? [{ below: min, severity: options.severity ?? 'warning' }];
    const setup: PairSetup<T> = { id: rule.id, options: { ...options, levels }, groupBy };
    return {
        ...rule,
        groupBy: dimensionOf(groupBy),
        // A covering item can start before the view's first covered item and end after its last.
        lookaround: { days: 1 },
        check: ctx => groupsOf(ctx, groupBy).flatMap(([key, list]) => {
            const covers = list.filter(occurrence => by(occurrence.item));
            return list.filter(occurrence => items(occurrence.item)).flatMap(occurrence => uncovered(ctx, setup, key, covers, occurrence));
        }),
    };
}

function uncovered<T>(ctx: RuleContext<T>, setup: PairSetup<T>, key: string, covers: readonly Occurrence<T>[], occurrence: Occurrence<T>): SchedulerViolation[] {
    const alongside = covers.filter(cover => cover.key !== occurrence.key && overlaps(cover, occurrence));
    const value = fewestAtOnce(occurrence, alongside);
    const range = { start: occurrence.start, end: occurrence.end };
    const when = formatSpan(range, ctx.zone, ctx.locale);
    return brokenViolations(ctx, setup, {
        key, value, range, occurrences: [occurrence, ...alongside], instanceKey: `${key}|${occurrence.key}`,
        message: bound => text(ctx, 'uncovered', { value: String(value), bound: String(bound), when }),
    });
}

