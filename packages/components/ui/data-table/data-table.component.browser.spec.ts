import { Component, input } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, it, expect } from 'vitest';
import { cdp, userEvent } from 'vitest/browser';
import { DataTableComponent } from './data-table.component';
import { ColumnDef, SortDirection } from './data-table.types';
import { DataTableFilterBuilderComponent } from './sub/data-table-filter-builder.component';
import { DataTableDateFilterComponent } from './sub/data-table-date-filter.component';
import { DataTableDateRangeFilterComponent } from './sub/data-table-date-range-filter.component';
import { DataTableMultiselectFilterComponent } from './sub/data-table-multiselect-filter.component';
import type { Type } from '@angular/core';

interface TestData {
    id: string;
    name: string;
    role: string;
}

const TEST_DATA: TestData[] = [
    { id: '1', name: 'Alice', role: 'Admin' },
    { id: '2', name: 'Bob', role: 'User' },
];

const TEST_COLUMNS: ColumnDef<TestData>[] = [
    { accessorKey: 'id', header: 'ID' },
    { accessorKey: 'name', header: 'Name' },
    { accessorKey: 'role', header: 'Role' },
];

interface WideRow {
    id: string;
    customer: string;
    email: string;
    region: string;
    status: string;
    notes: string;
}

const WIDE_ROWS: WideRow[] = Array.from({ length: 60 }, (...[, i]) => ({
    id: `ORD-${1000 + i}`,
    customer: `Customer ${i + 1}`,
    email: `customer${i + 1}@example.com`,
    region: ['North', 'South', 'East', 'West'][i % 4],
    status: i % 3 === 0 ? 'Shipped' : 'Pending',
    notes: `Follow up on order ${1000 + i}`,
}));

/** A data table in a fixed-size box, the shape a consumer app gives it: a panel of set height, narrower than the columns. */
@Component({
    template: `
    <div style="height: 350px; width: 420px">
      <ui-data-table [data]="rows" [columns]="columns()" [showPagination]="false" />
    </div>
  `,
    imports: [DataTableComponent],
})
class BoxedTableHost {
    readonly rows = WIDE_ROWS;
    readonly columns = input.required<ColumnDef<WideRow>[]>();
}

function renderBoxed(columns: ColumnDef<WideRow>[]): HTMLElement {
    TestBed.configureTestingModule({ imports: [BoxedTableHost] });
    const fixture = TestBed.createComponent(BoxedTableHost);
    fixture.componentRef.setInput('columns', columns);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
}

/** The nearest ancestor of `el` that clips and scrolls overflowing content along x. */
function horizontalScroller(el: HTMLElement): HTMLElement | null {
    for (let node = el.parentElement; node; node = node.parentElement) {
        const overflowX = getComputedStyle(node).overflowX;
        if (overflowX !== 'visible' && overflowX !== 'clip') return node;
    }
    return null;
}

