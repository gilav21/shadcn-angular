import { afterEach, describe, expect, it, vi } from 'vitest';
import { shiftAdapter } from './__fixtures__/adapters';
import { ROSTER_SHIFTS, ROSTER_ZONE, WARDS, WORKERS, berlin } from './__fixtures__/hospital-roster';
import type { Shift } from './__fixtures__/hospital-roster';
import type { Interval } from './markings';
import { toOccurrences } from './occurrences';
import { evaluateRules, evaluationRange, formatDays, previewChange } from './rules';
import type { RuleLevel, RulesOptions, SchedulerRule, SchedulerViolation } from './rules';
import { coverage, defineRule } from './rules-builtin';

const iso = (at: number): string => new Date(at).toISOString();
const b = (day: number, hour: number): string => iso(Date.parse(berlin(day, hour)));
const week1 = { start: Date.parse(berlin(16, 0)), end: Date.parse(berlin(23, 0)) };
const twoWeeks = { start: Date.parse(berlin(16, 0)), end: Date.parse(berlin(28, 0)) };

const shiftOf = (id: string, worker: string, from: string, to: string, extra: Partial<Shift> = {}): Shift =>
    ({ id, workerId: worker, wardId: 'ward-a', startsAt: from, endsAt: to, role: 'nurse', breakMin: 30, grade: 'junior', building: 'north', ...extra });

/** The rules over `range`, reading the items their lookaround needs too. */
function run(shifts: readonly Shift[], rules: readonly SchedulerRule<Shift>[], range: Interval, extra: Partial<RulesOptions<Shift>> = {}): SchedulerViolation[] {
    const options: RulesOptions<Shift> = { adapter: shiftAdapter, zone: ROSTER_ZONE, range, weekStartsOn: 1, ...extra };
    const { occurrences } = toOccurrences(shifts, shiftAdapter, evaluationRange(rules, options), options.zone);
    return evaluateRules(occurrences, rules, options).violations;
}

const rows = (violations: readonly SchedulerViolation[]) => violations.map(v => [v.key, iso(v.range?.start ?? Number.NaN), iso(v.range?.end ?? Number.NaN), v.value, v.occurrenceKeys.length]);

