import { describe, expect, it } from 'vitest';
import { RFC5545_EXAMPLES, rfcDates } from './__fixtures__/rfc5545-examples';
import { expandRecurrence, splitSeries } from './recurrence';
import { parseRRule } from './rrule';
import type { ByDay, ExpandedOccurrence, RecurrenceOverride, RecurrenceSource, RRule, TimeWindow, Weekday, ZonedParts } from './types';
import { fromZoned, zonedParts } from './zoned';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NY = 'America/New_York';
const JERUSALEM = 'Asia/Jerusalem';

/** A wall time `YYYY-MM-DDTHH:mm` (or a date) in `zone`, as epoch ms. */
function at(local: string, zone: string): number {
    const [date, time = '00:00'] = local.split('T');
    const [year, month, day] = date.split('-').map(Number);
    const [hour, minute] = time.split(':').map(Number);
    return fromZoned({ year, month, day, hour, minute }, zone);
}

function series(rrule: string | undefined, start: number, extra: Partial<RecurrenceSource> = {}): RecurrenceSource {
    return { seriesId: 'S', start, end: start + HOUR, allDay: false, timeZone: NY, rrule, ...extra };
}

const starts = (occurrences: ExpandedOccurrence[]): number[] => occurrences.map(occurrence => occurrence.start);

