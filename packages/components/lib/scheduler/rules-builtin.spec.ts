import { describe, expect, it } from 'vitest';
import { SCHEDULER_EVENT_ADAPTER } from './adapter';
import { expandWindows } from './markings';
import type { Interval, SchedulerMarking } from './markings';
import { toOccurrences } from './occurrences';
import { evaluateRules, previewChange, validateSchedule } from './rules';
import type { RuleLevel, RulesOptions, SchedulerRule, SchedulerViolation } from './rules';
import type { OverlapConfig } from './rules-builtin';
import { measurePerPeriod, periodRange } from './rule-measures';
import { concurrency, coverage, defineRule, duration, maxMinutesPerPeriod, maxPerPeriod, minGap, noDoubleBooking, overlapRules, requireDimension, respectBlocks, withinWindows } from './rules-builtin';
import { apptAdapter, lectureAdapter, shiftAdapter } from './__fixtures__/adapters';
import { CLINIC_APPOINTMENTS, CLINIC_HOURS, CLINIC_LUNCH, CLINIC_ZONE, jerusalem } from './__fixtures__/clinic-appointments';
import type { Appt } from './__fixtures__/clinic-appointments';
import { ROSTER_SHIFTS, ROSTER_VACATION, ROSTER_ZONE, WARDS, berlin } from './__fixtures__/hospital-roster';
import type { Shift } from './__fixtures__/hospital-roster';
import { GROUP_SIZE, ROOM_SEATS, TIMETABLE_LECTURES, TIMETABLE_ZONE, berlinDate } from './__fixtures__/university-timetable';
import type { Lecture } from './__fixtures__/university-timetable';
import { presetReport } from './__fixtures__/preset-report';
import { PRESET_REPORT } from './__fixtures__/preset-report.snapshot';
import type { SchedulerEvent } from './types';
import { zonedParts } from './zoned';

const ROSTER_RANGE = { start: Date.parse('2026-03-15T23:00:00Z'), end: Date.parse('2026-03-29T00:00:00Z') };
const CLINIC_WEEK = { start: jerusalem(6, 0), end: jerusalem(13, 0) };
const iso = (at: number): string => new Date(at).toISOString();
const span = (range: Interval | undefined): string[] => (range ? [iso(range.start), iso(range.end)] : []);

function evaluate<T>(items: readonly T[], rules: readonly SchedulerRule<T>[], options: Omit<RulesOptions<T>, 'range'> & { range: Interval }): SchedulerViolation[] {
    const { occurrences } = toOccurrences(items, options.adapter, options.range, options.zone);
    return evaluateRules(occurrences, rules, options).violations;
}

const roster = (rules: readonly SchedulerRule<Shift>[], shifts: readonly Shift[] = ROSTER_SHIFTS, range: Interval = ROSTER_RANGE): SchedulerViolation[] =>
    evaluate(shifts, rules, { adapter: shiftAdapter, zone: ROSTER_ZONE, range, weekStartsOn: 1, markings: [ROSTER_VACATION] });

const clinic = (rules: readonly SchedulerRule<Appt>[], appointments: readonly Appt[] = CLINIC_APPOINTMENTS): SchedulerViolation[] =>
    evaluate(appointments, rules, { adapter: apptAdapter, zone: CLINIC_ZONE, range: CLINIC_WEEK, markings: CLINIC_LUNCH });

const nurse = (id: string, worker: string, from: string, to: string): Shift =>
    ({ id, workerId: worker, wardId: 'ward-a', startsAt: from, endsAt: to, role: 'nurse', breakMin: 30 });

