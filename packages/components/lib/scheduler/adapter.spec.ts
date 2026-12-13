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
        // The roster adapter with one field read through a function, the way a developer would write it.
        const roster = { ...shiftAdapter.config };
        const cases: [Partial<typeof roster>, string][] = [
            [{ end: shift => shift.endsAt }, '`end` is read with a function, so the scheduler cannot resize items'],
            [{ end: undefined, duration: shift => (Date.parse(shift.endsAt) - Date.parse(shift.startsAt)) / 60_000 }, '`duration` is read with a function, so the scheduler cannot resize items'],
            [{ allDay: shift => shift.breakMin === 0 }, '`allDay` is read with a function, so the scheduler cannot change all-day items'],
            [{ timeZone: () => ROSTER_ZONE }, '`timeZone` is read with a function, so the scheduler cannot change zones'],
            [{ id: shift => `${shift.workerId}-${shift.startsAt}` }, '`id` is read with a function, so the scheduler cannot copy items'],
            [{ dimensions: { worker: shift => shift.workerId, ward: 'wardId' } }, '`dimensions.worker` is read with a function, so the scheduler cannot reassign items'],
            [{ recurrence: { rrule: shift => (shift.role === 'nurse' ? 'FREQ=WEEKLY' : undefined) } }, '`recurrence.rrule` is read with a function, so the scheduler cannot edit series'],
        ];
        for (const [change, message] of cases) {
            expect(() => defineSchedulerAdapter<Shift>({ ...roster, ...change })).toThrow(`${message}; provide \`patch()\``);
        }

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
        // Moved to 09:00 in Berlin in the same write: written as Berlin's wall clock; with the zone removed, as the calendar's.
        const berlinNine = Date.parse('2026-03-02T08:00:00Z');
        const toBerlin = SCHEDULER_EVENT_ADAPTER.write(meeting, { timeZone: 'Europe/Berlin', start: berlinNine, end: berlinNine + HOUR }, 'Asia/Jerusalem');
        const unzoned = SCHEDULER_EVENT_ADAPTER.write(meeting, { timeZone: null, start: berlinNine, end: berlinNine + HOUR }, 'Asia/Jerusalem');
        expect([toBerlin.start, unzoned.start]).toEqual(['2026-03-02T09:00:00', '2026-03-02T10:00:00']);
        expect([SCHEDULER_EVENT_ADAPTER.start(toBerlin, 'Asia/Jerusalem'), SCHEDULER_EVENT_ADAPTER.start(unzoned, 'Asia/Jerusalem')]).toEqual([berlinNine, berlinNine]);
        // A zone change alone relabels the stored wall clock: the series keeps its text, so its rule's weekdays still match its start.
        const series: SchedulerEvent = { ...meeting, rrule: 'FREQ=WEEKLY;BYDAY=MO', exdates: ['2026-03-09T09:00:00'] };
        expect(SCHEDULER_EVENT_ADAPTER.write(series, { timeZone: 'Asia/Tokyo' }, 'Asia/Jerusalem')).toEqual({ ...series, timeZone: 'Asia/Tokyo' });
        // A time the write leaves alone is read in the new zone, so the duration handed to patch() matches the end left in place.
        const patches: SchedulerPatch<SchedulerEvent>[] = [];
        const spy = defineSchedulerAdapter<SchedulerEvent>({ ...SCHEDULER_EVENT_ADAPTER.config, patch: (event, patch) => (patches.push(patch), event) });
        spy.write(meeting, { timeZone: 'Europe/Berlin', start: berlinNine }, 'Asia/Jerusalem');
        expect(patches[0]).toMatchObject({ start: '2026-03-02T09:00:00', durationMinutes: 60 });
        expect(patches[0].end).toBeUndefined();
        const day: SchedulerEvent = { id: 'd', title: 'Offsite', start: '2026-03-02', end: '2026-03-03', timeZone: 'America/New_York' };
        expect(SCHEDULER_EVENT_ADAPTER.write(day, { start: SCHEDULER_EVENT_ADAPTER.start(day, 'Asia/Jerusalem') }, 'Asia/Jerusalem')).toEqual(day);
        expect(SCHEDULER_EVENT_ADAPTER.write(day, { timeZone: 'Asia/Tokyo' }, 'Asia/Jerusalem')).toEqual({ ...day, timeZone: 'Asia/Tokyo' });
        // Turned timed, a date-only item stores floating date-times (a date's timed form): a date cannot hold 09:00.
        const timed = SCHEDULER_EVENT_ADAPTER.write(day, { allDay: false, start, end: start + HOUR }, 'Asia/Jerusalem');
        expect([timed.start, timed.end, timed.allDay]).toEqual(['2026-03-02T09:00:00', '2026-03-02T10:00:00', false]);
        // Or made timed first, by the flag alone, and moved later: a timed item never stores a date.
        const untoggled = SCHEDULER_EVENT_ADAPTER.write(day, { allDay: false }, 'Asia/Jerusalem');
        expect(SCHEDULER_EVENT_ADAPTER.write(untoggled, { start, end: start + HOUR }, 'Asia/Jerusalem')).toMatchObject({ start: '2026-03-02T09:00:00', end: '2026-03-02T10:00:00' });
        // Turned all-day, a date-time keeps its form (a timestamp column): the allDay flag carries the kind.
        const newYorkMidnight = Date.parse('2026-03-02T05:00:00Z');
        expect(SCHEDULER_EVENT_ADAPTER.write(meeting, { allDay: true, start: newYorkMidnight, end: newYorkMidnight + 24 * HOUR }, 'Asia/Jerusalem'))
            .toEqual({ ...meeting, start: '2026-03-02T00:00:00', end: '2026-03-03T00:00:00', allDay: true });
        // An edit form re-sends the kind the item already has: its times keep their own form.
        expect(SCHEDULER_EVENT_ADAPTER.write(meeting, { allDay: false, start: start + HOUR }, 'Asia/Jerusalem').start).toBe('2026-03-02T10:00:00');
        // An override of an all-day series names its occurrence by a date, which holds no instant to carry to another zone.
        const dayOverride: SchedulerEvent = { ...day, seriesId: 'rota', recurrenceId: '2026-03-02' };
        expect(() => SCHEDULER_EVENT_ADAPTER.write(dayOverride, { timeZone: 'Asia/Tokyo' }, 'Asia/Jerusalem')).toThrow('A date-only recurrence id');
        expect(SCHEDULER_EVENT_ADAPTER.write(dayOverride, { timeZone: 'America/New_York', values: { title: 'Offsite day' } }, 'Asia/Jerusalem').title).toBe('Offsite day');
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

    it('T-3: end before start, or no end at all, reads as zero length and moves with no length stored; a string that is not ISO is refused', () => {
        const row = { ...CLINIC_APPOINTMENTS[0], end: CLINIC_APPOINTMENTS[0].start - HOUR };
        expect(apptAdapter.end(row)).toBe(row.start);
        type Milestone = { id: string; due: string };
        const milestones = defineSchedulerAdapter<Milestone>({ id: 'id', start: 'due' });
        expect(milestones.end({ id: 'm', due: '2026-03-02T09:00:00Z' })).toBe(Date.parse('2026-03-02T09:00:00Z'));
        const tuesday = Date.parse('2026-03-03T09:00:00Z');
        expect(milestones.write({ id: 'm', due: '2026-03-02T09:00:00Z' }, { start: tuesday, end: tuesday })).toEqual({ id: 'm', due: '2026-03-03T09:00:00Z' });
        expect(() => milestones.start({ id: 'm', due: 'next Tuesday' })).toThrow('Not an ISO 8601 date or date-time: "next Tuesday"');
        expect(() => milestones.write({ id: 'm', due: '02/03/2026' }, { start: 0 })).toThrow('Not an ISO 8601');
        expect(() => milestones.start({ id: 'm', due: '2026-03-02T09:00 CET' })).toThrow('Not an ISO 8601');
        // Well-formed but not a real date or time: refused, not rolled over into the next month.
        for (const due of ['2026-13-45T10:00:00Z', '2026-02-30', '2026-03-30T24:30:00+02:00']) {
            expect(() => milestones.start({ id: 'm', due })).toThrow(`Not an ISO 8601 date or date-time: "${due}"`);
        }
        // ISO's short offset form.
        expect(milestones.start({ id: 'm', due: '2026-03-02T09:00+01' })).toBe(Date.parse('2026-03-02T08:00:00Z'));
    });

    it('T-3: a stored duration is written back in minutes through its own property', () => {
        type Slot = { id: string; at: number; minutes: number };
        const slots = defineSchedulerAdapter<Slot>({ id: 'id', start: 'at', duration: 'minutes' });
        expect(slots.write({ id: 's', at: 0, minutes: 30 }, { start: HOUR, end: 3 * HOUR })).toEqual({ id: 's', at: HOUR, minutes: 120 });
        expect(slots.write({ id: 's', at: 0, minutes: 30 }, { end: HOUR })).toEqual({ id: 's', at: 0, minutes: 60 });
        // A start moved past the end stores a zero length, never a negative one.
        expect(slots.write({ id: 's', at: 0, minutes: 30 }, { start: HOUR })).toEqual({ id: 's', at: HOUR, minutes: 0 });
    });

    it.each([
        { timeShape: 'iso' as const, allDay: false, at: '2026-03-30T05:00:00Z', hours: 1, start: '2026-03-30T07:00:00+02:00', end: '2026-03-30T08:00:00+02:00' },
        { timeShape: 'iso-utc' as const, allDay: false, at: '2026-03-30T05:00:00Z', hours: 1, start: '2026-03-30T05:00:00Z', end: '2026-03-30T06:00:00Z' },
        { timeShape: 'iso' as const, allDay: true, at: '2026-03-29T22:00:00Z', hours: 24, start: '2026-03-30', end: '2026-03-31' },
        // 25 October is 25 hours long in Berlin: the default all-day end is the next midnight, not 24 hours on.
        { timeShape: 'iso' as const, allDay: true, at: '2026-10-24T22:00:00Z', hours: 25, start: '2026-10-25', end: '2026-10-26' },
        { timeShape: 'date' as const, allDay: false, at: '2026-03-30T05:00:00Z', hours: 1, start: new Date('2026-03-30T05:00:00Z'), end: new Date('2026-03-30T06:00:00Z') },
        { timeShape: 'epoch' as const, allDay: false, at: '2026-03-30T05:00:00Z', hours: 1, start: Date.parse('2026-03-30T05:00:00Z'), end: Date.parse('2026-03-30T06:00:00Z') },
        // Cairo's 24 April starts at 01:00 (midnight is skipped) and lasts 23 hours, to the next midnight.
        { timeShape: 'epoch' as const, allDay: true, at: '2026-04-23T22:00:00Z', hours: 23, start: Date.parse('2026-04-23T22:00:00Z'), end: Date.parse('2026-04-24T21:00:00Z'), zone: 'Africa/Cairo' },
    ])('UC-1: the default create writes every mapped property, times as $timeShape (all-day: $allDay, $start)', ({ timeShape, allDay, hours, start, end, zone = ROSTER_ZONE, ...row }) => {
        // A new item has no stored value to copy a shape from, so keys are written as strings.
        type Booking = { ref: string; from: TimeValue; to: TimeValue; whole?: boolean; tz?: string; kind?: string; rooms: string | string[]; desk?: string; rule?: string; note?: string };
        const bookings = defineSchedulerAdapter<Booking>({
            id: 'ref', start: 'from', end: 'to', allDay: 'whole', timeZone: 'tz', type: 'kind', timeShape,
            dimensions: { room: 'rooms', desk: 'desk' }, recurrence: { rrule: 'rule' },
        });
        const at = Date.parse(row.at);
        const created = bookings.create({
            id: 'b1', start: at, allDay, type: 'meeting', timeZone: zone, rrule: 'FREQ=DAILY',
            dimensions: { room: ['3', '4'], desk: ['d7'] }, values: { note: 'quarterly' },
        }, zone);
        expect(created).toEqual({
            ref: 'b1', from: start, to: end, whole: allDay || undefined,
            tz: zone, kind: 'meeting', rooms: ['3', '4'], desk: 'd7', rule: 'FREQ=DAILY', note: 'quarterly',
        });
        expect(bookings.end(created, zone) - bookings.start(created, zone)).toBe(hours * HOUR);
        // A generated id is a v4 UUID, also where `crypto.randomUUID` is missing (a plain-http page).
        const realCrypto = globalThis.crypto;
        vi.stubGlobal('crypto', { getRandomValues: <A extends Uint8Array>(bytes: A): A => realCrypto.getRandomValues(bytes) });
        expect(bookings.create({ start: at }).ref).toMatch(/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/);
        vi.unstubAllGlobals();
        // One key: a value, unless the dimension is declared a list.
        expect(bookings.create({ start: at, dimensions: { room: ['3'] } }).rooms).toBe('3');
        const listed = defineSchedulerAdapter<Booking>({ ...bookings.config, listDimensions: ['room'] });
        expect(listed.create({ start: at, dimensions: { room: ['3'] } }).rooms).toEqual(['3']);
        // Writing over a stored value that is not a list keeps every key: a listed dimension, or several keys, become a list.
        const unassigned = { ...created, rooms: null } as unknown as Booking;
        expect([
            listed.write(unassigned, { dimensions: { room: ['3'] } }).rooms,
            bookings.write(unassigned, { dimensions: { room: ['3', '4'] } }).rooms,
            bookings.write({ ...created, rooms: '3' }, { dimensions: { room: ['3', '5'] } }).rooms,
            bookings.write(unassigned, { dimensions: { room: ['3'] } }).rooms,
        ]).toEqual([['3'], ['3', '4'], ['3', '5'], '3']);
    });

    it('UC-2: creating, copying or writing a function-read field without its hook names the field', () => {
        const noCreate = defineSchedulerAdapter<Lecture>({ ...lectureAdapter.config, create: undefined });
        expect(() => noCreate.create({ start: 0 })).toThrow('`start` is read with a function, so the scheduler cannot create items; provide `create()`');
        // A new all-day item on an adapter that maps no all-day flag would silently become a timed one.
        expect(() => apptAdapter.create({ start: 0, allDay: true })).toThrow('`allDay` is not mapped by the adapter');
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
            ...event, exdates: ['2026-03-09T08:00:00-05:00', '2026-03-23T08:00:00-05:00'], rdates: ['2026-03-17T08:00:00-05:00'],
            seriesId: 'weekly', recurrenceId: '2026-03-17T08:00:00-05:00', allDay: false, timeZone: 'America/Chicago',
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
        // A floating time is read in the zone given, as start() reads it.
        const standup: SchedulerEvent = { id: 'standup', title: 'Stand-up', start: '2026-03-20T09:00:00', end: '2026-03-20T09:15:00' };
        expect(SCHEDULER_EVENT_ADAPTER.get(standup, 'start', ROSTER_ZONE)).toBe(Date.parse('2026-03-20T08:00:00Z'));
        expect(SCHEDULER_EVENT_ADAPTER.get(standup, 'end', ROSTER_ZONE)).toBe(Date.parse('2026-03-20T08:15:00Z'));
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
        // A key that is no number (copied from elsewhere) is written as it is, never as NaN.
        expect(desks.write(desk, { dimensions: { floor: ['roof'], seat: ['12', 'window'] } })).toEqual({ ...desk, floor: 'roof', seats: ['12', 'window'] });
        // So is a key a number would respell, and so read back as another key.
        expect(desks.write(desk, { dimensions: { floor: ['007'], seat: ['12', '0x10'] } })).toEqual({ ...desk, floor: '007', seats: ['12', '0x10'] });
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
