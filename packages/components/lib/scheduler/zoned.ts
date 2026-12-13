import { utcOf } from './civil';
import { TimeZoneError, type InstantInput, type IsoWeek, type WallTimeInput, type Weekday, type ZonedParts, type ZoneOffsetProvider } from './types';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const DAY = 86_400_000;
const MONTH_LENGTHS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** One formatter per zone: constructing `Intl.DateTimeFormat` is the expensive part. */
const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(zone: string): Intl.DateTimeFormat {
    let formatter = formatters.get(zone);
    if (!formatter) {
        try {
            formatter = new Intl.DateTimeFormat('en-US', {
                timeZone: zone,
                hourCycle: 'h23',
                era: 'short',
                year: 'numeric',
                month: 'numeric',
                day: 'numeric',
                hour: 'numeric',
                minute: 'numeric',
                second: 'numeric',
            });
        } catch {
            // Intl reports an unknown zone as a RangeError; ours names the zone.
            throw new TimeZoneError(zone);
        }
        formatters.set(zone, formatter);
    }
    return formatter;
}

/**
 * The default offset provider: asks `Intl.DateTimeFormat` for the zone's wall
 * clock at the whole second and diffs it against UTC.
 *
 * @example INTL_ZONE_OFFSETS.offsetAt(Date.parse('2026-01-15T12:00:00Z'), 'America/New_York') // -18_000_000
 */
export const INTL_ZONE_OFFSETS: ZoneOffsetProvider = {
    offsetAt(epochMs: number, zone: string): number {
        const whole = Math.floor(epochMs / SECOND) * SECOND;
        const fields: Record<string, string> = {};
        for (const part of formatterFor(zone).formatToParts(whole)) fields[part.type] = part.value;
        const year = Number(fields['year']);
        // Intl counts years by era (1 BC precedes AD 1); ISO 8601 has a year 0.
        const isoYear = fields['era'] === 'BC' ? 1 - year : year;
        const field = (type: string): number => Number(fields[type]);
        return utcOf(isoYear, field('month'), field('day'), field('hour'), field('minute'), field('second')) - whole;
    },
};

/** One UTC day of a zone: its offset before and after `change`, the first instant of the new offset (Infinity when none). */
interface DayOffsets {
    before: number;
    after: number;
    change: number;
}

/** Days remembered per zone before the zone's cache is dropped, so a long session cannot grow it without bound. */
const DAYS_PER_ZONE = 50_000;

const days = new Map<string, Map<number, DayOffsets>>();
/** The zone of the last lookup and its days: an expansion asks about one zone many times in a row. */
let lastZone: string | undefined;
let lastDays: Map<number, DayOffsets> | undefined;

/** A UTC day's offsets: the change inside it, if any, found to the millisecond. */
function measureDay(day: number, zone: string): DayOffsets {
    const start = day * DAY;
    const [before, after] = [INTL_ZONE_OFFSETS.offsetAt(start, zone), INTL_ZONE_OFFSETS.offsetAt(start + DAY, zone)];
    if (before === after) return { before, after, change: Infinity };
    let [low, high] = [start, start + DAY];
    while (high - low > 1) {
        const middle = Math.floor((low + high) / 2);
        if (INTL_ZONE_OFFSETS.offsetAt(middle, zone) === before) low = middle;
        else high = middle;
    }
    return { before, after, change: high };
}

/**
 * The Intl offsets, measured once per zone and UTC day (§3.2: a series walks
 * the same days again and again). Exact under the rule `fromZoned` already
 * relies on, that no zone changes its offset twice within two days: a day
 * whose midnights agree has no change, and one whose midnights differ has one.
 */
const offsets: ZoneOffsetProvider = {
    offsetAt(epochMs: number, zone: string): number {
        let zoneDays = zone === lastZone ? lastDays : days.get(zone);
        if (!zoneDays || zoneDays.size >= DAYS_PER_ZONE) {
            zoneDays = new Map();
            days.set(zone, zoneDays);
        }
        [lastZone, lastDays] = [zone, zoneDays];
        const day = Math.floor(epochMs / DAY);
        let measured = zoneDays.get(day);
        if (!measured) {
            measured = measureDay(day, zone);
            zoneDays.set(day, measured);
        }
        return epochMs < measured.change ? measured.before : measured.after;
    },
};

/**
 * An ISO 8601 instant, read in two halves: through the minutes, then the seconds with any fraction
 * and the zone. `t` / `z` in either case and an offset with or without its colon (`+0200`) are ISO.
 */
const ISO_MINUTES = /^(\d{4}|[+-]\d{6})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/i;
const ISO_SECONDS_AND_ZONE = /^(?::(\d{2})(?:\.(\d+))?)?(Z|[+-]\d{2}:?\d{2})$/i;

/**
 * Whether year, month, day, hour, minute and second name a real moment. Engines disagree on the rest:
 * V8 rolls 30 February into March and reads hour 24, where SpiderMonkey refuses both.
 */
