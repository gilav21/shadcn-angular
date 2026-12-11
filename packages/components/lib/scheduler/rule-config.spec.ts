import { describe, expect, it } from 'vitest';
import type { QueryField } from '../query';
import { shiftAdapter } from './__fixtures__/adapters';
import { CONTRACTS, ROSTER_SHIFTS, ROSTER_VACATION, ROSTER_ZONE } from './__fixtures__/hospital-roster';
import type { Shift } from './__fixtures__/hospital-roster';
import { defineRuleActions, validateChange } from './rule-actions';
import { defineChangeRule, freezeBefore, lockPast, onlyWhen } from './rule-changes';
import { compileRules, ruleToConfig } from './rule-config';
import type { RuleConfig } from './rule-config';
import { consecutive, eligible, linked, overlapPairs } from './rule-pairs';
import { validateSchedule } from './rules';
import type { SchedulerRule, ValidateScheduleOptions } from './rules';
import { concurrency, coverage, defineRule, duration, maxMinutesPerPeriod, maxPerPeriod, minGap, noDoubleBooking, requireDimension, respectBlocks, withinWindows } from './rules-builtin';

const RANGE = { start: Date.parse('2026-03-15T23:00:00Z'), end: Date.parse('2026-03-29T00:00:00Z') };
const OPTIONS: Omit<ValidateScheduleOptions<Shift>, 'rules'> = {
    adapter: shiftAdapter, range: RANGE, timeZone: ROSTER_ZONE, weekStartsOn: 1, markings: [ROSTER_VACATION], keyData: (...[, worker]) => CONTRACTS[worker],
};
const violationsOf = (rules: readonly SchedulerRule<Shift>[]) => validateSchedule(ROSTER_SHIFTS, { ...OPTIONS, rules }).violations;

/** Doctors only, as an admin builds it in the query builder. */
const DOCTORS = { type: 'group', combinator: 'and', rules: [{ type: 'condition', field: 'role', operator: 'equals', value: 'doctor' }] } as const;
/** The fields the admin's query builder offers. */
const SHIFT_FIELDS: QueryField[] = [
    { name: 'role', label: 'Role', type: 'select', options: [{ value: 'nurse', label: 'Nurse' }, { value: 'doctor', label: 'Doctor' }] },
    { name: 'breakMin', label: 'Break (min)', type: 'number' },
    { name: 'startsAt', label: 'Starts', type: 'date' },
];

