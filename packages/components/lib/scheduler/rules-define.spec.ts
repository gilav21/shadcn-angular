import { afterEach, describe, expect, it, vi } from 'vitest';
import { shiftAdapter } from './__fixtures__/adapters';
import { ROSTER_SHIFTS, ROSTER_ZONE, WARDS, WORKERS, berlin } from './__fixtures__/hospital-roster';
import type { Shift } from './__fixtures__/hospital-roster';
import type { Interval } from './markings';
import { toOccurrences } from './occurrences';
import { evaluateRules, evaluationRange } from './rules';
import type { RulesOptions, SchedulerRule, SchedulerViolation } from './rules';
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
        expect(run(run7, [weekly], twoWeeks)).toEqual([]);
    });

    it('a 17-week average over 48 h is flagged in the week that pushes it over, reading the weeks before the view', () => {
        const monday = Date.parse('2026-01-05T00:00:00Z');
        const DAY = 86_400_000;
        const at = (day: number, hour: number): string => iso(monday + day * DAY + hour * 3_600_000);
        // Sixteen weeks of four 12 h days (48 h), then a week of five (60 h).
        const shifts = Array.from({ length: 17 }, (...[, week]) => Array.from({ length: week === 16 ? 5 : 4 }, (...[, day]) => shiftOf(`a${week}-${day}`, 'w03', at(week * 7 + day, 6), at(week * 7 + day, 18)))).flat();
        const average = defineRule<Shift>({ id: 'eu-average', groupBy: 'worker', measure: { total: 'minutes' }, window: { period: 'week', average: { weeks: 17 } }, levels: [{ above: 48 * 60, severity: 'error' }] });
        const weekOf = (week: number): Interval => ({ start: monday + week * 7 * DAY, end: monday + (week + 1) * 7 * DAY });
        const [flagged, ...rest] = run(shifts, [average], weekOf(16), { zone: 'UTC' });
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

        const split = [
            shiftOf('s1', 'w05', berlin(17, 7), berlin(17, 11)), shiftOf('s2', 'w05', berlin(17, 17), berlin(17, 21)),
            shiftOf('s3', 'w05', berlin(18, 8), berlin(18, 12)), shiftOf('s4', 'w05', berlin(18, 16), berlin(18, 20)),
        ];
        const span13 = defineRule<Shift>({ id: 'span-13h', groupBy: 'worker', measure: { span: 'minutes' }, window: { period: 'day' }, levels: [{ above: 13 * 60, severity: 'warning' }] });
        expect(rows(run(split, [span13], week1))).toEqual([['w05', b(17, 0), b(18, 0), 14 * 60, 2]]);
        // An overlap leaves no idle time: 07-11 and 09-12 leave only 12-17 idle.
        const overlapping = [...split, shiftOf('s5', 'w05', berlin(17, 9), berlin(17, 12))];
        const idle4 = defineRule<Shift>({ id: 'idle-4h', groupBy: 'worker', measure: { idleGap: 'minutes' }, window: { period: 'day' }, levels: [{ above: 4 * 60, severity: 'warning' }] });
        expect(rows(run(overlapping, [idle4], week1))).toEqual([['w05', b(17, 0), b(18, 0), 5 * 60, 3]]);

        const sixDays = [16, 17, 18, 19, 20, 21, 23, 24, 25, 26, 27].map(day => shiftOf(`d${day}`, 'w06', berlin(day, 8), berlin(day, 16)));
        const twoDaysOff = defineRule<Shift>({ id: 'two-days-off', groupBy: 'worker', measure: { days: 'withItems' }, window: { period: 'week' }, levels: [{ above: 5, severity: 'warning' }] });
        expect(rows(run(sixDays, [twoDaysOff], twoWeeks))).toEqual([['w06', b(16, 0), b(23, 0), 6, 6]]);
    });

    it('a streak counts consecutive working days, or consecutive items that match', () => {
        const week = [16, 17, 18, 19, 20, 21, 22].map(day => shiftOf(`k${day}`, 'w07', berlin(day, 8), berlin(day, 16)));
        const sixDays = defineRule<Shift>({ id: 'six-days', groupBy: 'worker', measure: { streak: { unit: 'day' } }, levels: [{ above: 6, severity: 'warning' }] });
        expect(rows(run(week, [sixDays], twoWeeks))).toEqual([['w07', b(16, 8), b(22, 16), 7, 7]]);

        const isNight = (shift: Shift): boolean => Number(shift.startsAt.slice(11, 13)) >= 20;
        const nights = [
            ...[16, 17, 18, 19].map(day => shiftOf(`n${day}`, 'w08', berlin(day, 22), berlin(day, 30))),
            shiftOf('d20', 'w08', berlin(20, 8), berlin(20, 16)),
            shiftOf('n21', 'w08', berlin(21, 22), berlin(21, 30)),
        ];
        const threeNights = defineRule<Shift>({ id: 'three-nights', groupBy: 'worker', measure: { streak: { unit: 'item', when: isNight } }, levels: [{ above: 3, severity: 'warning' }] });
        expect(rows(run(nights, [threeNights], twoWeeks))).toEqual([['w08', b(16, 22), b(20, 6), 4, 4]]);
    });

    it('lead time: an item 23 h ahead is under a 24 h minimum, one 24 h ahead is not', () => {
        const items = [shiftOf('soon', 'w09', berlin(17, 8), berlin(17, 9)), shiftOf('ok', 'w10', berlin(17, 9), berlin(17, 10))];
        const ahead = defineRule<Shift>({ id: 'book-ahead', measure: { leadTime: 'minutes' }, levels: [{ below: 24 * 60, severity: 'warning' }] });
        expect(rows(run(items, [ahead], week1, { now: Date.parse(berlin(16, 9)) }))).toEqual([[undefined, b(17, 8), b(17, 9), 23 * 60, 1]]);
    });

    it('a ratio at each instant: one senior to five juniors from 01:00 to 03:00 is under 1:4, a hand-over inside it included', () => {
        const night = (id: string, grade: Shift['grade'], from: number, to: number): Shift => shiftOf(id, id, berlin(16, from), berlin(16, to), { grade });
        const ward = [
            // A senior alone has no juniors to be a ratio of.
            night('s0', 'senior', 20, 22),
            night('s1', 'senior', 22, 30), night('j1', 'junior', 22, 30), night('j2', 'junior', 22, 30), night('j3', 'junior', 22, 30),
            night('j4', 'junior', 25, 27), night('j5', 'junior', 25, 26), night('j6', 'junior', 26, 27),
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
        expect(rows(run(shifts, [fair], twoWeeks, { keys: workers }))).toEqual([['w04', ...march, 3, 5], ['w05', ...march, 2, 0]]);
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
        expect(rows(run(sunday, [daily(() => 'America/New_York')], week1))).toEqual([['w01', iso(Date.parse('2026-03-15T00:00:00-04:00')), iso(Date.parse('2026-03-16T00:00:00-04:00')), 360, 2]]);
    });
});