describe('built-in rules', () => {
    it('T-10: on the roster they find exactly the double booking, the 8 h rest, the 46 h week and the unassigned shift', () => {
        const violations = roster([
            noDoubleBooking({ dimension: 'worker', severity: 'error' }),
            minGap({ dimension: 'worker', minutes: 11 * 60 }),
            maxMinutesPerPeriod({ dimension: 'worker', period: 'week', max: 40 * 60 }),
            requireDimension({ dimension: 'worker', severity: 'info' }),
        ]);
        expect(violations.map(v => ({ rule: v.ruleId, severity: v.severity, key: v.key, items: v.occurrenceKeys, range: span(v.range), value: v.value, bound: v.bound }))).toEqual([
            { rule: 'noDoubleBooking:worker', severity: 'error', key: 'w12', items: ['w12-18-split-c', 'w12-18-split-b'], range: ['2026-03-18T09:00:00.000Z', '2026-03-18T11:00:00.000Z'], value: 2, bound: 2 },
            { rule: 'minGap:worker', severity: 'warning', key: 'w06', items: ['w06-19-night', 'w06-20-late'], range: ['2026-03-20T05:00:00.000Z', '2026-03-20T13:00:00.000Z'], value: 480, bound: 660 },
            {
                rule: 'maxMinutesPerPeriod:worker:week', severity: 'warning', key: 'w11',
                items: ['w11-16-day', 'w11-17-day', 'w11-18-day', 'w11-19-day', 'w11-20-day', 'w11-21-extra'],
                range: ['2026-03-15T23:00:00.000Z', '2026-03-22T23:00:00.000Z'], value: 46 * 60, bound: 40 * 60,
            },
            { rule: 'requireDimension:worker', severity: 'info', key: undefined, items: ['open-21'], range: ['2026-03-21T07:00:00.000Z', '2026-03-21T15:00:00.000Z'], value: undefined, bound: undefined },
        ]);
        expect(violations.map(v => v.message)).toEqual([
            expect.stringMatching(/^w12 is double-booked, Wed, Mar 18, 10:00\s–\s12:00$/),
            expect.stringMatching(/^w06: 8 h between items, at least 11 h needed, Fri, Mar 20, 06:00\s–\s14:00$/),
            expect.stringMatching(/^w11: 46 h of max 40 h, Mar 16\s–\s22$/),
            expect.stringMatching(/^No worker assigned, Sat, Mar 21, 08:00\s–\s16:00$/),
        ]);
    });

    it('T-11: a weighted concurrency limit per room flags the 40-student group in the 30-seat room', () => {
        const firstWeek = { start: Date.parse('2026-03-01T23:00:00Z'), end: Date.parse('2026-03-08T23:00:00Z') };
        const seats = concurrency<Lecture>({
            dimension: 'room', weight: lecture => GROUP_SIZE[lecture.groupId], levels: [{ atLeast: room => ROOM_SEATS[room] + 1, severity: 'error' }],
        });
        const violations = evaluate(TIMETABLE_LECTURES, [seats], { adapter: lectureAdapter, zone: TIMETABLE_ZONE, range: firstWeek });
        expect(violations.map(v => [v.key, v.value, v.bound, span(v.range)])).toEqual([['R3', 40, 31, ['2026-03-04T08:00:00.000Z', '2026-03-04T09:30:00.000Z']]]);
        expect(violations[0].message).toMatch(/^R3: 40 of max 30 at once, Wed, Mar 4, 09:00\s–\s10:30$/);
    });

    it('concurrency levels: each item reports only the highest level it reaches, over the whole conflict', () => {
        const levels = concurrency<Shift>({
            dimension: 'worker',
            levels: [{ atLeast: 2, severity: 'warning', label: 'double' }, { atLeast: 3, severity: 'error', label: 'triple' }],
        });
        // w01: a, b and c reach three at 11:00–12:00 inside a 10:00–13:00 conflict; d and e are two at 15:30–16:00, f and g at 18:30–19:00.
        // w02: A is double-booked with B at 09:00–10:30, then B, C and D are three until 11:00; A never reaches three.
        const shifts = [
            nurse('a', 'w01', berlin(18, 8), berlin(18, 12)), nurse('b', 'w01', berlin(18, 10), berlin(18, 14)), nurse('c', 'w01', berlin(18, 11), berlin(18, 13)),
            nurse('d', 'w01', berlin(18, 15), berlin(18, 16)), nurse('e', 'w01', berlin(18, 15, 30), berlin(18, 17)),
            nurse('f', 'w01', berlin(18, 18), berlin(18, 19)), nurse('g', 'w01', berlin(18, 18, 30), berlin(18, 20)),
            nurse('A', 'w02', berlin(18, 9), berlin(18, 10, 30)), nurse('B', 'w02', berlin(18, 9), berlin(18, 12)),
            nurse('C', 'w02', berlin(18, 10, 30), berlin(18, 11)), nurse('D', 'w02', berlin(18, 10, 30), berlin(18, 11)),
        ];
        const at = (hour: number, minute = 0): string => iso(Date.parse(berlin(18, hour, minute)));
        const expected = [
            ['w01', 'triple', 3, ['a', 'b', 'c'], [at(10), at(13)]],
            ['w01', 'double', 2, ['d', 'e'], [at(15, 30), at(16)]],
            ['w01', 'double', 2, ['f', 'g'], [at(18, 30), at(19)]],
            ['w02', 'triple', 3, ['B', 'C', 'D'], [at(9), at(11)]],
            ['w02', 'double', 2, ['A'], [at(9), at(10, 30)]],
        ];
        expect(roster([levels], shifts).map(v => [v.key, v.level?.label, v.value, v.occurrenceKeys, span(v.range)])).toEqual(expected);
        // Bands that exclude each other report the same.
        const bands = concurrency<Shift>({
            dimension: 'worker',
            levels: [{ atLeast: 2, atMost: 2, severity: 'warning', label: 'double' }, { atLeast: 3, severity: 'error', label: 'triple' }],
        });
        expect(roster([bands], shifts).map(v => [v.key, v.level?.label, v.value, v.occurrenceKeys, span(v.range)])).toEqual(expected);
    });

    it('concurrency messages word the limit by the kind of level', () => {
        const three = [nurse('a', 'w01', berlin(18, 8), berlin(18, 12)), nurse('b', 'w01', berlin(18, 10), berlin(18, 14)), nurse('c', 'w01', berlin(18, 11), berlin(18, 13))];
        const message = (level: RuleLevel, weight?: (shift: Shift) => number): string =>
            roster([concurrency<Shift>({ dimension: 'worker', weight, levels: [level] })], three)[0].message;
        expect(message({ atLeast: 3, severity: 'error' })).toMatch(/^w01: 3 of max 2 at once, /);
        expect(message({ above: 2, severity: 'error' })).toMatch(/^w01: 3 of max 2 at once, /);
        // Half a seat each: 1.5 at once reaches a limit of 1.5, with no "max" below it.
        expect(message({ atLeast: 1.5, severity: 'error' }, () => 0.5)).toMatch(/^w01: 1\.5, limit of 1\.5 reached, /);
    });

    it('T-11: a co-taught class counts for each of its teachers', () => {
        const firstWeek = { start: Date.parse('2026-03-01T23:00:00Z'), end: Date.parse('2026-03-08T23:00:00Z') };
        const violations = evaluate(TIMETABLE_LECTURES, [noDoubleBooking<Lecture>({ dimension: 'teacher' })], { adapter: lectureAdapter, zone: TIMETABLE_ZONE, range: firstWeek });
        // CS102 (t-cohen and t-levi, 10:00–11:30) overlaps SE300 (t-levi, 11:00) on Tuesday: only t-levi is double-booked.
        expect(violations.map(v => [v.key, v.occurrenceKeys.map(key => key.split('@')[0]), span(v.range)]))
            .toEqual([['t-levi', ['CS102', 'SE300'], ['2026-03-03T10:00:00.000Z', '2026-03-03T10:30:00.000Z']]]);
    });

    it('T-12: withinWindows flags appointments outside the doctor\'s hours; duration flags too short and too long', () => {
        const hours = withinWindows<Appt>({
            dimension: 'doctor',
            windows: (doctor, range) => {
                const { from, to } = CLINIC_HOURS[doctor ?? ''];
                return expandWindows([{ start: jerusalem(6, from), end: jerusalem(6, to), rrule: 'FREQ=WEEKLY;BYDAY=SU,MO,TU,WE,TH', timeZone: CLINIC_ZONE }], range, CLINIC_ZONE);
            },
        });
        const outside = clinic([hours]);
        expect(outside.map(v => [v.key, v.occurrenceKeys])).toEqual([['dr-a', ['appt-05']]]);
        expect(outside[0].message).toMatch(/^dr-a: outside the available hours, Mon, Dec 7, 16:30\s–\s17:00$/);

        const lengths = clinic([duration<Appt>({ min: 25, max: 45 })]);
        expect(lengths.map(v => [v.occurrenceKeys[0], v.level?.label, v.value, v.bound])).toEqual([
            ['appt-03', 'tooShort', 20, 25],
            ['appt-08', 'tooLong', 60, 45],
            ['appt-11', 'tooShort', 20, 25],
        ]);
        expect(lengths.map(v => v.message)).toEqual(['20 min, shorter than 25 min', '1 h, longer than 45 min', '20 min, shorter than 25 min']);
        expect(clinic([duration<Appt>({ min: 25 })]).map(v => v.occurrenceKeys[0])).toEqual(['appt-03', 'appt-11']);
        expect(clinic([duration<Appt>({ max: 45 })]).map(v => v.occurrenceKeys[0])).toEqual(['appt-08']);
        // Each duration rule has its own instances: two of them never share an id.
        expect(clinic([duration<Appt>({ id: 'visit-length', max: 45 })]).map(v => v.instanceId.split('|').slice(0, 2))).toEqual([['visit-length', '0']]);
        // Levels in place of min and max: a follow-up under 25 min notifies, a visit over 45 min is refused.
        const tiers = duration<Appt>({ levels: [{ below: 25, severity: 'info', label: 'brief', actions: ['notify'] }, { above: 45, severity: 'error', label: 'overlong', actions: ['block'] }] });
        expect(clinic([tiers]).map(v => [v.occurrenceKeys[0], v.severity, v.actions, v.bound, v.message])).toEqual([
            ['appt-03', 'info', ['notify'], 25, '20 min, shorter than 25 min'],
            ['appt-08', 'error', ['block'], 45, '1 h, longer than 45 min'],
            ['appt-11', 'info', ['notify'], 25, '20 min, shorter than 25 min'],
        ]);
        // The message is always true: below an upper edge it is shorter, above a lower one longer, on an inclusive edge at its limit; a band names its upper edge.
        const said = (level: RuleLevel): string[] => clinic([duration<Appt>({ levels: [level] })]).map(v => `${v.occurrenceKeys[0]} ${v.message} (${v.bound})`);
        expect(said({ atMost: 25, severity: 'info' })).toEqual(['appt-03 20 min, shorter than 25 min (25)', 'appt-11 20 min, shorter than 25 min (25)']);
        expect(said({ atMost: 20, severity: 'info' })).toEqual(['appt-03 20 min, limit of 20 min reached (20)', 'appt-11 20 min, limit of 20 min reached (20)']);
        expect(said({ atLeast: 60, severity: 'info' })).toEqual(['appt-08 1 h, limit of 1 h reached (60)']);
        expect(said({ above: 45, below: 90, severity: 'info' })).toEqual(['appt-08 1 h, shorter than 1 h 30 min (90)']);
        expect(said({ atLeast: 15, below: 25, severity: 'info' })).toEqual(['appt-03 20 min, shorter than 25 min (25)', 'appt-11 20 min, shorter than 25 min (25)']);
        // A level with no edge flags every visit, each longer than nothing.
        const everyVisit = said({ severity: 'info' });
        expect([everyVisit.length, everyVisit.filter(line => line.endsWith(', longer than 0 min (0)')).length]).toEqual([CLINIC_APPOINTMENTS.length, CLINIC_APPOINTMENTS.length]);
    });

    it('T-9: respectBlocks flags items in a block that applies to them; shade never does', () => {
        const blocked = clinic([respectBlocks<Appt>()]);
        expect(blocked.map(v => [v.severity, v.key, v.dimension, v.occurrenceKeys])).toEqual([['error', 'dr-a', 'doctor', ['appt-04']]]);
        expect(blocked[0].message).toMatch(/^Blocked by Lunch, Mon, Dec 7, 12:15\s–\s12:45$/);
        expect(roster([respectBlocks<Shift>()]).map(v => v.occurrenceKeys)).toEqual([['w09-25-late']]);

        const shaded: SchedulerMarking[] = CLINIC_LUNCH.map(lunch => ({ ...lunch, effect: 'shade' }));
        const options = { adapter: apptAdapter, zone: CLINIC_ZONE, range: CLINIC_WEEK, markings: shaded };
        expect(evaluate(CLINIC_APPOINTMENTS, [respectBlocks<Appt>()], options)).toEqual([]);

        // An override moved into a block is flagged like any item.
        const roomBooked: SchedulerMarking = { id: 'r1-fair', start: berlinDate('2026-03-16', '13:00'), end: berlinDate('2026-03-16', '14:00'), effect: 'block', label: 'Career fair', dimension: 'room', keys: ['R1'] };
        const week = { start: Date.parse('2026-03-15T23:00:00Z'), end: Date.parse('2026-03-22T23:00:00Z') };
        const lectures = evaluate(TIMETABLE_LECTURES, [respectBlocks<Lecture>()], { adapter: lectureAdapter, zone: TIMETABLE_ZONE, range: week, markings: [roomBooked] });
        expect(lectures.map(v => [v.key, v.occurrenceKeys])).toEqual([['R1', [`CS101@${berlinDate('2026-03-16', '09:00').getTime()}`]]]);
        // A block on every room, without a label: each lecture is reported against its own room, the block by its id.
        const allRooms: SchedulerMarking = { ...roomBooked, id: 'fire-drill', label: undefined, keys: undefined };
        const drill = evaluate(TIMETABLE_LECTURES, [respectBlocks<Lecture>()], { adapter: lectureAdapter, zone: TIMETABLE_ZONE, range: week, markings: [allRooms] });
        expect(drill.map(v => v.key)).toEqual(['R1']);
        expect(drill[0].message).toMatch(/^Blocked by fire-drill, /);
        // A block on everything (a holiday) has no dimension and no key.
        const holiday = evaluate(TIMETABLE_LECTURES, [respectBlocks<Lecture>()], { adapter: lectureAdapter, zone: TIMETABLE_ZONE, range: week, markings: [{ ...allRooms, dimension: undefined }] });
        expect(holiday.map(v => [v.key, v.dimension])).toEqual([[undefined, undefined]]);
    });
});

