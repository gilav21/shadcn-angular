import { Component, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cdp, page } from 'vitest/browser';
import { interpolate } from '../../lib/i18n';
import type { QueryCondition, QueryField, QueryGroup, QueryOperator, QueryRule } from '../../lib/query';
import { QueryBuilderComponent, QUERY_BUILDER_LOCALES } from '../query-builder';

const FIELDS: QueryField[] = [
    { name: 'name', label: 'Name', type: 'text' },
    { name: 'age', label: 'Age', type: 'number' },
    { name: 'signupDate', label: 'Signed up', type: 'date' },
    { name: 'country', label: 'Country', type: 'select', options: ['US', 'GB', 'IL'].map((c) => ({ value: c, label: c })) },
    { name: 'tags', label: 'Tags', type: 'multiselect', options: ['vip', 'trial'].map((t) => ({ value: t, label: t })) },
];

let nextId = 0;
const cond = (field: string, operator: QueryOperator, value?: unknown): QueryCondition =>
    ({ type: 'condition', id: `c${++nextId}`, field, operator, value });
const group = (combinator: 'and' | 'or', rules: QueryRule[], not = false): QueryGroup =>
    ({ type: 'group', id: `g${++nextId}`, combinator, not, rules });

/**
 * Every built-in value editor — text, number, number range, date, date range,
 * select, option list, chips — and a nested negated group: what a real filter
 * screen holds, and every control the touch test has to measure.
 */
const QUERY = group('and', [
    cond('name', 'contains', 'עדה'),
    cond('age', 'between', [18, 65]),
    cond('age', 'gte', 21),
    cond('signupDate', 'between', ['2027-01-01', '2027-03-31']),
    cond('country', 'equals', 'IL'),
    cond('tags', 'containsAny', ['vip']),
    cond('name', 'in', ['Ada', 'Grace']),
    group('or', [cond('country', 'in', ['IL']), cond('signupDate', 'gt', '2027-03-14')], true),
]);

@Component({
    imports: [QueryBuilderComponent],
    template: `<div [style.width]="width()"><ui-query-builder [fields]="fields" [(query)]="query" [locale]="locale()" /></div>`,
})
class Host {
    readonly fields = FIELDS;
    readonly query = signal<QueryGroup>(QUERY);
    readonly locale = signal<string | undefined>(undefined);
    readonly width = signal('900px');
}

async function render(setup: (host: Host) => void): Promise<ComponentFixture<Host>> {
    const fixture = TestBed.createComponent(Host);
    setup(fixture.componentInstance);
    document.body.append(fixture.nativeElement);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
}

const rect = (root: ParentNode, selector: string, index = 0): DOMRect =>
    Array.from(root.querySelectorAll<HTMLElement>(selector))[index].getBoundingClientRect();

interface RowBoxes { readonly field: DOMRect; readonly operator: DOMRect; readonly value: DOMRect }

/** The field, operator and value boxes of one condition row. */
const rowBoxes = (row: Element): RowBoxes =>
    ({ field: rect(row, 'ui-select', 0), operator: rect(row, 'ui-select', 1), value: rect(row, 'ui-query-value-editor') });

/** The field, operator and value boxes of every condition, in document order. */
const allRows = (fixture: ComponentFixture<Host>): RowBoxes[] =>
    Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('[data-slot="query-condition"]'), rowBoxes);

const firstRow = (fixture: ComponentFixture<Host>): RowBoxes => allRows(fixture)[0];

/** Switches Chromium's touch emulation, which is what flips `(pointer: coarse)`. */
async function emulateTouch(enabled: boolean): Promise<void> {
    await cdp().send('Emulation.setTouchEmulationEnabled', { enabled, maxTouchPoints: 1 });
}

let initialSize: readonly [number, number];
beforeEach(() => {
    initialSize = [globalThis.innerWidth, globalThis.innerHeight];
});
afterEach(async () => {
    await emulateTouch(false);
    await page.viewport(initialSize[0], initialSize[1]);
    for (const el of document.body.querySelectorAll('[ng-version]')) el.remove();
});

