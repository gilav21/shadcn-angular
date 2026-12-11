/**
 * Change rules (UC-42): they judge a proposed change, never stored state. A
 * shift is frozen 48 hours before it starts, the past is locked, a published
 * item is read-only. They run where a change is proposed (`previewChange`,
 * `applyWithRules`, `validateChange` on a server) and never when items are
 * loaded, so they gate a change and leave no marking once it is done.
 */
import type { Interval } from './markings';
import { fromPreset, levelViolation, text } from './rule-kit';
import type { BuiltinRuleOptions } from './rule-kit';
import { formatSpan, reachedLevels, resolveLevels, touchedOccurrence } from './rules';
import type { ChangeRuleInput, Duration, RuleLevel, SchedulerRule } from './rules';

/** Options every change rule takes. */
export interface ChangeRuleOptions<T> extends Omit<BuiltinRuleOptions<T>, 'during'> {
    /** Levels on what `check` returns (`true` is 1). Default: 1 or more refuses, at the rule's severity. */
    levels?: readonly RuleLevel[];
    /** How far after `now` the rule can refuse an occurrence, for a series edited as a whole (`SchedulerRule.judgesAhead`). */
    judgesAhead?: Duration;
}

/** A change rule: what it reads of a change, as a number or yes/no. */
export interface ChangeRuleDefinition<T> extends ChangeRuleOptions<T> {
    id: string;
    /** How far the change breaks the rule for one occurrence it touches: `true` or a number reaches the default level. */
    check: (input: ChangeRuleInput<T>) => number | boolean;
}

/**
 * A rule that judges each occurrence a change touches, as it was (`before`)
 * and as it becomes (`after`). By default it blocks a change that `check`
 * says breaks it; give `actions: ['override']` to let a reason through.
 *
 * @example defineChangeRule<Shift>({ id: 'no-weekend-edits', check: ({ now }) => isWeekend(now) })
 */
export function defineChangeRule<T>(definition: ChangeRuleDefinition<T>): SchedulerRule<T> {
    return fromPreset('defineChangeRule', definition, defineChangeRuleRule(definition));
}

function defineChangeRuleRule<T>(definition: ChangeRuleDefinition<T>): SchedulerRule<T> {
    const { id, check, combine } = definition;
    const levels = definition.levels ?? [{ atLeast: 1, severity: definition.severity ?? 'error' }];
    return {
        id,
        label: definition.label,
        severity: definition.severity ?? 'error',
        actions: definition.actions ?? ['block'],
        types: definition.types,
        when: definition.when,
        judgesAhead: definition.judgesAhead,
        check: () => [],
        judge: (input, ctx) => {
            const occurrence = touchedOccurrence(input);
            const value = Number(check(input));
            const range: Interval = { start: occurrence.start, end: occurrence.end };
            const message = text(ctx, 'changeRefused', { label: definition.label ?? id, when: formatSpan(range, ctx.zone, ctx.locale) });
            return reachedLevels(resolveLevels(levels, '', range.start, undefined), value, combine).map(level =>
                levelViolation(ctx, definition, { level, key: undefined, value, range, occurrences: [occurrence], unit: 'count', message, instanceId: `${id}|${level.index}|${occurrence.key}` }));
        },
    };
}

const HOUR = 3_600_000;

/** Options of `freezeBefore`. */
export interface FreezeBeforeOptions<T> extends ChangeRuleOptions<T> {
    /** How long before its start an item can no longer be changed. */
    hours: number;
}

/**
 * An item can no longer be changed (moved, edited or deleted) once its start
 * is less than `hours` away; a new item is not frozen.
 *
 * @example freezeBefore<Shift>({ hours: 48, actions: ['override'] })
 */
export function freezeBefore<T>(options: FreezeBeforeOptions<T>): SchedulerRule<T> {
    return fromPreset('freezeBefore', options, freezeBeforeRule(options));
}

function freezeBeforeRule<T>(options: FreezeBeforeOptions<T>): SchedulerRule<T> {
    const { hours } = options;
    return defineChangeRule({ ...options, id: options.id ?? 'freezeBefore', judgesAhead: options.judgesAhead ?? { hours }, check: ({ before, now }) => before !== undefined && before.start - now < hours * HOUR });
}

/**
 * An item that has started can no longer be changed, and nothing can be
 * moved or created to start in the past.
 *
 * @example lockPast<Shift>()
 */
export function lockPast<T>(options: ChangeRuleOptions<T> = {}): SchedulerRule<T> {
    return fromPreset('lockPast', options, lockPastRule(options));
}

function lockPastRule<T>(options: ChangeRuleOptions<T> = {}): SchedulerRule<T> {
    return defineChangeRule({ ...options, id: options.id ?? 'lockPast', check: ({ before, after, now }) => (before !== undefined && before.start < now) || (after !== undefined && after.start < now) });
}

/**
 * An item can be changed only while `allowed` says so of it as it is stored
 * (not published yet, not approved). A new item is always allowed.
 *
 * @example onlyWhen<Shift>(shift => shift.status !== 'published')
 */
export function onlyWhen<T>(allowed: (item: T) => boolean, options: ChangeRuleOptions<T> = {}): SchedulerRule<T> {
    return fromPreset('onlyWhen', { ...options, allowed }, onlyWhenRule(allowed, options));
}

function onlyWhenRule<T>(allowed: (item: T) => boolean, options: ChangeRuleOptions<T> = {}): SchedulerRule<T> {
    return defineChangeRule({ ...options, id: options.id ?? 'onlyWhen', check: ({ before }) => before !== undefined && !allowed(before.item) });
}