describe('edge classes of the interval rules (T-13)', () => {
    const day = (from: string, to: string): [string, string] => [`2026-03-18T${from}:00+01:00`, `2026-03-18T${to}:00+01:00`];
    const pair = (a: [string, string], b: [string, string]): Shift[] => [nurse('a', 'w01', ...a), nurse('b', 'w01', ...b)];

    it.each([
        { name: 'touching (end == start)', shifts: pair(day('08', '12'), day('12', '16')), doubleBooked: 0, gap: 0 },
        { name: '1 ms overlap', shifts: [nurse('a', 'w01', '2026-03-18T08:00:00.000+01:00', '2026-03-18T12:00:00.001+01:00'), nurse('b', 'w01', ...day('12', '16'))], doubleBooked: 1, gap: undefined },
        { name: 'a zero-length item inside another', shifts: pair(day('08', '12'), day('10', '10')), doubleBooked: 1, gap: undefined },
        { name: 'a zero-length item at another\'s end', shifts: pair(day('08', '12'), day('12', '12')), doubleBooked: 0, gap: 0 },
        { name: 'an item inside a longer one: the gap counts from the longer one\'s end', shifts: [...pair(day('08', '20'), day('09', '10')), nurse('c', 'w01', ...day('20:30', '22'))], doubleBooked: 1, gap: 30 },
    ])('noDoubleBooking and minGap: $name', ({ shifts, doubleBooked, gap }) => {
        expect(roster([noDoubleBooking({ dimension: 'worker' })], shifts)).toHaveLength(doubleBooked);
        expect(roster([minGap({ dimension: 'worker', minutes: 60 })], shifts).map(v => v.value)).toEqual(gap === undefined ? [] : [gap]);
    });

    it('a night across midnight on the spring-forward night splits by the display zone\'s days', () => {
        // Sat 28 March 22:00 to Sun 29 March 06:00 Berlin: 2 h on Saturday, 5 h on Sunday (02:00–03:00 does not exist).
        const night = nurse('dst-night', 'w01', '2026-03-28T22:00:00+01:00', '2026-03-29T06:00:00+02:00');
        const range = { start: Date.parse('2026-03-27T23:00:00Z'), end: Date.parse('2026-03-29T22:00:00Z') };
        const violations = roster([maxMinutesPerPeriod({ dimension: 'worker', period: 'day', max: 4 * 60 })], [night], range);
        expect(violations.map(v => [v.value, span(v.range)])).toEqual([[5 * 60, ['2026-03-28T23:00:00.000Z', '2026-03-29T22:00:00.000Z']]]);
        // Where a day starts at 01:00 (Cairo, 24 April), the next day and month still start at midnight (Asuncion skipped
        // 1 October 2023's): a shift from 00:00 on the 25th, or 1 November, is that day's and month's, and a stay into
        // 00:30 on the 26th touches three days.
        const atNight = (zone: string, period: 'day' | 'month', shifts: Shift[]): (string | number)[][] => evaluate(shifts, [
            maxMinutesPerPeriod({ dimension: 'worker', period, max: 60 }),
            defineRule<Shift>({ id: 'days', groupBy: 'worker', measure: { days: 'withItems' }, window: { period: 'week' }, levels: [{ above: 2, severity: 'warning' }] }),
        ], { adapter: shiftAdapter, zone, range: { start: Date.parse('2023-09-01T00:00:00Z'), end: Date.parse('2026-05-04T00:00:00Z') }, weekStartsOn: 1 }).map(v => [v.ruleId, v.value ?? 0, ...span(v.range)]);
        expect(atNight('Africa/Cairo', 'day', [nurse('fri', 'w01', '2026-04-24T22:00:00+03:00', '2026-04-24T23:30:00+03:00'), nurse('sat', 'w01', '2026-04-25T00:00:00+03:00', '2026-04-25T01:00:00+03:00')]))
            .toEqual([['maxMinutesPerPeriod:worker:day', 90, '2026-04-23T22:00:00.000Z', '2026-04-24T21:00:00.000Z']]);
        expect(atNight('Africa/Cairo', 'day', [nurse('stay', 'w02', '2026-04-24T10:00:00+03:00', '2026-04-26T00:30:00+03:00')]).filter(([id]) => id === 'days'))
            .toEqual([['days', 3, '2026-04-19T22:00:00.000Z', '2026-04-26T21:00:00.000Z']]);
        expect(atNight('America/Asuncion', 'month', [nurse('oct', 'w03', '2023-10-31T23:00:00-03:00', '2023-10-31T23:50:00-03:00'), nurse('nov', 'w03', '2023-11-01T00:00:00-03:00', '2023-11-01T00:30:00-03:00')]))
            .toEqual([]);
    });

    it('withinWindows: an item ending at the window\'s end is inside; 1 ms past it is not', () => {
        const morning = withinWindows<Shift>({ windows: () => [{ start: Date.parse(berlin(18, 6)), end: Date.parse(berlin(18, 14)) }] });
        const shifts = [nurse('in', 'w01', berlin(18, 6), berlin(18, 14)), nurse('out', 'w02', berlin(18, 6), '2026-03-18T14:00:00.001+01:00')];
        expect(roster([morning], shifts).map(v => [v.key, v.occurrenceKeys])).toEqual([[undefined, ['out']]]);
    });

    it('respectBlocks: an item touching a block is clear; 1 ms into it is not', () => {
        const shifts = [nurse('before', 'w09', berlin(22, 16), berlin(23, 0)), nurse('into', 'w09', berlin(22, 16), '2026-03-23T00:00:00.001+01:00')];
        expect(roster([respectBlocks<Shift>()], shifts).map(v => v.occurrenceKeys)).toEqual([['into']]);
    });
});

describe('totals per period', () => {
    it('counts items by the day they start in the display zone', () => {
        const exams = maxPerPeriod<Lecture>({ dimension: 'group', period: 'day', max: 1, measure: 'count', severity: 'error' });
        const july = { start: Date.parse('2026-07-05T22:00:00Z'), end: Date.parse('2026-07-08T22:00:00Z') };
        const violations = evaluate(TIMETABLE_LECTURES.filter(lecture => lecture.kind === 'exam'), [exams], { adapter: lectureAdapter, zone: TIMETABLE_ZONE, range: july });
        // g1 has two exams on 6 July; g2's 00:30 exam is on 7 July in Berlin (6 July in UTC).
        expect(violations.map(v => [v.key, v.value, v.bound, v.unit])).toEqual([['g1', 2, 1, 'count']]);
        expect(violations[0].message).toMatch(/^g1: 2 of max 1, Jul 6$/);
        // The same limit as a level at 2 reads the same.
        const atTwo = maxPerPeriod<Lecture>({ dimension: 'group', period: 'day', measure: 'count', levels: [{ atLeast: 2, severity: 'error' }] });
        expect(evaluate(TIMETABLE_LECTURES.filter(lecture => lecture.kind === 'exam'), [atTwo], { adapter: lectureAdapter, zone: TIMETABLE_ZONE, range: july }).map(v => v.message))
            .toEqual([expect.stringMatching(/^g1: 2 of max 1, Jul 6$/)]);
    });

    it('sums minutes by the calendar month in the display zone', () => {
        // Tuesday 31 March and Wednesday 1 April share a week but not a month.
        const shifts = [nurse('mar', 'w01', '2026-03-31T08:00:00+02:00', '2026-03-31T16:00:00+02:00'), nurse('apr', 'w01', '2026-04-01T08:00:00+02:00', '2026-04-01T16:00:00+02:00')];
        const range = { start: Date.parse('2026-03-29T22:00:00Z'), end: Date.parse('2026-04-02T22:00:00Z') };
        const monthly = maxMinutesPerPeriod<Shift>({ dimension: 'worker', period: 'month', max: 10 * 60 });
        expect(roster([monthly], shifts, range)).toEqual([]);
        const overtime = nurse('mar-extra', 'w01', '2026-03-31T17:00:00+02:00', '2026-03-31T20:00:00+02:00');
        // A zero-length handover adds no minutes and is not listed among the items that make the total.
        const handover = nurse('handover', 'w01', '2026-03-31T16:00:00+02:00', '2026-03-31T16:00:00+02:00');
        expect(roster([monthly], [...shifts, overtime, handover], range).map(v => [v.value, v.occurrenceKeys, span(v.range)]))
            .toEqual([[11 * 60, ['mar', 'mar-extra'], ['2026-02-28T23:00:00.000Z', '2026-03-31T22:00:00.000Z']]]);
    });

    it('measurePerPeriod gives the totals the rule checks, for display; ctx.measure gives a custom rule the same', () => {
        const { occurrences } = toOccurrences(ROSTER_SHIFTS, shiftAdapter, ROSTER_RANGE, ROSTER_ZONE);
        const mondays = [Date.parse('2026-03-16T00:00:00+01:00'), Date.parse('2026-03-23T00:00:00+01:00')];
        // w11 works a 6 h Saturday on top of week 1; w12 splits Wednesday 18 March into two shifts.
        expect(measurePerPeriod(occurrences, { dimension: 'worker', period: 'week', zone: ROSTER_ZONE }).get('w11')).toEqual([{ periodStart: mondays[0], value: 46 * 60 }, { periodStart: mondays[1], value: 40 * 60 }]);
        expect(measurePerPeriod(occurrences, { dimension: 'worker', period: 'week', measure: 'count', zone: ROSTER_ZONE }).get('w12')).toEqual([{ periodStart: mondays[0], value: 6 }, { periodStart: mondays[1], value: 5 }]);
        // A night is counted on the day it starts, not on both.
        const night = toOccurrences([nurse('night', 'w01', '2026-03-16T22:00:00+01:00', '2026-03-17T06:00:00+01:00')], shiftAdapter, ROSTER_RANGE, ROSTER_ZONE).occurrences;
        expect(measurePerPeriod(night, { dimension: 'worker', period: 'day', measure: 'count', zone: ROSTER_ZONE }).get('w01')).toEqual([{ periodStart: mondays[0], value: 1 }]);
        const shortWeeks: SchedulerRule<Shift> = {
            id: 'short-weeks',
            lookaround: (range, clock) => periodRange(range, 'week', clock),
            check: ctx => [...ctx.measure({ dimension: 'worker', period: 'week' })].flatMap(([key, weeks]) =>
                weeks.filter(week => week.value < 40 * 60).map(week => ctx.violation({ key, message: `${key}: ${week.value / 60} h from ${iso(week.periodStart)}` }))),
        };
        // w09 is on vacation in week 2 but for one shift; the week starts on the options' Monday.
        expect(roster([shortWeeks]).map(v => v.message)).toEqual([`w09: 8 h from ${iso(mondays[1])}`]);
    });

    it('levels on a total report the highest level reached, with its own actions and message', () => {
        const hours = maxMinutesPerPeriod<Shift>({
            dimension: 'worker', period: 'week',
            levels: [
                { atLeast: 38 * 60, severity: 'warning', label: 'near', actions: ['notify'] },
                { above: 45 * 60, severity: 'error', label: 'over', actions: ['mark', 'block'], message: v => `${v.key} is over 45 h` },
            ],
        });
        const firstWeek = { start: ROSTER_RANGE.start, end: Date.parse('2026-03-22T23:00:00Z') };
        const violations = roster([hours], ROSTER_SHIFTS, firstWeek);
        expect(violations.find(v => v.key === 'w11')).toMatchObject({ severity: 'error', level: { index: 1, label: 'over' }, actions: ['mark', 'block'], message: 'w11 is over 45 h', bound: 45 * 60 });
        expect(violations.find(v => v.key === 'w01')).toMatchObject({ severity: 'warning', level: { index: 0, label: 'near' }, actions: ['notify'], value: 40 * 60 });
    });
});

