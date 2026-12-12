import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { compileQuery, type QueryCondition, type QueryField, type QueryGroup, type QueryOperator } from '../../lib/query';
import { DataTableComponent } from './data-table.component';
import type { ColumnDef } from './data-table.types';
import { cellText, toAggregatableNumber } from './data-table.utils';

/**
 * §3.2 of `specs/query-builder-spec.md`: filtering 100k rows with a
 * 10-condition query, < 60 ms p95, against the evaluator it replaced. A
 * benchmark, skipped by the default run: `WORKLOAD=1 npx vitest --run <this
 * file>`. Logs the best and the p95 of 20 runs for each evaluator over the
 * same rows and the same tree, and for the table's own path (`filteredData()`,
 * which adds reading every cell through its column).
 *
 * `legacyEvaluate` is the data-table's pre-query-builder evaluator, copied
 * verbatim from `data-table.utils.ts` (deleted in the query-builder refactor)
 * so the comparison stays reproducible. It is the reference only; nothing
 * ships it.
 */

type LegacyOperator = 'equals' | 'notEquals' | 'contains' | 'notContains' | 'startsWith' | 'endsWith' | 'gt' | 'gte' | 'lt' | 'lte' | 'isEmpty' | 'isNotEmpty';
type LegacyRule = { type: 'condition'; column: string; operator: LegacyOperator; value?: unknown } | LegacyGroup;
interface LegacyGroup { type: 'group'; combinator: 'and' | 'or'; rules: LegacyRule[] }

function compareNumbers(cell: unknown, value: unknown, test: (a: number, b: number) => boolean): boolean {
    const a = toAggregatableNumber(cell);
    const b = toAggregatableNumber(value);
    return a !== null && b !== null && test(a, b);
}

function looseEquals(cell: unknown, value: unknown): boolean {
    const a = toAggregatableNumber(cell);
    const b = toAggregatableNumber(value);
    if (a !== null && b !== null) return a === b;
    return cellText(cell).toLowerCase() === cellText(value).toLowerCase();
}

const FILTER_OPS: Record<LegacyOperator, (cell: unknown, value: unknown) => boolean> = {
    isEmpty: (cell) => cellText(cell).trim() === '',
    isNotEmpty: (cell) => cellText(cell).trim() !== '',
    equals: (cell, value) => looseEquals(cell, value),
    notEquals: (cell, value) => !looseEquals(cell, value),
    contains: (cell, value) => cellText(cell).toLowerCase().includes(cellText(value).toLowerCase()),
    notContains: (cell, value) => !cellText(cell).toLowerCase().includes(cellText(value).toLowerCase()),
    startsWith: (cell, value) => cellText(cell).toLowerCase().startsWith(cellText(value).toLowerCase()),
    endsWith: (cell, value) => cellText(cell).toLowerCase().endsWith(cellText(value).toLowerCase()),
    gt: (cell, value) => compareNumbers(cell, value, (a, b) => a > b),
    gte: (cell, value) => compareNumbers(cell, value, (a, b) => a >= b),
    lt: (cell, value) => compareNumbers(cell, value, (a, b) => a < b),
    lte: (cell, value) => compareNumbers(cell, value, (a, b) => a <= b),
};

function legacyEvaluate(group: LegacyGroup, getValue: (column: string) => unknown): boolean {
    if (group.rules.length === 0) return true;
    const results = group.rules.map((rule) =>
        rule.type === 'group' ? legacyEvaluate(rule, getValue) : FILTER_OPS[rule.operator](getValue(rule.column), rule.value));
    return group.combinator === 'and' ? results.every(Boolean) : results.some(Boolean);
}

interface Row { name: string; city: string; age: number; score: number; email: string; tier: string }

const CITIES = ['Haifa', 'Lisbon', 'Osaka', 'Austin', 'Lyon', 'Pune'];
const TIERS = ['free', 'pro', 'team', 'enterprise'];
const ROWS: Row[] = Array.from({ length: 100_000 }, (...[, i]) => ({
    name: `Customer ${i}`,
    city: CITIES[i % CITIES.length],
    age: 18 + (i * 7) % 60,
    score: (i * 37) % 1000,
    email: i % 9 === 0 ? '' : `user${i}@example.com`,
    tier: TIERS[(i * 3) % TIERS.length],
}));

