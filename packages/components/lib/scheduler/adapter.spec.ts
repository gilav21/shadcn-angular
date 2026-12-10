import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import { SCHEDULER_EVENT_ADAPTER, defineSchedulerAdapter, dimensionKeys } from './adapter';
import type { SchedulerAdapter, SchedulerPatch, TimeValue } from './adapter';
import { apptAdapter, lectureAdapter, shiftAdapter } from './__fixtures__/adapters';
import { CLINIC_APPOINTMENTS } from './__fixtures__/clinic-appointments';
import { ROSTER_SHIFTS, ROSTER_ZONE } from './__fixtures__/hospital-roster';
import type { Shift } from './__fixtures__/hospital-roster';
import { TIMETABLE_LECTURES } from './__fixtures__/university-timetable';
import type { Lecture } from './__fixtures__/university-timetable';
import type { SchedulerEvent } from './types';

const HOUR = 3_600_000;
const shiftById = (id: string): Shift => {
    const found = ROSTER_SHIFTS.find(shift => shift.id === id);
    if (!found) throw new Error(`no shift ${id}`);
    return found;
};
const lectureByCode = (code: string): Lecture => {
    const found = TIMETABLE_LECTURES.find(lecture => lecture.code === code);
    if (!found) throw new Error(`no lecture ${code}`);
    return found;
};

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('defineSchedulerAdapter', () => {
    it('T-1: property accessors read and write the roster\'s own fields', () => {
        const night = shiftById('w06-19-night');
        expect(shiftAdapter.id(night)).toBe('w06-19-night');
        expect(shiftAdapter.title(night)).toBe('nurse · ward-b');
        expect(shiftAdapter.type(night)).toBe('shift');
        expect(shiftAdapter.start(night, ROSTER_ZONE)).toBe(Date.parse('2026-03-19T21:00:00Z'));
        expect(shiftAdapter.end(night, ROSTER_ZONE)).toBe(Date.parse('2026-03-20T05:00:00Z'));
        expect(shiftAdapter.dimensionKeys(night, 'worker')).toEqual(['w06']);
        expect(shiftAdapter.dimensions).toEqual(['worker', 'ward']);

        const start = Date.parse('2026-03-19T20:00:00Z');
        const moved = shiftAdapter.write(night, { start, end: start + 8 * HOUR }, ROSTER_ZONE);
        expect(moved).toEqual({ ...night, startsAt: '2026-03-19T21:00:00+01:00', endsAt: '2026-03-20T05:00:00+01:00' });
        expect(night.startsAt).toBe('2026-03-19T22:00:00+01:00');

        const reassigned = shiftAdapter.write(night, { dimensions: { worker: ['w04'] }, values: { breakMin: 45 } }, ROSTER_ZONE);
        expect(reassigned).toEqual({ ...night, workerId: 'w04', breakMin: 45 });
        expect(shiftAdapter.write(night, { dimensions: { worker: [] } }, ROSTER_ZONE).workerId).toBeNull();
        expect(shiftAdapter.write(night, { id: 'w06-19-night-copy' })).toEqual({ ...night, id: 'w06-19-night-copy' });

        const created = shiftAdapter.create({ id: 's-new', start, end: start + 8 * HOUR, dimensions: { worker: ['w02'], ward: ['ward-a'] }, values: { role: 'nurse', breakMin: 30 } }, ROSTER_ZONE);
        expect(created).toEqual({ id: 's-new', workerId: 'w02', wardId: 'ward-a', startsAt: '2026-03-19T21:00:00+01:00', endsAt: '2026-03-20T05:00:00+01:00', role: 'nurse', breakMin: 30 });
    });

    it('T-2: function accessors require patch; the dev-mode error names the field', () => {
        vi.stubGlobal('ngDevMode', true);
        const base = { id: 'code' as const, duration: (lecture: Lecture) => lecture.slot.minutes };
        expect(() => defineSchedulerAdapter<Lecture>({ ...base, start: lecture => lecture.slot.begin }))
            .toThrow('`start` is read with a function, so the scheduler cannot move items; provide `patch()`');
        expect(() => defineSchedulerAdapter<Lecture>({ id: 'code', start: 'rule', end: 'rule', dimensions: { room: lecture => lecture.roomIds } }))
            .toThrow('`dimensions.room` is read with a function, so the scheduler cannot reassign items; provide `patch()`');
        expect(() => defineSchedulerAdapter<Lecture>({ ...base, start: 'rule' }))
            .toThrow('`duration` is read with a function, so the scheduler cannot resize items; provide `patch()`');
        expect(() => defineSchedulerAdapter<Lecture>({ id: 'code', start: 'rule', end: 'rule', recurrence: { rrule: lecture => lecture.rule } }))
            .toThrow('`recurrence.rrule` is read with a function, so the scheduler cannot edit series; provide `patch()`');

        // With patch, or outside dev mode, the definition stands.
        expect(lectureAdapter.start(lectureByCode('PH110'))).toBe(Date.parse('2026-03-04T08:00:00Z'));
        vi.stubGlobal('ngDevMode', false);
        const unchecked = defineSchedulerAdapter<Lecture>({ ...base, start: lecture => lecture.slot.begin });
        expect(() => unchecked.write(lectureByCode('PH110'), { start: 0 })).toThrow('`start` is read with a function');
    });

    // Each value is read in Berlin and moved to 07:00 Berlin time (05:00 UTC) on
    // 30 March, after the DST change, or to that day's midnight for a date.
    const SEVEN_CEST = Date.parse('2026-03-30T05:00:00Z');
    it.each([
        { shape: 'the display zone\'s offset, seconds', value: '2026-03-16T07:00:00+01:00', read: '2026-03-16T06:00:00Z', to: SEVEN_CEST, written: '2026-03-30T07:00:00+02:00' },
        { shape: 'offset without colon, minutes', value: '2026-03-16T07:00+0100', read: '2026-03-16T06:00:00Z', to: SEVEN_CEST, written: '2026-03-30T07:00+0200' },
        { shape: 'UTC with milliseconds', value: '2026-03-16T06:00:00.000Z', read: '2026-03-16T06:00:00Z', to: SEVEN_CEST, written: '2026-03-30T05:00:00.000Z' },
        { shape: 'a foreign offset, kept fixed', value: '2026-03-16T01:00:00-05:00', read: '2026-03-16T06:00:00Z', to: SEVEN_CEST, written: '2026-03-30T00:00:00-05:00' },
        { shape: 'floating (no offset)', value: '2026-03-16T07:00:00', read: '2026-03-16T06:00:00Z', to: SEVEN_CEST, written: '2026-03-30T07:00:00' },
        { shape: 'date only', value: '2026-03-16', read: '2026-03-15T23:00:00Z', to: Date.parse('2026-03-29T22:00:00Z'), written: '2026-03-30' },
    ])('T-3: an ISO string keeps its own form when written back: $shape', ({ value, read, to, written }) => {
        type Row = { id: string; at: string; until: string };
        const adapter = defineSchedulerAdapter<Row>({ id: 'id', start: 'at', end: 'until' });
        const row: Row = { id: 'r', at: value, until: value };
        expect(adapter.start(row, ROSTER_ZONE)).toBe(Date.parse(read));
        const roundTripped = adapter.write(row, { start: to }, ROSTER_ZONE);
        expect(roundTripped.at).toBe(written);
        expect(adapter.start(roundTripped, ROSTER_ZONE)).toBe(to);
    });

    it('T-3: a floating or date-only value of an item with its own zone is read and written in that zone', () => {
        const meeting: SchedulerEvent = { id: 'm', title: 'Sync', start: '2026-03-02T09:00:00', end: '2026-03-02T10:00:00', timeZone: 'America/New_York' };
        const start = SCHEDULER_EVENT_ADAPTER.start(meeting, 'Asia/Jerusalem');
        expect(start).toBe(Date.parse('2026-03-02T14:00:00Z'));
        expect(SCHEDULER_EVENT_ADAPTER.write(meeting, { start }, 'Asia/Jerusalem')).toEqual(meeting);
        expect(SCHEDULER_EVENT_ADAPTER.write(meeting, { start: start + HOUR }, 'Asia/Jerusalem').start).toBe('2026-03-02T10:00:00');
        const day: SchedulerEvent = { id: 'd', title: 'Offsite', start: '2026-03-02', end: '2026-03-03', timeZone: 'America/New_York' };
        expect(SCHEDULER_EVENT_ADAPTER.write(day, { start: SCHEDULER_EVENT_ADAPTER.start(day, 'Asia/Jerusalem') }, 'Asia/Jerusalem')).toEqual(day);
    });

    it('T-3: a Date stays a Date, epoch stays epoch, and a duration accessor is read and written in minutes', () => {
        const ph110 = lectureByCode('PH110');
        expect(lectureAdapter.end(ph110)).toBe(lectureAdapter.start(ph110) + 90 * 60_000);
        const begin = Date.parse('2026-03-04T10:00:00Z');
        const moved = lectureAdapter.write(ph110, { start: begin, end: begin + 2 * HOUR });
        expect(moved.slot).toEqual({ begin: new Date(begin), minutes: 120 });

        const visit = CLINIC_APPOINTMENTS[0];
        const later = apptAdapter.write(visit, { start: visit.start + HOUR, end: visit.end + HOUR });
        expect(later).toEqual({ ...visit, start: visit.start + HOUR, end: visit.end + HOUR });

        const patches: SchedulerPatch<Lecture>[] = [];
        const spy = defineSchedulerAdapter<Lecture>({ ...lectureAdapter.config, patch: (lecture, patch) => (patches.push(patch), lecture) });
        spy.write(ph110, { start: begin, end: begin + 45 * 60_000 });
        expect(patches[0]).toMatchObject({ start: new Date(begin), durationMinutes: 45 });
        expect(patches[0].end).toEqual(new Date(begin + 45 * 60_000));
    });

    it('T-3: end before start, or no end at all, reads as zero length; a string that is not ISO is refused', () => {
        const row = { ...CLINIC_APPOINTMENTS[0], end: CLINIC_APPOINTMENTS[0].start - HOUR };
        expect(apptAdapter.end(row)).toBe(row.start);
        type Milestone = { id: string; due: string };
        const milestones = defineSchedulerAdapter<Milestone>({ id: 'id', start: 'due' });
        expect(milestones.end({ id: 'm', due: '2026-03-02T09:00:00Z' })).toBe(Date.parse('2026-03-02T09:00:00Z'));
        expect(() => milestones.start({ id: 'm', due: 'next Tuesday' })).toThrow('Not an ISO 8601 date or date-time: "next Tuesday"');
        expect(() => milestones.write({ id: 'm', due: '02/03/2026' }, { start: 0 })).toThrow('Not an ISO 8601');
        expect(() => milestones.start({ id: 'm', due: '2026-03-02T09:00 CET' })).toThrow('Not an ISO 8601');
    });

    it('T-3: a stored duration is written back in minutes through its own property', () => {
        type Slot = { id: string; at: number; minutes: number };
        const slots = defineSchedulerAdapter<Slot>({ id: 'id', start: 'at', duration: 'minutes' });
        expect(slots.write({ id: 's', at: 0, minutes: 30 }, { start: HOUR, end: 3 * HOUR })).toEqual({ id: 's', at: HOUR, minutes: 120 });
        expect(slots.write({ id: 's', at: 0, minutes: 30 }, { end: HOUR })).toEqual({ id: 's', at: 0, minutes: 60 });
    });

    it.each([
        { timeShape: 'iso' as const, allDay: false, start: '2026-03-30T07:00:00+02:00', end: '2026-03-30T08:00:00+02:00' },
        { timeShape: 'iso-utc' as const, allDay: false, start: '2026-03-30T05:00:00Z', end: '2026-03-30T06:00:00Z' },
        { timeShape: 'iso' as const, allDay: true, start: '2026-03-30', end: '2026-03-31' },
        { timeShape: 'date' as const, allDay: false, start: new Date('2026-03-30T05:00:00Z'), end: new Date('2026-03-30T06:00:00Z') },
        { timeShape: 'epoch' as const, allDay: false, start: Date.parse('2026-03-30T05:00:00Z'), end: Date.parse('2026-03-30T06:00:00Z') },
    ])('UC-1: the default create writes every mapped property, times as $timeShape (all-day: $allDay)', ({ timeShape, allDay, start, end }) => {
        type Booking = { ref: string; from: TimeValue; to: TimeValue; whole?: boolean; tz?: string; kind?: string; rooms: number[]; desk?: string; rule?: string; note?: string };
        const bookings = defineSchedulerAdapter<Booking>({
            id: 'ref', start: 'from', end: 'to', allDay: 'whole', timeZone: 'tz', type: 'kind', timeShape,
            dimensions: { room: 'rooms', desk: 'desk' }, recurrence: { rrule: 'rule' },
        });
        const at = Date.parse('2026-03-30T05:00:00Z');
        const created = bookings.create({
            id: 'b1', start: at, allDay, type: 'meeting', timeZone: ROSTER_ZONE, rrule: 'FREQ=DAILY',
            dimensions: { room: ['3', '4'], desk: ['d7'] }, values: { note: 'quarterly' },
        }, ROSTER_ZONE);
        expect(created).toEqual({
            ref: 'b1', from: start, to: end, whole: allDay || undefined,
            tz: ROSTER_ZONE, kind: 'meeting', rooms: ['3', '4'], desk: 'd7', rule: 'FREQ=DAILY', note: 'quarterly',
        });
        expect(bookings.end(created, ROSTER_ZONE) - bookings.start(created, ROSTER_ZONE)).toBe(allDay ? 24 * HOUR : HOUR);
        expect(bookings.create({ start: at }).ref).toMatch(/^[\da-f-]{36}$/);
        // One key: a value, unless the dimension is declared a list.
        expect(bookings.create({ start: at, dimensions: { room: ['3'] } }).rooms).toBe('3');
        const listed = defineSchedulerAdapter<Booking>({ ...bookings.config, listDimensions: ['room'] });
        expect(listed.create({ start: at, dimensions: { room: ['3'] } }).rooms).toEqual(['3']);
    });

    it('UC-2: creating, copying or writing a function-read field without its hook names the field', () => {
        const noCreate = defineSchedulerAdapter<Lecture>({ ...lectureAdapter.config, create: undefined });
        expect(() => noCreate.create({ start: 0 })).toThrow('`start` is read with a function, so the scheduler cannot create items; provide `create()`');
        type Row = { key: { value: string }; at: number; to: number; zone?: string };
        vi.stubGlobal('ngDevMode', true);
        expect(() => defineSchedulerAdapter<Row>({ id: row => row.key.value, start: 'at', end: 'to' }))
            .toThrow('`id` is read with a function, so the scheduler cannot copy items; provide `patch()`');
        expect(() => defineSchedulerAdapter<Row>({ id: 'at', start: 'at', end: 'to', timeZone: row => row.zone }))
            .toThrow('`timeZone` is read with a function, so the scheduler cannot change zones; provide `patch()`');
        const rows = defineSchedulerAdapter<Row>({ id: 'at', start: 'at', end: 'to' });
        expect(() => rows.write({ key: { value: 'r' }, at: 0, to: 1 }, { timeZone: 'UTC' }))
            .toThrow('`timeZone` is not mapped by the adapter, so the scheduler cannot change zones; map it or provide `patch()`');
        expect(() => rows.write({ key: { value: 'r' }, at: 0, to: 1 }, { allDay: true })).toThrow('`allDay` is not mapped');
        expect(lectureAdapter.create({ id: 'NEW1', start: Date.parse('2026-03-04T08:00:00Z'), end: Date.parse('2026-03-04T09:00:00Z') }).slot.minutes).toBe(60);
    });

    it('T-4: SCHEDULER_EVENT_ADAPTER reads and writes SchedulerEvent', () => {
        const event: SchedulerEvent = {
            id: 'standup', title: 'Standup', start: '2026-03-02T09:00:00-05:00', end: '2026-03-02T09:15:00-05:00',
            timeZone: 'America/New_York', rrule: 'FREQ=WEEKLY;BYDAY=MO', exdates: ['2026-03-09T09:00:00-04:00'], calendarId: 'team',
        };
        const adapter: SchedulerAdapter<SchedulerEvent> = SCHEDULER_EVENT_ADAPTER;
        expect(adapter.title(event)).toBe('Standup');
        expect(adapter.timeZone(event)).toBe('America/New_York');
        expect(adapter.dimensionKeys(event, 'calendar')).toEqual(['team']);
        expect(adapter.recurrence(event)).toEqual({ rrule: 'FREQ=WEEKLY;BYDAY=MO', exdates: [Date.parse('2026-03-09T13:00:00Z')], rdates: [] });
        // The event's own zone decides the offset written back: EDT after 8 March.
        const moved = adapter.write(event, { start: Date.parse('2026-03-16T13:00:00Z'), end: Date.parse('2026-03-16T13:15:00Z') });
        expect(moved).toEqual({ ...event, start: '2026-03-16T09:00:00-04:00', end: '2026-03-16T09:15:00-04:00' });
        const allDay: SchedulerEvent = { id: 'h', title: 'Holiday', start: '2026-12-25', end: '2026-12-26' };
        expect(adapter.allDay(allDay)).toBe(true);
        expect(adapter.allDay(event)).toBe(false);
        expect(adapter.write(event, { exdates: [], rrule: null })).toEqual({ ...event, exdates: [], rrule: undefined });
        expect(adapter.editable(event)).toBe(true);
        expect(adapter.editable({ ...event, editable: false })).toBe(false);
        expect(adapter.type(event)).toBeUndefined();
        expect(adapter.hasRecurrence).toBe(true);
        expect(shiftAdapter.hasRecurrence).toBe(false);
        expect(shiftAdapter.recurrence(ROSTER_SHIFTS[0])).toBeUndefined();
    });

    it('UC-8: series fields are read in epoch ms and written back in the item\'s own shapes', () => {
        const event: SchedulerEvent = {
            id: 'standup', title: 'Standup', start: '2026-03-02T09:00:00-05:00', end: '2026-03-02T09:15:00-05:00',
            timeZone: 'America/New_York', rrule: 'FREQ=WEEKLY;BYDAY=MO', exdates: ['2026-03-09T09:00:00-04:00'],
        };
        const tuesday = Date.parse('2026-03-17T13:00:00Z');
        const written = SCHEDULER_EVENT_ADAPTER.write(event, {
            exdates: [Date.parse('2026-03-09T13:00:00Z'), Date.parse('2026-03-23T13:00:00Z')], rdates: [tuesday],
            seriesId: 'weekly', recurrenceId: tuesday, allDay: false, timeZone: 'America/Chicago',
        });
        expect(written).toEqual({
            ...event, exdates: ['2026-03-09T09:00:00-04:00', '2026-03-23T09:00:00-04:00'], rdates: ['2026-03-17T09:00:00-04:00'],
            seriesId: 'weekly', recurrenceId: '2026-03-17T09:00:00-04:00', allDay: false, timeZone: 'America/Chicago',
        });
        expect(SCHEDULER_EVENT_ADAPTER.write(written, { seriesId: null, recurrenceId: null, timeZone: null }))
            .toEqual({ ...written, seriesId: undefined, recurrenceId: undefined, timeZone: undefined });

        const moved = lectureByCode('CS101-0316');
        expect(lectureAdapter.recurrence(moved)).toEqual({ exdates: [], rdates: [], seriesId: 'CS101', recurrenceId: Date.parse('2026-03-16T08:00:00Z') });
        expect(lectureAdapter.recurrence(lectureByCode('EX-CS101'))?.rrule).toBeUndefined();
    });

    it('UC-12: get reads mapped fields by their scheduler name and anything else as a property', () => {
        const shift = shiftById('w06-19-night');
        expect(['id', 'start', 'end', 'title', 'type', 'worker', 'building'].map(field => shiftAdapter.get(shift, field)))
            .toEqual(['w06-19-night', shiftAdapter.start(shift), shiftAdapter.end(shift), 'nurse · ward-b', 'shift', ['w06'], 'north']);
        expect(apptAdapter.title({ ...CLINIC_APPOINTMENTS[0] })).toBe('Dana Levi');
        expect(defineSchedulerAdapter<Shift>({ id: 'id', start: 'startsAt', end: 'endsAt' }).title(shift)).toBe('w06-19-night');
    });
});

