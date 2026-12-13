/**
 * Layout: where occurrences go on screen, as plain numbers a view turns into
 * styles. A day column puts overlapping events side by side; a month week
 * stacks bars in lanes and counts what does not fit; a timeline row stacks a
 * key's overlapping items in lanes, which is how a double booking shows.
 *
 * Intervals are half-open, so an event ending at 10:00 and one starting at
 * 10:00 never overlap. A zero-length event is a point that collides with
 * whatever is running at its instant, and with other points there.
 */
import { utcOf } from './civil';
import { intersects } from './markings';
import type { Interval } from './markings';
import type { Occurrence } from './occurrences';
import { startOfDay, startOfDayAfter, zonedParts } from './zoned';

const DAY = 86_400_000;

/** Options shared by the time-based layouts. */
export interface LayoutOptions {
    /**
     * The shortest time an event takes up, in ms: pass the length of the
     * smallest block the view paints, so a short event drawn taller than it
     * lasts gets room beside its neighbours. Default 0 (an event takes its own length).
     */
    minLength?: number;
}

/** One event in a day column. Its rectangle is `column / columns` wide from the left, `span / columns` wide. */
export interface DayColumnPlacement<T> {
    occurrence: Occurrence<T>;
    column: number;
    /** Columns in its group of overlapping events. */
    columns: number;
    /** Columns it covers: it expands right while they are free. */
    span: number;
    /** Start and end cut to the day. */
    start: number;
    end: number;
    /** It began on an earlier day (show a continuation mark at the top). */
    startsBefore: boolean;
    /** It ends on a later day. */
    endsAfter: boolean;
}

/** One bar in a month-view week row. Days count from 0, the week's first day. */
export interface WeekBar<T> {
    occurrence: Occurrence<T>;
    lane: number;
    startDay: number;
    /** Inclusive. */
    endDay: number;
    /** The occurrence began before this week (the bar is cut at its left edge). */
    continuesBefore: boolean;
    continuesAfter: boolean;
}

/** A month-view week row. */
export interface MonthWeekLayout<T> {
    /** Bars in lanes below `maxLanes`, by first day, longest first. */
    bars: WeekBar<T>[];
    /** Per day, the occurrences that did not fit there ("+N more" is the length). */
    hidden: Occurrence<T>[][];
}

/** One row of a timeline: a dimension key and its items in lanes. */
export interface LaneRow<T> {
    key: string;
    /** Lanes the row needs: 0 when it has no items, 2 or more when items overlap. */
    lanes: number;
    /** By start. */
    items: { occurrence: Occurrence<T>; lane: number }[];
}

/** Where an interval stops taking room: never before `start + minLength`, and a point takes a moment. */
const reachOf = (start: number, end: number, minLength: number): number => Math.max(end, start + Math.max(minLength, 1));

/** The first lane free from `start` (its last item reaches no further than `start`), taking it up to `reach`. */
function takeLane(lanes: number[], start: number, reach: number): number {
    let lane = lanes.findIndex(laneReach => laneReach <= start);
    if (lane === -1) lane = lanes.push(reach) - 1;
    else lanes[lane] = reach;
    return lane;
}

interface Slot<T> {
    occurrence: Occurrence<T>;
    start: number;
    end: number;
    reach: number;
}

/** Code-unit order: the same in every locale, so equal events land in the same places everywhere. */
const byKey = (a: string, b: string): number => Number(a > b) - Number(a < b);

/** Earlier first; at one start the longer first, so it takes the leftmost column or top lane. */
const byStartThenLength = <T>(a: Slot<T>, b: Slot<T>): number =>
    a.start - b.start || b.reach - a.reach || byKey(a.occurrence.key, b.occurrence.key);

/**
 * Places the timed occurrences of one day side by side: no two overlapping
 * events share horizontal room, and each one spreads right over the columns
 * its group leaves free beside it. All-day occurrences are left out (they
 * belong to the all-day row, see `layoutMonthWeek`).
 *
 * @param day Any instant of the day, read in `zone`.
 * @example
 * const placed = layoutDayColumn(occurrences, Date.now(), 'Europe/Berlin', { minLength: 15 * 60_000 });
 * // [{ occurrence, column: 0, columns: 2, span: 1, start, end, startsBefore: false, endsAfter: false }, …]
 */
export function layoutDayColumn<T>(occurrences: readonly Occurrence<T>[], day: number, zone: string, options: LayoutOptions = {}): DayColumnPlacement<T>[] {
    const dayStart = startOfDay(day, zone);
    const range = { start: dayStart, end: startOfDayAfter(dayStart, 1, zone) };
    const minLength = options.minLength ?? 0;
    const slots = occurrences
        .filter(occurrence => !occurrence.allDay && intersects(occurrence, range))
        .map(occurrence => {
            const start = Math.max(occurrence.start, range.start);
            const end = Math.min(occurrence.end, range.end);
            return { occurrence, start, end, reach: reachOf(start, end, minLength) };
        })
        .sort(byStartThenLength);
    const placed: DayColumnPlacement<T>[] = [];
    let group: Slot<T>[] = [];
    let groupReach = -Infinity;
    for (const slot of slots) {
        if (slot.start >= groupReach) {
            placed.push(...placeGroup(group, range));
            group = [];
        }
        group.push(slot);
        groupReach = Math.max(groupReach, slot.reach);
    }
    placed.push(...placeGroup(group, range));
    return placed;
}

