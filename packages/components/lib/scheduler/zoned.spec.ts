import { describe, expect, it } from 'vitest';
import { readTime } from './adapter';
import { TimeZoneError } from './types';
import {
    addDays,
    addMonths,
    assertTimeZone,
    daysInMonth,
    fromZoned,
    isoWeek,
    startOfDay,
    startOfDayAfter,
    startOfWeek,
    toEpoch,
    zonedParts,
    zoneOffset,
} from './zoned';

const HOUR = 3_600_000;
const MINUTE = 60_000;
const utc = (iso: string): number => Date.parse(iso);

/**
 * The 2026 transitions of five real zones, as UTC instants, with the offsets
 * (minutes) either side. Each rule has held since 2013 or earlier, so every
 * maintained engine's tz data agrees on them.
 */
const TRANSITIONS = [
    { zone: 'America/New_York', start: '2026-03-08T07:00:00Z', end: '2026-11-01T06:00:00Z', std: -300, dst: -240 },
    { zone: 'Europe/London', start: '2026-03-29T01:00:00Z', end: '2026-10-25T01:00:00Z', std: 0, dst: 60 },
    { zone: 'Asia/Jerusalem', start: '2026-03-27T00:00:00Z', end: '2026-10-24T23:00:00Z', std: 120, dst: 180 },
    // 30-minute DST shift; southern hemisphere, so DST ends in April.
    { zone: 'Australia/Lord_Howe', start: '2026-10-03T15:30:00Z', end: '2026-04-04T15:00:00Z', std: 630, dst: 660 },
    // +12:45 / +13:45.
    { zone: 'Pacific/Chatham', start: '2026-09-26T14:00:00Z', end: '2026-04-04T14:00:00Z', std: 765, dst: 825 },
] as const;

