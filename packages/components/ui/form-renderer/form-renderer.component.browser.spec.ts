import { Component, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import type { FormSchema } from '../../lib/form-schema';
import { FormRendererComponent } from './form-renderer.component';
import { JOB_APPLICATION } from './__fixtures__/job-application';

/**
 * T-6: section columns and spans, measured as rendered geometry in a real
 * browser at a phone and a desktop width.
 */
@Component({
    imports: [FormRendererComponent],
    template: `<ui-form-renderer [schema]="schema()" />`,
})
class Host {
    readonly schema = signal<FormSchema>(JOB_APPLICATION);
}

const SPANS: FormSchema = {
    version: 1,
    nodes: [
        {
            kind: 'section', columns: 3, nodes: [
                { kind: 'field', key: 'street', type: 'text', label: 'Street', span: 2 },
                { kind: 'field', key: 'number', type: 'text', label: 'Number' },
                { kind: 'field', key: 'notes', type: 'text', label: 'Notes', span: 4 },
            ],
        },
        {
            kind: 'section', columns: 4, nodes: [
                { kind: 'field', key: 'city', type: 'text', label: 'City', span: 3 },
                { kind: 'field', key: 'zip', type: 'text', label: 'ZIP' },
            ],
        },
    ],
};

let fixture: ComponentFixture<Host>;

async function render(schema: FormSchema): Promise<void> {
    fixture = TestBed.createComponent(Host);
    fixture.componentInstance.schema.set(schema);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
}

const box = (key: string): DOMRect =>
    (fixture.nativeElement as HTMLElement).querySelector(`[data-slot="form-renderer-field"][data-key="${key}"]`)!.getBoundingClientRect();
const grid = (): DOMRect => (fixture.nativeElement as HTMLElement).querySelector('[data-slot="form-renderer-grid"]')!.getBoundingClientRect();

let initialSize: readonly [number, number];
beforeEach(() => {
    initialSize = [globalThis.innerWidth, globalThis.innerHeight];
});
afterEach(async () => {
    TestBed.resetTestingModule();
    await page.viewport(initialSize[0], initialSize[1]);
});

describe('T-6 layout', () => {
    it('section columns render side by side from sm (640px) up and stack below it', async () => {
        await page.viewport(640, 768);
        await render(JOB_APPLICATION);
        expect(box('lastName').top).toBe(box('firstName').top);
        await page.viewport(639, 768);
        await fixture.whenStable();
        expect(box('lastName').top).toBeGreaterThanOrEqual(box('firstName').bottom);
        TestBed.resetTestingModule();

        await page.viewport(1024, 768);
        await render(JOB_APPLICATION);
        expect(box('lastName').top).toBe(box('firstName').top);
        expect(box('lastName').left).toBeGreaterThan(box('firstName').right);

        await page.viewport(375, 700);
        await fixture.whenStable();
        expect(box('lastName').top).toBeGreaterThanOrEqual(box('firstName').bottom);
        expect(box('lastName').left).toBe(box('firstName').left);
        expect(box('firstName').width).toBeCloseTo(grid().width, 0);
    });

    it('a span covers that many columns; a span wider than the section fills the row', async () => {
        await page.viewport(1024, 768);
        await render(SPANS);
        const street = box('street');
        const number = box('number');
        expect(street.top).toBe(number.top);
        // Two columns plus the gap between them: wider than twice the single column.
        expect(street.width).toBeGreaterThan(number.width * 2);
        expect(box('notes').width).toBeCloseTo(grid().width, 0);
        // Four columns: a span-3 field beside a span-1 field, three times as wide less the gaps it spans.
        expect(box('zip').top).toBe(box('city').top);
        expect(box('city').width / box('zip').width).toBeGreaterThan(3);
        expect(box('city').width / box('zip').width).toBeLessThan(3.6);

        // Three columns start at sm.
        await page.viewport(639, 768);
        await fixture.whenStable();
        expect(box('number').top).toBeGreaterThanOrEqual(box('street').bottom);
        await page.viewport(640, 768);
        await fixture.whenStable();
        expect(box('number').top).toBe(box('street').top);
        // Four columns start at md.
        await page.viewport(768, 768);
        await fixture.whenStable();
        expect(box('zip').top).toBe(box('city').top);
        // From sm to md a four-column section uses two: span 3 fills the row, the next field wraps.
        await page.viewport(767, 768);
        await fixture.whenStable();
        expect(box('zip').top).toBeGreaterThanOrEqual(box('city').bottom);
        expect(box('zip').width * 2).toBeLessThan(box('city').width + 1);

        await page.viewport(375, 700);
        await fixture.whenStable();
        expect(box('street').width).toBeCloseTo(grid().width, 0);
        expect(box('number').top).toBeGreaterThanOrEqual(box('street').bottom);
    });
});