/** Browser-only data-table cases: they read rendered geometry and resolved style, which jsdom cannot produce. */
describe('DataTableComponent (browser)', () => {
    it('gives the resize handle a wide touch hit area around a thin visual line', async () => {
        await TestBed.configureTestingModule({ imports: [DataTableComponent] }).compileComponents();
        const fixture = TestBed.createComponent(DataTableComponent<TestData>);
        fixture.componentRef.setInput('data', TEST_DATA);
        fixture.componentRef.setInput('columns', TEST_COLUMNS);
        fixture.componentRef.setInput('enableColumnResize', true);
        fixture.detectChanges();

        const handle = fixture.nativeElement.querySelector('[role="separator"]') as HTMLElement;
        const line = handle.querySelector('div') as HTMLElement;

        expect(handle.getBoundingClientRect().width).toBeGreaterThanOrEqual(16);
        expect(getComputedStyle(handle).touchAction).toBe('none');
        expect(line.getBoundingClientRect().width).toBe(1);
    });

    it('centres the fill handle on the bottom-right corner of the selected range', async () => {
        interface FillRow { id: string; n: number; label: string }
        await TestBed.configureTestingModule({ imports: [DataTableComponent] }).compileComponents();
        const fixture = TestBed.createComponent(DataTableComponent<FillRow>);
        fixture.componentRef.setInput('data', [
            { id: '1', n: 1, label: 'Item 1' },
            { id: '2', n: 2, label: 'Item 2' },
            { id: '3', n: 0, label: '' },
        ]);
        fixture.componentRef.setInput('columns', [
            { accessorKey: 'id', header: 'ID' },
            { accessorKey: 'n', header: 'N' },
            { accessorKey: 'label', header: 'Label' },
        ] as ColumnDef<FillRow>[]);
        fixture.componentRef.setInput('enableCellRangeSelection', true);
        fixture.componentRef.setInput('enableFillHandle', true);
        fixture.detectChanges();

        fixture.componentInstance.cellRange.set({ startRow: 0, startCol: 'n', endRow: 1, endCol: 'label' });
        fixture.detectChanges();
        await fixture.whenStable();

        const host = fixture.nativeElement as HTMLElement;
        const corner = host.querySelector('[data-row-index="1"] [data-column="label"]')!.getBoundingClientRect();
        const handle = host.querySelector('[data-slot="fill-handle"]')!.getBoundingClientRect();
        // within the scroll container's 1px border; a neighbouring cell is tens of pixels away
        expect(Math.abs(handle.left + handle.width / 2 - corner.right)).toBeLessThanOrEqual(2);
        expect(Math.abs(handle.top + handle.height / 2 - corner.bottom)).toBeLessThanOrEqual(2);
    });

    it('activates a sort header and a page button exactly once per Enter or Space press', async () => {
        await TestBed.configureTestingModule({ imports: [DataTableComponent] }).compileComponents();
        const fixture = TestBed.createComponent(DataTableComponent<TestData>);
        fixture.componentRef.setInput('data', Array.from({ length: 35 }, (...[, i]) => ({ id: String(i + 1), name: `Person ${i + 1}`, role: 'User' })));
        fixture.componentRef.setInput('columns', TEST_COLUMNS);
        fixture.detectChanges();
        const sorts: SortDirection[] = [];
        const pages: number[] = [];
        fixture.componentInstance.sortChange.subscribe((s) => sorts.push(s.direction));
        fixture.componentInstance.pageChange.subscribe((p) => pages.push(p.pageIndex));
        const host = fixture.nativeElement as HTMLElement;
        const press = async (target: HTMLElement, key: string): Promise<void> => {
            target.focus();
            await userEvent.keyboard(key);
            fixture.detectChanges();
            await fixture.whenStable();
        };

        const sortButton = (): HTMLElement =>
            host.querySelectorAll<HTMLElement>('ui-data-table-column-header button')[1];
        await press(sortButton(), '{Enter}');
        await press(sortButton(), ' ');
        // the Space press starts from asc, so it must move exactly one step, to desc
        expect(sorts).toEqual(['asc', 'desc']);

        const nextPage = (): HTMLElement =>
            [...host.querySelectorAll<HTMLElement>('ui-data-table-pagination button')]
                .find((b) => b.textContent?.includes('Go to next page'))!;
        await press(nextPage(), '{Enter}');
        await press(nextPage(), ' ');
        expect(pages).toEqual([1, 2]);
    });

    it('outlines the cells a fill-handle drag previews with a dashed line, and only those', async () => {
        interface FillRow { id: string; n: number; label: string }
        await TestBed.configureTestingModule({ imports: [DataTableComponent] }).compileComponents();
        const fixture = TestBed.createComponent(DataTableComponent<FillRow>);
        fixture.componentRef.setInput('data', [1, 2, 3, 4].map((n) => ({ id: String(n), n, label: `Item ${n}` })));
        fixture.componentRef.setInput('columns', [
            { accessorKey: 'id', header: 'ID' },
            { accessorKey: 'n', header: 'N' },
            { accessorKey: 'label', header: 'Label' },
        ] as ColumnDef<FillRow>[]);
        fixture.componentRef.setInput('enableFillHandle', true);
        fixture.detectChanges();
        fixture.componentInstance.focusedCell.set({ rowIndex: 0, columnKey: 'n' });
        fixture.detectChanges();
        await fixture.whenStable();

        const host = fixture.nativeElement as HTMLElement;
        const cell = (row: number, key: string): HTMLElement =>
            host.querySelector<HTMLElement>(`[data-row-index="${row}"] [data-column="${key}"]`)!;
        const target = cell(2, 'n').getBoundingClientRect();
        host.querySelector('[data-slot="fill-handle"]')!.dispatchEvent(
            new MouseEvent('mousedown', { bubbles: true, cancelable: true }),
        );
        document.dispatchEvent(new MouseEvent('mousemove', { clientX: target.left + target.width / 2,
            clientY: target.top + target.height / 2, bubbles: true }));
        fixture.detectChanges();

        const outline = (row: number, key: string): string => getComputedStyle(cell(row, key)).outlineStyle;
        try {
            expect([outline(1, 'n'), outline(2, 'n')]).toEqual(['dashed', 'dashed']);
            expect([outline(0, 'n'), outline(3, 'n'), outline(1, 'label')]).toEqual(['none', 'none', 'none']);
        } finally {
            document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
        }
    });

    it('scrolls the grid only in its scroll container, keeping the header at its top and the horizontal scrollbar in view', () => {
        const host = renderBoxed(
            (['id', 'customer', 'email', 'region', 'status', 'notes'] as const).map((key) => ({
                accessorKey: key,
                header: key,
                width: '200px',
                pin: key === 'id' ? 'left' : undefined,
            })),
        );
        const container = host.querySelector<HTMLElement>('[data-slot="table"]')!.closest<HTMLElement>('.overflow-auto')!;
        const bodyCell = host.querySelector<HTMLElement>('[data-row-index="0"] [data-column="email"]')!;

        container.scrollTop = 600;
        container.scrollLeft = 150;

        const scroller = horizontalScroller(bodyCell)!;
        expect(scroller.clientHeight).toBeLessThanOrEqual(container.clientHeight);
        expect(scroller).toBe(container);
        expect(container.scrollTop).toBe(600);
        const viewport = container.getBoundingClientRect();
        const header = host.querySelector<HTMLElement>('ui-table-header')!.getBoundingClientRect();
        expect(header.top).toBeCloseTo(viewport.top + container.clientTop, 0);
        // the pinned column sticks to the same scroll container, so it stays at its left edge
        const pinnedCell = host.querySelector<HTMLElement>('[data-row-index="20"] [data-column="id"]')!.getBoundingClientRect();
        expect(pinnedCell.left).toBeCloseTo(viewport.left + container.clientLeft, 0);
    });

    it('never renders an auto-width column narrower than its minWidth', () => {
        const host = renderBoxed([
            { accessorKey: 'id', header: 'Order' },
            { accessorKey: 'customer', header: 'Customer' },
            { accessorKey: 'email', header: 'Customer email address', minWidth: '128px' },
            { accessorKey: 'region', header: 'Region' },
            { accessorKey: 'status', header: 'Status' },
        ]);

        const widthOf = (selector: string): number => host.querySelector(selector)!.getBoundingClientRect().width;
        expect(widthOf('ui-table-header [data-column-id="email"]')).toBeGreaterThanOrEqual(128);
        expect(widthOf('[data-row-index="0"] [data-column="email"]')).toBeGreaterThanOrEqual(128);
        expect(widthOf('ui-table-header [data-column-id="region"]')).toBeGreaterThanOrEqual(80);
    });
});

