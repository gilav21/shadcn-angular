/**
 * Occurrences: the developer's items placed in time for one range. A single
 * item is one occurrence; a recurring item expands through the time library,
 * with overrides, EXDATEs and skip markings applied.
 */
import type { ItemRecurrence, SchedulerAdapter } from './adapter';
import { devWarn } from './dev';
import { allDayEnd, expandMarkings, intersects, markingsOn } from './markings';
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
    /** Every single item's id, in the range or not: the keys no series' occurrence may take. */
    singleIds: Set<string>;
    sources: RecurrenceSource[];
    overrides: RecurrenceOverride[];
    series: Map<string, T>;
    /** Sources of all-day series: each repeat lasts whole local days. */
    allDay: Map<string, RecurrenceSource>;
}

function dimensionsOf<T>(item: T, adapter: SchedulerAdapter<T>): Record<string, readonly string[]> {
    return Object.fromEntries(adapter.dimensions.map(dimension => [dimension, adapter.dimensionKeys(item, dimension)]));
}

/** The occurrence fields read from the item itself. */
function base<T>(item: T, adapter: SchedulerAdapter<T>): Pick<Occurrence<T>, 'item' | 'id' | 'allDay' | 'type' | 'dimensions'> {
    return { item, id: adapter.id(item), allDay: adapter.allDay(item), type: adapter.type(item), dimensions: dimensionsOf(item, adapter) };
}

interface Collecting<T> {
    collected: Collected<T>;
    adapter: SchedulerAdapter<T>;
    zone: string;
    /** Occurrence keys an override already replaces. */
    overridden: Set<string>;
}

interface Placed<T> {
    item: T;
    id: string;
    start: number;
    end: number;
}

function collectOverride<T>(state: Collecting<T>, placed: Placed<T>, seriesId: string, recurrenceId: number): void {
    const key = `${seriesId}@${recurrenceId}`;
    if (state.overridden.has(key)) {
        devWarn(`Items "${placed.id}" and another both replace the occurrence ${key}; the first is shown and "${placed.id}" ignored`);
        return;
    }
    state.overridden.add(key);
    state.collected.overrides.push({ seriesId, recurrenceId, start: placed.start, end: placed.end, ref: placed.item });
}

/** An item recurs when it has a rule or RDATEs: RFC 5545 lets RDATEs alone make the set (and a split can leave just those). */
export const recurs = (recurrence: ItemRecurrence): boolean => !!recurrence.rrule || recurrence.rdates.length > 0;

/**
 * The original start of the occurrence `key` names among `item`'s, or
 * undefined when it names none of them. Read from the item, never from the
 * key's text: a single item's one key is its id (which may contain `@`), an
 * override's is its own `seriesId@recurrenceId`, and a series has
 * `seriesId@originalStart` (its series id, else its id) for every start but
 * the keys other items show (`taken`: their overrides, and the ids of single
 * items such as `desk@12` beside a series `desk`).
 *
 * @example originalStartOf(standup, `standup@${Date.parse('2026-03-03T09:00:00+01:00')}`, SCHEDULER_EVENT_ADAPTER, 'Europe/Berlin') // Date.parse('2026-03-03T09:00:00+01:00')
 */
export function originalStartOf<T>(item: T, key: string, adapter: SchedulerAdapter<T>, zone: string, taken: ReadonlySet<string> = new Set()): number | undefined {
    const recurrence = adapter.recurrence(item, zone);
    if (recurrence === undefined) return undefined;
    if (recurrence.recurrenceId !== undefined && recurrence.seriesId) return key === `${recurrence.seriesId}@${recurrence.recurrenceId}` ? recurrence.recurrenceId : undefined;
    const series = recurrence.seriesId ?? adapter.id(item);
    if (!recurs(recurrence) || taken.has(key) || !key.startsWith(`${series}@`)) return undefined;
    const tail = key.slice(series.length + 1);
    return /^-?\d+$/.test(tail) ? Number(tail) : undefined;
}

function collectSeries<T>(state: Collecting<T>, placed: Placed<T>, recurrence: ItemRecurrence): void {
    const { collected, adapter } = state;
    const seriesId = recurrence.seriesId ?? placed.id;
    if (collected.series.has(seriesId)) {
        devWarn(`Two series share the series id "${seriesId}"; the first is shown and "${placed.id}" ignored`);
        return;
    }
    collected.series.set(seriesId, placed.item);
    // Expanded as wall-clock time in the item's zone; an all-day series then gets whole local days per repeat.
    const source: RecurrenceSource = {
        seriesId, start: placed.start, end: placed.end, allDay: false, timeZone: adapter.timeZone(placed.item) ?? state.zone,
        rrule: recurrence.rrule, exdates: recurrence.exdates, rdates: recurrence.rdates,
    };
    collected.sources.push(source);
    if (adapter.allDay(placed.item)) collected.allDay.set(seriesId, source);
}

/**
 * Sorts items into singles (already placed), series sources and overrides.
 * Duplicates keep the first and warn in dev mode: two items with one id, two
 * series with one series id, two overrides of one occurrence.
 */