describe('overlap levels and the overlap shorthand (T-30, T-31)', () => {
    // dr-a's two first visits at 09:00 and 09:10 on Monday overlap; a third at 09:15 and a fourth at 09:20 escalate.
    const third: Appt = { apptId: 'appt-x3', doctor: 'dr-a', start: jerusalem(7, 9, 15), end: jerusalem(7, 9, 45), patientName: 'Sara Amir', kind: 'first' };
    const fourth: Appt = { apptId: 'appt-x4', doctor: 'dr-a', start: jerusalem(7, 9, 20), end: jerusalem(7, 9, 50), patientName: 'Gil Navon', kind: 'first' };
    const three = [...CLINIC_APPOINTMENTS, third];
    const four = [...three, fourth];
    const at = (hour: number, minute: number): string => iso(jerusalem(7, hour, minute));
    const shown = (violations: readonly SchedulerViolation[]): unknown[] =>
        violations.map(v => [v.key, v.severity, v.actions, v.level?.label, v.value, v.occurrenceKeys, span(v.range)]);
    const reached = (violations: readonly SchedulerViolation[]): unknown[] => violations.map(v => [v.severity, v.actions, v.level?.label]);

    it('T-30: with levels, the third overlapping visit notifies and the fourth is refused, each visit at its highest level only', () => {
        const escalation = concurrency<Appt>({
            dimension: 'doctor',
            levels: [{ atLeast: 3, severity: 'info', label: 'notify', actions: ['notify'] }, { atLeast: 4, severity: 'error', label: 'block', actions: ['mark', 'block'] }],
        });
        expect(clinic([escalation])).toEqual([]);
        const notified = clinic([escalation], three);
        expect(shown(notified)).toEqual([['dr-a', 'info', ['notify'], 'notify', 3, ['appt-01', 'appt-02', 'appt-x3'], [at(9, 15), at(9, 30)]]]);
        expect(notified[0].message).toMatch(/^dr-a: 3 of max 2 at once, /);
        expect(shown(clinic([escalation], four))).toEqual([
            ['dr-a', 'error', ['mark', 'block'], 'block', 4, ['appt-01', 'appt-02', 'appt-x3', 'appt-x4'], [at(9, 15), at(9, 40)]],
        ]);
    });

    it('T-31: in the shorthand each action applies from its threshold on, at the highest severity reached', () => {
        const ladder = overlapRules<Appt>({ doctor: { markAt: 2, notifyAt: 3, blockAt: 4 } });
        expect([clinic(ladder), clinic(ladder, three), clinic(ladder, four)].map(reached)).toEqual([
            [['warning', ['mark'], 'mark']],
            [['warning', ['mark', 'notify'], 'notify']],
            [['error', ['mark', 'notify', 'block'], 'block']],
        ]);
        expect(clinic(ladder, three)[0].message).toMatch(/^dr-a: 3 of max 2 at once, /);
        // Blocking from two on still blocks three; a notice from three on does not lower it.
        expect(reached(clinic(overlapRules<Appt>({ doctor: { blockAt: 2, notifyAt: 3 } }), three))).toEqual([['error', ['mark', 'notify', 'block'], 'block']]);
        // Equal thresholds act together.
        expect(reached(clinic(overlapRules<Appt>({ doctor: { markAt: 2, notifyAt: 2 } })))).toEqual([['warning', ['mark', 'notify'], 'notify']]);
        expect(reached(clinic(overlapRules<Appt>({ doctor: { confirmAt: 2, notifyAt: 2 } })))).toEqual([['warning', ['mark', 'notify', 'confirm'], 'confirm']]);
        // A threshold per key: dr-a may see two patients at once, so only three are marked for her.
        const perDoctor = overlapRules<Appt>({ doctor: { markAt: doctor => (doctor === 'dr-a' ? 3 : 2), blockAt: 4 } });
        expect(clinic(perDoctor)).toEqual([]);
        expect(clinic(perDoctor, three).map(v => [v.key, v.severity, v.value])).toEqual([['dr-a', 'warning', 3]]);
        // A per-key lookup that finds nothing is no limit for that key, in the shorthand and in an explicit level alike.
        const seats: Record<string, number> = { 'dr-b': 2 };
        expect(clinic(overlapRules<Appt>({ doctor: { blockAt: doctor => seats[doctor] } }), four)).toEqual([]);
        expect(clinic([concurrency<Appt>({ dimension: 'doctor', levels: [{ atLeast: doctor => seats[doctor], severity: 'error' }] })], four)).toEqual([]);
    });

    it('T-31: a string acts at two at once, worded as a double booking; every dimension gets its rule; the server gets the same violations', () => {
        const blocked = clinic(overlapRules<Appt>({ doctor: 'block' }));
        expect(shown(blocked)).toEqual([['dr-a', 'error', ['mark', 'block'], 'block', 2, ['appt-01', 'appt-02'], [at(9, 10), at(9, 30)]]]);
        expect(blocked[0].message).toMatch(/^dr-a is double-booked, /);
        expect(clinic(overlapRules<Appt>({ doctor: { blockAt: 2 } }))).toEqual(blocked);
        expect(['notify', 'confirm', 'mark'].map(action => reached(clinic(overlapRules<Appt>({ doctor: action } as OverlapConfig))))).toEqual([
            [['info', ['notify'], 'notify']], [['warning', ['mark', 'confirm'], 'confirm']], [['warning', ['mark'], 'mark']],
        ]);
        // T-31's own shape: two dimensions, two rules.
        expect([...new Set(roster(overlapRules<Shift>({ worker: 'block', ward: { notifyAt: 3 } })).map(v => v.ruleId))]).toEqual(['overlap:worker', 'overlap:ward']);
        // No dimension configured, or one with no threshold, is no rule at all; a name the shorthand does not know (from JSON) throws.
        expect([overlapRules({}), overlapRules({ doctor: {} }), overlapRules({ doctor: { markAt: undefined } })]).toEqual([[], [], []]);
        expect(() => overlapRules(JSON.parse('{ "doctor": "warn" }') as OverlapConfig)).toThrow(/unknown action 'warn'/);
        expect(() => overlapRules(JSON.parse('{ "doctor": { "blokAt": 3, "markup": 2, "At": 2 } }') as OverlapConfig)).toThrow(/unknown thresholds blokAt, markup, At$/);
        // So does a value it cannot read: a setting that is neither, a threshold that is not a count of two or more (or a function).
        const built = (setting: string) => (): unknown => overlapRules(JSON.parse(`{ "doctor": ${setting} }`) as OverlapConfig);
        expect(built('3')).toThrow(/^overlapRules: doctor needs an action or thresholds$/);
        expect(built('null')).toThrow(/^overlapRules: doctor needs an action or thresholds$/);
        expect(built('{ "blockAt": null, "markAt": "2", "notifyAt": 1, "confirmAt": 2.5 }')).toThrow(/^overlapRules: blockAt, markAt, notifyAt, confirmAt must be a count of at least 2 or a function of the key$/);
        expect(overlapRules(JSON.parse('{ "doctor": { "confirmAt": 2 } }') as OverlapConfig).map(rule => rule.id)).toEqual(['overlap:doctor']);
        // validateSchedule on stored items, as a server runs it, reports what the scheduler shows for the same rules.
        const rules = overlapRules<Appt>({ doctor: { notifyAt: 3, blockAt: 4 } });
        const options = { adapter: apptAdapter, range: CLINIC_WEEK, timeZone: CLINIC_ZONE, markings: CLINIC_LUNCH };
        expect(validateSchedule(four, { ...options, rules }).violations).toEqual(clinic(rules, four));
    });

    it('previewChange names the level a change reaches and its actions; a custom rule\'s own actions pass through', () => {
        const happyHour: SchedulerRule<Appt> = {
            id: 'happy-hour',
            check: ctx => ctx.occurrences.filter(occurrence => occurrence.item.patientName === 'Sara Amir').map(occurrence => ctx.violation({ occurrences: [occurrence], message: 'Happy hour', actions: ['createHappyHour'] })),
        };
        const { occurrences } = toOccurrences(three, apptAdapter, CLINIC_WEEK, CLINIC_ZONE);
        const state = { occurrences, rules: [...overlapRules<Appt>({ doctor: { notifyAt: 3, blockAt: 4 } }), happyHour], options: { adapter: apptAdapter, zone: CLINIC_ZONE, range: CLINIC_WEEK } };
        expect(evaluateRules(occurrences, state.rules, state.options).violations.map(v => [v.ruleId, v.actions])).toEqual([
            ['overlap:doctor', ['notify']], ['happy-hour', ['createHappyHour']],
        ]);
        const [fourthAt] = toOccurrences([fourth], apptAdapter, CLINIC_WEEK, CLINIC_ZONE).occurrences;
        const diff = previewChange(state, { add: [fourthAt] });
        expect([diff.added.map(v => [v.level?.label, v.actions]), diff.removed.map(v => [v.level?.label, v.actions])]).toEqual([[['block', ['mark', 'notify', 'block']]], [['notify', ['notify']]]]);
    });
});