/**
 * Switches Chromium's touch emulation, which is what flips `(pointer: coarse)`
 * — `Emulation.setEmulatedMedia` silently ignores the `pointer` feature.
 */
async function emulateTouch(enabled: boolean): Promise<void> {
    await cdp().send('Emulation.setTouchEmulationEnabled', { enabled, maxTouchPoints: 1 });
}

@Component({ selector: 'dt-touch-filter', template: '<input aria-label="Filter value" />' })
class TouchFilterComponent {}

interface TouchRow {
    id: string;
    name: string;
    n: number;
    children?: TouchRow[];
}

const TOUCH_ROWS: TouchRow[] = [
    { id: '1', name: 'Alpha', n: 3, children: [{ id: '1-1', name: 'Alpha child', n: 1 }] },
    { id: '2', name: 'Beta', n: 5 },
];

interface Rendered {
    host: HTMLElement;
    destroy: () => void;
}

/** A table carrying every built-in control that can render, in one of its row modes. */
async function renderTouchTable(mode: 'flat' | 'tree' | 'grouped' | 'virtual' | 'floating'): Promise<Rendered> {
    const fixture = TestBed.createComponent(DataTableComponent<TouchRow>);
    const ref = fixture.componentRef;
    ref.setInput('data', TOUCH_ROWS);
    ref.setInput('columns', [
        { accessorKey: 'name', header: 'Name', enableFiltering: true, filterComponent: TouchFilterComponent },
        { accessorKey: 'n', header: 'N' },
    ] satisfies ColumnDef<TouchRow>[]);
    ref.setInput('enableAdvancedFilter', true);
    if (mode === 'tree') {
        ref.setInput('enableSubRows', true);
    } else if (mode === 'grouped') {
        ref.setInput('groupBy', 'name');
    } else if (mode === 'virtual') {
        // fixed-height rows, left at the table's own default height
        (fixture.nativeElement as HTMLElement).style.height = '400px';
        ref.setInput('enableVirtualScroll', true);
        ref.setInput('showPagination', false);
    } else if (mode === 'floating') {
        ref.setInput('enableFloatingFilters', true);
        ref.setInput('columns', [
            { accessorKey: 'name', header: 'Name', enableFiltering: true },
            { accessorKey: 'n', header: 'N' },
        ] satisfies ColumnDef<TouchRow>[]);
    } else {
        ref.setInput('enableRowExpansion', true);
        ref.setInput('enableCellRangeSelection', true);
        ref.setInput('enableRangeActions', true);
    }
    const table = fixture.componentInstance;
    table.registerCellAction({ id: 'touch', ariaLabel: 'Row actions', onClick: () => undefined });
    table.registerHeaderAction({ id: 'touch', onClick: () => undefined });
    fixture.detectChanges();
    if (mode === 'flat') table.cellRange.set({ startRow: 0, startCol: 'name', endRow: 1, endCol: 'n' });
    fixture.detectChanges();
    await fixture.whenStable();
    return { host: fixture.nativeElement as HTMLElement, destroy: () => fixture.destroy() };
}

