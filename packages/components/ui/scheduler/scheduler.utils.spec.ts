import { describe, expect, it } from 'vitest';
import { SCHEDULER_EVENT_ADAPTER, toOccurrences } from '../../lib/scheduler';
import type { Occurrence, SchedulerEvent } from '../../lib/scheduler';
import { TEAM_WEEK } from './__fixtures__/team-week';
import { bannerBars, clockMinutes, dayColumn, dayStamp, isoDay, stepDay, toDayStamp, toWall, viewRange } from './scheduler.utils';
import type { ViewOptions } from './scheduler.utils';
import type { SchedulerView } from './scheduler.types';

const OPTIONS: ViewOptions = { weekStartsOn: 1, workingDays: [1, 2, 3, 4, 5], dayCount: 3, agendaDays: 30 };
const HOURS = { min: 0, max: 1440 };

function wallWeek(zone: string) {
    const range = { start: Date.parse('2027-03-06T00:00:00Z'), end: Date.parse('2027-03-18T00:00:00Z') };
    return toOccurrences(TEAM_WEEK, SCHEDULER_EVENT_ADAPTER, range, zone).occurrences
        .map(occurrence => toWall(occurrence, zone, SCHEDULER_EVENT_ADAPTER.timeZone(occurrence.item) ?? zone));
}

const clock = (occurrence: Occurrence<unknown>): string => new Date(occurrence.start).toISOString().slice(0, 16);

