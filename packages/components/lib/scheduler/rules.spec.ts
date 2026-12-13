import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import { SCHEDULER_EVENT_ADAPTER } from './adapter';
import { toOccurrences } from './occurrences';
import type { Occurrence } from './occurrences';
import type { SchedulerEvent } from './types';
import { diffViolations, evaluateRules, evaluationRange, formatDays, formatSpan, highestLevel, levelEdge, previewChange, resolveLevels, ruleRange, validateSchedule } from './rules';
import type { OccurrenceDelta, RuleContext, RulesOptions, SchedulerRule, SchedulerViolation, ViolationDiff } from './rules';
import { expandWindows } from './markings';
import { concurrency, coverage, defineRule, duration, maxMinutesPerPeriod, maxPerPeriod, minGap, noDoubleBooking, requireDimension, respectBlocks, withinWindows } from './rules-builtin';
import { RULE_MESSAGE_LOCALES, ruleMessages } from './rules.locales';
import { apptAdapter, lectureAdapter, shiftAdapter } from './__fixtures__/adapters';
import { CLINIC_APPOINTMENTS, CLINIC_LUNCH, CLINIC_ZONE, jerusalem } from './__fixtures__/clinic-appointments';
import { GROUP_SIZE, ROOM_SEATS, TIMETABLE_LECTURES, TIMETABLE_MARKINGS, TIMETABLE_ZONE } from './__fixtures__/university-timetable';
import type { Lecture } from './__fixtures__/university-timetable';
import type { Appt } from './__fixtures__/clinic-appointments';
import { CONTRACTS, ROSTER_SHIFTS, ROSTER_VACATION, ROSTER_ZONE, WARDS, WORKERS, berlin } from './__fixtures__/hospital-roster';
import type { Shift } from './__fixtures__/hospital-roster';

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

const HOUR = 3_600_000;
const ROSTER_RANGE = { start: Date.parse('2026-03-15T23:00:00Z'), end: Date.parse('2026-03-29T00:00:00Z') };
const ROSTER_OPTIONS: RulesOptions<Shift> = { adapter: shiftAdapter, zone: ROSTER_ZONE, range: ROSTER_RANGE, weekStartsOn: 1, markings: [ROSTER_VACATION] };
const ROSTER_OCCURRENCES = toOccurrences(ROSTER_SHIFTS, shiftAdapter, ROSTER_RANGE, ROSTER_ZONE).occurrences;
const ROSTER_RULES: SchedulerRule<Shift>[] = [
    noDoubleBooking({ dimension: 'worker', severity: 'error' }),
    minGap({ dimension: 'worker', minutes: 11 * 60 }),
    maxMinutesPerPeriod({ dimension: 'worker', period: 'week', max: 40 * 60 }),
    requireDimension({ dimension: 'worker', severity: 'info' }),
    respectBlocks(),
];

const nightsInARow: SchedulerRule<Shift> = {
    id: 'no-back-to-back-nights',
    severity: 'warning',
    lookaround: { days: 1 },
    groupBy: 'worker',
    check: ctx => ctx.byKey('worker').flatMap(([worker, shifts]) => shifts.slice(1)
        .filter((shift, index) => isNight(ctx, shift) && isNight(ctx, shifts[index]))
        .map((shift, index) => ctx.violation({ message: `${worker} works nights in a row`, occurrences: [shifts[index], shift], key: worker }))),
};

function isNight(ctx: RuleContext<Shift>, occurrence: Occurrence<Shift>): boolean {
    return new Date(Number(ctx.get(occurrence.item, 'start'))).getUTCHours() === 21;
}

const nurseShift = (id: string, worker: string, day: number): Shift => ({ id, workerId: worker, wardId: 'ward-a', startsAt: berlin(day, 8), endsAt: berlin(day, 16), role: 'nurse', breakMin: 30 });

const moved = (occurrence: Occurrence<Shift>, hours: number, worker?: string): Occurrence<Shift> => ({
    ...occurrence,
    start: occurrence.start + hours * HOUR,
    end: occurrence.end + hours * HOUR,
    dimensions: worker === undefined ? occurrence.dimensions : { ...occurrence.dimensions, worker: [worker] },
});

/** A random change: mostly a move, sometimes only a new copy, sometimes only a delete. */
function deltaFor(kind: number, target: Occurrence<Shift>, next: Occurrence<Shift>, move: number): OccurrenceDelta<Shift> {
    if (kind < 0.1) return { add: [{ ...next, key: `copy-${move}` }] };
    if (kind < 0.2) return { remove: [target.key] };
    return { remove: [target.key], add: [next] };
}

const byKey = (id: string): Occurrence<Shift> => {
    const found = ROSTER_OCCURRENCES.find(occurrence => occurrence.key === id);
    if (!found) throw new Error(`no occurrence ${id}`);
    return found;
};

/** A violation's identity as previewChange sees it: the occurrences involved are a set. */
const identity = (violation: SchedulerViolation): string => JSON.stringify({ ...violation, occurrenceKeys: sorted(violation.occurrenceKeys) });

function sorted(list: readonly string[]): string[] {
    const copy = [...list];
    copy.sort((a, b) => a.localeCompare(b));
    return copy;
}

const ids = (violations: readonly SchedulerViolation[]): string[] => violations.map(violation => `${violation.ruleId} ${violation.key ?? ''} ${violation.occurrenceKeys.join('+')}`);