async function renderFilterBuilder(): Promise<Rendered> {
    const fixture = TestBed.createComponent(DataTableFilterBuilderComponent);
    fixture.componentRef.setInput('group', {
        type: 'group',
        combinator: 'and',
        rules: [
            { type: 'condition', column: 'name', operator: 'contains', value: 'Al' },
            { type: 'group', combinator: 'or', rules: [{ type: 'condition', column: 'name', operator: 'equals', value: 'Beta' }] },
        ],
    });
    fixture.componentRef.setInput('columns', [{ key: 'name', header: 'Name' }]);
    fixture.detectChanges();
    await fixture.whenStable();
    return { host: fixture.nativeElement as HTMLElement, destroy: () => fixture.destroy() };
}

/** One of the column filter components a consumer drops into a header popover, rendered on its own. */
function renderFilter(component: Type<unknown>, inputs: Record<string, unknown> = {}): () => Promise<Rendered> {
    return async () => {
        const fixture = TestBed.createComponent(component);
        for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
        fixture.detectChanges();
        await fixture.whenStable();
        return { host: fixture.nativeElement as HTMLElement, destroy: () => fixture.destroy() };
    };
}

const labelled = (host: HTMLElement, label: string): HTMLElement =>
    host.querySelector<HTMLElement>(`button[aria-label="${label}"]`)!;

const byText = (selector: string, text: string) => (host: HTMLElement): HTMLElement =>
    [...host.querySelectorAll<HTMLElement>(selector)].find((el) => el.textContent?.trim() === text)!;

interface Target {
    width: number;
    height: number;
    /** A tap 1px inside each edge of the control lands on it — nothing covers any part of it. */
    uncovered: boolean;
    /** A tap 1px inside each edge of the 44x44 square centred on the control lands on it — nothing clips or covers it. */
    reachable: boolean;
}

/** Whether a tap at each point lands on `control` (or inside it). */
function landsOn(control: HTMLElement, points: number[][]): boolean {
    return points.every(([x, y]) => {
        const hit = document.elementFromPoint(x, y);
        return !!hit && control.contains(hit);
    });
}

/** Renders fresh, measures `find`'s control, and tears down — once per pointer kind. */
async function measure(render: () => Promise<Rendered>, find: (host: HTMLElement) => HTMLElement): Promise<Target> {
    const { host, destroy } = await render();
    const control = find(host);
    // the test frame is phone-narrow: scroll to the control as a user would
    control.scrollIntoView({ block: 'center', inline: 'center' });
    const { left, right, top, bottom, width, height } = control.getBoundingClientRect();
    const [cx, cy] = [(left + right) / 2, (top + bottom) / 2];
    const uncovered = landsOn(control, [[left + 1, cy], [right - 1, cy], [cx, top + 1], [cx, bottom - 1]]);
    const reachable = landsOn(control, [[cx - 21, cy], [cx + 21, cy], [cx, cy - 21], [cx, cy + 21]]);
    destroy();
    return { width, height, uncovered, reachable };
}

