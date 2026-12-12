import { describe, expect, it } from 'vitest';
import {
    changeConditionField,
    changeConditionOperator,
    compileQuery,
    countConditions,
    createCondition,
    createGroup,
    emptyQuery,
    evaluateQuery,
    MAX_QUERY_DEPTH,
    operatorsFor,
    parseQuery,
    serializeQuery,
    QueryShapeError,
    validateQuery,
    type QueryCondition,
    type QueryField,
    type QueryGroup,
    type QueryOperator,
    type QueryRule,
} from './query';

const COUNTRIES = [
    'US', 'GB', 'DE', 'FR', 'IL', 'JP', 'BR', 'IN', 'CA', 'AU',
    'ES', 'IT', 'NL', 'SE', 'NO', 'PL', 'MX', 'KR', 'ZA', 'AR',
].map((code) => ({ value: code, label: code }));

/** The CRM contacts schema every typed test runs against. */
const FIELDS: QueryField[] = [
    { name: 'name', label: 'Name', type: 'text' },
    { name: 'age', label: 'Age', type: 'number' },
    { name: 'signupDate', label: 'Signed up', type: 'date' },
    { name: 'active', label: 'Active', type: 'boolean' },
    { name: 'country', label: 'Country', type: 'select', options: COUNTRIES },
    { name: 'tags', label: 'Tags', type: 'multiselect', options: ['vip', 'lead', 'churned', 'beta'].map((t) => ({ value: t, label: t })) },
];

const ADA = { name: 'Ada Lovelace', age: 36, signupDate: '2027-03-14T22:41:00', active: true, country: 'GB', tags: ['vip', 'beta'] };
const GRACE = { name: 'Grace Hopper', age: 85, signupDate: new Date(2027, 2, 13, 9, 30), active: false, country: 'US', tags: ['lead'] };
const LINUS = { name: 'Linus', age: null, signupDate: null, active: null, country: null, tags: [] };
const NOAM = { name: 'נועם כהן', age: '41', signupDate: '2027-03-15', active: true, country: 'IL', tags: null };

const cond = (field: string, operator: QueryOperator, value?: unknown): QueryCondition =>
    ({ type: 'condition', field, operator, value });
const group = (combinator: 'and' | 'or', rules: QueryRule[], not = false): QueryGroup =>
    ({ type: 'group', combinator, not, rules });

/** One condition on an undeclared field: the legacy (data-table) semantics. */
const match = (cell: unknown, operator: QueryOperator, value: unknown): boolean =>
    evaluateQuery(group('and', [cond('v', operator, value)]), { v: cell }, []);