describe('combine and during (T-33)', () => {
    const visit = (apptId: string, doctor: string, hour: number, minute: number, minutes: number): Appt =>
        ({ apptId, doctor, start: jerusalem(7, hour, minute), end: jerusalem(7, hour, minute) + minutes * 60_000, patientName: apptId, kind: 'first' });
    const at = (hour: number, minute: number): string => iso(jerusalem(7, hour, minute));
    const reports = (violations: readonly SchedulerViolation[]): unknown[] => violations.map(v => [v.level?.label, v.occurrenceKeys, span(v.range)]);

    it('combine: highest reports each item at its highest matching level only, all at every level it matches, in every levelled rule', () => {
        // dr-a: 09:00 and 09:10 overlap from 09:10; a third at 09:15 makes three until 09:30.
        const three = [...CLINIC_APPOINTMENTS, visit('appt-x3', 'dr-a', 9, 15, 30)];
        const levels: RuleLevel[] = [{ atLeast: 2, severity: 'warning', label: 'double' }, { atLeast: 3, atMost: 4, severity: 'info', label: 'happy' }];
        const crowd = ['appt-01', 'appt-02', 'appt-x3'];
        expect(reports(clinic([concurrency<Appt>({ dimension: 'doctor', levels })], three))).toEqual([['happy', crowd, [at(9, 10), at(9, 40)]]]);
        // A later conflict that only doubles comes after the earlier one's every level.
        const later = [visit('p1', 'dr-a', 14, 0, 30), visit('p2', 'dr-a', 14, 0, 30)];
        expect(reports(clinic([concurrency<Appt>({ dimension: 'doctor', levels, combine: 'all' })], [...three, ...later]))).toEqual([
            ['double', crowd, [at(9, 10), at(9, 40)]],
            ['happy', crowd, [at(9, 15), at(9, 30)]],
            ['double', ['p1', 'p2'], [at(14, 0), at(14, 30)]],
        ]);
        const long: RuleLevel[] = [{ above: 45, severity: 'warning', label: 'long' }, { above: 55, severity: 'error', label: 'very long' }];
        expect(clinic([duration<Appt>({ levels: long })]).map(v => v.level?.label)).toEqual(['very long']);
        expect(clinic([duration<Appt>({ levels: long, combine: 'all' })]).map(v => v.level?.label)).toEqual(['very long', 'long']);
        const shifts = [nurse('a', 'w01', berlin(18, 6), berlin(18, 10)), nurse('b', 'w01', berlin(18, 10, 30), berlin(18, 14))];
        const rest: RuleLevel[] = [{ below: 60, severity: 'error', label: 'critical' }, { below: 120, severity: 'warning', label: 'short' }];
        expect(roster([minGap<Shift>({ dimension: 'worker', levels: rest, combine: 'all' })], shifts).map(v => v.level?.label)).toEqual(['critical', 'short']);
        const week: RuleLevel[] = [{ atLeast: 38 * 60, severity: 'warning', label: 'near' }, { above: 45 * 60, severity: 'error', label: 'over' }];
        const firstWeek = { start: ROSTER_RANGE.start, end: Date.parse('2026-03-22T23:00:00Z') };
        const totals = (combine?: 'all'): unknown[] => roster([maxMinutesPerPeriod<Shift>({ dimension: 'worker', period: 'week', levels: week, combine })], ROSTER_SHIFTS, firstWeek)
            .filter(v => v.key === 'w11').map(v => v.level?.label);
        expect([totals(), totals('all')]).toEqual([['over'], ['over', 'near']]);
    });

    it('during: a rule counts only inside its windows, so an overlap outside them is none and one across their edge is clipped to it', () => {
        // Weekday afternoons 15:00–16:00 (Sunday to Thursday in Israel).
        const afternoons = [{ start: jerusalem(6, 15), end: jerusalem(6, 16), rrule: 'FREQ=WEEKLY;BYDAY=SU,MO,TU,WE,TH', timeZone: CLINIC_ZONE }];
        // dr-b: two visits overlap 14:00–14:20, before the window; two more overlap 14:45–15:10, across its start.
        const extra = [visit('m1', 'dr-b', 14, 0, 20), visit('m2', 'dr-b', 14, 0, 20), visit('a1', 'dr-b', 14, 30, 60), visit('a2', 'dr-b', 14, 45, 25)];
        const overlaps = (during?: typeof afternoons): unknown[] => clinic([noDoubleBooking<Appt>({ dimension: 'doctor', during })], [...CLINIC_APPOINTMENTS, ...extra])
            .filter(v => v.key === 'dr-b').map(v => [v.occurrenceKeys, span(v.range)]);
        expect(overlaps()).toEqual([[['m1', 'm2'], [at(14, 0), at(14, 20)]], [['a1', 'a2'], [at(14, 45), at(15, 10)]]]);
        expect(overlaps(afternoons)).toEqual([[['a1', 'a2'], [at(15, 0), at(15, 10)]]]);
        // A visit through two windows on one day is one item: counted once, and never its own neighbour.
        const twoAfternoons = [{ start: jerusalem(7, 15), end: jerusalem(7, 15, 30) }, { start: jerusalem(7, 15, 45), end: jerusalem(7, 16) }];
        const through = visit('t1', 'dr-b', 15, 0, 60);
        const daily = maxPerPeriod<Appt>({ dimension: 'doctor', period: 'day', measure: 'count', max: 1, during: twoAfternoons });
        expect(clinic([daily], [...CLINIC_APPOINTMENTS, through, visit('t2', 'dr-b', 15, 50, 5)]).map(v => [v.value, v.occurrenceKeys])).toEqual([[2, ['t1', 't2']]]);
        // Through windows on two days, it is still counted once: on the day its first part starts.
        const aroundMidnight = [{ start: jerusalem(7, 23, 30), end: jerusalem(8, 0) }, { start: jerusalem(8, 1), end: jerusalem(8, 2) }];
        const none = maxPerPeriod<Appt>({ dimension: 'doctor', period: 'day', measure: 'count', max: 0, during: aroundMidnight });
        expect(clinic([none], [visit('late', 'dr-b', 23, 0, 180)]).map(v => [v.value, v.occurrenceKeys, span(v.range)])).toEqual([[1, ['late'], [iso(jerusalem(7, 0)), iso(jerusalem(8, 0))]]]);
        expect(clinic([minGap<Appt>({ dimension: 'doctor', minutes: 30, during: twoAfternoons })], [...CLINIC_APPOINTMENTS, through])).toEqual([]);
        const minutes = maxMinutesPerPeriod<Appt>({ dimension: 'doctor', period: 'day', max: 40, during: twoAfternoons });
        expect(clinic([minutes], [through]).map(v => [v.value, v.occurrenceKeys])).toEqual([[45, ['t1']]]);
        // Its length is the time inside the windows: 30 + 15 minutes, over the span of its parts.
        expect(clinic([duration<Appt>({ max: 40, during: twoAfternoons })], [through]).map(v => [v.value, span(v.range)])).toEqual([[45, [at(15, 0), at(16, 0)]]]);
        // A per-item rule judges the item once, whatever it returns per part; a gap is looked for only inside the windows.
        const flag: SchedulerRule<Appt> = { id: 'flag', perItem: true, during: twoAfternoons, check: ctx => ctx.occurrences.map(o => ctx.violation({ occurrences: [o], instanceId: `flag|${o.key}` })) };
        const perItem = clinic([requireDimension<Appt>({ dimension: 'room', during: twoAfternoons }), flag], [through]);
        expect(perItem.map(v => [v.ruleId, span(v.range)])).toEqual([['requireDimension:room', [at(15, 0), at(16, 0)]], ['flag', []]]);
        // Two visits flagged at the same instant stay two, though a rule's default ids for them are the same.
        const startFlag: SchedulerRule<Appt> = { id: 'start-flag', during: twoAfternoons, check: ctx => ctx.occurrences.map(o => ctx.violation({ occurrences: [o] })) };
        expect(clinic([startFlag], [visit('v1', 'dr-b', 15, 0, 20), visit('v2', 'dr-c', 15, 0, 20)]).map(v => v.occurrenceKeys)).toEqual([['v1'], ['v2']]);
        // A window that began before the view is scanned from the view's start.
        const night = { start: jerusalem(5, 22), end: jerusalem(6, 2) };
        const staffed = clinic([coverage<Appt>({ dimension: 'doctor', min: 2, during: [night, ...twoAfternoons] })], [through]);
        expect(staffed.map(v => [v.value, span(v.range)])).toEqual([[0, [iso(jerusalem(6, 0)), iso(jerusalem(6, 2))]], [1, [at(15, 0), at(15, 30)]], [1, [at(15, 45), at(16, 0)]]]);
        // The windows are the rule's own, however it got them.
        expect(clinic([{ ...coverage<Appt>({ dimension: 'doctor', min: 2 }), during: [night, ...twoAfternoons] }], [through])).toEqual(staffed);
        // An item from before the view is cut by the windows it crossed there too: the verdict does not depend on the view.
        const workday = [{ start: jerusalem(6, 9), end: jerusalem(6, 17), rrule: 'FREQ=DAILY', timeZone: CLINIC_ZONE }];
        const overnight: Appt = { ...through, apptId: 'overnight', start: jerusalem(6, 10), end: jerusalem(7, 12) };
        const monday = { start: jerusalem(7, 0), end: jerusalem(8, 0) };
        const long = evaluate([overnight], [duration<Appt>({ max: 8 * 60, during: workday })], { adapter: apptAdapter, zone: CLINIC_ZONE, range: monday });
        expect(long.map(v => v.value)).toEqual([7 * 60 + 3 * 60]);
        const unassigned = evaluate([overnight], [requireDimension<Appt>({ dimension: 'room', during: workday })], { adapter: apptAdapter, zone: CLINIC_ZONE, range: monday });
        expect(unassigned.map(v => span(v.range))).toEqual([[iso(jerusalem(6, 10)), iso(jerusalem(7, 12))]]);
    });
});

