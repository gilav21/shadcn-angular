/**
 * Pure date and placement math of the views.
 *
 * Two ideas carry everything here. A **day stamp** is a calendar date as the
 * epoch ms of its UTC midnight, so date arithmetic never meets a time zone. A
 * **wall time** is an instant as the display zone's clock shows it, encoded the
 * same way: the grid is drawn in wall time (as Outlook does), so every day has
 * the same rows and two events that look like they collide are laid out side by
 * side, also in the hour a DST change repeats.
 */
import { fromZoned, layoutDayColumn, layoutMonthWeek, zonedParts } from '../../lib/scheduler';
import type { Occurrence, Weekday } from '../../lib/scheduler';
import type { SchedulerView } from './scheduler.types';

export const DAY = 86_400_000;
const MINUTE = 60_000;

/** What decides which days a view shows. */
export interface ViewOptions {
    weekStartsOn: Weekday;
    workingDays: readonly number[];
    dayCount: number;
    agendaDays: number;
}

/** A half-open range of day stamps. */
export interface DayRange {
    start: number;
    end: number;
}

export function dayStamp(year: number, month: number, day: number): number {
    return Date.UTC(year, month - 1, day);
}

/** The wall time of an instant in `zone`. */
export function wallOf(instant: number, zone: string): number {
    const parts = zonedParts(instant, zone);
    return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second, parts.millisecond);
}

/** The instant a wall time names in `zone`; a skipped time resolves forward. */
export function instantOfWall(wall: number, zone: string): number {
    const date = new Date(wall);
    return fromZoned({
        year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate(),
        hour: date.getUTCHours(), minute: date.getUTCMinutes(), second: date.getUTCSeconds(), millisecond: date.getUTCMilliseconds(),
    }, zone);
}

export const dayOfWall = (wall: number): number => Math.floor(wall / DAY) * DAY;

export const isoDay = (day: number): string => new Date(day).toISOString().slice(0, 10);

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * The day a `date` input names: a `YYYY-MM-DD` string is that calendar date; a
 * `Date` or a date-time string is an instant, read in `zone`. Anything
 * unreadable is today.
 */
export function toDayStamp(value: Date | string, zone: string): number {
    if (typeof value === 'string') {
        const match = ISO_DATE.exec(value);
        if (match) return dayStamp(Number(match[1]), Number(match[2]), Number(match[3]));
    }
    const instant = value instanceof Date ? value.getTime() : Date.parse(value);
    return dayOfWall(wallOf(Number.isFinite(instant) ? instant : Date.now(), zone));
}

/** Minutes after midnight of `HH:mm`; `24:00` is the end of the day. */
export function clockMinutes(text: string, fallback: number): number {
    const match = /^(\d{1,2}):(\d{2})$/.exec(text);
    if (!match) return fallback;
    const minutes = Number(match[1]) * 60 + Number(match[2]);
    return minutes <= 1440 ? minutes : fallback;
}

const weekday = (day: number): Weekday => new Date(day).getUTCDay() as Weekday;

const weekStartOf = (day: number, weekStartsOn: Weekday): number => day - ((weekday(day) - weekStartsOn + 7) % 7) * DAY;

const sequence = (start: number, count: number): number[] => Array.from({ length: count }, (...[, index]) => start + index * DAY);

/** The days of the `days` view: 1 to 7. */
export const clampDayCount = (count: number): number => Math.min(7, Math.max(1, Math.trunc(count) || 1));

function workDays(day: number, options: ViewOptions): number[] {
    const week = sequence(weekStartOf(day, options.weekStartsOn), 7);
    const working = week.filter(each => options.workingDays.includes(weekday(each)));
    return working.length > 0 ? working : week;
}

/** `day` moved by whole months; a day the target month lacks becomes its last one. */
export function addMonthsTo(day: number, months: number): number {
    const date = new Date(day);
    const year = date.getUTCFullYear();
    const month = date.getUTCMonth() + months;
    const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    return Date.UTC(year, month, Math.min(date.getUTCDate(), last));
}

