import { describe, expect, it } from 'vitest';
import { defineSchedulerAdapter } from './adapter';
import { findFreeSlots } from './free-slots';
import type { FindFreeSlotsOptions, FreeSlot } from './free-slots';
import { expandWindows } from './markings';
import type { Interval } from './markings';
import { toOccurrences } from './occurrences';
import type { SchedulerEvent } from './types';
import { zonedParts } from './zoned';
import { apptAdapter } from './__fixtures__/adapters';
import { CLINIC_APPOINTMENTS, CLINIC_HOURS, CLINIC_LUNCH, CLINIC_ZONE, DOCTORS, jerusalem } from './__fixtures__/clinic-appointments';

const pad = (value: number): string => String(value).padStart(2, '0');

/** `14:00 dr-a+dr-b`: a slot's local start and the keys free in it. */
const shown = (slots: readonly FreeSlot[], zone: string): string[] => slots.map(slot => {
    const { hour, minute } = zonedParts(slot.start, zone);
    return `${pad(hour)}:${pad(minute)} ${slot.keys.join('+')}`;
});

describe('findFreeSlots (T-26)', () => {
    // Three colleagues on Tuesday 8 December 2026: a daily stand-up, a design review, a client lunch, an interview.
    const BERLIN = 'Europe/Berlin';
    const at = (time: string): string => `2026-12-08T${time}:00+01:00`;
    type Meeting = SchedulerEvent & { people: string[] };
    const meeting = (id: string, from: string, to: string, people: string[], rrule?: string): Meeting => ({ id, title: id, start: at(from), end: at(to), rrule, people });
    const calendar = defineSchedulerAdapter<Meeting>({ id: 'id', start: 'start', end: 'end', title: 'title', recurrence: { rrule: 'rrule' }, dimensions: { attendee: 'people' } });
    const tuesday = { start: Date.parse(at('00:00')), end: Date.parse('2026-12-09T00:00:00+01:00') };
    const events = [
        { ...meeting('standup', '09:00', '09:15', ['ana', 'ben', 'cara'], 'FREQ=DAILY'), start: '2026-12-01T09:00:00+01:00', end: '2026-12-01T09:15:00+01:00' },
        meeting('design-review', '10:00', '11:30', ['ana', 'ben']),
        meeting('one-on-one', '11:30', '12:00', ['cara']),
        // A reminder takes no time.
        meeting('reminder', '12:30', '12:30', ['ana']),
        meeting('client-lunch', '13:00', '14:00', ['ben']),
        meeting('interview', '14:30', '16:00', ['cara']),
    ];
    // Office hours come from the host as a morning and an afternoon that touch at 12:30: a slot across 12:30 is inside them.
    const officeHours = (): Interval[] => [{ start: Date.parse(at('09:00')), end: Date.parse(at('12:30')) }, { start: Date.parse(at('12:30')), end: Date.parse(at('17:00')) }];
    const people: FindFreeSlotsOptions<Meeting> = {
        occurrences: toOccurrences(events, calendar, tuesday, BERLIN).occurrences,
        dimension: 'attendee', keys: ['ana', 'ben', 'cara'], duration: 60, range: tuesday, zone: BERLIN, windows: officeHours, mode: 'all',
    };

    it('all mode: the hours when every attendee is free, inside office hours', () => {
        // 12:00–13:00 sits between the one-on-one and the client lunch; 16:00–17:00 after the interview.
        expect(shown(findFreeSlots(people), BERLIN)).toEqual(['12:00 ana+ben+cara', '16:00 ana+ben+cara']);
        // Keys listed twice are one attendee; a step of 15 minutes finds 16:00 too, and nothing else fits.
        expect(shown(findFreeSlots({ ...people, keys: ['ana', 'ana', 'ben', 'cara'], step: 15 }), BERLIN)).toEqual(['12:00 ana+ben+cara', '16:00 ana+ben+cara']);
        // An attendee picker left empty asks for nobody: no slot is free.
        expect(findFreeSlots({ ...people, keys: [] })).toEqual([]);
        for (const bad of [{ step: 0 }, { step: 7.5 }, { duration: 0 }, { duration: Number.NaN }]) expect(() => findFreeSlots({ ...people, ...bad }), JSON.stringify(bad)).toThrow(RangeError);
    });

    it('any mode: a clinic offers each half hour some doctor is free, inside her hours and outside her lunch', () => {
        const monday = { start: jerusalem(7, 0), end: jerusalem(8, 0) };
        const slots = findFreeSlots({
            occurrences: toOccurrences(CLINIC_APPOINTMENTS, apptAdapter, monday, CLINIC_ZONE).occurrences,
            dimension: 'doctor', keys: DOCTORS, duration: 30, range: monday, zone: CLINIC_ZONE, mode: 'any',
            // Quiet hours only shade the afternoon, theatre prep blocks surgeries only, and a fire drill takes no time: none closes a slot.
            // Dr A's ward round, 09:50–11:30, covers her 10:00 follow-up.
            markings: [
                ...CLINIC_LUNCH,
                { id: 'ward-round', start: jerusalem(7, 9, 50), end: jerusalem(7, 11, 30), effect: 'block', dimension: 'doctor', keys: ['dr-a'] },
                { id: 'fire-drill', start: jerusalem(7, 14, 15), end: jerusalem(7, 14, 15), effect: 'block' },
                { id: 'quiet-hours', start: jerusalem(7, 14), end: jerusalem(7, 16), effect: 'shade' },
                { id: 'theatre-prep', start: jerusalem(7, 14), end: jerusalem(7, 16), effect: 'block', types: ['surgery'] },
            ],
            windows: (doctor, range) => {
                const { from, to } = CLINIC_HOURS[doctor];
                return expandWindows([{ start: jerusalem(6, from), end: jerusalem(6, to), rrule: 'FREQ=WEEKLY;BYDAY=SU,MO,TU,WE,TH', timeZone: CLINIC_ZONE }], range, CLINIC_ZONE);
            },
        });
        // Dr A: booked 09:00–09:40 and 12:15–12:45, the round until 11:30, lunch 12–13. Dr B: booked 13:00–13:45, lunch 16:00–16:30.
        expect(shown(slots, CLINIC_ZONE)).toEqual([
            '08:00 dr-a', '08:30 dr-a', '11:30 dr-a', '12:00 dr-b', '12:30 dr-b', '13:00 dr-a', '13:30 dr-a',
            '14:00 dr-a+dr-b', '14:30 dr-a+dr-b', '15:00 dr-a+dr-b', '15:30 dr-a+dr-b',
            '16:30 dr-b', '17:00 dr-b', '17:30 dr-b', '18:00 dr-b', '18:30 dr-b', '19:00 dr-b', '19:30 dr-b',
        ]);
    });

    it('slots start on the wall clock: none in the hour the clocks skip, both in the hour they repeat', () => {
        const night = (from: string, to: string): string[] =>
            findFreeSlots({ occurrences: [], dimension: 'attendee', keys: ['ana'], duration: 60, step: 60, range: { start: Date.parse(from), end: Date.parse(to) }, zone: BERLIN, mode: 'all' })
                .map(slot => new Date(slot.start).toISOString());
        // 29 March 2026: 02:00 becomes 03:00. 25 October 2026: 03:00 becomes 02:00, so 02:00 comes twice.
        expect(night('2026-03-29T01:00:00+01:00', '2026-03-29T05:00:00+02:00')).toEqual(['2026-03-29T00:00:00.000Z', '2026-03-29T01:00:00.000Z', '2026-03-29T02:00:00.000Z']);
        expect(night('2026-10-25T01:00:00+02:00', '2026-10-25T04:00:00+01:00')).toEqual(['2026-10-24T23:00:00.000Z', '2026-10-25T00:00:00.000Z', '2026-10-25T01:00:00.000Z', '2026-10-25T02:00:00.000Z']);
        // A step of 50 minutes on the day the clocks go back: 02:30 comes twice and the day still ends with 23:20.
        const fifty = shown(findFreeSlots({ occurrences: [], dimension: 'attendee', keys: ['ana'], duration: 50, step: 50, range: { start: Date.parse('2026-10-25T00:00:00+02:00'), end: Date.parse('2026-10-26T00:15:00+01:00') }, zone: BERLIN, mode: 'all' }), BERLIN);
        expect([fifty.length, fifty.filter(slot => slot.startsWith('02:30')).length, fifty.at(-1)]).toEqual([30, 2, '23:20 ana']);
        // The day after one that starts at 01:00 (Cairo, 24 April) steps again from its own 00:00.
        const cairo = findFreeSlots({ occurrences: [], dimension: 'attendee', keys: ['ana'], duration: 50, step: 50, range: { start: Date.parse('2026-04-24T22:00:00+03:00'), end: Date.parse('2026-04-25T03:00:00+03:00') }, zone: 'Africa/Cairo', mode: 'all' });
        expect(shown(cairo, 'Africa/Cairo')).toEqual(['22:30 ana', '23:20 ana', '00:00 ana', '00:50 ana', '01:40 ana']);
        // Also when the range ends before that day's 01:00.
        const beforeOne = findFreeSlots({ occurrences: [], dimension: 'attendee', keys: ['ana'], duration: 15, step: 15, range: { start: Date.parse('2026-04-24T23:00:00+03:00'), end: Date.parse('2026-04-25T00:30:00+03:00') }, zone: 'Africa/Cairo', mode: 'all' });
        expect(shown(beforeOne, 'Africa/Cairo')).toEqual(['23:00 ana', '23:15 ana', '23:30 ana', '23:45 ana', '00:00 ana', '00:15 ana']);
        // Lord Howe Island puts its clocks back half an hour at 02:00 on 5 April 2026 (01:30–02:00 comes twice): hourly slots stay on the hour after it.
        const lordHowe = findFreeSlots({ occurrences: [], dimension: 'attendee', keys: ['ana'], duration: 60, step: 60, range: { start: Date.parse('2026-04-05T00:00:00+11:00'), end: Date.parse('2026-04-05T05:00:00+10:30') }, zone: 'Australia/Lord_Howe', mode: 'all' });
        expect(shown(lordHowe, 'Australia/Lord_Howe')).toEqual(['00:00 ana', '01:00 ana', '02:00 ana', '03:00 ana', '04:00 ana']);
    });
});