describe('defineRule (T-34)', () => {
    it('the presets report what they reported before they became defineRule presets', () => {
        expect(presetReport()).toEqual(PRESET_REPORT);
    });

    it('each preset equals its defineRule spelling', () => {
        const pairs: [SchedulerRule<Shift>, SchedulerRule<Shift>][] = [
            [noDoubleBooking<Shift>({ dimension: 'worker', severity: 'error' }),
                defineRule<Shift>({ id: 'noDoubleBooking:worker', groupBy: 'worker', measure: { concurrent: 'count' }, levels: [{ atLeast: 2, severity: 'error' }] })],
            [minGap<Shift>({ dimension: 'worker', minutes: 11 * 60 }),
                // A measure key given as undefined is no measure.
                defineRule<Shift>({ id: 'minGap:worker', groupBy: 'worker', measure: { gap: 'minutes', concurrent: undefined }, levels: [{ below: 11 * 60, severity: 'warning' }] })],
            [maxMinutesPerPeriod<Shift>({ dimension: 'worker', period: 'week', max: 40 * 60 }),
                defineRule<Shift>({ id: 'maxMinutesPerPeriod:worker:week', groupBy: 'worker', measure: { total: 'minutes' }, window: { period: 'week' }, levels: [{ above: 40 * 60, severity: 'warning' }] })],
            [coverage<Shift>({ dimension: 'ward', min: 2, severity: 'error' }),
                defineRule<Shift>({ id: 'coverage:ward', groupBy: 'ward', measure: { concurrent: 'count', includeEmpty: true }, levels: [{ below: 2, severity: 'error' }] })],
            [duration<Shift>({ min: 5 * 60, max: 8 * 60 }),
                defineRule<Shift>({ id: 'duration', measure: { duration: 'minutes' }, levels: [{ below: 5 * 60, severity: 'warning', label: 'tooShort' }, { above: 8 * 60, severity: 'warning', label: 'tooLong' }] })],
        ];
        for (const [preset, spelled] of pairs) expect(roster([spelled])).toEqual(roster([preset]));
        const seats = { atLeast: (room: string) => ROOM_SEATS[room] + 1, severity: 'error' as const };
        const timetable = (rule: SchedulerRule<Lecture>): SchedulerViolation[] =>
            evaluate(TIMETABLE_LECTURES, [rule], { adapter: lectureAdapter, zone: TIMETABLE_ZONE, range: { start: Date.parse('2026-03-01T23:00:00Z'), end: Date.parse('2026-03-08T23:00:00Z') } });
        expect(timetable(defineRule<Lecture>({ id: 'concurrency:room', groupBy: 'room', measure: { concurrent: { weight: lecture => GROUP_SIZE[lecture.groupId] } }, levels: [seats] })))
            .toEqual(timetable(concurrency<Lecture>({ dimension: 'room', weight: lecture => GROUP_SIZE[lecture.groupId], levels: [seats] })));
    });

    it('measuring empty time, a level with only an upper edge flags too few at once as runs with no items; each level reached has its own runs', () => {
        // Ward A, 06:00-14:00: one nurse, then three, then two, then none.
        const shifts = [nurse('a', 'w01', berlin(17, 6), berlin(17, 10)), nurse('b', 'w02', berlin(17, 8), berlin(17, 12)), nurse('c', 'w03', berlin(17, 8), berlin(17, 12))];
        const range = { start: Date.parse(berlin(17, 6)), end: Date.parse(berlin(17, 14)) };
        const at = (hour: number): string => iso(Date.parse(berlin(17, hour)));
        const runs = (rule: SchedulerRule<Shift>) => roster([rule], shifts, range).map(v => [v.level?.label, ...span(v.range), v.value, v.bound, v.occurrenceKeys.length]);
        const staffing = defineRule<Shift>({
            id: 'staffing', groupBy: 'ward', measure: { concurrent: 'count', includeEmpty: true }, combine: 'all',
            levels: [{ below: 2, severity: 'warning', label: 'thin' }, { below: 1, severity: 'error', label: 'empty' }, { atLeast: 3, severity: 'info', label: 'crowded' }],
        });
        expect(runs(staffing)).toEqual([
            ['thin', at(6), at(8), 1, 2, 0],
            ['crowded', at(8), at(10), 3, 3, 3],
            ['empty', at(12), at(14), 0, 1, 0],
            ['thin', at(12), at(14), 0, 2, 0],
        ]);
        // With the highest level only, three at once is crowded, not also few: one level per value.
        const highest = defineRule<Shift>({
            id: 'highest', groupBy: 'ward', measure: { concurrent: 'count', includeEmpty: true },
            levels: [{ atLeast: 3, severity: 'info', label: 'crowded' }, { atMost: 3, severity: 'warning', label: 'few' }],
        });
        expect(runs(highest)).toEqual([['few', at(6), at(8), 1, 3, 0], ['crowded', at(8), at(10), 3, 3, 3], ['few', at(10), at(14), 0, 3, 0]]);
        // And the other way round: where too few outranks a level with no edge, the items' stretch is not reported.
        const outranked = defineRule<Shift>({
            id: 'outranked', groupBy: 'ward', measure: { concurrent: 'count', includeEmpty: true },
            levels: [{ severity: 'info', label: 'any' }, { below: 2, severity: 'warning', label: 'thin' }],
        });
        expect(runs(outranked)).toEqual([['thin', at(6), at(8), 1, 2, 0], ['any', at(8), at(12), 3, 0, 3], ['thin', at(12), at(14), 0, 2, 0]]);
        // Weighed, W01 counts twice: below 3 from 10:00 on is one run, reporting its least.
        const weight = (shift: Shift): number => (shift.workerId === 'w01' ? 2 : 1);
        const weighed = defineRule<Shift>({ id: 'weighed', groupBy: 'ward', measure: { concurrent: { weight }, includeEmpty: true }, levels: [{ below: 3, severity: 'warning' }] });
        expect(runs(weighed)).toEqual([[undefined, at(6), at(8), 2, 3, 0], [undefined, at(10), at(14), 0, 3, 0]]);
        // Fractional weights: when the last item ends, nobody is there, exactly.
        const fractions = (shift: Shift): number => (shift.workerId === 'w01' ? 0.1 : 0.2);
        const nobody = defineRule<Shift>({ id: 'nobody', groupBy: 'ward', measure: { concurrent: { weight: fractions }, includeEmpty: true }, levels: [{ atMost: 0, severity: 'error', label: 'nobody' }] });
        expect(runs(nobody)).toEqual([['nobody', at(12), at(14), 0, 0, 0]]);
        // A band (one or two at once) has a lower edge, so it is reported on the items' stretches.
        const band = defineRule<Shift>({ id: 'band', groupBy: 'ward', measure: { concurrent: 'count', includeEmpty: true }, levels: [{ atLeast: 1, below: 3, severity: 'info', label: 'band' }] });
        expect(runs(band)).toEqual([['band', at(6), at(8), 1, 1, 1], ['band', at(10), at(12), 2, 1, 2]]);
        const exclusive = defineRule<Shift>({ id: 'band', groupBy: 'ward', measure: { concurrent: 'count', includeEmpty: true }, levels: [{ above: 0, below: 3, severity: 'info', label: 'band' }] });
        expect(runs(exclusive)).toEqual([['band', at(6), at(8), 1, 0, 1], ['band', at(10), at(12), 2, 0, 2]]);
        // A zero-length item covers no time, on the stretches as in the gaps: the ward is empty throughout.
        const presentOrNot = defineRule<Shift>({
            id: 'present', groupBy: 'ward', measure: { concurrent: 'count', includeEmpty: true },
            levels: [{ below: 1, severity: 'warning', label: 'empty' }, { atLeast: 1, severity: 'info', label: 'present' }],
        });
        expect(roster([presentOrNot], [nurse('z', 'w05', berlin(17, 10), berlin(17, 10))], range).map(v => [v.level?.label, ...span(v.range), v.value]))
            .toEqual([['empty', at(6), at(14), 0]]);
        // A bound that changes on the hour inside an item, or before the range an item crosses, is read at the same instants by
        // both: one level per value. At noon, where an item ends, it falls back to 1: nothing is there to reach it.
        const tenOClock = Date.parse(berlin(17, 10));
        const noon = Date.parse(berlin(17, 12));
        const shifting = defineRule<Shift>({
            id: 'shifting', groupBy: 'ward', measure: { concurrent: 'count', includeEmpty: true },
            levels: [{ atLeast: (...[, instant]: [string, number]) => (instant < range.start || (instant >= tenOClock && instant < noon) ? 5 : 1), severity: 'info', label: 'staffed' }, { below: 2, severity: 'warning', label: 'thin' }],
        });
        const crossing = [nurse('e', 'w05', berlin(17, 4), berlin(17, 7)), nurse('d', 'w04', berlin(17, 8), berlin(17, 12))];
        expect(roster([shifting], crossing, range).map(v => [v.level?.label, ...span(v.range), v.value, v.occurrenceKeys.length]))
            .toEqual([['staffed', at(6), at(7), 1, 1], ['thin', at(7), at(8), 0, 0], ['staffed', at(8), at(10), 1, 1], ['thin', at(10), at(14), 0, 0]]);
        // A level with no edge at all flags every stretch of items, not the empty time.
        const any = defineRule<Shift>({ id: 'any', groupBy: 'ward', measure: { concurrent: 'count', includeEmpty: true }, levels: [{ severity: 'info' }] });
        expect(runs(any)).toEqual([[undefined, at(6), at(12), 3, 0, 3]]);
        // Without empty time, `concurrency` reports a too-few level on the stretches with items, holding them.
        expect(runs(concurrency<Shift>({ dimension: 'ward', levels: [{ below: 2, severity: 'info' }] }))).toEqual([[undefined, at(6), at(8), 1, 2, 1]]);
        // ... and keeps the order of the keys with items, whatever the key universe's order.
        const wardB = [{ ...nurse('e', 'w05', berlin(17, 8), berlin(17, 10)), wardId: 'ward-b' }, { ...nurse('f', 'w06', berlin(17, 8), berlin(17, 10)), wardId: 'ward-b' }];
        const byWard = evaluate([...shifts, ...wardB], [noDoubleBooking<Shift>({ dimension: 'ward' })], { adapter: shiftAdapter, zone: ROSTER_ZONE, range, keys: () => ['ward-b', 'ward-a'] });
        expect(byWard.map(v => v.key)).toEqual(['ward-a', 'ward-b']);
        // Weighed items at a limit of one are counted, never double-booked.
        const weighedPair = concurrency<Shift>({ dimension: 'ward', weight: () => 1, levels: [{ atLeast: 2, severity: 'warning' }] });
        expect(roster([weighedPair], shifts, range).map(v => v.message)).toEqual([expect.stringMatching(/^ward-a: 3 of max 1 at once, /)]);
    });
});

