/**
 * Free time: the starts where a set of keys (attendees, providers, rooms) has
 * nothing booked, is inside its available windows and outside the blocks that
 * apply to it. Used for "find a time" (every attendee free) and for public
 * booking (any provider free).
 */
import { expandMarkings, markingApplies } from './markings';
import type { Interval, MarkingOccurrence, SchedulerMarking } from './markings';
import type { Occurrence } from './occurrences';
import { MINUTE, keysIn } from './rule-measures';
import { addDays, startOfDay, zonedParts } from './zoned';

/** `all`: every key is free (a meeting). `any`: at least one is (a booking with any provider). */
export type FreeSlotMode = 'all' | 'any';

/** Options of `findFreeSlots`. */
export interface FindFreeSlotsOptions<T> {
    /** The occurrences over `range` (from `toOccurrences`). */
    occurrences: readonly Occurrence<T>[];
    /** The dimension whose keys are searched (`attendee`, `doctor`). */
    dimension: string;
    keys: readonly string[];
    /** The slot's length, in minutes. */
    duration: number;
    range: Interval;
    /** The display zone: slots start on its wall clock. */
    zone: string;
    /** A key's available time over the range (a doctor's hours). Omit when keys are always available. */
    windows?: (key: string, range: Interval) => readonly Interval[];
    /** Markings: a `block` that applies to a key (a vacation, a lunch break) makes it busy. */
    markings?: readonly SchedulerMarking[];
    /** Minutes between slot starts on the wall clock, counted from local midnight. Default 30. */
    step?: number;
    mode: FreeSlotMode;
}

/** A free slot and the keys free in it (in `all` mode, every key). */
export interface FreeSlot {
    start: number;
    end: number;
    keys: string[];
}

const DEFAULT_STEP = 30;

const minuteOfDay = (at: number, zone: string): number => {
    const { hour, minute } = zonedParts(at, zone);
    return hour * 60 + minute;
};

/**
 * Every instant in the range whose wall-clock time is on the step grid from
 * local midnight: both 02:30s of a night the clocks go back, none in the hour
 * they skip. Each day steps from its own midnight; after a clock change the
 * step lands off the grid, so its floor is taken when that is a grid time.
 */
function slotStarts(range: Interval, zone: string, step: number): number[] {
    const starts = new Set<number>();
    let day = startOfDay(range.start, zone);
    while (day < range.end) {
        const next = addDays(day, 1, zone);
        for (let at = day; at < next; at += step * MINUTE) {
            const floor = at - (minuteOfDay(at, zone) % step) * MINUTE;
            if (minuteOfDay(floor, zone) % step === 0 && floor >= range.start) starts.add(floor);
        }
        day = next;
    }
    return [...starts].sort((a, b) => a - b);
}

/** Sorted, with overlapping and touching intervals joined. */
function merge(intervals: readonly Interval[]): Interval[] {
    const merged: Interval[] = [];
    for (const interval of [...intervals].sort((a, b) => a.start - b.start)) {
        const last = merged.at(-1);
        if (last && interval.start <= last.end) last.end = Math.max(last.end, interval.end);
        else merged.push({ start: interval.start, end: interval.end });
    }
    return merged;
}

/** The first of the sorted, disjoint `intervals` that ends after `at`. */
function firstEndingAfter(intervals: readonly Interval[], at: number): Interval | undefined {
    let low = 0;
    let high = intervals.length;
    while (low < high) {
        const middle = (low + high) >>> 1;
        if (intervals[middle].end > at) high = middle;
        else low = middle + 1;
    }
    return intervals[low];
}

/** One key's booked time (its items and the blocks that apply to it) and, when given, its windows. */
interface Calendar {
    key: string;
    busy: Interval[];
    windows: Interval[] | undefined;
}

function calendarsOf<T>(options: FindFreeSlotsOptions<T>, keys: readonly string[], blocks: readonly MarkingOccurrence[]): Calendar[] {
    const { dimension, range } = options;
    const wanted = new Set(keys);
    const booked = new Map<string, Interval[]>();
    for (const occurrence of options.occurrences) {
        // A zero-length item (a reminder) takes no time.
        if (occurrence.end === occurrence.start) continue;
        for (const key of keysIn(occurrence, dimension).filter(candidate => wanted.has(candidate))) {
            const list = booked.get(key) ?? [];
            list.push(occurrence);
            booked.set(key, list);
        }
    }
    // A slot has no type, so a block limited to some item types does not close it.
    const blocksOf = (key: string): MarkingOccurrence[] => blocks.filter(block => markingApplies(block.marking, { type: undefined, dimensions: { [dimension]: [key] } }));
    return keys.map(key => ({
        key,
        busy: merge([...(booked.get(key) ?? []), ...blocksOf(key)]),
        windows: options.windows === undefined ? undefined : merge(options.windows(key, range)),
    }));
}

/** Whether `slot` misses every busy interval and, with windows, lies inside one. */
function isFree(slot: Interval, busy: readonly Interval[], windows: readonly Interval[] | undefined): boolean {
    const next = firstEndingAfter(busy, slot.start);
    if (next !== undefined && next.start < slot.end) return false;
    if (windows === undefined) return true;
    const opening = firstEndingAfter(windows, slot.start);
    return opening !== undefined && opening.start <= slot.start && opening.end >= slot.end;
}

/**
 * The slots of `duration` minutes inside `range` where all (or any) of the
 * keys are free: nothing of theirs overlaps (touching is free), each is
 * inside its windows and outside every block that applies to it. Slots start
 * on the wall clock of `zone`, every `step` minutes from local midnight.
 *
 * @example
 * findFreeSlots({ occurrences, dimension: 'attendee', keys: ['ana', 'ben'], duration: 60, range: week, zone: 'Europe/Berlin', mode: 'all' })
 */
export function findFreeSlots<T>(options: FindFreeSlotsOptions<T>): FreeSlot[] {
    const { range, zone, mode, step = DEFAULT_STEP } = options;
    if (!Number.isInteger(step) || step <= 0) throw new RangeError(`findFreeSlots: step must be a whole number of minutes above 0, got ${step}`);
    const length = options.duration * MINUTE;
    const blocks = expandMarkings(options.markings ?? [], range, zone).filter(block => block.marking.effect === 'block');
    const calendars = calendarsOf(options, [...new Set(options.keys)], blocks);
    const slots: FreeSlot[] = [];
    for (const start of slotStarts(range, zone, step)) {
        const slot = { start, end: start + length };
        if (slot.end > range.end) break;
        const free = calendars.filter(calendar => isFree(slot, calendar.busy, calendar.windows)).map(calendar => calendar.key);
        const enough = mode === 'all' ? free.length === calendars.length : free.length > 0;
        if (enough) slots.push({ ...slot, keys: free });
    }
    return slots;
}
