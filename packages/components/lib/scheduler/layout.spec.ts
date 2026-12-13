import { describe, expect, it } from 'vitest';
import { SCHEDULER_EVENT_ADAPTER } from './adapter';
import { layoutDayColumn, layoutLanes, layoutMonthWeek } from './layout';
import type { DayColumnPlacement } from './layout';
import { toOccurrences } from './occurrences';
import type { Occurrence } from './occurrences';
import type { SchedulerEvent } from './types';
import { lectureAdapter } from './__fixtures__/adapters';
import { TIMETABLE_LECTURES, TIMETABLE_ZONE } from './__fixtures__/university-timetable';

const ZONE = 'Europe/Berlin';
const MINUTE = 60_000;

/** Events on Berlin wall times: `['standup', '2026-03-10 09:00', '2026-03-10 09:15']`; a date alone is all-day. */
function occurrencesOf(...events: [title: string, start: string, end: string][]): Occurrence<SchedulerEvent>[] {
    const items: SchedulerEvent[] = events.map(([title, start, end]) => ({
        id: title, title, timeZone: ZONE,
        start: start.length === 10 ? start : wall(start), end: end.length === 10 ? end : wall(end),
    }));
    const range = { start: Date.parse('2026-01-01T00:00:00Z'), end: Date.parse('2027-01-01T00:00:00Z') };
    return toOccurrences(items, SCHEDULER_EVENT_ADAPTER, range, ZONE).occurrences;
}

/** A Berlin wall time as an ISO string with its offset (March 2026: +01:00 before the 29th, +02:00 from then). */
function wall(text: string): string {
    const [date, time] = text.split(' ');
    const offset = date >= '2026-03-29' && !(date === '2026-03-29' && time < '03:00') ? '+02:00' : '+01:00';
    return `${date}T${time}:00${offset}`;
}

const at = (text: string): number => Date.parse(wall(text));

/** The rectangle a placement paints: x as a fraction of the column width, y as its time span. */
const rect = (placed: DayColumnPlacement<unknown>, minLength: number) => ({
    left: placed.column / placed.columns, right: (placed.column + placed.span) / placed.columns,
    top: placed.start, bottom: Math.max(placed.end, placed.start + minLength),
});

/** No two painted rectangles intersect, and each reaches right until a neighbour or the edge stops it. */
function expectValidColumns(placed: DayColumnPlacement<unknown>[], minLength = 0): void {
    for (const a of placed) {
        expect(a.column + a.span).toBeLessThanOrEqual(a.columns);
        const ra = rect(a, minLength);
        const blocking = placed.filter(b => b !== a && rect(b, minLength).top < Math.max(ra.bottom, ra.top + 1) && ra.top < Math.max(rect(b, minLength).bottom, rect(b, minLength).top + 1));
        for (const b of blocking) {
            const rb = rect(b, minLength);
            expect(ra.right <= rb.left || rb.right <= ra.left, `${a.occurrence.key} and ${b.occurrence.key} overlap`).toBe(true);
        }
        const reachesEdge = a.column + a.span === a.columns;
        const stopped = blocking.some(b => b.column === a.column + a.span);
        expect(reachesEdge || stopped, `${a.occurrence.key} could reach further right`).toBe(true);
    }
}

const columnsOf = (placed: DayColumnPlacement<SchedulerEvent>[]): Record<string, string> =>
    Object.fromEntries(placed.map(p => [p.occurrence.id, `${p.column}+${p.span}/${p.columns}`]));