describe('DataTableComponent touch targets (browser)', () => {
    afterEach(() => emulateTouch(false));

    /*
     * WCAG 2.5.8 / CLAUDE.md §6: every interactive control is at least 44x44
     * and fully hittable on a touch screen, keeps its desktop size for a
     * mouse, and is never partly covered by a neighbour on either pointer.
     */
    it.each([
        { control: 'header column menu', render: () => renderTouchTable('flat'), label: 'Column menu for Name', fine: [24, 24] },
        { control: 'header filter', render: () => renderTouchTable('flat'), label: 'Filter Name', fine: [32, 32] },
        { control: 'header expand-all rows', render: () => renderTouchTable('flat'), label: 'Expand all rows', fine: [28, 28] },
        { control: 'header expand-all sub-rows', render: () => renderTouchTable('tree'), label: 'Expand all sub-rows', fine: [24, 24] },
        { control: 'row actions', render: () => renderTouchTable('flat'), label: 'Row actions', fine: [32, 32] },
        { control: 'virtual row actions', render: () => renderTouchTable('virtual'), label: 'Row actions', fine: [32, 32] },
        { control: 'row expander', render: () => renderTouchTable('flat'), label: 'Expand row', fine: [23, 28] },
        { control: 'sub-row expander', render: () => renderTouchTable('tree'), label: 'Expand sub-rows', fine: [24, 24] },
        { control: 'group toggle', render: () => renderTouchTable('grouped'), label: 'Collapse group', fine: [24, 24] },
        { control: 'filter-builder remove condition', render: renderFilterBuilder, label: 'Remove condition', fine: [28, 28] },
    ])('grows the $control button to 44x44 on a coarse pointer only', async ({ render, label, fine }) => {
        const find = (host: HTMLElement): HTMLElement => labelled(host, label);
        await emulateTouch(false);
        const mouse = await measure(render, find);
        await emulateTouch(true);
        const touch = await measure(render, find);

        expect([mouse.width, mouse.height]).toEqual(fine);
        expect(mouse.uncovered).toBe(true);
        expect(Math.min(touch.width, touch.height)).toBeGreaterThanOrEqual(44);
        expect(touch.reachable).toBe(true);
    });

    it.each([
        { control: 'advanced-filter toolbar', render: () => renderTouchTable('flat'), find: (h: HTMLElement) => h.querySelector<HTMLElement>('[data-slot="advanced-filter-trigger"]')!, fineHeight: 32 },
        { control: 'columns toolbar', render: () => renderTouchTable('flat'), find: byText('button', 'Columns'), fineHeight: 32 },
        { control: 'global filter input', render: () => renderTouchTable('flat'), find: (h: HTMLElement) => h.querySelector<HTMLElement>('input[placeholder="Filter..."]')!, fineHeight: 32 },
        { control: 'floating filter input', render: () => renderTouchTable('floating'), find: (h: HTMLElement) => h.querySelector<HTMLElement>('input[placeholder="Name"]')!, fineHeight: 28 },
        { control: 'column sort', render: () => renderTouchTable('flat'), find: (h: HTMLElement) => h.querySelector<HTMLElement>('ui-data-table-column-header button')!, fineHeight: 32 },
        { control: 'range chart', render: () => renderTouchTable('flat'), find: (h: HTMLElement) => h.querySelector<HTMLElement>('[data-slot="range-actions"] button')!, fineHeight: 24 },
        { control: 'filter-builder AND/OR toggle', render: renderFilterBuilder, find: byText('button', 'AND'), fineHeight: 24 },
        { control: 'filter-builder remove group', render: renderFilterBuilder, find: byText('button', 'Remove group'), fineHeight: 16 },
        { control: 'filter-builder add condition', render: renderFilterBuilder, find: byText('button', '+ Condition'), fineHeight: 32 },
        { control: 'filter-builder column select', render: renderFilterBuilder, find: (h: HTMLElement) => h.querySelector<HTMLElement>('select')!, fineHeight: 32 },
        { control: 'filter-builder value input', render: renderFilterBuilder, find: (h: HTMLElement) => h.querySelector<HTMLElement>('input')!, fineHeight: 32 },
        { control: 'date filter', render: renderFilter(DataTableDateFilterComponent), find: byText('button', 'Today'), fineHeight: 28 },
        { control: 'date-range filter preset', render: renderFilter(DataTableDateRangeFilterComponent), find: byText('button', 'Today'), fineHeight: 28 },
        { control: 'multiselect filter', render: renderFilter(DataTableMultiselectFilterComponent, { options: ['Alpha', 'Beta'] }), find: byText('button', 'Select all'), fineHeight: 28 },
    ])('makes the $control control at least 44px tall and wide on a coarse pointer only', async ({ render, find, fineHeight }) => {
        await emulateTouch(false);
        const mouse = await measure(render, find);
        await emulateTouch(true);
        const touch = await measure(render, find);

        expect(mouse.height).toBe(fineHeight);
        expect(mouse.uncovered).toBe(true);
        expect(Math.min(touch.width, touch.height)).toBeGreaterThanOrEqual(44);
        expect(touch.reachable).toBe(true);
    });
});

