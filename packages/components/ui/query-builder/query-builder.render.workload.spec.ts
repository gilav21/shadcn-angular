import { Component, signal, type Type } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import type { QueryCondition, QueryField, QueryGroup } from '../../lib/query';
import { ButtonComponent } from '../button';
import { DatePickerComponent } from '../date-picker';
import { IconComponent } from '../icon';
import { InputComponent } from '../input';
import { NumberInputComponent } from '../number-input';
import { QueryBuilderComponent } from '../query-builder';
import { SelectComponent, SelectContentComponent, SelectItemComponent, SelectTriggerComponent, SelectValueComponent } from '../select';

/**
 * §2.2 "200 conditions (render < 50 ms)" — a benchmark, skipped by the
 * default run: `WORKLOAD=1 npx vitest --run <this file>`. Logs the first
 * render of 200 conditions, best of four, next to a baseline of 200 rows of
 * the library controls the same conditions render (field and operator
 * `ui-select`s, the value editor, the remove `ui-button`) with no builder
 * logic, so the builder's own share stays visible. Every row has a value
 * editor: text, number, date and select in turn.
 *
 * One change-detection pass is timed (`detectChanges(false)`), without the
 * dev-only `checkNoChanges` pass. Still dev mode, JIT, under TestBed — not an
 * AOT production build — so the figures are an upper bound. See the spec's
 * build log for the measurements.
 */

const FIELDS: QueryField[] = [
    { name: 'name', label: 'Name', type: 'text' },
    { name: 'age', label: 'Age', type: 'number' },
    { name: 'signupDate', label: 'Signed up', type: 'date' },
    { name: 'country', label: 'Country', type: 'select', options: ['US', 'GB', 'IL'].map((c) => ({ value: c, label: c })) },
];
/** One single-value condition per field, so each row renders that field's value editor. */
const CONDITIONS: readonly Omit<QueryCondition, 'id'>[] = [
    { type: 'condition', field: 'name', operator: 'contains', value: 'ada' },
    { type: 'condition', field: 'age', operator: 'gte', value: 30 },
    { type: 'condition', field: 'signupDate', operator: 'equals', value: '2027-03-14' },
    { type: 'condition', field: 'country', operator: 'equals', value: 'IL' },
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
        rules: Array.from({ length: ROWS }, (...[, i]): QueryCondition => ({ ...CONDITIONS[i % CONDITIONS.length], id: `c${i}` })),
    });
}

/** The controls each condition row renders, without the builder around them. */
@Component({
    imports: [
        ButtonComponent, DatePickerComponent, IconComponent, InputComponent, NumberInputComponent,
        SelectComponent, SelectContentComponent, SelectItemComponent, SelectTriggerComponent, SelectValueComponent,
    ],
    template: `
      @for (row of rows; track row) {
        <div data-slot="query-condition">
          <ui-select [value]="'name'">
            <ui-select-trigger ariaLabel="Field"><ui-select-value displayValue="Name" /></ui-select-trigger>
            <ui-select-content>
              @for (field of fields; track field.name) { <ui-select-item [value]="field.name">{{ field.label }}</ui-select-item> }
            </ui-select-content>
          </ui-select>
          <ui-select [value]="'equals'">
            <ui-select-trigger ariaLabel="Operator"><ui-select-value displayValue="equals" /></ui-select-trigger>
            <ui-select-content>
              @for (operator of operators; track operator) { <ui-select-item [value]="operator">{{ operator }}</ui-select-item> }
            </ui-select-content>
          </ui-select>
          @switch (row % 4) {
            @case (0) { <ui-input ariaLabel="Value" value="ada" /> }
            @case (1) { <ui-number-input [value]="30" /> }
            @case (2) { <ui-date-picker [date]="day" /> }
            @default {
              <ui-select [value]="'IL'">
                <ui-select-trigger ariaLabel="Value"><ui-select-value displayValue="IL" /></ui-select-trigger>
                <ui-select-content>
                  @for (option of countries; track option) { <ui-select-item [value]="option">{{ option }}</ui-select-item> }
                </ui-select-content>
              </ui-select>
            }
          }
          <ui-button size="icon" variant="ghost" ariaLabel="Remove"><ui-icon name="x" size="xs" /></ui-button>
        </div>
      }
    `,
})
class BareControls {
    readonly rows = Array.from({ length: ROWS }, (...[, i]) => i);
    readonly fields = FIELDS;
    readonly operators = OPERATORS;
    readonly countries = ['US', 'GB', 'IL'];
    readonly day = new Date(2027, 2, 14);
}

/** Best-of-four first render; returns the last fixture so the caller can check what rendered. */
function measure<T>(label: string, type: Type<T>): ComponentFixture<T> {
    const times: number[] = [];
    let fixture: ComponentFixture<T> | undefined;
    for (let i = 0; i < 4; i++) {
        fixture?.destroy();
        const start = performance.now();
        fixture = TestBed.createComponent(type);
        fixture.detectChanges(false);
        times.push(performance.now() - start);
    }
    console.error(`${label}: ${times.map((t) => t.toFixed(1)).join(', ')} ms (best ${Math.min(...times).toFixed(1)} ms)`);
    return fixture!;
}

describe('ui-query-builder render workload', () => {
    it(`renders ${ROWS} conditions, each with a value editor, next to ${ROWS} rows of the bare library controls`, () => {
        const baseline = measure(`${ROWS} rows of bare controls`, BareControls);
        expect((baseline.nativeElement as HTMLElement).querySelectorAll('[data-slot="query-condition"]')).toHaveLength(ROWS);
        const builder = measure(`${ROWS} conditions`, Host);
        const root = builder.nativeElement as HTMLElement;
        expect(root.querySelectorAll('[data-slot="query-condition"]')).toHaveLength(ROWS);
        expect(root.querySelectorAll('[data-slot="query-value"]')).toHaveLength(ROWS);
    });
});