describe('evaluateRules', () => {
    it('T-14: a custom rule gets its ctx helpers; a throwing rule becomes one error violation and the others still run', () => {
        vi.stubGlobal('ngDevMode', true);
        const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const seen: string[] = [];
        const probe: SchedulerRule<Shift> = {
            id: 'probe',
            check: ctx => {
                const [first] = ctx.byKey('worker');
                seen.push(first[0], String(ctx.get(first[1][0].item, 'title')), ctx.dimensionKeys(first[1][0].item, 'ward').join(), ctx.zone, String(ctx.markings.length));
                return [];
            },
        };
        const broken: SchedulerRule<Shift> = { id: 'broken', label: 'Broken rule', check: () => { throw new Error('no data'); } };
        // A rule's own `when`, windows or lookaround fail it alone, as its check does; its range drops out of the evaluation range.
        const unreadable: SchedulerRule<Shift>[] = [
            { id: 'bad-window', during: [{ start: 'next monday', end: 'friday' }], check: () => [] },
            { id: 'bad-when', when: () => { throw new TypeError('no grade'); }, check: () => [] },
            { id: 'too-far', lookaround: { hours: 1e12 }, check: () => [] },
        ];
        const { violations, byOccurrence } = evaluateRules(ROSTER_OCCURRENCES, [probe, broken, ...unreadable, nightsInARow], ROSTER_OPTIONS);
        expect(violations.filter(violation => violation.occurrenceKeys.length === 0).map(violation => violation.ruleId)).toEqual(['broken', 'bad-window', 'bad-when', 'too-far']);
        expect(evaluationRange([...unreadable, minGap<Shift>({ dimension: 'worker', minutes: 660 })], ROSTER_OPTIONS))
            .toEqual({ start: ROSTER_RANGE.start - 660 * 60_000, end: ROSTER_RANGE.end + 660 * 60_000 });
        // The first key is the worker of the earliest shift (w02, early on Monday 16 March).
        expect(seen).toEqual(['w02', 'nurse · ward-a', 'ward-a', ROSTER_ZONE, '1']);
        expect(violations[0]).toMatchObject({ ruleId: 'broken', severity: 'error', message: 'Rule Broken rule failed: Error: no data', occurrenceKeys: [], actions: ['mark'] });
        expect(error).toHaveBeenCalledWith(expect.stringContaining('"broken"'));
        // The night workers (w01, w10, w04, w07) work nights in a row every weekday; the custom rule still ran.
        const nights = violations.filter(violation => violation.ruleId === 'no-back-to-back-nights');
        expect(new Set(nights.map(violation => violation.key))).toEqual(new Set(['w01', 'w10', 'w04', 'w07']));
        expect(nights[0]).toMatchObject({ severity: 'warning', actions: ['mark'], dimension: 'worker', instanceId: `no-back-to-back-nights||w01|${Date.parse(berlin(16, 22))}` });
        expect(byOccurrence.get('w01-17-night')?.map(violation => violation.ruleId)).toEqual(['no-back-to-back-nights', 'no-back-to-back-nights']);
    });

    it('T-14: violations wholly outside the visible range are dropped; a rule restricted by item types sees only those types', () => {
        const day = { start: jerusalem(7, 0), end: jerusalem(8, 0) };
        const occurrences = toOccurrences(CLINIC_APPOINTMENTS, apptAdapter, { start: jerusalem(6, 0), end: jerusalem(13, 0) }, CLINIC_ZONE).occurrences;
        const longVisits: SchedulerRule<Appt> = {
            id: 'long-visits', check: ctx => ctx.occurrences.filter(o => o.end - o.start >= 30 * 60_000).map(o => ctx.violation({ occurrences: [o] })),
        };
        const options: RulesOptions<Appt> = { adapter: apptAdapter, zone: CLINIC_ZONE, range: day };
        expect(evaluateRules(occurrences, [longVisits], options).violations.map(v => v.occurrenceKeys[0])).toEqual(['appt-01', 'appt-02', 'appt-04', 'appt-06', 'appt-05']);
        const typed = { ...options, itemTypes: [{ id: 'first', label: 'First visit', rules: ['long-visits'] }, { id: 'follow-up', label: 'Follow-up' }] };
        expect(evaluateRules(occurrences, [longVisits], typed).violations.map(v => v.message)).toEqual(['long-visits', 'long-visits', 'long-visits', 'long-visits', 'long-visits']);
        const followUpsOnly = { ...options, itemTypes: [{ id: 'follow-up', label: 'Follow-up', rules: ['long-visits'] }] };
        expect(evaluateRules(occurrences, [longVisits], followUpsOnly).violations).toEqual([]);
        // A night cut by `during` around midnight is in a Sunday view by its Sunday part, though its Monday part is the later one.
        const night = toOccurrences([{ ...nurseShift('night', 'w01', 22), startsAt: berlin(22, 22), endsAt: berlin(22, 30) }], shiftAdapter, ROSTER_RANGE, ROSTER_ZONE).occurrences;
        const lateAndEarly = [berlin(16, 22), berlin(16, 0, 30)].map((start, index) => ({ start: Date.parse(start), end: Date.parse([berlin(16, 23, 30), berlin(16, 6)][index]), rrule: 'FREQ=DAILY', timeZone: ROSTER_ZONE }));
        const nights: SchedulerRule<Shift> = { id: 'nights', perItem: true, during: lateAndEarly, check: ctx => ctx.occurrences.map(o => ctx.violation({ occurrences: [o] })) };
        const sunday = { start: Date.parse(berlin(22, 0)), end: Date.parse(berlin(23, 0)) };
        expect(evaluateRules(night, [nights], { ...ROSTER_OPTIONS, markings: [], range: sunday }).violations.map(v => v.occurrenceKeys)).toEqual([['night']]);
        // The same check as a rule over windows, not items: one violation per window, though it names one item.
        expect(evaluateRules(night, [{ ...nights, perItem: false }], { ...ROSTER_OPTIONS, markings: [], range: sunday }).violations.map(v => v.occurrenceKeys)).toEqual([['night'], ['night']]);
        // Two nights that meet in both windows are two violations, one per window: only one item's parts make one.
        const pair = toOccurrences([
            { ...nurseShift('night', 'w01', 22), startsAt: berlin(22, 22), endsAt: berlin(22, 30) },
            { ...nurseShift('cover', 'w02', 22), startsAt: berlin(22, 22), endsAt: berlin(22, 30) },
        ], shiftAdapter, ROSTER_RANGE, ROSTER_ZONE).occurrences;
        const together: SchedulerRule<Shift> = {
            id: 'together',
            during: lateAndEarly,
            check: ctx => ctx.occurrences.flatMap(a => ctx.occurrences.filter(b => a.key < b.key && a.start < b.end && b.start < a.end).map(b => ctx.violation({ occurrences: [a, b] }))),
        };
        expect(evaluateRules(pair, [together], { ...ROSTER_OPTIONS, markings: [], range: sunday }).violations.map(v => v.occurrenceKeys)).toEqual([['cover', 'night'], ['cover', 'night']]);
    });
});