interface ResizeRow {
    id: string;
    notes: string;
}

/** A table whose last column holds long text, so its auto-fit width is far from the declared 120px. */
function renderResizableTable(resized: (event: unknown) => void): { host: HTMLElement; handle: HTMLElement; headerWidth: () => number } {
    // A test renders two tables (mouse, then touch) and compares them: each needs a fresh test module.
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ imports: [DataTableComponent] });
    const fixture = TestBed.createComponent(DataTableComponent<ResizeRow>);
    fixture.componentRef.setInput('data', [
        { id: 'ORD-1001', notes: 'Customer asked for a revised delivery window in the second week of March' },
        { id: 'ORD-1002', notes: 'Short' },
    ]);
    fixture.componentRef.setInput('columns', [
        { accessorKey: 'id', header: 'ID', width: '120px' },
        { accessorKey: 'notes', header: 'Notes', width: '120px' },
    ] as ColumnDef<ResizeRow>[]);
    fixture.componentRef.setInput('enableColumnResize', true);
    fixture.componentInstance.columnResize.subscribe(resized);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    document.body.appendChild(host);
    const handle = host.querySelector<HTMLElement>('[data-column-id="notes"] [role="separator"]')!;
    const headerWidth = (): number => host.querySelector<HTMLElement>('[data-slot="table-head"][data-column-id="notes"]')!.getBoundingClientRect().width;
    return { host, handle, headerWidth };
}

function fingerEvent(type: string, points: Array<{ clientX: number; clientY: number }>, changed = points): Event {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'touches', { value: type === 'touchend' ? [] : points });
    Object.defineProperty(event, 'changedTouches', { value: changed });
    Object.defineProperty(event, 'targetTouches', { value: type === 'touchend' ? [] : points });
    return event;
}

async function tapOn(target: HTMLElement): Promise<void> {
    const rect = target.getBoundingClientRect();
    const point = { clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 };
    target.dispatchEvent(fingerEvent('touchstart', [point]));
    target.dispatchEvent(fingerEvent('touchend', [point]));
    await new Promise(resolve => setTimeout(resolve, 100));
}

describe('DataTableComponent column auto-fit by touch (browser)', () => {
    afterEach(() => {
        document.querySelectorAll('ui-data-table').forEach(el => el.remove());
    });

    // UC-13, UC-14. The same gesture a double-click is, for a finger: the column
    // fits its content, the rendered header cell grows to the same width, and the
    // consumer is told once.
    it('double-tapping a resize handle fits the column exactly like a double-click', async () => {
        const mouseResized: unknown[] = [];
        const mouse = renderResizableTable(e => mouseResized.push(e));
        const initial = mouse.headerWidth();
        await userEvent.dblClick(mouse.handle);
        const fitted = mouse.headerWidth();
        mouse.host.remove();

        const touchResized: unknown[] = [];
        const touch = renderResizableTable(e => touchResized.push(e));
        await tapOn(touch.handle);
        await tapOn(touch.handle);

        expect(fitted).toBeGreaterThan(initial + 100);
        expect(touch.headerWidth()).toBe(fitted);
        expect(mouseResized).toHaveLength(1);
        expect(touchResized).toHaveLength(1);
    });

    it('two taps half a second apart are not a double-tap', async () => {
        const { handle, headerWidth } = renderResizableTable(() => undefined);
        const initial = headerWidth();

        await tapOn(handle);
        await new Promise(resolve => setTimeout(resolve, 400));
        await tapOn(handle);

        expect(headerWidth()).toBe(initial);
    });

    it('a resize drag is never counted as a tap', async () => {
        const { handle, headerWidth } = renderResizableTable(() => undefined);
        const initial = headerWidth();
        const rect = handle.getBoundingClientRect();
        const start = { clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 };
        const dragged = { clientX: start.clientX + 40, clientY: start.clientY };

        handle.dispatchEvent(fingerEvent('touchstart', [start]));
        handle.dispatchEvent(fingerEvent('touchmove', [dragged]));
        handle.dispatchEvent(fingerEvent('touchend', [dragged]));
        await tapOn(handle);

        expect(headerWidth()).toBe(initial + 40);
    });
});

