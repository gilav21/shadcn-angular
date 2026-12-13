import { describe, expect, it } from 'vitest';
import { lectureAdapter } from './__fixtures__/adapters';
import { TIMETABLE_LECTURES, TIMETABLE_ZONE, berlinDate } from './__fixtures__/university-timetable';
import type { Lecture } from './__fixtures__/university-timetable';
import { updateChange } from './changes';
import { toOccurrences } from './occurrences';
import { validateChange } from './rule-actions';
import { defineChangeRule } from './rule-changes';

describe('change rules workload', () => {
    it('a series no change rule reads is not walked: a rule about exams judges a lecture held since 1700 at once', async () => {
        const sunday = berlinDate('2026-05-10', '12:00').getTime();
        const master = TIMETABLE_LECTURES[0];
        const daily: Lecture = { ...master, code: 'DAILY', series: undefined, rule: 'FREQ=DAILY', slot: { begin: berlinDate('1700-01-03', '09:00'), minutes: 90 } };
        const firstClass = toOccurrences([daily], lectureAdapter, { start: 0, end: sunday }, TIMETABLE_ZONE).occurrences[0];
        const renamed = updateChange([daily], lectureAdapter, { occurrence: firstClass, scope: 'all', changes: { values: { title: 'Programming I' } } }, TIMETABLE_ZONE);
        const examsOnly = defineChangeRule<Lecture>({ id: 'soon', types: ['exam'], judgesAhead: { hours: 48 }, check: () => true });
        const range = { start: berlinDate('2026-03-02', '00:00').getTime(), end: berlinDate('2026-03-09', '00:00').getTime() };
        const startedAt = performance.now();
        const verdict = await validateChange([daily], renamed, { adapter: lectureAdapter, rules: [examsOnly], range, timeZone: TIMETABLE_ZONE, weekStartsOn: 1, now: sunday });
        // Walked to the iteration cap, the same verdict took seconds.
        expect([verdict.allowed, performance.now() - startedAt < 1000]).toEqual([true, true]);
    });
});
