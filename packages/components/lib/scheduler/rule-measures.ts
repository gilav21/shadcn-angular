/**
 * What rules measure: how many items overlap at each instant (a sweep over
 * start-sorted occurrences), and how time splits into the display zone's days,
 * weeks and months.
 */
import type { Interval } from './markings';
import type { Occurrence } from './occurrences';
import type { Weekday } from './types';
import { addDays, addMonths, fromZoned, startOfDay, startOfWeek, zonedParts } from './zoned';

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
export type RulePeriod = 'day' | 'week' | 'month';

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
    return fromZoned({ year, month, day: 1 }, clock.zone);
}

/** The start of the period after the one starting at `start`: 23, 24 or 25 hours on for a day across DST. */
export function nextPeriod(start: number, period: RulePeriod, zone: string): number {
    if (period === 'month') return addMonths(start, 1, zone);
    return addDays(start, period === 'week' ? 7 : 1, zone);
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

/** One period's share of an interval. */
export interface PeriodShare {
    period: Interval;
    minutes: number;
}

/**
 * Splits `interval` at the period boundaries of the clock's zone: a night
 * 22:00–06:00 gives 2 h to one day and 6 h to the next (5 h on a spring-forward
 * night). A zero-length interval belongs to the period of its instant.
 *
 * @example splitByPeriod({ start: saturday22h, end: sunday06h }, 'day', clock) // [{ minutes: 120 }, { minutes: 360 }] (300 on a spring-forward night)
 */
export function splitByPeriod(interval: Interval, period: RulePeriod, clock: PeriodClock): PeriodShare[] {
    const shares: PeriodShare[] = [];
    let start = periodStart(interval.start, period, clock);
    do {
        const end = nextPeriod(start, period, clock.zone);
        const overlap = Math.min(end, interval.end) - Math.max(start, interval.start);
        shares.push({ period: { start, end }, minutes: Math.max(0, overlap) / MINUTE });
        start = end;
    } while (start < interval.end);
    return shares;
}

/** What a total per period adds up: minutes (split at period boundaries) or items (by the period they start in). */
export type PeriodMeasure = 'minutes' | 'count';

/** One period's total of a key, with the items that make it. */
export interface PeriodTotal<T> {
    period: Interval;
    value: number;
    occurrences: Occurrence<T>[];
}

function addTo<T>(totals: Map<number, PeriodTotal<T>>, period: Interval, value: number, occurrence: Occurrence<T>): void {
    const total = totals.get(period.start) ?? { period, value: 0, occurrences: [] };
    total.value += value;
    total.occurrences.push(occurrence);
    totals.set(period.start, total);
}

/**
 * The totals of `list` in each period it touches, by period start. A minutes
 * total counts only the time inside the period, so a zero-length item adds
 * nothing and is not listed; a count adds each item once, to the period it
 * starts in.
 */
export function periodTotals<T>(list: readonly Occurrence<T>[], period: RulePeriod, measure: PeriodMeasure, clock: PeriodClock): PeriodTotal<T>[] {
    const totals = new Map<number, PeriodTotal<T>>();
    // A rule's windows can cut one item into parts: it is still one item, counted where its first part starts.
    const counted = new Set<string>();
    for (const occurrence of list) {
        if (measure === 'count') {
            if (counted.has(occurrence.key)) continue;
            counted.add(occurrence.key);
            const start = periodStart(occurrence.start, period, clock);
            addTo(totals, periodRange({ start, end: start + 1 }, period, clock), 1, occurrence);
            continue;
        }
        for (const share of splitByPeriod(occurrence, period, clock)) {
            if (share.minutes > 0) addTo(totals, share.period, share.minutes, occurrence);
        }
    }
    return [...totals.values()].sort((a, b) => a.period.start - b.period.start);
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
        periodTotals(list, period, measure, { zone, weekStartsOn }).map(total => ({ periodStart: total.period.start, value: total.value })),
    ]));
}
