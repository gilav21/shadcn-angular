import { afterEach, describe, expect, it, vi } from 'vitest';
import { expandMarkings, expandWindows, markingApplies, markingsOn } from './markings';
import type { SchedulerMarking } from './markings';
import { toOccurrences } from './occurrences';
import { apptAdapter, shiftAdapter } from './__fixtures__/adapters';
import { CLINIC_APPOINTMENTS, CLINIC_LUNCH, CLINIC_ZONE, jerusalem } from './__fixtures__/clinic-appointments';
import { ROSTER_SHIFTS, ROSTER_VACATION, ROSTER_ZONE } from './__fixtures__/hospital-roster';
import { TIMETABLE_MARKINGS } from './__fixtures__/university-timetable';

const CLINIC_WEEK = { start: jerusalem(6, 0), end: jerusalem(13, 0) };
const ROSTER_RANGE = { start: Date.parse('2026-03-15T23:00:00Z'), end: Date.parse('2026-03-29T00:00:00Z') };

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('markings', () => {
    it('T-9: a recurring marking repeats in its own zone; an all-day marking covers the display zone\'s day', () => {
        const lunches = expandMarkings(CLINIC_LUNCH, CLINIC_WEEK, CLINIC_ZONE).filter(lunch => lunch.marking.id === 'lunch-dr-a');
        // Sunday to Thursday, 12:00–13:00 Jerusalem.
        expect(lunches.map(lunch => [lunch.start, lunch.end])).toEqual([6, 7, 8, 9, 10].map(day => [jerusalem(day, 12), jerusalem(day, 13)]));
        const [easter] = expandMarkings(TIMETABLE_MARKINGS, { start: Date.parse('2026-04-05T00:00:00Z'), end: Date.parse('2026-04-07T00:00:00Z') }, 'Europe/Berlin');
        expect(easter).toMatchObject({ start: Date.parse('2026-04-05T22:00:00Z'), end: Date.parse('2026-04-06T22:00:00Z') });
        expect(easter.marking.id).toBe('easter-monday');
        // A weekly all-day Sunday covers the whole local day, 23 hours on the spring-forward Sunday.
        const sundays: SchedulerMarking = { id: 'closed-sundays', start: '2026-03-22', end: '2026-03-23', allDay: true, rrule: 'FREQ=WEEKLY', effect: 'skip' };
        const lateMarch = { start: Date.parse('2026-03-22T00:00:00Z'), end: Date.parse('2026-03-31T00:00:00Z') };
        expect(expandMarkings([sundays], lateMarch, ROSTER_ZONE).map(sunday => [sunday.start, sunday.end].map(at => new Date(at).toISOString())))
            .toEqual([['2026-03-21T23:00:00.000Z', '2026-03-22T23:00:00.000Z'], ['2026-03-28T23:00:00.000Z', '2026-03-29T22:00:00.000Z']]);
        // One first set on that 23-hour Sunday covers the whole of a later Sunday, its last half hour included.
        const fromSpring: SchedulerMarking = { ...sundays, id: 'closed-from-spring', start: '2026-03-29', end: '2026-03-30' };
        const lastHalfHour = { start: Date.parse('2026-04-05T21:30:00Z'), end: Date.parse('2026-04-05T22:00:00Z') };
        expect(expandMarkings([fromSpring], lastHalfHour, ROSTER_ZONE).map(sunday => [sunday.start, sunday.end].map(at => new Date(at).toISOString())))
            .toEqual([['2026-04-04T22:00:00.000Z', '2026-04-05T22:00:00.000Z']]);

        // A New York lunch shown in Berlin keeps 12:00 New York across the US DST change on 8 March.
        const nyLunch: SchedulerMarking = { id: 'ny-lunch', start: '2026-03-02T12:00:00', end: '2026-03-02T13:00:00', timeZone: 'America/New_York', rrule: 'FREQ=WEEKLY', effect: 'block' };
        const march = { start: Date.parse('2026-03-01T00:00:00Z'), end: Date.parse('2026-03-17T00:00:00Z') };
        expect(expandMarkings([nyLunch], march, ROSTER_ZONE).map(lunch => new Date(lunch.start).toISOString()))
            .toEqual(['2026-03-02T17:00:00.000Z', '2026-03-09T16:00:00.000Z', '2026-03-16T16:00:00.000Z']);
    });

    it('T-9: a recurring marking cut by the occurrence cap says so in dev mode', () => {
        vi.stubGlobal('ngDevMode', true);
        const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const daily: SchedulerMarking = { id: 'daily-standup', start: '2026-01-01T09:00:00', end: '2026-01-01T09:15:00', rrule: 'FREQ=DAILY', effect: 'shade' };
        const twentyYears = { start: Date.parse('2026-01-01T00:00:00Z'), end: Date.parse('2046-01-01T00:00:00Z') };
        expect(expandMarkings([daily], twentyYears, ROSTER_ZONE).length).toBeLessThan(20 * 365);
        expect(error).toHaveBeenCalledWith(expect.stringContaining('"daily-standup"'));
    });

    it('T-9: block markings apply to the items they touch, limited by dimension keys and types; shade never blocks', () => {
        const markings = expandMarkings([...CLINIC_LUNCH, { id: 'exam-week', start: jerusalem(6, 0), end: jerusalem(13, 0), effect: 'shade' }], CLINIC_WEEK, CLINIC_ZONE);
        const { occurrences } = toOccurrences(CLINIC_APPOINTMENTS, apptAdapter, CLINIC_WEEK, CLINIC_ZONE);
        const blockedBy = (apptId: string): string[] => {
            const occurrence = occurrences.find(candidate => candidate.id === apptId);
            return occurrence ? markingsOn(occurrence, markings, 'block').map(marking => marking.marking.id) : ['missing'];
        };
        // appt-04 is at 12:15 in dr-a's lunch; appt-06 is dr-b's at 13:00, not in dr-a's lunch and not in her own (16:00).
        expect(blockedBy('appt-04')).toEqual(['lunch-dr-a']);
        expect(blockedBy('appt-06')).toEqual([]);
        // Touching is not overlapping: an appointment ending at 12:00 sharp is clear.
        const beforeLunch = { ...CLINIC_APPOINTMENTS[0], apptId: 'edge', start: jerusalem(7, 11, 30), end: jerusalem(7, 12) };
        const [edge] = toOccurrences([beforeLunch], apptAdapter, CLINIC_WEEK, CLINIC_ZONE).occurrences;
        expect(markingsOn(edge, markings, 'block')).toEqual([]);
        expect(markingsOn(edge, markings, 'shade').map(marking => marking.marking.id)).toEqual(['exam-week']);

        const followUpsOnly: SchedulerMarking = { id: 'no-follow-ups', start: jerusalem(7, 0), end: jerusalem(8, 0), effect: 'block', types: ['follow-up'] };
        const typed = expandMarkings([followUpsOnly], CLINIC_WEEK, CLINIC_ZONE);
        expect(occurrences.filter(occurrence => markingsOn(occurrence, typed, 'block').length > 0).map(occurrence => occurrence.id)).toEqual(['appt-03']);
        // An item without a type, or without the marking's dimension, is outside a scoped marking.
        expect(markingApplies(followUpsOnly, { type: undefined, dimensions: {} })).toBe(false);
        expect(markingApplies(ROSTER_VACATION, { type: 'shift', dimensions: { ward: ['ward-c'] } })).toBe(false);
        expect(markingApplies({ ...ROSTER_VACATION, keys: undefined }, { type: 'shift', dimensions: {} })).toBe(true);
        // Shared leave of two workers applies to either of them.
        const sharedLeave = { ...ROSTER_VACATION, keys: ['w09', 'w10'] };
        expect(['w09', 'w10', 'w11'].map(worker => markingApplies(sharedLeave, { type: 'shift', dimensions: { worker: [worker] } }))).toEqual([true, true, false]);
    });

    it('T-9: the roster vacation blocks only w09, only in week 2', () => {
        const vacation = expandMarkings([ROSTER_VACATION], ROSTER_RANGE, ROSTER_ZONE);
        const { occurrences } = toOccurrences(ROSTER_SHIFTS, shiftAdapter, ROSTER_RANGE, ROSTER_ZONE);
        const blocked = occurrences.filter(occurrence => markingsOn(occurrence, vacation, 'block').length > 0);
        expect(blocked.map(occurrence => occurrence.id)).toEqual(['w09-25-late']);
    });

    it('T-9: windows expand to sorted, merged intervals', () => {
        const weekdays = { start: jerusalem(6, 8), end: jerusalem(6, 16), rrule: 'FREQ=WEEKLY;BYDAY=SU,MO,TU,WE,TH', timeZone: CLINIC_ZONE };
        const late = { start: jerusalem(7, 15), end: jerusalem(7, 20) };
        expect(expandWindows([weekdays, late], { start: jerusalem(7, 0), end: jerusalem(8, 0) }, CLINIC_ZONE)).toEqual([{ start: jerusalem(7, 8), end: jerusalem(7, 20) }]);
        expect(expandWindows([], CLINIC_WEEK, CLINIC_ZONE)).toEqual([]);
        // Touching windows join; a window inside an earlier one does not shorten it.
        const morning = { start: jerusalem(7, 8), end: jerusalem(7, 12) };
        const afternoon = { start: jerusalem(7, 12), end: jerusalem(7, 16) };
        const meeting = { start: jerusalem(7, 9), end: jerusalem(7, 10) };
        expect(expandWindows([morning, meeting, afternoon], CLINIC_WEEK, CLINIC_ZONE)).toEqual([{ start: jerusalem(7, 8), end: jerusalem(7, 16) }]);
        expect(expandWindows([{ start: jerusalem(7, 8), end: jerusalem(7, 18) }, meeting], CLINIC_WEEK, CLINIC_ZONE)).toEqual([{ start: jerusalem(7, 8), end: jerusalem(7, 18) }]);
        // An end before the start is an empty window.
        expect(expandWindows([{ start: jerusalem(7, 12), end: jerusalem(7, 8) }], CLINIC_WEEK, CLINIC_ZONE)).toEqual([{ start: jerusalem(7, 12), end: jerusalem(7, 12) }]);
        // An EXDATE removes one day of a recurring window.
        const holiday = { ...weekdays, exdates: [jerusalem(8, 8)] };
        expect(expandWindows([holiday], { start: jerusalem(7, 0), end: jerusalem(10, 0) }, CLINIC_ZONE)).toEqual([7, 9].map(day => ({ start: jerusalem(day, 8), end: jerusalem(day, 16) })));
    });
});