/** The columns of a time-grid view. */
export function visibleDays(view: SchedulerView, day: number, options: ViewOptions): number[] {
    switch (view) {
        case 'week': return sequence(weekStartOf(day, options.weekStartsOn), 7);
        case 'workWeek': return workDays(day, options);
        case 'days': return sequence(day, clampDayCount(options.dayCount));
        default: return [day];
    }
}

function monthRange(day: number, weekStartsOn: Weekday): DayRange {
    const date = new Date(day);
    const first = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
    const last = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0);
    return { start: weekStartOf(first, weekStartsOn), end: weekStartOf(last, weekStartsOn) + 7 * DAY };
}

/** The period a view covers: what `rangeChange` reports and the title names. */
export function viewRange(view: SchedulerView, day: number, options: ViewOptions): DayRange {
    const year = new Date(day).getUTCFullYear();
    switch (view) {
        case 'month': return monthRange(day, options.weekStartsOn);
        case 'year': return { start: Date.UTC(year, 0, 1), end: Date.UTC(year + 1, 0, 1) };
        case 'agenda': return { start: day, end: day + Math.max(1, options.agendaDays) * DAY };
        default: {
            const days = visibleDays(view, day, options);
            return { start: days[0], end: (days.at(-1) ?? days[0]) + DAY };
        }
    }
}

/** The day Previous (`-1`) or Next (`1`) goes to. */
export function stepDay(view: SchedulerView, day: number, direction: 1 | -1, options: ViewOptions): number {
    switch (view) {
        case 'day': return day + direction * DAY;
        case 'week':
        case 'workWeek': return day + direction * 7 * DAY;
        case 'days': return day + direction * clampDayCount(options.dayCount) * DAY;
        case 'month': return addMonthsTo(day, direction);
        case 'year': return addMonthsTo(day, direction * 12);
        case 'agenda': return day + direction * Math.max(1, options.agendaDays) * DAY;
    }
}

/**
 * The occurrence moved into wall time. A timed one keeps its place on the
 * display zone's clock. An all-day one is a date, not an instant: it stays on
 * the dates of its own zone (`itemZone`) whatever zone is displayed.
 */
export function toWall<T>(occurrence: Occurrence<T>, zone: string, itemZone: string): Occurrence<T> {
    if (occurrence.allDay) {
        const start = dayOfWall(wallOf(occurrence.start, itemZone));
        const end = dayOfWall(wallOf(Math.max(occurrence.start, occurrence.end - 1), itemZone)) + DAY;
        return { ...occurrence, start, end };
    }
    const start = wallOf(occurrence.start, zone);
    const end = wallOf(occurrence.end, zone);
    // An event ending in the repeated hour can read as ending before it started: keep its real length then.
    return { ...occurrence, start, end: end > start || occurrence.end === occurrence.start ? end : start + occurrence.end - occurrence.start };
}

/** The occurrences that touch `day`: all-day ones first, then by start. Occurrences are in wall time. */
export function onDay<T>(wall: readonly Occurrence<T>[], day: number): Occurrence<T>[] {
    return wall
        .filter(each => each.start < day + DAY && (each.end > day || each.start >= day))
        .sort((a, b) => Number(isBanner(b)) - Number(isBanner(a)) || a.start - b.start || a.key.localeCompare(b.key));
}

/** Whether an occurrence belongs in the all-day row: all-day items, and timed ones a day or longer. */
export const isBanner = <T>(wall: Occurrence<T>): boolean => wall.allDay || wall.end - wall.start >= DAY;

/** A timed event in one day column, positioned in percent of the visible hours. */
export interface TimeBlock<T> {
    occurrence: Occurrence<T>;
    top: number;
    height: number;
    /** Offset from the column's start edge and width, both in percent. */
    offset: number;
    width: number;
    startsBefore: boolean;
    endsAfter: boolean;
}

export interface DayColumn<T> {
    day: number;
    blocks: TimeBlock<T>[];
    /** Events of this day wholly before `minTime` / after `maxTime`. */
    earlier: number;
    later: number;
}

/** The hours the grid shows, in minutes after midnight. */
export interface HourBounds {
    min: number;
    max: number;
}

/** The shortest room an event takes, so short ones next to each other do not cover each other. */
const MIN_BLOCK = 20 * MINUTE;

