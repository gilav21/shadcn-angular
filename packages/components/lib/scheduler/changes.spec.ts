import { describe, expect, it } from 'vitest';
import { SCHEDULER_EVENT_ADAPTER, defineSchedulerAdapter } from './adapter';
import type { SchedulerAdapter, SchedulerWrite } from './adapter';
import { applySchedulerChange, copyRange, createChange, deleteChange, invertSchedulerChange, updateChange } from './changes';
import type { SchedulerChange, SchedulerScope } from './changes';
import { toOccurrences } from './occurrences';
import type { Occurrence } from './occurrences';
import type { SchedulerEvent } from './types';
import { fromZoned, zonedParts } from './zoned';
import { lectureAdapter, shiftAdapter } from './__fixtures__/adapters';
import { ROSTER_SHIFTS, ROSTER_ZONE } from './__fixtures__/hospital-roster';
import type { Shift } from './__fixtures__/hospital-roster';
import { TIMETABLE_LECTURES, TIMETABLE_ZONE, berlinDate } from './__fixtures__/university-timetable';
import type { Lecture } from './__fixtures__/university-timetable';

const SPRING = { start: Date.parse('2026-03-01T00:00:00+01:00'), end: Date.parse('2026-05-01T00:00:00+02:00') };
const HOUR = 3_600_000;
const JULY = { start: Date.parse('2026-07-01T00:00:00+02:00'), end: Date.parse('2026-07-10T00:00:00+02:00') };

const pad = (value: number): string => String(value).padStart(2, '0');

/** Where a course's classes fall in Berlin, with their room: `03-23 09:00 R1`. A split's second half has a new id, so classes are found by title. */
function classes(items: readonly Lecture[], course: string, range = SPRING): string[] {
    const title = TIMETABLE_LECTURES.find(lecture => lecture.code === course)?.title ?? course;
    return toOccurrences(items, lectureAdapter, range, TIMETABLE_ZONE).occurrences
        .filter(occurrence => lectureAdapter.title(occurrence.item).startsWith(title))
        .map(occurrence => {
            const { month, day, hour, minute } = zonedParts(occurrence.start, TIMETABLE_ZONE);
            return `${pad(month)}-${pad(day)} ${pad(hour)}:${pad(minute)} ${lectureAdapter.dimensionKeys(occurrence.item, 'room').join()}`;
        });
}

/** The occurrence of `course` that the rule generated at that Berlin wall time (or that an override replaced). */
function occurrenceOf(course: string, date: string, time: string, items: readonly Lecture[] = TIMETABLE_LECTURES): Occurrence<Lecture> {
    const at = berlinDate(date, time).getTime();
    const found = toOccurrences(items, lectureAdapter, SPRING, TIMETABLE_ZONE).occurrences
        .find(occurrence => (occurrence.seriesId ?? occurrence.id) === course && (occurrence.originalStart ?? occurrence.start) === at);
    if (!found) throw new Error(`no ${course} class at ${date} ${time}`);
    return found;
}

const byId = <T>(items: readonly T[], adapter: SchedulerAdapter<T>): Map<string, T> => new Map(items.map(item => [adapter.id(item), item]));

/** Applies the change, then its inverse: the timetable must come back item for item. */
function roundTrip(change: SchedulerChange<Lecture>): Lecture[] {
    const changed = applySchedulerChange(TIMETABLE_LECTURES, change, lectureAdapter);
    expect(byId(applySchedulerChange(changed, invertSchedulerChange(change), lectureAdapter), lectureAdapter)).toEqual(byId(TIMETABLE_LECTURES, lectureAdapter));
    return changed;
}

const later = (date: string, time: string, hours: number): { start: number; end: number } => {
    const start = berlinDate(date, time).getTime() + hours * HOUR;
    return { start, end: start + 90 * 60_000 };
};

// CS101 meets on Mondays at 09:00 in R1; its 16 March class moved to 13:00 (an override). CS102 skips 17 March (an EXDATE).
const CS101 = ['03-02 09:00 R1', '03-09 09:00 R1', '03-16 13:00 R1', '03-23 09:00 R1', '03-30 09:00 R1', '04-06 09:00 R1', '04-13 09:00 R1', '04-20 09:00 R1', '04-27 09:00 R1'];
const at = (time: string, dates: string[] = ['03-02', '03-09', '03-16', '03-23', '03-30', '04-06', '04-13', '04-20', '04-27'], room = 'R1'): string[] => dates.map(date => `${date} ${time} ${room}`);

