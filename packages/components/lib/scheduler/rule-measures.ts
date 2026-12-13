/**
 * What rules measure: how many items overlap at each instant (a sweep over
 * start-sorted occurrences), and how time splits into the display zone's days,
 * weeks and months.
 */
import type { Interval } from './markings';
import type { Occurrence } from './occurrences';
import type { Weekday } from './types';
import { addMonths, fromZoned, startOfDay, startOfDayAfter, startOfWeek, zonedParts } from './zoned';

/** One minute in milliseconds. */
export const MINUTE = 60_000;

/** A stretch of time with the same set of items in it. */
export interface Segment<T> {
    start: number;
    /** Exclusive; equal to `start` for the instant of a zero-length item. */
    end: number;
    /** The items covering the stretch. */
    active: Occurrence<T>[];
}

/**
 * Splits time into stretches over which the same items overlap, in O(n log n
 * + n·k) for k items at once. Touching items (one ends where the next starts)
 * never share a stretch. A zero-length item counts at its instant, together
 * with the items covering that instant.
 *
 * @example segments(byStart).filter(segment => segment.active.length > 1) // the double bookings
 */
export function segments<T>(occurrences: readonly Occurrence<T>[]): Segment<T>[] {
    const sorted = [...occurrences].sort((a, b) => a.start - b.start);
    const points = [...new Set(sorted.flatMap(occurrence => [occurrence.start, occurrence.end]))].sort((a, b) => a - b);
    const result: Segment<T>[] = [];
    let active: Occurrence<T>[] = [];
    let next = 0;
    for (const [index, point] of points.entries()) {
        active = active.filter(occurrence => occurrence.end > point);
        const instants: Occurrence<T>[] = [];
        for (; next < sorted.length && sorted[next].start === point; next++) {
            const occurrence = sorted[next];
            (occurrence.end === point ? instants : active).push(occurrence);
        }
        if (instants.length > 0) result.push({ start: point, end: point, active: [...active, ...instants] });
        if (index + 1 < points.length && active.length > 0) result.push({ start: point, end: points[index + 1], active: [...active] });
    }
    return result;
}

/** A calendar period of the display zone. */
export type RulePeriod = 'day' | 'week' | 'month' | 'year';

/** Where the time library counts days, weeks and months. */
export interface PeriodClock {
    zone: string;
    weekStartsOn: Weekday;
}

/**
 * The start of the `period` containing `instant`, in the clock's zone.
 *
 * @example periodStart(Date.parse('2026-03-18T12:00:00Z'), 'week', { zone: 'Europe/Berlin', weekStartsOn: 1 }) // Monday 16 March, 00:00 Berlin
 */
export function periodStart(instant: number, period: RulePeriod, clock: PeriodClock): number {
    if (period === 'day') return startOfDay(instant, clock.zone);
    if (period === 'week') return startOfWeek(instant, clock.weekStartsOn, clock.zone);
    const { year, month } = zonedParts(instant, clock.zone);
    return fromZoned({ year, month: period === 'year' ? 1 : month, day: 1 }, clock.zone);
}

/** The start of the period after the one starting at `start`: 23, 24 or 25 hours on for a day across DST. */
export function nextPeriod(start: number, period: RulePeriod, zone: string): number {
    // A period starts where a day starts, which is 01:00 where midnight is skipped: the next one starts at its own day's start.
    if (period === 'month' || period === 'year') return startOfDay(addMonths(start, period === 'year' ? 12 : 1, zone), zone);
    return startOfDayAfter(start, period === 'week' ? 7 : 1, zone);
}

/**
 * The whole periods that `range` touches, so a rule sees the full week even
 * when the view starts on a Wednesday.
 *
 * @example periodRange(visibleWeek, 'month', clock) // from the 1st of the first month to the 1st after the last
 */
export function periodRange(range: Interval, period: RulePeriod, clock: PeriodClock): Interval {
    const last = periodStart(Math.max(range.start, range.end - 1), period, clock);
    return { start: periodStart(range.start, period, clock), end: nextPeriod(last, period, clock.zone) };
}

/** Every period of the clock that `range` touches, in order. */
export function periodsIn(range: Interval, period: RulePeriod, clock: PeriodClock): Interval[] {
    const { start, end } = periodRange(range, period, clock);
    const periods: Interval[] = [];
    for (let at = start; at < end; at = nextPeriod(at, period, clock.zone)) periods.push({ start: at, end: nextPeriod(at, period, clock.zone) });
    return periods;
}

/** Which window an item counts in: its share of each (split), or all of it where it starts or ends. */
export type RuleAttribution = 'split' | 'start' | 'end';

/** Instants, sorted, each with the positions (in a list) of the parts it stands for. */
interface Instants {
    at: number[];
    positions: number[][];
}

/** A list's parts indexed once, by position: every window a rule reads is then a binary search, not a scan. */
interface PartIndex {
    /** Positions by start, and those starts. */
    order: number[];
    starts: number[];
    /** The longest part: a part a window holds starts at most this long before the window. */
    longest: number;
    /** Each item's parts at its first start, or at its last instant. */
    first: Instants;
    last: Instants;
}

