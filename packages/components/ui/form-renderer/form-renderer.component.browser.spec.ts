import { Component, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import type { FormSchema } from '../../lib/form-schema';
import { FormRendererComponent } from './form-renderer.component';
import { CONTACT_HE } from './__fixtures__/contact-he';
import { INSURANCE_CLAIM } from './__fixtures__/insurance-claim';
import { JOB_APPLICATION } from './__fixtures__/job-application';

/**
 * T-6, T-14, T-16: layout measured as rendered geometry and computed style in
 * a real browser.
 */
@Component({
    imports: [FormRendererComponent],
    template: `<ui-form-renderer [schema]="schema()" [locale]="locale()" />`,
})
class Host {
    readonly schema = signal<FormSchema>(JOB_APPLICATION);
    readonly locale = signal('en');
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

async function render(schema: FormSchema, locale = 'en'): Promise<void> {
    fixture = TestBed.createComponent(Host);
    fixture.componentInstance.schema.set(schema);
    fixture.componentInstance.locale.set(locale);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
}

const box = (key: string): DOMRect =>
    (fixture.nativeElement as HTMLElement).querySelector(`[data-slot="form-renderer-field"][data-key="${key}"]`)!.getBoundingClientRect();
const root = (): HTMLElement => fixture.nativeElement as HTMLElement;
const textOf = (selector: string): string => root().querySelector(selector)?.textContent?.trim() ?? '';
const labelOf = (key: string): string => textOf(`[data-key="${key}"] [data-slot="field-label"]`).replace(' *', '').split(' (')[0];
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

describe('T-14 localized text and RTL', () => {
    it('schema text resolves to the locale, then en, then the first key', async () => {
        await page.viewport(1024, 768);
        await render(CONTACT_HE, 'he');
        expect(textOf('[data-slot="form-renderer-title"]')).toBe('צרו קשר');
        expect(labelOf('name')).toBe('שם');
        // Only French has the phone description: the first key.
        expect(textOf('[data-key="phone"] [data-slot="field-description"]')).toBe('Facultatif');
        TestBed.resetTestingModule();

        // German is not in the schema: en.
        await render(CONTACT_HE, 'de');
        expect(textOf('[data-slot="form-renderer-title"]')).toBe('Contact us');
        expect(labelOf('name')).toBe('Name');
        expect(textOf('[data-key="phone"] [data-slot="field-description"]')).toBe('Facultatif');
    });

    it('an RTL locale mirrors the layout: the first column is on the right', async () => {
        await page.viewport(1024, 768);
        await render(CONTACT_HE, 'he');
        expect(box('name').top).toBe(box('email').top);
        expect(box('name').left).toBeGreaterThan(box('email').right);
        expect(getComputedStyle(root().querySelector('[data-slot="form-renderer"]')!).direction).toBe('rtl');
        TestBed.resetTestingModule();

        await render(CONTACT_HE, 'en');
        expect(box('email').left).toBeGreaterThan(box('name').right);
    });
});

describe('T-16 responsive and density', () => {
    it('at 320px no form overflows the viewport, stepped and RTL ones included', async () => {
        await page.viewport(320, 640);
        for (const [schema, locale] of [[JOB_APPLICATION, 'en'], [INSURANCE_CLAIM, 'en'], [CONTACT_HE, 'he']] as const) {
            await render(schema, locale);
            const form = root().querySelector<HTMLElement>('[data-slot="form-renderer"]')!;
            expect(form.scrollWidth).toBeLessThanOrEqual(form.clientWidth);
            expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(320);
            // The stepper, the fields and the actions all stay on screen.
            for (const field of root().querySelectorAll('ui-stepper, [data-slot="form-renderer-field"], [data-slot="form-renderer-actions"]')) {
                const rect = field.getBoundingClientRect();
                expect(rect.left).toBeGreaterThanOrEqual(0);
                expect(rect.right).toBeLessThanOrEqual(320);
            }
            TestBed.resetTestingModule();
        }
    });

    it('--density-form scales the gaps between fields', async () => {
        await page.viewport(1024, 768);
        await render(JOB_APPLICATION);
        const nodes = root().querySelector<HTMLElement>('[data-slot="form-renderer-nodes"]')!;
        const sectionGrid = root().querySelector<HTMLElement>('[data-slot="form-renderer-grid"]')!;
        const base = [Number.parseFloat(getComputedStyle(nodes).rowGap), Number.parseFloat(getComputedStyle(sectionGrid).rowGap)];
        expect(base[0]).toBeGreaterThan(0);
        root().querySelector<HTMLElement>('ui-form-renderer')!.style.setProperty('--density-form', '0.5');
        expect(Number.parseFloat(getComputedStyle(nodes).rowGap)).toBeCloseTo(base[0] / 2, 1);
        expect(Number.parseFloat(getComputedStyle(sectionGrid).rowGap)).toBeCloseTo(base[1] / 2, 1);
    });
});