describe('zonedParts / fromZoned', () => {
    it('round-trip every hour across both DST transitions of 5 zones', () => {
        for (const { zone, start, end, std, dst } of TRANSITIONS) {
            const shift = (dst - std) * MINUTE;
            const fallBack = utc(end);
            for (const transition of [utc(start), fallBack]) {
                for (let t = transition - 26 * HOUR; t <= transition + 26 * HOUR; t += HOUR) {
                    const parts = zonedParts(t, zone);
                    const back = fromZoned(parts, zone);
                    expect(zonedParts(back, zone)).toEqual(parts);
                    // The second pass of a repeated wall time resolves to the first.
                    const secondPass = t >= fallBack && t < fallBack + shift;
                    expect(back).toBe(secondPass ? t - shift : t);
                }
            }
            expect(zoneOffset(utc(start) - 1, zone)).toBe(std);
            expect(zoneOffset(utc(start), zone)).toBe(dst);
            expect(zoneOffset(fallBack - 1, zone)).toBe(dst);
            expect(zoneOffset(fallBack, zone)).toBe(std);
        }
    });

    it('reads wall-clock fields, including milliseconds, from every instant form', () => {
        const expected = { year: 2026, month: 12, day: 4, hour: 19, minute: 35, second: 7, millisecond: 250 };
        expect(zonedParts('2026-12-04T14:05:07.250Z', 'Asia/Kolkata')).toEqual(expected);
        expect(zonedParts(new Date('2026-12-04T14:05:07.250Z'), 'Asia/Kolkata')).toEqual(expected);
        expect(zonedParts('2026-12-04T16:05:07.250+02:00', 'Asia/Kolkata')).toEqual(expected);
        // A finer fraction (Python, Postgres) is cut to milliseconds: ECMAScript defines exactly three digits.
        expect(zonedParts('2026-12-04T16:05:07.250999+02:00', 'Asia/Kolkata')).toEqual(expected);
        // ISO's other spellings (PHP's DATE_ISO8601, lower-case RFC 3339) read as the same instant.
        expect(zonedParts('2026-12-04T16:05:07.250+0200', 'Asia/Kolkata')).toEqual(expected);
        expect(zonedParts('2026-12-04t14:05:07.250z', 'Asia/Kolkata')).toEqual(expected);
        // A moment that does not exist is refused, not rolled over the way one engine would (30 April into 1 May).
        for (const impossible of ['2026-04-31T09:00:00Z', '2026-02-29T09:00:00Z', '2026-12-04T24:00:00Z', '2026-12-04T09:60:00Z', '2026-12-04T09:00:00+24:00']) {
            expect(() => toEpoch(impossible), impossible).toThrow(RangeError);
        }
        expect(toEpoch('2028-02-29T09:00:00Z')).toBe(utc('2028-02-29T09:00:00Z'));
        expect(fromZoned(expected, 'Asia/Kolkata')).toBe(utc('2026-12-04T14:05:07.250Z'));
        // Years before AD 1 use ISO numbering (year 0 = 1 BC), not Intl's era-relative count.
        expect(zonedParts('-000001-06-15T12:00:00Z', 'UTC')).toMatchObject({ year: -1, month: 6, day: 15, hour: 12 });
        expect(fromZoned({ year: -1, month: 6, day: 15, hour: 12 }, 'UTC')).toBe(Date.parse('-000001-06-15T12:00:00Z'));
        // Time-of-day fields default to midnight.
        expect(fromZoned({ year: 2026, month: 12, day: 4 }, 'Asia/Kolkata')).toBe(utc('2026-12-03T18:30:00Z'));
    });

    it('nonexistent time shifts forward, ambiguous time takes the first offset', () => {
        // Spring-forward: 02:30 does not exist in New York on 2026-03-08 → 03:30 EDT.
        expect(fromZoned({ year: 2026, month: 3, day: 8, hour: 2, minute: 30 }, 'America/New_York'))
            .toBe(utc('2026-03-08T07:30:00Z'));
        // Fall-back: 01:30 happens twice on 2026-11-01 → the first, EDT.
        expect(fromZoned({ year: 2026, month: 11, day: 1, hour: 1, minute: 30 }, 'America/New_York'))
            .toBe(utc('2026-11-01T05:30:00Z'));
        // A 30-minute gap: 02:15 on 2026-10-04 at Lord Howe → 02:45 (+11:00).
        expect(fromZoned({ year: 2026, month: 10, day: 4, hour: 2, minute: 15 }, 'Australia/Lord_Howe'))
            .toBe(utc('2026-10-03T15:45:00Z'));
        // A 30-minute repeat: 01:45 on 2026-04-05 at Lord Howe → the first, +11:00.
        expect(fromZoned({ year: 2026, month: 4, day: 5, hour: 1, minute: 45 }, 'Australia/Lord_Howe'))
            .toBe(utc('2026-04-04T14:45:00Z'));
    });

    it('rejects an unknown zone with a TimeZoneError that names it', () => {
        expect(() => zonedParts(0, 'Europe/Jeruslem')).toThrow(TimeZoneError);
        expect(() => assertTimeZone('Europe/Jeruslem')).toThrow(TimeZoneError);
        expect(() => assertTimeZone('Pacific/Chatham')).not.toThrow();
        expect(() => fromZoned({ year: 2026, month: 1, day: 1 }, 'Europe/Jeruslem'))
            .toThrow('Unknown time zone "Europe/Jeruslem"');
    });

    it('rejects a string that is not an ISO instant', () => {
        expect(() => zonedParts('next Tuesday', 'UTC')).toThrow(RangeError);
        // Without Z or an offset a string is a wall time, not an instant: `Date.parse`
        // would silently read it in the machine's zone.
        expect(() => zonedParts('2026-12-04T09:00:00', 'UTC')).toThrow(RangeError);
        expect(() => zonedParts('2026-12-04', 'UTC')).toThrow(RangeError);
    });
});