describe('expandRecurrence', () => {
    it.each(RFC5545_EXAMPLES)('matches RFC 5545 §3.8.5.3: $title', ({ dtstart, rrule, exdates, expected, open }) => {
        const start = at(dtstart, NY);
        const [, time] = dtstart.split('T');
        const [hour, minute] = time.split(':').map(Number);
        const dates = rfcDates(expected);
        const expectedStarts = dates.map(date => fromZoned({ ...date, hour, minute }, NY));
        const last = dates.at(-1);
        // An open (unbounded) example is checked over the span the RFC lists;
        // a bounded one over decades, to prove it really ends.
        const window: TimeWindow = {
            start,
            end: open && last ? fromZoned({ ...last, day: last.day + 1 }, NY) : at('2030-01-01', NY),
        };
        const result = expandRecurrence([series(rrule, start, { exdates: exdates?.map(local => at(local, NY)) })], [], window);
        expect(starts(result.occurrences)).toEqual(expectedStarts);
        expect(result.truncated).toBe(false);
    });

    it('samples the edge classes: leap-day YEARLY, UNTIL as DATE / local / UTC, DTSTART off the pattern, no rule', () => {
        const decade: TimeWindow = { start: at('2024-01-01', NY), end: at('2034-01-01', NY) };
        // A 29 February DTSTART recurs only in leap years (invalid dates are skipped, never moved).
        const leap = expandRecurrence([series('FREQ=YEARLY', at('2024-02-29T09:00', NY))], [], decade);
        expect(starts(leap.occurrences)).toEqual(['2024-02-29', '2028-02-29', '2032-02-29'].map(date => at(`${date}T09:00`, NY)));

        // UNTIL=<DATE> includes that whole day; a local DATE-TIME is read in the series' zone; UTC is an instant.
        const daily = (until: string): number[] => starts(expandRecurrence(
            [series(`FREQ=DAILY;UNTIL=${until}`, at('2026-06-01T09:00', NY))], [], decade).occurrences);
        expect(daily('20260603').at(-1)).toBe(at('2026-06-03T09:00', NY));
        expect(daily('20260603T090000').at(-1)).toBe(at('2026-06-03T09:00', NY));
        expect(daily('20260603T085959').at(-1)).toBe(at('2026-06-02T09:00', NY));
        expect(daily('20260603T130000Z').at(-1)).toBe(at('2026-06-03T09:00', NY));
        expect(daily('20260603T125959Z').at(-1)).toBe(at('2026-06-02T09:00', NY));

        // DTSTART always counts as the first occurrence (RFC 5545 §3.8.5.3), even off the pattern.
        const offPattern = expandRecurrence([series('FREQ=WEEKLY;COUNT=3;BYDAY=MO', at('2026-06-03T09:00', NY))], [], decade);
        expect(starts(offPattern.occurrences)).toEqual(['2026-06-03', '2026-06-08', '2026-06-15'].map(date => at(`${date}T09:00`, NY)));

        // List order and repeats carry no meaning: BYMONTH=6,1,6 is January and June, in date order.
        const unordered = expandRecurrence([series('FREQ=YEARLY;COUNT=4;BYMONTH=6,1,6;BYMONTHDAY=1', at('2026-01-01T09:00', NY))], [], decade);
        expect(starts(unordered.occurrences)).toEqual(['2026-01-01', '2026-06-01', '2027-01-01', '2027-06-01'].map(date => at(`${date}T09:00`, NY)));

        // Several BYSETPOS positions, written last-first, still yield date order: first and last weekday.
        const firstAndLast = expandRecurrence([series('FREQ=MONTHLY;COUNT=4;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1,1', at('2026-06-01T09:00', NY))], [], decade);
        expect(starts(firstAndLast.occurrences)).toEqual(['2026-06-01', '2026-06-30', '2026-07-01', '2026-07-31'].map(date => at(`${date}T09:00`, NY)));

        // A negative ordinal without BYMONTH counts back from the year's end: the last Monday of each year.
        const lastMonday = expandRecurrence([series('FREQ=YEARLY;COUNT=3;BYDAY=-1MO', at('2026-12-28T09:00', NY))], [], decade);
        expect(starts(lastMonday.occurrences)).toEqual(['2026-12-28', '2027-12-27', '2028-12-25'].map(date => at(`${date}T09:00`, NY)));

        // EXDATE removes from the set COUNT produced: an excluded occurrence still counts.
        const counted = expandRecurrence([series('FREQ=DAILY;COUNT=3', at('2026-06-01T09:00', NY), { exdates: [at('2026-06-02T09:00', NY)] })], [], decade);
        expect(starts(counted.occurrences)).toEqual([at('2026-06-01T09:00', NY), at('2026-06-03T09:00', NY)]);

        // A year below 100 stays that year (Date.UTC would read 0050 as 1950), and so does its UNTIL.
        const ancient = expandRecurrence([series('FREQ=DAILY;UNTIL=00500103T235959Z', at('0050-01-01T09:00', 'UTC'), { timeZone: 'UTC' })], [],
            { start: at('0049-12-01', 'UTC'), end: at('0050-02-01', 'UTC') });
        expect(starts(ancient.occurrences)).toEqual(['0050-01-01', '0050-01-02', '0050-01-03'].map(date => at(`${date}T09:00`, 'UTC')));

        // No rule: the single occurrence, plus any RDATE.
        const single = expandRecurrence([series(undefined, at('2026-06-03T09:00', NY), { rdates: [at('2026-07-01T10:00', NY)] })], [], decade);
        expect(single.occurrences).toEqual([
            { seriesId: 'S', originalStart: at('2026-06-03T09:00', NY), start: at('2026-06-03T09:00', NY), end: at('2026-06-03T10:00', NY) },
            { seriesId: 'S', originalStart: at('2026-07-01T10:00', NY), start: at('2026-07-01T10:00', NY), end: at('2026-07-01T11:00', NY) },
        ]);
    });

    it('weekly NY 09:00 stays 09:00 NY across March/November; its Jerusalem rendering shifts in the gap weeks', () => {
        const result = expandRecurrence(
            [series('FREQ=WEEKLY', at('2026-03-02T09:00', NY))], [], { start: at('2026-03-01', NY), end: at('2026-11-10', NY) });
        const rows = result.occurrences.map(({ start }) => {
            const local = zonedParts(start, NY);
            return { date: `${local.month}/${local.day}`, ny: local.hour, jerusalem: zonedParts(start, JERUSALEM).hour };
        });
        expect(rows.every(row => row.ny === 9)).toBe(true);
        // New York springs forward on 8 March, Israel on 27 March; Israel falls
        // back on 25 October, New York on 1 November. Between, the gap is 6 hours.
        const gapWeeks = rows.filter(row => row.jerusalem === 15).map(row => row.date);
        expect(gapWeeks).toEqual(['3/9', '3/16', '3/23', '10/26']);
        expect(rows.filter(row => row.jerusalem === 16)).toHaveLength(rows.length - 4);

        // An event spanning a DST change keeps its duration in absolute time.
        const overnight = expandRecurrence(
            [series('FREQ=DAILY;COUNT=3', at('2026-03-07T00:30', NY), { end: at('2026-03-07T04:30', NY) })], [],
            { start: at('2026-03-01', NY), end: at('2026-03-20', NY) });
        expect(overnight.occurrences.map(({ start, end }) => (end - start) / HOUR)).toEqual([4, 4, 4]);

        // An all-day series is zone-less: UTC midnights, whatever zone it names.
        const allDay = expandRecurrence([{
            seriesId: 'A', start: Date.UTC(2026, 2, 6), end: Date.UTC(2026, 2, 7), allDay: true, timeZone: 'Pacific/Chatham', rrule: 'FREQ=WEEKLY;COUNT=3',
        }], [], { start: Date.UTC(2026, 2, 1), end: Date.UTC(2026, 4, 1) });
        expect(starts(allDay.occurrences)).toEqual([Date.UTC(2026, 2, 6), Date.UTC(2026, 2, 13), Date.UTC(2026, 2, 20)]);
    });

    it('EXDATE removes, RDATE adds, override replaces and can move out of the window', () => {
        const local = (text: string): number => at(text, JERUSALEM);
        const week: TimeWindow = { start: local('2026-06-07'), end: local('2026-06-14') };
        const source = series('FREQ=DAILY', local('2026-06-01T10:00'), {
            timeZone: JERUSALEM,
            // Tuesday's occurrence is cancelled; Wednesday's EXDATE names the right day but the wrong time.
            exdates: [local('2026-06-09T10:00'), local('2026-06-10T11:00')],
            // A Saturday extra, and one that coincides with a generated occurrence.
            rdates: [local('2026-06-13T15:00'), local('2026-06-08T10:00')],
        });
        const override = (recurrenceId: string, start: string, ref: string, seriesId = 'S'): RecurrenceOverride =>
            ({ seriesId, recurrenceId: local(recurrenceId), start: local(start), end: local(start) + HOUR, ref });
        const overrides = [
            override('2026-06-11T10:00', '2026-06-11T14:00', 'thursday later'),
            override('2026-06-12T10:00', '2026-07-03T10:00', 'friday moved out'),
            override('2026-06-05T10:00', '2026-06-13T08:00', 'last friday moved in'),
            override('2026-06-07T10:00', '2026-06-07T12:00', 'another series', 'OTHER'),
        ];
        const result = expandRecurrence([source], overrides, week);
        const occurrence = (original: string, start: string, ref?: string, seriesId = 'S'): ExpandedOccurrence => ({
            seriesId, originalStart: local(original), start: local(start), end: local(start) + HOUR, ...(ref ? { override: ref } : {}),
        });
        expect(result.occurrences).toEqual([
            occurrence('2026-06-07T10:00', '2026-06-07T10:00'),
            occurrence('2026-06-07T10:00', '2026-06-07T12:00', 'another series', 'OTHER'),
            occurrence('2026-06-08T10:00', '2026-06-08T10:00'),
            occurrence('2026-06-10T10:00', '2026-06-10T10:00'),
            occurrence('2026-06-11T10:00', '2026-06-11T14:00', 'thursday later'),
            occurrence('2026-06-05T10:00', '2026-06-13T08:00', 'last friday moved in'),
            occurrence('2026-06-13T10:00', '2026-06-13T10:00'),
            occurrence('2026-06-13T15:00', '2026-06-13T15:00'),
        ]);
    });

    it('unbounded DAILY over a 1-week window yields 7; impossible rules terminate; the caps report truncated', () => {
        const week: TimeWindow = { start: at('2426-06-07', NY), end: at('2426-06-14', NY) };
        // Four centuries of daily periods before the window: expansion jumps to
        // it instead of walking them (which would also trip the iteration cap).
        const far = expandRecurrence([series('FREQ=DAILY', at('2026-01-01T09:00', NY))], [], week);
        expect(starts(far.occurrences)).toEqual(Array.from({ length: 7 }, (...[, day]) => at(`2426-06-${String(7 + day).padStart(2, '0')}T09:00`, NY)));
        expect(far.truncated).toBe(false);

        // 30 February never happens: nothing after DTSTART (which always counts), and it terminates.
        const century: TimeWindow = { start: at('2026-01-01', NY), end: at('2126-01-01', NY) };
        const dtstart = at('2026-01-01T09:00', NY);
        const onlyDtstart = [{ seriesId: 'S', originalStart: dtstart, start: dtstart, end: dtstart + HOUR }];
        const february30 = expandRecurrence([series('FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=30', dtstart)], [], century);
        expect(february30).toEqual({ occurrences: onlyDtstart, truncated: false });
        // The same pattern walked day by day over four centuries runs into the
        // iteration cap, independent of the occurrence cap, and says so.
        const daily30 = expandRecurrence([series('FREQ=DAILY;BYMONTH=2;BYMONTHDAY=30', dtstart)], [],
            { start: century.start, end: at('2426-01-01', NY) });
        expect(daily30).toEqual({ occurrences: onlyDtstart, truncated: true });
        // An unbounded window is the whole timeline, for recurring and single sources alike.
        const forever = expandRecurrence([series('FREQ=DAILY;COUNT=3', dtstart)], [], { start: -Infinity, end: Infinity });
        expect(starts(forever.occurrences)).toEqual([dtstart, dtstart + DAY, dtstart + 2 * DAY]);

        // The occurrence cap (default 5,000) keeps the earliest occurrences across all series.
        const many = expandRecurrence([series('FREQ=DAILY', at('2026-01-01T09:00', NY))], [], century);
        expect(many.occurrences).toHaveLength(5000);
        expect(many.truncated).toBe(true);
        const capped = expandRecurrence(
            // Same start time: series id breaks the tie, whatever order the sources came in.
            [series('FREQ=DAILY', at('2026-01-01T09:00', NY), { seriesId: 'T' }), series('FREQ=DAILY', at('2026-01-01T09:00', NY))],
            [], century, { maxOccurrences: 3 });
        expect(capped.occurrences.map(({ seriesId, start }) => [seriesId, start])).toEqual([
            ['S', at('2026-01-01T09:00', NY)], ['T', at('2026-01-01T09:00', NY)], ['S', at('2026-01-02T09:00', NY)],
        ]);
        expect(capped.truncated).toBe(true);

        // An occurrence still running at the window's start is in it (23:00-01:00 across midnight).
        const late = expandRecurrence([series('FREQ=DAILY', at('2026-06-01T23:00', NY), { end: at('2026-06-02T01:00', NY) })], [],
            { start: at('2026-06-05', NY), end: at('2026-06-06', NY) });
        expect(starts(late.occurrences)).toEqual([at('2026-06-04T23:00', NY), at('2026-06-05T23:00', NY)]);
    });
});