/** A rule over the host's keys rather than the items: a worker with no shift at all. */
const idleWorkers: SchedulerRule<Shift> = {
    id: 'idle',
    severity: 'info',
    check: ctx => {
        const busy = new Set(ctx.byKey('worker').map(([worker]) => worker));
        return (ctx.keys('worker') ?? []).filter(worker => !busy.has(worker)).map(worker => ctx.violation({ message: `${worker} has no shifts`, key: worker }));
    },
};
const STAFF_OPTIONS: RulesOptions<Shift> = { ...ROSTER_OPTIONS, keys: dimension => (dimension === 'worker' ? [...WORKERS, 'w13'] : []) };

describe('host data', () => {
    it('a rule reads the keys the host lists; a violation with no items and no range is still reported', () => {
        expect(evaluateRules(ROSTER_OCCURRENCES, [idleWorkers], STAFF_OPTIONS).violations).toMatchObject([{ key: 'w13', message: 'w13 has no shifts', occurrenceKeys: [], instanceId: 'idle||w13|' }]);
        expect(evaluateRules(ROSTER_OCCURRENCES, [idleWorkers], ROSTER_OPTIONS).violations).toEqual([]);
    });

    it('a bound from the key\'s data uses each worker\'s contract; a worker without that data is never flagged', () => {
        const firstWeek = { ...ROSTER_OPTIONS, range: { start: ROSTER_RANGE.start, end: Date.parse('2026-03-22T23:00:00Z') } };
        const contract = maxMinutesPerPeriod<Shift>({ dimension: 'worker', period: 'week', levels: [{ above: { fromKey: 'contractMinutes', plus: 5 * 60 }, severity: 'warning' }] });
        const flagged = (keyData: RulesOptions<Shift>['keyData']): unknown[] =>
            evaluateRules(ROSTER_OCCURRENCES, [contract], { ...firstWeek, keyData }).violations.map(v => [v.key, v.value, v.bound]);
        // w11 works 46 h on a 20 h contract; everyone else stays within 40 h + 5 h.
        expect(flagged((...[, worker]) => CONTRACTS[worker])).toEqual([['w11', 46 * 60, 25 * 60]]);
        expect(flagged((...[, worker]) => (worker === 'w11' ? {} : CONTRACTS[worker]))).toEqual([]);
        // A level with only an upper bound reports that bound: a short week of at most 16 h (w01 works 8 h, w02 24 h).
        const short = maxMinutesPerPeriod<Shift>({ dimension: 'worker', period: 'week', levels: [{ atMost: 16 * 60, severity: 'info' }] });
        const week = [nurseShift('a', 'w01', 16), nurseShift('b', 'w02', 16), nurseShift('c', 'w02', 17), nurseShift('d', 'w02', 18)];
        const shortWeeks = evaluateRules(toOccurrences(week, shiftAdapter, ROSTER_RANGE, ROSTER_ZONE).occurrences, [short], firstWeek).violations;
        expect(shortWeeks.map(v => [v.key, v.value, v.bound])).toEqual([['w01', 8 * 60, 16 * 60]]);
        expect(shortWeeks[0].message).toMatch(/^w01: 8 h, below the minimum of 16 h, /);
    });

    it('a level without bounds matches every value and has the edge 0; a key-data bound may omit its offset', () => {
        const [level, contract] = resolveLevels([{ severity: 'info' }, { atLeast: { fromKey: 'contractMinutes' }, severity: 'warning' }], 'w11', 0, CONTRACTS['w11']);
        expect(highestLevel([level], -5)).toBe(level);
        expect(levelEdge(level)).toBe(0);
        expect(contract.atLeast).toBe(20 * 60);
    });
});

describe('grouped rules', () => {
    it('warn in dev mode when a violation comes back without its key', () => {
        vi.stubGlobal('ngDevMode', true);
        const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const keyless: SchedulerRule<Shift> = { id: 'keyless', groupBy: 'worker', check: ctx => ctx.occurrences.slice(0, 1).map(occurrence => ctx.violation({ occurrences: [occurrence] })) };
        evaluateRules(ROSTER_OCCURRENCES, [keyless], ROSTER_OPTIONS);
        expect(error).toHaveBeenCalledWith(expect.stringContaining('"keyless" groups by "worker" but returned a violation without a key'));
        error.mockClear();
        evaluateRules(ROSTER_OCCURRENCES, [nightsInARow], ROSTER_OPTIONS);
        expect(error).not.toHaveBeenCalled();
    });
});