describe('DataTableComponent group row keyboard (browser)', () => {
    it.each(['{Enter}', ' '])('collapses the group once when %j is pressed on its chevron button', async (key) => {
        const fixture = TestBed.createComponent(DataTableComponent<TestData>);
        fixture.componentRef.setInput('data', TEST_DATA);
        fixture.componentRef.setInput('columns', TEST_COLUMNS);
        fixture.componentRef.setInput('groupBy', 'role');
        await fixture.whenStable();
        const group = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('[data-group-key="Admin"]')!;

        group.querySelector('button')!.focus();
        await userEvent.keyboard(key);
        await fixture.whenStable();

        expect(group.getAttribute('aria-expanded')).toBe('false');
    });
});

interface Quote {
    id: string;
    symbol: string;
    price: number;
    venue: string;
    status: string;
    children?: Quote[];
}

const QUOTES: Quote[] = [
    { id: '1', symbol: 'ACME', price: 10, venue: 'NYSE', status: 'open', children: [] },
    { id: '2', symbol: 'GLOBEX', price: 20, venue: 'LSE', status: 'open' },
];

const QUOTE_COLUMNS: ColumnDef<Quote>[] = [
    { accessorKey: 'symbol', header: 'Symbol', pin: 'left', width: '100px' },
    { accessorKey: 'price', header: 'Price' },
    { accessorKey: 'venue', header: 'Venue' },
    { accessorKey: 'status', header: 'Status', pin: 'right', width: '100px' },
];