describe('splitSeries', () => {
    const window: TimeWindow = { start: at('2026-01-01', NY), end: at('2028-01-01', NY) };

    it('at occurrence k: UNTIL-based and COUNT-based originals both produce the same union of occurrences as before', () => {
        const cases = [
            { rrule: 'FREQ=WEEKLY;UNTIL=20261231T000000Z;BYDAY=MO,WE', start: '2026-06-01T09:00', split: '2026-09-02T09:00' },
            { rrule: 'FREQ=DAILY;COUNT=10', start: '2026-06-01T09:00', split: '2026-06-04T09:00', counts: [3, 7] },
            { rrule: 'FREQ=MONTHLY;BYDAY=-1FR', start: '2026-06-26T09:00', split: '2027-01-29T09:00' },
        ];
        for (const { rrule, start, split, counts } of cases) {
            const source = series(rrule, at(start, NY), {
                exdates: [at('2026-06-03T09:00', NY), at('2026-09-07T09:00', NY)],
                rdates: [at('2026-06-02T15:00', NY), at('2027-03-10T15:00', NY)],
            });
            const before = expandRecurrence([source], [], window).occurrences;
            const { original, following } = splitSeries(source, at(split, NY), 'S2');
            const originalStarts = starts(expandRecurrence([original], [], window).occurrences);
            const followingStarts = starts(expandRecurrence([following], [], window).occurrences);

            expect([...originalStarts, ...followingStarts], rrule).toEqual(starts(before));
            expect(Math.max(...originalStarts), rrule).toBeLessThan(at(split, NY));
            expect(followingStarts[0], rrule).toBe(at(split, NY));
            expect(following, rrule).toMatchObject({ seriesId: 'S2', start: at(split, NY), end: at(split, NY) + HOUR });
            // Each half keeps only its own EXDATEs and RDATEs.
            const halves = (dates: number[] = []): number[][] =>
                [dates.filter(date => date < at(split, NY)), dates.filter(date => date >= at(split, NY))];
            expect([original.exdates, following.exdates], rrule).toEqual(halves(source.exdates));
            expect([original.rdates, following.rdates], rrule).toEqual(halves(source.rdates));
            if (counts) {
                expect([parseRRule(original.rrule ?? '').count, parseRRule(following.rrule ?? '').count], rrule).toEqual(counts);
            }
        }
    });

    it('splits at an RDATE occurrence, whether the rule continues past it, has already ended, or next falls in a DST gap', () => {
        const june = { start: '2026-06-01T09:00', rdates: ['2026-06-10T15:00', '2026-08-05T15:00', '2026-09-02T15:00'] };
        // A 02:30 series: the occurrence after a 7 March RDATE is 8 March, which a DST gap moves to 03:30.
        const march = { start: '2026-03-01T02:30', rdates: ['2026-03-07T15:00'] };
        const cases = [
            { ...june, rrule: 'FREQ=WEEKLY;BYDAY=MO', split: '2026-06-10T15:00' },
            { ...june, rrule: 'FREQ=WEEKLY;COUNT=6;BYDAY=MO', split: '2026-06-10T15:00' },
            { ...june, rrule: 'FREQ=WEEKLY;UNTIL=20260701T000000Z;BYDAY=MO', split: '2026-08-05T15:00' },
            { ...june, rrule: 'FREQ=WEEKLY;COUNT=3;BYDAY=MO', split: '2026-08-05T15:00' },
            { ...march, rrule: 'FREQ=DAILY;COUNT=20', split: '2026-03-07T15:00' },
            { ...march, rrule: 'FREQ=DAILY;COUNT=8', split: '2026-03-07T15:00' },
        ];
        for (const { rrule, split, start, rdates } of cases) {
            const source = series(rrule, at(start, NY), {
                rdates: rdates.map(date => at(date, NY)),
                exdates: [at('2026-06-15T09:00', NY)],
            });
            const before = starts(expandRecurrence([source], [], window).occurrences);
            const { original, following } = splitSeries(source, at(split, NY), 'S2');
            const originalStarts = starts(expandRecurrence([original], [], window).occurrences);
            const followingStarts = starts(expandRecurrence([following], [], window).occurrences);

            expect([...originalStarts, ...followingStarts], rrule).toEqual(before);
            expect(followingStarts[0], rrule).toBe(at(split, NY));
            expect(Math.max(...originalStarts), rrule).toBeLessThan(at(split, NY));
        }
    });

    it('splitting at an occurrence a DST gap moved keeps the series wall time', () => {
        // 02:30 does not exist in New York on 8 March 2026; that occurrence is 03:30 EDT.
        const moved = at('2026-03-08T02:30', NY);
        for (const rrule of ['FREQ=DAILY;COUNT=20', 'FREQ=DAILY', 'FREQ=DAILY;UNTIL=20260308T080000Z']) {
            const source = series(rrule, at('2026-03-01T02:30', NY));
            const before = starts(expandRecurrence([source], [], window).occurrences);
            const { original, following } = splitSeries(source, moved, 'S2');
            const after = [original, following].flatMap(half => starts(expandRecurrence([half], [], window).occurrences));
            expect(after, rrule).toEqual(before);
            expect(starts(expandRecurrence([following], [], window).occurrences)[0], rrule).toBe(moved);
        }
    });

    it('splits an all-day series with a DATE UNTIL, and refuses a non-occurrence or the first occurrence', () => {
        const allDay: RecurrenceSource = {
            seriesId: 'A', start: Date.UTC(2026, 5, 1), end: Date.UTC(2026, 5, 2), allDay: true, timeZone: NY, rrule: 'FREQ=WEEKLY',
        };
        const { original, following } = splitSeries(allDay, Date.UTC(2026, 5, 22), 'A2');
        expect(original.rrule).toBe('FREQ=WEEKLY;UNTIL=20260621');
        expect(following).toMatchObject({ start: Date.UTC(2026, 5, 22), end: Date.UTC(2026, 5, 23), rrule: 'FREQ=WEEKLY' });
        // Whole local days that start on the 23-hour 8 March in New York: the following half is whole days too.
        const zonedDays = series('FREQ=DAILY', at('2026-03-08', NY), { end: at('2026-03-09', NY), wholeDays: true });
        // So is a half split at an extra date, with the rule going on or already ended, and one that starts after a day
        // beginning at 01:00 (Cairo skips 24 April's midnight).
        const sundays = series('FREQ=WEEKLY;COUNT=2', at('2026-03-08', NY), { end: at('2026-03-09', NY), wholeDays: true, rdates: [at('2026-03-10', NY), at('2026-03-20', NY)] });
        const cairoDays = series('FREQ=DAILY', at('2026-04-20', 'Africa/Cairo'), { end: at('2026-04-21', 'Africa/Cairo'), wholeDays: true, timeZone: 'Africa/Cairo' });
        // First day after a skipped midnight (starts 01:00): later days still start at 00:00, so no split point is a gap.
        const fromGapDay = { end: at('2026-04-25', 'Africa/Cairo'), wholeDays: true, timeZone: 'Africa/Cairo' };
        const cairoFromGap = series('FREQ=DAILY', at('2026-04-24', 'Africa/Cairo'), fromGapDay);
        const fridaysFromGap = series('FREQ=WEEKLY', at('2026-04-24', 'Africa/Cairo'), { ...fromGapDay, rdates: [at('2026-04-27', 'Africa/Cairo')] });
        expect([
            splitSeries(zonedDays, at('2026-03-11', NY), 'Z2').following,
            splitSeries(sundays, at('2026-03-10', NY), 'Z3').following,
            splitSeries(sundays, at('2026-03-20', NY), 'Z4').following,
            splitSeries(cairoDays, at('2026-04-24', 'Africa/Cairo'), 'Z5').following,
            splitSeries(cairoFromGap, at('2026-04-27', 'Africa/Cairo'), 'Z6').following,
            splitSeries(fridaysFromGap, at('2026-04-27', 'Africa/Cairo'), 'Z7').following,
        ].map(({ start, end }) => [start, end])).toEqual([
            [at('2026-03-11', NY), at('2026-03-12', NY)],
            [at('2026-03-15', NY), at('2026-03-16', NY)],
            [at('2026-03-20', NY), at('2026-03-21', NY)],
            // Split at the skipped-midnight day itself: it starts at that day's 01:00, no RDATE needed.
            [at('2026-04-24', 'Africa/Cairo'), at('2026-04-25', 'Africa/Cairo')],
            [at('2026-04-27', 'Africa/Cairo'), at('2026-04-28', 'Africa/Cairo')],
            [at('2026-05-01', 'Africa/Cairo'), at('2026-05-02', 'Africa/Cairo')],
        ]);

        expect(() => splitSeries(allDay, Date.UTC(2026, 5, 23), 'A2')).toThrow(RangeError);
        expect(() => splitSeries(allDay, allDay.start, 'A2')).toThrow(RangeError);
        expect(() => splitSeries({ ...allDay, rrule: undefined }, Date.UTC(2026, 5, 8), 'A2')).toThrow(RangeError);
        // Past the iteration cap the split cannot tell, and says so rather than calling it a non-occurrence.
        expect(() => splitSeries({ ...allDay, rrule: 'FREQ=DAILY' }, Date.UTC(2426, 5, 1), 'A2')).toThrow(/iteration limit/);
    });
});