describe('previewChange', () => {
    const state = { occurrences: ROSTER_OCCURRENCES, rules: ROSTER_RULES, options: ROSTER_OPTIONS };

    it('a rule grouped by nothing is re-run whole: a first shift for the idle worker clears that violation', () => {
        const late = byKey('w06-20-late');
        const diff = previewChange({ occurrences: ROSTER_OCCURRENCES, rules: [idleWorkers], options: STAFF_OPTIONS }, { add: [{ ...late, key: 'new', dimensions: { worker: ['w13'], ward: ['ward-b'] } }] });
        expect(diff.added).toEqual([]);
        expect(diff.removed.map(v => v.key)).toEqual(['w13']);
    });

    it('T-15: moving a shift adds and removes exactly the violations it causes', () => {
        // w12's ward-b split moved to 12:00–16:00: the double booking goes, and the two splits now touch with no rest between.
        const split = byKey('w12-18-split-b');
        const later = previewChange(state, { remove: [split.key], add: [moved(split, 2)] });
        expect(ids(later.removed)).toEqual(['noDoubleBooking:worker w12 w12-18-split-c+w12-18-split-b']);
        expect(ids(later.added)).toEqual(['minGap:worker w12 w12-18-split-c+w12-18-split-b']);
        // w06's Friday late handed to w09 on Tuesday 24 March: w06 gets her rest back, w09 is on vacation.
        const late = byKey('w06-20-late');
        const intoVacation = previewChange(state, { remove: [late.key], add: [moved(late, 4 * 24, 'w09')] });
        expect(ids(intoVacation.removed)).toEqual(['minGap:worker w06 w06-19-night+w06-20-late']);
        expect(ids(intoVacation.added)).toEqual(['respectBlocks w09 w06-20-late']);
        // Creating an unassigned shift only adds.
        const open = previewChange(state, { add: [{ ...late, key: 'new', id: 'new', dimensions: { worker: [], ward: ['ward-b'] } }] });
        expect(ids(open.added)).toEqual(['requireDimension:worker  new']);
        expect(open.removed).toEqual([]);
        // Deleting a shift only removes.
        const deleted = previewChange(state, { remove: ['open-21'] });
        expect(ids(deleted.removed)).toEqual(['requireDimension:worker  open-21']);
        expect(deleted.added).toEqual([]);
    });

    const seed = Math.floor(Math.random() * 2 ** 31);
    it(`T-15: agrees with full re-evaluation on 300 random moves (seed ${seed})`, () => {
        let state32 = seed;
        const random = (): number => {
            state32 = (state32 + 0x6d2b79f5) | 0;
            let t = Math.imul(state32 ^ (state32 >>> 15), 1 | state32);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
        };
        const rules = [
            ...ROSTER_RULES,
            nightsInARow,
            concurrency<Shift>({ dimension: 'ward', weight: shift => (shift.workerId === 'w01' ? 2 : 1), levels: [{ atLeast: 3, severity: 'warning' }, { atLeast: 5, severity: 'error' }] }),
            minGap<Shift>({ id: 'rest-tiers', dimension: 'worker', levels: [{ below: 8 * 60, severity: 'error' }, { below: 11 * 60, severity: 'warning' }] }),
            maxPerPeriod<Shift>({ dimension: 'worker', period: 'day', max: 1, measure: 'count' }),
            withinWindows<Shift>({
                dimension: 'worker',
                windows: (...[, range]) => expandWindows([{ start: berlin(15, 5), end: berlin(15, 23), rrule: 'FREQ=DAILY', timeZone: ROSTER_ZONE }], range, ROSTER_ZONE),
            }),
            // Two nurses per ward at night, one by day; Ward D has no shifts, so it is short throughout and never changes.
            coverage<Shift>({ dimension: 'ward', min: (...[, at]) => (new Date(at).getUTCHours() < 5 ? 2 : 1) }),
        ];
        const options: RulesOptions<Shift> = { ...ROSTER_OPTIONS, keys: dimension => (dimension === 'ward' ? [...WARDS, 'ward-d'] : []) };
        const full = (occurrences: readonly Occurrence<Shift>[]): Set<string> =>
            new Set(evaluateRules(occurrences, rules, options).violations.map(identity));
        const before = full(ROSTER_OCCURRENCES);
        for (let move = 0; move < 300; move++) {
            const target = ROSTER_OCCURRENCES[Math.floor(random() * ROSTER_OCCURRENCES.length)];
            const worker = random() < 0.3 ? WORKERS[Math.floor(random() * WORKERS.length)] : undefined;
            const next = moved(target, Math.round((random() - 0.5) * 60), worker);
            const delta = deltaFor(random(), target, next, move);
            const preview = previewChange({ occurrences: ROSTER_OCCURRENCES, rules, options }, delta);
            const after = full([...ROSTER_OCCURRENCES.filter(occurrence => !delta.remove?.includes(occurrence.key)), ...(delta.add ?? [])]);
            const added = [...after].filter(violation => !before.has(violation));
            const removed = [...before].filter(violation => !after.has(violation));
            expect(sorted(preview.added.map(identity)), `move ${move}`).toEqual(sorted(added));
            expect(sorted(preview.removed.map(identity)), `move ${move}`).toEqual(sorted(removed));
        }
    });

    it('a rule that fails on either side, or whose `when` throws on any item, previews as the full re-evaluation does', () => {
        vi.stubGlobal('ngDevMode', false);
        const fullDiff = (rule: SchedulerRule<Shift>, delta: OccurrenceDelta<Shift>): ViolationDiff => {
            const taken = new Set(delta.remove ?? []);
            const after = [...ROSTER_OCCURRENCES.filter(occurrence => !taken.has(occurrence.key)), ...(delta.add ?? [])];
            return diffViolations(evaluateRules(ROSTER_OCCURRENCES, [rule], ROSTER_OPTIONS).violations, evaluateRules(after, [rule], ROSTER_OPTIONS).violations);
        };
        const rows = ({ added, removed }: ViolationDiff): string[][] => [...added.map(v => ['+', v.message]), ...removed.map(v => ['-', v.message])];
        const restWhen = (when: (shift: Shift) => boolean): SchedulerRule<Shift> => minGap<Shift>({ dimension: 'worker', minutes: 11 * 60, when });
        const late = byKey('w06-20-late');
        // A shift stretched by 8 h, in the occurrence and in the item a `when` reads.
        const stretched = (occurrence: Occurrence<Shift>): OccurrenceDelta<Shift> => {
            const end = occurrence.end + 8 * HOUR;
            return { remove: [occurrence.key], add: [{ ...occurrence, end, item: { ...occurrence.item, endsAt: new Date(end).toISOString() } }] };
        };
        const unlessLong = (shift: Shift): boolean => {
            if (Date.parse(shift.endsAt) - Date.parse(shift.startsAt) > 12 * HOUR) throw new RangeError('shift too long to rate');
            return true;
        };
        const rest = restWhen(() => true);
        const week = maxMinutesPerPeriod<Shift>({ dimension: 'worker', period: 'week', max: 40 * 60 });
        // w06's six shifts from Mar 20 on, each 8 h against a 7 h cap.
        const shortLates = duration<Shift>({ max: 7 * 60, when: shift => shift.id.startsWith('w06-2') });
        const tooLong = [['+', 'Rule minGap:worker failed: RangeError: shift too long to rate'], ['-', expect.stringMatching(/^w06: 8 h between items/)]];
        const cases: [SchedulerRule<Shift>, OccurrenceDelta<Shift>, string[][]][] = [
            // Fails after the change only, in its check on the touched worker's data: the failure replaces
            // every worker's violations, w06's short rest among them.
            [
                {
                    ...rest,
                    check: ctx => {
                        if (ctx.occurrences.some(occurrence => occurrence.end - occurrence.start > 12 * HOUR)) throw new RangeError('shift too long to rate');
                        return rest.check(ctx);
                    },
                },
                stretched(byKey('w01-16-night')),
                tooLong,
            ],
            // A per-item rule the same way: the failure replaces every item's violation, not only the changed one's.
            [
                {
                    ...shortLates,
                    check: ctx => {
                        if (ctx.occurrences.some(occurrence => occurrence.end - occurrence.start > 12 * HOUR)) throw new RangeError('shift too long to rate');
                        return shortLates.check(ctx);
                    },
                },
                stretched(late),
                [['+', 'Rule duration failed: RangeError: shift too long to rate'], ...Array.from({ length: 6 }, () => ['-', '8 h, longer than 7 h'])],
            ],
            // The same in its `when`: on a worker's shift, and on an unassigned shift no worker's re-run reads.
            [restWhen(unlessLong), stretched(byKey('w01-16-night')), tooLong],
            [restWhen(unlessLong), stretched(byKey('open-21')), tooLong],
            // And before the change only, on the unassigned shift as it was: w06's short rest comes back.
            [
                restWhen(shift => {
                    if (shift.id === 'open-21' && shift.endsAt === byKey('open-21').item.endsAt) throw new RangeError('open-21 as it was');
                    return true;
                }),
                stretched(byKey('open-21')),
                [['+', expect.stringMatching(/^w06: 8 h between items/)], ['-', 'Rule minGap:worker failed: RangeError: open-21 as it was']],
            ],
            // Fails before the change only: after it, every worker's violations are back, w11's long week among them.
            [
                {
                    ...week,
                    check: ctx => {
                        if (ctx.occurrences.some(occurrence => occurrence.key === late.key && occurrence.start === late.start)) throw new RangeError('stale late');
                        return week.check(ctx);
                    },
                },
                { remove: [late.key], add: [moved(late, 4)] },
                [['+', expect.stringMatching(/^w11: 46 h of max 40 h/)], ['-', 'Rule maxMinutesPerPeriod:worker:week failed: RangeError: stale late']],
            ],
            // Fails on another worker's shift on both sides: the full evaluation changes nothing, so neither does the preview.
            [
                restWhen(shift => {
                    if (shift.workerId === 'w01') throw new TypeError('no contract for w01');
                    return true;
                }),
                { remove: [late.key], add: [moved(late, 4)] },
                [],
            ],
        ];
        for (const [rule, delta, expected] of cases) {
            expect(rows(previewChange({ ...state, rules: [rule] }, delta))).toEqual(expected);
            expect(rows(fullDiff(rule, delta))).toEqual(expected);
        }
    });

    it('a change to an item with no key in a grouped rule\'s dimension does not re-run that rule', () => {
        const unassigned = byKey('open-21');
        const diff = previewChange({ ...state, rules: [noDoubleBooking<Shift>({ dimension: 'worker' })] }, { remove: [unassigned.key], add: [moved(unassigned, 1)] });
        expect(diff).toEqual({ added: [], removed: [] });
    });
});