/** Ten conditions over the twelve legacy operators, nested once: what a saved segment looks like. */
const CONDITIONS: readonly [keyof Row, LegacyOperator, unknown][] = [
    ['age', 'gte', 25], ['age', 'lt', 70], ['score', 'gt', 100], ['email', 'isNotEmpty', undefined],
    ['email', 'endsWith', '@example.com'], ['name', 'contains', '1'], ['city', 'notEquals', 'Osaka'],
    ['tier', 'equals', 'pro'], ['tier', 'equals', 'team'], ['name', 'notContains', 'xyz'],
];
const legacyTree: LegacyGroup = {
    type: 'group',
    combinator: 'and',
    rules: [
        ...CONDITIONS.slice(0, 7).map(([column, operator, value]): LegacyRule => ({ type: 'condition', column, operator, value })),
        { type: 'group', combinator: 'or', rules: CONDITIONS.slice(7).map(([column, operator, value]): LegacyRule => ({ type: 'condition', column, operator, value })) },
    ],
};
const toQuery = (group: LegacyGroup): QueryGroup => ({
    type: 'group',
    combinator: group.combinator,
    rules: group.rules.map((rule) => rule.type === 'group'
        ? toQuery(rule)
        : ({ type: 'condition', field: rule.column, operator: rule.operator as QueryOperator, value: rule.value }) satisfies QueryCondition),
});
const query = toQuery(legacyTree);
/** The table derives these from its columns; a column with no filterType/editType is text. */
const FIELDS: QueryField[] = (['name', 'city', 'age', 'score', 'email', 'tier'] as const).map((name) => ({ name, label: name, type: 'text' }));

function time(run: () => number): { best: number; p95: number; matched: number } {
    const times: number[] = [];
    let matched = 0;
    for (let i = 0; i < 20; i++) {
        const start = performance.now();
        matched = run();
        times.push(performance.now() - start);
    }
    times.sort((a, b) => a - b);
    return { best: times[0], p95: times[Math.ceil(times.length * 0.95) - 1], matched };
}

describe('data-table advanced filter workload (§3.2)', () => {
    it('filters 100k rows with a 10-condition query: the query evaluator against the one it replaced', () => {
        const getCell = (row: Row, key: string): unknown => row[key as keyof Row];
        const legacy = time(() => ROWS.filter((row) => legacyEvaluate(legacyTree, (column) => getCell(row, column))).length);
        const current = time(() => {
            const matches = compileQuery<Row>(query, FIELDS, { getValue: getCell });
            return ROWS.filter(matches).length;
        });
        const fmt = ({ best, p95 }: { best: number; p95: number }): string => `best ${best.toFixed(1)} ms, p95 ${p95.toFixed(1)} ms`;
        console.error(`100k rows × 10 conditions — legacy: ${fmt(legacy)}; query: ${fmt(current)} (${current.matched} rows match)`);
        // Same rows, same answer: the comparison is between evaluators that agree.
        expect(current.matched).toBe(legacy.matched);
    });

    it('the table path: filteredData() over 100k rows, cells read through the columns', () => {
        const fixture = TestBed.createComponent(DataTableComponent<Row>);
        const table = fixture.componentInstance;
        fixture.componentRef.setInput('data', ROWS);
        fixture.componentRef.setInput('columns', FIELDS.map((f): ColumnDef<Row> => ({ accessorKey: f.name, header: f.label })));
        // A structurally equal new tree each run, so the computed re-filters instead of returning its cache.
        const table100k = time(() => {
            table.advancedFilter.set(structuredClone(query));
            return table.filteredData().length;
        });
        console.error(`100k rows × 10 conditions — table filteredData(): best ${table100k.best.toFixed(1)} ms, p95 ${table100k.p95.toFixed(1)} ms (${table100k.matched} rows match)`);
        expect(table100k.matched).toBe(ROWS.filter(compileQuery<Row>(query, FIELDS)).length);
        fixture.destroy();
    });
});
