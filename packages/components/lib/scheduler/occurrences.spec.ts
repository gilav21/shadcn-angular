import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import { SCHEDULER_EVENT_ADAPTER } from './adapter';
import { originalStartOf, toOccurrences } from './occurrences';
import type { Occurrence } from './occurrences';
import { lectureAdapter, shiftAdapter } from './__fixtures__/adapters';
import { ROSTER_SHIFTS, ROSTER_ZONE } from './__fixtures__/hospital-roster';
import type { Shift } from './__fixtures__/hospital-roster';
import { TIMETABLE_LECTURES, TIMETABLE_MARKINGS, TIMETABLE_ZONE, berlinDate } from './__fixtures__/university-timetable';
import type { Lecture } from './__fixtures__/university-timetable';
import type { SchedulerEvent } from './types';

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

const SPRING = { start: Date.parse('2026-03-01T23:00:00Z'), end: Date.parse('2026-04-30T22:00:00Z') };
const startsOf = (occurrences: readonly Occurrence<Lecture>[], code: string): string[] =>
    occurrences.filter(occurrence => occurrence.key.startsWith(`${code}@`)).map(occurrence => new Date(occurrence.start).toISOString());

describe('toOccurrences', () => {
    it('T-8: the timetable expands weekly lectures, keeps an override in its slot, drops an EXDATE and skips holidays', () => {
        const { occurrences, skippedOccurrences, truncated } = toOccurrences(TIMETABLE_LECTURES, lectureAdapter, SPRING, TIMETABLE_ZONE, TIMETABLE_MARKINGS);
        expect(truncated).toBe(false);
        // 09:00 Berlin on every Monday: 08:00 UTC before 29 March, 07:00 after. 16 March moved to 13:00; 6 April is Easter Monday.
        expect(startsOf(occurrences, 'CS101')).toEqual([
            '2026-03-02T08:00:00.000Z', '2026-03-09T08:00:00.000Z', '2026-03-16T12:00:00.000Z', '2026-03-23T08:00:00.000Z',
            '2026-03-30T07:00:00.000Z', '2026-04-13T07:00:00.000Z', '2026-04-20T07:00:00.000Z', '2026-04-27T07:00:00.000Z',
        ]);
        // CS102 is cancelled on 17 March (EXDATE); Tuesdays have no holiday.
        expect(startsOf(occurrences, 'CS102')).toHaveLength(8);
        expect(startsOf(occurrences, 'CS102')).not.toContain('2026-03-17T09:00:00.000Z');

        const moved = occurrences.find(occurrence => occurrence.item.code === 'CS101-0316');
        expect(moved).toMatchObject({
            key: `CS101@${berlinDate('2026-03-16', '09:00').getTime()}`, id: 'CS101-0316', seriesId: 'CS101',
            originalStart: berlinDate('2026-03-16', '09:00').getTime(), isRecurring: true, isOverride: true, type: 'lecture',
        });
        const regular = occurrences.find(occurrence => occurrence.key.startsWith('CS102@'));
        expect(regular).toMatchObject({ id: 'CS102', isRecurring: true, isOverride: false, dimensions: { room: ['R2'], teacher: ['t-cohen', 't-levi'], group: ['g2'] } });
        expect(regular?.end).toBe((regular?.start ?? 0) + 90 * 60_000);

        expect(skippedOccurrences.map(occurrence => occurrence.key)).toEqual([
            `CS101@${berlinDate('2026-04-06', '09:00').getTime()}`,
            `MA201@${berlinDate('2026-04-06', '11:00').getTime()}`,
        ]);
        // Sorted by start.
        expect(occurrences.map(occurrence => occurrence.start)).toEqual([...occurrences.map(occurrence => occurrence.start)].sort((a, b) => a - b));
    });

    it('T-8: items without recurrence yield one occurrence each, overlapping the range', () => {
        const week = { start: Date.parse('2026-03-15T23:00:00Z'), end: Date.parse('2026-03-22T23:00:00Z') };
        const { occurrences, skippedOccurrences } = toOccurrences(ROSTER_SHIFTS, shiftAdapter, week, ROSTER_ZONE, TIMETABLE_MARKINGS);
        const inWeek = ROSTER_SHIFTS.filter(shift => Date.parse(shift.startsAt) < week.end && Date.parse(shift.endsAt) > week.start);
        expect(occurrences.map(occurrence => occurrence.item)).toEqual(expect.arrayContaining(inWeek));
        expect(occurrences).toHaveLength(inWeek.length);
        expect(occurrences.every(occurrence => !occurrence.isRecurring && occurrence.key === occurrence.id)).toBe(true);
        expect(skippedOccurrences).toEqual([]);
        // A single item on a holiday is never skipped: skip markings cancel recurring occurrences only.
        const goodFriday = { ...ROSTER_SHIFTS[0], id: 'good-friday', startsAt: '2026-04-03T07:00:00+02:00', endsAt: '2026-04-03T15:00:00+02:00' };
        expect(toOccurrences([goodFriday], shiftAdapter, SPRING, ROSTER_ZONE, TIMETABLE_MARKINGS).occurrences).toHaveLength(1);
    });

    it('T-8: a skip marking that covers a whole series removes every occurrence; overrides stay', () => {
        const semester = { id: 'closed', start: '2026-03-01', end: '2026-07-01', allDay: true, effect: 'skip' as const, types: ['lecture'] };
        const { occurrences, skippedOccurrences } = toOccurrences(TIMETABLE_LECTURES, lectureAdapter, SPRING, TIMETABLE_ZONE, [semester]);
        expect(occurrences.map(occurrence => occurrence.item.code)).toEqual(['CS101-0316']);
        const generated = toOccurrences(TIMETABLE_LECTURES, lectureAdapter, SPRING, TIMETABLE_ZONE).occurrences.filter(occurrence => !occurrence.isOverride);
        expect(skippedOccurrences.map(occurrence => occurrence.key)).toEqual(generated.map(occurrence => occurrence.key));
    });

    it('T-8: a skip cancels occurrences that start inside it, not those that run into it or start at its end', () => {
        // Good Friday, 3 April: a night shift from the evening before runs into it; one starting at its end (midnight) follows it.
        const nights: SchedulerEvent = { id: 'nights', title: 'Night', start: '2026-04-01T22:00:00+02:00', end: '2026-04-02T02:00:00+02:00', rrule: 'FREQ=DAILY;COUNT=3' };
        const midnights: SchedulerEvent = { id: 'midnights', title: 'Backup', start: '2026-04-02T00:00:00+02:00', end: '2026-04-02T01:00:00+02:00', rrule: 'FREQ=DAILY;COUNT=3' };
        const { occurrences, skippedOccurrences } = toOccurrences([nights, midnights], SCHEDULER_EVENT_ADAPTER, SPRING, ROSTER_ZONE, TIMETABLE_MARKINGS);
        const iso = (list: readonly Occurrence<SchedulerEvent>[]): string[] => list.map(occurrence => `${occurrence.id} ${new Date(occurrence.start).toISOString()}`);
        expect(iso(skippedOccurrences)).toEqual(['midnights 2026-04-02T22:00:00.000Z', 'nights 2026-04-03T20:00:00.000Z']);
        expect(iso(occurrences)).toEqual([
            'nights 2026-04-01T20:00:00.000Z', 'midnights 2026-04-01T22:00:00.000Z', 'nights 2026-04-02T20:00:00.000Z', 'midnights 2026-04-03T22:00:00.000Z',
        ]);
        // The Good Friday night runs into Saturday: a Saturday view still knows it was skipped.
        const saturday = { start: Date.parse('2026-04-03T22:00:00Z'), end: Date.parse('2026-04-04T22:00:00Z') };
        const later = toOccurrences([nights, midnights], SCHEDULER_EVENT_ADAPTER, saturday, ROSTER_ZONE, TIMETABLE_MARKINGS);
        expect(iso(later.skippedOccurrences)).toEqual(['nights 2026-04-03T20:00:00.000Z']);
        expect(iso(later.occurrences)).toEqual(['midnights 2026-04-03T22:00:00.000Z']);
    });

    it('T-8: an override moved onto another occurrence\'s start sorts by key; an override without its series is shown alone', () => {
        const [moved] = TIMETABLE_LECTURES.filter(lecture => lecture.code === 'CS101-0316').map(lecture => ({ ...lecture, slot: { begin: berlinDate('2026-03-23', '09:00'), minutes: 90 } }));
        const others = TIMETABLE_LECTURES.filter(lecture => lecture.code !== 'CS101-0316');
        const week = { start: Date.parse('2026-03-22T23:00:00Z'), end: Date.parse('2026-03-23T23:00:00Z') };
        const { occurrences } = toOccurrences([...others, moved], lectureAdapter, week, TIMETABLE_ZONE);
        // Both start at 09:00 on 23 March; the override's key (original start 16 March) sorts first.
        expect(occurrences.filter(occurrence => occurrence.start === berlinDate('2026-03-23', '09:00').getTime()).map(occurrence => occurrence.id)).toEqual(['CS101-0316', 'CS101']);

        const orphan = toOccurrences([moved], lectureAdapter, week, TIMETABLE_ZONE).occurrences;
        expect(orphan).toMatchObject([{ id: 'CS101-0316', key: `CS101@${berlinDate('2026-03-16', '09:00').getTime()}`, isOverride: true, isRecurring: true }]);
    });

    it('T-8: a series is expanded in its own zone under another display zone', () => {
        const nyStandup: SchedulerEvent = { id: 'ny', title: 'NY stand-up', start: '2026-03-02T09:00:00', end: '2026-03-02T09:15:00', timeZone: 'America/New_York', rrule: 'FREQ=WEEKLY;COUNT=3' };
        const { occurrences } = toOccurrences([nyStandup], SCHEDULER_EVENT_ADAPTER, SPRING, ROSTER_ZONE);
        // 09:00 New York: 14:00 UTC, then 13:00 UTC after the US change on 8 March (Berlin changes only on the 29th).
        expect(occurrences.map(occurrence => new Date(occurrence.start).toISOString())).toEqual(['2026-03-02T14:00:00.000Z', '2026-03-09T13:00:00.000Z', '2026-03-16T13:00:00.000Z']);
    });

    it('T-8: a second series with the same series id, a second override of one occurrence, or an occurrence whose key is an item\'s id, is ignored with a dev notice', () => {
        vi.stubGlobal('ngDevMode', true);
        const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const weekly: SchedulerEvent = { id: 'yoga', title: 'Yoga', start: '2026-03-02T18:00:00+01:00', end: '2026-03-02T19:00:00+01:00', rrule: 'FREQ=WEEKLY;COUNT=2', seriesId: 'yoga' };
        const clone: SchedulerEvent = { ...weekly, id: 'yoga-copy', title: 'Yoga (imported twice)' };
        const moved: SchedulerEvent = { id: 'yoga-0302', title: 'Yoga (late)', start: '2026-03-02T20:00:00+01:00', end: '2026-03-02T21:00:00+01:00', seriesId: 'yoga', recurrenceId: weekly.start };
        const movedAgain: SchedulerEvent = { ...moved, id: 'yoga-0302-b', start: '2026-03-02T21:00:00+01:00', end: '2026-03-02T22:00:00+01:00' };
        const mats: SchedulerEvent = { id: `yoga@${Date.parse('2026-03-09T17:00:00Z')}`, title: 'Mat booking', start: '2026-03-09T12:00:00+01:00', end: '2026-03-09T13:00:00+01:00' };
        const { occurrences } = toOccurrences([weekly, clone, moved, movedAgain, mats], SCHEDULER_EVENT_ADAPTER, SPRING, ROSTER_ZONE);
        expect(occurrences.map(occurrence => [occurrence.id, occurrence.key])).toEqual([
            ['yoga-0302', `yoga@${Date.parse(weekly.start)}`],
            [mats.id, mats.id],
        ]);
        // The same in a view that holds the occurrence's time but not the item: the occurrence stays hidden.
        const atNine = { start: Date.parse('2026-03-09T16:30:00Z'), end: Date.parse('2026-03-09T18:30:00Z') };
        expect(toOccurrences([weekly, mats], SCHEDULER_EVENT_ADAPTER, atNine, ROSTER_ZONE).occurrences).toEqual([]);
        expect(error).toHaveBeenCalledWith(expect.stringContaining('"yoga-copy"'));
        expect(error).toHaveBeenCalledWith(expect.stringContaining('"yoga-0302-b"'));
    });

    it('T-8: all-day items cover the display zone\'s day; duplicate ids keep the first, with a dev notice', () => {
        vi.stubGlobal('ngDevMode', true);
        const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const holiday: SchedulerEvent = { id: 'h', title: 'Holiday', start: '2026-03-20', end: '2026-03-21' };
        const copy: SchedulerEvent = { ...holiday, title: 'Holiday (again)' };
        const { occurrences } = toOccurrences([holiday, copy], SCHEDULER_EVENT_ADAPTER, SPRING, ROSTER_ZONE);
        expect(occurrences).toHaveLength(1);
        expect(occurrences[0]).toMatchObject({ item: holiday, allDay: true, start: Date.parse('2026-03-19T23:00:00Z'), end: Date.parse('2026-03-20T23:00:00Z') });
        expect(error).toHaveBeenCalledWith(expect.stringContaining('"h"'));
        // A weekly all-day item repeats over whole local days: 23 hours on the spring-forward Sunday.
        const sundays: SchedulerEvent = { id: 'market', title: 'Market', start: '2026-03-22', end: '2026-03-23', rrule: 'FREQ=WEEKLY;COUNT=2' };
        const repeats = toOccurrences([sundays], SCHEDULER_EVENT_ADAPTER, SPRING, ROSTER_ZONE).occurrences;
        expect(repeats.map(repeat => [repeat.start, repeat.end].map(at => new Date(at).toISOString()))).toEqual([
            ['2026-03-21T23:00:00.000Z', '2026-03-22T23:00:00.000Z'],
            ['2026-03-28T23:00:00.000Z', '2026-03-29T22:00:00.000Z'],
        ]);
        // One that starts on a 25- or 23-hour day is placed by its whole days, not that first day's length:
        // nothing on the Monday after an autumn Sunday, and the whole spring Sunday in its last half hour.
        const autumnFair: SchedulerEvent = { id: 'fair', title: 'Fair', start: '2026-10-25', end: '2026-10-26', rrule: 'FREQ=WEEKLY' };
        expect(toOccurrences([autumnFair], SCHEDULER_EVENT_ADAPTER, { start: Date.parse('2026-11-01T23:00:00Z'), end: Date.parse('2026-11-02T23:00:00Z') }, ROSTER_ZONE).occurrences).toEqual([]);
        const springFair: SchedulerEvent = { ...autumnFair, start: '2026-03-29', end: '2026-03-30' };
        const lastHalfHour = toOccurrences([springFair], SCHEDULER_EVENT_ADAPTER, { start: Date.parse('2026-04-05T21:30:00Z'), end: Date.parse('2026-04-05T23:00:00Z') }, ROSTER_ZONE).occurrences;
        expect(lastHalfHour.map(occurrence => new Date(occurrence.start).toISOString())).toEqual(['2026-04-04T22:00:00.000Z']);
        // Where a day starts after midnight (Cairo skips 00:00 into 01:00 on 24 April), a whole-day repeat still spans each later
        // whole day from its first instant, not the first day's 01:00 or its 23 hours.
        const cairoFair: SchedulerEvent = { ...autumnFair, start: '2026-04-24', end: '2026-04-25', rrule: 'FREQ=WEEKLY;COUNT=2' };
        expect(toOccurrences([cairoFair], SCHEDULER_EVENT_ADAPTER, { start: Date.parse('2026-04-20T00:00:00Z'), end: Date.parse('2026-05-08T00:00:00Z') }, 'Africa/Cairo').occurrences
            .map(occurrence => [occurrence.start, occurrence.end].map(at => new Date(at).toISOString()))).toEqual([
            ['2026-04-23T22:00:00.000Z', '2026-04-24T21:00:00.000Z'],
            ['2026-04-30T21:00:00.000Z', '2026-05-01T21:00:00.000Z'],
        ]);
        // Flagged all-day but stored with times of day: each repeat keeps those times' length, not a rounding to whole days.
        const drill: SchedulerEvent = { id: 'drill', title: 'Drill', start: '2026-03-02T09:00:00', end: '2026-03-02T15:00:00', allDay: true, timeZone: ROSTER_ZONE, rrule: 'FREQ=WEEKLY;COUNT=2' };
        expect(toOccurrences([drill], SCHEDULER_EVENT_ADAPTER, SPRING, ROSTER_ZONE).occurrences.map(occurrence => (occurrence.end - occurrence.start) / 3_600_000)).toEqual([6, 6]);
    });

    it('T-8: a series past the occurrence cap is cut and says so', () => {
        const daily: SchedulerEvent = { id: 'tick', title: 'Tick', start: '2026-03-02T00:00:00Z', end: '2026-03-02T00:00:30Z', rrule: 'FREQ=DAILY' };
        const twentyYears = { start: Date.parse('2026-01-01T00:00:00Z'), end: Date.parse('2046-01-01T00:00:00Z') };
        const { occurrences, truncated } = toOccurrences([daily], SCHEDULER_EVENT_ADAPTER, twentyYears, 'UTC');
        expect(truncated).toBe(true);
        expect(occurrences.length).toBeLessThan(20 * 365);
    });

    it('T-8: a zero-length item at the range start is inside; one at the range end is not', () => {
        const at = (iso: string): SchedulerEvent => ({ id: iso, title: 'Deadline', start: iso, end: iso });
        const range = { start: Date.parse('2026-03-02T00:00:00Z'), end: Date.parse('2026-03-03T00:00:00Z') };
        const { occurrences } = toOccurrences([at('2026-03-02T00:00:00Z'), at('2026-03-03T00:00:00Z')], SCHEDULER_EVENT_ADAPTER, range, 'UTC');
        expect(occurrences.map(occurrence => occurrence.id)).toEqual(['2026-03-02T00:00:00Z']);
    });

    it('originalStartOf: each shown key belongs to the one item that shows it, read from the items and not from the key\'s text', () => {
        const zone = 'Europe/Berlin';
        const DAY = 86_400_000;
        const standup: SchedulerEvent = { id: 'row-1', seriesId: 'uid-abc', title: 'Standup', start: '2026-03-02T09:00:00+01:00', end: '2026-03-02T09:15:00+01:00', timeZone: zone, rrule: 'FREQ=DAILY;COUNT=4' };
        const tuesday = Date.parse('2026-03-03T09:00:00+01:00');
        const later: SchedulerEvent = { id: 'row-2', seriesId: 'uid-abc', recurrenceId: '2026-03-03T09:00:00+01:00', title: 'Standup', start: '2026-03-03T10:00:00+01:00', end: '2026-03-03T10:15:00+01:00', timeZone: zone };
        const room: SchedulerEvent = { id: 'room@101', title: 'Room 101', start: '2026-03-02T12:00:00+01:00', end: '2026-03-02T13:00:00+01:00', timeZone: zone };
        const items = [standup, later, room, { ...room, id: 'room', title: 'Room', start: '2026-03-02T14:00:00+01:00', end: '2026-03-02T15:00:00+01:00' }];
        const shown = toOccurrences(items, SCHEDULER_EVENT_ADAPTER, { start: Date.parse('2026-03-01T00:00:00+01:00'), end: Date.parse('2026-03-08T00:00:00+01:00') }, zone).occurrences;
        const taken = new Set([`uid-abc@${tuesday}`]);
        const owners = (key: string): string[] => items.filter(item => originalStartOf(item, key, SCHEDULER_EVENT_ADAPTER, zone, taken) !== undefined).map(item => item.id);
        expect(shown.map(occurrence => [occurrence.key, owners(occurrence.key)])).toEqual([
            [`uid-abc@${tuesday - DAY}`, ['row-1']], ['room@101', []], ['room', []], [`uid-abc@${tuesday}`, ['row-2']], [`uid-abc@${tuesday + DAY}`, ['row-1']], [`uid-abc@${tuesday + 2 * DAY}`, ['row-1']],
        ]);
        expect([originalStartOf(later, `uid-abc@${tuesday}`, SCHEDULER_EVENT_ADAPTER, zone), originalStartOf(standup, `row-1@${tuesday}`, SCHEDULER_EVENT_ADAPTER, zone), originalStartOf(standup, 'uid-abc@corp.com', SCHEDULER_EVENT_ADAPTER, zone)]).toEqual([tuesday, undefined, undefined]);
    });

    it('T-20: occurrences carry the developer\'s own T', () => {
        const { occurrences } = toOccurrences(ROSTER_SHIFTS, shiftAdapter, SPRING, ROSTER_ZONE);
        expectTypeOf(occurrences[0].item).toEqualTypeOf<Shift>();
        expect(occurrences[0].item.wardId).toMatch(/^ward-/);
    });
});