describe('validateSchedule (T-17)', () => {
    const found = (violations: readonly SchedulerViolation[]): string[] => violations.map(v => `${v.ruleId} ${v.key ?? ''}`);

    it('finds on the stored roster what the scheduler shows: the double booking, the short rest, the long week, the open shift, the vacation', () => {
        const { violations } = validateSchedule(ROSTER_SHIFTS, { adapter: shiftAdapter, rules: ROSTER_RULES, range: ROSTER_RANGE, timeZone: ROSTER_ZONE, weekStartsOn: 1, markings: [ROSTER_VACATION] });
        expect(found(violations)).toEqual([
            'noDoubleBooking:worker w12', 'minGap:worker w06', 'maxMinutesPerPeriod:worker:week w11', 'requireDimension:worker ', 'respectBlocks w09',
        ]);
    });

    it('T-28: with no rules nothing is a violation, and the engine reads no item: the double booking just sits there', () => {
        let reads = 0;
        const doubleBooked = { adapter: shiftAdapter, range: ROSTER_RANGE, timeZone: ROSTER_ZONE, markings: [ROSTER_VACATION] };
        expect(validateSchedule(ROSTER_SHIFTS, { ...doubleBooked, rules: [noDoubleBooking({ dimension: 'worker' })] }).violations.map(v => v.key)).toEqual(['w12']);
        // A schedule past the 5000 occurrences a view places is checked whole: 200 daily rotas through June, and a clash on its last day.
        const rotas: SchedulerEvent[] = Array.from({ length: 200 }, (...[, index]: [unknown, number]) => ({ id: `rota-${index}`, title: 'Rota', start: '2026-06-01T09:00:00', end: '2026-06-01T10:00:00', timeZone: ROSTER_ZONE, calendarId: `c${index}`, rrule: 'FREQ=DAILY;COUNT=30' }));
        const clash: SchedulerEvent = { id: 'clash', title: 'Clash', start: '2026-06-30T09:30:00', end: '2026-06-30T10:30:00', timeZone: ROSTER_ZONE, calendarId: 'c0' };
        const june = { start: Date.parse('2026-06-01T00:00:00+02:00'), end: Date.parse('2026-07-01T00:00:00+02:00') };
        expect(validateSchedule([...rotas, clash], { adapter: SCHEDULER_EVENT_ADAPTER, rules: [noDoubleBooking({ dimension: 'calendar' })], range: june, timeZone: ROSTER_ZONE }).violations.map(v => v.key)).toEqual(['c0']);
        const counting: typeof shiftAdapter = Object.create(shiftAdapter, {
            start: { value: (shift: Shift, zone?: string) => { reads++; return shiftAdapter.start(shift, zone); } },
        });
        expect(validateSchedule(ROSTER_SHIFTS, { ...doubleBooked, adapter: counting, rules: [] }))
            .toEqual({ violations: [], byOccurrence: new Map(), byKey: new Map() });
        expect(reads).toBe(0);
    });

    it('on the timetable: the full room and the double-booked teacher, and no class on a holiday the markings skip', () => {
        const firstWeek = { start: Date.parse('2026-03-01T23:00:00Z'), end: Date.parse('2026-03-08T23:00:00Z') };
        const rules = [
            concurrency<Lecture>({ dimension: 'room', weight: lecture => GROUP_SIZE[lecture.groupId], levels: [{ atLeast: room => ROOM_SEATS[room] + 1, severity: 'error' }] }),
            noDoubleBooking<Lecture>({ dimension: 'teacher' }),
        ];
        const base = { adapter: lectureAdapter, rules, timeZone: TIMETABLE_ZONE, markings: TIMETABLE_MARKINGS };
        expect(found(validateSchedule(TIMETABLE_LECTURES, { ...base, range: firstWeek }).violations)).toEqual(['concurrency:room R3', 'noDoubleBooking:teacher t-levi']);
        // g1 has CS101 and MA201 every Monday; on Easter Monday both are skipped.
        const twoOnMonday = [maxPerPeriod<Lecture>({ dimension: 'group', period: 'day', max: 1, measure: 'count' })];
        const easterWeek = { start: Date.parse('2026-04-05T22:00:00Z'), end: Date.parse('2026-04-12T22:00:00Z') };
        expect(validateSchedule(TIMETABLE_LECTURES, { ...base, rules: twoOnMonday, range: easterWeek }).violations).toEqual([]);
        expect(validateSchedule(TIMETABLE_LECTURES, { ...base, rules: twoOnMonday, range: easterWeek, markings: [] }).violations.map(v => v.key)).toEqual(['g1']);
    });

    it('on the clinic: the overbooked doctor and the appointment in lunch', () => {
        const week = { start: jerusalem(6, 0), end: jerusalem(13, 0) };
        const rules = [noDoubleBooking<Appt>({ dimension: 'doctor', severity: 'error' }), respectBlocks<Appt>()];
        const { violations } = validateSchedule(CLINIC_APPOINTMENTS, { adapter: apptAdapter, rules, range: week, timeZone: CLINIC_ZONE, markings: CLINIC_LUNCH });
        expect(violations.map(v => [v.ruleId, v.key, v.occurrenceKeys])).toEqual([
            ['noDoubleBooking:doctor', 'dr-a', ['appt-01', 'appt-02']],
            ['respectBlocks', 'dr-a', ['appt-04']],
        ]);
    });

    it('reads the items the rules look around for: a week that began before the range', () => {
        // The T-16 week (8 h on Sunday 22 March, 33 h Monday to Thursday) seen from Monday 23 March, weeks starting on Sunday.
        const shifts: Shift[] = [22, 23, 24, 25, 26].map(day => nurseShift(`w02-${day}`, 'w02', day));
        shifts.push({ ...shifts[1], id: 'w02-23-extra', startsAt: berlin(23, 17), endsAt: berlin(23, 18) });
        const range = { start: Date.parse(berlin(23, 0)), end: Date.parse(berlin(28, 0)) };
        const rules = [maxMinutesPerPeriod<Shift>({ dimension: 'worker', period: 'week', max: 40 * 60 })];
        expect(validateSchedule(shifts, { adapter: shiftAdapter, rules, range, timeZone: ROSTER_ZONE, weekStartsOn: 0 }).violations.map(v => v.value)).toEqual([41 * 60]);
    });
});