/** The first position in sorted `values` holding `value` or more. */
function lowerBound(values: readonly number[], value: number): number {
    let low = 0;
    let high = values.length;
    while (low < high) {
        const middle = (low + high) >>> 1;
        if (values[middle] < value) low = middle + 1;
        else high = middle;
    }
    return low;
}

function instantsOf(byItem: ReadonlyMap<string, { at: number; positions: number[] }>): Instants {
    const sorted = [...byItem.values()].sort((a, b) => a.at - b.at);
    return { at: sorted.map(item => item.at), positions: sorted.map(item => item.positions) };
}

function indexOf<T>(list: readonly Occurrence<T>[]): PartIndex {
    const order = list.map((...[, position]) => position).sort((a, b) => list[a].start - list[b].start);
    const first = new Map<string, { at: number; positions: number[] }>();
    const last = new Map<string, { at: number; positions: number[] }>();
    for (const position of order) {
        const { key, start, end } = list[position];
        // An item cut into parts (by `during`) is one item: its first part's start and its last instant place it whole.
        const lastInstant = Math.max(start, end - 1);
        const firstItem = first.get(key) ?? { at: start, positions: [] };
        firstItem.positions.push(position);
        first.set(key, firstItem);
        const lastItem = last.get(key) ?? { at: lastInstant, positions: [] };
        lastItem.at = Math.max(lastItem.at, lastInstant);
        lastItem.positions.push(position);
        last.set(key, lastItem);
    }
    return {
        order,
        starts: order.map(position => list[position].start),
        longest: list.reduce((longest, part) => Math.max(longest, part.end - part.start), 0),
        first: instantsOf(first),
        last: instantsOf(last),
    };
}

/**
 * Reads the parts of one list a window holds, by start. Split cuts each item
 * to the window (a zero-length item is in the window of its instant); start
 * and end take the whole item into the window holding its start, or its last
 * instant.
 */
export type PartsReader<T> = (range: Interval, attribute: RuleAttribution) => Occurrence<T>[];

/**
 * A reader of the windows of `list`: the list is indexed once, here, so each
 * window is a binary search. It reads the list as it was when it was made.
 */
export function partsReader<T>(list: readonly Occurrence<T>[]): PartsReader<T> {
    const snapshot = [...list];
    const index = indexOf(snapshot);
    return (range, attribute) => readParts(snapshot, index, range, attribute);
}

function readParts<T>(list: readonly Occurrence<T>[], index: PartIndex, range: Interval, attribute: RuleAttribution): Occurrence<T>[] {
    if (attribute === 'split') {
        return index.order.slice(lowerBound(index.starts, range.start - index.longest), lowerBound(index.starts, range.end))
            .map(position => list[position])
            .filter(occurrence => (occurrence.start === occurrence.end ? occurrence.start >= range.start : occurrence.end > range.start))
            .map(occurrence => ({ ...occurrence, start: Math.max(occurrence.start, range.start), end: Math.min(occurrence.end, range.end) }));
    }
    const instants = attribute === 'start' ? index.first : index.last;
    const positions = instants.positions.slice(lowerBound(instants.at, range.start), lowerBound(instants.at, range.end)).flat();
    positions.sort((a, b) => list[a].start - list[b].start);
    return positions.map(position => list[position]);
}

/** A measured value and the items it counted. */
export interface WindowValue<T> {
    value: number;
    counted: readonly Occurrence<T>[];
}

/** Each item once, by its first part: a rule's `during` windows can cut one item into parts. */
export function firstParts<T>(parts: readonly Occurrence<T>[]): Occurrence<T>[] {
    const firsts = new Map<string, Occurrence<T>>();
    for (const part of parts) {
        if (!firsts.has(part.key)) firsts.set(part.key, part);
    }
    return [...firsts.values()];
}

/** The unit a total is in. */
export function totalUnit<T>(of: TotalOf<T>): 'minutes' | 'count' {
    return of === 'minutes' ? 'minutes' : 'count';
}

/** What a total adds up: minutes, items, or a weight per item. */
export type TotalOf<T> = PeriodMeasure | { weight: (item: T) => number };

/** Minutes inside the window (an item with none is not counted), or each item once by its count or weight. */
export function totalOf<T>(parts: readonly Occurrence<T>[], of: TotalOf<T>): WindowValue<T> {
    if (of === 'minutes') {
        const counted = parts.filter(part => part.end > part.start);
        return { value: counted.reduce((sum, part) => sum + (part.end - part.start) / MINUTE, 0), counted };
    }
    const counted = firstParts(parts);
    const weigh = of === 'count' ? (): number => 1 : (part: Occurrence<T>): number => of.weight(part.item);
    return { value: counted.reduce((sum, part) => sum + weigh(part), 0), counted };
}