describe('rule options', () => {
    it('types and when select the items a rule sees; a message override replaces the default', () => {
        const firstOnly = noDoubleBooking<Appt>({ dimension: 'doctor', types: ['first'], message: v => `${v.key} has two first visits at once` });
        expect(clinic([firstOnly]).map(v => v.message)).toEqual(['dr-a has two first visits at once']);
        const notDana = noDoubleBooking<Appt>({ dimension: 'doctor', when: appt => appt.patientName !== 'Dana Levi', message: 'overbooked' });
        expect(clinic([notDana])).toEqual([]);
        expect(clinic([noDoubleBooking<Appt>({ dimension: 'doctor', message: 'overbooked' })]).map(v => v.message)).toEqual(['overbooked']);
        // A dimension the adapter does not map has no keys, so nothing is double-booked in it.
        expect(clinic([noDoubleBooking<Appt>({ dimension: 'room' })])).toEqual([]);
        const followUpsOnly = noDoubleBooking<Appt>({ dimension: 'doctor', types: ['follow-up'] });
        expect(clinic([followUpsOnly])).toEqual([]);
    });

    it('requireDimension names the dimension or the label given', () => {
        const event: SchedulerEvent = { id: 'e', title: 'Planning', start: '2026-03-18T09:00:00Z', end: '2026-03-18T10:00:00Z' };
        const range = { start: Date.parse('2026-03-18T00:00:00Z'), end: Date.parse('2026-03-19T00:00:00Z') };
        const [violation] = evaluate([event], [requireDimension<SchedulerEvent>({ dimension: 'calendar', label: 'calendar owner' })], { adapter: SCHEDULER_EVENT_ADAPTER, zone: 'UTC', range });
        expect(violation.message).toMatch(/^No calendar owner assigned, /);
    });

    it('minGap with a pair function uses the pair\'s own minimum', () => {
        const travel = minGap<Shift>({ dimension: 'worker', minutes: (previous, next) => (previous.wardId === next.wardId ? 0 : 60) });
        const shifts = [nurse('a', 'w01', berlin(18, 6), berlin(18, 10)), { ...nurse('b', 'w01', berlin(18, 10, 30), berlin(18, 14)), wardId: 'ward-c' }];
        expect(roster([travel], shifts).map(v => [v.value, v.bound])).toEqual([[30, 60]]);
        expect(roster([travel], [shifts[0], { ...shifts[1], wardId: 'ward-a' }])).toEqual([]);
        // A travel table that does not know the way is no limit for that pair.
        const table: Record<string, number> = { 'ward-c': 60 };
        const byTable = minGap<Shift>({ dimension: 'worker', minutes: (...[, next]) => table[next.wardId] });
        expect([roster([byTable], shifts).map(v => v.bound), roster([byTable], [shifts[0], { ...shifts[1], wardId: 'ward-b' }])]).toEqual([[60], []]);
        // Asymmetric: the way out to Ward C takes an hour, the way back a quarter of one; the function gets the pair in time order.
        const oneWay = minGap<Shift>({ dimension: 'worker', minutes: (...[, next]) => (next.wardId === 'ward-c' ? 60 : 15) });
        expect(roster([oneWay], shifts).map(v => [v.value, v.bound])).toEqual([[30, 60]]);
        expect(roster([oneWay], [{ ...shifts[0], wardId: 'ward-c' }, { ...shifts[1], wardId: 'ward-a' }])).toEqual([]);
        // Of two upper-bound levels, the tighter one ranks higher wherever it is listed: a 30 min gap is critical.
        const tiers = minGap<Shift>({ dimension: 'worker', levels: [{ below: 60, severity: 'error', label: 'critical' }, { below: 120, severity: 'warning', label: 'short' }] });
        expect(roster([tiers], shifts).map(v => [v.level?.label, v.bound])).toEqual([['critical', 60]]);
        // A band level (at least 15 min, below 45 min) names the time needed, not its floor.
        const band = minGap<Shift>({ dimension: 'worker', levels: [{ atLeast: 15, below: 45, severity: 'info' }] });
        expect(roster([band], shifts).map(v => v.message)).toEqual([expect.stringMatching(/^w01: 30 min between items, at least 45 min needed, /)]);
        // The upper edge may be inclusive; a level with no upper edge names its floor.
        const gapWith = (level: RuleLevel): number | undefined => roster([minGap<Shift>({ dimension: 'worker', levels: [level] })], shifts)[0].bound;
        expect([gapWith({ atLeast: 15, atMost: 44, severity: 'info' }), gapWith({ atLeast: 15, severity: 'info' })]).toEqual([44, 15]);
    });
});