describe('lookaround', () => {
    // A worker's week: 8 h on Sunday 22 March, then Monday to Thursday; the visible range starts after the week does.
    const week = (weekStartsOn: 0 | 1, firstVisibleDay: number): SchedulerViolation[] => {
        const shifts: Shift[] = [22, 23, 24, 25, 26].map(day => ({ id: `w02-${day}`, workerId: 'w02', wardId: 'ward-a', startsAt: berlin(day, 8), endsAt: berlin(day, 16), role: 'nurse', breakMin: 30 }));
        shifts.push({ ...shifts[1], id: 'w02-23-extra', startsAt: berlin(23, 17), endsAt: berlin(23, 18) });
        const range = { start: Date.parse(berlin(firstVisibleDay, 0)), end: Date.parse(berlin(28, 0)) };
        const rules = [maxMinutesPerPeriod<Shift>({ dimension: 'worker', period: 'week', max: 40 * 60 })];
        const occurrences = toOccurrences(shifts, shiftAdapter, evaluationRange(rules, { range, zone: ROSTER_ZONE, weekStartsOn }), ROSTER_ZONE).occurrences;
        return evaluateRules(occurrences, rules, { adapter: shiftAdapter, zone: ROSTER_ZONE, range, weekStartsOn }).violations;
    };

    it.each([
        { weekStartsOn: 0 as const, expected: [[41 * 60, '2026-03-21T23:00:00.000Z']] },
        { weekStartsOn: 1 as const, expected: [] },
    ])('T-16: a 41st hour on Monday counts the Sunday before the view only when weeks start on Sunday (weekStartsOn $weekStartsOn)', ({ weekStartsOn, expected }) => {
        // The view starts on Monday 23 March. A Sunday-start week holds all 41 hours; a Monday-start week leaves Sunday in the week before (33 h).
        const violations = week(weekStartsOn, 23);
        expect(violations.map(v => [v.value, new Date(v.range?.start ?? 0).toISOString()])).toEqual(expected);
    });

    it('a duration lookaround widens by calendar days in the zone plus hours and minutes; a function decides itself', () => {
        const range = { start: Date.parse('2026-03-29T00:00:00+01:00'), end: Date.parse('2026-03-30T00:00:00+02:00') };
        const widened = ruleRange({ lookaround: { weeks: 1, days: 1, hours: 2, minutes: 30 } }, { range, zone: ROSTER_ZONE });
        // Eight calendar days before Sunday 29 March is Saturday 21 March at 00:00 CET; eight after is Tuesday 7 April at 00:00 CEST.
        expect([widened.start, widened.end]).toEqual([Date.parse('2026-03-20T21:30:00+01:00'), Date.parse('2026-04-07T02:30:00+02:00')]);
        expect(ruleRange({}, { range, zone: ROSTER_ZONE })).toBe(range);
        const custom = ruleRange({ lookaround: (visible, clock) => ({ start: visible.start - clock.weekStartsOn, end: visible.end }) }, { range, zone: ROSTER_ZONE, locale: 'en-GB' });
        expect(custom.start).toBe(range.start - 1);
        // With neither a week start nor a locale, weeks start on Sunday (English).
        const lookaround = (visible: { start: number; end: number }, clock: { weekStartsOn: number }): { start: number; end: number } => ({ start: visible.start - clock.weekStartsOn, end: visible.end });
        expect(ruleRange({ lookaround }, { range, zone: ROSTER_ZONE }).start).toBe(range.start);
        expect(evaluationRange([], { range, zone: ROSTER_ZONE })).toEqual(range);
    });
});