/** Deterministic PRNG (mulberry32), so a failing seed replays exactly. */
function random(seed: number): () => number {
    let state = seed;
    return () => {
        state = (state + 0x6d_2b_79_f5) | 0;
        let value = Math.imul(state ^ (state >>> 15), 1 | state);
        value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
        return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
    };
}

const PROPERTY_ZONES = [NY, JERUSALEM, 'Europe/London', 'Australia/Lord_Howe', 'Pacific/Chatham', 'Asia/Kolkata'];
const DAY_CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

/** A random supported rule and DTSTART, drawn from `next`. */
function randomSeries(next: () => number): RecurrenceSource {
    const int = (min: number, max: number): number => min + Math.floor(next() * (max - min + 1));
    const pick = <T>(items: readonly T[]): T => items[int(0, items.length - 1)];
    // RFC 5545 lists are sets: drawn in any order, never sorted, so expansion must not depend on it.
    const some = (min: number, max: number): number[] => [...new Set(Array.from({ length: int(1, 3) }, () => int(min, max)))];
    const freq = pick(['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'] as const);
    const timeZone = pick(PROPERTY_ZONES);
    const start = fromZoned({ year: int(2020, 2030), month: int(1, 12), day: int(1, 28), hour: int(0, 23), minute: pick([0, 15, 30, 45]) }, timeZone);
    const parts = [`FREQ=${freq}`, `INTERVAL=${int(1, 3)}`];
    const end = pick(['count', 'until', 'none']);
    if (end === 'count') parts.push(`COUNT=${int(1, 20)}`);
    if (end === 'until') parts.push(`UNTIL=${new Date(start + int(1, 1000) * DAY).toISOString().replaceAll(/[-:]|\.\d{3}/g, '')}`);
    const ordinals = freq === 'MONTHLY' || freq === 'YEARLY';
    const byDay = some(0, 6).map(day => (ordinals && next() < 0.5 ? String(pick([1, 2, 3, -1, -2])) : '') + DAY_CODES[day]);
    const by = [
        next() < 0.4 ? `BYDAY=${byDay.join(',')}` : '',
        freq !== 'WEEKLY' && next() < 0.3 ? `BYMONTHDAY=${some(1, 31).map(day => (next() < 0.3 ? -day : day)).join(',')}` : '',
        next() < 0.3 ? `BYMONTH=${some(1, 12).join(',')}` : '',
    ].filter(Boolean);
    if (by.length > 0 && next() < 0.3) by.push(`BYSETPOS=${[...new Set([pick([1, 2, -1, -2]), pick([1, 2, -1, -2])])].join(',')}`);
    const rrule = [...parts, ...by, `WKST=${pick(DAY_CODES)}`].join(';');
    return { seriesId: 'P', start, end: start + HOUR, allDay: false, timeZone, rrule };
}