describe('coverage (T-22)', () => {
    const hourOf = (at: number): number => zonedParts(at, ROSTER_ZONE).hour;
    // Ward A needs 3 nurses at night; Ward C needs 2 from 07:00; every ward needs 1.
    const minimum = (ward: string, at: number): number => {
        if (ward === 'ward-a' && (hourOf(at) >= 22 || hourOf(at) < 6)) return 3;
        return ward === 'ward-c' && hourOf(at) >= 7 ? 2 : 1;
    };
    const tuesdayMorning = { start: Date.parse(berlin(17, 0)), end: Date.parse(berlin(17, 8)) };
    // The key universe lists Ward D twice: it is still one ward.
    const options: RulesOptions<Shift> = { adapter: shiftAdapter, zone: ROSTER_ZONE, range: tuesdayMorning, weekStartsOn: 1, keys: () => [...WARDS, 'ward-d', 'ward-d'] };
    const rules = [coverage<Shift>({ dimension: 'ward', min: minimum })];
    const { occurrences } = toOccurrences(ROSTER_SHIFTS, shiftAdapter, tuesdayMorning, ROSTER_ZONE);
    const gaps = (violations: readonly SchedulerViolation[]) => violations.map(v => [v.key, ...span(v.range), v.value, v.bound, v.occurrenceKeys.length]);

    it('reports each run below the minimum as a violation of the ward alone, with its exact range, listed by key', () => {
        // Three night nurses in Ward A is a conflict of its items: it stays out of byKey.
        const crowded = concurrency<Shift>({ dimension: 'ward', levels: [{ atLeast: 3, severity: 'info' }] });
        expect(evaluateRules(occurrences, [crowded, ...rules], options).byKey.get('ward')?.get('ward-a')?.map(v => v.ruleId)).toEqual(['coverage:ward']);
        const { violations, byKey } = evaluateRules(occurrences, rules, options);
        // Ward A: w03 leaves at 02:00, two night nurses stay until 06:00. Ward C: one early nurse from 07:00. Ward D: no shifts at all.
        expect(gaps(violations)).toEqual([
            ['ward-a', iso(Date.parse(berlin(17, 2))), iso(Date.parse(berlin(17, 6))), 2, 3, 0],
            ['ward-c', iso(Date.parse(berlin(17, 7))), iso(Date.parse(berlin(17, 8))), 1, 2, 0],
            ['ward-d', iso(tuesdayMorning.start), iso(tuesdayMorning.end), 0, 1, 0],
        ]);
        expect(violations[0].message).toMatch(/^ward-a: 2, below the minimum of 3, /);
        expect([...(byKey.get('ward')?.keys() ?? [])]).toEqual(['ward-a', 'ward-c', 'ward-d']);
        expect(byKey.get('ward')?.get('ward-a')).toEqual([violations[0]]);
    });

    it('checks the listed wards and every ward with shifts, each once', () => {
        // A host listing only its workers still has its wards checked.
        const workersOnly = { ...options, keys: (dimension: string) => (dimension === 'worker' ? ['w01'] : []) };
        expect(evaluateRules(occurrences, rules, workersOnly).violations.map(v => v.key)).toEqual(['ward-a', 'ward-c']);
        // A ward listed twice on one shift is still one nurse.
        const twice = occurrences.map(occurrence => ({ ...occurrence, dimensions: { ...occurrence.dimensions, ward: [...occurrence.dimensions['ward'], ...occurrence.dimensions['ward']] } }));
        expect(evaluateRules(twice, rules, options).violations).toEqual(evaluateRules(occurrences, rules, options).violations);
    });

    it('reads the minimum on every whole hour of the display zone, and a new minimum starts a new run', () => {
        // A range starting mid-hour reports nothing before its start, and still reads the minimum on the hour inside it.
        const fromHalfPastFive = { ...options, range: { start: Date.parse(berlin(17, 5, 30)), end: tuesdayMorning.end } };
        expect(gaps(evaluateRules(occurrences, rules, fromHalfPastFive).violations.filter(v => v.key !== 'ward-d'))).toEqual([
            ['ward-a', iso(Date.parse(berlin(17, 5, 30))), iso(Date.parse(berlin(17, 6))), 2, 3, 0],
            ['ward-c', iso(Date.parse(berlin(17, 7))), iso(Date.parse(berlin(17, 8))), 1, 2, 0],
        ]);
        // From 04:00 the night needs a fourth nurse for the handover: the same two nurses fall short of a new minimum.
        const handover = coverage<Shift>({ dimension: 'ward', min: (ward, at) => (ward === 'ward-a' && hourOf(at) >= 4 && hourOf(at) < 6 ? 4 : minimum(ward, at)) });
        expect(gaps(evaluateRules(occurrences, [handover], options).violations.filter(v => v.key === 'ward-a'))).toEqual([
            ['ward-a', iso(Date.parse(berlin(17, 2))), iso(Date.parse(berlin(17, 4))), 2, 3, 0],
            ['ward-a', iso(Date.parse(berlin(17, 4))), iso(Date.parse(berlin(17, 6))), 2, 4, 0],
        ]);
        // Lord Howe Island moves its clocks by half an hour at 02:00: back on 5 April 2026, forward on 4 October.
        const lordHowe = 'Australia/Lord_Howe';
        // Two nurses are needed on the day of each change from the given hour.
        const alone = (from: string, to: string, [month, day]: [number, number], fromHour: number): string[] => {
            const twoFrom = (at: number): boolean => {
                const local = zonedParts(at, lordHowe);
                return local.month === month && local.day === day && local.hour >= fromHour;
            };
            const fromThen = coverage<Shift>({ dimension: 'ward', min: (...[, at]) => (twoFrom(at) ? 2 : 1) });
            const range = { start: Date.parse(from), end: Date.parse(to) };
            return evaluate([nurse('alone', 'w01', from, to)], [fromThen], { adapter: shiftAdapter, zone: lordHowe, range }).map(v => iso(v.range?.start ?? Number.NaN));
        };
        // 06:00 after the fall back is 19:30Z; 02:30, the first instant of 02:00–03:00 after the spring forward, is 15:30Z,
        // also for a range that crossed the fall back first, starting mid-morning.
        expect([
            alone('2026-04-05T00:00:00+11:00', '2026-04-05T08:00:00+10:30', [4, 5], 6),
            alone('2026-10-04T00:00:00+10:30', '2026-10-04T04:00:00+11:00', [10, 4], 2),
            alone('2026-04-01T09:15:00+11:00', '2026-10-04T04:00:00+11:00', [10, 4], 2),
        ]).toEqual([['2026-04-04T19:30:00.000Z'], ['2026-10-03T15:30:00.000Z'], ['2026-10-03T15:30:00.000Z']]);
    });

    it('previewChange: a fourth nurse closes the gap; a nurse calling in sick widens it, reported at its lowest count', () => {
        const state = { occurrences, rules, options };
        const extra = toOccurrences([{ ...ROSTER_SHIFTS[0], id: 'cover', workerId: 'w05', wardId: 'ward-a', startsAt: berlin(17, 2), endsAt: berlin(17, 6) }], shiftAdapter, tuesdayMorning, ROSTER_ZONE).occurrences;
        const covered = previewChange(state, { add: extra });
        expect([gaps(covered.removed), covered.added]).toEqual([[['ward-a', iso(Date.parse(berlin(17, 2))), iso(Date.parse(berlin(17, 6))), 2, 3, 0]], []]);
        // w10's night (Monday 22:00 – Tuesday 06:00) is dropped and a cover comes at 04:00: 2 nurses until 02:00, 1, then 2 again.
        const lateCover = toOccurrences([{ ...ROSTER_SHIFTS[0], id: 'late-cover', workerId: 'w05', wardId: 'ward-a', startsAt: berlin(17, 4), endsAt: berlin(17, 6) }], shiftAdapter, tuesdayMorning, ROSTER_ZONE).occurrences;
        const sick = previewChange(state, { remove: ['w10-16-night'], add: lateCover });
        expect(gaps(sick.added)).toEqual([['ward-a', iso(tuesdayMorning.start), iso(Date.parse(berlin(17, 6))), 1, 3, 0]]);
    });
});
