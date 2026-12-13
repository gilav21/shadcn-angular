import { describe, expect, it } from 'vitest';
import { apptAdapter, shiftAdapter } from './__fixtures__/adapters';
import { CLINIC_APPOINTMENTS, CLINIC_ZONE, jerusalem } from './__fixtures__/clinic-appointments';
import type { Appt } from './__fixtures__/clinic-appointments';
import { ROSTER_SHIFTS, ROSTER_ZONE, berlin } from './__fixtures__/hospital-roster';
import type { Shift } from './__fixtures__/hospital-roster';
import { findFreeSlots } from './free-slots';
import { toOccurrences } from './occurrences';
import type { Occurrence } from './occurrences';
import { applyWithRules } from './rule-actions';
import { suggestFixes } from './rule-suggest';
import { scoreChange, validateSchedule } from './rules';
import type { RulesOptions, RulesState, SchedulerRule } from './rules';
import { concurrency, maxMinutesPerPeriod, maxPerPeriod } from './rules-builtin';

const WEEK = { start: jerusalem(6, 0), end: jerusalem(13, 0) };
const MINUTE = 60_000;
const visit = (apptId: string, doctor: string, day: number, hour: number, minute = 0): Appt =>
    ({ apptId, doctor, start: jerusalem(day, hour, minute), end: jerusalem(day, hour, minute) + 30 * MINUTE, patientName: apptId, kind: 'first' });

function clinicState(rules: readonly SchedulerRule<Appt>[], items: readonly Appt[] = CLINIC_APPOINTMENTS, extra: Partial<RulesOptions<Appt>> = {}): RulesState<Appt> {
    const options: RulesOptions<Appt> = { adapter: apptAdapter, zone: CLINIC_ZONE, range: WEEK, weekStartsOn: 0, ...extra };
    return { occurrences: toOccurrences(items, apptAdapter, WEEK, CLINIC_ZONE).occurrences, rules, options };
}

const find = <T>(occurrences: readonly Occurrence<T>[], key: string): Occurrence<T> => occurrences.find(occurrence => occurrence.key === key) ?? occurrences[0];