describe('T-18: changes to the timetable apply, show in the occurrences, and invert', () => {
    it.each<{ name: string; course: string; date: string; time: string; scope: SchedulerScope; changes: () => object; expected: string[] }>([
        { name: 'this, generated: one class moves to 10:00 (a new override)', course: 'CS101', date: '2026-03-23', time: '09:00', scope: 'this', changes: () => later('2026-03-23', '09:00', 1), expected: CS101.map(c => (c.startsWith('03-23') ? '03-23 10:00 R1' : c)) },
        { name: 'this, override: the moved class moves again', course: 'CS101', date: '2026-03-16', time: '09:00', scope: 'this', changes: () => later('2026-03-16', '13:00', 1), expected: CS101.map(c => (c.startsWith('03-16') ? '03-16 14:00 R1' : c)) },
        {
            name: 'following, after the DST change: the classes from 13 April move to 10:00', course: 'CS101', date: '2026-04-13', time: '09:00', scope: 'following',
            changes: () => later('2026-04-13', '09:00', 1), expected: [...CS101.slice(0, 6), ...at('10:00', ['04-13', '04-20', '04-27'])],
        },
        {
            name: 'following, a new room only: the override keeps its own room and moves to the new series', course: 'CS101', date: '2026-03-09', time: '09:00', scope: 'following',
            changes: () => ({ dimensions: { room: ['R2'] } }), expected: ['03-02 09:00 R1', '03-09 09:00 R2', '03-16 13:00 R1', ...at('09:00', ['03-23', '03-30', '04-06', '04-13', '04-20', '04-27'], 'R2')],
        },
        {
            name: 'following, a time move before the override: the override is dropped with the old times', course: 'CS101', date: '2026-03-09', time: '09:00', scope: 'following',
            changes: () => later('2026-03-09', '09:00', 1), expected: ['03-02 09:00 R1', ...at('10:00', ['03-09', '03-16', '03-23', '03-30', '04-06', '04-13', '04-20', '04-27'])],
        },
        {
            name: 'following from the override, a new room: the override takes it too', course: 'CS101', date: '2026-03-16', time: '09:00', scope: 'following',
            changes: () => ({ dimensions: { room: ['R2'] } }), expected: ['03-02 09:00 R1', '03-09 09:00 R1', '03-16 13:00 R2', ...at('09:00', ['03-23', '03-30', '04-06', '04-13', '04-20', '04-27'], 'R2')],
        },
        { name: 'following, a new rule: two more classes from 30 March', course: 'CS101', date: '2026-03-30', time: '09:00', scope: 'following', changes: () => ({ rrule: 'FREQ=WEEKLY;BYDAY=MO;COUNT=2' }), expected: [...CS101.slice(0, 4), ...at('09:00', ['03-30', '04-06'])] },
        { name: 'all, a new rule: the override of a class the rule no longer makes goes too', course: 'CS101', date: '2026-03-02', time: '09:00', scope: 'all', changes: () => ({ rrule: 'FREQ=WEEKLY;BYDAY=MO;COUNT=2' }), expected: at('09:00', ['03-02', '03-09']) },
        { name: 'all: the course moves to 09:30 and the moved class is dropped', course: 'CS101', date: '2026-03-23', time: '09:00', scope: 'all', changes: () => ({ start: later('2026-03-23', '09:00', 0.5).start }), expected: at('09:30') },
        { name: 'following from the first class is all', course: 'CS101', date: '2026-03-02', time: '09:00', scope: 'following', changes: () => ({ dimensions: { room: ['R3'] } }), expected: [...at('09:00', ['03-02', '03-09'], 'R3'), '03-16 13:00 R1', ...at('09:00', ['03-23', '03-30', '04-06', '04-13', '04-20', '04-27'], 'R3')] },
    ])('update $scope — $name', ({ course, date, time, scope, changes, expected }) => {
        const change = updateChange(TIMETABLE_LECTURES, lectureAdapter, { occurrence: occurrenceOf(course, date, time), scope, changes: changes() }, TIMETABLE_ZONE);
        expect(change.kind).toBe('update');
        expect(classes(roundTrip(change), course)).toEqual(expected);
    });

    it('all, a resize only: every class runs to 11:00, and the moved class is dropped', () => {
        const change = updateChange(TIMETABLE_LECTURES, lectureAdapter, { occurrence: occurrenceOf('CS101', '2026-03-23', '09:00'), scope: 'all', changes: { end: berlinDate('2026-03-23', '11:00').getTime() } }, TIMETABLE_ZONE);
        const resized = roundTrip(change);
        expect(classes(resized, 'CS101')).toEqual(at('09:00'));
        const lengths = toOccurrences(resized, lectureAdapter, SPRING, TIMETABLE_ZONE).occurrences.filter(o => o.seriesId === 'CS101').map(o => (o.end - o.start) / 60_000);
        expect(new Set(lengths)).toEqual(new Set([120]));
    });

    it('this, on a generated class: a plain override is stored, with no rule, naming its series and the start it replaces', () => {
        const change = updateChange(TIMETABLE_LECTURES, lectureAdapter, { occurrence: occurrenceOf('CS101', '2026-03-23', '09:00'), changes: later('2026-03-23', '09:00', 1) }, TIMETABLE_ZONE);
        expect(change.before).toEqual([]);
        const [override] = change.after;
        expect(override).toMatchObject({ title: 'Introduction to Programming', rule: '', exdates: [], series: 'CS101', replaces: berlinDate('2026-03-23', '09:00'), slot: { begin: berlinDate('2026-03-23', '10:00'), minutes: 90 } });
        expect(override.code).not.toBe('CS101');
    });

    it('all, dragged across the DST change to another weekday: the course keeps its wall time on the new day, and its cancelled date moves with it', () => {
        // Tuesday 24 March 10:00 (winter time) to Sunday 5 April 10:00 (summer time); CS102 skips 17 March, which becomes Sunday 29 March, the DST day.
        const change = updateChange(TIMETABLE_LECTURES, lectureAdapter, { occurrence: occurrenceOf('CS102', '2026-03-24', '10:00'), scope: 'all', changes: later('2026-04-05', '10:00', 0) }, TIMETABLE_ZONE);
        expect(classes(roundTrip(change), 'CS102')).toEqual(at('10:00', ['03-15', '03-22', '04-05', '04-12', '04-19', '04-26'], 'R2'));
        // The same drag from an edit form that sends back the stored rule (in another spelling: part order, a repeated day, the default WKST) and cancelled date: both still move with it.
        const cs102 = TIMETABLE_LECTURES.find(lecture => lecture.code === 'CS102');
        const stored = cs102 && lectureAdapter.recurrence(cs102, TIMETABLE_ZONE);
        const resent = updateChange(TIMETABLE_LECTURES, lectureAdapter, { occurrence: occurrenceOf('CS102', '2026-03-24', '10:00'), scope: 'all', changes: { ...later('2026-04-05', '10:00', 0), rrule: `WKST=MO;${stored?.rrule?.replace('BYDAY=TU', 'BYDAY=TU,TU').split(';').reverse().join(';') ?? ''}`, exdates: stored?.exdates } }, TIMETABLE_ZONE);
        expect(classes(roundTrip(resent), 'CS102')).toEqual(at('10:00', ['03-15', '03-22', '04-05', '04-12', '04-19', '04-26'], 'R2'));
    });

    it('an override of its own length: the series keeps its length when the override is edited for all, or moved from there on', () => {
        const items = TIMETABLE_LECTURES.map(lecture => (lecture.series === 'CS101' ? { ...lecture, slot: { ...lecture.slot, minutes: 180 } } : lecture));
        const lengths = (changed: Lecture[]): number[] => [...new Set(toOccurrences(changed, lectureAdapter, SPRING, TIMETABLE_ZONE).occurrences
            .filter(o => lectureAdapter.title(o.item).startsWith('Introduction')).map(o => (o.end - o.start) / 60_000))];
        const override = occurrenceOf('CS101', '2026-03-16', '09:00', items);
        const renamed = applySchedulerChange(items, updateChange(items, lectureAdapter, { occurrence: override, scope: 'all', changes: { values: { title: 'Introduction to Programming (I)' } } }, TIMETABLE_ZONE), lectureAdapter);
        expect(lengths(renamed).sort((a, b) => a - b)).toEqual([90, 180]);
        // The same edit from a form that sends back the series' rule and dates as stored: the override is kept.
        const master = items.find(lecture => lecture.code === 'CS101');
        const stored = master && lectureAdapter.recurrence(master, TIMETABLE_ZONE);
        const resent = applySchedulerChange(items, updateChange(items, lectureAdapter, { occurrence: override, scope: 'all', changes: { values: { title: 'Introduction to Programming (I)' }, rrule: stored?.rrule, exdates: stored?.exdates } }, TIMETABLE_ZONE), lectureAdapter);
        expect(lengths(resent).sort((a, b) => a - b)).toEqual([90, 180]);
        // "Does not repeat" chosen from the override, for all: the series stops repeating, as it would from any occurrence.
        const stopped = applySchedulerChange(items, updateChange(items, lectureAdapter, { occurrence: override, scope: 'all', changes: { rrule: null } }, TIMETABLE_ZONE), lectureAdapter);
        expect(classes(stopped, 'CS101')).toEqual(at('09:00', ['03-02']));
        // The edit shows on the override it was made from as well.
        expect(new Set(toOccurrences(renamed, lectureAdapter, SPRING, TIMETABLE_ZONE).occurrences.filter(o => o.seriesId === 'CS101').map(o => lectureAdapter.title(o.item)))).toEqual(new Set(['Introduction to Programming (I)']));
        const hourLater = { start: override.start + HOUR, end: override.end + HOUR };
        const moved = applySchedulerChange(items, updateChange(items, lectureAdapter, { occurrence: override, scope: 'following', changes: hourLater }, TIMETABLE_ZONE), lectureAdapter);
        expect(lengths(moved)).toEqual([90]);
        expect(classes(moved, 'CS101')).toEqual([...at('09:00', ['03-02', '03-09']), ...at('10:00', ['03-16', '03-23', '03-30', '04-06', '04-13', '04-20', '04-27'])]);
    });

    const seminar = (rrule: string): SchedulerEvent => ({
        id: 'seminar', seriesId: 'seminar', title: 'Seminar', start: '2026-03-02T09:00:00+01:00', end: '2026-03-02T10:00:00+01:00', timeZone: TIMETABLE_ZONE, rrule, exdates: [], rdates: [],
    });
    const seminarDays = (events: SchedulerEvent[]): string[] => toOccurrences(events, SCHEDULER_EVENT_ADAPTER, SPRING, TIMETABLE_ZONE).occurrences.map(o => {
        const { month, day, hour } = zonedParts(o.start, TIMETABLE_ZONE);
        return `${pad(month)}-${pad(day)} ${pad(hour)}`;
    });

    it.each([
        { until: 'a UTC time', rrule: 'FREQ=WEEKLY;BYDAY=MO;UNTIL=20260330T070000Z' },
        { until: 'a date', rrule: 'FREQ=WEEKLY;BYDAY=MO;UNTIL=20260330' },
        { until: 'a local time', rrule: 'FREQ=WEEKLY;BYDAY=MO;UNTIL=20260330T090000' },
    ])('all, an ICS series ending with UNTIL as $until: moved a day and two hours later, its last class still counts', ({ rrule }) => {
        const events = [seminar(rrule)];
        const [first] = toOccurrences(events, SCHEDULER_EVENT_ADAPTER, SPRING, TIMETABLE_ZONE).occurrences;
        const change = updateChange(events, SCHEDULER_EVENT_ADAPTER, { occurrence: first, scope: 'all', changes: { start: first.start + 26 * HOUR } }, TIMETABLE_ZONE);
        expect(seminarDays(applySchedulerChange(events, change, SCHEDULER_EVENT_ADAPTER))).toEqual(['03-03 11', '03-10 11', '03-17 11', '03-24 11', '03-31 11']);
    });

    it('following, on a series that names itself (an ICS UID): the new half gets its own series id, so none of its classes vanish', () => {
        const events = [seminar('FREQ=WEEKLY;BYDAY=MO;UNTIL=20260330T070000Z')];
        const third = toOccurrences(events, SCHEDULER_EVENT_ADAPTER, SPRING, TIMETABLE_ZONE).occurrences[2];
        const change = updateChange(events, SCHEDULER_EVENT_ADAPTER, { occurrence: third, scope: 'following', changes: { start: third.start + HOUR } }, TIMETABLE_ZONE);
        expect(seminarDays(applySchedulerChange(events, change, SCHEDULER_EVENT_ADAPTER))).toEqual(['03-02 09', '03-09 09', '03-16 10', '03-23 10', '03-30 10']);
    });

    it.each<{ name: string; rrule: string; start: string; days: number; newRule?: string; expected: string[] | 'refused' }>([
        { name: 'the 15th of each month, a day later: the 16th', rrule: 'FREQ=MONTHLY;BYMONTHDAY=15;COUNT=2', start: '2026-03-15', days: 1, expected: ['03-16 09', '04-16 09'] },
        { name: 'the 15th, two weeks later: the 29th skips February', rrule: 'FREQ=MONTHLY;BYMONTHDAY=15', start: '2026-03-15', days: 14, expected: 'refused' },
        { name: 'the second Monday, a day later: not always the second Tuesday', rrule: 'FREQ=MONTHLY;BYDAY=2MO', start: '2026-03-09', days: 1, expected: 'refused' },
        { name: 'the second Monday, a day later with a rule saying so: the rule written with the edit wins', rrule: 'FREQ=MONTHLY;BYDAY=2MO', start: '2026-03-09', days: 1, newRule: 'FREQ=MONTHLY;BYDAY=2TU', expected: ['03-10 09', '04-14 09'] },
        { name: 'monthly from the 30th, a day later: the 31st skips short months', rrule: 'FREQ=MONTHLY', start: '2026-03-30', days: 1, expected: 'refused' },
        { name: 'the last day of the month, a day later: no month day says "the day after the last"', rrule: 'FREQ=MONTHLY;BYMONTHDAY=-1', start: '2026-03-31', days: 1, expected: 'refused' },
        { name: 'yearly from 28 February, a day later: 29 February in leap years', rrule: 'FREQ=YEARLY', start: '2027-02-28', days: 1, expected: 'refused' },
    ])('all, a monthly or yearly series moved to another day — $name', ({ rrule, start, days, newRule, expected }) => {
        const event = { ...seminar(rrule), start: `${start}T09:00:00+01:00`, end: `${start}T10:00:00+01:00` };
        const from = Date.parse(event.start);
        const [first] = toOccurrences([event], SCHEDULER_EVENT_ADAPTER, { start: from, end: from + HOUR }, TIMETABLE_ZONE).occurrences;
        const move = (): SchedulerChange<SchedulerEvent> => updateChange([event], SCHEDULER_EVENT_ADAPTER, { occurrence: first, scope: 'all', changes: { start: first.start + days * 24 * HOUR, ...(newRule ? { rrule: newRule } : {}) } }, TIMETABLE_ZONE);
        if (expected === 'refused') expect(move).toThrow(/would change which dates its rule falls on/);
        else expect(seminarDays(applySchedulerChange([event], move(), SCHEDULER_EVENT_ADAPTER))).toEqual(expected);
    });

    it.each<{ name: string; date: string; time: string; scope: SchedulerScope; expected: string[] }>([
        { name: 'this, generated: an EXDATE', date: '2026-03-23', time: '09:00', scope: 'this', expected: CS101.filter(c => !c.startsWith('03-23')) },
        { name: 'this, override: the moved class goes and is not regenerated', date: '2026-03-16', time: '09:00', scope: 'this', expected: CS101.filter(c => !c.startsWith('03-16')) },
        { name: 'following: the course ends before 13 April', date: '2026-04-13', time: '09:00', scope: 'following', expected: CS101.slice(0, 6) },
        { name: 'following, before the override: it goes too', date: '2026-03-09', time: '09:00', scope: 'following', expected: CS101.slice(0, 1) },
        { name: 'all: the course and its override go', date: '2026-03-23', time: '09:00', scope: 'all', expected: [] },
    ])('delete $scope — $name', ({ date, time, scope, expected }) => {
        const change = deleteChange(TIMETABLE_LECTURES, lectureAdapter, { occurrence: occurrenceOf('CS101', date, time), scope }, TIMETABLE_ZONE);
        expect(change.kind).toBe('delete');
        expect(classes(roundTrip(change), 'CS101')).toEqual(expected);
    });

    it('a single item (an exam) is rewritten or removed whatever the scope; a new one is created', () => {
        const july = { start: Date.parse('2026-07-01T00:00:00+02:00'), end: Date.parse('2026-07-10T00:00:00+02:00') };
        const exam = toOccurrences(TIMETABLE_LECTURES, lectureAdapter, july, TIMETABLE_ZONE).occurrences.find(occurrence => occurrence.id === 'EX-CS101');
        if (!exam) throw new Error('no exam');
        const moved = updateChange(TIMETABLE_LECTURES, lectureAdapter, { occurrence: exam, scope: 'all', changes: later('2026-07-06', '09:00', 1) }, TIMETABLE_ZONE);
        expect(moved.scope).toBeUndefined();
        const movedItems = roundTrip(moved);
        expect(classes(movedItems, 'EX-CS101', july)).toEqual(['07-06 10:00 R1']);
        // An updated item keeps its place in the array.
        expect(movedItems.map(lecture => lecture.code)).toEqual(TIMETABLE_LECTURES.map(lecture => lecture.code));
        expect(classes(roundTrip(deleteChange(TIMETABLE_LECTURES, lectureAdapter, { occurrence: exam }, TIMETABLE_ZONE)), 'EX-CS101', july)).toEqual([]);
        const resit = lectureAdapter.create({ start: berlinDate('2026-07-09', '09:00').getTime(), end: berlinDate('2026-07-09', '11:00').getTime(), values: { code: 'EX-CS101-R', title: 'Resit EX-CS101', kind: 'exam' } }, TIMETABLE_ZONE);
        const created = createChange(resit);
        // An undo carries no overrides: they were given for the change, not for its reversal.
        const override = { instanceId: 'lockPast|0|EX-CS101-R', rule: 'lockPast', reason: 'resit agreed' };
        expect(invertSchedulerChange({ ...created, meta: { overrides: [override] } })).toStrictEqual({ kind: 'delete', scope: undefined, occurrenceKey: undefined, before: [resit], after: [] });
        expect(classes(roundTrip(created), 'Resit', july)).toEqual(['07-09 09:00 ']);
        // An edit form re-sends a single item's zone (the calendar's, for an unzoned one) and kind: nothing is pinned or written.
        const call: SchedulerEvent = { id: 'call', title: 'Call', start: '2026-07-06T09:00:00', end: '2026-07-06T09:30:00' };
        const [callOccurrence] = toOccurrences([call], SCHEDULER_EVENT_ADAPTER, july, TIMETABLE_ZONE).occurrences;
        expect(updateChange([call], SCHEDULER_EVENT_ADAPTER, { occurrence: callOccurrence, changes: { timeZone: TIMETABLE_ZONE, allDay: false, values: { title: 'Call back' } } }, TIMETABLE_ZONE).after)
            .toEqual([{ ...call, title: 'Call back' }]);
    });

    it('an adapter that stores RDATEs keeps each on its half of a split', () => {
        const standup: SchedulerEvent = {
            id: 'standup', title: 'Standup', start: '2026-03-02T09:00:00+01:00', end: '2026-03-02T09:15:00+01:00', timeZone: TIMETABLE_ZONE,
            rrule: 'FREQ=WEEKLY;BYDAY=MO;COUNT=6', rdates: ['2026-03-04T09:00:00+01:00', '2026-03-25T09:00:00+01:00'], exdates: [],
        };
        const [, , third] = toOccurrences([standup], SCHEDULER_EVENT_ADAPTER, SPRING, TIMETABLE_ZONE).occurrences;
        const change = deleteChange([standup], SCHEDULER_EVENT_ADAPTER, { occurrence: third, scope: 'following' }, TIMETABLE_ZONE);
        const [ended] = applySchedulerChange([standup], change, SCHEDULER_EVENT_ADAPTER);
        // The third occurrence is Monday 9 March: one Monday and the 4 March RDATE stay; the 25 March RDATE goes.
        expect([ended.rrule, ended.rdates]).toEqual(['FREQ=WEEKLY;COUNT=1;BYDAY=MO', ['2026-03-04T09:00:00+01:00']]);
        // Moved from the 25 March RDATE, after the rule's last Monday: the following half has no rule, and its RDATEs move with it.
        const twoMondays = { ...standup, rrule: 'FREQ=WEEKLY;BYDAY=MO;COUNT=2', rdates: ['2026-03-25T09:00:00+01:00', '2026-04-01T09:00:00+02:00'] };
        const [, , march25] = toOccurrences([twoMondays], SCHEDULER_EVENT_ADAPTER, SPRING, TIMETABLE_ZONE).occurrences;
        const moved = updateChange([twoMondays], SCHEDULER_EVENT_ADAPTER, { occurrence: march25, scope: 'following', changes: { start: march25.start + HOUR } }, TIMETABLE_ZONE);
        const starts = toOccurrences(applySchedulerChange([twoMondays], moved, SCHEDULER_EVENT_ADAPTER), SCHEDULER_EVENT_ADAPTER, SPRING, TIMETABLE_ZONE).occurrences
            .map(o => zonedParts(o.start, TIMETABLE_ZONE)).map(({ month, day, hour }) => `${pad(month)}-${pad(day)} ${pad(hour)}`);
        expect(starts).toEqual(['03-02 09', '03-09 09', '03-25 10', '04-01 10']);
    });

    it('a new zone is refused for a whole series or its following occurrences; an override takes one and still replaces its occurrence', () => {
        const standup: SchedulerEvent = {
            id: 'standup', seriesId: 'standup', title: 'Standup', start: '2026-03-02T09:00:00', end: '2026-03-02T09:15:00', timeZone: TIMETABLE_ZONE,
            rrule: 'FREQ=DAILY;COUNT=5', exdates: ['2026-03-04T09:00:00'],
        };
        const occurrences = (items: SchedulerEvent[]): Occurrence<SchedulerEvent>[] => toOccurrences(items, SCHEDULER_EVENT_ADAPTER, SPRING, TIMETABLE_ZONE).occurrences;
        const [, , march5] = occurrences([standup]);
        for (const scope of ['all', 'following'] as const) {
            const refused = (changes: SchedulerWrite<SchedulerEvent>): (() => unknown) => () => updateChange([standup], SCHEDULER_EVENT_ADAPTER, { occurrence: march5, scope, changes }, TIMETABLE_ZONE);
            expect(refused({ timeZone: 'America/New_York' })).toThrow('Changing the time zone of a whole series');
            // Clearing the zone floats the series even where the calendar shows the same zone.
            expect(refused({ timeZone: null })).toThrow('Changing the time zone of a whole series');
            expect(refused({ allDay: true })).toThrow('Turning a whole series');
        }
        // An edit form re-sends what the series already stores: that is no change.
        expect(updateChange([standup], SCHEDULER_EVENT_ADAPTER, { occurrence: march5, scope: 'all', changes: { timeZone: TIMETABLE_ZONE, allDay: false, values: { title: 'Daily' } } }, TIMETABLE_ZONE).after)
            .toEqual([{ ...standup, title: 'Daily' }]);
        const unzoned: SchedulerEvent = { ...standup, timeZone: undefined };
        const [, , unzonedMarch5] = occurrences([unzoned]);
        expect(updateChange([unzoned], SCHEDULER_EVENT_ADAPTER, { occurrence: unzonedMarch5, scope: 'all', changes: { timeZone: null, values: { title: 'Daily' } } }, TIMETABLE_ZONE).after)
            .toEqual([{ ...unzoned, title: 'Daily' }]);
        // Or the zone it is shown in, which an unzoned series is read in already.
        expect(updateChange([unzoned], SCHEDULER_EVENT_ADAPTER, { occurrence: unzonedMarch5, scope: 'all', changes: { timeZone: TIMETABLE_ZONE, values: { title: 'Daily' } } }, TIMETABLE_ZONE).after)
            .toEqual([{ ...unzoned, title: 'Daily' }]);
        // One occurrence made all-day: its recurrence id keeps the series' form, so it still replaces 5 March.
        const [allDayOverride] = updateChange([standup], SCHEDULER_EVENT_ADAPTER, { occurrence: march5, changes: { allDay: true, start: berlinDate('2026-03-05', '00:00').getTime() } }, TIMETABLE_ZONE).after;
        expect([allDayOverride.recurrenceId, allDayOverride.start, allDayOverride.end]).toEqual(['2026-03-05T09:00:00', '2026-03-05T00:00:00', '2026-03-06T00:00:00']);
        expect(occurrences([standup, allDayOverride]).map(o => `${zonedParts(o.start, TIMETABLE_ZONE).day}${o.allDay ? ' all day' : ''}`)).toEqual(['2', '3', '5 all day', '6']);
        // An all-day series' date names its occurrence only in the series' zone: one occurrence cannot move to another.
        const rota: SchedulerEvent = { id: 'rota', seriesId: 'rota', title: 'On call', start: '2026-03-02', end: '2026-03-03', allDay: true, timeZone: TIMETABLE_ZONE, rrule: 'FREQ=DAILY;COUNT=3' };
        const [, rotaTuesday] = occurrences([rota]);
        expect(() => updateChange([rota], SCHEDULER_EVENT_ADAPTER, { occurrence: rotaTuesday, changes: { timeZone: 'Asia/Tokyo' } }, TIMETABLE_ZONE)).toThrow('An occurrence of an all-day or unzoned series keeps');
        // Made timed, that occurrence stores date-times, but its recurrence id stays a date, as the series' start is.
        const [briefing] = updateChange([rota], SCHEDULER_EVENT_ADAPTER, { occurrence: rotaTuesday, changes: { allDay: false, start: berlinDate('2026-03-03', '09:00').getTime() } }, TIMETABLE_ZONE).after;
        expect([briefing.recurrenceId, briefing.start]).toEqual(['2026-03-03', '2026-03-03T09:00:00']);
        // Its edit form re-sends the override's own kind when renaming every occurrence: no change, so not refused.
        const withBriefing = [rota, briefing];
        const briefingOccurrence = occurrences(withBriefing).find(o => o.isOverride);
        if (!briefingOccurrence) throw new Error('no briefing');
        expect(updateChange(withBriefing, SCHEDULER_EVENT_ADAPTER, { occurrence: briefingOccurrence, scope: 'all', changes: { allDay: false, values: { title: 'Duty' } } }, TIMETABLE_ZONE).after
            .map(item => [item.title, item.allDay])).toContainEqual(['Duty', true]);
        // Dragged to 23:30 for all, its end past midnight: the rota's days neither move nor grow, so it is written as it was and the briefing stays its override, moved.
        const lateShift = 14.5 * HOUR;
        const briefingLater = updateChange(withBriefing, SCHEDULER_EVENT_ADAPTER, { occurrence: briefingOccurrence, scope: 'all', changes: { start: briefingOccurrence.start + lateShift, end: briefingOccurrence.end + lateShift } }, TIMETABLE_ZONE).after;
        expect(briefingLater.map(item => [item.id, item.start, item.end])).toEqual([['rota', '2026-03-02', '2026-03-03'], [briefing.id, '2026-03-03T23:30:00', '2026-03-04T00:30:00']]);
        // Its date cancelled for all, or from there on: the briefing goes with it, or it would still show the date.
        const cancelled = SCHEDULER_EVENT_ADAPTER.recurrence(briefing, TIMETABLE_ZONE)?.recurrenceId ?? Number.NaN;
        for (const scope of ['all', 'following'] as const) {
            const withoutTuesday = applySchedulerChange(withBriefing, updateChange(withBriefing, SCHEDULER_EVENT_ADAPTER, { occurrence: briefingOccurrence, scope, changes: { exdates: [cancelled] } }, TIMETABLE_ZONE), SCHEDULER_EVENT_ADAPTER);
            expect(occurrences(withoutTuesday).map(o => zonedParts(o.start, TIMETABLE_ZONE).day)).toEqual([2, 4]);
        }
        // An extra date after the rule has ended, renamed alone and then from there on: it still shows once.
        const extraDay: SchedulerEvent = { ...rota, rdates: ['2026-03-12'] };
        const twelfth = occurrences([extraDay])[3];
        const audited = applySchedulerChange([extraDay], updateChange([extraDay], SCHEDULER_EVENT_ADAPTER, { occurrence: twelfth, changes: { values: { title: 'Audit' } } }, TIMETABLE_ZONE), SCHEDULER_EVENT_ADAPTER);
        const audit = occurrences(audited).find(o => o.isOverride);
        if (!audit) throw new Error('no audit');
        const renamedOn = applySchedulerChange(audited, updateChange(audited, SCHEDULER_EVENT_ADAPTER, { occurrence: audit, scope: 'following', changes: { values: { title: 'Final audit' } } }, TIMETABLE_ZONE), SCHEDULER_EVENT_ADAPTER);
        expect(occurrences(renamedOn).map(o => `${zonedParts(o.start, TIMETABLE_ZONE).day} ${o.item.title}`)).toEqual(['2 On call', '3 On call', '4 On call', '12 Final audit']);
        // A rule is the series': changed for one occurrence it is refused, not dropped; re-sent as stored it is no change.
        expect(() => updateChange([rota], SCHEDULER_EVENT_ADAPTER, { occurrence: rotaTuesday, changes: { rrule: 'FREQ=WEEKLY;COUNT=3' } }, TIMETABLE_ZONE)).toThrow('A repeat rule and its dates belong to the whole series');
        expect(updateChange([rota], SCHEDULER_EVENT_ADAPTER, { occurrence: rotaTuesday, changes: { rrule: rota.rrule, values: { title: 'Duty' } } }, TIMETABLE_ZONE).after.map(item => item.title)).toEqual(['Duty']);
        // "Does not repeat" for all, from a form that re-sends the extra dates: those go too, or they would still repeat it.
        const withExtra: SchedulerEvent = { ...rota, rdates: ['2026-03-10'] };
        const extra = SCHEDULER_EVENT_ADAPTER.recurrence(withExtra, TIMETABLE_ZONE)?.rdates;
        const once = applySchedulerChange([withExtra], updateChange([withExtra], SCHEDULER_EVENT_ADAPTER, { occurrence: occurrences([withExtra])[1], scope: 'all', changes: { rrule: null, rdates: extra } }, TIMETABLE_ZONE), SCHEDULER_EVENT_ADAPTER);
        expect(occurrences(once).map(o => zonedParts(o.start, TIMETABLE_ZONE).day)).toEqual([2]);
        // An unzoned series' recurrence ids are floating times, so its occurrences keep its zone too.
        expect(() => updateChange([unzoned], SCHEDULER_EVENT_ADAPTER, { occurrence: unzonedMarch5, changes: { timeZone: 'America/New_York' } }, TIMETABLE_ZONE)).toThrow('An occurrence of an all-day or unzoned series keeps');
        // And one of a zoned series keeps a zone: with none, its floating recurrence id would follow the calendar's.
        expect(() => updateChange([standup], SCHEDULER_EVENT_ADAPTER, { occurrence: march5, changes: { timeZone: null } }, TIMETABLE_ZONE)).toThrow('one of a zoned series keeps a zone');
        const renamed = applySchedulerChange([standup], updateChange([standup], SCHEDULER_EVENT_ADAPTER, { occurrence: march5, changes: { values: { title: 'Planning' } } }, TIMETABLE_ZONE), SCHEDULER_EVENT_ADAPTER);
        const override = occurrences(renamed).find(o => o.isOverride);
        if (!override) throw new Error('no override');
        const rezoned = applySchedulerChange(renamed, updateChange(renamed, SCHEDULER_EVENT_ADAPTER, { occurrence: override, changes: { timeZone: 'America/New_York' } }, TIMETABLE_ZONE), SCHEDULER_EVENT_ADAPTER);
        // 09:00 in Berlin is 08:00 UTC; the override, at 09:00 in New York, is 14:00 UTC and still replaces 5 March.
        expect(occurrences(rezoned).map(o => zonedParts(o.start, 'UTC')).map(({ month, day, hour }) => `${pad(month)}-${pad(day)} ${pad(hour)}`)).toEqual(['03-02 08', '03-03 08', '03-05 14', '03-06 08']);
    });

    it('a split all-day series ends on a DATE, as its date-only start requires', () => {
        const rota: SchedulerEvent = { id: 'rota', title: 'On call', start: '2026-01-05', end: '2026-01-06', allDay: true, timeZone: 'America/New_York', rrule: 'FREQ=WEEKLY' };
        const winter = { start: Date.parse('2026-01-01T00:00:00+01:00'), end: Date.parse('2026-02-01T00:00:00+01:00') };
        const [, , january19] = toOccurrences([rota], SCHEDULER_EVENT_ADAPTER, winter, TIMETABLE_ZONE).occurrences;
        const [ended] = applySchedulerChange([rota], deleteChange([rota], SCHEDULER_EVENT_ADAPTER, { occurrence: january19, scope: 'following' }, TIMETABLE_ZONE), SCHEDULER_EVENT_ADAPTER);
        expect(ended.rrule).toBe('FREQ=WEEKLY;UNTIL=20260118');
        expect(toOccurrences([ended], SCHEDULER_EVENT_ADAPTER, winter, TIMETABLE_ZONE).occurrences.map(o => zonedParts(o.start, 'America/New_York').day)).toEqual([5, 12]);
    });

    it('an all-day item keeps whole days onto the 25-hour day: dragged alone, dragged for all, or split there', () => {
        // In Berlin, Sunday 25 October 2026 lasts 25 hours.
        const autumn = { start: Date.parse('2026-10-01T00:00:00+02:00'), end: Date.parse('2026-12-01T00:00:00+01:00') };
        const occurrences = (items: SchedulerEvent[]): Occurrence<SchedulerEvent>[] => toOccurrences(items, SCHEDULER_EVENT_ADAPTER, autumn, TIMETABLE_ZONE).occurrences;
        const midnight = (date: string): number => {
            const [year, month, day] = date.split('-').map(Number);
            return fromZoned({ year, month, day }, TIMETABLE_ZONE);
        };
        const span = ({ start, end }: SchedulerEvent): string => `${String(start)}..${String(end)}`;
        const allDay = (id: string, start: string, end: string, rrule?: string): SchedulerEvent => ({ id, title: id, start, end, allDay: true, timeZone: TIMETABLE_ZONE, rrule });

        const fair = allDay('fair', '2026-10-24', '2026-10-25');
        const [moved] = updateChange([fair], SCHEDULER_EVENT_ADAPTER, { occurrence: occurrences([fair])[0], changes: { start: midnight('2026-10-25') } }, TIMETABLE_ZONE).after;
        expect(span(moved)).toBe('2026-10-25..2026-10-26');
        // Dragged out of the all-day row to 09:00, or only made timed: a timed item of the default hour, not a 25-hour block.
        const [timed] = updateChange([fair], SCHEDULER_EVENT_ADAPTER, { occurrence: occurrences([fair])[0], changes: { allDay: false, start: midnight('2026-10-25') + 10 * HOUR } }, TIMETABLE_ZONE).after;
        expect(span(timed)).toBe('2026-10-25T09:00:00..2026-10-25T10:00:00');
        const [untoggled] = updateChange([fair], SCHEDULER_EVENT_ADAPTER, { occurrence: occurrences([fair])[0], changes: { allDay: false } }, TIMETABLE_ZONE).after;
        expect(span(untoggled)).toBe('2026-10-24T00:00:00..2026-10-24T01:00:00');
        // An item whose type lasts 8 hours takes that length instead.
        const exhibition = [{ id: 'exhibition', label: 'Exhibition', defaultDuration: 8 * 60 }];
        const [typed] = updateChange([fair], SCHEDULER_EVENT_ADAPTER, { occurrence: occurrences([fair])[0], changes: { allDay: false, start: midnight('2026-10-25') + 10 * HOUR } }, TIMETABLE_ZONE, exhibition).after;
        expect(span(typed)).toBe('2026-10-25T09:00:00..2026-10-25T17:00:00');
        // A timed talk dropped in that day's all-day row: one whole day, 25 hours long.
        const talk: SchedulerEvent = { id: 'talk', title: 'Talk', start: '2026-10-25T09:00:00+01:00', end: '2026-10-25T10:00:00+01:00', timeZone: TIMETABLE_ZONE };
        const [dropped] = updateChange([talk], SCHEDULER_EVENT_ADAPTER, { occurrence: occurrences([talk])[0], changes: { allDay: true, start: midnight('2026-10-25') } }, TIMETABLE_ZONE).after;
        expect(span(dropped)).toBe('2026-10-25T00:00:00+02:00..2026-10-26T00:00:00+01:00');
        // Made all-day without a drag, its times re-sent or not: every day it spans, whole.
        const conference: SchedulerEvent = { ...talk, id: 'conference', start: '2026-10-24T09:00:00+02:00', end: '2026-10-26T17:00:00+01:00' };
        for (const [item, days] of [[talk, '2026-10-25T00:00:00+02:00..2026-10-26T00:00:00+01:00'], [conference, '2026-10-24T00:00:00+02:00..2026-10-27T00:00:00+01:00']] as const) {
            const [shown] = occurrences([item]);
            for (const changes of [{ allDay: true }, { allDay: true, start: shown.start, end: shown.end }]) {
                const [madeAllDay] = updateChange([item], SCHEDULER_EVENT_ADAPTER, { occurrence: shown, changes }, TIMETABLE_ZONE).after;
                expect(span(madeAllDay)).toBe(days);
            }
        }
        // Made all-day in another zone in the same write: the days are that zone's.
        const [inNewYork] = updateChange([talk], SCHEDULER_EVENT_ADAPTER, { occurrence: occurrences([talk])[0], changes: { allDay: true, timeZone: 'America/New_York' } }, TIMETABLE_ZONE).after;
        expect([span(inNewYork), inNewYork.timeZone]).toEqual(['2026-10-25T00:00:00-04:00..2026-10-26T00:00:00-04:00', 'America/New_York']);
        // Where a day starts at 01:00 (Cairo skips 24 April's midnight), its whole day still ends at the next 00:00: made
        // all-day, or an all-day item dragged onto it.
        const cairoWeek = { start: Date.parse('2026-04-20T00:00:00Z'), end: Date.parse('2026-04-28T00:00:00Z') };
        const inCairo = (item: SchedulerEvent): Occurrence<SchedulerEvent> => toOccurrences([item], SCHEDULER_EVENT_ADAPTER, cairoWeek, 'Africa/Cairo').occurrences[0];
        const cairoTalk: SchedulerEvent = { id: 'cairo-talk', title: 'Talk', start: '2026-04-24T09:00:00+03:00', end: '2026-04-24T10:00:00+03:00', timeZone: 'Africa/Cairo' };
        const cairoFair: SchedulerEvent = { id: 'cairo-fair', title: 'Fair', start: '2026-04-23T00:00:00+02:00', end: '2026-04-24T01:00:00+03:00', allDay: true, timeZone: 'Africa/Cairo' };
        const [cairoDay] = updateChange([cairoTalk], SCHEDULER_EVENT_ADAPTER, { occurrence: inCairo(cairoTalk), changes: { allDay: true } }, 'Africa/Cairo').after;
        const [cairoMoved] = updateChange([cairoFair], SCHEDULER_EVENT_ADAPTER, { occurrence: inCairo(cairoFair), changes: { start: Date.parse('2026-04-24T01:00:00+03:00') } }, 'Africa/Cairo').after;
        expect([span(cairoDay), span(cairoMoved)]).toEqual(['2026-04-24T01:00:00+03:00..2026-04-25T00:00:00+03:00', '2026-04-24T01:00:00+03:00..2026-04-25T00:00:00+03:00']);
        // A daily all-day series split there, or moved to start on it, keeps whole days: 23 hours on the 24th, 24 on the others.
        const cairoWatch: SchedulerEvent = { id: 'cairo-watch', title: 'Watch', start: '2026-04-20T00:00:00+02:00', end: '2026-04-21T00:00:00+02:00', allDay: true, timeZone: 'Africa/Cairo', rrule: 'FREQ=DAILY;COUNT=7' };
        const cairoDays = (items: SchedulerEvent[]): string[] => toOccurrences(items, SCHEDULER_EVENT_ADAPTER, cairoWeek, 'Africa/Cairo').occurrences
            .map(occurrence => `${zonedParts(occurrence.start, 'Africa/Cairo').day} ${zonedParts(occurrence.start, 'Africa/Cairo').hour}h+${(occurrence.end - occurrence.start) / HOUR}`);
        const watchDays = toOccurrences([cairoWatch], SCHEDULER_EVENT_ADAPTER, cairoWeek, 'Africa/Cairo').occurrences;
        const cairoSplit = updateChange([cairoWatch], SCHEDULER_EVENT_ADAPTER, { occurrence: watchDays[4], scope: 'following', changes: { dimensions: { calendar: ['night'] } } }, 'Africa/Cairo').after;
        const cairoShifted = updateChange([cairoWatch], SCHEDULER_EVENT_ADAPTER, { occurrence: watchDays[0], scope: 'all', changes: { start: watchDays[4].start } }, 'Africa/Cairo').after;
        expect([cairoDays([...cairoSplit]), cairoDays([...cairoShifted])]).toEqual([
            ['20 0h+24', '21 0h+24', '22 0h+24', '23 0h+24', '24 1h+23', '25 0h+24', '26 0h+24'],
            ['24 1h+23', '25 0h+24', '26 0h+24', '27 0h+24', '28 0h+24'],
        ]);
        // Flagged all-day over times of day, an item dragged or copied keeps those times.
        const drill: SchedulerEvent = { id: 'drill', title: 'Drill', start: '2026-11-04T09:00:00+01:00', end: '2026-11-04T17:00:00+01:00', allDay: true, timeZone: TIMETABLE_ZONE };
        const [draggedDrill] = updateChange([drill], SCHEDULER_EVENT_ADAPTER, { occurrence: occurrences([drill])[0], changes: { start: Date.parse('2026-11-05T09:00:00+01:00') } }, TIMETABLE_ZONE).after;
        const [copiedDrill] = copyRange([drill], SCHEDULER_EVENT_ADAPTER, { start: Date.parse('2026-11-04T00:00:00+01:00'), end: Date.parse('2026-11-05T00:00:00+01:00') }, Date.parse('2026-11-11T00:00:00+01:00'), { zone: TIMETABLE_ZONE }).changes.flatMap(part => ('after' in part ? part.after : []));
        expect([span(draggedDrill), span(copiedDrill)]).toEqual(['2026-11-05T09:00:00+01:00..2026-11-05T17:00:00+01:00', '2026-11-11T09:00:00+01:00..2026-11-11T17:00:00+01:00']);
        // A series of them, split or moved a day for all, keeps those times too: 28 hours from 10:00 to 14:00 the next day.
        const congress: SchedulerEvent = { id: 'congress', title: 'Congress', start: '2026-11-02T10:00:00+01:00', end: '2026-11-03T14:00:00+01:00', allDay: true, timeZone: TIMETABLE_ZONE, rrule: 'FREQ=WEEKLY;COUNT=3' };
        const lengths = (items: readonly SchedulerEvent[]): number[] => occurrences([...items]).map(occurrence => (occurrence.end - occurrence.start) / HOUR);
        const congressDays = occurrences([congress]);
        const splitCongress = updateChange([congress], SCHEDULER_EVENT_ADAPTER, { occurrence: congressDays[1], scope: 'following', changes: { dimensions: { calendar: ['hall'] } } }, TIMETABLE_ZONE).after;
        const laterCongress = updateChange([congress], SCHEDULER_EVENT_ADAPTER, { occurrence: congressDays[0], scope: 'all', changes: { start: congressDays[0].start + 24 * HOUR } }, TIMETABLE_ZONE).after;
        expect([lengths(splitCongress), lengths(laterCongress)]).toEqual([[28, 28, 28], [28, 28, 28]]);
        // One of them dragged to another time of day keeps its 28 hours.
        const [noonDrill] = updateChange([congress], SCHEDULER_EVENT_ADAPTER, { occurrence: congressDays[0], scope: 'this', changes: { start: Date.parse('2026-11-03T12:00:00+01:00') } }, TIMETABLE_ZONE).after
            .filter(item => item.id !== 'congress');
        expect((Date.parse(String(noonDrill.end)) - Date.parse(String(noonDrill.start))) / HOUR).toBe(28);

        // A timed override of an all-day series, dragged two hours later for all: the series stays at midnight.
        const watch = allDay('watch', '2026-10-24T00:00:00+02:00', '2026-10-25T00:00:00+02:00', 'FREQ=DAILY;COUNT=3');
        const watchMorning: SchedulerEvent = { id: 'watch-25', seriesId: 'watch', recurrenceId: '2026-10-25T00:00:00+02:00', title: 'watch', start: '2026-10-25T09:00:00+01:00', end: '2026-10-25T10:00:00+01:00', timeZone: TIMETABLE_ZONE };
        const morning = occurrences([watch, watchMorning]).find(occurrence => occurrence.isOverride);
        if (morning === undefined) throw new Error('The override is not shown');
        const later = updateChange([watch, watchMorning], SCHEDULER_EVENT_ADAPTER, { occurrence: morning, scope: 'all', changes: { start: morning.start + 2 * HOUR } }, TIMETABLE_ZONE).after;
        expect(later.filter(item => item.id === 'watch').map(span)).toEqual([span(watch)]);

        // Its 31 October date dragged to Sunday 1 November moves the series' start onto 25 October.
        const market = allDay('market', '2026-10-24', '2026-10-25', 'FREQ=WEEKLY');
        const [, october31] = occurrences([market]);
        const [shifted] = updateChange([market], SCHEDULER_EVENT_ADAPTER, { occurrence: october31, scope: 'all', changes: { start: midnight('2026-11-01') } }, TIMETABLE_ZONE).after;
        expect(span(shifted)).toBe('2026-10-25..2026-10-26');

        const club = allDay('club', '2026-10-18', '2026-10-19', 'FREQ=WEEKLY');
        const [, october25] = occurrences([club]);
        const split = updateChange([club], SCHEDULER_EVENT_ADAPTER, { occurrence: october25, scope: 'following', changes: { values: { title: 'Club (new venue)' } } }, TIMETABLE_ZONE).after;
        expect(split.map(span)).toEqual(['2026-10-18..2026-10-19', '2026-10-25..2026-10-26']);
    });

    it('an edit for all that re-sends the occurrence\'s own times leaves the series\' start as stored, even in a repeated hour', () => {
        // Sunday 25 October 2026 in Berlin: 02:30 comes twice, and this series starts at the second (+01:00).
        const night: SchedulerEvent = { id: 'night', title: 'Backup', start: '2026-10-25T02:30:00+01:00', end: '2026-10-25T03:00:00+01:00', timeZone: TIMETABLE_ZONE, rrule: 'FREQ=DAILY;COUNT=3' };
        const autumn = { start: Date.parse('2026-10-24T00:00:00+02:00'), end: Date.parse('2026-10-31T00:00:00+01:00') };
        const [first] = toOccurrences([night], SCHEDULER_EVENT_ADAPTER, autumn, TIMETABLE_ZONE).occurrences;
        const [renamed] = updateChange([night], SCHEDULER_EVENT_ADAPTER, { occurrence: first, scope: 'all', changes: { start: first.start, end: first.end, values: { title: 'Nightly backup' } } }, TIMETABLE_ZONE).after;
        expect(renamed).toEqual({ ...night, title: 'Nightly backup' });
        // Lengthened for all by half an hour: the start is still the second 02:30.
        const [longer] = updateChange([night], SCHEDULER_EVENT_ADAPTER, { occurrence: first, scope: 'all', changes: { end: first.end + HOUR / 2 } }, TIMETABLE_ZONE).after;
        expect([longer.start, Date.parse(String(longer.end))]).toEqual([night.start, Date.parse('2026-10-25T03:30:00+01:00')]);
    });

    it('a series of RDATEs alone, with no rule, recurs on those dates and is split at one of them; its moved first class stays moved', () => {
        const visits = { ...seminar(''), rrule: undefined, start: '2026-03-04T09:00:00+01:00', end: '2026-03-04T10:00:00+01:00', rdates: ['2026-03-11T09:00:00+01:00', '2026-04-01T09:00:00+02:00'] };
        const firstMoved: SchedulerEvent = { id: 'visit-moved', seriesId: 'seminar', recurrenceId: '2026-03-04T09:00:00+01:00', title: 'Seminar', start: '2026-03-04T12:00:00+01:00', end: '2026-03-04T13:00:00+01:00', timeZone: TIMETABLE_ZONE };
        const events = [visits, firstMoved];
        expect(seminarDays(events)).toEqual(['03-04 12', '03-11 09', '04-01 09']);
        const second = toOccurrences(events, SCHEDULER_EVENT_ADAPTER, SPRING, TIMETABLE_ZONE).occurrences[1];
        const moved = applySchedulerChange(events, updateChange(events, SCHEDULER_EVENT_ADAPTER, { occurrence: second, scope: 'following', changes: { start: second.start + HOUR } }, TIMETABLE_ZONE), SCHEDULER_EVENT_ADAPTER);
        expect(seminarDays(moved)).toEqual(['03-04 12', '03-11 10', '04-01 10']);
        // The following half starts at 11 March, so only 1 April stays an RDATE.
        const half = moved.find(event => event.id !== 'seminar' && event.id !== 'visit-moved');
        expect(half?.rdates?.map(date => Date.parse(date))).toEqual([Date.parse('2026-04-01T10:00:00+02:00')]);
        const ended = deleteChange(events, SCHEDULER_EVENT_ADAPTER, { occurrence: second, scope: 'following' }, TIMETABLE_ZONE);
        expect(seminarDays(applySchedulerChange(events, ended, SCHEDULER_EVENT_ADAPTER))).toEqual(['03-04 12']);
        const last = toOccurrences(events, SCHEDULER_EVENT_ADAPTER, SPRING, TIMETABLE_ZONE).occurrences[2];
        const endedLater = deleteChange(events, SCHEDULER_EVENT_ADAPTER, { occurrence: last, scope: 'following' }, TIMETABLE_ZONE);
        const keptDates = applySchedulerChange(events, endedLater, SCHEDULER_EVENT_ADAPTER);
        expect(seminarDays(keptDates)).toEqual(['03-04 12', '03-11 09']);
        // With an RDATE left, the half needs no stand-in rule.
        expect(keptDates.find(event => event.id === 'seminar')?.rrule).toBeFalsy();
        // An override of the last date, retitled from there on: the following half, with no date after it, still owns that override, shown once.
        const lastRetitled: SchedulerEvent = { ...firstMoved, id: 'visit-last', recurrenceId: '2026-04-01T09:00:00+02:00', start: '2026-04-01T09:00:00+02:00', end: '2026-04-01T10:00:00+02:00' };
        const withLast = [visits, firstMoved, lastRetitled];
        const lastOverride = toOccurrences(withLast, SCHEDULER_EVENT_ADAPTER, SPRING, TIMETABLE_ZONE).occurrences[2];
        const retitled = applySchedulerChange(withLast, updateChange(withLast, SCHEDULER_EVENT_ADAPTER, { occurrence: lastOverride, scope: 'following', changes: { values: { title: 'Seminar (final)' } } }, TIMETABLE_ZONE), SCHEDULER_EVENT_ADAPTER);
        expect(seminarDays(retitled)).toEqual(['03-04 12', '03-11 09', '04-01 09']);
    });

    it.each<{ name: string; find: () => Occurrence<Lecture> }>([
        { name: 'a generated class', find: () => occurrenceOf('CS101', '2026-03-23', '09:00') },
        { name: 'a moved class', find: () => occurrenceOf('CS101', '2026-03-16', '09:00') },
        { name: 'a single item', find: () => toOccurrences(TIMETABLE_LECTURES, lectureAdapter, JULY, TIMETABLE_ZONE).occurrences.filter(o => o.id === 'EX-CS101')[0] },
    ])('this, a new start without an end on $name: it moves and keeps its length, as under all', ({ find }) => {
        const occurrence = find();
        const change = updateChange(TIMETABLE_LECTURES, lectureAdapter, { occurrence, scope: 'this', changes: { start: occurrence.start + HOUR } }, TIMETABLE_ZONE);
        const shown = toOccurrences(applySchedulerChange(TIMETABLE_LECTURES, change, lectureAdapter), lectureAdapter, { start: occurrence.start, end: occurrence.end + 2 * HOUR }, TIMETABLE_ZONE).occurrences
            .find(o => (o.seriesId ?? o.id) === (occurrence.seriesId ?? occurrence.id) && o.start === occurrence.start + HOUR);
        expect(shown && shown.end - shown.start).toBe(occurrence.end - occurrence.start);
    });

    it('an edit or delete of one occurrence needs the adapter to store it; a missing series is named, an orphaned override is a single item', () => {
        const noOverrides = defineSchedulerAdapter<Lecture>({ ...lectureAdapter.config, recurrence: { rrule: 'rule', exdates: 'exdates' } });
        const occurrence = occurrenceOf('CS101', '2026-03-23', '09:00');
        expect(() => updateChange(TIMETABLE_LECTURES, noOverrides, { occurrence, changes: later('2026-03-23', '09:00', 1) }, TIMETABLE_ZONE))
            .toThrow(/needs `recurrence.seriesId` and `recurrence.recurrenceId`/);
        // An adapter that stores only the rule can still end a course: the split writes no date lists.
        const ruleOnly = defineSchedulerAdapter<Lecture>({ ...lectureAdapter.config, recurrence: { rrule: 'rule' } });
        const ended = applySchedulerChange(TIMETABLE_LECTURES, deleteChange(TIMETABLE_LECTURES, ruleOnly, { occurrence, scope: 'following' }, TIMETABLE_ZONE), ruleOnly);
        expect(classes(ended, 'CS101')).toEqual(CS101.slice(0, 3));
        const roomFromThere = applySchedulerChange(TIMETABLE_LECTURES, updateChange(TIMETABLE_LECTURES, ruleOnly, { occurrence, scope: 'following', changes: { dimensions: { room: ['R2'] } } }, TIMETABLE_ZONE), ruleOnly);
        expect(classes(roomFromThere, 'CS101').slice(3)).toEqual(at('09:00', ['03-23', '03-30', '04-06', '04-13', '04-20', '04-27'], 'R2'));
        expect(() => deleteChange(TIMETABLE_LECTURES, ruleOnly, { occurrence }, TIMETABLE_ZONE)).toThrow(/needs `recurrence.exdates`/);
        // A one-off meeting edited from a form that sends back the whole item: its empty series fields are no change, so nothing unmapped is written.
        const ruleOnlyEvents = defineSchedulerAdapter<SchedulerEvent>({ ...SCHEDULER_EVENT_ADAPTER.config, recurrence: { rrule: 'rrule' } });
        const meeting: SchedulerEvent = { id: 'planning', title: 'Planning', start: '2026-03-04T10:00:00+01:00', end: '2026-03-04T11:00:00+01:00', timeZone: TIMETABLE_ZONE };
        const [meetingOccurrence] = toOccurrences([meeting], ruleOnlyEvents, SPRING, TIMETABLE_ZONE).occurrences;
        const resentMeeting = { values: { title: 'Sprint planning' }, rrule: null, exdates: [], rdates: [] };
        expect(updateChange([meeting], ruleOnlyEvents, { occurrence: meetingOccurrence, changes: resentMeeting }, TIMETABLE_ZONE).after).toEqual([{ ...meeting, title: 'Sprint planning' }]);
        const orphaned = TIMETABLE_LECTURES.filter(lecture => lecture.code !== 'CS101');
        const orphan = occurrenceOf('CS101', '2026-03-16', '09:00', orphaned);
        expect(classes(applySchedulerChange(orphaned, updateChange(orphaned, lectureAdapter, { occurrence: orphan, scope: 'all', changes: later('2026-03-16', '13:00', 1) }, TIMETABLE_ZONE), lectureAdapter), 'CS101')).toEqual(['03-16 14:00 R1']);
        expect(classes(applySchedulerChange(orphaned, deleteChange(orphaned, lectureAdapter, { occurrence: orphan, scope: 'following' }, TIMETABLE_ZONE), lectureAdapter), 'CS101')).toEqual([]);
        expect(() => deleteChange(TIMETABLE_LECTURES.filter(lecture => lecture.code !== 'CS101'), lectureAdapter, { occurrence }, TIMETABLE_ZONE))
            .toThrow(/The series "CS101" of occurrence "CS101@\d+" is not among the items/);
    });
});