function collect<T>(items: readonly T[], adapter: SchedulerAdapter<T>, range: Interval, zone: string): Collected<T> {
    const collected: Collected<T> = { singles: [], singleIds: new Set(), sources: [], overrides: [], series: new Map(), allDay: new Map() };
    const state: Collecting<T> = { collected, adapter, zone, overridden: new Set() };
    const seen = new Set<string>();
    for (const item of items) {
        const id = adapter.id(item);
        if (seen.has(id)) {
            devWarn(`Two items share the id "${id}"; the first is shown and the second ignored`);
            continue;
        }
        seen.add(id);
        const placed: Placed<T> = { item, id, start: adapter.start(item, zone), end: adapter.end(item, zone) };
        const recurrence = adapter.recurrence(item, zone);
        if (recurrence?.recurrenceId !== undefined && recurrence.seriesId) collectOverride(state, placed, recurrence.seriesId, recurrence.recurrenceId);
        else if (recurrence !== undefined && recurs(recurrence)) collectSeries(state, placed, recurrence);
        else {
            collected.singleIds.add(id);
            if (intersects(placed, range)) collected.singles.push({ ...base(item, adapter), key: id, start: placed.start, end: placed.end, isRecurring: false, isOverride: false });
        }
    }
    return collected;
}

function fromExpanded<T>(expanded: ExpandedOccurrence, collected: Collected<T>, adapter: SchedulerAdapter<T>): Occurrence<T> {
    const isOverride = expanded.override !== undefined;
    const item = (isOverride ? expanded.override : collected.series.get(expanded.seriesId)) as T;
    const allDay = isOverride ? undefined : collected.allDay.get(expanded.seriesId);
    return {
        ...base(item, adapter),
        key: `${expanded.seriesId}@${expanded.originalStart}`,
        start: expanded.start,
        end: allDay ? allDayEnd(expanded.start, allDay, allDay.timeZone) : expanded.end,
        isRecurring: true,
        isOverride,
        seriesId: expanded.seriesId,
        originalStart: expanded.originalStart,
    };
}

const DAY = 86_400_000;
/** The latest instant a `Date` can hold. */
const LATEST_INSTANT = 8.64e15;

/** Code-unit order of keys, the same in every runtime locale. */
const compareKeys = (a: string, b: string): number => (a < b ? -1 : Number(a > b));
const byStartThenKey = <T>(a: Occurrence<T>, b: Occurrence<T>): number => a.start - b.start || compareKeys(a.key, b.key);

/**
 * Places `items` in `range` (half-open, epoch ms): single items as they are,
 * recurring items expanded (RRULE, EXDATE, RDATE, overrides) in their own
 * zone, or `zone` (the display zone) when they have none. A `skip` marking
 * cancels the generated occurrences of a series that start inside it and
 * reports them in `skippedOccurrences`; single items and overrides are never
 * skipped, since someone placed them there on purpose. At most
 * `maxOccurrences` (default 5000) are placed, the earliest first; `truncated`
 * says when that cut the list.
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
    maxOccurrences?: number,
): OccurrenceResult<T> {
    const collected = collect(items, adapter, range, zone);
    // Widened a day each way: the expansion measures an all-day series by its first day's milliseconds (23 or 25
    // on a DST day), while its occurrences are whole local days; each is checked against `range` once it is.
    const widened = { start: Math.max(range.start - DAY, -LATEST_INSTANT), end: Math.min(range.end + DAY, LATEST_INSTANT) };
    const expansion = expandRecurrence(collected.sources, collected.overrides, widened, { maxOccurrences });
    // Skips are expanded from the earliest occurrence start, so an occurrence that began before the range
    // is skipped (or not) the same way in every view that shows it.
    const earliest = expansion.occurrences.reduce((first, occurrence) => Math.min(first, occurrence.start), range.start);
    const skips = expandMarkings(markings.filter(marking => marking.effect === 'skip'), { start: earliest, end: range.end }, zone);
    const occurrences = [...collected.singles];
    const skippedOccurrences: Occurrence<T>[] = [];
    for (const expanded of expansion.occurrences) {
        const occurrence = fromExpanded(expanded, collected, adapter);
        if (!intersects(occurrence, range)) continue;
        // Keys stay unique: an item whose id is the key an occurrence would get (`desk@12`) wins, in every range, shown or not.
        if (collected.singleIds.has(occurrence.key)) {
            devWarn(`Item "${occurrence.key}" has the key of an occurrence of series "${expanded.seriesId}"; the item is shown and the occurrence ignored`);
            continue;
        }
        const skipped = !occurrence.isOverride && markingsOn({ ...occurrence, end: occurrence.start }, skips, 'skip').length > 0;
        (skipped ? skippedOccurrences : occurrences).push(occurrence);
    }
    occurrences.sort(byStartThenKey);
    skippedOccurrences.sort(byStartThenKey);
    return { occurrences, skippedOccurrences, truncated: expansion.truncated };
}