describe('ui-query-builder — he locale (T-12)', () => {
    it('translates its labels and mirrors the layout: a row reads right to left and nested groups indent from the right', async () => {
        const he = QUERY_BUILDER_LOCALES['he'];
        const ltr = await render(() => undefined);
        const ltrRow = firstRow(ltr);
        ltr.destroy();

        const rtl = await render((h) => h.locale.set('he'));
        const root = (rtl.nativeElement as HTMLElement).querySelector<HTMLElement>('ui-query-builder')!;
        expect(root.getAttribute('dir')).toBe('rtl');
        expect(Array.from(root.querySelectorAll('button')).some((b) => b.textContent?.trim() === he.addCondition)).toBe(true);
        expect(root.querySelector('[data-slot="query-group"]')?.getAttribute('aria-label')).toBe(interpolate(he.group, { n: 1, mode: he.matchAll }));
        expect(root.querySelector('[role="combobox"]')?.getAttribute('aria-label')).toBe(interpolate(he.field, { n: 1 }));
        const firstCondition = root.querySelector<HTMLElement>('[data-slot="query-condition"]')!;
        expect(firstCondition.querySelectorAll('[role="combobox"]')[1]?.textContent?.trim()).toBe(he.operators.contains);
        const combinator = root.querySelector<HTMLElement>('[data-slot="query-combinator"]')!;
        expect(Array.from(combinator.querySelectorAll('button'), (b) => b.textContent?.trim())).toEqual([he.and, he.or]);

        // Left to right: field, operator, value. Right to left: the same order from the right edge.
        const rtlRow = firstRow(rtl);
        expect(ltrRow.field.left).toBeLessThan(ltrRow.operator.left);
        expect(ltrRow.operator.left).toBeLessThan(ltrRow.value.left);
        expect(rtlRow.field.right).toBeGreaterThan(rtlRow.operator.right);
        expect(rtlRow.operator.right).toBeGreaterThan(rtlRow.value.right);

        // The nested group is indented on the reading-start side.
        const outer = rect(root, '[data-slot="query-group"]', 0);
        const nested = rect(root, '[data-slot="query-group"]', 1);
        expect(outer.right - nested.right).toBeGreaterThan(nested.left - outer.left);
    });
});

describe('ui-query-builder — small screens and touch (T-13)', () => {
    // Both directions: a physical-side margin or indent would push a mirrored row off the left edge.
    it.each([{ dir: 'ltr', locale: undefined }, { dir: 'rtl', locale: 'he' }])(
        'at 320px ($dir) stacks field, operator and value on separate rows in every condition, with nothing overflowing',
        async ({ locale }) => {
        await page.viewport(320, 640);
        const fixture = await render((h) => {
            h.width.set('100%');
            h.locale.set(locale);
        });
        const rows = allRows(fixture);
        expect(rows).toHaveLength(9);
        for (const { field, operator, value } of rows) {
            expect(operator.top).toBeGreaterThanOrEqual(field.bottom);
            expect(value.top).toBeGreaterThanOrEqual(operator.bottom);
        }

        const root = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('ui-query-builder')!;
        // A range's two bounds stack too: side by side, two steppers or two date pickers are crushed.
        const ranges = Array.from(root.querySelectorAll<HTMLElement>('[data-editor$="-range"]'));
        expect(ranges.map((range) => range.dataset['editor'])).toEqual(['number-range', 'date-range']);
        // Both editors' hosts are `display: contents`: measure the box each one renders.
        const box = (el: Element): DOMRect => (el.getClientRects().length > 0 || !el.firstElementChild ? el.getBoundingClientRect() : box(el.firstElementChild));
        for (const range of ranges) {
            const [from, to] = Array.from(range.children, box);
            expect(from.height, range.dataset['editor']).toBeGreaterThan(0);
            expect(to.top, range.dataset['editor']).toBeGreaterThanOrEqual(from.bottom);
        }
        expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth);
        const overflowing = Array.from(root.querySelectorAll<HTMLElement>('button, input, [role="combobox"]'))
            .filter((el) => el.getBoundingClientRect().right > globalThis.innerWidth + 0.5 || el.getBoundingClientRect().left < -0.5);
        expect(overflowing).toEqual([]);
        },
    );

    it('pads a group and spaces its rows, more widely from 640px', async () => {
        const spacing = async (width: number): Promise<[string, string]> => {
            await page.viewport(width, 640);
            const fixture = await render((h) => h.width.set('100%'));
            const style = getComputedStyle((fixture.nativeElement as HTMLElement).querySelector('[data-slot="query-group"]')!);
            const result: [string, string] = [style.paddingTop, style.rowGap];
            fixture.destroy();
            return result;
        };
        expect(await spacing(320)).toEqual(['8px', '8px']);
        expect(await spacing(900)).toEqual(['12px', '8px']);
    });

    it('gives every control a 44px touch target on a coarse pointer, on a 320px phone', async () => {
        await page.viewport(320, 640);
        await emulateTouch(true);
        const fixture = await render((h) => h.width.set('100%'));
        const root = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('ui-query-builder')!;
        const small = Array.from(root.querySelectorAll<HTMLElement>('button, input, [role="combobox"], [role="button"]'))
            .filter((el) => el.getClientRects().length > 0)
            .map((el) => ({ el, box: el.getBoundingClientRect() }))
            .filter(({ box }) => box.height < 44 || box.width < 44)
            .map(({ el, box }) => `${el.getAttribute('aria-label') ?? el.textContent?.trim()}: ${Math.round(box.width)}x${Math.round(box.height)}`);
        expect(small).toEqual([]);
    });
});