describe('explainable violations, preferences and suggestions (T-40)', () => {
    it('a violation carries its value, bound, unit, level and instance, and its message says them in English and Hebrew', () => {
        const crowded = [...CLINIC_APPOINTMENTS, visit('x3', 'dr-a', 7, 9, 15)];
        const levels = [{ atLeast: 3, severity: 'error' as const, label: 'overbooked' }];
        const at = (locale: string) => validateSchedule(crowded, { adapter: apptAdapter, rules: [concurrency<Appt>({ dimension: 'doctor', levels })], range: WEEK, timeZone: CLINIC_ZONE, locale }).violations[0];
        const en = at('en');
        expect([en.value, en.bound, en.unit, en.level?.label, en.instanceId]).toEqual([3, 3, 'count', 'overbooked', `concurrency:doctor|0|dr-a|${jerusalem(7, 9, 15)}`]);
        expect([en.message, at('he').message]).toEqual([expect.stringMatching(/^dr-a: 3 of max 2 at once, /), expect.stringMatching(/^dr-a: 3 מתוך מקסימום 2 בו-זמנית, /)]);
        // Minutes read as hours and minutes, in each language's words.
        const hours = (locale: string) => validateSchedule(ROSTER_SHIFTS, { adapter: shiftAdapter, rules: [maxMinutesPerPeriod<Shift>({ dimension: 'worker', period: 'week', max: 45 * 60 })], range: { start: Date.parse(berlin(16, 0)), end: Date.parse(berlin(23, 0)) }, timeZone: ROSTER_ZONE, weekStartsOn: 1, locale })
            .violations.find(v => v.key === 'w11');
        const [inEnglish, inHebrew] = [hours('en'), hours('he')];
        expect([inEnglish?.unit, inEnglish?.bound, inEnglish?.message, inHebrew?.message])
            .toEqual(['minutes', 45 * 60, expect.stringMatching(/^w11: 46 h of max 45 h, /), expect.stringMatching(/^w11: 46 ש׳ מתוך מקסימום 45 ש׳, /)]);
    });

    it('scoreChange ranks a morning above an afternoon for a "prefers mornings" penalty, and findFreeSlots sorts by it', () => {
        const afternoons = [{ start: jerusalem(6, 12), end: jerusalem(6, 20), rrule: 'FREQ=DAILY', timeZone: CLINIC_ZONE }];
        const mornings = concurrency<Appt>({ dimension: 'doctor', during: afternoons, levels: [{ atLeast: 1, severity: 'info', label: 'afternoon', penalty: 5 }] });
        const state = clinicState([mornings]);
        // dr-b's Monday 13:00 visit: to Tuesday 09:00 saves its penalty, to Tuesday 18:00 keeps it, to 09:00 for another visit's place is the same.
        const monday = find(state.occurrences, 'appt-06');
        const moveTo = (start: number) => ({ remove: [monday.key], add: [{ ...monday, start, end: start + monday.end - monday.start }] });
        expect([scoreChange(state, moveTo(jerusalem(8, 9))), scoreChange(state, moveTo(jerusalem(8, 18)))]).toEqual([-5, 0]);
        // A level with no penalty costs nothing, however bad it is.
        const crowd = concurrency<Appt>({ dimension: 'doctor', levels: [{ atLeast: 2, severity: 'error' }] });
        expect(scoreChange(clinicState([crowd]), moveTo(jerusalem(8, 14)))).toBe(0);
        const slots = findFreeSlots({
            occurrences: state.occurrences, dimension: 'doctor', keys: ['dr-b'], duration: 45, range: { start: jerusalem(8, 8), end: jerusalem(8, 20) }, zone: CLINIC_ZONE, mode: 'all',
            score: slot => scoreChange(state, moveTo(slot.start)),
        });
        // Cheapest first (a slot reaching past noon is an afternoon one), equal costs in time order; the two clashing with dr-b's Tuesday visit are gone.
        const costs = slots.map(slot => scoreChange(state, moveTo(slot.start)));
        expect([slots[0].start, costs[0], costs.at(-1), slots.length]).toEqual([jerusalem(8, 8), -5, 0, 21]);
        expect(slots.every((slot, index) => index === 0 || costs[index - 1] < costs[index] || (costs[index - 1] === costs[index] && slots[index - 1].start < slot.start))).toBe(true);
    });

    it('a refused move is offered the nearest three free times for its doctor and the two doctors free at that time, the cheaper first', async () => {
        const blocking = concurrency<Appt>({ dimension: 'doctor', levels: [{ atLeast: 3, severity: 'error', actions: ['block', 'suggest'] }] });
        // dr-b would rather not see patients before noon.
        const notMornings = concurrency<Appt>({ id: 'not-mornings', dimension: 'doctor', levels: [{ atLeast: (key: string) => (key === 'dr-b' ? 1 : Number.POSITIVE_INFINITY), severity: 'info', penalty: 2 }], during: [{ start: jerusalem(6, 0), end: jerusalem(6, 12), rrule: 'FREQ=DAILY', timeZone: CLINIC_ZONE }] });
        const followUp = CLINIC_APPOINTMENTS.find(appt => appt.apptId === 'appt-03') ?? CLINIC_APPOINTMENTS[0];
        const moved = { ...followUp, start: jerusalem(7, 9, 5), end: jerusalem(7, 9, 25) };
        const refused = await applyWithRules(CLINIC_APPOINTMENTS, { kind: 'update', before: [followUp], after: [moved] }, { adapter: apptAdapter, rules: [blocking], range: WEEK, timeZone: CLINIC_ZONE });
        expect([refused.allowed, refused.refusedBy[0].actions]).toEqual([false, ['block', 'suggest']]);
        const doctors = (dimension: string) => (dimension === 'doctor' ? ['dr-a', 'dr-b', 'dr-c'] : []);
        const state = clinicState([blocking, notMornings], CLINIC_APPOINTMENTS, { keys: doctors });
        const occurrence = { ...find(state.occurrences, 'appt-03'), start: moved.start, end: moved.end };
        const day = { start: jerusalem(7, 7), end: jerusalem(7, 12) };
        const { times, keys } = suggestFixes({ state, occurrence, violation: refused.refusedBy[0], range: day });
        // 08:30 is 35 min away; its own 10:00, now free, 55; 08:00 65. dr-c costs nothing, dr-b its morning penalty.
        expect([times.map(slot => [slot.start, slot.end]), keys]).toEqual([[[jerusalem(7, 8, 30), jerusalem(7, 8, 50)], [jerusalem(7, 10), jerusalem(7, 10, 20)], [jerusalem(7, 8), jerusalem(7, 8, 20)]], ['dr-c', 'dr-b']]);
        // Fewer asked for; keys given in place of the rules' own; a busy key is never offered.
        const busyB = clinicState([blocking], [...CLINIC_APPOINTMENTS, visit('b1', 'dr-b', 7, 9)], { keys: doctors });
        expect(suggestFixes({ state: busyB, occurrence, violation: refused.refusedBy[0], n: 1, range: day })).toEqual({ times: [times[0]], keys: ['dr-c'] });
        expect(suggestFixes({ state, occurrence, violation: refused.refusedBy[0], keys: ['dr-a', 'dr-d'], range: day }).keys).toEqual(['dr-d']);
        // A visit that ends as the move starts leaves its doctor free.
        const touching = clinicState([blocking, notMornings], [...CLINIC_APPOINTMENTS, visit('c1', 'dr-c', 7, 8, 35)], { keys: doctors });
        expect(suggestFixes({ state: touching, occurrence, violation: refused.refusedBy[0], range: day }).keys).toEqual(['dr-c', 'dr-b']);
        // Two visits a day cost a little, three are refused. A third for dr-c on Monday: any time that Monday is refused again, Tuesday (one visit, so
        // two) only costs, and is offered; of the doctors, dr-a has three that Monday, dr-b one, dr-d none, so dr-d and then dr-b are.
        const daily = maxPerPeriod<Appt>({ dimension: 'doctor', period: 'day', measure: 'count', levels: [{ above: 1, severity: 'info' as const, penalty: 1 }, { above: 2, severity: 'error' as const, actions: ['block', 'suggest'] }] });
        const third = visit('c10', 'dr-c', 7, 14);
        const dayOfDrC = [...CLINIC_APPOINTMENTS, visit('c8', 'dr-c', 7, 8), visit('c9', 'dr-c', 7, 9), visit('c11', 'dr-c', 8, 9)];
        const capped = clinicState([daily], dayOfDrC);
        const overCap = validateSchedule([...dayOfDrC, third], { adapter: apptAdapter, rules: [daily], range: WEEK, timeZone: CLINIC_ZONE }).violations.find(v => v.key === 'dr-c' && v.level?.index === 1) ?? refused.refusedBy[0];
        const fixes = suggestFixes({ state: capped, occurrence: toOccurrences([third], apptAdapter, WEEK, CLINIC_ZONE).occurrences[0], violation: overCap, keys: ['dr-a', 'dr-b', 'dr-d'], range: { start: jerusalem(7, 7), end: jerusalem(9, 9) } });
        expect([overCap.level?.index, fixes.times.map(slot => slot.start), fixes.keys]).toEqual([1, [jerusalem(8, 0), jerusalem(8, 0, 30), jerusalem(8, 1)], ['dr-d', 'dr-b']]);
        // A doctor off duty, or on a blocked afternoon, is not free: the same windows and blocks as the free times.
        const offDuty = (key: string) => (key === 'dr-c' ? [] : [WEEK]);
        const away = [{ id: 'away', start: jerusalem(7, 8), end: jerusalem(7, 12), effect: 'block' as const, dimension: 'doctor', keys: ['dr-b'] }];
        expect([suggestFixes({ state, occurrence, violation: refused.refusedBy[0], range: day, windows: offDuty }).keys, suggestFixes({ state, occurrence, violation: refused.refusedBy[0], range: day, markings: away }).keys]).toEqual([['dr-b'], ['dr-c']]);
        // Without a range the state's is searched; keys that cost the same come in key order.
        const plain = clinicState([blocking]);
        expect(suggestFixes({ state: plain, occurrence, violation: refused.refusedBy[0], keys: ['dr-c', 'dr-e', 'dr-d'] })).toEqual({ times, keys: ['dr-c', 'dr-d', 'dr-e'] });
        // Two times as near (11:00 and 11:30 for 11:15) come cheaper first, then earlier first.
        const quarterPast = { ...occurrence, start: jerusalem(7, 11, 15), end: jerusalem(7, 11, 35) };
        const elevenOClock = concurrency<Appt>({ id: 'eleven-oclock', dimension: 'doctor', during: [{ start: jerusalem(7, 11), end: jerusalem(7, 11, 25) }], levels: [{ atLeast: 1, severity: 'info', penalty: 1 }] });
        const nearest = (rules: readonly SchedulerRule<Appt>[]) => suggestFixes({ state: clinicState(rules), occurrence: quarterPast, violation: refused.refusedBy[0], n: 2, range: day }).times.map(slot => slot.start);
        // dr-a is free at 11:15 but is the move's own doctor: never offered.
        expect(suggestFixes({ state, occurrence: quarterPast, violation: refused.refusedBy[0], range: day }).keys).toEqual(['dr-c', 'dr-b']);
        // A morning with room for one visit gives one time.
        expect(suggestFixes({ state, occurrence, violation: refused.refusedBy[0], range: { start: jerusalem(7, 8), end: jerusalem(7, 8, 30) } }).times.map(slot => slot.start)).toEqual([jerusalem(7, 8)]);
        // Asked for one, a tie at that distance still gives one.
        expect(suggestFixes({ state: clinicState([blocking]), occurrence: quarterPast, violation: refused.refusedBy[0], n: 1, range: day }).times.map(slot => slot.start)).toEqual([jerusalem(7, 11)]);
        // Asked for one where two are as near, the cheaper is the one.
        expect(suggestFixes({ state: clinicState([blocking, elevenOClock]), occurrence: quarterPast, violation: refused.refusedBy[0], n: 1, range: day }).times.map(slot => slot.start)).toEqual([jerusalem(7, 11, 30)]);
        expect([nearest([blocking]), nearest([blocking, elevenOClock])]).toEqual([[jerusalem(7, 11), jerusalem(7, 11, 30)], [jerusalem(7, 11, 30), jerusalem(7, 11)]]);
        // A level with no dimension has nothing to search; an item with no key of the dimension gets free keys only; no keys known, none offered.
        expect(suggestFixes({ state, occurrence, violation: { ...refused.refusedBy[0], dimension: undefined } })).toEqual({ times: [], keys: [] });
        // A count of none asks for nothing; a fraction is rounded down.
        expect([0, 1.5].map(n => suggestFixes({ state, occurrence, violation: refused.refusedBy[0], n, range: day }))).toEqual([{ times: [], keys: [] }, { times: [times[0]], keys: ['dr-c'] }]);
        const unassigned = { ...occurrence, dimensions: { doctor: [] } };
        expect(suggestFixes({ state, occurrence: unassigned, violation: refused.refusedBy[0], range: day })).toEqual({ times: [], keys: ['dr-c', 'dr-b'] });
        expect(suggestFixes({ state: clinicState([blocking]), occurrence, violation: refused.refusedBy[0], range: day }).keys).toEqual([]);
        // A visit two doctors share swaps only the refused one: with dr-b also full at 09:05, no other doctor for dr-a fixes it.
        const shared = { ...occurrence, dimensions: { doctor: ['dr-a', 'dr-b'] } };
        const fullB = clinicState([blocking], [...CLINIC_APPOINTMENTS, visit('b1', 'dr-b', 7, 9), visit('b2', 'dr-b', 7, 9)], { keys: doctors });
        expect(suggestFixes({ state: fullB, occurrence: shared, violation: refused.refusedBy[0], keys: ['dr-c', 'dr-d'], range: day }).keys).toEqual([]);
        expect(suggestFixes({ state: clinicState([blocking]), occurrence: shared, violation: refused.refusedBy[0], keys: ['dr-c', 'dr-d'], range: day }).keys).toEqual(['dr-c', 'dr-d']);
        // A zero-length item (a deadline) is offered instants.
        const instant = { ...occurrence, end: occurrence.start };
        // A doctor whose visit starts at that instant holds it.
        const startsThen = clinicState([blocking], [...CLINIC_APPOINTMENTS, visit('c1', 'dr-c', 7, 9, 5)], { keys: doctors });
        expect(suggestFixes({ state: startsThen, occurrence: instant, violation: refused.refusedBy[0], range: day }).keys).toEqual(['dr-b']);
        // So does a block that starts then, and a window that opens then is open.
        const awayFromThen = [{ id: 'away', start: instant.start, end: jerusalem(7, 12), effect: 'block' as const, dimension: 'doctor', keys: ['dr-b'] }];
        expect(suggestFixes({ state: startsThen, occurrence: instant, violation: refused.refusedBy[0], range: day, markings: awayFromThen }).keys).toEqual([]);
        const fromThen = (key: string, range: { start: number; end: number }) => (key === 'dr-b' ? [{ start: instant.start, end: jerusalem(7, 12) }].filter(each => each.start < range.end) : []);
        expect(suggestFixes({ state: startsThen, occurrence: instant, violation: refused.refusedBy[0], range: day, windows: fromThen }).keys).toEqual(['dr-b']);
        expect(suggestFixes({ state, occurrence: instant, violation: refused.refusedBy[0], n: 2, range: day }).times.map(slot => [slot.start, slot.end])).toEqual([[jerusalem(7, 8, 30), jerusalem(7, 8, 30)], [jerusalem(7, 10), jerusalem(7, 10)]]);
    });
});