/**
 * The BYDAY test, restated by enumeration rather than arithmetic: list the
 * span's days with the same weekday and find this one's place from either end.
 * The span is the month for MONTHLY (and YEARLY with BYMONTH), else the year.
 */
function matchesByDay(rule: RRule, entries: ByDay[], day: number): boolean {
    const date = new Date(day);
    const year = date.getUTCFullYear();
    const inMonth = rule.freq === 'MONTHLY' || rule.byMonth !== undefined;
    const spanStart = inMonth ? Date.UTC(year, date.getUTCMonth(), 1) : Date.UTC(year, 0, 1);
    const spanEnd = inMonth ? Date.UTC(year, date.getUTCMonth() + 1, 1) : Date.UTC(year + 1, 0, 1);
    const same: number[] = [];
    for (let candidate = spanStart; candidate < spanEnd; candidate += DAY) {
        if (new Date(candidate).getUTCDay() === date.getUTCDay()) same.push(candidate);
    }
    const index = same.indexOf(day);
    return entries.some(({ weekday, ordinal }) =>
        weekday === date.getUTCDay() && (ordinal === undefined || ordinal === index + 1 || ordinal === index - same.length));
}

/** The BY* parts after RFC 5545's DTSTART defaults (no BYDAY/BYMONTHDAY: DTSTART's month, day or weekday). */
function effectiveParts(rule: RRule, first: ZonedParts): Pick<RRule, 'byDay' | 'byMonth' | 'byMonthDay'> {
    if (rule.byDay || rule.byMonthDay) return rule;
    const weekday = new Date(Date.UTC(first.year, first.month - 1, first.day)).getUTCDay() as Weekday;
    return {
        byMonth: rule.byMonth ?? (rule.freq === 'YEARLY' ? [first.month] : undefined),
        byMonthDay: rule.freq === 'YEARLY' || rule.freq === 'MONTHLY' ? [first.day] : undefined,
        byDay: rule.freq === 'WEEKLY' ? [{ weekday }] : undefined,
    };
}