// T-1 — moved from data-table-advanced-filter.spec.ts; expectations unchanged.
describe('evaluateQuery parity with the data-table evaluator (untyped fields)', () => {
    it('handles text operators case-insensitively', () => {
        expect(match('Hello World', 'contains', 'world')).toBe(true);
        expect(match('Hello', 'notContains', 'xyz')).toBe(true);
        expect(match('Hello', 'startsWith', 'he')).toBe(true);
        expect(match('Hello', 'endsWith', 'LO')).toBe(true);
        expect(match('Hello', 'equals', 'hello')).toBe(true);
        expect(match('Hello', 'notEquals', 'bye')).toBe(true);

        expect(match('Hello World', 'contains', 'globe')).toBe(false);
        expect(match('Hello', 'notContains', 'ELL')).toBe(false);
        expect(match('Hello', 'startsWith', 'lo')).toBe(false);
        expect(match('Hello', 'endsWith', 'he')).toBe(false);
        expect(match('Hello', 'equals', 'hell')).toBe(false);
        expect(match('Hello', 'notEquals', 'HELLO')).toBe(false);
    });

    it('handles numeric comparisons', () => {
        expect(match(10, 'gt', 5)).toBe(true);
        expect(match(10, 'gte', 10)).toBe(true);
        expect(match(3, 'lt', 5)).toBe(true);
        expect(match(5, 'lte', 5)).toBe(true);
        expect(match(5, 'gt', 10)).toBe(false);
        expect(match('500', 'equals', 500)).toBe(true); // numeric loose-equals
    });

    it('an empty cell is no number: it never satisfies a numeric comparison', () => {
        for (const empty of [null, undefined, '', '  ']) {
            expect(match(empty, 'lt', 5)).toBe(false);
            expect(match(empty, 'lte', 0)).toBe(false);
            expect(match(empty, 'gte', 0)).toBe(false);
            expect(match(empty, 'equals', 0)).toBe(false);
            expect(match(empty, 'isEmpty', undefined)).toBe(true);
        }
    });

    it('matches a Date cell by its ISO text, not by a quoted JSON string', () => {
        const cell = new Date('2024-03-05T00:00:00Z');
        expect(match(cell, 'startsWith', '2024-03')).toBe(true);
        expect(match(cell, 'equals', '2024-03-05T00:00:00.000Z')).toBe(true);
    });

    it('handles empty / not-empty', () => {
        expect(match('', 'isEmpty', undefined)).toBe(true);
        expect(match('  ', 'isEmpty', undefined)).toBe(true);
        expect(match('x', 'isNotEmpty', undefined)).toBe(true);
        expect(match(null, 'isEmpty', undefined)).toBe(true);
        expect(match('x', 'isEmpty', undefined)).toBe(false);
        // The legacy evaluator read an untyped cell as text, and `[]` is the text "[]".
        expect(match([], 'isEmpty', undefined)).toBe(false);
        expect(match([], 'isNotEmpty', undefined)).toBe(true);
        expect(match('  ', 'isNotEmpty', undefined)).toBe(false);
    });

    it('refuses a tree that is no query, as the exporters do, while validation still marks its conditions', () => {
        const unfinished = cond('age', 'gt', null);
        // A posted JSON body: typed as a query, shaped as anything. A BigInt must not break the message.
        const bodies = [
            { type: 'group', combinator: 'none', rules: [unfinished] },
            { combinator: 'and', rules: [unfinished] },
            { type: 'group', combinator: 'and', not: 'false', rules: [unfinished] },
            group('or', [unfinished, { type: 'condition', field: 5, operator: 'equals', value: 10n } as unknown as QueryRule]),
        ] as unknown as QueryGroup[];
        for (const body of bodies) {
            expect(() => evaluateQuery(body, { age: 40 }, FIELDS), String(body.combinator)).toThrow(QueryShapeError);
            expect(validateQuery(body, FIELDS).map((issue) => [issue.path, issue.code]), String(body.combinator)).toContainEqual([[0], 'missingValue']);
        }
        // A rule list that is no list has no conditions to mark, and validation does not throw on it.
        const noList = { type: 'group', combinator: 'and', rules: { 0: unfinished } } as unknown as QueryGroup;
        expect(validateQuery(noList, FIELDS)).toEqual([]);
        expect(() => evaluateQuery(noList, { age: 40 }, FIELDS)).toThrow(QueryShapeError);
        // Nor does a request that carried no query.
        const missing = null as unknown as QueryGroup;
        expect(validateQuery(missing, FIELDS)).toEqual([]);
        expect(() => evaluateQuery(missing, { age: 40 }, FIELDS)).toThrow(QueryShapeError);
        // A body nested past any real query is refused, not walked until the stack runs out.
        let deep: QueryGroup = group('and', [unfinished]);
        for (let level = 0; level < 20_000; level++) deep = group('and', [deep]);
        expect(validateQuery(deep, FIELDS)).toEqual([]);
        expect(() => evaluateQuery(deep, { age: 40 }, FIELDS)).toThrow(QueryShapeError);
    });

    it('matches everything for an unknown operator, Object.prototype names included, typed or not', () => {
        for (const operator of ['bogus', 'toString', 'hasOwnProperty'].map((name) => name as QueryOperator)) {
            expect(match('anything', operator, 'x'), operator).toBe(true);
            expect(evaluateQuery(group('and', [cond('v', operator, 'x')]), { v: 7 }, [{ name: 'v', label: 'V', type: 'number' }]), operator).toBe(true);
        }
    });

    describe('groups', () => {
        const row = { name: 'Acme', amount: 1200, status: 'active' };
        const evaluate = (q: QueryGroup) => evaluateQuery(q, row, []);

        it('matches an empty group (no rules)', () => {
            expect(evaluate(group('and', []))).toBe(true);
        });

        it('AND requires every rule', () => {
            expect(evaluate(group('and', [cond('amount', 'gt', 1000), cond('status', 'equals', 'active')]))).toBe(true);
            expect(evaluate(group('and', [cond('amount', 'gt', 5000), cond('status', 'equals', 'active')]))).toBe(false);
        });

        it('OR requires any rule', () => {
            expect(evaluate(group('or', [cond('amount', 'gt', 5000), cond('name', 'contains', 'acm')]))).toBe(true);
        });

        it('evaluates nested groups', () => {
            const active = cond('status', 'equals', 'active');
            expect(evaluate(group('and', [active, group('or', [cond('amount', 'lt', 100), cond('name', 'startsWith', 'Ac')])]))).toBe(true);
            expect(evaluate(group('and', [active, group('or', [cond('amount', 'lt', 100), cond('name', 'startsWith', 'Glo')])]))).toBe(false);
        });
    });
});