function isRealDateTime([year, month, day, hour, minute, second]: readonly number[]): boolean {
    return month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month) && hour <= 23 && minute <= 59 && second <= 59;
}

/**
 * The epoch of an ISO instant, or NaN. It is rewritten into ECMAScript's date-time format first, the
 * one form `Date.parse` reads alike in every engine (Safari refuses `+0200`): upper-case `T` and `Z`,
 * a colon in the offset, the fraction cut to the milliseconds the format defines. A date or time that
 * does not exist is NaN before any engine can read it its own way.
 */
function parseIsoInstant(text: string): number {
    const head = ISO_MINUTES.exec(text);
    const rest = head ? ISO_SECONDS_AND_ZONE.exec(text.slice(head[0].length)) : null;
    if (!head || !rest) return Number.NaN;
    const [, seconds = '00', fraction = '', zone] = rest;
    if (!isRealDateTime([...head.slice(1).map(Number), Number(seconds)])) return Number.NaN;
    const offset = zone.length === 1 ? 'Z' : `${zone.slice(0, 3)}:${zone.slice(-2)}`;
    return Date.parse(`${head[0].toUpperCase()}:${seconds}.${fraction.slice(0, 3).padEnd(3, '0')}${offset}`);
}

/**
 * Converts an instant to epoch milliseconds. A string must be ISO 8601 with
 * `Z` or an offset: without one it is a wall time, and `Date.parse` would
 * silently read it in the machine's zone.
 *
 * @example toEpoch('2026-12-04T09:00:00+02:00') // 1796367600000
 * @throws RangeError for a string that is not an ISO instant, or an invalid number/Date.
 */
export function toEpoch(instant: InstantInput): number {
    let epoch: number;
    if (typeof instant === 'number') {
        epoch = instant;
    } else if (instant instanceof Date) {
        epoch = instant.getTime();
    } else {
        epoch = parseIsoInstant(instant);
    }
    if (!Number.isFinite(epoch)) throw new RangeError(`Not an instant: ${String(instant)} — pass epoch ms, a Date, or ISO 8601 with Z or an offset`);
    return epoch;
}

/**
 * Throws `TimeZoneError` unless the platform's `Intl` knows `zone`.
 *
 * @example assertTimeZone('Europe/Jeruslem') // throws TimeZoneError
 */
export function assertTimeZone(zone: string): void {
    formatterFor(zone);
}

/**
 * UTC offset of `zone` at `instant`, in whole minutes.
 *
 * @example zoneOffset('2026-01-15T12:00:00Z', 'America/New_York') // -300
 */
export function zoneOffset(instant: InstantInput, zone: string): number {
    return Math.round(offsets.offsetAt(toEpoch(instant), zone) / MINUTE);
}

/**
 * Wall-clock fields of `instant` in `zone`.
 *
 * @example zonedParts('2026-12-04T14:05:07.250Z', 'Asia/Kolkata') // { year: 2026, month: 12, day: 4, hour: 19, minute: 35, second: 7, millisecond: 250 }
 */
export function zonedParts(instant: InstantInput, zone: string): ZonedParts {
    const epoch = toEpoch(instant);
    const wall = new Date(epoch + offsets.offsetAt(epoch, zone));
    return {
        year: wall.getUTCFullYear(),
        month: wall.getUTCMonth() + 1,
        day: wall.getUTCDate(),
        hour: wall.getUTCHours(),
        minute: wall.getUTCMinutes(),
        second: wall.getUTCSeconds(),
        millisecond: wall.getUTCMilliseconds(),
    };
}

/**
 * The instant at which `zone`'s wall clock reads `parts`. Fields past their
 * range roll over (`day: 32` is the next month's 1st), which is what the
 * calendar arithmetic below relies on.
 *
 * Per RFC 5545 §3.3.5 a wall time that does not exist (inside a
 * spring-forward gap) moves forward by the gap's length: 02:30 on a New York
 * spring-forward day is 03:30 EDT. A wall time that happens twice (fall-back)
 * is its **first** occurrence: 01:30 on a New York fall-back day is 01:30 EDT.
 *
 * @example fromZoned({ year: 2026, month: 3, day: 8, hour: 2, minute: 30 }, 'America/New_York') // Date.parse('2026-03-08T07:30:00Z')
 */
export function fromZoned(parts: WallTimeInput, zone: string): number {
    const local = utcOf(parts.year, parts.month, parts.day, parts.hour, parts.minute, parts.second, parts.millisecond);
    // No zone changes its offset twice within two days, so the offsets a day
    // either side are the only candidates (the technique Temporal specifies).
    const before = offsets.offsetAt(local - DAY, zone);
    const after = offsets.offsetAt(local + DAY, zone);
    // One offset on both sides: by the same rule, no change lies between them.
    if (before === after) return local - before;
    const valid = [before, after].map(offset => local - offset).filter(instant => offsets.offsetAt(instant, zone) === local - instant);
    // Ambiguous: two valid instants, the earlier is the first occurrence.
    // Nonexistent: none valid; the pre-transition offset moves it forward.
    return valid.length > 0 ? Math.min(...valid) : local - before;
}

