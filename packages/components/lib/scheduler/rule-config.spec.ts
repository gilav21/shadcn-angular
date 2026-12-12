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
/** The fields the admin's query builder offers; `day` is computed from the shift. */
const SHIFT_FIELDS: QueryField[] = [
    { name: 'role', label: 'Role', type: 'select', options: [{ value: 'nurse', label: 'Nurse' }, { value: 'doctor', label: 'Doctor' }] },
    { name: 'breakMin', label: 'Break (min)', type: 'number' },
    { name: 'day', label: 'Day', type: 'date' },
];
const readShift = (shift: Shift, field: string): unknown => (field === 'day' ? shift.startsAt : shift[field as keyof Shift]);

describe('rules as data (T-41)', () => {
    it('a JSON rule set, with queries, bounds from the key\'s record and named actions, finds what the hand-written rules find', () => {
        const handWritten = [
            noDoubleBooking<Shift>({ dimension: 'worker', severity: 'error' }),
            minGap<Shift>({ dimension: 'worker', minutes: 11 * 60, actions: ['confirm'] }),
            maxMinutesPerPeriod<Shift>({ dimension: 'worker', period: 'week', levels: [{ above: { fromKey: 'contractMinutes', plus: 5 * 60 }, severity: 'warning', penalty: 2, actions: ['mark', 'suggest'] }] }),
            requireDimension<Shift>({ dimension: 'worker', severity: 'info', when: shift => shift.role === 'nurse' }),
            // A date field compares by the day; untyped, an ISO time is no number and would match nothing.
            minGap<Shift>({ id: 'week-two-rest', dimension: 'worker', minutes: 20 * 60, when: shift => shift.startsAt.slice(0, 10) >= '2026-03-23' || shift.breakMin < 9 }),
        ];
        // As read from a database column: text, parsed.
        const stored = JSON.stringify([
            { preset: 'noDoubleBooking', options: { dimension: 'worker', severity: 'error' } },
            { preset: 'minGap', options: { dimension: 'worker', minutes: 660, actions: ['confirm'] } },
            { preset: 'maxMinutesPerPeriod', options: { dimension: 'worker', period: 'week', levels: [{ above: { fromKey: 'contractMinutes', plus: 300 }, severity: 'warning', penalty: 2, actions: ['mark', 'suggest'] }] } },
            { preset: 'requireDimension', options: { dimension: 'worker', severity: 'info', when: { type: 'group', combinator: 'and', rules: [{ type: 'condition', field: 'role', operator: 'equals', value: 'nurse' }] } } },
            {
                preset: 'minGap',
                options: {
                    id: 'week-two-rest', dimension: 'worker', minutes: 1200,
                    when: { type: 'group', combinator: 'or', rules: [{ type: 'condition', field: 'day', operator: 'gte', value: '2026-03-23' }, { type: 'condition', field: 'breakMin', operator: 'lt', value: 9 }] },
                },
            },
        ]);
        const { rules, issues } = compileRules<Shift>(JSON.parse(stored) as RuleConfig[], { fields: SHIFT_FIELDS, getValue: readShift });
        const expected = violationsOf(handWritten);
        expect([issues, new Set(expected.map(violation => violation.ruleId)).size, violationsOf(rules)]).toEqual([[], 5, expected]);
    });

    it('ruleToConfig → compileRules round-trips every data preset under its own name, and the compiled rule behaves as the original', async () => {
        const options = { dimension: 'worker', minutes: 660 };
        const restLevels: { below: number; severity: 'warning' | 'error'; actions?: string[] }[] = [{ below: 660, severity: 'warning' }, { below: 480, severity: 'error', actions: ['block'] }];
        const presets: [SchedulerRule<Shift>, string][] = [
            [concurrency({ dimension: 'ward', levels: [{ atLeast: 3, severity: 'warning', label: 'crowded' }], combine: 'all' }), 'concurrency'],
            [noDoubleBooking({ dimension: 'worker', severity: 'error', id: 'double', label: 'Double booked' }), 'noDoubleBooking'],
            [minGap({ dimension: 'worker', levels: restLevels }), 'minGap'],
            [minGap(options), 'minGap'],
            [maxPerPeriod({ dimension: 'worker', period: 'day', max: 1, measure: 'count', types: ['nurse'] }), 'maxPerPeriod'],
            [maxMinutesPerPeriod({ dimension: 'worker', period: 'week', max: 40 * 60, message: 'Over the week' }), 'maxMinutesPerPeriod'],
            [duration({ min: 4 * 60, max: 10 * 60, during: [{ start: new Date('2026-03-16T00:00:00Z'), end: Date.parse('2026-03-23T00:00:00Z') }] }), 'duration'],
            [requireDimension({ dimension: 'worker', severity: 'info' }), 'requireDimension'],
            [respectBlocks(), 'respectBlocks'],
            [coverage({ dimension: 'ward', min: 1 }), 'coverage'],
            [defineRule({ id: 'buildings', groupBy: 'worker', measure: { distinct: 'building' }, window: { period: 'week' }, levels: [{ above: 1, severity: 'info' }] }), 'defineRule'],
            [defineRule({ id: 'unstaffed', groupBy: 'ward', measure: { concurrent: 'count', includeEmpty: true }, window: 'instant', levels: [{ below: 1, severity: 'info' }] }), 'defineRule'],
            [defineRule({ id: 'long-days', groupBy: 'worker', measure: { span: 'minutes' }, window: { rolling: { hours: 24 } }, levels: [{ above: 12 * 60, severity: 'info' }] }), 'defineRule'],
            [defineRule({ id: 'hospital-load', measure: { concurrent: 'count' }, levels: [{ atLeast: 8, severity: 'info' }] }), 'defineRule'],
            [defineRule({ id: 'days-in-a-row', groupBy: 'worker', measure: { streak: { unit: 'day' } }, levels: [{ above: 5, severity: 'warning' }] }), 'defineRule'],
        ];
        // A later edit of the options object changes neither the rule nor what it says it was built from.
        options.minutes = 1;
        restLevels[0].below = 1;
        restLevels[1].actions?.push('notify');
        for (const [rule, name] of presets) {
            const { config, excluded } = ruleToConfig(rule);
            const rebuilt = compileRules<Shift>(config === undefined ? [] : [JSON.parse(JSON.stringify(config)) as RuleConfig]);
            expect([rule.id, config?.preset, excluded, rebuilt.issues, violationsOf(rebuilt.rules)]).toEqual([rule.id, name, [], [], violationsOf([rule])]);
            expect(ruleToConfig(rebuilt.rules[0]).config).toEqual(config);
        }
        expect([ruleToConfig(presets[3][0]).config, ruleToConfig(presets[6][0]).config?.options?.['during']])
            .toEqual([{ preset: 'minGap', options: { dimension: 'worker', minutes: 660 }, version: 1 }, [{ start: '2026-03-16T00:00:00.000Z', end: Date.parse('2026-03-23T00:00:00Z') }]]);
        // Change rules and query-built rules round-trip the same way.
        const kept: SchedulerRule<Shift>[] = [
            freezeBefore({ hours: 48, actions: ['override'] }),
            lockPast(),
            ...compileRules<Shift>([
                { preset: 'onlyWhen', options: { allowed: { type: 'group', combinator: 'and', rules: [{ type: 'condition', field: 'grade', operator: 'notIn', value: ['senior'] }] } } },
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
        expect(await Promise.all([moved(first(shift => shift.id === 'w11-18-day')), moved(first(shift => shift.grade === 'junior' && shift.workerId !== null))])).toEqual([false, true]);
    });

    it('what only a function can say is left out of a config and named, and a config missing it is reported, not compiled', () => {
        const functions: [SchedulerRule<Shift>, string[]][] = [
            [concurrency({ dimension: 'ward', weight: () => 1, levels: [{ atLeast: (key: string) => (key === 'ward-a' ? 2 : 3), severity: 'warning' }], when: shift => shift.role === 'nurse' }), ['weight', 'levels[0].atLeast', 'when']],
            [minGap({ dimension: 'worker', minutes: () => 600 }), ['minutes']],
            [overlapPairs({ groupBy: 'wardId', conflict: () => true }), ['conflict']],
            [consecutive({ groupBy: 'worker', forbid: () => false, within: { hours: 16 } }), ['forbid']],
            [linked({ link: () => undefined, gap: { atMost: { days: 1 } } }), ['link']],
            [eligible({ dimension: 'worker', allowed: () => true }), ['allowed']],
            [withinWindows({ dimension: 'worker', windows: () => [] }), ['windows']],
            [defineChangeRule({ id: 'no-night-edits', check: () => false }), ['check']],
            [onlyWhen(shift => shift.role === 'nurse'), ['allowed']],
        ];
        expect(functions.map(([rule]) => ruleToConfig(rule).excluded)).toEqual(functions.map(([, paths]) => paths));
        const fromData = compileRules<Shift>(functions.slice(1).map(([rule]) => ruleToConfig(rule).config ?? { preset: '' }));
        expect([fromData.rules, fromData.issues.map(issue => [issue.code, issue.path])]).toEqual([[], [
            // minGap without its minutes would flag every gap: it needs one of the two.
            ['invalid', 'minutes'],
            ['needs-function', 'conflict'], ['needs-function', 'forbid'], ['needs-function', 'link'], ['needs-function', 'allowed'], ['needs-function', 'windows'], ['needs-function', 'check'],
            ['invalid', 'allowed'],
        ]]);
        // A hand-written rule has no preset to store.
        expect(ruleToConfig<Shift>({ id: 'mine', check: () => [] })).toEqual({ config: undefined, excluded: [] });
    });

    it('a row that cannot be read is reported, never thrown, and the other rows still run', () => {
        const nested = (operator: string, extra: object = {}) => ({ type: 'group', combinator: 'or', ...extra, rules: [{ type: 'group', combinator: 'and', rules: [{ type: 'condition', field: 'role', operator, value: 'doctor' }] }] });
        const rows = [
            { preset: 'noDoubleBookng', options: { dimension: 'worker' } },
            { preset: 'minGap', options: { dimension: 'worker', minutes: 660, minuts: 600 } },
            { preset: 'concurrency', options: { dimension: 'ward', levels: [{ atleast: 3, severity: 'warning' }] } },
            { preset: 'noDoubleBooking', options: { dimension: 'worker', actions: ['page-the-manager'] } },
            { preset: 'concurrency', options: { dimension: 'ward', levels: [{ atLeast: 3, severity: 'warning', actions: ['page-the-manager'] }] } },
            { preset: 'noDoubleBooking', options: { dimension: 'worker', severity: 'error' } },
            { preset: 'requireDimension', options: { dimension: 'worker', when: 'role = doctor' } },
            { preset: 'minGap', version: 2, options: { dimension: 'worker', minutes: 660 } },
            null,
            { preset: 'concurrency', options: 'ward' },
            { preset: 'maxPerPeriod', options: { dimension: 'worker', period: 'fortnight', max: 1 } },
            { preset: 'concurrency', options: { dimension: 'ward', levels: [], weight: 'students' } },
            { preset: 'coverage', options: { dimension: 'ward' } },
            { preset: 'noDoubleBooking', options: { dimension: 'worker', types: 'nurse' } },
            { preset: 'noDoubleBooking', options: { dimension: 'worker', actions: [3] } },
            { preset: 'requireDimension', options: { dimension: 'worker', when: nested('is') } },
            { preset: 'requireDimension', options: { dimension: 'worker', when: { type: 'group', combinator: 'and', rules: [{ type: 'condition', field: 'wardId', operator: 'equals', value: 'ward-a' }] } } },
            { preset: 'defineRule', options: { id: 'hours', groupBy: 'worker', measure: { total: { weight: 'hours' } }, window: { period: 'week' }, levels: [] } },
            { preset: 'concurrency', options: { dimension: 'ward', levels: [{ atLeast: 3 }] } },
            { preset: 'minGap', options: { dimension: 'worker', minutes: Number.POSITIVE_INFINITY } },
            { preset: 'minGap', options: { dimension: 'worker' } },
            { preset: 'maxPerPeriod', options: { dimension: 'worker', period: 'week', max: 99_999, levels: [{ above: 2400, severity: 'warning' }] } },
            { preset: 'duration', options: { min: 240, levels: [{ above: 600, severity: 'warning' }] } },
            { preset: 'duration', options: { min: 240, during: [{ start: 'next monday', end: 'friday' }] } },
            { preset: 'duration', options: { min: 240, during: [{ start: '2026-03-16T00:00:00Z', end: '2026-03-16T08:00:00Z', rrule: 'EVERY MONDAY' }] } },
            { preset: 'requireDimension', options: { dimension: 'worker', when: nested('equals', { not: 'false' }) } },
            { preset: 'defineRule', options: { id: 'mixed', groupBy: 'ward', measure: { concurrent: 'count', gap: 'minutes' }, levels: [] } },
            { preset: 'defineRule', options: { id: 'weekly', groupBy: 'worker', measure: { total: 'minutes' }, levels: [{ above: 2400, severity: 'warning' }] } },
            { preset: 'defineRule', options: { id: 'rest', measure: { gap: 'minutes' }, levels: [{ below: 660, severity: 'warning' }] } },
            { preset: 'defineRule', options: { id: 'long', groupBy: 'worker', measure: { duration: 'minutes' }, levels: [{ above: 600, severity: 'warning' }] } },
            { preset: 'defineRule', options: { id: 'fair', groupBy: 'worker', measure: { balance: { of: 'minutes' } }, window: { rolling: { days: 7 } }, levels: [] } },
            { preset: 'defineRule', options: { id: 'crowd', groupBy: 'ward', measure: { concurrent: 'count' }, window: { period: 'day' }, levels: [] } },
            { preset: 'minGap', version: 0, options: { dimension: 'worker', minutes: 660 } },
            { preset: 'minGap', version: 1.5, options: { dimension: 'worker', minutes: 660 } },
            { preset: 'duration', options: { min: 240, during: [{ start: '2026-03-16' }] } },
            { preset: 'defineRule', options: { id: 'weekly', groupBy: 'worker', measure: { total: 'minutes' }, window: { period: 'week' } } },
            { preset: 'defineRule', options: { id: 'weekly', groupBy: 'worker', measure: 'minutes', window: { period: 'week' }, levels: [] } },
            { preset: 'defineRule', options: { id: 'long-days', groupBy: 'worker', measure: { span: 'minutes' }, window: { rolling: { days: 1e12 } }, levels: [] } },
            { preset: 'lockPast', options: { judgesAhead: { days: 'two' } } },
            { preset: 'concurrency', options: { dimension: 'ward', levels: [{ atLeast: { plus: 3 }, severity: 'warning' }] } },
            { preset: 'defineRule', options: { id: 'nights', groupBy: 'worker', measure: { streak: { reach: { days: 7 } } }, levels: [] } },
            { preset: 'defineRule', options: { id: 'seniors', groupBy: 'ward', measure: { ratio: { numerator: DOCTORS } }, levels: [] } },
            { preset: 'concurrency', options: { dimension: 'ward', combine: 'max', levels: [] } },
            // A misspelt or unknown field of the row itself would otherwise be ignored.
            { preset: 'minGap', option: { dimension: 'worker', minutes: 660 } },
            { preset: 'minGap', version: '1', options: { dimension: 'worker', minutes: 660 } },
            // A bound or length the calendar cannot reach would fail every evaluation.
            { preset: 'defineRule', options: { id: 'nights', groupBy: 'worker', measure: { streak: { unit: 'day' } }, levels: [{ above: 1e12, severity: 'warning' }] } },
            { preset: 'freezeBefore', options: { hours: 1e15 } },
            { preset: 'lockPast', options: { judgesAhead: { days: -1e12 } } },
            { preset: 'requireDimension', options: { dimension: 'worker', when: DOCTORS.rules[0] } },
            { preset: 'duration', options: { min: 240, during: [{ start: {}, end: '2026-03-16T08:00:00Z' }] } },
        ] as unknown as RuleConfig[];
        const { rules, issues } = compileRules<Shift>(rows, { fields: SHIFT_FIELDS });
        expect(issues.map(issue => [issue.index, issue.code, issue.path])).toEqual([
            [0, 'unknown-preset', undefined],
            [1, 'unknown-field', 'minuts'],
            [2, 'unknown-field', 'levels[0].atleast'],
            [3, 'unknown-action', 'actions[0]'],
            [4, 'unknown-action', 'levels[0].actions[0]'],
            [6, 'invalid', 'when'],
            [7, 'unsupported-version', undefined],
            [8, 'invalid', undefined],
            [9, 'invalid', 'options'],
            [10, 'invalid', 'period'],
            [11, 'needs-function', 'weight'],
            [12, 'invalid', 'min'],
            [13, 'invalid', 'types'],
            [14, 'invalid', 'actions[0]'],
            [15, 'invalid', 'when'],
            [16, 'invalid', 'when'],
            [17, 'needs-function', 'measure.total.weight'],
            [18, 'invalid', 'levels[0].severity'],
            [19, 'invalid', 'minutes'],
            // Neither a limit nor levels would flag every gap; both would drop one unseen.
            [20, 'invalid', 'minutes'],
            [21, 'invalid', 'levels'],
            [22, 'invalid', 'min'],
            // Windows the rules could not read would throw while the calendar validates.
            [23, 'invalid', 'during[0]'],
            [24, 'invalid', 'during[0]'],
            [25, 'invalid', 'when'],
            // A definition takes one measure, with the groupBy and window that measure reads.
            [26, 'invalid', 'measure'],
            [27, 'invalid', 'window'],
            [28, 'invalid', 'groupBy'],
            [29, 'invalid', 'groupBy'],
            [30, 'unknown-field', 'window.rolling'],
            [31, 'invalid', 'window'],
            [32, 'unsupported-version', undefined],
            [33, 'unsupported-version', undefined],
            [34, 'invalid', 'during[0].end'],
            [35, 'invalid', 'levels'],
            [36, 'invalid', 'measure'],
            // A span past what a date can hold would throw while the calendar validates.
            [37, 'invalid', 'window.rolling'],
            [38, 'invalid', 'judgesAhead.days'],
            [39, 'invalid', 'levels[0].atLeast.fromKey'],
            [40, 'invalid', 'measure.streak.unit'],
            [41, 'invalid', 'measure.ratio.denominator'],
            [42, 'invalid', 'combine'],
            [43, 'unknown-field', 'option'],
            [44, 'invalid', 'version'],
            [45, 'invalid', 'levels'],
            [46, 'invalid', 'hours'],
            [47, 'invalid', 'judgesAhead'],
            [48, 'invalid', 'when'],
            [49, 'invalid', 'during[0].start'],
        ]);
        expect([issues[0].message, issues[15].message]).toEqual(['Unknown rule preset "noDoubleBookng".', '"when": Unknown field "wardId" — declared fields: role, breakMin, day.']);
        // Without the builder's fields a query's shape is checked, nested groups included: an operator an untyped field has no
        // matcher for (it would match every item), a value that does not fit its operator, and nesting no admin builds.
        const untyped = (condition: object) => ({ preset: 'requireDimension', options: { dimension: 'worker', when: { type: 'group', combinator: 'and', rules: [condition] } } });
        const deep = Array.from({ length: 40 }).reduce<object>(inner => ({ type: 'group', combinator: 'and', rules: [inner] }), { type: 'condition', field: 'role', operator: 'equals', value: 'nurse' });
        const shapes = [
            rows[15],
            untyped({ type: 'condition', field: 'breakMin', operator: 'gt', value: { $gt: 30 } }),
            untyped({ type: 'condition', field: 'icu', operator: 'isTrue' }),
            untyped({ type: 'condition', field: 'role', operator: 'in', value: 'nurse' }),
            untyped({ type: 'condition', field: 'breakMin', operator: 'between', value: [15] }),
            untyped({ type: 'condition', field: 'grade', operator: 'isEmpty', value: 'senior' }),
            // The builder's unfinished conditions complete nothing, as validateQuery holds them with fields.
            untyped({ type: 'condition', field: 'role', operator: 'equals', value: null }),
            untyped({ type: 'condition', field: 'role', operator: 'equals', value: '' }),
            untyped({ type: 'condition', field: 'role', operator: 'in', value: [] }),
            untyped({ type: 'condition', field: 'breakMin', operator: 'between', value: [null, null] }),
            { preset: 'requireDimension', options: { dimension: 'worker', when: deep } },
        ] as RuleConfig[];
        expect(compileRules<Shift>(shapes).issues.map(issue => [issue.code, issue.path])).toEqual(shapes.map(() => ['invalid', 'when']));
        // The same conditions in the shapes they take compile.
        const fitting = [
            untyped({ type: 'condition', field: 'role', operator: 'in', value: ['nurse'] }),
            untyped({ type: 'condition', field: 'breakMin', operator: 'between', value: [15, 45] }),
            untyped({ type: 'condition', field: 'grade', operator: 'isEmpty' }),
        ] as RuleConfig[];
        expect(compileRules<Shift>(fitting).issues).toEqual([]);
        // The one good row runs as it would alone.
        expect(violationsOf(rules)).toEqual(violationsOf([noDoubleBooking({ dimension: 'worker', severity: 'error' })]));
        // An action the host registers is known; a row naming no version is read as `schemaVersion`'s.
        const registered = compileRules<Shift>([rows[3], rows[5]], { actions: defineRuleActions<Shift>({ 'page-the-manager': {} }) });
        const future = compileRules<Shift>([rows[5]], { schemaVersion: 2 });
        expect([registered.rules.length, registered.issues, future.issues.map(issue => issue.code)]).toEqual([2, [], ['unsupported-version']]);
        // An invalid Date is stored as no time, and reported when compiled rather than thrown while storing.
        const { config: badDate } = ruleToConfig(duration<Shift>({ min: 240, during: [{ start: new Date('nope'), end: Date.parse('2026-03-23T00:00:00Z') }] }));
        expect(compileRules<Shift>(badDate === undefined ? [] : [badDate]).issues.map(issue => [issue.code, issue.path])).toEqual([['invalid', 'during[0].start']]);
        // A corrupt column that parses to something else entirely.
        expect(compileRules<Shift>(JSON.parse('{"rules": []}') as RuleConfig[])).toEqual({ rules: [], issues: [{ index: -1, code: 'invalid', message: 'Rule configs must be a list.' }] });
    });
});