describe('typed evaluation', () => {
    const matching = (query: QueryGroup) =>
        [ADA, GRACE, LINUS, NOAM].filter((r) => evaluateQuery(query, r, FIELDS)).map((r) => r.name);

    it('number: comparisons and an inclusive between, numeric strings read as numbers, null never matches a comparison', () => {
        expect(matching(group('and', [cond('age', 'between', [36, 41])]))).toEqual(['Ada Lovelace', 'נועם כהן']);
        expect(matching(group('and', [cond('age', 'gt', 40)]))).toEqual(['Grace Hopper', 'נועם כהן']);
        expect(matching(group('and', [cond('age', 'lte', 36)]))).toEqual(['Ada Lovelace']);
        expect(matching(group('and', [cond('age', 'equals', 41)]))).toEqual(['נועם כהן']);
        expect(matching(group('and', [cond('age', 'notEquals', 41)]))).toEqual(['Ada Lovelace', 'Grace Hopper', 'Linus']);
        expect(matching(group('and', [cond('age', 'isEmpty')]))).toEqual(['Linus']);
        expect(evaluateQuery(group('and', [cond('age', 'gte', 0)]), { age: Number.NaN }, FIELDS)).toBe(false);
    });

    it('date: a day matches any time within it, whatever shape the record holds the date in', () => {
        expect(matching(group('and', [cond('signupDate', 'equals', '2027-03-14')]))).toEqual(['Ada Lovelace']);
        expect(matching(group('and', [cond('signupDate', 'lt', '2027-03-14')]))).toEqual(['Grace Hopper']);
        expect(matching(group('and', [cond('signupDate', 'gt', '2027-03-14')]))).toEqual(['נועם כהן']);
        expect(matching(group('and', [cond('signupDate', 'gte', '2027-03-14')]))).toEqual(['Ada Lovelace', 'נועם כהן']);
        expect(matching(group('and', [cond('signupDate', 'between', ['2027-03-13', '2027-03-14'])]))).toEqual(['Ada Lovelace', 'Grace Hopper']);
        expect(matching(group('and', [cond('signupDate', 'notEquals', '2027-03-14')]))).toEqual(['Grace Hopper', 'Linus', 'נועם כהן']);
        const day: QueryField[] = [{ name: 'd', label: 'D', type: 'date' }];
        expect(evaluateQuery(group('and', [cond('d', 'equals', '2027-03-14')]), { d: '2027-03-14T23:30:00Z' }, day)).toBe(true);
        expect(evaluateQuery(group('and', [cond('d', 'equals', '2027-03-14')]), { d: '2027-03-14T00:30:00+05:00' }, day)).toBe(true);
        expect(evaluateQuery(group('and', [cond('d', 'equals', '2027-03-13')]), { d: GRACE.signupDate.getTime() }, day)).toBe(true);
        // A condition's value is a day as text: an epoch number is an instant, a different day on a server in another zone.
        // Unreadable, it never matches, negated or not.
        for (const epoch of [cond('d', 'equals', GRACE.signupDate.getTime()), cond('d', 'notEquals', 0), cond('d', 'between', [0, GRACE.signupDate.getTime()])]) {
            const query = group('and', [epoch]);
            expect([evaluateQuery(query, { d: GRACE.signupDate.getTime() }, day), validateQuery(query, day).map((issue) => issue.code)]).toEqual([false, ['invalidValue']]);
        }
        // An instant is read in the local calendar: either one of these falls on another UTC day unless the zone is UTC.
        for (const instant of [new Date(2027, 2, 13, 0, 30), new Date(2027, 2, 13, 23, 30)]) {
            expect(evaluateQuery(group('and', [cond('d', 'equals', '2027-03-13')]), { d: instant }, day)).toBe(true);
        }
        expect(evaluateQuery(group('and', [cond('d', 'equals', '2027-03-14')]), { d: '2027-03-14 garbage' }, day)).toBe(false);
        expect(evaluateQuery(group('and', [cond('d', 'lt', '2027-03-13')]), { d: 'soon' }, day)).toBe(false);
        expect(evaluateQuery(group('and', [cond('d', 'lt', '2027-03-13')]), { d: '2027-02-30' }, day)).toBe(false);
        expect(evaluateQuery(group('and', [cond('d', 'equals', '2027-03-14')]), { d: '2027-03-14junk' }, day)).toBe(false);
        // A time that does not exist names no day, as a value or as a cell (ISO's 24:00 is the next day's midnight).
        for (const impossible of ['2027-03-14T24:00', '2027-03-14T23:60Z', '2027-03-14 09:00:60']) {
            expect(evaluateQuery(group('and', [cond('d', 'equals', '2027-03-14')]), { d: impossible }, day), impossible).toBe(false);
            expect(validateQuery(group('and', [cond('d', 'equals', impossible)]), day).map((issue) => issue.code), impossible).toEqual(['invalidValue']);
        }
        expect(evaluateQuery(group('and', [cond('d', 'equals', '2027-03-14')]), { d: '2027-03-14T23:59:59Z' }, day)).toBe(true);
        expect(evaluateQuery(group('and', [cond('d', 'equals', '2028-02-29')]), { d: '2028-02-29 08:00' }, day)).toBe(true);
        // A year below 1000 orders as a year: days compare as text, so the year is written with four digits.
        const year999 = new Date(2027, 0, 1);
        year999.setFullYear(999);
        expect(evaluateQuery(group('and', [cond('d', 'lt', '2027-01-01')]), { d: year999 }, day)).toBe(true);
    });

    it('boolean, select in / notIn and multiselect containsAny / containsAll', () => {
        expect(matching(group('and', [cond('active', 'isTrue')]))).toEqual(['Ada Lovelace', 'נועם כהן']);
        expect(matching(group('and', [cond('active', 'isFalse')]))).toEqual(['Grace Hopper']);
        expect(matching(group('and', [cond('country', 'in', ['GB', 'IL'])]))).toEqual(['Ada Lovelace', 'נועם כהן']);
        expect(matching(group('and', [cond('country', 'notIn', ['GB', 'IL'])]))).toEqual(['Grace Hopper', 'Linus']);
        expect(matching(group('and', [cond('country', 'equals', 'US')]))).toEqual(['Grace Hopper']);
        expect(matching(group('and', [cond('tags', 'containsAny', ['beta', 'lead'])]))).toEqual(['Ada Lovelace', 'Grace Hopper']);
        expect(matching(group('and', [cond('tags', 'containsAll', ['vip', 'beta'])]))).toEqual(['Ada Lovelace']);
        expect(matching(group('and', [cond('tags', 'containsAll', ['vip', 'lead'])]))).toEqual([]);
        expect(matching(group('and', [cond('tags', 'containsAll', [])]))).toEqual([]);
        expect(matching(group('and', [cond('tags', 'containsAny', [])]))).toEqual([]);
        expect(matching(group('and', [cond('tags', 'isEmpty')]))).toEqual(['Linus', 'נועם כהן']);
        expect(matching(group('and', [cond('name', 'in', ['ada lovelace', 'LINUS'])]))).toEqual(['Ada Lovelace', 'Linus']);
        expect(matching(group('and', [cond('name', 'notIn', ['ada lovelace', 'LINUS'])]))).toEqual(['Grace Hopper', 'נועם כהן']);
        expect(matching(group('and', [cond('name', 'contains', 'כהן')]))).toEqual(['נועם כהן']);
        expect(matching(group('and', [cond('country', 'notEquals', 'US')]))).toEqual(['Ada Lovelace', 'Linus', 'נועם כהן']);
    });

    it('select, multiselect and custom types compare option values exactly (numeric-first, never case-folded); an operator outside the type menu keeps its untyped meaning, so saved table views still filter', () => {
        const rating: QueryField = { name: 'stars', label: 'Stars', type: 'rating' };
        expect(evaluateQuery(group('and', [cond('stars', 'equals', 4)]), { stars: 4 }, [rating])).toBe(true);
        expect(evaluateQuery(group('and', [cond('stars', 'equals', 4)]), { stars: 5 }, [rating])).toBe(false);
        expect(evaluateQuery(group('and', [cond('stars', 'equals', '4')]), { stars: 4 }, [rating])).toBe(true);
        expect(matching(group('and', [cond('country', 'equals', 'us')]))).toEqual([]);
        expect(matching(group('and', [cond('country', 'in', ['il', 'IL', 'jp'])]))).toEqual(['נועם כהן']);
        expect(matching(group('and', [cond('tags', 'containsAny', ['VIP', 'lead'])]))).toEqual(['Grace Hopper']);
        expect(evaluateQuery(group('and', [cond('tags', 'containsAll', ['vip'])]), { tags: 'vip' }, FIELDS)).toBe(true);
        expect(evaluateQuery(group('and', [cond('tags', 'containsAny', ['vip'])]), { tags: 'VIP' }, FIELDS)).toBe(false);
        expect(matching(group('and', [cond('age', 'contains', '8')]))).toEqual(['Grace Hopper']);
        expect(evaluateQuery(group('and', [cond('meta', 'contains', '"vip"')]), { meta: { tier: 'vip' } }, [])).toBe(true);
    });

    it('an empty record value matches only the emptiness and negative operators, for every type and operator', () => {
        const negative = new Set<QueryOperator>(['isEmpty', 'notEquals', 'notContains', 'notIn']);
        const sample: Record<string, unknown> = { equals: 'x', notEquals: 'x', contains: 'x', notContains: 'x', startsWith: 'x', endsWith: 'x', gt: 1, gte: 1, lt: 1, lte: 1, between: [1, 2], in: ['x'], notIn: ['x'], containsAny: ['x'], containsAll: ['x'] };
        const numberSample: Record<string, unknown> = { ...sample, equals: 1, notEquals: 1 };
        const dateSample: Record<string, unknown> = { ...sample, equals: '2027-01-01', notEquals: '2027-01-01', gt: '2027-01-01', gte: '2027-01-01', lt: '2027-01-01', lte: '2027-01-01', between: ['2027-01-01', '2027-02-01'] };
        const samples: Record<string, Record<string, unknown>> = { date: dateSample, number: numberSample };
        for (const field of FIELDS) {
            for (const operator of operatorsFor(field.type)) {
                const value = (samples[field.type] ?? sample)[operator];
                for (const empty of [null, undefined, new Date(Number.NaN), '']) {
                    const got = evaluateQuery(group('and', [cond(field.name, operator, value)]), { [field.name]: empty }, FIELDS);
                    expect(got, `${field.type} ${operator} ${String(empty)}`).toBe(negative.has(operator));
                }
            }
        }
    });

    it('NOT negates the whole group, not its first rule; an empty group matches everything even when negated', () => {
        const notGbOrOld = group('or', [cond('country', 'equals', 'GB'), cond('age', 'gt', 80)], true);
        expect(matching(notGbOrOld)).toEqual(['Linus', 'נועם כהן']);
        expect(matching(group('and', [cond('active', 'isTrue'), group('and', [cond('country', 'equals', 'IL')], true)]))).toEqual(['Ada Lovelace']);
        expect(matching(group('and', [], true))).toEqual(['Ada Lovelace', 'Grace Hopper', 'Linus', 'נועם כהן']);
        let deep: QueryGroup = group('and', [cond('country', 'equals', 'IL')]);
        for (let depth = 1; depth < 5; depth++) deep = group('or', [cond('age', 'gt', 1000), deep], depth === 2);
        expect(matching(deep)).toEqual(['Ada Lovelace', 'Grace Hopper', 'Linus']);
        expect(countConditions(deep)).toBe(5);
        expect(countConditions(null)).toBe(0);
    });

    it('compileQuery reads values through a custom getter, the way the data-table reads cells', () => {
        const test = compileQuery(group('and', [cond('age', 'gt', 40)]), FIELDS, { getValue: (record: { cells: Record<string, unknown> }, field) => record.cells[field] });
        expect(test({ cells: { age: 85 } })).toBe(true);
        expect(test({ cells: { age: 12 } })).toBe(false);
    });
});

