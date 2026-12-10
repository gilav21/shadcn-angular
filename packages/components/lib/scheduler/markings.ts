/**
 * Markings: periods drawn behind the items. `shade` is only visual (exam
 * weeks, out-of-hours); `block` makes any item touching it a violation of the
 * `respectBlocks` rule (a lunch break, a vacation); `skip` cancels the
 * recurring occurrences that start inside it (a public holiday). A marking may
 * recur, and may be limited to some keys of a dimension or to some item types.
 */
import { readTime } from './adapter';
import type { TimeValue } from './adapter';
import { devWarn } from './dev';
import { expandRecurrence } from './recurrence';
import { addDays } from './zoned';
import type { RecurrenceSource, TimeWindow } from './types';

/** A half-open time range `[start, end)`, epoch ms. */
export type Interval = TimeWindow;

/** A period, optionally recurring: markings, a rule's `during`, availability. */
export interface SchedulerWindow {
    start: TimeValue;
    end: TimeValue;
    /**
     * Marks a whole-day window for views (drawn in the all-day row). Date-only
     * `start`/`end` cover whole days of `timeZone`, or of the display zone.
     */
    allDay?: boolean;
    /** RFC 5545 RRULE: the window repeats, keeping its wall-clock time in `timeZone`. */
    rrule?: string;
    exdates?: readonly TimeValue[];
    /** Zone of the window's wall clock. Default: the display zone. */
    timeZone?: string;
}

export type SchedulerMarkingEffect = 'shade' | 'block' | 'skip';

/** A shaded, blocked or occurrence-skipping period. */
export interface SchedulerMarking extends SchedulerWindow {
    id: string;
    effect: SchedulerMarkingEffect;
    label?: string;
    className?: string;
    /** With `keys`: applies only to items with one of these keys in this dimension (one worker's vacation). */
    dimension?: string;
    keys?: readonly string[];
    /** Applies only to items of these types. */
    types?: readonly string[];
}

/** One occurrence of a marking. */
export interface MarkingOccurrence {
    marking: SchedulerMarking;
    start: number;
    end: number;
}

/** What a marking is matched against: an occurrence's type and dimension keys. */
export interface MarkedItem {
    start: number;
    end: number;
    type: string | undefined;
    dimensions: Readonly<Record<string, readonly string[]>>;
}

/**
 * Whether `item` lies in `interval`. Half-open: an item ending when the
 * interval starts does not touch it. A zero-length item is inside when its
 * instant is.
 */
export function intersects(item: Interval, interval: Interval): boolean {
    if (item.start === item.end) return item.start >= interval.start && item.start < interval.end;
    return item.start < interval.end && interval.start < item.end;
}

function windowIntervals(period: SchedulerWindow, range: Interval, zone: string, seriesId: string): Interval[] {
    const at = period.timeZone ?? zone;
    const start = readTime(period.start, at);
    const end = Math.max(start, readTime(period.end, at));
    if (!period.rrule) return intersects({ start, end }, range) ? [{ start, end }] : [];
    // Expanded as wall-clock time in its zone, so an all-day window stays on local midnights.
    const source: RecurrenceSource = { seriesId, start, end, allDay: false, timeZone: at, rrule: period.rrule, exdates: period.exdates?.map(date => readTime(date, at)) };
    const expansion = expandRecurrence([source], [], range);
    if (expansion.truncated) devWarn(`The recurring marking "${seriesId}" has more occurrences in the range than the cap; the rest are left out`);
    const allDay = period.allDay === true || (typeof period.start === 'string' && DATE_ONLY.test(period.start));
    return expansion.occurrences.map(occurrence => ({ start: occurrence.start, end: allDay ? allDayEnd(occurrence.start, source, at) : occurrence.end }));
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const DAY = 86_400_000;

/**
 * The end of a repeat of an all-day span: as many local days after `start` as
 * the first one lasts, so a repeat on a DST-change day covers 23 or 25 hours.
 *
 * @example allDayEnd(sundayBeforeEaster, { start: firstSunday, end: firstMonday }, 'Europe/Berlin')
 */
export function allDayEnd(start: number, first: Interval, zone: string): number {
    return addDays(start, Math.round((first.end - first.start) / DAY), zone);
}

/**
 * Every occurrence of `markings` overlapping `range`, sorted by start.
 *
 * @example expandMarkings([{ id: 'lunch', start: noon, end: one, rrule: 'FREQ=DAILY', effect: 'block' }], week, 'Asia/Jerusalem')
 */
export function expandMarkings(markings: readonly SchedulerMarking[], range: Interval, zone: string): MarkingOccurrence[] {
    return markings
        .flatMap(marking => windowIntervals(marking, range, zone, marking.id).map(interval => ({ marking, ...interval })))
        .sort((a, b) => a.start - b.start);
}

/**
 * The intervals `windows` cover inside `range`: sorted, with overlapping and
 * touching intervals merged.
 *
 * @example expandWindows([{ start: '2026-12-07T08:00:00+02:00', end: '2026-12-07T16:00:00+02:00', rrule: 'FREQ=DAILY' }], week, 'Asia/Jerusalem')
 */
export function expandWindows(windows: readonly SchedulerWindow[], range: Interval, zone: string): Interval[] {
    const intervals = windows.flatMap((period, index) => windowIntervals(period, range, zone, `window-${index}`)).sort((a, b) => a.start - b.start);
    const merged: Interval[] = [];
    for (const interval of intervals) {
        const last = merged.at(-1);
        if (last && interval.start <= last.end) last.end = Math.max(last.end, interval.end);
        else merged.push({ ...interval });
    }
    return merged;
}

/** Whether a marking's scope (types, dimension keys) includes `item`. */
export function markingApplies(marking: SchedulerMarking, item: Pick<MarkedItem, 'type' | 'dimensions'>): boolean {
    if (marking.types && !marking.types.includes(item.type ?? '')) return false;
    if (marking.dimension === undefined || marking.keys === undefined) return true;
    const keys = item.dimensions[marking.dimension] ?? [];
    return marking.keys.some(key => keys.includes(key));
}

/**
 * The marking occurrences of one effect that touch `item` and whose scope
 * includes it.
 *
 * @example markingsOn(occurrence, expandMarkings(markings, range, zone), 'block')
 */
export function markingsOn(item: MarkedItem, markings: readonly MarkingOccurrence[], effect: SchedulerMarkingEffect): MarkingOccurrence[] {
    return markings.filter(marking => marking.marking.effect === effect && intersects(item, marking) && markingApplies(marking.marking, item));
}