describe('scheduler view math', () => {
    const wednesday = dayStamp(2027, 3, 10);

    it.each<[SchedulerView, Partial<ViewOptions>, string, string, string]>([
        ['day', {}, '2027-03-10', '2027-03-11', '2027-03-11'],
        ['week', {}, '2027-03-08', '2027-03-15', '2027-03-17'],
        ['week', { weekStartsOn: 0 }, '2027-03-07', '2027-03-14', '2027-03-17'],
        ['week', { weekStartsOn: 6 }, '2027-03-06', '2027-03-13', '2027-03-17'],
        ['workWeek', {}, '2027-03-08', '2027-03-13', '2027-03-17'],
        ['days', { dayCount: 4 }, '2027-03-10', '2027-03-14', '2027-03-14'],
        ['month', {}, '2027-03-01', '2027-04-05', '2027-04-10'],
        ['year', {}, '2027-01-01', '2028-01-01', '2028-03-10'],
        ['agenda', {}, '2027-03-10', '2027-04-09', '2027-04-09'],
    ])('%s %o covers [%s, %s) and Next goes to %s', (view, options, start, end, next) => {
        const merged = { ...OPTIONS, ...options };

        const range = viewRange(view, wednesday, merged);

        expect([isoDay(range.start), isoDay(range.end), isoDay(stepDay(view, wednesday, 1, merged))]).toEqual([start, end, next]);
    });

    it('lands on the last day of a month that is shorter than the one it leaves', () => {
        expect(isoDay(stepDay('month', dayStamp(2027, 1, 31), 1, OPTIONS))).toBe('2027-02-28');
    });

    it('reads 24:00 as the end of the day and anything later as unreadable', () => {
        expect([clockMinutes('24:00', 0), clockMinutes('24:30', 90)]).toEqual([1440, 90]);
    });

    it('reads a date string as that date and a Date as an instant of the display zone', () => {
        expect(isoDay(toDayStamp('2027-03-10', 'America/New_York'))).toBe('2027-03-10');
        expect(isoDay(toDayStamp(new Date('2027-03-10T02:00:00Z'), 'America/New_York'))).toBe('2027-03-09');
    });

    it('shows timed events on the display zone clock and keeps all-day items on their own dates', () => {
        const tokyo = wallWeek('Asia/Tokyo');

        // Authored 16:00 in Jerusalem (UTC+2) is 23:00 in Tokyo.
        expect(clock(tokyo.find(o => o.id === 'partner-call')!)).toBe('2027-03-08T23:00');
        const offsite = tokyo.find(o => o.id === 'offsite')!;
        expect([isoDay(offsite.start), isoDay(offsite.end)]).toEqual(['2027-03-11', '2027-03-16']);
    });

    it('keeps an all-day item of another zone on that zone\'s date', () => {
        const events: SchedulerEvent[] = [{ id: 'holiday', title: 'Holiday', start: '2027-03-10', end: '2027-03-11', timeZone: 'Pacific/Auckland' }];
        const range = { start: dayStamp(2027, 3, 8), end: dayStamp(2027, 3, 15) };
        const [holiday] = toOccurrences(events, SCHEDULER_EVENT_ADAPTER, range, 'America/New_York').occurrences;

        const wall = toWall(holiday, 'America/New_York', 'Pacific/Auckland');

        expect([isoDay(wall.start), isoDay(wall.end)]).toEqual(['2027-03-10', '2027-03-11']);
    });

    it('keeps the real length of an event that ends in the repeated autumn hour', () => {
        const events = [{ id: 'night', title: 'Night', start: '2027-10-31T02:30:00+02:00', end: '2027-10-31T02:15:00+01:00' }];
        const range = { start: dayStamp(2027, 10, 30), end: dayStamp(2027, 11, 2) };
        const [night] = toOccurrences(events, SCHEDULER_EVENT_ADAPTER, range, 'Europe/Berlin').occurrences;

        const wall = toWall(night, 'Europe/Berlin', 'Europe/Berlin');

        expect(wall.end - wall.start).toBe(45 * 60_000);
    });

    it('puts a timed event of exactly a day in the all-day row, and keeps short neighbours apart', () => {
        const events = [
            { id: 'on-call', title: 'On call', start: '2027-03-10T08:00:00Z', end: '2027-03-11T08:00:00Z' },
            { id: 'ping', title: 'Ping', start: '2027-03-10T10:00:00Z', end: '2027-03-10T10:05:00Z' },
            { id: 'pong', title: 'Pong', start: '2027-03-10T10:10:00Z', end: '2027-03-10T10:15:00Z' },
        ];
        const range = { start: wednesday, end: dayStamp(2027, 3, 12) };
        const wall = toOccurrences(events, SCHEDULER_EVENT_ADAPTER, range, 'UTC').occurrences.map(o => toWall(o, 'UTC', 'UTC'));

        const blocks = dayColumn(wall, wednesday, HOURS).blocks;

        expect(bannerBars(wall, [wednesday]).map(bar => bar.occurrence.id)).toEqual(['on-call']);
        expect(blocks.map(b => [b.occurrence.id, b.offset])).toEqual([['ping', 0], ['pong', 50]]);
    });

    it('cuts the offsite at the week edge and packs the all-day row over a work week', () => {
        const workWeek = [8, 9, 10, 11, 12].map(day => dayStamp(2027, 3, day));

        const bars = bannerBars(wallWeek('Europe/Berlin'), workWeek);

        expect(bars.map(bar => [bar.occurrence.id, bar.first, bar.last, bar.continuesBefore, bar.continuesAfter]))
            .toEqual([['offsite', 3, 4, false, true]]);
    });

    it('draws an event that crosses midnight in both columns, marked as continued', () => {
        const wall = wallWeek('Europe/Berlin');

        const friday = dayColumn(wall, dayStamp(2027, 3, 12), HOURS).blocks.find(b => b.occurrence.id === 'release')!;
        const saturday = dayColumn(wall, dayStamp(2027, 3, 13), HOURS).blocks.find(b => b.occurrence.id === 'release')!;

        expect([friday.endsAfter, friday.top + friday.height]).toEqual([true, 100]);
        expect([saturday.startsBefore, saturday.top]).toEqual([true, 0]);
    });

    it('clips events at the visible hours and counts those wholly outside them', () => {
        const column = dayColumn(wallWeek('Europe/Berlin'), wednesday, { min: 10 * 60, max: 11 * 60 });

        expect([column.earlier, column.later]).toEqual([1, 0]);
        const ids = column.blocks.map(b => b.occurrence.id);
        ids.sort((a, b) => a.localeCompare(b));
        expect(ids).toEqual(['design-review', 'hiring', 'incident']);
        const review = column.blocks.find(b => b.occurrence.id === 'design-review')!;
        expect([review.top, review.height, review.endsAfter]).toEqual([0, 100, true]);
    });

    it('counts an event that starts exactly at the last visible hour as later', () => {
        const column = dayColumn(wallWeek('Europe/Berlin'), wednesday, { min: 9 * 60, max: 10 * 60 + 15 });

        expect(column.later).toBe(1);
    });

    it('lays the two 01:30s of the repeated autumn hour side by side', () => {
        const zone = 'Europe/Berlin';
        const events = [
            { id: 'first', title: 'first', start: '2027-10-31T02:15:00+02:00', end: '2027-10-31T02:45:00+02:00' },
            { id: 'second', title: 'second', start: '2027-10-31T02:15:00+01:00', end: '2027-10-31T02:45:00+01:00' },
        ];
        const range = { start: dayStamp(2027, 10, 30), end: dayStamp(2027, 11, 2) };
        const wall = toOccurrences(events, SCHEDULER_EVENT_ADAPTER, range, zone).occurrences.map(o => toWall(o, zone, zone));

        const blocks = dayColumn(wall, dayStamp(2027, 10, 31), HOURS).blocks;

        expect(blocks.map(b => [b.offset, b.width])).toEqual([[0, 50], [50, 50]]);
        expect(blocks[0].height).toBeCloseTo((30 / 1440) * 100);
    });
});