describe('zoned calendar arithmetic', () => {
    const NY = 'America/New_York';

    it('addDays keeps 09:00 across DST; addMonths clamps month ends; startOfWeek honours weekStart 0/1/6', () => {
        // Saturday 09:00 EST + 1 day = Sunday 09:00 EDT, only 23 hours later.
        expect(addDays('2026-03-07T14:00:00Z', 1, NY)).toBe(utc('2026-03-08T13:00:00Z'));
        // Fall-back: Saturday 09:00 EDT + 1 day = Sunday 09:00 EST, 25 hours later, and back.
        expect(addDays('2026-10-31T13:00:00Z', 1, NY)).toBe(utc('2026-11-01T14:00:00Z'));
        expect(addDays('2026-11-01T14:00:00Z', -1, NY)).toBe(utc('2026-10-31T13:00:00Z'));
        expect(addDays('2026-03-26T07:00:00Z', 2, 'Asia/Jerusalem')).toBe(utc('2026-03-28T06:00:00Z'));
        // Cairo skips 00:00 on 24 April 2026, so that day starts at 01:00: the day after it starts at 00:00 again, which
        // addDays, keeping the 01:00, misses. The day before steps onto the 01:00.
        expect([startOfDayAfter('2026-04-23T22:00:00Z', 1, 'Africa/Cairo'), addDays('2026-04-23T22:00:00Z', 1, 'Africa/Cairo'), startOfDayAfter('2026-04-22T22:00:00Z', 1, 'Africa/Cairo')])
            .toEqual([utc('2026-04-24T21:00:00Z'), utc('2026-04-24T22:00:00Z'), utc('2026-04-23T22:00:00Z')]);

        // 31 Jan + 1 month clamps to the last day of February, leap year or not.
        expect(addMonths('2026-01-31T14:00:00Z', 1, NY)).toBe(utc('2026-02-28T14:00:00Z'));
        expect(addMonths('2024-01-31T14:00:00Z', 1, NY)).toBe(utc('2024-02-29T14:00:00Z'));
        expect(addMonths('2024-02-29T14:00:00Z', 12, NY)).toBe(utc('2025-02-28T14:00:00Z'));
        // Century years leap only every 400 years; years 0-99 are not 1900-1999.
        expect(addMonths('2100-01-31T12:00:00Z', 1, 'UTC')).toBe(utc('2100-02-28T12:00:00Z'));
        expect(addMonths('2000-01-31T12:00:00Z', 1, 'UTC')).toBe(utc('2000-02-29T12:00:00Z'));
        expect(addMonths('0050-01-31T12:00:00Z', 1, 'UTC')).toBe(utc('0050-02-28T12:00:00Z'));
        // A stored time is read in its own year too: in UTC, at an offset, or floating in a zone.
        expect(['0050-03-01T10:00:00Z', '0050-03-01T12:00:00+02:00'].map(text => readTime(text))).toEqual([utc('0050-03-01T10:00:00Z'), utc('0050-03-01T10:00:00Z')]);
        expect(readTime('0050-03-01T10:00:00', 'Etc/GMT-2')).toBe(utc('0050-03-01T08:00:00Z'));
        // Backwards across a year boundary and a DST change: 09:00 EDT → 09:00 EST.
        expect(addMonths('2026-04-30T13:00:00Z', -5, NY)).toBe(utc('2025-11-30T14:00:00Z'));
        // A month outside 1-12 is a caller's bug, not a length.
        for (const month of [0, 13, 1.5]) expect(() => daysInMonth(2026, month), String(month)).toThrow(RangeError);

        // Wednesday 2026-12-02, noon in New York.
        const wednesday = '2026-12-02T17:00:00Z';
        expect(startOfWeek(wednesday, 0, NY)).toBe(utc('2026-11-29T05:00:00Z'));
        expect(startOfWeek(wednesday, 1, NY)).toBe(utc('2026-11-30T05:00:00Z'));
        expect(startOfWeek(wednesday, 6, NY)).toBe(utc('2026-11-28T05:00:00Z'));
        // The week of a spring-forward Sunday starts at that Sunday's EST midnight.
        expect(startOfWeek('2026-03-10T16:00:00Z', 0, NY)).toBe(utc('2026-03-08T05:00:00Z'));

        expect(startOfDay('2026-11-01T20:00:00Z', NY)).toBe(utc('2026-11-01T04:00:00Z'));
        // The same instant is a different day in Kolkata.
        expect(startOfDay('2026-11-01T20:00:00Z', 'Asia/Kolkata')).toBe(utc('2026-11-01T18:30:00Z'));
    });

    it('isoWeek matches ISO 8601 for year-boundary dates (2020-12-31 → W53, 2021-01-03 → W53, 2024-12-30 → 2025-W01)', () => {
        expect(isoWeek('2020-12-31T12:00:00Z', 'UTC')).toEqual({ year: 2020, week: 53 });
        expect(isoWeek('2021-01-03T12:00:00Z', 'UTC')).toEqual({ year: 2020, week: 53 });
        expect(isoWeek('2021-01-04T12:00:00Z', 'UTC')).toEqual({ year: 2021, week: 1 });
        expect(isoWeek('2024-12-30T12:00:00Z', 'UTC')).toEqual({ year: 2025, week: 1 });
        expect(isoWeek('2026-06-17T12:00:00Z', 'UTC')).toEqual({ year: 2026, week: 25 });
        // 03:00 UTC on 30 Dec is still Sunday 29 Dec in New York: week 52 of 2024.
        expect(isoWeek('2024-12-30T03:00:00Z', NY)).toEqual({ year: 2024, week: 52 });
    });
});