describe('T-19: layoutDayColumn', () => {
    const day = at('2026-03-10 00:00');

    it.each([
        { name: 'no overlap: one full-width column each, touching events included', events: [['a', '2026-03-10 09:00', '2026-03-10 10:00'], ['b', '2026-03-10 10:00', '2026-03-10 11:00'], ['c', '2026-03-10 13:00', '2026-03-10 14:00']], expected: { a: '0+1/1', b: '0+1/1', c: '0+1/1' } },
        { name: 'a chain A–B–C where A and C do not meet: C reuses A\'s column', events: [['a', '2026-03-10 09:00', '2026-03-10 10:00'], ['b', '2026-03-10 09:30', '2026-03-10 10:30'], ['c', '2026-03-10 10:00', '2026-03-10 11:00']], expected: { a: '0+1/2', b: '1+1/2', c: '0+1/2' } },
        { name: 'free space expands right: D spans the column C has left and stops at X', events: [['a', '2026-03-10 09:00', '2026-03-10 12:00'], ['b', '2026-03-10 09:00', '2026-03-10 10:00'], ['c', '2026-03-10 09:00', '2026-03-10 10:00'], ['x', '2026-03-10 09:15', '2026-03-10 11:00'], ['d', '2026-03-10 10:00', '2026-03-10 11:00']], expected: { a: '0+1/4', b: '1+1/4', c: '2+1/4', x: '3+1/4', d: '1+2/4' } },
        { name: 'a full nest: each event inside the one before', events: [['a', '2026-03-10 08:00', '2026-03-10 16:00'], ['b', '2026-03-10 09:00', '2026-03-10 15:00'], ['c', '2026-03-10 10:00', '2026-03-10 14:00']], expected: { a: '0+1/3', b: '1+1/3', c: '2+1/3' } },
        { name: 'two zero-length reminders at one instant, and one inside a meeting', events: [['m', '2026-03-10 09:00', '2026-03-10 10:00'], ['r1', '2026-03-10 09:30', '2026-03-10 09:30'], ['r2', '2026-03-10 09:30', '2026-03-10 09:30'], ['r3', '2026-03-10 10:00', '2026-03-10 10:00']], expected: { m: '0+1/3', r1: '1+1/3', r2: '2+1/3', r3: '0+1/1' } },
    ])('$name', ({ events, expected }) => {
        const placed = layoutDayColumn(occurrencesOf(...(events as [string, string, string][])), day, ZONE);
        expect(columnsOf(placed)).toEqual(expected);
        expectValidColumns(placed);
    });

    it('20 events starting together each get a column, longest first', () => {
        const events = Array.from({ length: 20 }, (...[, index]): [string, string, string] => [`e${index}`, '2026-03-10 09:00', `2026-03-10 ${String(10 + (index % 5)).padStart(2, '0')}:00`]);
        const placed = layoutDayColumn(occurrencesOf(...events), day, ZONE);
        expect(new Set(placed.map(p => p.column)).size).toBe(20);
        expect(placed.find(p => p.column === 0)?.end).toBe(at('2026-03-10 14:00'));
        expectValidColumns(placed);
    });

    it('a minimum length makes short events take room: a 5-minute event next to a reminder', () => {
        const occurrences = occurrencesOf(['r', '2026-03-10 09:00', '2026-03-10 09:00'], ['s', '2026-03-10 09:10', '2026-03-10 09:15']);
        expect(columnsOf(layoutDayColumn(occurrences, day, ZONE))).toEqual({ r: '0+1/1', s: '0+1/1' });
        const placed = layoutDayColumn(occurrences, day, ZONE, { minLength: 15 * MINUTE });
        expect(columnsOf(placed)).toEqual({ r: '0+1/2', s: '1+1/2' });
        expectValidColumns(placed, 15 * MINUTE);
    });

    it('an event across midnight shows in both days, cut to each; all-day items stay out; the DST day is 23 hours long', () => {
        const occurrences = occurrencesOf(['night', '2026-03-28 22:00', '2026-03-29 04:00'], ['holiday', '2026-03-29', '2026-03-30'], ['early', '2026-03-29 01:00', '2026-03-29 03:30'], ['midnight', '2026-03-28 00:00', '2026-03-28 01:00'], ['evening', '2026-03-28 23:00', '2026-03-29 00:00']);
        const saturday = layoutDayColumn(occurrences, at('2026-03-28 12:00'), ZONE);
        expect(saturday.map(p => [p.occurrence.id, p.start, p.end, p.startsBefore, p.endsAfter])).toEqual([
            ['midnight', at('2026-03-28 00:00'), at('2026-03-28 01:00'), false, false],
            ['night', at('2026-03-28 22:00'), at('2026-03-29 00:00'), false, true],
            ['evening', at('2026-03-28 23:00'), at('2026-03-29 00:00'), false, false],
        ]);
        const sunday = layoutDayColumn(occurrences, at('2026-03-29 12:00'), ZONE);
        expect(sunday.map(p => [p.occurrence.id, p.start, p.end, p.startsBefore, p.endsAfter])).toEqual([
            ['night', at('2026-03-29 00:00'), at('2026-03-29 04:00'), true, false],
            ['early', at('2026-03-29 01:00'), at('2026-03-29 03:30'), false, false],
        ]);
        expect(sunday.map(p => p.columns)).toEqual([2, 2]);
        // Where a day starts at 01:00 (Cairo, 24 April), it still ends at the next day's 00:00.
        const late = toOccurrences([{ id: 'late', title: 'late', start: '2026-04-24T23:00:00+03:00', end: '2026-04-25T00:30:00+03:00', timeZone: 'Africa/Cairo' }], SCHEDULER_EVENT_ADAPTER, { start: Date.parse('2026-04-20T00:00:00Z'), end: Date.parse('2026-04-28T00:00:00Z') }, 'Africa/Cairo').occurrences;
        expect(layoutDayColumn(late, Date.parse('2026-04-24T12:00:00+03:00'), 'Africa/Cairo').map(p => [new Date(p.end).toISOString(), p.endsAfter])).toEqual([['2026-04-24T21:00:00.000Z', true]]);
    });
});