describe('operatorsFor and field / operator changes', () => {
    it('offers the operators each field type supports, starting with the one a new condition takes', () => {
        const sorted = (ops: readonly QueryOperator[]) => [...ops].sort((a, b) => a.localeCompare(b));
        expect(['text', 'number', 'date', 'boolean', 'select', 'multiselect', 'rating'].map((t) => operatorsFor(t)[0]))
            .toEqual(['contains', 'equals', 'equals', 'isTrue', 'equals', 'containsAny', 'equals']);
        expect(sorted(operatorsFor('text'))).toEqual(['contains', 'endsWith', 'equals', 'in', 'isEmpty', 'isNotEmpty', 'notContains', 'notEquals', 'notIn', 'startsWith']);
        expect(sorted(operatorsFor('number'))).toEqual(['between', 'equals', 'gt', 'gte', 'isEmpty', 'isNotEmpty', 'lt', 'lte', 'notEquals']);
        expect(sorted(operatorsFor('date'))).toEqual(['between', 'equals', 'gt', 'gte', 'isEmpty', 'isNotEmpty', 'lt', 'lte', 'notEquals']);
        expect(sorted(operatorsFor('boolean'))).toEqual(['isFalse', 'isTrue']);
        expect(sorted(operatorsFor('select'))).toEqual(['equals', 'in', 'isEmpty', 'isNotEmpty', 'notEquals', 'notIn']);
        expect(sorted(operatorsFor('multiselect'))).toEqual(['containsAll', 'containsAny', 'isEmpty', 'isNotEmpty']);
        expect(sorted(operatorsFor('rating'))).toEqual(['equals', 'isEmpty', 'isNotEmpty', 'notEquals']);
        // A custom type named like an Object.prototype key is still a custom type, offered and evaluated as one.
        expect(operatorsFor('constructor')).toEqual(operatorsFor('rating'));
        expect(evaluateQuery(group('and', [cond('x', 'equals', 'A')]), { x: 'a' }, [{ name: 'x', label: 'X', type: 'toString' }])).toBe(false);
    });

    it('a field change keeps a compatible operator but drops the value of a different type, and resets an incompatible operator', () => {
        const textContains = cond('name', 'contains', 'ada');
        expect(changeConditionField(textContains, FIELDS[1], FIELDS)).toEqual({ type: 'condition', field: 'age', operator: 'equals', value: null });
        expect(changeConditionField(cond('name', 'equals', 'ada'), FIELDS[1], FIELDS)).toEqual({ type: 'condition', field: 'age', operator: 'equals', value: null });
        expect(changeConditionField(cond('name', 'isEmpty'), FIELDS[4], FIELDS)).toEqual({ type: 'condition', field: 'country', operator: 'isEmpty', value: undefined });
        expect(changeConditionField(cond('name', 'equals', 'x'), FIELDS[3], FIELDS)).toEqual({ type: 'condition', field: 'active', operator: 'isTrue', value: undefined });
        expect(changeConditionField(cond('name', 'equals', 'x'), { name: 'email', label: 'Email', type: 'text' }, FIELDS)).toEqual({ type: 'condition', field: 'email', operator: 'equals', value: 'x' });
        // A text field's options are suggestions: the typed text survives a move to one.
        const town: QueryField = { name: 'town', label: 'Town', type: 'text', options: [{ value: 'Paris', label: 'Paris' }] };
        expect(changeConditionField(cond('name', 'contains', 'Lon'), town, FIELDS)).toEqual(cond('town', 'contains', 'Lon'));
        const region: QueryField = { name: 'region', label: 'Region', type: 'select', options: [{ value: 'EU', label: 'EU' }, { value: 'GB', label: 'GB' }] };
        const fields = [...FIELDS, region];
        expect(changeConditionField(cond('country', 'in', ['GB']), region, fields)).toEqual(cond('region', 'in', ['GB']));
        expect(changeConditionField(cond('country', 'in', ['GB', 'US']), region, fields)).toEqual(cond('region', 'in', []));
        expect(changeConditionField(cond('country', 'equals', 'US'), region, fields)).toEqual(cond('region', 'equals', null));
        expect(changeConditionField(cond('emial', 'equals', 'x'), FIELDS[0], FIELDS)).toEqual(cond('name', 'equals', null));
        // No options yet (a list still loading) checks nothing, as validation reads it: the value survives.
        const noOptions: QueryField = { name: 'tier', label: 'Tier', type: 'select', options: [] };
        expect(changeConditionField(cond('country', 'equals', 'US'), noOptions, [...FIELDS, noOptions])).toEqual(cond('tier', 'equals', 'US'));
        // Options are identified numeric-first, as the evaluator does: a legacy '2' is option 2.
        const levels = (name: string): QueryField => ({ name, label: name, type: 'select', options: [1, 2, 3].map((n) => ({ value: n, label: `L${n}` })) });
        expect(changeConditionField(cond('priority', 'equals', '2'), levels('level'), [levels('priority'), levels('level')])).toEqual(cond('level', 'equals', '2'));
    });

    it('an operator change keeps a value of the same shape and resets one of another shape', () => {
        expect(changeConditionOperator(cond('age', 'equals', 5), 'gt')).toEqual(cond('age', 'gt', 5));
        expect(changeConditionOperator(cond('age', 'equals', 5), 'between')).toEqual(cond('age', 'between', [null, null]));
        expect(changeConditionOperator(cond('country', 'equals', 'US'), 'in')).toEqual(cond('country', 'in', []));
        expect(changeConditionOperator(cond('age', 'equals', 5), 'isEmpty')).toEqual(cond('age', 'isEmpty'));
        expect(changeConditionOperator(cond('age', 'isEmpty'), 'equals')).toEqual(cond('age', 'equals', null));
        expect(changeConditionOperator(cond('age', 'isEmpty', 'stale'), 'isNotEmpty')).toEqual(cond('age', 'isNotEmpty'));
    });

    it('new rules: a condition starts on the first operator of its field with the empty value of that operator; every rule gets a distinct id', () => {
        expect(emptyQuery()).toEqual({ type: 'group', combinator: 'and', rules: [] });
        expect(createCondition(FIELDS[1])).toMatchObject({ type: 'condition', field: 'age', operator: 'equals', value: null });
        expect(createCondition(FIELDS[5])).toMatchObject({ field: 'tags', operator: 'containsAny', value: [] });
        expect(createCondition()).toMatchObject({ field: '', operator: 'equals' });
        // An empty `operators` list offers nothing to pick: the field's type's operators stand in.
        expect(createCondition({ name: 'tag', label: 'Tag', type: 'text', operators: [] })).toMatchObject({ field: 'tag', operator: 'contains' });
        expect(createGroup()).toMatchObject({ type: 'group', combinator: 'and', rules: [] });
        const ids = new Set(Array.from({ length: 50 }, () => createCondition(FIELDS[0]).id));
        expect(ids.size).toBe(50);
    });
});

