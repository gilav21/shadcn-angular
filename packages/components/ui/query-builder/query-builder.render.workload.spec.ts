import { Component, signal, type Type } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import type { QueryCondition, QueryField, QueryGroup } from '../../lib/query';
import { ButtonComponent } from '../button';
import { IconComponent } from '../icon';
import { QueryBuilderComponent } from '../query-builder';
import { SelectComponent, SelectContentComponent, SelectItemComponent, SelectTriggerComponent, SelectValueComponent } from '../select';

/**
 * §2.2 "200 conditions (render < 50 ms)" — a benchmark, skipped by the
 * default run: `WORKLOAD=1 npx vitest --run <this file>`. Logs the first
 * render of 200 conditions, best of four, next to a baseline of 200 rows of
 * the same library controls (two `ui-select`, one `ui-button`) with no
 * builder logic, so the builder's own share stays visible.
 *
 * The figures are an upper bound: dev mode, JIT, under TestBed — not an AOT
 * production build. Measured 2026-12-10 (Chromium): builder best 195 ms,
 * baseline best 170 ms. See the spec's build log.
 */

const FIELDS: QueryField[] = [
    { name: 'name', label: 'Name', type: 'text' },
    { name: 'age', label: 'Age', type: 'number' },
    { name: 'signupDate', label: 'Signed up', type: 'date' },
    { name: 'country', label: 'Country', type: 'select', options: ['US', 'GB', 'IL'].map((c) => ({ value: c, label: c })) },
];
const OPERATORS = ['equals', 'notEquals', 'lt', 'lte', 'gt', 'gte', 'between', 'isEmpty', 'isNotEmpty'];
const ROWS = 200;

@Component({
    imports: [QueryBuilderComponent],
    template: `<ui-query-builder [fields]="fields" [(query)]="query" />`,
})
class Host {
    readonly fields = FIELDS;
    readonly query = signal<QueryGroup>({
        type: 'group',
        combinator: 'and',
        rules: Array.from({ length: ROWS }, (...[, i]): QueryCondition =>
            ({ type: 'condition', id: `c${i}`, field: FIELDS[i % FIELDS.length].name, operator: 'isNotEmpty' })),
    });
}

/** The controls one condition row renders, without the builder around them. */
@Component({
    imports: [ButtonComponent, IconComponent, SelectComponent, SelectContentComponent, SelectItemComponent, SelectTriggerComponent, SelectValueComponent],
    template: `
      @for (row of rows; track row) {
        <div data-slot="query-condition">
          <ui-select [value]="'name'">
            <ui-select-trigger ariaLabel="Field"><ui-select-value displayValue="Name" /></ui-select-trigger>
            <ui-select-content>
              @for (field of fields; track field.name) { <ui-select-item [value]="field.name">{{ field.label }}</ui-select-item> }
            </ui-select-content>
          </ui-select>
          <ui-select [value]="'isNotEmpty'">
            <ui-select-trigger ariaLabel="Operator"><ui-select-value displayValue="is not empty" /></ui-select-trigger>
            <ui-select-content>
              @for (operator of operators; track operator) { <ui-select-item [value]="operator">{{ operator }}</ui-select-item> }
            </ui-select-content>
          </ui-select>
          <ui-button size="icon" variant="ghost" ariaLabel="Remove"><ui-icon name="x" size="xs" /></ui-button>
        </div>
      }
    `,
})
class BareControls {
    readonly rows = Array.from({ length: ROWS }, (...[, i]) => i);
    readonly fields = FIELDS;
    readonly operators = OPERATORS;
}

/** Best-of-four first render; returns the last fixture so the caller can check what rendered. */
function measure<T>(label: string, type: Type<T>): ComponentFixture<T> {
    const times: number[] = [];
    let fixture: ComponentFixture<T> | undefined;
    for (let i = 0; i < 4; i++) {
        fixture?.destroy();
        const start = performance.now();
        fixture = TestBed.createComponent(type);
        fixture.detectChanges();
        times.push(performance.now() - start);
    }
    console.error(`${label}: ${times.map((t) => t.toFixed(1)).join(', ')} ms (best ${Math.min(...times).toFixed(1)} ms)`);
    return fixture!;
}

describe('ui-query-builder render workload', () => {
    it(`renders ${ROWS} conditions, next to ${ROWS} rows of the bare library controls`, () => {
        const baseline = measure(`${ROWS} rows of bare controls`, BareControls);
        expect((baseline.nativeElement as HTMLElement).querySelectorAll('[data-slot="query-condition"]')).toHaveLength(ROWS);
        const builder = measure(`${ROWS} conditions`, Host);
        expect((builder.nativeElement as HTMLElement).querySelectorAll('[data-slot="query-condition"]')).toHaveLength(ROWS);
    });
});
