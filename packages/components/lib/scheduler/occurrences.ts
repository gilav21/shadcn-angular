/**
 * Occurrences: the developer's items placed in time for one range. A single
 * item is one occurrence; a recurring item expands through the time library,
 * with overrides, EXDATEs and skip markings applied.
 */
import type { SchedulerAdapter } from './adapter';
import { devWarn } from './dev';
import { expandMarkings, intersects, markingsOn } from './markings';
import type { Interval, SchedulerMarking } from './markings';
import { expandRecurrence } from './recurrence';
import type { ExpandedOccurrence, RecurrenceOverride, RecurrenceSource } from './types';

/** One item placed in time, with the numbers every view and rule needs. */
export interface Occurrence<T> {
    /** The developer's own item: the series for a generated occurrence, the override item for a moved one. */
    readonly item: T;
    /**
     * Unique per occurrence: the item id, or `seriesId@originalStart` for a
     * recurring one (an override has the key of the occurrence it replaces).
     */
    readonly key: string;
    /** The id of `item`. */
    readonly id: string;
    readonly start: number;
    /** Exclusive. */
    readonly end: number;
    readonly allDay: boolean;
    /** The item type id, when the adapter maps `type`. */
    readonly type: string | undefined;
    /** Keys per dimension, each an array (empty = unassigned). */
    readonly dimensions: Readonly<Record<string, readonly string[]>>;
    readonly isRecurring: boolean;
    /** A moved or edited occurrence of a series (an override item). */
    readonly isOverride: boolean;
    readonly seriesId?: string;
    /** The start the rule generated, which an override replaces. */
    readonly originalStart?: number;
}

/** Result of `toOccurrences`. */
export interface OccurrenceResult<T> {
    /** Sorted by start, then key. */
    occurrences: Occurrence<T>[];
    /** Recurring occurrences a `skip` marking cancelled (a holiday). */
    skippedOccurrences: Occurrence<T>[];
    /** True when the recurrence cap cut the list. */
    truncated: boolean;
}

interface Collected<T> {
    singles: Occurrence<T>[];
    sources: RecurrenceSource[];
    overrides: RecurrenceOverride[];
    series: Map<string, T>;
}

function dimensionsOf<T>(item: T, adapter: SchedulerAdapter<T>): Record<string, readonly string[]> {
    return Object.fromEntries(adapter.dimensions.map(dimension => [dimension, adapter.dimensionKeys(item, dimension)]));
}

/** The occurrence fields read from the item itself. */
function base<T>(item: T, adapter: SchedulerAdapter<T>): Pick<Occurrence<T>, 'item' | 'id' | 'allDay' | 'type' | 'dimensions'> {
    return { item, id: adapter.id(item), allDay: adapter.allDay(item), type: adapter.type(item), dimensions: dimensionsOf(item, adapter) };
}

/**
 * Sorts items into singles (already placed), series sources and overrides.
 * Duplicates keep the first and warn in dev mode: two items with one id, two
 * series with one series id, two overrides of one occurrence.
 */