describe('dimensionKeys', () => {
    it('T-5: one key or many always come back as an array; empty values mean unassigned', () => {
        type Booking = { id: string; at: number; to: number; room?: string | number | null; people: string[] };
        const adapter = defineSchedulerAdapter<Booking>({ id: 'id', start: 'at', end: 'to', dimensions: { room: 'room', person: 'people' } });
        const booking = (room: Booking['room'], people: string[] = []): Booking => ({ id: 'b', at: 0, to: 1, room, people });
        expect(dimensionKeys(booking('A'), 'room', adapter)).toEqual(['A']);
        expect(dimensionKeys(booking(7), 'room', adapter)).toEqual(['7']);
        expect(dimensionKeys(booking('A', ['ana', 'ben', 'ana', '']), 'person', adapter)).toEqual(['ana', 'ben']);
        for (const empty of [undefined, null, '']) expect(dimensionKeys(booking(empty), 'room', adapter)).toEqual([]);
        expect(dimensionKeys(booking('A'), 'building', adapter)).toEqual([]);
        expect(lectureAdapter.dimensionKeys(lectureByCode('CS102'), 'teacher')).toEqual(['t-cohen', 't-levi']);
    });

    it('T-5: keys are written back in the stored shape: numbers stay numbers, an unset value stays unset', () => {
        type Desk = { id: string; at: number; to: number; floor?: number; seats: number[] };
        const desks = defineSchedulerAdapter<Desk>({ id: 'id', start: 'at', end: 'to', dimensions: { floor: 'floor', seat: 'seats' } });
        const desk: Desk = { id: 'd', at: 0, to: 1, floor: 3, seats: [11, 12] };
        expect(desks.write(desk, { dimensions: { floor: ['4'], seat: ['12', '14'] } })).toEqual({ ...desk, floor: 4, seats: [12, 14] });
        const unset: Desk = { id: 'u', at: 0, to: 1, seats: [] };
        expect(desks.write(unset, { dimensions: { floor: [] } })).toEqual(unset);
    });
});

describe('adapter types', () => {
    it('T-20: accessors are checked against T and the developer\'s own type flows through', () => {
        expectTypeOf(shiftAdapter).toEqualTypeOf<SchedulerAdapter<Shift>>();
        expectTypeOf(shiftAdapter.write).returns.toEqualTypeOf<Shift>();
        expectTypeOf(lectureAdapter.create).returns.toEqualTypeOf<Lecture>();
        expectTypeOf<Parameters<NonNullable<typeof lectureAdapter.config.patch>>[0]>().toEqualTypeOf<Lecture>();
        // @ts-expect-error grade is optional, not a time value
        defineSchedulerAdapter<Shift>({ id: 'id', start: 'grade', end: 'endsAt' });
        // @ts-expect-error breakMin is a number, not a title
        defineSchedulerAdapter<Shift>({ id: 'id', start: 'startsAt', end: 'endsAt', title: 'breakMin' });
        // @ts-expect-error not a property of Shift
        defineSchedulerAdapter<Shift>({ id: 'id', start: 'startsAt', end: 'endsAt', dimensions: { worker: 'worker' } });
        expect(shiftAdapter.config.start).toBe('startsAt');
    });
});
