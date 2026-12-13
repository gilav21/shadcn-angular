/**
 * What the rule factories share: the options every built-in takes, grouping
 * items by a dimension or a function, and building a levelled violation with
 * its localized message. Internal: the factories' modules import it, the
 * barrel does not.
 */
import type { Occurrence } from './occurrences';
import { levelEdge } from './rules';
import type { LevelDirection, ResolvedLevel, RuleAction, RuleCombine, RuleContext, RuleLevel, RuleUnit, SchedulerRule, SchedulerSeverity, SchedulerViolation } from './rules';
import type { RuleMessageParams, RuleMessages } from './rules.locales';
import type { Interval, SchedulerWindow } from './markings';

/** A copy of the options' plain objects and lists, so a later edit of the caller's object changes neither the rule nor what it says it was built from. Functions and other values are kept as they are. */
function snapshot(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(snapshot);
    if (typeof value !== 'object' || value === null || Object.getPrototypeOf(value) !== Object.prototype) return value;
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, snapshot(entry)]));
}

/**
 * The rule `build` makes from a snapshot of `options`, marked with the preset
 * and another snapshot for `ruleToConfig` (UC-50). Building from the copy is
 * what keeps a rule from sharing the caller's levels or lists: building from
 * `options` itself would let a later edit of a nested level change the rule.
 */
export const fromPreset = <T, O extends object>(preset: string, options: O, build: (options: O) => SchedulerRule<T>): SchedulerRule<T> => ({
    ...build(snapshot(options) as O),
    source: { preset, options: snapshot(options) as object },
});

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

/**
 * What a rule groups items by (UC-37): a dimension's keys, a key (or keys)
 * computed from the item (`${ward}/${role}`), or, omitted, the whole schedule
 * as one group (licences, a budget). Only a dimension has a key universe and
 * key records.
 */
export type RuleGroupBy<T> = string | ((item: T) => string | readonly string[]);

export type MessageKind = Exclude<keyof RuleMessages, 'hours' | 'minutes'>;
export type Override = RuleLevel['message'];

/** The rule fields every factory fills the same way. */
export function base<T>(options: BuiltinRuleOptions<T>, id: string): Omit<SchedulerRule<T>, 'check'> {
    return { id: options.id ?? id, label: options.label, severity: options.severity, actions: options.actions, types: options.types, when: options.when, during: options.during };
}

export function text<T>(ctx: RuleContext<T>, kind: MessageKind, params: Partial<RuleMessageParams>): string {
    return ctx.messages[kind]({ key: '', value: '', bound: '', when: '', label: '', ...params });
}

/** The first given override (a level's, then the rule's) replaces the default message. */
export function withMessage(violation: SchedulerViolation, ...overrides: Override[]): SchedulerViolation {
    const override = overrides.find(candidate => candidate !== undefined);
    if (override === undefined) return violation;
    return { ...violation, message: typeof override === 'string' ? override : override(violation) };
}

/** A value that reached a level: what a levelled violation is built from. */
export interface Reached<T> {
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
    /** Which way the value goes further past `bound`; default: up for a level with a lower edge, else down. */
    direction?: LevelDirection;
    instanceId?: string;
}

/**
 * A level with only upper edges is a minimum reached from above; any other is a cap reached from below, a level with no
 * edge too: its edge is 0 and every value is past it.
 */
function directionOf(level: ResolvedLevel): LevelDirection {
    const lower = level.atLeast ?? level.above;
    const upper = level.atMost ?? level.below;
    return lower === undefined && upper !== undefined ? 'down' : 'up';
}

/** What a levelled violation falls back to when its level gives no message (its actions fall back to the rule's). */
export interface RuleDefaults {
    message?: string | ((violation: SchedulerViolation) => string);
}

export function levelViolation<T>(ctx: RuleContext<T>, options: RuleDefaults, reached: Reached<T>): SchedulerViolation {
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
        level: { index: level.index, label: level.level.label, direction: reached.direction ?? directionOf(level) },
        instanceId: reached.instanceId,
        penalty: level.level.penalty,
        dimension: reached.dimension,
    });
    return withMessage(violation, level.level.message, options.message);
}

/** One group of a rule: its key (`''` for the whole schedule) and its items, by start. */
export type Group<T> = readonly [string, readonly Occurrence<T>[]];

/** The groups of a rule: a dimension's keys, the keys a function gives each item (each once), or the whole schedule, even empty. */
export function groupsOf<T>(ctx: RuleContext<T>, groupBy: RuleGroupBy<T> | undefined): Group<T>[] {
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
export function recordOf<T>(ctx: RuleContext<T>, groupBy: RuleGroupBy<T> | undefined, key: string): unknown {
    return typeof groupBy === 'string' ? ctx.keyData(groupBy, key) : undefined;
}

/** The dimension a preview re-runs the rule by, key by key: only a dimension's; any other grouping is re-run whole. */
export function dimensionOf<T>(groupBy: RuleGroupBy<T> | undefined): string | undefined {
    return typeof groupBy === 'string' ? groupBy : undefined;
}

/** A violation's key: none for the whole schedule. */
export function keyOf<T>(groupBy: RuleGroupBy<T> | undefined, key: string): string | undefined {
    return groupBy === undefined ? undefined : key;
}

/** Each item with the item before it, when they do not overlap (an overlap is a double booking, not a gap). */
export function consecutivePairs<T>(list: readonly Occurrence<T>[]): [Occurrence<T>, Occurrence<T>][] {
    const pairs: [Occurrence<T>, Occurrence<T>][] = [];
    let previous: Occurrence<T> | undefined;
    for (const occurrence of list) {
        if (previous && occurrence.start >= previous.end) pairs.push([previous, occurrence]);
        if (!previous || occurrence.end > previous.end) previous = occurrence;
    }
    return pairs;
}