/** Every template branch that renders data cells. */
describe('DataTableComponent - a changed cell is visibly flashed', () => {
    const COLUMNS = ['symbol', 'price', 'venue', 'status'];

    const setup = async (inputs: Record<string, unknown>) => {
        const fixture = TestBed.createComponent(DataTableComponent<Quote>);
        const host = fixture.nativeElement as HTMLElement;
        host.style.cssText = 'display: block; width: 600px; height: 300px';
        const settle = async (): Promise<void> => {
            fixture.detectChanges();
            await fixture.whenStable();
            fixture.detectChanges();
        };
        for (const [name, value] of Object.entries({
            data: structuredClone(QUOTES),
            columns: QUOTE_COLUMNS,
            getRowId: (row: Quote) => row.id,
            enableCellFlash: true,
            cellFlashDuration: 4000,
            ...inputs,
        })) {
            fixture.componentRef.setInput(name, value);
        }
        await settle();
        const cell = (column: string): HTMLElement =>
            host.querySelector(`[data-column="${column}"]:not([data-slot="table-head"])`)!;
        /** New values for every column of the first row, rendered before this returns: no frame can pass. */
        const push = (price: number): void => {
            const changed = structuredClone(QUOTES);
            changed[0] = { ...changed[0], symbol: `ACME${price}`, price, venue: `TSE${price}`, status: `halted${price}` };
            fixture.componentRef.setInput('data', changed);
            fixture.detectChanges();
        };
        const change = async (price: number): Promise<void> => {
            push(price);
            await settle();
        };
        return { fixture, host, settle, cell, push, change };
    };

    /** Where each animation on the element has got to, in ms. */
    const pulses = (element: Element): number[] =>
        element.getAnimations().map(animation => Math.round(Number(animation.currentTime)));
    const pause = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));

    it.each([
        { mode: 'a plain table', inputs: {} },
        { mode: 'a virtual table', inputs: { enableVirtualScroll: true } },
        { mode: 'a tree table', inputs: { enableSubRows: true } },
        { mode: 'a virtual tree table', inputs: { enableSubRows: true, enableVirtualScroll: true } },
        { mode: 'a grouped table', inputs: { groupBy: 'status' } },
    ])('in $mode, pinned columns included', async ({ inputs }) => {
        const { fixture, cell, change } = await setup(inputs);
        const backgrounds = COLUMNS.map(column => getComputedStyle(cell(column)).backgroundColor);

        await change(11);

        const rendered = COLUMNS.map((column, index) => {
            const style = getComputedStyle(cell(column));
            const running = cell(column).getAnimations();
            const durations = running.map(animation => animation.effect?.getTiming().duration);
            running.forEach(animation => { animation.pause(); animation.currentTime = 0; });
            const bright = style.boxShadow;
            // What is left without the pulse: the tint, over an untouched background.
            running.forEach(animation => animation.cancel());
            const still = style.boxShadow;
            return [column, durations, bright !== still, still.includes('inset'), style.backgroundColor === backgrounds[index]];
        });

        expect(rendered).toEqual(COLUMNS.map(column => [column, [4000], true, true, true]));
        fixture.destroy();
    });

    it.each([
        { setting: '--motion 1.5', motion: '1.5', os: '', durations: [6000] },
        { setting: '--motion 0', motion: '0', os: '', durations: [] },
        // A stylesheet written by an older `init` keeps --motion at 1 whatever the OS asks.
        { setting: 'the OS asking for reduced motion', motion: '1', os: 'reduce', durations: [] },
    ])('scales the pulse and keeps the still tint under $setting', async ({ motion, os, durations }) => {
        const emulate = (value: string) => cdp().send('Emulation.setEmulatedMedia', {
            features: [{ name: 'prefers-reduced-motion', value }],
        });
        await emulate(os);
        document.documentElement.style.setProperty('--motion', motion);
        try {
            const { fixture, cell, change } = await setup({});

            await change(11);

            const price = cell('price');
            expect(price.getAnimations().map(animation => animation.effect?.getTiming().duration)).toEqual(durations);
            expect(getComputedStyle(price).boxShadow).toContain('inset');
            fixture.destroy();
        } finally {
            document.documentElement.style.removeProperty('--motion');
            await emulate('');
        }
    });

    it('pulses anew for every change, even before a paint, and leaves the focused cell its ring', async () => {
        const { fixture, settle, cell, push, change } = await setup({});
        fixture.componentInstance.focusedCell.set({ rowIndex: 0, columnKey: 'price' });
        await settle();
        await change(11);
        const [first] = cell('price').getAnimations();
        first.currentTime = 3000;

        push(12);
        push(13);

        expect(first.playState).toBe('idle');
        expect(pulses(cell('price'))).toHaveLength(1);
        expect(pulses(cell('price'))[0]).toBeLessThan(1000);
        const shadow = getComputedStyle(cell('price')).boxShadow;
        expect(shadow).toContain('0px 0px 0px 2px inset');
        expect(shadow.split('inset')).toHaveLength(3);
        fixture.destroy();
    });

    it('keeps the pulse where it was when its row moves', async () => {
        const { fixture, host, settle } = await setup({});
        const both = QUOTES.map(quote => ({ ...quote, price: quote.price + 1 }));
        fixture.componentRef.setInput('data', both);
        await settle();
        await pause(300);

        fixture.componentRef.setInput('data', [...both].reverse());
        await settle();

        const prices = Array.from(host.querySelectorAll('[data-column="price"][data-flash]'), pulses);
        expect(prices).toHaveLength(2);
        for (const running of prices) {
            expect(running).toHaveLength(1);
            expect(running[0]).toBeGreaterThanOrEqual(250);
        }
        fixture.destroy();
    });

    it('places the pulse by its start in a cell created while the flash runs', async () => {
        const rows: Quote[] = Array.from({ length: 200 }, (...[, index]) => ({ ...QUOTES[1], id: `${index}`, price: 10 }));
        const { fixture, host, settle, cell } = await setup({ data: rows, enableVirtualScroll: true });
        host.style.display = 'flex';
        host.style.flexDirection = 'column';
        await settle();
        const scroller = host.querySelector<HTMLElement>('.overflow-auto')!;
        const scrollTo = async (top: number): Promise<void> => {
            scroller.scrollTop = top;
            await pause(100);
            await settle();
        };
        const flashing = (): Element[] => Array.from(host.querySelectorAll('[data-flash]'));
        fixture.componentRef.setInput('data', [{ ...rows[0], price: 11 }, ...rows.slice(1)]);
        await settle();
        const before = cell('price');
        const [pulse] = before.getAnimations();
        expect(flashing()).toEqual([before]);
        await pause(300);

        await scrollTo(scroller.scrollHeight);
        // The cell is gone and its pulse cancelled with it.
        expect([flashing(), before.isConnected, pulse.playState]).toEqual([[], false, 'idle']);
        await scrollTo(0);

        expect(cell('price')).not.toBe(before);
        expect(pulses(cell('price'))).toHaveLength(1);
        expect(pulses(cell('price'))[0]).toBeGreaterThanOrEqual(400);
        fixture.destroy();
    });
});