describe('keys and groupBy (T-36)', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('with keys, a worker with no shifts is under 20 h and an empty ward is under coverage; without keys they are not, and a dev notice names the rule', () => {
        vi.stubGlobal('ngDevMode', true);
        const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const contract = defineRule<Shift>({ id: 'contract-min', groupBy: 'worker', measure: { total: 'minutes' }, window: { period: 'week' }, levels: [{ below: 20 * 60, severity: 'warning' }] });
        const staffed = coverage<Shift>({ dimension: 'ward', min: 1 });
        const keys = (dimension: string): readonly string[] => (dimension === 'worker' ? [...WORKERS, 'w13'] : [...WARDS, 'ward-d']);
        const withKeys = run(ROSTER_SHIFTS, [contract, staffed], week1, { keys });
        expect(rows(withKeys.filter(v => v.ruleId === 'contract-min'))).toEqual([['w13', b(16, 0), b(23, 0), 0, 0]]);
        expect(rows(withKeys.filter(v => v.key === 'ward-d'))).toEqual([['ward-d', b(16, 0), b(23, 0), 0, 0]]);
        expect(error).not.toHaveBeenCalled();

        const without = run(ROSTER_SHIFTS, [contract, staffed], week1);
        expect(without.filter(v => v.key === 'w13' || v.key === 'ward-d')).toEqual([]);
        expect(error).toHaveBeenCalledWith(expect.stringContaining('"contract-min"'));
        expect(error).toHaveBeenCalledWith(expect.stringContaining('"coverage:ward"'));

        // Without keys, a worker's empty week is not read as 0 either. The notice comes once per rule, and only for a
        // level an empty week reaches: a lower bound of 0 is one, a level above 40 h is not.
        const overtime = defineRule<Shift>({ id: 'overtime', groupBy: 'worker', measure: { total: 'minutes' }, window: { period: 'week' }, levels: [{ above: 40 * 60, severity: 'warning' }] });
        const shortWeek = defineRule<Shift>({ id: 'short-week', groupBy: 'worker', measure: { total: 'minutes' }, window: { period: 'week' }, levels: [{ atLeast: 0, below: 8 * 60, severity: 'info' }] });
        const lateStarter = [shiftOf('late', 'w01', berlin(24, 8), berlin(24, 16))];
        expect(rows(run(lateStarter, [contract, overtime, shortWeek], twoWeeks).filter(v => v.ruleId === 'contract-min'))).toEqual([['w01', b(23, 0), iso(Date.parse('2026-03-30T00:00:00+02:00')), 480, 1]]);
        const notices = error.mock.calls.map(([message]) => String(message));
        expect(['contract-min', 'overtime', 'short-week'].map(id => notices.filter(notice => notice.includes(`"${id}"`)).length)).toEqual([1, 0, 1]);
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