describe('minGap lookaround', () => {
    it('reaches back as far as its widest level, or a day when a level\'s bound is not fixed', () => {
        // The view starts Monday 23 March; the previous shift ended at 20:00 on Sunday, 6 h before the next.
        const shifts: Shift[] = [nurseShift('sun', 'w01', 22), { ...nurseShift('mon', 'w01', 23), startsAt: berlin(23, 2), endsAt: berlin(23, 8) }];
        shifts[0] = { ...shifts[0], startsAt: berlin(22, 12), endsAt: berlin(22, 20) };
        const range = { start: Date.parse(berlin(23, 0)), end: Date.parse(berlin(24, 0)) };
        const tiers = minGap<Shift>({ dimension: 'worker', levels: [{ below: 11 * 60, severity: 'warning' }] });
        const occurrences = toOccurrences(shifts, shiftAdapter, evaluationRange([tiers], { range, zone: ROSTER_ZONE }), ROSTER_ZONE).occurrences;
        expect(evaluateRules(occurrences, [tiers], { adapter: shiftAdapter, zone: ROSTER_ZONE, range }).violations.map(v => v.value)).toEqual([6 * 60]);
        const perWorker = minGap<Shift>({ dimension: 'worker', levels: [{ below: { fromKey: 'restMinutes' }, severity: 'warning' }] });
        expect(ruleRange(perWorker, { range, zone: ROSTER_ZONE }).start).toBe(Date.parse(berlin(22, 0)));
        const everyGap = minGap<Shift>({ dimension: 'worker', levels: [{ severity: 'info' }] });
        expect(ruleRange(everyGap, { range, zone: ROSTER_ZONE }).start).toBe(Date.parse(berlin(22, 0)));
        // Levels per key or per pair may need any gap, so they look back a day too.
        const hour = [{ below: 60, severity: 'warning' as const }];
        const perKey = defineRule<Shift>({ id: 'per-key', groupBy: 'worker', measure: { gap: 'minutes' }, levels: () => hour });
        const perPair = defineRule<Shift>({ id: 'per-pair', groupBy: 'worker', measure: { gap: 'minutes', levelsFor: () => hour } });
        expect([perKey, perPair].map(rule => ruleRange(rule, { range, zone: ROSTER_ZONE }).start)).toEqual([Date.parse(berlin(22, 0)), Date.parse(berlin(22, 0))]);
        // Of several fixed bounds, the widest.
        const twoTiers = minGap<Shift>({ dimension: 'worker', levels: [{ below: 9 * 60, severity: 'error' }, { below: 11 * 60, severity: 'warning' }] });
        expect(ruleRange(twoTiers, { range, zone: ROSTER_ZONE }).start).toBe(range.start - 11 * 3_600_000);
    });
});