describe('validateQuery', () => {
    it('reports each class of incomplete rule with its path, and accepts empty groups', () => {
        // A custom type that opts into `between` is compared by order the way the evaluator reads it: as numbers.
        const withScore: QueryField[] = [...FIELDS, { name: 'score', label: 'Score', type: 'grade', operators: ['between'] }];
        const query = group('and', [
            cond('', 'equals', 'x'),
            cond('emial', 'contains', 'x'),
            cond('name', 'bogus' as QueryOperator, 'x'),
            cond('active', 'contains', 'x'),
            cond('name', 'contains', '  '),
            group('or', [
                cond('age', 'between', [18, null]),
                cond('signupDate', 'between', ['2027-03-14', '2027-01-01']),
                cond('country', 'in', []),
                cond('age', 'equals', Number.NaN),
                group('and', []),
            ]),
            cond('age', 'isEmpty'),
            cond('age', 'between', [18, 18]),
            cond('name', 'contains', 'ada'),
            cond('country', 'in', 'US'),
            cond('age', 'equals', [18]),
            { ...cond('age', 'between', 18), id: 'r9' },
            cond('age', 'gt', 'abc'),
            cond('signupDate', 'equals', 'soon'),
            cond('age', 'between', ['abc', 40]),
            cond('age', 'gt', '40'),
            cond('signupDate', 'equals', '2027-03-14T10:00'),
            cond('score', 'between', ['b', 'a']),
            cond('score', 'between', ['2', '10']),
            cond('score', 'between', ['10', '2']),
            cond('signupDate', 'equals', '2027-02-30'),
            cond('signupDate', 'gt', '2027-03-14junk'),
            // An instant past year 9999: no four-digit day names it, as no string form does.
            cond('signupDate', 'lte', Date.UTC(10000, 0, 1, 12)),
        ]);
        expect(validateQuery(query, withScore).map((issue) => [issue.path, issue.code])).toEqual([
            [[0], 'missingField'],
            [[1], 'unknownField'],
            [[2], 'unknownOperator'],
            [[3], 'operatorNotAllowed'],
            [[4], 'missingValue'],
            [[5, 0], 'incompleteRange'],
            [[5, 1], 'reversedRange'],
            [[5, 2], 'missingValue'],
            [[5, 3], 'missingValue'],
            [[9], 'missingValue'],
            [[10], 'missingValue'],
            [[11], 'incompleteRange'],
            [[12], 'invalidValue'],
            [[13], 'invalidValue'],
            [[14], 'invalidValue'],
            [[17], 'invalidValue'],
            [[19], 'reversedRange'],
            [[20], 'invalidValue'],
            [[21], 'invalidValue'],
            [[22], 'invalidValue'],
        ]);
        expect(validateQuery(query, withScore)[11].id).toBe('r9');
        expect(validateQuery(query, withScore)[1].message).toBe('Unknown field "emial" — declared fields: name, age, signupDate, active, country, tags, score');
        expect(validateQuery(group('and', [cond('score', 'between', ['b', 'a'])]), withScore)[0].message).toBe('"Score" needs a valid number');

        // List items meet the single-value standard; values are data, never objects; only a read operator reads.
        const looseDate: QueryField = { name: 'd', label: 'D', type: 'date', operators: ['contains', 'equals'] };
        const suggested: QueryField = { name: 'city', label: 'City', type: 'text', options: [{ value: 'Paris', label: 'Paris' }] };
        const codes = (rule: QueryCondition) => validateQuery(group('and', [rule]), [...FIELDS, looseDate, suggested]).map((issue) => issue.code);
        // A select holds only its options' values; a text field's options are suggestions.
        expect([
            codes(cond('country', 'equals', 'XX')),
            codes(cond('tags', 'containsAny', ['vip', 'gone'])),
            codes(cond('tags', 'containsAll', ['vip'])),
            codes(cond('city', 'equals', 'Rome')),
        ]).toEqual([['invalidValue'], ['invalidValue'], [], []]);
        expect([
            codes(cond('name', 'in', ['ada', ''])),
            codes(cond('country', 'notIn', [null])),
            codes(cond('country', 'equals', { $ne: null })),
            codes(cond('name', 'in', [{ var: 'secret' }])),
            codes(cond('d', 'contains', '2027')),
            codes(cond('d', 'equals', '2027')),
            codes(cond('d', 'equals', '2027-03-14 garbage')),
            codes(cond('d', 'equals', '2027-03-14 08:30')),
            codes(cond('name', 'in', ['ada', 4, true])),
            codes(cond('signupDate', 'between', [new Date(2027, 0, 1), '2027-02-01'])),
            // Years 0–99 are those years: year 0 is a leap year, 1900 (which Date.UTC would read) is not.
            codes(cond('signupDate', 'equals', '0000-02-29')),
            codes(cond('signupDate', 'equals', '0100-02-29')),
        ]).toEqual([['missingValue'], ['missingValue'], ['invalidValue'], ['invalidValue'], [], ['invalidValue'], ['invalidValue'], [], [], ['invalidValue'], [], ['invalidValue']]);
        expect(evaluateQuery(group('and', [cond('d', 'contains', '2027')]), { d: '2027-03-14' }, [looseDate])).toBe(true);

        // An offered operator its type has no matcher for reads as the type that owns it, never as "match all".
        const offered: QueryField[] = [
            { name: 'on', label: 'On', type: 'toggle', operators: ['isTrue', 'isFalse'] },
            { name: 'tag', label: 'Tag', type: 'text', operators: ['containsAny', 'containsAll'] },
        ];
        const matches = (rule: QueryCondition, row: object) => [validateQuery(group('and', [rule]), offered), evaluateQuery(group('and', [rule]), row, offered)];
        expect([
            matches(cond('on', 'isTrue'), { on: false }),
            matches(cond('on', 'isFalse'), { on: false }),
            matches(cond('tag', 'containsAny', ['x']), { tag: 'y' }),
            matches(cond('tag', 'containsAll', ['x']), { tag: 'x' }),
        ]).toEqual([[[], false], [[], true], [[], false], [[], true]]);
        expect(validateQuery(emptyQuery(), FIELDS)).toEqual([]);
    });
});