/** Places one day's timed events. Occurrences are in wall time. */
export function dayColumn<T>(wall: readonly Occurrence<T>[], day: number, bounds: HourBounds): DayColumn<T> {
    const from = day + bounds.min * MINUTE;
    const to = day + bounds.max * MINUTE;
    const timed = wall.filter(occurrence => !isBanner(occurrence) && occurrence.start < day + DAY && (occurrence.end > day || occurrence.start >= day));
    const inside = timed.filter(occurrence => occurrence.start < to && (occurrence.end > from || occurrence.start >= from));
    const span = to - from;
    const percent = (time: number): number => ((time - from) / span) * 100;
    const clipped = inside.map(occurrence => ({ ...occurrence, start: Math.max(occurrence.start, from), end: Math.min(occurrence.end, to) }));
    const originals = new Map(inside.map(occurrence => [occurrence.key, occurrence]));
    const blocks = layoutDayColumn(clipped, day, 'UTC', { minLength: MIN_BLOCK }).map(placed => {
        const original = originals.get(placed.occurrence.key) ?? placed.occurrence;
        const top = percent(placed.start);
        return {
            occurrence: original,
            top,
            height: Math.min(100 - top, percent(placed.end) - top),
            offset: (placed.column / placed.columns) * 100,
            width: (placed.span / placed.columns) * 100,
            startsBefore: original.start < Math.max(day, from),
            endsAfter: original.end > Math.min(day + DAY, to),
        };
    });
    return {
        day,
        blocks,
        earlier: timed.filter(occurrence => occurrence.end <= from && occurrence.start < from).length,
        later: timed.filter(occurrence => occurrence.start >= to).length,
    };
}

/** A bar of the all-day row, over column indexes. */
export interface BannerBar<T> {
    occurrence: Occurrence<T>;
    lane: number;
    first: number;
    /** Inclusive. */
    last: number;
    continuesBefore: boolean;
    continuesAfter: boolean;
}

/**
 * The all-day row over the visible columns, which need not be neighbouring
 * dates (a work week skips days). Occurrences are in wall time.
 */
export function bannerBars<T>(wall: readonly Occurrence<T>[], days: readonly number[]): BannerBar<T>[] {
    const originals = new Map<string, Occurrence<T>>();
    const columns: Occurrence<T>[] = [];
    for (const occurrence of wall.filter(isBanner)) {
        const covered = days.flatMap((day, index) => (occurrence.start < day + DAY && occurrence.end > day ? [index] : []));
        if (covered.length === 0) continue;
        originals.set(occurrence.key, occurrence);
        // `layoutMonthWeek` packs bars of one week: hand it the columns as consecutive dates from day 0.
        columns.push({ ...occurrence, start: covered[0] * DAY, end: ((covered.at(-1) ?? covered[0]) + 1) * DAY, allDay: true });
    }
    return layoutMonthWeek(columns, 0, 'UTC', Number.POSITIVE_INFINITY).bars.map(bar => {
        const occurrence = originals.get(bar.occurrence.key) ?? bar.occurrence;
        return {
            occurrence,
            lane: bar.lane,
            first: bar.startDay,
            last: bar.endDay,
            continuesBefore: occurrence.start < days[bar.startDay],
            continuesAfter: occurrence.end > days[bar.endDay] + DAY,
        };
    });
}

/** A marking as a band of one day column. */
export interface MarkingBand {
    id: string;
    effect: string;
    label: string;
    className: string;
    top: number;
    height: number;
}

/** The parts of `markings` (on the display clock) inside the visible hours of `day`, as percentages of them. */
export function markingBands(
    markings: readonly { marking: { id: string; effect: string; label?: string; className?: string }; start: number; end: number }[],
    day: number,
    { min, max }: HourBounds,
): MarkingBand[] {
    const from = day + min * 60_000;
    const length = (max - min) * 60_000;
    return markings.flatMap(({ marking, start, end }) => {
        const top = Math.max(start, from);
        const bottom = Math.min(end, from + length);
        if (bottom <= top) return [];
        return [{
            id: `${marking.id}:${start}`,
            effect: marking.effect,
            label: marking.label ?? '',
            className: marking.className ?? '',
            top: ((top - from) / length) * 100,
            height: ((bottom - top) / length) * 100,
        }];
    });
}