describe('messages', () => {
    it('come in the options\' locale, by language, falling back to English; durations use the locale\'s units', () => {
        const options = { ...ROSTER_OPTIONS, locale: 'he-IL' };
        const [rest] = evaluateRules(ROSTER_OCCURRENCES, [minGap<Shift>({ dimension: 'worker', minutes: 11 * 60 })], options).violations;
        expect(rest.message).toMatch(/^w06: 8 ש׳ בין פריטים, נדרשים לפחות 11 ש׳, /);
        expect(ruleMessages('xx')).toBe(RULE_MESSAGE_LOCALES['en']);
        // A locale with an underscore, as ruleMessages takes it, also formats dates; a tag Intl rejects falls back to English.
        const gapIn = (locale: string): string => evaluateRules(ROSTER_OCCURRENCES, [minGap<Shift>({ dimension: 'worker', minutes: 11 * 60 })], { ...ROSTER_OPTIONS, weekStartsOn: undefined, locale }).violations[0].message;
        expect(gapIn('zh_TW')).toMatch(/^w06：间隔 8 小时/);
        expect(gapIn('not a locale!')).toMatch(/^w06: 8 h between items/);
        expect(ruleMessages('ZH_tw')).toBe(RULE_MESSAGE_LOCALES['zh']);
        const custom = { ...RULE_MESSAGE_LOCALES['en'], gap: () => 'rest!' };
        expect(ruleMessages(custom)).toBe(custom);
        expect(evaluateRules(ROSTER_OCCURRENCES, [minGap<Shift>({ dimension: 'worker', minutes: 11 * 60 })], { ...ROSTER_OPTIONS, messages: custom }).violations[0].message).toBe('rest!');
        // Every language has every message.
        const keys = Object.keys(RULE_MESSAGE_LOCALES['en']).sort((a, b) => a.localeCompare(b));
        for (const messages of Object.values(RULE_MESSAGE_LOCALES)) expect(Object.keys(messages).sort((a, b) => a.localeCompare(b))).toEqual(keys);
    });

    it('format minutes as hours and minutes', () => {
        const at = (minutes: number): string => {
            const shifts: Shift[] = [
                { id: 'a', workerId: 'w01', wardId: 'ward-a', startsAt: berlin(18, 6), endsAt: berlin(18, 8), role: 'nurse', breakMin: 0 },
                { id: 'b', workerId: 'w01', wardId: 'ward-a', startsAt: new Date(Date.parse(berlin(18, 8)) + minutes * 60_000).toISOString(), endsAt: berlin(18, 23), role: 'nurse', breakMin: 0 },
            ];
            const occurrences = toOccurrences(shifts, shiftAdapter, ROSTER_RANGE, ROSTER_ZONE).occurrences;
            return evaluateRules(occurrences, [minGap<Shift>({ dimension: 'worker', minutes: 11 * 60 })], ROSTER_OPTIONS).violations[0].message.split(' between')[0];
        };
        expect([at(45), at(60), at(150)]).toEqual(['w01: 45 min', 'w01: 1 h', 'w01: 2 h 30 min']);
    });

    it('name a range by its shape, zone and locale, however many other ranges were named in between', () => {
        const shift = { start: Date.parse(berlin(18, 10)), end: Date.parse(berlin(18, 12)) };
        const week = { start: Date.parse(berlin(16, 0)), end: Date.parse(berlin(23, 0)) };
        const named = (): string[] => [formatSpan(shift, ROSTER_ZONE, 'en'), formatDays(week, ROSTER_ZONE, 'en'), formatSpan(shift, 'America/New_York', 'en'), formatSpan(shift, ROSTER_ZONE, 'de'), formatSpan({ start: shift.start, end: shift.start - HOUR }, ROSTER_ZONE, 'en'), formatDays(shift, ROSTER_ZONE, 'en')];
        const first = named();
        expect(first).toEqual([
            expect.stringMatching(/^Wed, Mar 18, 10:00\s–\s12:00$/),
            expect.stringMatching(/^Mar 16\s–\s22$/),
            expect.stringMatching(/^Wed, Mar 18, 05:00\s–\s07:00$/),
            expect.stringMatching(/^Mi\., 18\. März, 10:00\s?–\s?12:00/),
            'Wed, Mar 18, 10:00',
            'Mar 18',
        ]);
        // More ranges than the text cache holds: a range named before them still comes back the same.
        for (let minute = 0; minute < 6000; minute++) formatSpan({ start: shift.start + minute * 60_000, end: shift.end }, ROSTER_ZONE, 'en');
        expect(named()).toEqual(first);
    });
});

describe('types', () => {
    it('T-20: the rule context and its occurrences are typed as the developer\'s T', () => {
        expectTypeOf<RuleContext<Shift>['occurrences'][number]['item']>().toEqualTypeOf<Shift>();
        expectTypeOf<Parameters<RuleContext<Shift>['get']>[0]>().toEqualTypeOf<Shift>();
        expectTypeOf(noDoubleBooking<Appt>({ dimension: 'doctor', when: appt => appt.kind === 'first' })).toEqualTypeOf<SchedulerRule<Appt>>();
        // @ts-expect-error the filter receives an Appt, which has no wardId
        noDoubleBooking<Appt>({ dimension: 'doctor', when: appt => appt.wardId === 'x' });
        expect(noDoubleBooking<Appt>({ dimension: 'doctor' }).groupBy).toBe('doctor');
        // A limit or the levels that replace it, never neither.
        // @ts-expect-error minGap needs minutes or levels
        minGap<Shift>({ dimension: 'worker' });
        // @ts-expect-error maxPerPeriod needs max or levels
        maxPerPeriod<Shift>({ dimension: 'worker', period: 'week' });
        // @ts-expect-error levels take the place of minutes, so not both
        minGap<Shift>({ dimension: 'worker', minutes: 60, levels: [{ below: 30, severity: 'error' }] });
        // @ts-expect-error levels take the place of min and max, so not both
        duration<Shift>({ min: 15, levels: [{ below: 30, severity: 'error' }] });
    });
});