describe('measures × windows (T-35)', () => {
    it('a night 22:00-06:00 puts 2 h on its first day and 6 h on the next; start or end attribution puts all 8 h on one', () => {
        const night = [shiftOf('n', 'w01', berlin(16, 22), berlin(16, 30))];
        const daily = (attribute: 'split' | 'start' | 'end') => defineRule<Shift>({
            id: `daily-${attribute}`, groupBy: 'worker', measure: { total: 'minutes' }, window: { period: 'day', attribute }, levels: [{ above: 0, severity: 'info' }],
        });
        expect(rows(run(night, [daily('split')], week1))).toEqual([['w01', b(16, 0), b(17, 0), 120, 1], ['w01', b(17, 0), b(18, 0), 360, 1]]);
        expect(rows(run(night, [daily('start')], week1))).toEqual([['w01', b(16, 0), b(17, 0), 480, 1]]);
        expect(rows(run(night, [daily('end')], week1))).toEqual([['w01', b(17, 0), b(18, 0), 480, 1]]);
        // A shift starting at midnight is that day's; one ending at midnight is the day before's.
        const midnight = [shiftOf('m1', 'w01', berlin(18, 0), berlin(18, 8)), shiftOf('m2', 'w02', berlin(18, 16), berlin(18, 24))];
        const onTheEighteenth = [['w01', b(18, 0), b(19, 0), 480, 1], ['w02', b(18, 0), b(19, 0), 480, 1]];
        expect([rows(run(midnight, [daily('start')], week1)), rows(run(midnight, [daily('end')], week1))]).toEqual([onTheEighteenth, onTheEighteenth]);
        // A night cut by `during` into 22-23 and 01-02 is one item: by its end, both hours go to the 17th.
        const hours = [{ start: Date.parse(berlin(16, 22)), end: Date.parse(berlin(16, 23)), rrule: 'FREQ=DAILY', timeZone: ROSTER_ZONE }, { start: Date.parse(berlin(16, 1)), end: Date.parse(berlin(16, 2)), rrule: 'FREQ=DAILY', timeZone: ROSTER_ZONE }];
        const byEnd = defineRule<Shift>({ id: 'by-end', groupBy: 'worker', select: { during: hours }, measure: { total: 'minutes' }, window: { period: 'day', attribute: 'end' }, levels: [{ above: 0, severity: 'info' }] });
        expect(rows(run(night, [byEnd], week1))).toEqual([['w01', b(17, 0), b(18, 0), 120, 1]]);
    });

    it('48 h in any 7 days flags a Wednesday-to-Tuesday run that neither calendar week sees', () => {
        const run7 = [18, 19, 20, 21, 22, 23, 24].map(day => shiftOf(`r${day}`, 'w02', berlin(day, 8), berlin(day, 15)));
        const over48 = [{ above: 48 * 60, severity: 'error' as const }];
        const rolling = defineRule<Shift>({ id: 'rolling-48h', groupBy: 'worker', measure: { total: 'minutes' }, window: { rolling: { days: 7 } }, levels: over48 });
        const weekly = defineRule<Shift>({ id: 'weekly-48h', groupBy: 'worker', measure: { total: 'minutes' }, window: { period: 'week' }, levels: over48 });
        expect(rows(run(run7, [rolling], twoWeeks))).toEqual([['w02', b(18, 8), b(24, 15), 49 * 60, 7]]);
        // With every level reported, the 40 h warning covers the same run as the error.
        const both = defineRule<Shift>({ id: 'rolling-both', groupBy: 'worker', measure: { total: 'minutes' }, window: { rolling: { days: 7 } }, combine: 'all', levels: [{ above: 40 * 60, severity: 'warning' }, ...over48] });
        expect(run(run7, [both], twoWeeks).map(v => [v.severity, iso(v.range?.start ?? 0), iso(v.range?.end ?? 0), v.value])).toEqual([
            ['error', b(18, 8), b(24, 15), 49 * 60],
            ['warning', b(18, 8), b(24, 15), 49 * 60],
        ]);
        // A level with only an upper bound reports the lowest a run reaches: three days of 8 h hold no more than 8 h after the last.
        const thin = [16, 17, 18].map(day => shiftOf(`t${day}`, 'w03', berlin(day, 8), berlin(day, 16)));
        const under30 = defineRule<Shift>({ id: 'rolling-under-30h', groupBy: 'worker', measure: { total: 'minutes' }, window: { rolling: { days: 7 } }, levels: [{ below: 30 * 60, severity: 'info' }] });
        expect(rows(run(thin, [under30], twoWeeks))).toEqual([['w03', b(16, 8), b(18, 16), 8 * 60, 3]]);
        // By default the highest level wins: the warning on the same items is not reported.
        const highest = defineRule<Shift>({ id: 'rolling-highest', groupBy: 'worker', measure: { total: 'minutes' }, window: { rolling: { days: 7 } }, levels: [{ above: 40 * 60, severity: 'warning' }, ...over48] });
        expect(run(run7, [highest], twoWeeks).map(v => v.severity)).toEqual(['error']);
        expect(run(run7, [weekly], twoWeeks)).toEqual([]);
        // The busiest 4 h can end where an item ends without starting where one starts: 14:00-18:00 and 15:00-19:00 hold 10 h
        // each, the run's highest; it began at 13:00-17:00 with 9 h.
        const overlapping = [shiftOf('o1', 'w01', berlin(17, 8), berlin(17, 18)), shiftOf('o2', 'w02', berlin(17, 13), berlin(17, 19)), shiftOf('o3', 'w03', berlin(17, 16), berlin(17, 19))];
        const busy = defineRule<Shift>({ id: 'busy-4h', groupBy: 'ward', measure: { total: 'minutes' }, window: { rolling: { hours: 4 } }, levels: [{ above: 8.5 * 60, severity: 'warning' }] });
        expect(rows(run(overlapping, [busy], week1))).toEqual([['ward-a', b(17, 13), b(17, 19), 10 * 60, 3]]);
        // Counted by overlap, two shifts share an hour only in windows that start before the first ends: the latest is its last instant.
        const handover = [shiftOf('h1', 'w01', berlin(17, 8), berlin(17, 9)), shiftOf('h2', 'w02', berlin(17, 9, 40), berlin(17, 11, 20))];
        const twoAnHour = defineRule<Shift>({ id: 'two-an-hour', groupBy: 'ward', measure: { total: 'count' }, window: { rolling: { hours: 1 }, attribute: 'split' }, levels: [{ atLeast: 2, severity: 'info' }] });
        expect(rows(run(handover, [twoAnHour], week1))).toEqual([['ward-a', iso(Date.parse(berlin(17, 9)) - 1), iso(Date.parse(berlin(17, 10)) - 1), 2, 2]]);
        // Idle time grows with how far apart the items lie: it peaks in the window that keeps only the first item's last instant.
        const apart = [shiftOf('i1', 'w01', berlin(17, 0), berlin(17, 1)), shiftOf('i2', 'w01', berlin(17, 5), berlin(17, 6))];
        const idle = defineRule<Shift>({ id: 'idle-5h', groupBy: 'worker', measure: { idleGap: 'minutes' }, window: { rolling: { hours: 5 } }, levels: [{ above: 120, severity: 'info' }] });
        expect(rows(run(apart, [idle], week1))).toEqual([['w01', iso(Date.parse(berlin(17, 1)) - 1), iso(Date.parse(berlin(17, 6)) - 1), 240, 2]]);
    });

    it('a 17-week average over 48 h is flagged in the week that pushes it over, reading the weeks before the view', () => {
        const monday = Date.parse('2026-01-05T00:00:00Z');
        const DAY = 86_400_000;
        const at = (day: number, hour: number): string => iso(monday + day * DAY + hour * 3_600_000);
        // Sixteen weeks of four 12 h days (48 h), then a week of five (60 h).
        const shifts = Array.from({ length: 17 }, (...[, week]) => Array.from({ length: week === 16 ? 5 : 4 }, (...[, day]) => shiftOf(`a${week}-${day}`, 'w03', at(week * 7 + day, 6), at(week * 7 + day, 18)))).flat();
        const average = defineRule<Shift>({ id: 'eu-average', groupBy: 'worker', measure: { total: 'minutes' }, window: { period: 'week', average: { weeks: 17 } }, levels: [{ above: 48 * 60, severity: 'error' }] });
        const weekOf = (week: number): Interval => ({ start: monday + week * 7 * DAY, end: monday + (week + 1) * 7 * DAY });
        // A second worker in the same zone reads the same reference weeks, and averages well under.
        const light = shiftOf('light', 'w04', at(16 * 7, 6), at(16 * 7, 10));
        const [flagged, ...rest] = run([...shifts, light], [average], weekOf(16), { zone: 'UTC' });
        expect(rest).toEqual([]);
        expect([flagged.key, iso(flagged.range?.start ?? 0), iso(flagged.range?.end ?? 0), flagged.occurrenceKeys.length]).toEqual(['w03', iso(monday), iso(weekOf(16).end), 69]);
        expect(flagged.value).toBeCloseTo((16 * 48 + 60) * 60 / 17);
        // The week before averages in an empty week: under 48 h.
        expect(run(shifts, [average], weekOf(15), { zone: 'UTC' })).toEqual([]);
    });

    it('counts the distinct buildings of a day, its span from first start to last end, and the days worked in a week', () => {
        const buildings = [
            shiftOf('b1', 'w04', berlin(17, 6), berlin(17, 9)), shiftOf('b2', 'w04', berlin(17, 10), berlin(17, 13), { building: 'south' }), shiftOf('b3', 'w04', berlin(17, 14), berlin(17, 17), { building: 'east' }),
            shiftOf('b4', 'w04', berlin(18, 6), berlin(18, 9)), shiftOf('b5', 'w04', berlin(18, 10), berlin(18, 13)),
        ];
        const oneBuilding = defineRule<Shift>({ id: 'one-building', groupBy: 'worker', measure: { distinct: 'building' }, window: { period: 'day' }, levels: [{ above: 1, severity: 'warning' }] });
        expect(rows(run(buildings, [oneBuilding], week1))).toEqual([['w04', b(17, 0), b(18, 0), 3, 3]]);
        // A check-in instant at midnight belongs to the day it opens.
        const checkIn = shiftOf('b6', 'w04', berlin(18, 0), berlin(18, 0), { building: 'south' });
        expect(rows(run([...buildings, checkIn], [oneBuilding], week1))).toEqual([['w04', b(17, 0), b(18, 0), 3, 3], ['w04', b(18, 0), b(19, 0), 2, 3]]);

        const split = [
            shiftOf('s1', 'w05', berlin(17, 7), berlin(17, 11)), shiftOf('s2', 'w05', berlin(17, 17), berlin(17, 21)),
            shiftOf('s3', 'w05', berlin(18, 8), berlin(18, 12)), shiftOf('s4', 'w05', berlin(18, 16), berlin(18, 20)),
        ];
        const span13 = defineRule<Shift>({ id: 'span-13h', groupBy: 'worker', measure: { span: 'minutes' }, window: { period: 'day' }, levels: [{ above: 13 * 60, severity: 'warning' }] });
        expect(rows(run(split, [span13], week1))).toEqual([['w05', b(17, 0), b(18, 0), 14 * 60, 2]]);
        // An item inside another leaves no idle time: 08-10 inside 07-11 still leaves 11-17 idle, not 10-17.
        const inside = [...split, shiftOf('s5', 'w05', berlin(17, 8), berlin(17, 10))];
        const idle5 = defineRule<Shift>({ id: 'idle-5h', groupBy: 'worker', measure: { idleGap: 'minutes' }, window: { period: 'day' }, levels: [{ above: 5 * 60, severity: 'warning' }] });
        expect(rows(run(inside, [idle5], week1))).toEqual([['w05', b(17, 0), b(18, 0), 6 * 60, 3]]);

        // Saturday's late shift ends at midnight: it is a Saturday, not a Sunday too.
        const sixDays = [16, 17, 18, 19, 20, 21, 23, 24, 25, 26, 27].map(day => (day === 21 ? shiftOf('d21', 'w06', berlin(21, 16), berlin(21, 24)) : shiftOf(`d${day}`, 'w06', berlin(day, 8), berlin(day, 16))));
        const twoDaysOff = defineRule<Shift>({ id: 'two-days-off', groupBy: 'worker', measure: { days: 'withItems' }, window: { period: 'week' }, levels: [{ above: 5, severity: 'warning' }] });
        expect(rows(run(sixDays, [twoDaysOff], twoWeeks))).toEqual([['w06', b(16, 0), b(23, 0), 6, 6]]);
    });

    it('a streak counts consecutive working days, or consecutive items that match', () => {
        const week = [16, 17, 18, 19, 20, 21, 22].map(day => shiftOf(`k${day}`, 'w07', berlin(day, 8), berlin(day, 16)));
        const sixDays = defineRule<Shift>({ id: 'six-days', groupBy: 'worker', measure: { streak: { unit: 'day' } }, levels: [{ above: 6, severity: 'warning' }] });
        expect(rows(run(week, [sixDays], twoWeeks))).toEqual([['w07', b(16, 8), b(22, 16), 7, 7]]);
        // A run that began eight days before the view is read whole.
        const nineDays = [16, 17, 18, 19, 20, 21, 22, 23, 24].map(day => shiftOf(`k${day}`, 'w07', berlin(day, 8), berlin(day, 16)));
        expect(rows(run(nineDays, [sixDays], { start: Date.parse(berlin(24, 0)), end: twoWeeks.end }))).toEqual([['w07', b(16, 8), b(24, 16), 9, 9]]);
        // Sparse items need a longer reach: twelve Sunday duties in a row, seen from the sixth week.
        const firstSunday = Date.parse('2026-01-04T08:00:00Z');
        const WEEK = 7 * 86_400_000;
        const sundays = Array.from({ length: 12 }, (...[, week]) => shiftOf(`su${week}`, 'w09', iso(firstSunday + week * WEEK), iso(firstSunday + week * WEEK + 8 * 3_600_000)));
        const duties = defineRule<Shift>({ id: 'sunday-duties', groupBy: 'worker', measure: { streak: { unit: 'item', reach: { weeks: 12 } } }, levels: [{ above: 10, severity: 'warning' }] });
        const sixthWeek = { start: firstSunday + 5 * WEEK, end: firstSunday + 6 * WEEK };
        expect(rows(run(sundays, [duties], sixthWeek, { zone: 'UTC' }))).toEqual([['w09', iso(firstSunday), iso(firstSunday + 11 * WEEK + 8 * 3_600_000), 12, 12]]);

        const isNight = (shift: Shift): boolean => Number(shift.startsAt.slice(11, 13)) >= 20;
        const nights = [
            ...[16, 17, 18, 19].map(day => shiftOf(`n${day}`, 'w08', berlin(day, 22), berlin(day, 30))),
            shiftOf('d20', 'w08', berlin(20, 8), berlin(20, 16)),
            shiftOf('n21', 'w08', berlin(21, 22), berlin(21, 30)),
        ];
        const threeNights = defineRule<Shift>({ id: 'three-nights', groupBy: 'worker', measure: { streak: { unit: 'item', when: isNight } }, levels: [{ above: 3, severity: 'warning' }] });
        expect(rows(run(nights, [threeNights], twoWeeks))).toEqual([['w08', b(16, 22), b(20, 6), 4, 4]]);
        // A shift cut in two by `during` is still one item of the run.
        const halves = [{ start: Date.parse(berlin(16, 8)), end: Date.parse(berlin(16, 12)), rrule: 'FREQ=DAILY', timeZone: ROSTER_ZONE }, { start: Date.parse(berlin(16, 13)), end: Date.parse(berlin(16, 17)), rrule: 'FREQ=DAILY', timeZone: ROSTER_ZONE }];
        const sevenShifts = defineRule<Shift>({ id: 'seven-shifts', groupBy: 'worker', select: { during: halves }, measure: { streak: { unit: 'item' } }, levels: [{ above: 6, severity: 'warning' }] });
        expect(rows(run(week, [sevenShifts], twoWeeks)).map(row => row[3])).toEqual([7]);
        // The day the clocks go back has 25 hours and is still one day of the run.
        const autumn = ['23T08:00:00+02:00', '24T08:00:00+02:00', '25T08:00:00+01:00', '26T08:00:00+01:00', '27T08:00:00+01:00'].map((start, at) => shiftOf(`f${at}`, 'w07', `2026-10-${start}`, new Date(Date.parse(`2026-10-${start}`) + 8 * 3_600_000).toISOString()));
        const fiveDays = defineRule<Shift>({ id: 'five-days', groupBy: 'worker', measure: { streak: { unit: 'day' } }, levels: [{ above: 4, severity: 'warning' }] });
        const october = { start: Date.parse('2026-10-19T00:00:00+02:00'), end: Date.parse('2026-11-02T00:00:00+01:00') };
        expect(rows(run(autumn, [fiveDays], october))).toEqual([['w07', iso(Date.parse('2026-10-23T08:00:00+02:00')), iso(Date.parse('2026-10-27T16:00:00+01:00')), 5, 5]]);
    });

    it('lead time: an item 23 h ahead is under a 24 h minimum, one 24 h ahead is not, one already started is not checked', () => {
        const items = [shiftOf('soon', 'w09', berlin(17, 8), berlin(17, 9)), shiftOf('ok', 'w10', berlin(17, 9), berlin(17, 10)), shiftOf('past', 'w11', berlin(16, 8), berlin(16, 10)), shiftOf('now', 'w12', berlin(16, 9), berlin(16, 10))];
        const ahead = defineRule<Shift>({ id: 'book-ahead', measure: { leadTime: 'minutes' }, levels: [{ below: 24 * 60, severity: 'warning' }] });
        const at9 = run(items, [ahead], week1, { now: Date.parse(berlin(16, 9)) });
        // One starting right now has no lead time at all.
        expect(rows(at9)).toEqual([[undefined, b(16, 9), b(16, 10), 0, 1], [undefined, b(17, 8), b(17, 9), 23 * 60, 1]]);
        // An hour later it is the same violation, 22 h ahead.
        const at10 = run(items.slice(0, 1), [ahead], week1, { now: Date.parse(berlin(16, 10)) });
        expect(at10.map(v => [v.instanceId, v.value])).toEqual([[at9[1].instanceId, 22 * 60]]);
        // `now` falls between whole minutes: half a minute short of a day ahead is still short of it.
        expect(run(items, [ahead], week1, { now: Date.parse(berlin(16, 8)) + 30_000 }).map(v => v.value)).toEqual([59.5, 24 * 60 - 0.5]);
    });

    it('a ratio at each instant: one senior to five juniors from 01:00 to 03:00 is under 1:4, a hand-over inside it included', () => {
        const night = (id: string, grade: Shift['grade'], from: number, to: number): Shift => shiftOf(id, id, berlin(16, from), berlin(16, to), { grade });
        const ward = [
            // A senior alone has no juniors to be a ratio of.
            night('s0', 'senior', 20, 22),
            night('s1', 'senior', 22, 30), night('j1', 'junior', 22, 30), night('j2', 'junior', 22, 30), night('j3', 'junior', 22, 30),
            night('j4', 'junior', 25, 27), night('j5', 'junior', 25, 26), night('j6', 'junior', 26, 27),
            // Check-in instants hold no time to staff.
            ...[1, 2, 3, 4, 5].map(at => night(`i${at}`, 'junior', 21, 21)),
        ];
        const seniors = defineRule<Shift>({
            id: 'senior-ratio', groupBy: 'ward', combine: 'all',
            measure: { ratio: { numerator: shift => shift.grade === 'senior', denominator: shift => shift.grade === 'junior' } },
            levels: [{ below: 0.25, severity: 'error' }, { below: 0.3, severity: 'warning' }],
        });
        expect(rows(run(ward, [seniors], week1))).toEqual([
            ['ward-a', b(17, 1), b(17, 3), 0.2, 7],
            ['ward-a', b(17, 1), b(17, 3), 0.2, 7],
        ]);
        // A sixth junior at 02:00 changes the ratio: two runs, one per value.
        expect(rows(run([...ward, night('j7', 'junior', 26, 27)], [seniors], week1))).toEqual([
            ['ward-a', b(17, 1), b(17, 2), 0.2, 6], ['ward-a', b(17, 1), b(17, 2), 0.2, 6],
            ['ward-a', b(17, 2), b(17, 3), 1 / 6, 7], ['ward-a', b(17, 2), b(17, 3), 1 / 6, 7],
        ]);
        // Before the view, items that ended earlier are not loaded: the ratio is read from the view's start.
        const evening = [shiftOf('es', 'es', berlin(15, 18), berlin(15, 23), { grade: 'senior' }), shiftOf('ej', 'ej', berlin(15, 20), berlin(15, 28))];
        expect(rows(run(evening, [seniors], week1))).toEqual([['ward-a', b(16, 0), b(16, 4), 0, 1], ['ward-a', b(16, 0), b(16, 4), 0, 1]]);
    });

    it('a weight adds each item\'s own amount, in the year it starts', () => {
        const breaks = [30, 45, 60].map((breakMin, at) => shiftOf(`p${at}`, 'w11', berlin(17 + at, 8), berlin(17 + at, 16), { breakMin }));
        const breakBudget = defineRule<Shift>({ id: 'break-budget', groupBy: 'worker', measure: { total: { weight: shift => shift.breakMin } }, window: { period: 'year' }, levels: [{ above: 120, severity: 'info' }] });
        expect(rows(run(breaks, [breakBudget], week1))).toEqual([['w11', iso(Date.parse('2026-01-01T00:00:00+01:00')), iso(Date.parse('2027-01-01T00:00:00+01:00')), 135, 3]]);
    });

    it('a custom measure without groupBy reads each day of the whole schedule', () => {
        const day = [shiftOf('c1', 'w01', berlin(17, 8), berlin(17, 16)), shiftOf('c2', 'w02', berlin(17, 12), berlin(17, 20)), shiftOf('c3', 'w03', berlin(18, 8), berlin(18, 16))];
        const keys = new Set<string | undefined>();
        const cost = defineRule<Shift>({
            id: 'daily-cost',
            measure: {
                custom: (ctx, key, window) => {
                    keys.add(key);
                    return ctx.occurrences.filter(each => each.start < window.end && each.end > window.start).length * 100;
                },
            },
            window: { period: 'day' },
            levels: [{ above: 150, severity: 'warning' }],
        });
        const violations = run(day, [cost], week1);
        expect(rows(violations)).toEqual([[undefined, b(17, 0), b(18, 0), 200, 2]]);
        expect(violations[0].message).not.toContain('undefined');
        expect([...keys]).toEqual([undefined]);
        // The whole schedule is always one group, so a day with nothing in it reads 0.
        const staffed = defineRule<Shift>({ id: 'daily-staffed', measure: { total: 'minutes' }, window: { period: 'day' }, levels: [{ below: 60, severity: 'warning' }] });
        expect(rows(run(day, [staffed], week1))).toEqual([16, 19, 20, 21, 22].map(date => [undefined, b(date, 0), b(date + 1, 0), 0, 0]));
    });

    it('balance flags the worker whose weekend count is furthest from the others\'', () => {
        const day = (id: string, worker: string, date: number, from: number): Shift => shiftOf(id, worker, berlin(date, from), berlin(date, from + 4));
        const shifts = [
            day('a1', 'w01', 21, 8), day('a2', 'w01', 22, 8), day('a3', 'w01', 17, 8),
            day('b1', 'w02', 21, 8), day('b2', 'w02', 28, 8),
            day('c1', 'w03', 22, 8), day('c2', 'w03', 28, 8),
            day('d1', 'w04', 21, 8), day('d2', 'w04', 21, 14), day('d3', 'w04', 22, 8), day('d4', 'w04', 22, 14), day('d5', 'w04', 28, 8),
        ];
        const isWeekend = (shift: Shift): boolean => [0, 6].includes(new Date(shift.startsAt).getUTCDay());
        const fair = defineRule<Shift>({
            id: 'fair-weekends', groupBy: 'worker', select: { when: isWeekend },
            measure: { balance: { of: 'count' } }, window: { period: 'month' }, levels: [{ above: 1, severity: 'warning' }],
        });
        const march = [iso(Date.parse('2026-03-01T00:00:00+01:00')), iso(Date.parse('2026-04-01T00:00:00+02:00'))];
        expect(rows(run(shifts, [fair], twoWeeks))).toEqual([['w04', ...march, 3, 5]]);
        // With keys, a worker with no weekends at all is compared too.
        const workers = (): readonly string[] => ['w01', 'w02', 'w03', 'w04', 'w05'];
        const compared = run(shifts, [fair], twoWeeks, { keys: workers });
        expect(rows(compared)).toEqual([['w04', ...march, 3, 5], ['w05', ...march, 2, 0]]);
        // Named by dimension, so w05's row is marked though no shift of theirs is.
        expect(compared.map(v => v.dimension)).toEqual(['worker', 'worker']);
        // Without keys, a week compares only the workers with shifts in it: w03, who worked only week 1, is not 1 below in week 2.
        const weeks = [day('p1', 'w01', 17, 8), day('p2', 'w01', 24, 8), day('q1', 'w02', 17, 8), day('q2', 'w02', 24, 8), day('r1', 'w03', 18, 8)];
        const fairWeeks = defineRule<Shift>({ id: 'fair-weeks', groupBy: 'worker', measure: { balance: { of: 'count' } }, window: { period: 'week' }, levels: [{ atLeast: 1, severity: 'warning' }] });
        expect(run(weeks, [fairWeeks], twoWeeks)).toEqual([]);
    });

    it('a balance preview re-reads every key: one worker\'s extra shift moves the median for the others', () => {
        const saturday = (id: string, worker: string, hour: number): Shift => shiftOf(id, worker, berlin(21, hour), berlin(21, hour + 2));
        const shifts = [saturday('a1', 'w01', 8), saturday('b1', 'w02', 8), saturday('c1', 'w03', 8), saturday('c2', 'w03', 12), ...[8, 10, 12, 14].map(hour => saturday(`d${hour}`, 'w04', hour))];
        const fair = defineRule<Shift>({ id: 'fair', groupBy: 'worker', measure: { balance: { of: 'count' } }, window: { period: 'month' }, levels: [{ atLeast: 1, severity: 'warning' }] });
        const options: RulesOptions<Shift> = { adapter: shiftAdapter, zone: ROSTER_ZONE, range: week1, weekStartsOn: 1 };
        const { occurrences } = toOccurrences(shifts, shiftAdapter, evaluationRange([fair], options), ROSTER_ZONE);
        // Counts 1, 1, 2 and 4: the median is 1.5, so only w04 is 1 or more from it.
        expect(evaluateRules(occurrences, [fair], options).violations.map(v => [v.key, v.value])).toEqual([['w04', 2.5]]);
        // A second shift for w01 moves the median to 2: w02 is now 1 from it, and w04 2.
        const [extra] = toOccurrences([saturday('a2', 'w01', 14)], shiftAdapter, week1, ROSTER_ZONE).occurrences;
        const diff = previewChange({ occurrences, rules: [fair], options }, { add: [extra] });
        expect([diff.added.map(v => [v.key, v.value]), diff.removed.map(v => [v.key, v.value])]).toEqual([[['w02', 1], ['w04', 2]], [['w04', 2.5]]]);
    });

    it('a worker\'s own zone moves the day boundary', () => {
        const evening = [shiftOf('e', 'w01', berlin(16, 20), berlin(16, 26))];
        const daily = (zone?: (worker: string) => string) => defineRule<Shift>({
            id: 'daily', groupBy: 'worker', measure: { total: 'minutes' }, window: { period: 'day', zone }, levels: [{ above: 0, severity: 'info' }],
        });
        expect(rows(run(evening, [daily()], week1)).map(row => row[3])).toEqual([240, 120]);
        // 20:00-02:00 in Berlin is 15:00-21:00 in New York: one day.
        expect(rows(run(evening, [daily(() => 'America/New_York')], week1))).toEqual([['w01', iso(Date.parse('2026-03-16T00:00:00-04:00')), iso(Date.parse('2026-03-17T00:00:00-04:00')), 360, 1]]);
        // The New York Sunday reaches into the view, so it is read whole, from before the view starts.
        const sunday = [shiftOf('x1', 'w01', berlin(15, 20), berlin(15, 23)), shiftOf('x2', 'w01', berlin(16, 1), berlin(16, 4))];
        const [sundayInNewYork] = run(sunday, [daily(() => 'America/New_York')], week1, { locale: 'en-US' });
        expect(rows([sundayInNewYork])).toEqual([['w01', iso(Date.parse('2026-03-15T00:00:00-04:00')), iso(Date.parse('2026-03-16T00:00:00-04:00')), 360, 2]]);
        // Its message names the day as New York counts it.
        const newYorkSunday = { start: Date.parse('2026-03-15T00:00:00-04:00'), end: Date.parse('2026-03-16T00:00:00-04:00') };
        expect(sundayInNewYork.message).toContain(formatDays(newYorkSunday, 'America/New_York', 'en-US'));
        expect(sundayInNewYork.message).not.toContain(formatDays(newYorkSunday, ROSTER_ZONE, 'en-US'));
        // A New York week that began six days before the view is read whole too: Wednesday's 8 h and Sunday evening's 3 h.
        const lateWeek = [shiftOf('y1', 'w01', berlin(11, 14), berlin(11, 22)), shiftOf('y2', 'w01', berlin(16, 1), berlin(16, 4))];
        const weekly = defineRule<Shift>({ id: 'weekly-ny', groupBy: 'worker', measure: { total: 'minutes' }, window: { period: 'week', zone: () => 'America/New_York' }, levels: [{ above: 10 * 60, severity: 'info' }] });
        expect(rows(run(lateWeek, [weekly], week1))).toEqual([['w01', iso(Date.parse('2026-03-09T00:00:00-04:00')), iso(Date.parse('2026-03-16T00:00:00-04:00')), 11 * 60, 2]]);
        // A key 25 h ahead, seen from a Wednesday: its week began on the display zone's Saturday evening.
        const ahead = [shiftOf('z1', 'w01', '2026-03-14T23:10:00-11:00', '2026-03-14T23:50:00-11:00'), shiftOf('z2', 'w01', '2026-03-18T08:00:00-11:00', '2026-03-18T17:00:00-11:00')];
        const kiritimati = defineRule<Shift>({ id: 'weekly-ki', groupBy: 'worker', measure: { total: 'minutes' }, window: { period: 'week', zone: () => 'Pacific/Kiritimati' }, levels: [{ above: 9.5 * 60, severity: 'info' }] });
        const fromWednesday = { start: Date.parse('2026-03-18T00:00:00-11:00'), end: Date.parse('2026-03-25T00:00:00-11:00') };
        expect(rows(run(ahead, [kiritimati], fromWednesday, { zone: 'Pacific/Pago_Pago' }))).toEqual([['w01', iso(Date.parse('2026-03-16T00:00:00+14:00')), iso(Date.parse('2026-03-23T00:00:00+14:00')), 9 * 60 + 40, 2]]);
    });
});

