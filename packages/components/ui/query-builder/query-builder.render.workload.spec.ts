import { Component, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import type { QueryCondition, QueryField, QueryGroup } from '../../lib/query';
import { QueryBuilderComponent } from '../query-builder';

/**
 * §2.2 "200 conditions (render < 50 ms)" — a benchmark, skipped by the
 * default run: `WORKLOAD=1 npx vitest --run <this file>`. Logs the first
 * render of 200 conditions, best of four. Measured 2026-12-10 (dev mode,
 * Chromium, JIT): best 195 ms, against 170 ms for 200 rows of the same
 * library controls with no builder logic — see the spec's build log.
 */

const FIELDS: QueryField[] = [
    { name: 'name', label: 'Name', type: 'text' },
    { name: 'age', label: 'Age', type: 'number' },
    { name: 'signupDate', label: 'Signed up', type: 'date' },
    { name: 'country', label: 'Country', type: 'select', options: ['US', 'GB', 'IL'].map((c) => ({ value: c, label: c })) },
];

@Component({
    imports: [QueryBuilderComponent],
    template: `<ui-query-builder [fields]="fields" [(query)]="query" />`,
})
class Host {
    readonly fields = FIELDS;
    readonly query = signal<QueryGroup>({ type: 'group', combinator: 'and', rules: [] });
}

describe('ui-query-builder render workload', () => {
    it('renders 200 conditions', () => {
        const rules = Array.from({ length: 200 }, (...[, i]): QueryCondition =>
            ({ type: 'condition', id: `c${i}`, field: FIELDS[i % FIELDS.length].name, operator: 'isNotEmpty' }));
        const times: number[] = [];
        let fixture: ComponentFixture<Host> | undefined;
        for (let i = 0; i < 4; i++) {
            fixture?.destroy();
            const start = performance.now();
            fixture = TestBed.createComponent(Host);
            fixture.componentInstance.query.set({ type: 'group', combinator: 'and', rules });
            fixture.detectChanges();
            times.push(performance.now() - start);
        }
        console.error(`200 conditions: ${times.map((t) => t.toFixed(1)).join(', ')} ms (best ${Math.min(...times).toFixed(1)} ms)`);
        expect((fixture?.nativeElement as HTMLElement).querySelectorAll('[data-slot="query-condition"]')).toHaveLength(200);
    });
});
