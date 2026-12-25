import { evaluateRules, evaluationRange, expandMarkings, expandWindows, intersects, ruleRange, toOccurrences } from '../../lib/scheduler';
import type { MarkingOccurrence, Occurrence, RulesOptions, SchedulerAdapter, SchedulerItemType, SchedulerMarking, SchedulerRule, SchedulerSeverity, SchedulerViolation, Weekday } from '../../lib/scheduler';
import type { SchedulerRange } from './scheduler.types';

const RANK: Readonly<Record<SchedulerSeverity, number>> = { error: 0, warning: 1, info: 2 };

/** The worst severity first. */
export const bySeverity = (a: SchedulerViolation, b: SchedulerViolation): number => RANK[a.severity] - RANK[b.severity];

/** The worst of `violations`, or nothing when there are none. */
export function worstOf(violations: readonly SchedulerViolation[]): SchedulerSeverity | undefined {
    return [...violations].sort(bySeverity)[0]?.severity;
}

/** A conflict as the calendar shows it. */
export interface ShownConflict {
    violation: SchedulerViolation;
    /** Its rule read dates outside the loaded ones, so the value may be short of the truth. */
    partial: boolean;
    /** The instant to go to: where it happens, else where its first item starts. */
    at: number;
}

export interface ConflictQuery<T> {
    items: readonly T[];
    adapter: SchedulerAdapter<T>;
    rules: readonly SchedulerRule<T>[];
    markings: readonly SchedulerMarking[];
    itemTypes: readonly SchedulerItemType<T>[];
    zone: string;
    range: { start: number; end: number };
    weekStartsOn: Weekday;
    locale: string;
    loaded?: SchedulerRange;
    keys: RulesOptions<T>['keys'];
    keyData: RulesOptions<T>['keyData'];
    /** Conflicts none of whose items pass are left out: the calendar is not showing them. */
    shows?: (item: T) => boolean;
}

/**
 * What the rules find in the period, worst first. Only violations a level marks
 * are shown: one that notifies or only carries a penalty leaves nothing behind.
 */
function isAbout<T>(violation: SchedulerViolation, items: ReadonlyMap<string, T>, shows: ((item: T) => boolean) | undefined): boolean {
    if (!shows || violation.occurrenceKeys.length === 0) return true;
    return violation.occurrenceKeys.some(key => {
        const item = items.get(key);
        return item !== undefined && shows(item);
    });
}

export function findConflicts<T>(query: ConflictQuery<T>): ShownConflict[] {
    const { items, adapter, rules, markings, zone, range } = query;
    if (rules.length === 0) return [];
    const options = { adapter, zone, range, weekStartsOn: query.weekStartsOn, locale: query.locale, markings, itemTypes: query.itemTypes, keys: query.keys, keyData: query.keyData };
    const read = evaluationRange(rules, options);
    const place = (from: number, to: number): Occurrence<T>[] => toOccurrences(items, adapter, { start: from, end: to }, zone, markings).occurrences;
    let occurrences = place(read.start, read.end);
    // A conflict can begin before the period: its level is only right with everything that overlaps what is shown.
    const reach = occurrences
        .filter(each => each.start < range.end && each.end > range.start)
        .reduce((span, each) => ({ start: Math.min(span.start, each.start), end: Math.max(span.end, each.end) }), read);
    let judged = rules;
    if (reach.start < read.start || reach.end > read.end) {
        occurrences = place(reach.start, reach.end);
        // The engine trims the items to each rule's own range, so the rules have to read as far.
        judged = rules.map(rule => {
            // Read inside the lookaround, so a rule whose own one throws still fails as itself.
            const lookaround = (): { start: number; end: number } => {
                const own = ruleRange(rule, options);
                return { start: Math.min(own.start, reach.start), end: Math.max(own.end, reach.end) };
            };
            return { ...rule, lookaround };
        });
    }

    const starts = new Map(occurrences.map(each => [each.key, each.start]));
    const byKey = new Map(occurrences.map(each => [each.key, each.item]));
    // `evaluationRange` skips a range that cannot be read; the engine reports that rule.
    const readRanges = new Map(rules.map(rule => [rule.id, evaluationRange([rule], options)]));
    const isPartial = (ruleId: string): boolean => {
        const needed = readRanges.get(ruleId);
        return !!query.loaded && !!needed && (needed.start < query.loaded.start.getTime() || needed.end > query.loaded.end.getTime());
    };
    return evaluateRules(occurrences, judged, options).violations
        .filter(violation => violation.actions.includes('mark') && isAbout(violation, byKey, query.shows))
        .sort((a, b) => bySeverity(a, b) || a.ruleId.localeCompare(b.ruleId))
        .map(violation => ({
            violation,
            partial: isPartial(violation.ruleId),
            at: whereOf(violation, starts) ?? range.start,
        }));
}

/** The first moment of the violation an involved item is there: a week's total starts with its week, which may be empty. */
function whereOf(violation: SchedulerViolation, starts: ReadonlyMap<string, number>): number | undefined {
    const first = violation.occurrenceKeys.reduce((earliest, key) => Math.min(earliest, starts.get(key) ?? earliest), Number.POSITIVE_INFINITY);
    const from = violation.range?.start;
    if (!Number.isFinite(first)) return from;
    return from === undefined ? first : Math.max(from, first);
}

/** Whether a marking belongs on a calendar showing `filter`: one scoped to keys only where they are asked for. */
export function isDrawn(marking: SchedulerMarking, filter: Readonly<Record<string, readonly string[]>>): boolean {
    if (marking.types) return false;
    const { dimension, keys } = marking;
    if (dimension === undefined || keys === undefined) return true;
    // Every key asked for: one worker's vacation is not another's because both are on screen.
    const asked = filter[dimension] ?? [];
    return asked.length > 0 && asked.every(key => keys.includes(key));
}

/** The markings of `range` that the calendar as a whole shows. */
export function drawnMarkings(markings: readonly SchedulerMarking[], range: { start: number; end: number }, zone: string, filter: Readonly<Record<string, readonly string[]>> = {}): MarkingOccurrence[] {
    return expandMarkings(markings.filter(marking => marking.effect !== 'skip' && isDrawn(marking, filter)), range, zone);
}

/**
 * The block that refuses a slot: any one a timed slot touches, but for a whole
 * day only when blocks leave nothing of it, or a lunch break would close every day.
 */
export function blockingMarking(slot: { start: number; end: number }, markings: readonly MarkingOccurrence[], allDay: boolean): MarkingOccurrence | undefined {
    const touching = markings.filter(each => each.marking.effect === 'block' && intersects(slot, each));
    if (!allDay) return touching[0];
    const covered = expandWindows(touching.map(each => ({ start: new Date(each.start), end: new Date(each.end) })), slot, 'UTC');
    return covered.some(each => each.start <= slot.start && each.end >= slot.end) ? touching[0] : undefined;
}

/** Whether a marking can be expanded at all; one that cannot would take the whole view down. */
export function markingProblem(marking: SchedulerMarking, range: { start: number; end: number }, zone: string): string | undefined {
    try {
        expandMarkings([marking], range, zone);
        return undefined;
    } catch (error) {
        return String(error);
    }
}
