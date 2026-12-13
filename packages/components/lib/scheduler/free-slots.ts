/**
 * Free time: the starts where a set of keys (attendees, providers, rooms) has
 * nothing booked, is inside its available windows and outside the blocks that
 * apply to it. Used for "find a time" (every attendee free) and for public
 * booking (any provider free).
 */
import { utcOf } from './civil';
import { expandMarkings, markingApplies } from './markings';
import type { Interval, MarkingOccurrence, SchedulerMarking } from './markings';
import type { Occurrence } from './occurrences';
import { MINUTE, keysIn } from './rule-measures';
import { startOfDay, startOfDayAfter, zonedParts } from './zoned';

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
    /** Ranks the slots, lowest first (a `scoreChange` of booking each, UC-43); equal scores keep time order. Default: time order. Scores must be finite numbers. */
    score?: (slot: FreeSlot) => number;
}

/** A free slot and the keys free in it (in `all` mode, every key). */
export interface FreeSlot {
    start: number;
    end: number;
    keys: string[];
}

const DEFAULT_STEP = 30;

const DAY_MINUTES = 24 * 60;

/** The wall-clock time of `at` in `zone`, as if it were UTC. */
function wallTime(at: number, zone: string): number {
    const { year, month, day, hour, minute, second, millisecond } = zonedParts(at, zone);
    return utcOf(year, month, day, hour, minute, second, millisecond);
}

/**
 * Every instant in the range whose wall-clock time is on the step grid from
 * local midnight: both 02:30s of a night the clocks go back, none in the hour
 * they skip. Each grid time of a day is read with the offset the day starts
 * with and the one it ends with (no zone changes twice in a day), and kept
 * for each offset under which it really is that wall-clock time.
 */
function slotStarts(range: Interval, zone: string, step: number): number[] {
    const starts = new Set<number>();
    let day = startOfDay(range.start, zone);
    while (day < range.end) {
        // From day start to day start: a range ending before 01:00 still reaches the day after one that starts then.
        const next = startOfDayAfter(day, 1, zone);
        for (const at of dayGrid(day, next, zone, step)) if (at >= range.start) starts.add(at);
        day = next;
    }
    return [...starts].sort((a, b) => a - b);
}

/** The grid instants of the local day from `day` to `next`. */
function dayGrid(day: number, next: number, zone: string, step: number): number[] {
    const { year, month, day: date } = zonedParts(day, zone);
    const midnight = utcOf(year, month, date);
    const offsets = [...new Set([wallTime(day, zone) - day, wallTime(next - 1, zone) - (next - 1)])];
    const grid: number[] = [];
    for (let minute = 0; minute < DAY_MINUTES; minute += step) {
        const wall = midnight + minute * MINUTE;
        grid.push(...offsets.map(offset => wall - offset).filter(at => wallTime(at, zone) === wall));
    }
    return grid;
}

/** A whole number of minutes above 0 for `step`; a finite number above 0 for `duration`. */
function checkLengths(step: number, duration: number): void {
    if (!Number.isInteger(step) || step <= 0) throw new RangeError(`findFreeSlots: step must be a whole number of minutes above 0, got ${step}`);
    if (!Number.isFinite(duration) || duration <= 0) throw new RangeError(`findFreeSlots: duration must be a number of minutes above 0, got ${duration}`);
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

/** What a key's calendar is read from. */
type CalendarSource<T> = Pick<FindFreeSlotsOptions<T>, 'occurrences' | 'dimension' | 'range' | 'windows'>;

function calendarsOf<T>(options: CalendarSource<T>, keys: readonly string[], blocks: readonly MarkingOccurrence[]): Calendar[] {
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
    // A zero-length block, like a zero-length item, takes no time.
    const blocksOf = (key: string): MarkingOccurrence[] =>
        blocks.filter(block => block.end > block.start && markingApplies(block.marking, { type: undefined, dimensions: { [dimension]: [key] } }));
    return keys.map(key => ({
        key,
        busy: merge([...(booked.get(key) ?? []), ...blocksOf(key)]),
        windows: options.windows === undefined ? undefined : merge(options.windows(key, range)),
    }));
}

/** Whether `slot` misses every busy interval and, with windows, lies inside one. */
function isFree(slot: Interval, busy: readonly Interval[], windows: readonly Interval[] | undefined): boolean {
    const next = firstEndingAfter(busy, slot.start);
    // `<= slot.start` adds only the instant of a zero-length slot (a deadline): a booking that starts at it holds it, as the overlap measures count it.
    if (next !== undefined && (next.start <= slot.start || next.start < slot.end)) return false;
    if (windows === undefined) return true;
    const opening = firstEndingAfter(windows, slot.start);
    return opening !== undefined && opening.start <= slot.start && opening.end >= slot.end;
}

const blocksIn = (markings: readonly SchedulerMarking[] | undefined, range: Interval, zone: string): MarkingOccurrence[] =>
    expandMarkings(markings ?? [], range, zone).filter(block => block.marking.effect === 'block');

/** Options of `keysFreeAt`: those of `findFreeSlots` that say who is busy when. */
export type KeysFreeOptions<T> = Pick<FindFreeSlotsOptions<T>, 'occurrences' | 'dimension' | 'keys' | 'zone' | 'windows' | 'markings'>;

/**
 * The keys free for all of `slot`, by the rule `findFreeSlots` uses: nothing
 * of theirs overlaps it, it is inside their windows and outside every block
 * that applies to them. In the order given.
 *
 * @example
 * keysFreeAt({ occurrences, dimension: 'doctor', keys: ['dr-a', 'dr-b'], zone }, { start, end })
 */
export function keysFreeAt<T>(options: KeysFreeOptions<T>, slot: Interval): string[] {
    // An instant's range would be empty, and expanding blocks and windows over it finds none: read them over its first minute.
    const span = slot.end > slot.start ? slot : { start: slot.start, end: slot.start + MINUTE };
    const calendars = calendarsOf({ ...options, range: span }, [...new Set(options.keys)], blocksIn(options.markings, span, options.zone));
    return calendars.filter(calendar => isFree(slot, calendar.busy, calendar.windows)).map(calendar => calendar.key);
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
    checkLengths(step, options.duration);
    const length = options.duration * MINUTE;
    const calendars = calendarsOf(options, [...new Set(options.keys)], blocksIn(options.markings, range, zone));
    const slots: FreeSlot[] = [];
    for (const start of slotStarts(range, zone, step)) {
        const slot = { start, end: start + length };
        if (slot.end > range.end) break;
        const free = calendars.filter(calendar => isFree(slot, calendar.busy, calendar.windows)).map(calendar => calendar.key);
        // With no keys to ask, no slot is free for anyone, in either mode.
        const enough = free.length > 0 && (mode !== 'all' || free.length === calendars.length);
        if (enough) slots.push({ ...slot, keys: free });
    }
    const { score } = options;
    if (score === undefined) return slots;
    const scored = slots.map(slot => ({ slot, cost: score(slot) }));
    scored.sort((a, b) => a.cost - b.cost || a.slot.start - b.slot.start);
    return scored.map(({ slot }) => slot);
}