/** Whether `instant` is where its local day in `zone` starts: midnight, or the first instant after a skipped one. */
export function isDayStart(instant: InstantInput, zone: string): boolean {
    const at = toEpoch(instant);
    return startOfDay(at, zone) === at;
}

/**
 * The start of the local day `days` days after the one `instant` falls in.
 * Unlike {@link addDays} it keeps no time of day: where a day starts after a
 * skipped midnight (Cairo goes from 23:59 to 01:00), stepping on from that
 * 01:00 still reaches the next day's 00:00.
 *
 * @example startOfDayAfter('2026-04-23T22:00:00Z', 1, 'Africa/Cairo') // Date.parse('2026-04-24T21:00:00Z'), 23 hours on
 */
export function startOfDayAfter(instant: InstantInput, days: number, zone: string): number {
    const { year, month, day } = zonedParts(instant, zone);
    return fromZoned({ year, month, day: day + days }, zone);
}

/**
 * Adds calendar days in `zone`, keeping the wall-clock time: "same time
 * tomorrow" stays 09:00 across a DST change, so the result may be 23 or 25
 * hours later.
 *
 * @example addDays('2026-03-07T14:00:00Z', 1, 'America/New_York') // Date.parse('2026-03-08T13:00:00Z')
 */
export function addDays(instant: InstantInput, days: number, zone: string): number {
    const parts = zonedParts(instant, zone);
    return fromZoned({ ...parts, day: parts.day + days }, zone);
}

/**
 * Days in a Gregorian month (`month` 1-12).
 *
 * @example daysInMonth(2024, 2) // 29
 * @throws RangeError when `month` is not an integer from 1 to 12.
 */
export function daysInMonth(year: number, month: number): number {
    if (!Number.isInteger(month) || month < 1 || month > 12) throw new RangeError(`Month ${month} is not 1-12`);
    if (month !== 2) return MONTH_LENGTHS[month - 1];
    return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 29 : 28;
}

/**
 * Adds calendar months in `zone`, keeping the wall-clock time and clamping
 * the day to the target month's length (31 Jan + 1 month = 28 or 29 Feb).
 *
 * @example addMonths('2026-01-31T14:00:00Z', 1, 'America/New_York') // Date.parse('2026-02-28T14:00:00Z')
 */
export function addMonths(instant: InstantInput, months: number, zone: string): number {
    const parts = zonedParts(instant, zone);
    const index = parts.year * 12 + parts.month - 1 + months;
    const year = Math.floor(index / 12);
    const month = index - year * 12 + 1;
    return fromZoned({ ...parts, year, month, day: Math.min(parts.day, daysInMonth(year, month)) }, zone);
}

/**
 * Midnight of `instant`'s day in `zone` (or the first instant of that day,
 * where midnight itself does not exist).
 *
 * @example startOfDay('2026-11-01T20:00:00Z', 'America/New_York') // Date.parse('2026-11-01T04:00:00Z')
 */
export function startOfDay(instant: InstantInput, zone: string): number {
    const { year, month, day } = zonedParts(instant, zone);
    return fromZoned({ year, month, day }, zone);
}

/**
 * Day of week of a Gregorian date, 0 = Sunday.
 *
 * @example weekdayOf(2026, 12, 4) // 5 (Friday)
 */
export function weekdayOf(year: number, month: number, day: number): Weekday {
    return new Date(utcOf(year, month, day)).getUTCDay() as Weekday;
}

/**
 * Start of the week containing `instant` in `zone`, for a week that begins
 * on `weekStart` (0 = Sunday … 6 = Saturday; see `weekStartFor`).
 *
 * @example startOfWeek('2026-12-02T17:00:00Z', 1, 'America/New_York') // Date.parse('2026-11-30T05:00:00Z')
 */
export function startOfWeek(instant: InstantInput, weekStart: Weekday, zone: string): number {
    const { year, month, day } = zonedParts(instant, zone);
    const back = (weekdayOf(year, month, day) - weekStart + 7) % 7;
    return fromZoned({ year, month, day: day - back }, zone);
}

/**
 * ISO 8601 week of `instant`'s day in `zone`: weeks start on Monday and week 1
 * holds the year's first Thursday, so early January can belong to the previous
 * year and late December to the next.
 *
 * @example isoWeek('2024-12-30T12:00:00Z', 'UTC') // { year: 2025, week: 1 }
 */
export function isoWeek(instant: InstantInput, zone: string): IsoWeek {
    const { year, month, day } = zonedParts(instant, zone);
    const mondayBased = (weekdayOf(year, month, day) + 6) % 7;
    const thursday = new Date(utcOf(year, month, day - mondayBased + 3));
    const isoYear = thursday.getUTCFullYear();
    return { year: isoYear, week: 1 + Math.floor((thursday.getTime() - utcOf(isoYear, 1, 1)) / (7 * DAY)) };
}