describe('T-27: batches and copyRange', () => {
    it('a batch applies its changes in order and is undone as one step, last change first', () => {
        // A new tutorial is created, then moved an hour later, and CS101's 23 March class moves to 10:00: one batch.
        const tutorial = lectureAdapter.write(TIMETABLE_LECTURES[0], { id: 'TUT-1', start: berlinDate('2026-03-25', '15:00').getTime(), end: berlinDate('2026-03-25', '16:00').getTime(), rrule: null }, TIMETABLE_ZONE);
        const moved = lectureAdapter.write(tutorial, { start: berlinDate('2026-03-25', '16:00').getTime(), end: berlinDate('2026-03-25', '17:00').getTime() }, TIMETABLE_ZONE);
        const batch: SchedulerChange<Lecture> = {
            kind: 'batch',
            // A batch may hold a batch.
            changes: [
                createChange(tutorial),
                {
                    kind: 'batch',
                    changes: [
                        { kind: 'update', before: [tutorial], after: [moved] },
                        updateChange(TIMETABLE_LECTURES, lectureAdapter, { occurrence: occurrenceOf('CS101', '2026-03-23', '09:00'), scope: 'this', changes: later('2026-03-23', '09:00', 1) }, TIMETABLE_ZONE),
                    ],
                },
            ],
        };
        const changed = roundTrip(batch);
        expect(lectureAdapter.start(byId(changed, lectureAdapter).get('TUT-1') ?? tutorial)).toBe(berlinDate('2026-03-25', '16:00').getTime());
        expect(classes(changed, 'CS101')).toContain('03-23 10:00 R1');
    });

    describe('copyRange on the roster', () => {
        const local = (at: number, days = 0): string => {
            const { year, month, day, hour, minute } = zonedParts(at, ROSTER_ZONE);
            const date = new Date(Date.UTC(year, month - 1, day + days));
            return `${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ${pad(hour)}:${pad(minute)}`;
        };
        const shown = (shift: Shift, days = 0): string =>
            `${local(shiftAdapter.start(shift), days)}–${local(shiftAdapter.end(shift), days)} ${shift.workerId ?? '-'} ${shift.wardId}`;
        // Week 2 (Mon 23 – Sun 29 March, CET) onto week 3 (from Mon 30 March, CEST): the clocks go forward on Sunday 29 March.
        const week2 = { start: Date.parse('2026-03-23T00:00:00+01:00'), end: Date.parse('2026-03-30T00:00:00+02:00') };
        const week3 = Date.parse('2026-03-30T00:00:00+02:00');
        const inWeek2 = ROSTER_SHIFTS.filter(shift => shiftAdapter.start(shift) >= week2.start && shiftAdapter.start(shift) < week2.end);
        const copied = <T,>(change: SchedulerChange<T>): T[] => (change.kind === 'batch' ? change.changes.flatMap(part => copied(part)) : [...change.after]);

        it('copies a week across the DST change: each shift on the same weekday a week later, at the same wall-clock time, with its length', () => {
            const copies = copied(copyRange(ROSTER_SHIFTS, shiftAdapter, week2, week3, { zone: ROSTER_ZONE }));
            expect(copies.map(shift => shown(shift))).toEqual(inWeek2.map(shift => shown(shift, 7)));
            expect(copies.map(shift => shown(shift))).toContain('03-30 06:00–03-30 14:00 w02 ward-a');
            expect(new Set(copies.map(shift => shift.id)).size).toBe(copies.length);
            expect(copies.some(copy => ROSTER_SHIFTS.some(shift => shift.id === copy.id))).toBe(false);
            // The range is half-open: the 06:00 early shifts are copied from 06:00 on, and not by 00:00–06:00.
            const earlyShifts = inWeek2.filter(shift => shiftAdapter.start(shift) === Date.parse('2026-03-23T06:00:00+01:00'));
            expect(copied(copyRange(ROSTER_SHIFTS, shiftAdapter, { start: Date.parse('2026-03-23T06:00:00+01:00'), end: Date.parse('2026-03-23T06:01:00+01:00') }, week3, { zone: ROSTER_ZONE })))
                .toHaveLength(earlyShifts.length);
            expect(earlyShifts.length).toBeGreaterThan(0);
            expect(copyRange(ROSTER_SHIFTS, shiftAdapter, { start: week2.start, end: Date.parse('2026-03-23T06:00:00+01:00') }, week3, { zone: ROSTER_ZONE }).changes).toEqual([]);
            // A 02:30 call copied onto the night the clocks skip 02:00–03:00 starts at 03:30 and still lasts 45 minutes.
            const call = { ...ROSTER_SHIFTS[0], id: 'night-call', startsAt: '2026-03-22T02:30:00+01:00', endsAt: '2026-03-22T03:15:00+01:00' };
            const sunday = { start: Date.parse('2026-03-22T00:00:00+01:00'), end: Date.parse('2026-03-23T00:00:00+01:00') };
            const [moved] = copied(copyRange([call], shiftAdapter, sunday, Date.parse('2026-03-29T12:00:00+02:00'), { zone: ROSTER_ZONE }));
            expect([new Date(shiftAdapter.start(moved)).toISOString(), (shiftAdapter.end(moved) - shiftAdapter.start(moved)) / 60_000]).toEqual(['2026-03-29T01:30:00.000Z', 45]);
            // All-day leave keeps whole days, not hours: the 23-hour Sunday and a span over it land as the same days a week later.
            const leave: SchedulerEvent[] = [
                { id: 'sunday-off', title: 'Day off', start: '2026-03-29', end: '2026-03-30' },
                { id: 'long-weekend', title: 'Leave', start: '2026-03-27', end: '2026-03-31' },
            ];
            const leaveChange = copyRange(leave, SCHEDULER_EVENT_ADAPTER, week2, week3, { zone: ROSTER_ZONE });
            expect(leaveChange.changes.map(part => part.kind)).toEqual(['create']);
            expect(copied(leaveChange).map(day => `${day.start}–${day.end}`)).toEqual(['2026-04-05–2026-04-06', '2026-04-03–2026-04-07']);
            // A day that starts at 01:00 (Cairo, 24 April) copied a week on lands on that day's 00:00, not its 01:00.
            const cairoLeave: SchedulerEvent = { id: 'cairo-off', title: 'Day off', start: '2026-04-24T01:00:00+03:00', end: '2026-04-25T00:00:00+03:00', allDay: true, timeZone: 'Africa/Cairo' };
            const cairoWeek = { start: Date.parse('2026-04-20T00:00:00+02:00'), end: Date.parse('2026-04-27T00:00:00+03:00') };
            expect(copied(copyRange([cairoLeave], SCHEDULER_EVENT_ADAPTER, cairoWeek, Date.parse('2026-04-27T00:00:00+03:00'), { zone: 'Africa/Cairo' })).map(day => `${day.start}–${day.end}`))
                .toEqual(['2026-05-01T00:00:00+03:00–2026-05-02T00:00:00+03:00']);
        });

        it('filters and remaps keys; a dimension the adapter does not map throws', () => {
            // Only w01's shifts, handed to w13; the target day may be given by any instant in it.
            const handedOver = copied(copyRange(ROSTER_SHIFTS, shiftAdapter, week2, week3 + 13 * HOUR, { zone: ROSTER_ZONE, filter: shift => shift.workerId === 'w01', dimensionRemap: { worker: { w01: 'w13' }, ward: {} } }));
            expect(handedOver.map(shift => shown(shift))).toEqual(inWeek2.filter(shift => shift.workerId === 'w01').map(shift => shown({ ...shift, workerId: 'w13' }, 7)));
            // Two attendees mapped to one are one key.
            type Meeting = SchedulerEvent & { people: string[] };
            const meetings = defineSchedulerAdapter<Meeting>({ id: 'id', start: 'start', end: 'end', title: 'title', dimensions: { attendee: 'people' } });
            const review: Meeting = { id: 'review', title: 'Review', start: '2026-03-24T10:00:00+01:00', end: '2026-03-24T11:00:00+01:00', people: ['ben', 'ana'] };
            const [handed] = copied(copyRange([review], meetings, week2, week3, { zone: ROSTER_ZONE, dimensionRemap: { attendee: { ana: 'ben' } } }));
            expect(handed.people).toEqual(['ben']);
            // A key mapped to '' is dropped, as an unfiled key reads.
            expect(copied(copyRange([review], meetings, week2, week3, { zone: ROSTER_ZONE, dimensionRemap: { attendee: { ana: '' } } }))[0].people).toEqual(['ben']);
            // A dimension the remap leaves as it is is not written: an unfiled event stays unfiled ('' does not become null).
            const unfiled: SchedulerEvent = { id: 'unfiled', title: 'Unfiled', start: '2026-03-24T10:00:00+01:00', end: '2026-03-24T11:00:00+01:00', calendarId: '' };
            const [stillUnfiled] = copied(copyRange([unfiled], SCHEDULER_EVENT_ADAPTER, week2, week3, { zone: ROSTER_ZONE, dimensionRemap: { calendar: {} } }));
            expect(stillUnfiled.calendarId).toBe('');
            expect(() => copyRange(ROSTER_SHIFTS, shiftAdapter, week2, week3, { zone: ROSTER_ZONE, dimensionRemap: { room: { r1: 'r2' } } })).toThrow(/maps no dimension room/);
        });
    });

    it('copyRange copies single items only, each on the wall clock of its own zone', () => {
        const semester = { start: SPRING.start, end: JULY.end };
        const copied = copyRange(TIMETABLE_LECTURES, lectureAdapter, semester, SPRING.start + 7 * 24 * HOUR, { zone: TIMETABLE_ZONE });
        const copies = copied.changes.flatMap(change => (change.kind === 'batch' ? [] : change.after));
        expect(copies.map(copy => `${copy.title} ${copy.slot.begin.toISOString()}`)).toEqual([
            'Exam EX-CS101 2026-07-13T07:00:00.000Z', 'Exam EX-MA201 2026-07-13T12:00:00.000Z', 'Exam EX-CS102 2026-07-13T07:00:00.000Z', 'Exam EX-SE300 2026-07-13T22:30:00.000Z',
        ]);
        // A five-day series ends inside the copied week and still is not copied. A New York call at 09:00 stays at 09:00 New York
        // time across the US change of 8 March, though the display zone is Berlin.
        const calendar: SchedulerEvent[] = [
            { id: 'onboarding', title: 'Onboarding', start: '2026-03-02T09:00:00+01:00', end: '2026-03-02T10:00:00+01:00', rrule: 'FREQ=DAILY;COUNT=5' },
            { id: 'ny-sync', title: 'NY sync', start: '2026-03-03T09:00:00-05:00', end: '2026-03-03T09:30:00-05:00', timeZone: 'America/New_York' },
        ];
        const week = { start: Date.parse('2026-03-02T00:00:00+01:00'), end: Date.parse('2026-03-09T00:00:00+01:00') };
        const events = copyRange(calendar, SCHEDULER_EVENT_ADAPTER, week, week.end, { zone: TIMETABLE_ZONE }).changes.flatMap(change => (change.kind === 'batch' ? [] : change.after));
        expect(events.map(event => [event.title, new Date(SCHEDULER_EVENT_ADAPTER.start(event)).toISOString()])).toEqual([['NY sync', '2026-03-10T13:00:00.000Z']]);
    });
});