/** Whether a local day (UTC-midnight ms) is in a period the INTERVAL keeps, counting periods from DTSTART's. */
function inKeptPeriod(rule: RRule, first: ZonedParts, day: number): boolean {
    const interval = rule.interval ?? 1;
    const date = new Date(day);
    const firstDay = Date.UTC(first.year, first.month - 1, first.day);
    const weekStart = (value: number): number => value - ((new Date(value).getUTCDay() - (rule.wkst ?? 1) + 7) % 7) * DAY;
    const elapsed = {
        DAILY: (day - firstDay) / DAY,
        WEEKLY: (weekStart(day) - weekStart(firstDay)) / (7 * DAY),
        MONTHLY: (date.getUTCFullYear() - first.year) * 12 + date.getUTCMonth() + 1 - first.month,
        YEARLY: date.getUTCFullYear() - first.year,
    }[rule.freq];
    return elapsed % interval === 0;
}

/** Whether a local day passes the rule's BY* filters (DTSTART defaults applied). */
function matchesDay(rule: RRule, first: ZonedParts, day: number): boolean {
    const { byDay, byMonth, byMonthDay } = effectiveParts(rule, first);
    const date = new Date(day);
    const length = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
    const monthDay = date.getUTCDate();
    return (byMonth?.includes(date.getUTCMonth() + 1) ?? true)
        && (byMonthDay?.some(value => value === monthDay || length + 1 + value === monthDay) ?? true)
        && (byDay === undefined || matchesByDay(rule, byDay, day));
}