describe('T-19: layoutMonthWeek', () => {
    const monday = at('2026-03-09 00:00');
    const barsOf = (occurrences: Occurrence<SchedulerEvent>[], weekStart = monday, maxLanes = 3) => {
        const week = layoutMonthWeek(occurrences, weekStart, ZONE, maxLanes);
        return { ...week, bars: week.bars.map(bar => `${bar.occurrence.id} L${bar.lane} d${bar.startDay}-${bar.endDay}${bar.continuesBefore ? ' <' : ''}${bar.continuesAfter ? ' >' : ''}`) };
    };

    it('splits a bar at the week edges with continuation flags; a timed event ending at midnight ends the day before', () => {
        const occurrences = occurrencesOf(
            ['trip', '2026-03-05', '2026-03-18'],
            ['conference', '2026-03-12', '2026-03-17'],
            ['late', '2026-03-10 20:00', '2026-03-11 00:00'],
            ['overnight', '2026-03-10 22:00', '2026-03-11 06:00'],
        );
        // By first day, then longest first: the overnight event takes the lane before the evening one, and the conference reuses it.
        expect(barsOf(occurrences).bars).toEqual(['trip L0 d0-6 < >', 'overnight L1 d1-2', 'late L2 d1-1', 'conference L1 d3-6 >']);
        expect(barsOf(occurrences, at('2026-03-16 00:00')).bars).toEqual(['trip L0 d0-1 <', 'conference L1 d0-0 <']);
    });

    it('lanes past the limit are hidden and counted on each day they cover', () => {
        const occurrences = occurrencesOf(
            ['week', '2026-03-09', '2026-03-16'],
            ['a', '2026-03-11 09:00', '2026-03-11 10:00'],
            ['b', '2026-03-11 11:00', '2026-03-11 12:00'],
            ['c', '2026-03-11 13:00', '2026-03-11 14:00'],
            ['two-days', '2026-03-11', '2026-03-13'],
            ['trip', '2026-03-11 00:00', '2026-03-12 18:00'],
            ['tour', '2026-03-12', '2026-03-20'],
        );
        const week = barsOf(occurrences, monday, 2);
        // At one start and length, the all-day item takes the lane before the timed trip, which is hidden on both its days.
        expect(week.bars).toEqual(['week L0 d0-6', 'two-days L1 d2-3']);
        // The tour runs on into next week: hidden on each of this week's days it covers.
        expect(week.hidden.map(day => day.map(o => o.id))).toEqual([[], [], ['trip', 'a', 'b', 'c'], ['trip', 'tour'], ['tour'], ['tour'], ['tour']]);
        // A bar is placed whole or not at all: no lane holds two bars on one day.
        const full = layoutMonthWeek(occurrences, monday, ZONE, 10);
        for (const bar of full.bars) {
            const clash = full.bars.find(other => other !== bar && other.lane === bar.lane && other.startDay <= bar.endDay && bar.startDay <= other.endDay);
            expect(clash).toBeUndefined();
        }
    });

    it('days are the display zone\'s: an event at 23:30 UTC on Tuesday is on Wednesday in Berlin', () => {
        // Two reminders at midnight are on the day they start, not the day before.
        const wednesday = occurrencesOf(['late', '2026-03-11 00:30', '2026-03-11 01:00'], ['pong', '2026-03-11 00:00', '2026-03-11 00:00'], ['ping', '2026-03-11 00:00', '2026-03-11 00:00']);
        expect(barsOf(wednesday).bars).toEqual(['ping L0 d2-2', 'pong L1 d2-2', 'late L2 d2-2']);
    });
});