/** The number of distinct values `read` gives the items; an item without one adds none. */
export function distinctOf<T>(parts: readonly Occurrence<T>[], read: (item: T) => unknown): WindowValue<T> {
    const values = new Set(parts.map(part => read(part.item)).filter(value => value !== undefined && value !== null));
    return { value: values.size, counted: parts };
}

/** The number of days of the zone the parts touch; a zero-length part touches the day of its instant. */
export function daysOf<T>(parts: readonly Occurrence<T>[], zone: string): WindowValue<T> {
    const days = new Set<number>();
    for (const part of parts) {
        const last = Math.max(part.start, part.end - 1);
        for (let day = startOfDay(part.start, zone); day <= last; day = startOfDayAfter(day, 1, zone)) days.add(day);
    }
    return { value: days.size, counted: parts };
}

/** The first start and the last end of `parts`; folded, as a spread of a key's every occurrence can overflow the stack. */
function extentOf<T>(parts: readonly Occurrence<T>[]): { start: number; end: number } {
    return parts.reduce((extent, part) => ({ start: Math.min(extent.start, part.start), end: Math.max(extent.end, part.end) }), { start: Infinity, end: -Infinity });
}

/** Minutes from the first start to the last end; none without parts. */
export function spanOf<T>(parts: readonly Occurrence<T>[]): WindowValue<T> {
    if (parts.length === 0) return { value: 0, counted: parts };
    const { start, end } = extentOf(parts);
    return { value: (end - start) / MINUTE, counted: parts };
}

/** Minutes between consecutive items with none in between (idle time in a split day); overlapping items leave none. */
export function idleOf<T>(parts: readonly Occurrence<T>[]): WindowValue<T> {
    const sorted = [...parts].sort((a, b) => a.start - b.start);
    let idle = 0;
    let reached = sorted[0]?.end ?? 0;
    for (const part of sorted.slice(1)) {
        idle += Math.max(0, part.start - reached);
        reached = Math.max(reached, part.end);
    }
    return { value: idle / MINUTE, counted: parts };
}

/** What a total per period adds up: minutes (split at period boundaries) or items (by the period they start in). */
export type PeriodMeasure = 'minutes' | 'count';

/**
 * The totals of `list` in each period it touches, only the periods where it
 * has some: minutes split at period boundaries (a zero-length item adds none),
 * items counted once, in the period they start in.
 */
function periodValues<T>(list: readonly Occurrence<T>[], period: RulePeriod, measure: PeriodMeasure, clock: PeriodClock): PeriodValue[] {
    // One past the last end, so an instant at the very end still has its period.
    const extent = extentOf(list);
    const span = { start: extent.start, end: extent.end + 1 };
    const read = partsReader(list);
    return periodsIn(span, period, clock)
        .map(range => ({ periodStart: range.start, ...totalOf(read(range, measure === 'count' ? 'start' : 'split'), measure) }))
        .filter(total => total.counted.length > 0)
        .map(({ periodStart, value }) => ({ periodStart, value }));
}

/** Options of `measurePerPeriod`. */
export interface MeasurePerPeriodOptions {
    dimension: string;
    period: RulePeriod;
    /** Default `'minutes'`. */
    measure?: PeriodMeasure;
    /** The zone days, weeks and months are counted in. */
    zone: string;
    /** Default 1 (Monday). */
    weekStartsOn?: Weekday;
}

/** One period's total. */
export interface PeriodValue {
    periodStart: number;
    value: number;
}

const NO_KEYS: readonly string[] = [];

/**
 * The keys of an occurrence in a dimension, each once; none when the adapter
 * does not map that dimension. A key listed twice on one item still counts it once.
 */
export function keysIn<T>(occurrence: Occurrence<T>, dimension: string): readonly string[] {
    const keys = occurrence.dimensions[dimension] ?? NO_KEYS;
    // Called per item on every evaluation and preview: only a list of two or more can repeat a key.
    return keys.length < 2 ? keys : [...new Set(keys)];
}

/**
 * The same totals `maxPerPeriod` checks, for display: each key's minutes or
 * items in each period, only the periods where it has some. The grouped views
 * show them as "38 h / 40 h" beside a row.
 *
 * @example
 * const hours = measurePerPeriod(occurrences, { dimension: 'worker', period: 'week', zone: 'Europe/Berlin' });
 * hours.get('w01') // [{ periodStart: monday, value: 2400 }]
 */
export function measurePerPeriod<T>(occurrences: readonly Occurrence<T>[], options: MeasurePerPeriodOptions): Map<string, PeriodValue[]> {
    const { dimension, period, measure = 'minutes', zone, weekStartsOn = 1 } = options;
    const byKey = new Map<string, Occurrence<T>[]>();
    for (const occurrence of occurrences) {
        for (const key of keysIn(occurrence, dimension)) {
            const list = byKey.get(key) ?? [];
            list.push(occurrence);
            byKey.set(key, list);
        }
    }
    return new Map([...byKey].map(([key, list]) => [
        key,
        periodValues(list, period, measure, { zone, weekStartsOn }),
    ]));
}
