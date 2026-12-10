import { describe, expect, it } from 'vitest';
import { SCHEDULER_EVENT_ADAPTER, defineSchedulerAdapter } from './adapter';
import type { SchedulerAdapter } from './adapter';
import { applySchedulerChange, createChange, deleteChange, invertSchedulerChange, updateChange } from './changes';
import type { SchedulerChange, SchedulerScope } from './changes';
import { toOccurrences } from './occurrences';
import type { Occurrence } from './occurrences';
import type { SchedulerEvent } from './types';
import { zonedParts } from './zoned';
import { lectureAdapter } from './__fixtures__/adapters';
import { TIMETABLE_LECTURES, TIMETABLE_ZONE, berlinDate } from './__fixtures__/university-timetable';
import type { Lecture } from './__fixtures__/university-timetable';

const SPRING = { start: Date.parse('2026-03-01T00:00:00+01:00'), end: Date.parse('2026-05-01T00:00:00+02:00') };
const HOUR = 3_600_000;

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

    it('all: moving a series moves its EXDATEs with it, so a cancelled class stays cancelled', () => {
        const change = updateChange(TIMETABLE_LECTURES, lectureAdapter, { occurrence: occurrenceOf('CS102', '2026-03-24', '10:00'), scope: 'all', changes: later('2026-03-24', '10:00', 0.5) }, TIMETABLE_ZONE);
        expect(classes(roundTrip(change), 'CS102')).toEqual(at('10:30', ['03-03', '03-10', '03-24', '03-31', '04-07', '04-14', '04-21', '04-28'], 'R2'));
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
        expect(invertSchedulerChange(created).kind).toBe('delete');
        expect(classes(roundTrip(created), 'Resit', july)).toEqual(['07-09 09:00 ']);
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
    });

    it('an edit of one occurrence needs the adapter to store overrides; a missing series is named', () => {
        const noOverrides = defineSchedulerAdapter<Lecture>({ ...lectureAdapter.config, recurrence: { rrule: 'rule', exdates: 'exdates' } });
        const occurrence = occurrenceOf('CS101', '2026-03-23', '09:00');
        expect(() => updateChange(TIMETABLE_LECTURES, noOverrides, { occurrence, changes: later('2026-03-23', '09:00', 1) }, TIMETABLE_ZONE))
            .toThrow(/needs `recurrence.seriesId` and `recurrence.recurrenceId`/);
        // An adapter that stores only the rule can still end a course: the split writes no date lists.
        const ruleOnly = defineSchedulerAdapter<Lecture>({ ...lectureAdapter.config, recurrence: { rrule: 'rule' } });
        const ended = applySchedulerChange(TIMETABLE_LECTURES, deleteChange(TIMETABLE_LECTURES, ruleOnly, { occurrence, scope: 'following' }, TIMETABLE_ZONE), ruleOnly);
        expect(classes(ended, 'CS101')).toEqual(CS101.slice(0, 3));
        expect(() => deleteChange(TIMETABLE_LECTURES.filter(lecture => lecture.code !== 'CS101'), lectureAdapter, { occurrence }, TIMETABLE_ZONE))
            .toThrow(/The series "CS101" of occurrence "CS101@\d+" is not among the items/);
    });
});