describe('rules as data (T-41)', () => {
    it('a JSON rule set, with a query for `when` and bounds from the key\'s record, finds what the hand-written rules find', () => {
        const handWritten = [
            noDoubleBooking<Shift>({ dimension: 'worker', severity: 'error' }),
            minGap<Shift>({ dimension: 'worker', minutes: 11 * 60, actions: ['confirm'] }),
            maxMinutesPerPeriod<Shift>({ dimension: 'worker', period: 'week', levels: [{ above: { fromKey: 'contractMinutes', plus: 5 * 60 }, severity: 'warning', penalty: 2 }] }),
            requireDimension<Shift>({ dimension: 'worker', severity: 'info', when: shift => shift.role === 'doctor' }),
            // A date field compares by the day an item starts; untyped, an ISO time is no number and matches nothing.
            minGap<Shift>({ id: 'week-two-rest', dimension: 'worker', minutes: 20 * 60, when: shift => shift.startsAt.slice(0, 10) >= '2026-03-23' || shift.breakMin < 9 }),
        ];
        // As read from a database column: text, parsed.
        const stored = JSON.stringify([
            { preset: 'noDoubleBooking', options: { dimension: 'worker', severity: 'error' } },
            { preset: 'minGap', options: { dimension: 'worker', minutes: 660, actions: ['confirm'] } },
            { preset: 'maxMinutesPerPeriod', options: { dimension: 'worker', period: 'week', levels: [{ above: { fromKey: 'contractMinutes', plus: 300 }, severity: 'warning', penalty: 2 }] } },
            { preset: 'requireDimension', options: { dimension: 'worker', severity: 'info', when: DOCTORS } },
            {
                preset: 'minGap',
                options: {
                    id: 'week-two-rest', dimension: 'worker', minutes: 1200,
                    when: { type: 'group', combinator: 'or', rules: [{ type: 'condition', field: 'startsAt', operator: 'gte', value: '2026-03-23' }, { type: 'condition', field: 'breakMin', operator: 'lt', value: 9 }] },
                },
            },
        ]);
        const { rules, issues } = compileRules<Shift>(JSON.parse(stored) as RuleConfig[], { fields: SHIFT_FIELDS });
        const expected = violationsOf(handWritten);
        expect([issues, expected.length > 3, violationsOf(rules)]).toEqual([[], true, expected]);
    });

    it('ruleToConfig → compileRules round-trips every preset: options as data are kept, functions are left out and named', async () => {
        const presets: SchedulerRule<Shift>[] = [
            concurrency({ dimension: 'ward', levels: [{ atLeast: 3, severity: 'warning', label: 'crowded' }], combine: 'all' }),
            noDoubleBooking({ dimension: 'worker', severity: 'error', id: 'double', label: 'Double booked' }),
            minGap({ dimension: 'worker', levels: [{ below: 660, severity: 'warning' }, { below: 480, severity: 'error', actions: ['block'] }] }),
            maxPerPeriod({ dimension: 'worker', period: 'day', max: 1, measure: 'count', types: ['nurse'] }),
            maxMinutesPerPeriod({ dimension: 'worker', period: 'week', max: 40 * 60, message: 'Over the week' }),
            duration({ min: 4 * 60, max: 10 * 60, during: [{ start: new Date('2026-03-16T00:00:00Z'), end: Date.parse('2026-03-23T00:00:00Z') }] }),
            requireDimension({ dimension: 'worker', severity: 'info' }),
            respectBlocks(),
            coverage({ dimension: 'ward', min: 1 }),
            defineRule({ id: 'buildings', groupBy: 'worker', measure: { distinct: 'building' }, window: { period: 'week' }, levels: [{ above: 1, severity: 'info' }] }),
            defineRule({ id: 'unstaffed', groupBy: 'ward', measure: { concurrent: 'count', includeEmpty: true }, window: 'instant', levels: [{ below: 1, severity: 'info' }] }),
        ];
        for (const rule of presets) {
            const { config, excluded } = ruleToConfig(rule);
            const rebuilt = compileRules<Shift>(config === undefined ? [] : [JSON.parse(JSON.stringify(config)) as RuleConfig]);
            expect([rule.id, excluded, rebuilt.issues, violationsOf(rebuilt.rules)]).toEqual([rule.id, [], [], violationsOf([rule])]);
            expect(ruleToConfig(rebuilt.rules[0]).config).toEqual(config);
        }
        // Change rules and a query-built pair rule round-trip the same way.
        const kept: SchedulerRule<Shift>[] = [
            freezeBefore({ hours: 48, actions: ['override'] }),
            lockPast(),
            ...compileRules<Shift>([
                { preset: 'onlyWhen', options: { allowed: { type: 'group', combinator: 'and', rules: [{ type: 'condition', field: 'grade', operator: 'notEquals', value: 'senior' }] } } },
                { preset: 'coveredBy', options: { groupBy: 'wardId', items: { type: 'group', combinator: 'and', rules: [] }, by: DOCTORS, min: 1 } },
            ]).rules,
        ];
        for (const rule of kept) {
            const { config } = ruleToConfig(rule);
            expect(ruleToConfig(compileRules<Shift>(config === undefined ? [] : [config]).rules[0]).config).toEqual(config);
        }
        // The compiled `onlyWhen` judges a change by its query: a senior's shift is locked, a junior's moves.
        const moved = async (shift: Shift): Promise<boolean> => {
            const later = (at: string): string => new Date(Date.parse(at) + 2 * 3_600_000).toISOString();
            const change = { kind: 'update' as const, before: [shift], after: [{ ...shift, startsAt: later(shift.startsAt), endsAt: later(shift.endsAt) }] };
            return (await validateChange(ROSTER_SHIFTS, change, { ...OPTIONS, rules: [kept[2]] })).allowed;
        };
        const first = (test: (shift: Shift) => boolean): Shift => ROSTER_SHIFTS.filter(test)[0];
        const [senior, junior] = [first(shift => shift.id === 'w11-18-day'), first(shift => shift.grade === 'junior' && shift.workerId !== null)];
        expect(await Promise.all([moved(senior), moved(junior)])).toEqual([false, true]);
        // What only a function can say is left out and named; such a preset cannot be built from data.
        const functions: [SchedulerRule<Shift>, string[]][] = [
            [concurrency({ dimension: 'ward', weight: () => 1, levels: [{ atLeast: (key: string) => (key === 'ward-a' ? 2 : 3), severity: 'warning' }], when: shift => shift.role === 'nurse' }), ['weight', 'levels[0].atLeast', 'when']],
            [overlapPairs({ groupBy: 'wardId', conflict: () => true }), ['conflict']],
            [consecutive({ groupBy: 'worker', forbid: () => false, within: { hours: 16 } }), ['forbid']],
            [linked({ link: () => undefined, gap: { atMost: { days: 1 } } }), ['link']],
            [eligible({ dimension: 'worker', allowed: () => true }), ['allowed']],
            [withinWindows({ dimension: 'worker', windows: () => [] }), ['windows']],
            [defineChangeRule({ id: 'no-night-edits', check: () => false }), ['check']],
            [onlyWhen(shift => shift.role === 'nurse'), ['allowed']],
        ];
        expect(functions.map(([rule, fields]) => [ruleToConfig(rule).excluded, fields])).toEqual(functions.map(([, fields]) => [fields, fields]));
        const fromData = compileRules<Shift>(functions.slice(1, 7).map(([rule]) => ruleToConfig(rule).config ?? { preset: '' }));
        expect([fromData.rules, fromData.issues.map(issue => [issue.index, issue.code, issue.path])])
            .toEqual([[], [[0, 'needs-function', 'conflict'], [1, 'needs-function', 'forbid'], [2, 'needs-function', 'link'], [3, 'needs-function', 'allowed'], [4, 'needs-function', 'windows'], [5, 'needs-function', 'check']]]);
        // A hand-written rule has no preset to store.
        const handWritten: SchedulerRule<Shift> = { id: 'mine', check: () => [] };
        expect(ruleToConfig(handWritten)).toEqual({ config: undefined, excluded: [] });
    });

    it('an unknown preset, field or action, a bad query or a newer version is reported, and the rest of the rules still run', () => {
        const rows = [
            { preset: 'noDoubleBookng', options: { dimension: 'worker' } },
            { preset: 'minGap', options: { dimension: 'worker', minutes: 660, minuts: 600 } },
            { preset: 'concurrency', options: { dimension: 'ward', levels: [{ atleast: 3, severity: 'warning' }] } },
            { preset: 'noDoubleBooking', options: { dimension: 'worker', actions: ['page-the-manager'] } },
            { preset: 'concurrency', options: { dimension: 'ward', levels: [{ atLeast: 3, severity: 'warning', actions: ['page-the-manager'] }] } },
            { preset: 'requireDimension', options: { dimension: 'worker', when: 'role = doctor' } },
            { preset: 'minGap', version: 2, options: { dimension: 'worker', minutes: 660 } },
            null,
            { preset: 'concurrency', options: 'ward' },
            { preset: 'maxPerPeriod', options: { dimension: 'worker', period: 'fortnight', max: 1 } },
            { preset: 'concurrency', options: { dimension: 'ward', levels: [], weight: 'students' } },
            { preset: 'coverage', options: { dimension: 'ward' } },
            { preset: 'noDoubleBooking', options: { dimension: 'worker', types: 'nurse' } },
            { preset: 'noDoubleBooking', options: { dimension: 'worker', actions: [3] } },
            { preset: 'requireDimension', options: { dimension: 'worker', when: { type: 'group', combinator: 'or', rules: [{ type: 'condition', field: 'role', operator: 'is', value: 'doctor' }] } } },
            { preset: 'requireDimension', options: { dimension: 'worker', when: { type: 'group', combinator: 'and', rules: [{ type: 'condition', field: 'wardId', operator: 'equals', value: 'ward-a' }] } } },
            { preset: 'defineRule', options: { id: 'hours', groupBy: 'worker', measure: { total: { weight: 'hours' } }, window: { period: 'week' }, levels: [] } },
            { preset: 'noDoubleBooking', options: { dimension: 'worker', severity: 'error' } },
        ] as unknown as RuleConfig[];
        const { rules, issues } = compileRules<Shift>(rows, { fields: SHIFT_FIELDS });
        expect(issues.map(issue => [issue.index, issue.code, issue.path])).toEqual([
            [0, 'unknown-preset', undefined],
            [1, 'unknown-field', 'minuts'],
            [2, 'unknown-field', 'levels[0].atleast'],
            [3, 'unknown-action', 'actions[0]'],
            [4, 'unknown-action', 'levels[0].actions[0]'],
            [5, 'invalid', 'when'],
            [6, 'unsupported-version', undefined],
            [7, 'invalid', undefined],
            [8, 'invalid', 'options'],
            [9, 'invalid', 'period'],
            [10, 'needs-function', 'weight'],
            [11, 'invalid', 'min'],
            [12, 'invalid', 'types'],
            [13, 'invalid', 'actions[0]'],
            [14, 'invalid', 'when'],
            [15, 'invalid', 'when'],
            [16, 'needs-function', 'measure.total.weight'],
        ]);
        expect(issues[0].message).toBe('Unknown rule preset "noDoubleBookng".');
        // A stored query on a field the builder no longer offers.
        expect(issues[15].message).toContain('Unknown field "wardId"');
        // The one good row runs as it would alone.
        expect(violationsOf(rules)).toEqual(violationsOf([noDoubleBooking({ dimension: 'worker', severity: 'error' })]));
        // An action the host registers is known; configs written in an older version still compile.
        const registered = compileRules<Shift>([rows[3], { ...rows[17], version: 1 }], { actions: defineRuleActions<Shift>({ 'page-the-manager': {} }) });
        expect([registered.rules.length, registered.issues]).toEqual([2, []]);
    });
});