describe('T-19: layoutLanes', () => {
    const tuesday = { start: at('2026-03-10 00:00'), end: at('2026-03-11 00:00') };
    const occurrences = toOccurrences(TIMETABLE_LECTURES, lectureAdapter, tuesday, TIMETABLE_ZONE).occurrences;
    // Reversed: a caller that filters or joins lists passes occurrences out of start order.
    const rows = (keys: string[], range = tuesday) => layoutLanes([...occurrences].reverse(), 'teacher', keys, range)
        .map(row => [row.key, row.lanes, row.items.map(item => `${item.occurrence.id}:${item.lane}`)]);

    it('stacks a teacher\'s overlapping classes into extra lanes, shows a shared class in each teacher\'s row, and keeps an empty row', () => {
        // Tuesday: CS102 (10:00–11:30, t-cohen and t-levi) and SE300 (11:00–12:30, t-levi): t-levi is double-booked.
        expect(rows(['t-levi', 't-cohen', 't-nobody', 't-levi'])).toEqual([
            ['t-levi', 2, ['CS102:0', 'SE300:1']],
            ['t-cohen', 1, ['CS102:0']],
            ['t-nobody', 0, []],
        ]);
    });

    it('touching classes share a lane; equal ones stack in the same order whatever order they come in; classes outside the range are left out', () => {
        const morning = { start: at('2026-03-10 00:00'), end: at('2026-03-10 11:00') };
        expect(rows(['t-levi'], morning)).toEqual([['t-levi', 1, ['CS102:0']]]);
        const rooms: Record<string, string[]> = { first: ['R1'], second: ['R1'], 'twin-a': ['R2'], 'twin-b': ['R2'], listedTwice: ['R3', 'R3'] };
        const touching = occurrencesOf(
            ['first', '2026-03-10 09:00', '2026-03-10 10:00'], ['second', '2026-03-10 10:00', '2026-03-10 11:00'], ['unassigned', '2026-03-10 09:00', '2026-03-10 11:00'],
            ['twin-a', '2026-03-10 13:00', '2026-03-10 14:00'], ['twin-b', '2026-03-10 13:00', '2026-03-10 14:00'], ['listedTwice', '2026-03-10 15:00', '2026-03-10 16:00'],
        ).map(o => (o.id === 'unassigned' ? o : { ...o, dimensions: { room: rooms[o.id] } }));
        const roomRows = (input: Occurrence<SchedulerEvent>[]) => layoutLanes(input, 'room', ['R1', 'R2', 'R3'], tuesday)
            .map(row => [row.key, row.lanes, row.items.map(item => `${item.occurrence.id}:${item.lane}`)]);
        const expected = [['R1', 1, ['first:0', 'second:0']], ['R2', 2, ['twin-a:0', 'twin-b:1']], ['R3', 1, ['listedTwice:0']]];
        expect(roomRows(touching)).toEqual(expected);
        expect(roomRows([...touching].reverse())).toEqual(expected);
        // Drawn at least two hours tall, the first class reaches into the second, which then needs its own lane.
        expect(layoutLanes(touching, 'room', ['R1'], tuesday, { minLength: 2 * 60 * MINUTE }).map(row => row.lanes)).toEqual([2]);
    });
});