/**
 * An independent expansion for rules without BYSETPOS: walk every calendar
 * day from DTSTART, keep the days in kept periods that pass the filters, stop
 * at COUNT, UNTIL or `end`. Slow and obvious, unlike the period walk under test.
 */
function oracleStarts(source: RecurrenceSource, rule: RRule, end: number): number[] {
    const first = zonedParts(source.start, source.timeZone);
    const until = rule.until?.kind === 'utc' ? rule.until.epoch : Infinity;
    const starts = [source.start];
    for (let day = Date.UTC(first.year, first.month - 1, first.day) + DAY; day < end + 2 * DAY; day += DAY) {
        if (rule.count !== undefined && starts.length >= rule.count) break;
        if (!inKeptPeriod(rule, first, day) || !matchesDay(rule, first, day)) continue;
        const date = new Date(day);
        const instant = fromZoned({ year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate(), hour: first.hour, minute: first.minute }, source.timeZone);
        if (instant >= end || instant > until) break;
        starts.push(instant);
    }
    return starts;
}

describe('expandRecurrence properties', () => {
    // The seed is in the test name, so every run logs it and a failure replays exactly.
    const seed = Date.now() % 1_000_000_007;

    it(`300 random rules match an independent day-by-day expansion; windows split cleanly (seed ${seed})`, () => {
        const next = random(seed);
        const int = (min: number, max: number): number => min + Math.floor(next() * (max - min + 1));
        for (let index = 0; index < 300; index++) {
            const source = randomSeries(next);
            const rule = parseRRule(source.rrule ?? '');
            const label = `seed ${seed}, rule ${index}: ${source.rrule} from ${new Date(source.start).toISOString()} in ${source.timeZone}`;
            const a = source.start - int(0, 60) * DAY;
            const c = a + int(30, 1500) * DAY;
            const b = int(a, c);
            const whole = expandRecurrence([source], [], { start: a, end: c }).occurrences;
            const left = expandRecurrence([source], [], { start: a, end: b }).occurrences;
            const right = expandRecurrence([source], [], { start: b, end: c }).occurrences;
            const union = [...new Map([...left, ...right].map(occurrence => [occurrence.originalStart, occurrence])).values()];
            expect(union, label).toEqual(whole);

            const first = zonedParts(source.start, source.timeZone);
            if (rule.bySetPos) {
                // BYSETPOS picks within a period; the oracle does not model it, so check what it may return.
                const until = rule.until?.kind === 'utc' ? rule.until.epoch : Infinity;
                const local = (start: number): number => {
                    const parts = zonedParts(start, source.timeZone);
                    return Date.UTC(parts.year, parts.month - 1, parts.day);
                };
                const broken = whole.filter(({ start }) => start !== source.start
                    && (start > until || !inKeptPeriod(rule, first, local(start)) || !matchesDay(rule, first, local(start))));
                expect(broken, label).toEqual([]);
                expect(whole.length, label).toBeLessThanOrEqual(rule.count ?? Infinity);
            } else {
                const expected = oracleStarts(source, rule, c).filter(start => start < c && start + HOUR > a);
                expect(whole.map(({ start }) => start), label).toEqual(expected);
            }
        }
    });
});