/** Columns for one group of transitively overlapping events, then each event's span to the right. */
function placeGroup<T>(group: Slot<T>[], range: Interval): DayColumnPlacement<T>[] {
    const lanes: number[] = [];
    const columns = group.map(slot => takeLane(lanes, slot.start, slot.reach));
    const overlaps = (a: Slot<T>, b: Slot<T>): boolean => a.start < b.reach && b.start < a.reach;
    const taken = (slot: Slot<T>, column: number): boolean => group.some((other, at) => columns[at] === column && overlaps(slot, other));
    return group.map((slot, index) => {
        const column = columns[index];
        let span = 1;
        while (column + span < lanes.length && !taken(slot, column + span)) span++;
        return {
            occurrence: slot.occurrence, column, columns: lanes.length, span, start: slot.start, end: slot.end,
            startsBefore: slot.occurrence.start < range.start, endsAfter: slot.occurrence.end > range.end,
        };
    });
}

/**
 * Places a week row of a month view: each occurrence becomes one bar over the
 * days it covers in `zone` (cut at the week's edges, with continuation flags),
 * in the first lane free on all those days. A bar that would land in lane
 * `maxLanes` or below is hidden whole and listed on each of its days, even a
 * day where a lower lane is free (a bar is never shown in pieces).
 *
 * @param weekStart Any instant of the week's first day, read in `zone`.
 * @example
 * const week = layoutMonthWeek(occurrences, startOfWeek(day, 1, zone), zone, 3);
 * // week.hidden[2].length → "+2 more" on Wednesday
 */
export function layoutMonthWeek<T>(occurrences: readonly Occurrence<T>[], weekStart: number, zone: string, maxLanes: number): MonthWeekLayout<T> {
    const dateOf = (instant: number): number => {
        const { year, month, day } = zonedParts(instant, zone);
        return utcOf(year, month, day);
    };
    const first = dateOf(weekStart);
    const dayIndex = (instant: number): number => Math.round((dateOf(instant) - first) / DAY);
    const spans = occurrences
        .map(occurrence => ({ occurrence, from: dayIndex(occurrence.start), to: dayIndex(occurrence.end > occurrence.start ? occurrence.end - 1 : occurrence.start) }))
        .filter(({ from, to }) => to >= 0 && from <= 6)
        .map(({ occurrence, from, to }) => ({ occurrence, from, to, startDay: Math.max(from, 0), endDay: Math.min(to, 6) }))
        .sort((a, b) => a.startDay - b.startDay || b.endDay - a.endDay || Number(b.occurrence.allDay) - Number(a.occurrence.allDay)
            || a.occurrence.start - b.occurrence.start || byKey(a.occurrence.key, b.occurrence.key));
    const lanes: number[] = [];
    const bars: WeekBar<T>[] = [];
    const hidden: Occurrence<T>[][] = Array.from({ length: 7 }, () => []);
    for (const { occurrence, from, to, startDay, endDay } of spans) {
        const lane = takeLane(lanes, startDay, endDay + 1);
        if (lane < maxLanes) {
            bars.push({ occurrence, lane, startDay, endDay, continuesBefore: from < 0, continuesAfter: to > 6 });
            continue;
        }
        for (let day = startDay; day <= endDay; day++) hidden[day].push(occurrence);
    }
    return { bars, hidden };
}

/**
 * Lays out timeline rows: for each key of `dimension`, in the order given,
 * the occurrences assigned to it within `range`, stacked in lanes so that
 * overlapping items never share one. An occurrence with several keys appears
 * in each of their rows; a key with no items gets an empty row. A key listed
 * twice gets one row, where it first appears.
 *
 * @example
 * const rows = layoutLanes(occurrences, 'worker', workers.map(w => w.id), { start, end });
 * // [{ key: 'w12', lanes: 2, items: [{ occurrence, lane: 0 }, { occurrence, lane: 1 }] }, …]
 */
export function layoutLanes<T>(occurrences: readonly Occurrence<T>[], dimension: string, keys: readonly string[], range: Interval, options: LayoutOptions = {}): LaneRow<T>[] {
    const minLength = options.minLength ?? 0;
    const rows = [...new Set(keys)].map(key => ({ key, slots: [] as Slot<T>[] }));
    const slotsOf = new Map(rows.map(row => [row.key, row.slots]));
    for (const occurrence of occurrences) {
        if (!intersects(occurrence, range)) continue;
        const slot = { occurrence, start: occurrence.start, end: occurrence.end, reach: reachOf(occurrence.start, occurrence.end, minLength) };
        // A hand-written adapter may list a key twice; one item is still one booking.
        for (const key of new Set(occurrence.dimensions[dimension])) slotsOf.get(key)?.push(slot);
    }
    return rows.map(({ key, slots }) => {
        const lanes: number[] = [];
        slots.sort(byStartThenLength);
        const items = slots.map(slot => ({ occurrence: slot.occurrence, lane: takeLane(lanes, slot.start, slot.reach) }));
        return { key, lanes: lanes.length, items };
    });
}