describe('keys and groupBy (T-36)', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('with keys, a worker with no shifts is under 20 h and an empty ward is under coverage; without keys, nothing empty is read as 0', () => {
        const contract = defineRule<Shift>({ id: 'contract-min', groupBy: 'worker', measure: { total: 'minutes' }, window: { period: 'week' }, levels: [{ below: 20 * 60, severity: 'warning' }] });
        const staffed = coverage<Shift>({ dimension: 'ward', min: 1 });
        const keys = (dimension: string): readonly string[] => (dimension === 'worker' ? [...WORKERS, 'w13'] : [...WARDS, 'ward-d']);
        const withKeys = run(ROSTER_SHIFTS, [contract, staffed], week1, { keys });
        expect(rows(withKeys.filter(v => v.ruleId === 'contract-min'))).toEqual([['w13', b(16, 0), b(23, 0), 0, 0]]);
        expect(rows(withKeys.filter(v => v.key === 'ward-d'))).toEqual([['ward-d', b(16, 0), b(23, 0), 0, 0]]);

        expect(run(ROSTER_SHIFTS, [contract, staffed], week1).filter(v => v.key === 'w13' || v.key === 'ward-d')).toEqual([]);
        // Nor a known worker's empty week: w01 starts in week 2.
        const lateStarter = [shiftOf('late', 'w01', berlin(24, 8), berlin(24, 16))];
        expect(rows(run(lateStarter, [contract], twoWeeks))).toEqual([['w01', b(23, 0), iso(Date.parse('2026-03-30T00:00:00+02:00')), 480, 1]]);
    });

    it('without keys, dev mode names each rule an empty key could reach, once', () => {
        vi.stubGlobal('ngDevMode', true);
        const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const weekly = (id: string, levels: RuleLevel[]): SchedulerRule<Shift> => defineRule<Shift>({ id, groupBy: 'worker', measure: { total: 'minutes' }, window: { period: 'week' }, levels });
        const rules = [
            weekly('contract-min', [{ below: 20 * 60, severity: 'warning' }]),
            // A lower bound of 0 is reached by an empty week too; one above 40 h is not.
            weekly('short-week', [{ atLeast: 0, below: 8 * 60, severity: 'info' }]),
            weekly('overtime', [{ above: 40 * 60, severity: 'warning' }]),
            // Nor is one below 0, or at most -1.
            weekly('negative', [{ below: 0, severity: 'info' }, { atMost: -1, severity: 'warning' }]),
            coverage<Shift>({ dimension: 'ward', min: 1 }),
            // An absent worker is as far from the median as any: a balance always needs keys.
            defineRule<Shift>({ id: 'fair-hours', groupBy: 'worker', measure: { balance: { of: 'minutes' } }, window: { period: 'week' }, levels: [{ above: 10 * 60, severity: 'info' }] }),
            // A rolling window starts at items, so keys would change nothing for it.
            defineRule<Shift>({ id: 'rolling-min', groupBy: 'worker', measure: { total: 'minutes' }, window: { rolling: { days: 7 } }, levels: [{ below: 20 * 60, severity: 'info' }] }),
        ];
        run(ROSTER_SHIFTS, rules, week1, { keys: () => WORKERS });
        run(ROSTER_SHIFTS, rules, week1);
        run(ROSTER_SHIFTS, rules, week1);
        const notices = error.mock.calls.map(([message]) => String(message));
        expect(rules.map(rule => notices.filter(notice => notice.includes(`"${rule.id}"`)).length)).toEqual([1, 1, 0, 0, 1, 1, 0]);
    });

    it('without groupBy the whole schedule is one group: three doctors at once use up the licences', () => {
        const licences = defineRule<Shift>({ id: 'licences', select: { when: shift => shift.role === 'doctor' }, measure: { concurrent: 'count' }, levels: [{ atLeast: 3, severity: 'error' }] });
        expect(rows(run(ROSTER_SHIFTS, [licences], week1))).toEqual([[undefined, b(18, 10), b(18, 12), 3, 3]]);
    });

    it('groupBy a function gives composite keys, or several keys for one item', () => {
        const byTag = defineRule<Shift>({ id: 'tags', groupBy: shift => [shift.role, shift.workerId ?? 'open', shift.role], measure: { total: 'minutes' }, window: { period: 'week' }, levels: [{ above: 10 * 60, severity: 'info' }] });
        const tagged = [shiftOf('t1', 'w01', berlin(17, 8), berlin(17, 12)), shiftOf('t2', 'w02', berlin(17, 8), berlin(17, 12)), shiftOf('t3', 'w03', berlin(18, 8), berlin(18, 12))];
        expect(rows(run(tagged, [byTag], week1))).toEqual([['nurse', b(16, 0), b(23, 0), 12 * 60, 3]]);

        const byWardAndRole = defineRule<Shift>({ id: 'ward-role', groupBy: shift => `${shift.wardId}/${shift.role}`, measure: { concurrent: 'count' }, levels: [{ atLeast: 2, severity: 'warning' }], select: { when: shift => shift.role === 'doctor' } });
        const [violation, ...rest] = run(ROSTER_SHIFTS, [byWardAndRole], week1);
        expect(rest).toEqual([]);
        expect([...rows([violation])[0], violation.dimension]).toEqual(['ward-b/doctor', b(18, 10), b(18, 14), 2, 2, undefined]);
    });
});
