import { TimeZoneError, type InstantInput, type IsoWeek, type WallTimeInput, type Weekday, type ZonedParts, type ZoneOffsetProvider } from './types';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const DAY = 86_400_000;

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
 * Epoch milliseconds of a wall-clock time read as UTC. `Date.UTC` maps years
 * 0-99 to 1900-1999; `setUTCFullYear` does not.
 */
function utcOf(year: number, month: number, day: number, hour = 0, minute = 0, second = 0, millisecond = 0): number {
    const date = new Date(0);
    date.setUTCFullYear(year, month - 1, day);
    date.setUTCHours(hour, minute, second, millisecond);
    return date.getTime();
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

const offsets: ZoneOffsetProvider = INTL_ZONE_OFFSETS;

/** An ISO 8601 date-time that names its offset (date and time halves); anything else is a wall time, not an instant. */
const ISO_DATE = /^[+-]?\d{4,6}-\d{2}-\d{2}T/i;
const ISO_TIME_WITH_OFFSET = /^\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/i;

function isIsoInstant(text: string): boolean {
    const date = ISO_DATE.exec(text);
    return date !== null && ISO_TIME_WITH_OFFSET.test(text.slice(date[0].length));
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
        epoch = isIsoInstant(instant) ? Date.parse(instant) : Number.NaN;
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
    const valid = [before, after].map(offset => local - offset).filter(instant => offsets.offsetAt(instant, zone) === local - instant);
    // Ambiguous: two valid instants, the earlier is the first occurrence.
    // Nonexistent: none valid; the pre-transition offset moves it forward.
    return valid.length > 0 ? Math.min(...valid) : local - before;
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
 */
export function daysInMonth(year: number, month: number): number {
    return new Date(utcOf(year, month + 1, 0)).getUTCDate();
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