function collect<T>(items: readonly T[], adapter: SchedulerAdapter<T>, range: Interval, zone: string): Collected<T> {
    const collected: Collected<T> = { singles: [], sources: [], overrides: [], series: new Map() };
    const seen = new Set<string>();
    const overridden = new Set<string>();
    for (const item of items) {
        const id = adapter.id(item);
        if (seen.has(id)) {
            devWarn(`Two items share the id "${id}"; the first is shown and the second ignored`);
            continue;
        }
        seen.add(id);
        const start = adapter.start(item, zone);
        const end = adapter.end(item, zone);
        const recurrence = adapter.recurrence(item, zone);
        if (recurrence?.recurrenceId !== undefined && recurrence.seriesId) {
            const key = `${recurrence.seriesId}@${recurrence.recurrenceId}`;
            if (overridden.has(key)) {
                devWarn(`Items "${id}" and another both replace the occurrence ${key}; the first is shown and "${id}" ignored`);
                continue;
            }
            overridden.add(key);
            collected.overrides.push({ seriesId: recurrence.seriesId, recurrenceId: recurrence.recurrenceId, start, end, ref: item });
        } else if (recurrence?.rrule) {
            const seriesId = recurrence.seriesId ?? id;
            if (collected.series.has(seriesId)) {
                devWarn(`Two series share the series id "${seriesId}"; the first is shown and "${id}" ignored`);
                continue;
            }
            collected.series.set(seriesId, item);
            // Expanded as wall-clock time in the item's zone, so an all-day series stays on the display zone's midnights.
            collected.sources.push({ seriesId, start, end, allDay: false, timeZone: adapter.timeZone(item) ?? zone, rrule: recurrence.rrule, exdates: recurrence.exdates, rdates: recurrence.rdates });
        } else if (intersects({ start, end }, range)) {
            collected.singles.push({ ...base(item, adapter), key: id, start, end, isRecurring: false, isOverride: false });
        }
    }
    return collected;
}

function fromExpanded<T>(expanded: ExpandedOccurrence, collected: Collected<T>, adapter: SchedulerAdapter<T>): Occurrence<T> {
    const isOverride = expanded.override !== undefined;
    const item = (isOverride ? expanded.override : collected.series.get(expanded.seriesId)) as T;
    return {
        ...base(item, adapter),
        key: `${expanded.seriesId}@${expanded.originalStart}`,
        start: expanded.start,
        end: expanded.end,
        isRecurring: true,
        isOverride,
        seriesId: expanded.seriesId,
        originalStart: expanded.originalStart,
    };
}

/** Code-unit order of keys, the same in every runtime locale. */
const compareKeys = (a: string, b: string): number => (a < b ? -1 : Number(a > b));
const byStartThenKey = <T>(a: Occurrence<T>, b: Occurrence<T>): number => a.start - b.start || compareKeys(a.key, b.key);

/**
 * Places `items` in `range` (half-open, epoch ms): single items as they are,
 * recurring items expanded (RRULE, EXDATE, RDATE, overrides) in their own
 * zone, or `zone` (the display zone) when they have none. A `skip` marking
 * cancels the generated occurrences of a series that start inside it and
 * reports them in `skippedOccurrences`; single items and overrides are never
 * skipped, since someone placed them there on purpose.
 *
 * @example
 * const { occurrences, skippedOccurrences } = toOccurrences(lectures, lectureAdapter, semester, 'Europe/Berlin', holidays);
 */
export function toOccurrences<T>(
    items: readonly T[],
    adapter: SchedulerAdapter<T>,
    range: Interval,
    zone: string,
    markings: readonly SchedulerMarking[] = [],
): OccurrenceResult<T> {
    const collected = collect(items, adapter, range, zone);
    const expansion = expandRecurrence(collected.sources, collected.overrides, range);
    // Skips are expanded from the earliest occurrence start, so an occurrence that began before the range
    // is skipped (or not) the same way in every view that shows it.
    const earliest = expansion.occurrences.reduce((first, occurrence) => Math.min(first, occurrence.start), range.start);
    const skips = expandMarkings(markings.filter(marking => marking.effect === 'skip'), { start: earliest, end: range.end }, zone);
    const occurrences = [...collected.singles];
    const skippedOccurrences: Occurrence<T>[] = [];
    for (const expanded of expansion.occurrences) {
        const occurrence = fromExpanded(expanded, collected, adapter);
        const skipped = !occurrence.isOverride && markingsOn({ ...occurrence, end: occurrence.start }, skips, 'skip').length > 0;
        (skipped ? skippedOccurrences : occurrences).push(occurrence);
    }
    occurrences.sort(byStartThenKey);
    skippedOccurrences.sort(byStartThenKey);
    return { occurrences, skippedOccurrences, truncated: expansion.truncated };
}