describe('serializeQuery / parseQuery', () => {
    it('round-trips nested, negated, between, multiselect and unicode queries through a URL-safe string', () => {
        const queries: QueryGroup[] = [
            emptyQuery(),
            { type: 'group', combinator: 'or', not: true, rules: [
                cond('name', 'contains', 'נועם 👋 "quoted" & ?x=1'),
                cond('age', 'between', [18, 65.5]),
                { type: 'group', combinator: 'and', rules: [cond('tags', 'containsAll', ['vip', 'beta']), cond('active', 'isTrue')] },
                { type: 'group', combinator: 'and', not: true, rules: [cond('signupDate', 'lt', '2027-03-14'), cond('country', 'in', ['GB', 'IL'])] },
            ] },
            { type: 'group', combinator: 'and', rules: [cond('&', 'equals', null), cond('n', 'equals', 0)] },
        ];
        for (const query of queries) {
            const text = serializeQuery(query);
            expect(text).toMatch(/^[\w-]*$/);
            expect(encodeURIComponent(text)).toBe(text);
            expect(parseQuery(text)).toEqual({ ok: true, query });
        }
    });

    it('drops rule ids and false flags, which carry no meaning', () => {
        const withIds: QueryGroup = { type: 'group', id: 'g1', combinator: 'and', not: false, rules: [{ ...cond('age', 'gt', 1), id: 'c1' }] };
        expect(parseQuery(serializeQuery(withIds))).toEqual({ ok: true, query: { type: 'group', combinator: 'and', rules: [cond('age', 'gt', 1)] } });
        expect(serializeQuery(withIds).length).toBeLessThan(JSON.stringify(withIds).length);
    });

    it('returns a typed error for malformed input instead of throwing', () => {
        const encode = (value: unknown) => btoa(JSON.stringify(value)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
        // Groups `levels` deep in the compact form, the root included.
        const nested = (levels: number): unknown[] => (levels === 1 ? [0] : [0, nested(levels - 1)]);
        const cases: [string, string][] = [
            ['', 'encoding'],
            ['not base64!', 'encoding'],
            [btoa('{not json').replaceAll('=', ''), 'json'],
            [encode({ a: 1 }), 'shape'],
            [encode([9]), 'shape'],
            [encode([null]), 'shape'],
            [encode([0, ['age', 'bogus', 1]]), 'shape'],
            [encode([0, [7, 'equals', 1]]), 'shape'],
            [encode([0, ['age']]), 'shape'],
            [encode([0, 'age']), 'shape'],
            [encode([1, [0, [2, ['x', 'isEmpty', 1, 2]]]]), 'shape'],
            // Nested past the depth every reader takes: refused here, not handed on as well-formed.
            [encode(nested(MAX_QUERY_DEPTH + 1)), 'shape'],
        ];
        expect(parseQuery(encode(nested(MAX_QUERY_DEPTH)))).toMatchObject({ ok: true });
        for (const [text, code] of cases) {
            const result = parseQuery(text);
            expect(result, text).toMatchObject({ ok: false, error: { code } });
            if (!result.ok) expect(result.error.message.length).toBeGreaterThan(0);
        }
    });
});
