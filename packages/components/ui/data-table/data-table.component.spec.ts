import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Component, input } from '@angular/core';
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { DataTableComponent } from './data-table.component';
import { ColumnDef, PaginationState, FlattenedTreeRow, RowActionContext } from './data-table.types';
import { buildTreeFromFlat, computeAggregateValue, parseClipboardGrid } from './data-table.utils';
import { DATA_TABLE_LOCALES, type DataTableLocale } from './data-table.locales';
import { dateFilterFn } from './sub/data-table-date-filter.component';
import { dateRangeFilterFn } from './sub/data-table-date-range-filter.component';
import { DateRange } from '../calendar';
import type { QueryGroup } from '../../lib/query';
import { By } from '@angular/platform-browser';

// jest's jsdom environment does not expose structuredClone (vitest's does);
// polyfill only when absent so these deep-clone helpers work under both runners.
const globalWithClone = globalThis as unknown as { structuredClone?: <T>(value: T) => T };
globalWithClone.structuredClone ??= <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

interface TestData {
    id: string;
    name: string;
    role: string;
}

const TEST_DATA: TestData[] = [
    { id: '1', name: 'Alice', role: 'Admin' },
    { id: '2', name: 'Bob', role: 'User' },
    { id: '3', name: 'Charlie', role: 'User' },
    { id: '4', name: 'David', role: 'Admin' },
    { id: '5', name: 'Eve', role: 'Manager' },
];

const TEST_COLUMNS: ColumnDef<TestData>[] = [
    { accessorKey: 'id', header: 'ID' },
    { accessorKey: 'name', header: 'Name', enableSorting: true },
    { accessorKey: 'role', header: 'Role' },
];

/**
 * jsdom (and jest's jsdom) ship no ResizeObserver, yet DataTableComponent's
 * constructor and ngAfterViewInit both `new ResizeObserver(...)`. Install a
 * no-op stub for every test and restore the original (or remove it) afterwards.
 */
class NoopResizeObserver {
    observe(): void { /* noop */ }
    unobserve(): void { /* noop */ }
    disconnect(): void { /* noop */ }
}

type ResizeObserverGlobal = { ResizeObserver?: typeof ResizeObserver };
const HAD_NATIVE_RESIZE_OBSERVER = 'ResizeObserver' in globalThis;
let originalResizeObserver: typeof ResizeObserver | undefined;

/**
 * jsdom implements no Document.elementFromPoint, but the range-drag and
 * touch-drag paths call it on every pointer move. Default it to `null` (so the
 * handlers early-return without throwing); geometry-sensitive tests override it.
 */
type ElementFromPoint = (x: number, y: number) => Element | null;
const HAD_NATIVE_ELEMENT_FROM_POINT = 'elementFromPoint' in document;
let originalElementFromPoint: ElementFromPoint | undefined;

beforeEach(() => {
    const scope = globalThis as ResizeObserverGlobal;
    originalResizeObserver = scope.ResizeObserver;
    scope.ResizeObserver = NoopResizeObserver as unknown as typeof ResizeObserver;

    const doc = document as unknown as { elementFromPoint?: ElementFromPoint };
    originalElementFromPoint = doc.elementFromPoint;
    doc.elementFromPoint = () => null;
});

afterEach(() => {
    const scope = globalThis as ResizeObserverGlobal;
    if (HAD_NATIVE_RESIZE_OBSERVER) {
        scope.ResizeObserver = originalResizeObserver;
    } else {
        delete scope.ResizeObserver;
    }

    const doc = document as unknown as { elementFromPoint?: ElementFromPoint };
    if (HAD_NATIVE_ELEMENT_FROM_POINT) {
        doc.elementFromPoint = originalElementFromPoint;
    } else {
        delete doc.elementFromPoint;
    }
});

describe('DataTableComponent', () => {
    let component: DataTableComponent<TestData>;
    let fixture: ComponentFixture<DataTableComponent<TestData>>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [
                DataTableComponent,
            ],
        }).compileComponents();

        fixture = TestBed.createComponent(DataTableComponent<TestData>);
        component = fixture.componentInstance;

        // Set required inputs
        fixture.componentRef.setInput('data', TEST_DATA);
        fixture.componentRef.setInput('columns', TEST_COLUMNS);

        fixture.detectChanges();
    });

    it('isAllSubRowsExpanded is false when sub-rows are disabled', () => {
        expect(component.isAllSubRowsExpanded()).toBe(false);
    });

    it('renders one body row per data item, in data order, with its cell values', () => {
        const body: HTMLElement = fixture.nativeElement.querySelector('[data-slot="table-body"]');
        const renderedRows = [...body.querySelectorAll('[data-slot="table-row"]')]
            .map((row) => [...row.querySelectorAll('[data-slot="table-cell"]')].map((cell) => cell.textContent?.trim()))
            .filter((cells) => cells.some(Boolean));
        expect(renderedRows).toEqual(TEST_DATA.map((row) => [row.id, row.name, row.role]));
    });

    it('should filter data correctly', () => {
        component.onFilterChange('Alice');
        fixture.detectChanges();

        expect(component.processedData()).toHaveLength(1);
        expect(component.processedData()[0].name).toBe('Alice');
    });

    it('should skip columns from global filter when enableGlobalFilter is false', () => {
        const cols: ColumnDef<TestData>[] = [
            { accessorKey: 'id', header: 'ID', enableGlobalFilter: false },
            { accessorKey: 'name', header: 'Name' },
            { accessorKey: 'role', header: 'Role' },
        ];
        fixture.componentRef.setInput('columns', cols);
        fixture.detectChanges();

        component.onFilterChange('1'); // matches id only
        fixture.detectChanges();
        expect(component.filteredData()).toHaveLength(0);
    });

    it('should use custom globalFilterFn when provided', () => {
        fixture.componentRef.setInput('globalFilterFn', (row: TestData, filter: string) => row.role.toLowerCase() === filter);
        fixture.detectChanges();

        component.onFilterChange('admin');
        fixture.detectChanges();

        expect(component.filteredData()).toHaveLength(2);
        expect(component.filteredData()[0].name).toBe('Alice');
    });

    it('should sort data correctly', () => {
        // Sort Ascending
        component.onSortChange('name', 'asc');
        fixture.detectChanges();

        const dataAsc = component.processedData();
        expect(dataAsc[0].name).toBe('Alice');
        expect(dataAsc[4].name).toBe('Eve');

        // Sort Descending
        component.onSortChange('name', 'desc');
        fixture.detectChanges();

        const dataDesc = component.processedData();
        expect(dataDesc[0].name).toBe('Eve');
        expect(dataDesc[4].name).toBe('Alice');
    });

    it('sortedData skips sorting entirely when localSorting is false', () => {
        fixture.componentRef.setInput('localSorting', false);
        fixture.detectChanges();
        component.onSortChange('name', 'asc');
        fixture.detectChanges();
        expect(component.sortedData().map((r) => r.name)).toEqual(TEST_DATA.map((r) => r.name));
    });

    it('sortedTreeData is empty when sub-rows are disabled (flat-mode component)', () => {
        expect(component.sortedTreeData()).toEqual([]);
    });

    it('getRowDepth reports 0 for every row when sub-rows are disabled (empty treeIndex)', () => {
        expect(component.getRowDepth(TEST_DATA[0])).toBe(0);
    });

    it('uses a custom sortFn when the column defines one', () => {
        fixture.componentRef.setInput('columns', [
            { accessorKey: 'id', header: 'ID' },
            {
                accessorKey: 'name', header: 'Name', enableSorting: true,
                sortFn: (a: TestData, b: TestData) => b.name.localeCompare(a.name),
            },
        ] as ColumnDef<TestData>[]);
        fixture.detectChanges();
        component.onSortChange('name', 'asc');
        fixture.detectChanges();
        expect(component.processedData()[0].name).toBe('Eve');
    });

    it('sorts null/undefined values before defined values and skips unknown/unset sort columns', () => {
        interface NullableRow { id: string; score: number | null }
        const rows: NullableRow[] = [
            { id: 'a', score: 3 },
            { id: 'b', score: null },
            { id: 'c', score: 1 },
            { id: 'd', score: null },
        ];
        fixture.componentRef.setInput('data', rows as unknown as TestData[]);
        fixture.componentRef.setInput('columns', [
            { accessorKey: 'id', header: 'ID' },
            { accessorKey: 'score', header: 'Score', enableSorting: true },
        ] as unknown as ColumnDef<TestData>[]);
        component.multiSortState.set([
            { column: 'not-a-column', direction: 'asc' },
            { column: 'score', direction: null },
            { column: 'score', direction: 'asc' },
        ]);
        fixture.componentRef.setInput('enableMultiSort', true);
        fixture.detectChanges();
        const ids = (component.processedData() as unknown as NullableRow[]).map((r) => r.id);
        expect(ids.slice(0, 2).sort((a, b) => a.localeCompare(b))).toEqual(['b', 'd']);
        expect(ids.slice(2)).toEqual(['c', 'a']);
    });

    it('should expose aria-sort state for header cells', () => {
        fixture.detectChanges();
        const nameCol = component.enhancedColumns().find(c => c.accessorKey === 'name')!;
        expect(component.getAriaSort(nameCol)).toBe('none');

        component.onSortChange('name', 'asc');
        expect(component.getAriaSort(nameCol)).toBe('ascending');

        component.onSortChange('name', 'desc');
        expect(component.getAriaSort(nameCol)).toBe('descending');
    });

    it('should not expose aria-sort for non-sortable columns', () => {
        fixture.componentRef.setInput('columns', [
            { accessorKey: 'id', header: 'ID', enableSorting: false },
            { accessorKey: 'name', header: 'Name' },
        ]);
        fixture.detectChanges();

        const idCol = component.enhancedColumns().find(c => c.accessorKey === 'id')!;
        expect(component.getAriaSort(idCol)).toBeNull();
    });

    it('should announce sort changes to screen readers', () => {
        fixture.detectChanges();
        expect(component.srAnnouncement()).toBe('');

        component.onSortChange('name', 'asc');
        expect(component.srAnnouncement()).toContain('Name');
        expect(component.srAnnouncement()).toContain('ascending');

        component.onSortChange('name', null);
        expect(component.srAnnouncement()).toContain('Sorting removed');
    });

    it('should not announce when clearing an already-unsorted column', () => {
        fixture.detectChanges();
        expect(component.srAnnouncement()).toBe('');

        component.onSortChange('id', null);
        expect(component.srAnnouncement()).toBe('');
    });

    it('should announce filter result counts to screen readers', () => {
        vi.useFakeTimers();
        try {
            component.onFilterChange('Alice');
            vi.advanceTimersByTime(600);
            expect(component.srAnnouncement()).toContain('result');

            component.onFilterChange('');
            vi.advanceTimersByTime(600);
            expect(component.srAnnouncement()).toContain('Filter cleared');
        } finally {
            vi.useRealTimers();
        }
    });

    it('should debounce filter announcements during rapid typing', () => {
        vi.useFakeTimers();
        try {
            component.onFilterChange('A');
            component.onFilterChange('Al');
            component.onFilterChange('Ali');
            expect(component.srAnnouncement()).toBe('');

            vi.advanceTimersByTime(600);
            expect(component.srAnnouncement()).toContain('"Ali"');
        } finally {
            vi.useRealTimers();
        }
    });

    it('clamps an out-of-range pageIndex set directly on paginationState', () => {
        component.paginationState.set({ pageIndex: 10, pageSize: 2 });
        fixture.detectChanges();

        expect(component.paginationState()).toEqual({ pageIndex: 2, pageSize: 2 });
    });

    it('should emit pageChange when sorting resets page index', () => {
        component.paginationState.set({ pageIndex: 1, pageSize: 2 });
        fixture.detectChanges();

        let emitted: PaginationState | null = null;
        component.pageChange.subscribe((state) => {
            emitted = state;
        });

        component.onSortChange('name', 'desc');
        fixture.detectChanges();

        expect(component.paginationState().pageIndex).toBe(0);
        expect(emitted).toEqual({ pageIndex: 0, pageSize: 2 });
    });

    it('should show loader on initial load by default', () => {
        fixture.componentRef.setInput('loading', true);
        fixture.detectChanges();

        expect(component.loadingTrigger()).toBe('initial');
        expect(component.isLoaderVisible()).toBe(true);
    });

    it('should hide loader for sorting when sorting trigger visibility is disabled', () => {
        fixture.componentRef.setInput('loading', true);
        fixture.componentRef.setInput('loadingVisibility', {
            initial: true,
            sorting: false,
            pagination: true,
            filtering: true,
        });
        fixture.detectChanges();

        component.onSortChange('name', 'asc');
        fixture.detectChanges();

        expect(component.loadingTrigger()).toBe('sorting');
        expect(component.isLoaderVisible()).toBe(false);
    });

    it('should show loader for pagination when enabled in loading visibility', () => {
        fixture.componentRef.setInput('loading', true);
        fixture.componentRef.setInput('loadingVisibility', {
            initial: false,
            sorting: false,
            pagination: true,
            filtering: false,
        });
        fixture.detectChanges();

        component.onPaginationChange({ pageIndex: 1, pageSize: 10 });
        fixture.detectChanges();

        expect(component.loadingTrigger()).toBe('pagination');
        expect(component.isLoaderVisible()).toBe(true);
    });

    it('should allow manual loader trigger override', () => {
        fixture.componentRef.setInput('loading', true);
        fixture.componentRef.setInput('loadingVisibility', {
            initial: false,
            sorting: true,
            pagination: false,
            filtering: false,
        });
        fixture.detectChanges();

        component.setLoadingTrigger('sorting');
        fixture.detectChanges();
        expect(component.isLoaderVisible()).toBe(true);

        component.setLoadingTrigger('pagination');
        fixture.detectChanges();
        expect(component.isLoaderVisible()).toBe(false);
    });

    it('should hide loader for the filtering trigger when loadingVisibility.filtering is false', () => {
        fixture.componentRef.setInput('loading', true);
        fixture.componentRef.setInput('loadingVisibility', { initial: false, sorting: false, pagination: false, filtering: false });
        fixture.detectChanges();

        component.onFilterChange('a');
        fixture.detectChanges();
        expect(component.loadingTrigger()).toBe('filtering');
        expect(component.isLoaderVisible()).toBe(false);
    });

    it('should support multi-column sorting with shift behavior', () => {
        fixture.componentRef.setInput('enableMultiSort', true);
        fixture.detectChanges();

        component.onSortChange('role', 'asc');
        component.onSortChange('name', 'desc', true);
        fixture.detectChanges();

        const data = component.sortedData();
        expect(data[0].name).toBe('David');
        expect(data[1].name).toBe('Alice');
        expect(data[3].name).toBe('Charlie');
        expect(data[4].name).toBe('Bob');
        expect(component.getSortIndex('role')).toBe(0);
        expect(component.getSortIndex('name')).toBe(1);
    });

    it('resets the page to 0 when multi-sorting while on a non-zero page', () => {
        fixture.componentRef.setInput('enableMultiSort', true);
        fixture.componentRef.setInput('paginationState', { pageIndex: 2, pageSize: 2 });
        fixture.detectChanges();

        let emittedPage: { pageIndex: number; pageSize: number } | null = null;
        component.pageChange.subscribe((p) => (emittedPage = p));
        component.onSortChange('role', 'asc', true);

        expect(component.paginationState().pageIndex).toBe(0);
        expect(emittedPage).not.toBeNull();
        expect(emittedPage!.pageIndex).toBe(0);
    });

    it('should resolve nested values with dot-path accessor keys', () => {
        const row = { profile: { email: 'alice@example.com' } } as any;
        expect(component.getCellValue(row, 'profile.email')).toBe('alice@example.com');
    });

    it('returns undefined for a dot-path accessor whose intermediate segment is missing', () => {
        const row = { profile: null } as any;
        expect(component.getCellValue(row, 'profile.email')).toBeUndefined();
    });

    it('buildSortComparator falls back to 0 when every sorted column ties', () => {
        fixture.componentRef.setInput('data', [
            { id: '1', name: 'Same', role: 'Admin' },
            { id: '2', name: 'Same', role: 'Admin' },
        ]);
        fixture.componentRef.setInput('columns', [
            { accessorKey: 'id', header: 'ID' },
            { accessorKey: 'name', header: 'Name', enableSorting: true },
        ]);
        fixture.detectChanges();
        component.onSortChange('name', 'asc');
        fixture.detectChanges();
        expect(component.sortedData().map((r) => r.id)).toEqual(['1', '2']);
    });

    it('should prefer accessorFn when provided', () => {
        const column: ColumnDef<TestData> = {
            accessorKey: 'name',
            header: 'Display Name',
            accessorFn: (row) => `${row.name} (${row.role})`,
        };
        expect(component.getCellValue(TEST_DATA[0], 'name', column)).toBe('Alice (Admin)');
    });

    it('should paginate data correctly', () => {
        // Set page size to 2
        component.paginationState.set({ pageIndex: 0, pageSize: 2 });
        fixture.detectChanges();

        expect(component.processedData()).toHaveLength(2);
        expect(component.processedData()[0].name).toBe('Alice'); // Sorted by default or insertion order? insertion order here.

        // Go to next page
        component.onPaginationChange({ pageIndex: 1, pageSize: 2 });
        fixture.detectChanges();

        expect(component.processedData()).toHaveLength(2);
        expect(component.processedData()[0].name).toBe('Charlie');
    });

    it('should not clamp server-side pagination to zero when localPagination is false', () => {
        fixture.componentRef.setInput('localPagination', false);
        fixture.componentRef.setInput('total', 100);
        fixture.detectChanges();

        let emittedPageIndex = -1;
        component.pageChange.subscribe((state) => {
            emittedPageIndex = state.pageIndex;
        });

        component.onPaginationChange({ pageIndex: 3, pageSize: 10 });
        fixture.detectChanges();

        expect(component.paginationState().pageIndex).toBe(3);
        expect(emittedPageIndex).toBe(3);
    });

    it('should handle row selection', () => {
        fixture.componentRef.setInput('enableRowSelection', true);
        fixture.detectChanges();

        const row = TEST_DATA[0];

        // Toggle one row
        // Toggle one row
        component.toggleRow(row);
        expect(component.isRowSelected(row)).toBe(true);
        expect(component.isAllSelected()).toBe(false);
        expect(component.isIndeterminate()).toBe(true);

        component.toggleRow(row);
        expect(component.isRowSelected(row)).toBe(false);
        component.toggleRow(row);

        // Toggle all
        component.toggleAll(); // Selects all
        expect(component.isAllSelected()).toBe(true);
        expect(component.isRowSelected(TEST_DATA[1])).toBe(true);

        // Toggle all off
        component.toggleAll();
        expect(component.isAllSelected()).toBe(false);
    });

    it('should support row expansion state', () => {
        fixture.componentRef.setInput('enableRowExpansion', true);
        fixture.detectChanges();

        const row = TEST_DATA[0];
        expect(component.isRowExpanded(row)).toBe(false);

        component.toggleRowExpanded(row);
        fixture.detectChanges();
        expect(component.isRowExpanded(row)).toBe(true);

        component.toggleRowExpanded(row);
        fixture.detectChanges();
        expect(component.isRowExpanded(row)).toBe(false);
    });

    it('should resolve row detail component inputs safely', () => {
        const row = TEST_DATA[0];
        expect(component.getRowDetailComponentInputs(row)).toEqual({});

        fixture.componentRef.setInput('rowDetailComponentInputs', (value: TestData) => ({ id: value.id }));
        fixture.detectChanges();
        expect(component.getRowDetailComponentInputs(row)).toEqual({ id: '1' });
    });

    it('should preserve off-filter selection when toggling all on filtered rows', () => {
        fixture.componentRef.setInput('enableRowSelection', true);
        fixture.detectChanges();

        component.toggleRow(TEST_DATA[0]); // Alice
        component.toggleRow(TEST_DATA[1]); // Bob
        fixture.detectChanges();

        component.onFilterChange('Admin'); // Alice + David
        fixture.detectChanges();

        component.toggleAll(); // Select all filtered rows only
        fixture.detectChanges();

        expect(component.isRowSelected(TEST_DATA[0])).toBe(true); // Alice
        expect(component.isRowSelected(TEST_DATA[1])).toBe(true); // Bob preserved
        expect(component.isRowSelected(TEST_DATA[3])).toBe(true); // David selected via filtered toggle all
    });

    it('should reset page to first page when filter changes', () => {
        component.paginationState.set({ pageIndex: 2, pageSize: 2 });
        fixture.detectChanges();

        component.onFilterChange('Alice');
        fixture.detectChanges();

        expect(component.paginationState().pageIndex).toBe(0);
    });

    it('should hide columns based on columnVisibility state', () => {
        component.columnVisibility.set({ role: false });
        fixture.detectChanges();

        const keys = component.enhancedColumns().map(col => String(col.accessorKey));
        expect(keys).not.toContain('role');
        expect(keys).toContain('name');
    });

    it('should not include non-hideable columns in visibility menu model', () => {
        const customColumns: ColumnDef<TestData>[] = [
            { accessorKey: 'id', header: 'ID', enableHiding: false },
            { accessorKey: 'name', header: 'Name' },
            { accessorKey: 'role', header: 'Role' },
        ];
        fixture.componentRef.setInput('columns', customColumns);
        fixture.detectChanges();

        const hideableKeys = component.hideableColumns().map(col => String(col.accessorKey));
        expect(hideableKeys).not.toContain('id');
        expect(hideableKeys).toContain('name');
        expect(hideableKeys).toContain('role');
    });

    it('should apply column order model to rendered columns', () => {
        component.columnOrder.set(['role', 'name', 'id']);
        fixture.detectChanges();

        const keys = component.enhancedColumns().map(col => String(col.accessorKey));
        expect(keys[0]).toBe('role');
        expect(keys[1]).toBe('name');
    });

    it('places columns absent from a partial columnOrder after the ordered ones', () => {
        component.columnOrder.set(['role', 'id']);
        fixture.detectChanges();

        const keys = component.enhancedColumns().map(col => String(col.accessorKey));
        expect(keys).toEqual(['role', 'id', 'name']);
    });

    it('should reorder columns via drag and drop when enabled', () => {
        fixture.componentRef.setInput('enableColumnReorder', true);
        fixture.detectChanges();

        const dataTransfer = {
            effectAllowed: '',
            dropEffect: '',
            setData: vi.fn(),
            getData: vi.fn(() => 'role'),
        } as unknown as DataTransfer;

        const startEvent = { dataTransfer } as DragEvent;
        const dragOverEvent = {
            dataTransfer,
            clientX: 0,
            preventDefault: vi.fn(),
            stopPropagation: vi.fn(),
            currentTarget: {
                getBoundingClientRect: () => ({ left: 100, width: 80 }),
            },
        } as unknown as DragEvent;
        const dropEvent = {
            dataTransfer,
            preventDefault: vi.fn(),
            stopPropagation: vi.fn(),
        } as unknown as DragEvent;

        component.onColumnDragStart(startEvent, TEST_COLUMNS[2]);
        component.onColumnDragOver(dragOverEvent, TEST_COLUMNS[0]);
        component.onColumnDrop(dropEvent, TEST_COLUMNS[0]);
        fixture.detectChanges();

        const keys = component.enhancedColumns().map(col => String(col.accessorKey));
        expect(keys[0]).toBe('role');
        expect(component.draggedColumnKey()).toBeNull();
    });

    it('should move adjacent column from left to right when dropped on next column', () => {
        fixture.componentRef.setInput('enableColumnReorder', true);
        fixture.detectChanges();

        const dataTransfer = {
            effectAllowed: '',
            dropEffect: '',
            setData: vi.fn(),
            getData: vi.fn(() => 'name'),
        } as unknown as DataTransfer;

        const startEvent = { dataTransfer } as DragEvent;
        const dropEvent = {
            dataTransfer,
            preventDefault: vi.fn(),
            stopPropagation: vi.fn(),
        } as unknown as DragEvent;

        component.onColumnDragStart(startEvent, TEST_COLUMNS[1]);
        component.onColumnDrop(dropEvent, TEST_COLUMNS[2]);
        fixture.detectChanges();

        const keys = component.enhancedColumns().map(col => String(col.accessorKey));
        expect(keys).toEqual(['id', 'role', 'name']);
    });

    it('should move adjacent column from right to left when dropped on previous column', () => {
        fixture.componentRef.setInput('enableColumnReorder', true);
        fixture.detectChanges();

        const dataTransfer = {
            effectAllowed: '',
            dropEffect: '',
            setData: vi.fn(),
            getData: vi.fn(() => 'role'),
        } as unknown as DataTransfer;

        const startEvent = { dataTransfer } as DragEvent;
        const dropEvent = {
            dataTransfer,
            preventDefault: vi.fn(),
            stopPropagation: vi.fn(),
        } as unknown as DragEvent;

        component.onColumnDragStart(startEvent, TEST_COLUMNS[2]);
        component.onColumnDrop(dropEvent, TEST_COLUMNS[1]);
        fixture.detectChanges();

        const keys = component.enhancedColumns().map(col => String(col.accessorKey));
        expect(keys).toEqual(['id', 'role', 'name']);
    });

    it('should reorder visible columns without hidden columns skewing drop target', () => {
        fixture.componentRef.setInput('enableColumnReorder', true);
        fixture.detectChanges();

        component.columnVisibility.set({ name: false });
        fixture.detectChanges();

        const dataTransfer = {
            effectAllowed: '',
            dropEffect: '',
            setData: vi.fn(),
            getData: vi.fn(() => 'role'),
        } as unknown as DataTransfer;

        const startEvent = { dataTransfer } as DragEvent;
        const dropEvent = {
            dataTransfer,
            preventDefault: vi.fn(),
            stopPropagation: vi.fn(),
        } as unknown as DragEvent;

        component.onColumnDragStart(startEvent, TEST_COLUMNS[2]);
        component.onColumnDrop(dropEvent, TEST_COLUMNS[0]);
        fixture.detectChanges();

        const visibleKeys = component.enhancedColumns().map(col => String(col.accessorKey));
        expect(visibleKeys).toEqual(['role', 'id']);
    });

    it('should not reorder columns via drag and drop when disabled', () => {
        fixture.componentRef.setInput('enableColumnReorder', false);
        fixture.detectChanges();

        const dataTransfer = {
            effectAllowed: '',
            dropEffect: '',
            setData: vi.fn(),
            getData: vi.fn(() => 'role'),
        } as unknown as DataTransfer;

        const startEvent = { dataTransfer } as DragEvent;
        const dropEvent = {
            dataTransfer,
            preventDefault: vi.fn(),
            stopPropagation: vi.fn(),
        } as unknown as DragEvent;

        component.onColumnDragStart(startEvent, TEST_COLUMNS[2]);
        component.onColumnDrop(dropEvent, TEST_COLUMNS[0]);
        fixture.detectChanges();

        const keys = component.enhancedColumns().map(col => String(col.accessorKey));
        expect(keys[0]).toBe('id');
        expect(component.columnOrder()).toEqual([]);
    });

    it('onColumnDragOver/onColumnDragEnd are no-ops when reordering is disabled', () => {
        fixture.componentRef.setInput('enableColumnReorder', false);
        fixture.detectChanges();

        const dataTransfer = { effectAllowed: '', dropEffect: '', setData: vi.fn(), getData: vi.fn(() => 'role') } as unknown as DataTransfer;
        const dragOverEvent = {
            dataTransfer, clientX: 0, preventDefault: vi.fn(), stopPropagation: vi.fn(),
            currentTarget: { getBoundingClientRect: () => ({ left: 0, width: 80 }) },
        } as unknown as DragEvent;
        component.onColumnDragOver(dragOverEvent, TEST_COLUMNS[0]);
        expect(dragOverEvent.preventDefault).not.toHaveBeenCalled();

        component.onColumnDragEnd();
        expect(component.draggedColumnKey()).toBeNull();
        expect(component.dropTargetColumnKey()).toBeNull();
    });

    it('onColumnDragOver/onColumnDrop are no-ops when dropped on the source column itself', () => {
        fixture.componentRef.setInput('enableColumnReorder', true);
        fixture.detectChanges();

        const dataTransfer = { effectAllowed: '', dropEffect: '', setData: vi.fn(), getData: vi.fn(() => 'role') } as unknown as DataTransfer;
        const startEvent = { dataTransfer } as DragEvent;
        const dragOverEvent = { dataTransfer, preventDefault: vi.fn(), stopPropagation: vi.fn() } as unknown as DragEvent;
        const dropEvent = { dataTransfer, preventDefault: vi.fn(), stopPropagation: vi.fn() } as unknown as DragEvent;

        component.onColumnDragStart(startEvent, TEST_COLUMNS[2]);
        component.onColumnDragOver(dragOverEvent, TEST_COLUMNS[2]);
        expect(dragOverEvent.preventDefault).not.toHaveBeenCalled();
        expect(component.dropTargetColumnKey()).toBeNull();

        const orderBefore = component.enhancedColumns().map((c) => String(c.accessorKey));
        component.onColumnDrop(dropEvent, TEST_COLUMNS[2]);
        expect(component.draggedColumnKey()).toBeNull();
        expect(component.enhancedColumns().map((c) => String(c.accessorKey))).toEqual(orderBefore);
    });

    it('reorderColumnsByKeys is a no-op when dropping onto a non-reorderable special column', () => {
        fixture.componentRef.setInput('enableColumnReorder', true);
        fixture.componentRef.setInput('enableRowSelection', true);
        fixture.detectChanges();

        const dataTransfer = { effectAllowed: '', dropEffect: '', setData: vi.fn(), getData: vi.fn(() => 'role') } as unknown as DataTransfer;
        const startEvent = { dataTransfer } as DragEvent;
        const dropEvent = { dataTransfer, preventDefault: vi.fn(), stopPropagation: vi.fn() } as unknown as DragEvent;
        const selectionCol = component.enhancedColumns().find((c) => c.accessorKey === '_selection')!;

        const before = component.columnOrder();
        component.onColumnDragStart(startEvent, TEST_COLUMNS[1]);
        component.onColumnDrop(dropEvent, selectionCol);
        expect(component.columnOrder()).toEqual(before);
    });

    it('ignores a column drop whose dragged key is not a column', () => {
        fixture.componentRef.setInput('enableColumnReorder', true);
        fixture.detectChanges();

        const dataTransfer = { effectAllowed: '', dropEffect: '', setData: vi.fn(), getData: vi.fn(() => 'not-a-real-column') } as unknown as DataTransfer;
        const dropEvent = { dataTransfer, preventDefault: vi.fn(), stopPropagation: vi.fn() } as unknown as DragEvent;

        component.onColumnDrop(dropEvent, TEST_COLUMNS[1]);
        fixture.detectChanges();

        expect(component.columnOrder()).toEqual([]);
        expect(component.enhancedColumns().map((c) => String(c.accessorKey))).toEqual(['id', 'name', 'role']);
    });

    // onColumnDrop already guards source === target, so only a direct call reaches this guard.
    it('reorderColumnsByKeys is a no-op (private) when source equals target', () => {
        fixture.componentRef.setInput('enableColumnReorder', true);
        fixture.detectChanges();
        const reorderColumnsByKeys = (component as unknown as {
            reorderColumnsByKeys: (sourceKey: string, targetKey: string) => void;
        }).reorderColumnsByKeys.bind(component);

        const before = component.columnOrder();
        reorderColumnsByKeys('name', 'name');
        expect(component.columnOrder()).toEqual(before);
    });

    it('applyColumnState is a no-op for an empty state list', () => {
        const before = component.getColumnState();
        component.applyColumnState([]);
        expect(component.getColumnState()).toEqual(before);
    });

    it('keeps columns outside a partial columnOrder in their definition order in getColumnState', () => {
        component.columnOrder.set(['role']);
        fixture.detectChanges();

        const order = Object.fromEntries(component.getColumnState().map((s) => [s.columnKey, s.order]));
        expect(order).toEqual({ role: 0, id: 1, name: 2 });
    });

    it('should export and apply column state', () => {
        component.applyColumnState([
            { columnKey: 'role', order: 0, visible: true, width: '240px' },
            { columnKey: 'id', order: 1, visible: false },
            { columnKey: 'name', order: 2, visible: true },
        ]);
        fixture.detectChanges();

        const state = component.getColumnState();
        const idState = state.find(col => col.columnKey === 'id');
        const roleState = state.find(col => col.columnKey === 'role');
        expect(idState?.visible).toBe(false);
        expect(roleState?.width).toBe('240px');

        const keys = component.enhancedColumns().map(col => String(col.accessorKey));
        expect(keys[0]).toBe('role');
        expect(keys).not.toContain('id');
    });

    it('round-trips a runtime pin through getColumnState / applyColumnState', () => {
        fixture.detectChanges();
        component.pinColumn('name', 'left');
        fixture.detectChanges();

        const saved = component.getColumnState();
        expect(saved.find(s => s.columnKey === 'name')?.pin).toBe('left');

        component.pinColumn('name', undefined);
        fixture.detectChanges();
        expect(component.getColumnPin('name')).toBeUndefined();

        component.applyColumnState(saved);
        fixture.detectChanges();
        expect(component.getColumnPin('name')).toBe('left');
        expect(component.enhancedColumns().find(c => c.accessorKey === 'name')?._pin).toBe('left');
    });

    it('applyColumnState clears a pin when the saved state says the column was unpinned', () => {
        fixture.detectChanges();
        const unpinned = component.getColumnState();

        component.pinColumn('name', 'right');
        fixture.detectChanges();
        expect(component.getColumnPin('name')).toBe('right');

        component.applyColumnState(unpinned);
        fixture.detectChanges();
        expect(component.getColumnPin('name')).toBeUndefined();
    });

    it('showAllColumns merges, keeping visibility entries for keys that are no longer columns', () => {
        fixture.detectChanges();
        component.setColumnVisibility('retired', false);
        component.setColumnVisibility('id', false);

        component.showAllColumns();
        fixture.detectChanges();

        expect(component.columnVisibility()['retired']).toBe(false);
        expect(component.columnVisibility()['id']).toBe(true);
    });

    it('treats an emptied array column filter as "no filter"', () => {
        const roleColumn: ColumnDef<TestData> = {
            accessorKey: 'role',
            header: 'Role',
            enableFiltering: true,
            filterFn: (row, value) => (value as string[]).includes(row.role),
        };
        fixture.componentRef.setInput('columns', [
            { accessorKey: 'id', header: 'ID' },
            { accessorKey: 'name', header: 'Name' },
            roleColumn,
        ]);
        fixture.detectChanges();

        expect(component.isFilterValueEmpty([])).toBe(true);

        component.onColumnFilterChange('role', ['Admin']);
        fixture.detectChanges();
        expect(component.filteredData()).toHaveLength(2);

        component.onColumnFilterChange('role', []);
        fixture.detectChanges();
        expect(component.filteredData()).toHaveLength(TEST_DATA.length);
        expect(component.isColumnFilterActive(roleColumn)).toBe(false);
    });

    it('pins a sticky column to the left edge and stacks its header above the other headers', () => {
        fixture.componentRef.setInput('columns', [
            { accessorKey: 'id', header: 'ID', sticky: true, width: '50px' },
            { accessorKey: 'name', header: 'Name' },
            { accessorKey: 'role', header: 'Role' },
        ]);
        fixture.detectChanges();

        const host: HTMLElement = fixture.nativeElement;
        const stickyHead = host.querySelector<HTMLElement>('[data-slot="table-head"][data-column-id="id"]')!;
        const plainHead = host.querySelector<HTMLElement>('[data-slot="table-head"][data-column-id="name"]')!;
        expect(stickyHead.style.position).toBe('sticky');
        expect(stickyHead.style.left).toBe('0px');
        expect(stickyHead.style.top).toBe('0px');
        expect(Number(stickyHead.style.zIndex)).toBeGreaterThan(Number(plainHead.style.zIndex));

        const stickyCell = host.querySelector<HTMLElement>('[data-slot="table-cell"][data-column="id"]')!;
        expect(stickyCell.style.position).toBe('sticky');
        expect(stickyCell.style.left).toBe('0px');
    });

    it('should apply right pin styles correctly', () => {
        fixture.componentRef.setInput('columns', [
            { accessorKey: 'id', header: 'ID' },
            { accessorKey: 'name', header: 'Name', pin: 'right' as const, width: '120px' },
            { accessorKey: 'role', header: 'Role' },
        ]);
        fixture.detectChanges();

        const enhancedRightCol = component.enhancedColumns().find(c => c.accessorKey === 'name')!;
        const rightPinnedStyle = component.getCellStyle(enhancedRightCol);
        expect(rightPinnedStyle['position']).toBe('sticky');
        expect(rightPinnedStyle['right']).toBe('0px');
    });

    it('computes tree cell background style from the depth cache, clamping depth and falling back for unknown columns', () => {
        const enhancedCol = component.enhancedColumns().find((c) => c.accessorKey === 'id')!;
        const cached = component.getTreeCellStyle(enhancedCol, 2);
        expect(cached['background-color']).toContain('color-mix');

        const deep = component.getTreeCellStyle(enhancedCol, 99);
        expect(deep).toEqual(component.getTreeCellStyle(enhancedCol, 10));

        const unknownCol = { accessorKey: 'not-a-real-column', _width: 'auto' } as any;
        const fallback = component.getTreeCellStyle(unknownCol, 3);
        expect(fallback['background-color']).toContain('color-mix');
    });

    it('should debounce filter changes when filterDebounce is set', () => {
        vi.useFakeTimers();
        try {
            fixture.componentRef.setInput('filterDebounce', 100);
            fixture.detectChanges();

            component.onFilterChange('test');
            expect(component.globalFilter()).toBe('');

            vi.advanceTimersByTime(150);
            expect(component.globalFilter()).toBe('test');
        } finally {
            vi.useRealTimers();
        }
    });

    it('should not debounce filter when filterDebounce is 0', () => {
        fixture.componentRef.setInput('filterDebounce', 0);
        fixture.detectChanges();

        component.onFilterChange('instant');
        expect(component.globalFilter()).toBe('instant');
    });

    it('should navigate focus with arrow keys', () => {
        fixture.detectChanges();
        component.focusedCell.set({ rowIndex: 0, columnKey: 'id' });

        const event = new KeyboardEvent('keydown', { key: 'ArrowRight' });
        component.onTableKeydown(event);
        expect(component.focusedCell()?.columnKey).toBe('name');

        const downEvent = new KeyboardEvent('keydown', { key: 'ArrowDown' });
        component.onTableKeydown(downEvent);
        expect(component.focusedCell()?.rowIndex).toBe(1);
    });

    it('should navigate with Tab wrapping to next row', () => {
        fixture.detectChanges();
        component.focusedCell.set({ rowIndex: 0, columnKey: 'role' });

        const tabEvent = new KeyboardEvent('keydown', { key: 'Tab' });
        component.onTableKeydown(tabEvent);
        expect(component.focusedCell()?.rowIndex).toBe(1);
        expect(component.focusedCell()?.columnKey).toBe('id');
    });

    it('should navigate to first cell on Home', () => {
        fixture.detectChanges();
        component.focusedCell.set({ rowIndex: 2, columnKey: 'role' });

        const homeEvent = new KeyboardEvent('keydown', { key: 'Home', ctrlKey: true });
        component.onTableKeydown(homeEvent);
        expect(component.focusedCell()?.rowIndex).toBe(0);
        expect(component.focusedCell()?.columnKey).toBe('id');
    });

    it('should start editing on Enter when column is editable', () => {
        fixture.componentRef.setInput('columns', [
            { accessorKey: 'id', header: 'ID' },
            { accessorKey: 'name', header: 'Name', editable: true },
            { accessorKey: 'role', header: 'Role' },
        ]);
        fixture.detectChanges();

        component.focusedCell.set({ rowIndex: 0, columnKey: 'name' });
        const enterEvent = new KeyboardEvent('keydown', { key: 'Enter' });
        component.onTableKeydown(enterEvent);
        expect(component.editingCell()).toEqual({ rowIndex: 0, columnKey: 'name' });
        expect(component.editValue()).toBe('Alice');
    });

    it('should not start editing when column is not editable', () => {
        fixture.detectChanges();
        component.focusedCell.set({ rowIndex: 0, columnKey: 'id' });
        const enterEvent = new KeyboardEvent('keydown', { key: 'Enter' });
        component.onTableKeydown(enterEvent);
        expect(component.editingCell()).toBeNull();
    });

    it('should commit edit and emit cellEdit event', () => {
        const editSpy = vi.fn();
        fixture.componentRef.setInput('columns', [
            { accessorKey: 'id', header: 'ID' },
            { accessorKey: 'name', header: 'Name', editable: true },
            { accessorKey: 'role', header: 'Role' },
        ]);
        fixture.detectChanges();
        component.cellEdit.subscribe(editSpy);

        component.startEditing(0, 'name');
        component.onEditValueChange('Alice Updated');
        component.commitEdit();

        expect(editSpy).toHaveBeenCalledWith(expect.objectContaining({
            oldValue: 'Alice',
            newValue: 'Alice Updated',
            rowIndex: 0,
        }));
        expect(component.editingCell()).toBeNull();
    });

    it('startEditing is a no-op for non-editable columns, missing rows, or disabled rows', () => {
        fixture.componentRef.setInput('columns', [
            { accessorKey: 'id', header: 'ID' },
            { accessorKey: 'name', header: 'Name', editable: true },
        ]);
        fixture.componentRef.setInput('isRowDisabled', (r: TestData) => r.id === '1');
        fixture.detectChanges();

        component.startEditing(0, 'id'); // not editable
        expect(component.editingCell()).toBeNull();

        component.startEditing(999, 'name'); // out of range
        expect(component.editingCell()).toBeNull();

        component.startEditing(0, 'name'); // row '1' is disabled
        expect(component.editingCell()).toBeNull();
    });

    it('commitEdit is a no-op with nothing being edited, and cancels when the row/column vanished', () => {
        fixture.componentRef.setInput('columns', [
            { accessorKey: 'id', header: 'ID' },
            { accessorKey: 'name', header: 'Name', editable: true },
        ]);
        fixture.detectChanges();

        component.editingCell.set(null);
        component.commitEdit();
        expect(component.editingCell()).toBeNull();

        component.startEditing(0, 'name');
        expect(component.editingCell()).not.toBeNull();
        fixture.componentRef.setInput('columns', [{ accessorKey: 'id', header: 'ID' }]);
        fixture.detectChanges();
        component.commitEdit();
        expect(component.editingCell()).toBeNull();
    });

    it('commitEdit cancels without emitting when the value is unchanged', () => {
        const editSpy = vi.fn();
        fixture.componentRef.setInput('columns', [
            { accessorKey: 'id', header: 'ID' },
            { accessorKey: 'name', header: 'Name', editable: true },
        ]);
        fixture.detectChanges();
        component.cellEdit.subscribe(editSpy);

        component.startEditing(0, 'name');
        component.commitEdit();
        expect(editSpy).not.toHaveBeenCalled();
        expect(component.editingCell()).toBeNull();
    });

    it('should reject edit and surface an error when validator returns false', () => {
        const editSpy = vi.fn();
        const errorSpy = vi.fn();
        fixture.componentRef.setInput('columns', [
            { accessorKey: 'id', header: 'ID' },
            { accessorKey: 'name', header: 'Name', editable: true, editValidator: () => false },
            { accessorKey: 'role', header: 'Role' },
        ]);
        fixture.detectChanges();
        component.cellEdit.subscribe(editSpy);
        component.editError.subscribe(errorSpy);

        component.startEditing(0, 'name');
        component.onEditValueChange('Bad Value');
        component.commitEdit();

        expect(editSpy).not.toHaveBeenCalled();
        expect(component.editingCell()).not.toBeNull();
        expect(errorSpy).toHaveBeenCalledWith(expect.objectContaining({
            value: 'Bad Value',
            rowIndex: 0,
            message: 'Invalid value',
        }));
        expect(component.cellEditError()?.message).toBe('Invalid value');
    });

    it('should surface the validator message when editValidator returns a string', () => {
        const errorSpy = vi.fn();
        fixture.componentRef.setInput('columns', [
            { accessorKey: 'id', header: 'ID' },
            { accessorKey: 'name', header: 'Name', editable: true, editValidator: () => 'Name is too short' },
            { accessorKey: 'role', header: 'Role' },
        ]);
        fixture.detectChanges();
        component.editError.subscribe(errorSpy);

        component.startEditing(0, 'name');
        component.onEditValueChange('X');
        component.commitEdit();

        expect(errorSpy).toHaveBeenCalledWith(expect.objectContaining({ message: 'Name is too short' }));
        expect(component.cellEditError()?.message).toBe('Name is too short');
    });

    it('should render an inline error message when an edit is rejected', () => {
        fixture.componentRef.setInput('columns', [
            { accessorKey: 'id', header: 'ID' },
            { accessorKey: 'name', header: 'Name', editable: true, editValidator: () => 'Bad name' },
            { accessorKey: 'role', header: 'Role' },
        ]);
        fixture.detectChanges();

        component.startEditing(0, 'name');
        component.onEditValueChange('whatever');
        component.commitEdit();
        fixture.detectChanges();

        const errorEl = fixture.nativeElement.querySelector('[data-slot="cell-edit-error"]');
        expect(errorEl).toBeTruthy();
        expect(errorEl?.textContent).toContain('Bad name');

        const input = fixture.nativeElement.querySelector('input[data-edit-input]');
        expect(input?.getAttribute('aria-invalid')).toBe('true');
        expect(errorEl?.getAttribute('id')).toBeTruthy();
        expect(input?.getAttribute('aria-describedby')).toBe(errorEl?.getAttribute('id'));
    });

    it('should not re-emit editError when committing the same rejected value', () => {
        const errorSpy = vi.fn();
        fixture.componentRef.setInput('columns', [
            { accessorKey: 'id', header: 'ID' },
            { accessorKey: 'name', header: 'Name', editable: true, editValidator: () => false },
            { accessorKey: 'role', header: 'Role' },
        ]);
        fixture.detectChanges();
        component.editError.subscribe(errorSpy);

        component.startEditing(0, 'name');
        component.onEditValueChange('Bad Value');
        component.commitEdit();
        component.commitEdit();
        component.commitEdit();

        expect(errorSpy).toHaveBeenCalledTimes(1);
        expect(component.editingCell()).not.toBeNull();
    });

    it('should clear the edit error when the edit value changes', () => {
        fixture.componentRef.setInput('columns', [
            { accessorKey: 'id', header: 'ID' },
            { accessorKey: 'name', header: 'Name', editable: true, editValidator: (v: unknown) => v === 'ok' || 'Invalid' },
            { accessorKey: 'role', header: 'Role' },
        ]);
        fixture.detectChanges();

        component.startEditing(0, 'name');
        component.onEditValueChange('bad');
        component.commitEdit();
        expect(component.cellEditError()).not.toBeNull();

        component.onEditValueChange('still typing');
        expect(component.cellEditError()).toBeNull();
    });

    it('should apply the valueSetter result back into the table data on commit', () => {
        fixture.componentRef.setInput('columns', [
            { accessorKey: 'id', header: 'ID' },
            {
                accessorKey: 'name', header: 'Name', editable: true,
                valueSetter: (row: TestData, val: unknown) => ({ ...row, name: String(val) }),
            },
            { accessorKey: 'role', header: 'Role' },
        ]);
        fixture.detectChanges();

        component.startEditing(0, 'name');
        component.onEditValueChange('Alice Renamed');
        component.commitEdit();

        expect(component.data()[0].name).toBe('Alice Renamed');
        expect(component.editingCell()).toBeNull();
    });

    it('should unpin column via pinColumn method', () => {
        fixture.componentRef.setInput('columns', [
            { accessorKey: 'id', header: 'ID' },
            { accessorKey: 'name', header: 'Name', pin: 'left' as const },
            { accessorKey: 'role', header: 'Role' },
        ]);
        fixture.detectChanges();

        component.pinColumn('name', undefined);
        fixture.detectChanges();

        const nameCol = component.enhancedColumns().find(c => c.accessorKey === 'name');
        expect(nameCol?._pin).toBeUndefined();
    });

    it('should show all columns via showAllColumns', () => {
        fixture.detectChanges();
        component.setColumnVisibility('id', false);
        component.setColumnVisibility('role', false);
        fixture.detectChanges();

        expect(component.enhancedColumns().find(c => c.accessorKey === 'id')).toBeUndefined();

        component.showAllColumns();
        fixture.detectChanges();

        expect(component.enhancedColumns().find(c => c.accessorKey === 'id')).toBeDefined();
        expect(component.enhancedColumns().find(c => c.accessorKey === 'role')).toBeDefined();
    });

    it('should compute footer aggregate sum', () => {
        interface NumData { id: string; amount: number }
        const numFixture = TestBed.createComponent(DataTableComponent<NumData>);
        const numComponent = numFixture.componentInstance;
        numFixture.componentRef.setInput('data', [
            { id: '1', amount: 10 },
            { id: '2', amount: 20 },
            { id: '3', amount: 30 },
        ]);
        numFixture.componentRef.setInput('columns', [
            { accessorKey: 'id', header: 'ID' },
            { accessorKey: 'amount', header: 'Amount', aggregateFn: 'sum' },
        ]);
        numFixture.componentRef.setInput('showFooter', true);
        numFixture.detectChanges();

        expect(numComponent.hasFooter()).toBe(true);
        expect(numComponent.footerValues().get('amount')).toBe('60');
    });

    it('hasFooter is false and footerValues is empty when showFooter is explicitly false', () => {
        fixture.componentRef.setInput('showFooter', false);
        fixture.componentRef.setInput('columns', [
            { accessorKey: 'id', header: 'ID', aggregateFn: 'count' },
        ]);
        fixture.detectChanges();
        expect(component.hasFooter()).toBe(false);
        expect(component.footerValues().size).toBe(0);
    });

    it('should detect floating filters when enableFloatingFilters and columns have enableFiltering', () => {
        fixture.componentRef.setInput('enableFloatingFilters', true);
        fixture.componentRef.setInput('columns', [
            { accessorKey: 'id', header: 'ID' },
            { accessorKey: 'name', header: 'Name', enableFiltering: true },
            { accessorKey: 'role', header: 'Role' },
        ]);
        fixture.detectChanges();

        expect(component.hasAnyFloatingFilter()).toBe(true);
    });

    it('renders the floating filter row only while enableFloatingFilters is on', () => {
        fixture.componentRef.setInput('columns', [
            { accessorKey: 'id', header: 'ID' },
            { accessorKey: 'name', header: 'Name', enableFiltering: true },
            { accessorKey: 'role', header: 'Role' },
        ]);
        const host: HTMLElement = fixture.nativeElement;
        const headerRows = () => host.querySelectorAll('[data-slot="table-header"] [data-slot="table-row"]').length;
        const floatingNameInput = () => host.querySelector('[data-slot="table-header"] input[placeholder="Name"]');

        fixture.componentRef.setInput('enableFloatingFilters', false);
        fixture.detectChanges();
        expect(headerRows()).toBe(1);
        expect(floatingNameInput()).toBeNull();

        fixture.componentRef.setInput('enableFloatingFilters', true);
        fixture.detectChanges();
        expect(headerRows()).toBe(2);
        expect(floatingNameInput()).not.toBeNull();
    });

    it('hasFloatingFilter resolves per-column: explicit override, special columns, custom component/template, enableFiltering', () => {
        const explicitOff: ColumnDef<TestData> = { accessorKey: 'name', header: 'Name', floatingFilter: false, enableFiltering: true };
        expect(component.hasFloatingFilter(explicitOff)).toBe(false);

        const selection: ColumnDef<TestData> = { accessorKey: '_selection', header: '' };
        expect(component.hasFloatingFilter(selection)).toBe(false);

        const withComponent: ColumnDef<TestData> = { accessorKey: 'name', header: 'Name', floatingFilterComponent: {} as never };
        expect(component.hasFloatingFilter(withComponent)).toBe(true);

        const withTemplate: ColumnDef<TestData> = { accessorKey: 'name', header: 'Name', floatingFilterTemplate: {} as never };
        expect(component.hasFloatingFilter(withTemplate)).toBe(true);

        const filterable: ColumnDef<TestData> = { accessorKey: 'name', header: 'Name', enableFiltering: true };
        expect(component.hasFloatingFilter(filterable)).toBe(true);

        const plain: ColumnDef<TestData> = { accessorKey: 'name', header: 'Name' };
        expect(component.hasFloatingFilter(plain)).toBe(false);
    });

    it('getFloatingFilterChange returns a setter that updates the column filter', () => {
        const col: ColumnDef<TestData> = { accessorKey: 'name', header: 'Name', enableFiltering: true };
        const setter = component.getFloatingFilterChange(col);
        setter('alice');
        expect(component.columnFilters()['name']).toBe('alice');
    });

    it('hasColumnFilters/hasFlexibleColumns reflect the column configuration', () => {
        fixture.componentRef.setInput('columns', [
            { accessorKey: 'id', header: 'ID' },
            { accessorKey: 'name', header: 'Name', enableFiltering: true },
        ]);
        fixture.detectChanges();
        expect(component.hasColumnFilters()).toBe(true);
        expect(component.hasFlexibleColumns()).toBe(true);

        fixture.componentRef.setInput('columns', [{ accessorKey: 'id', header: 'ID', width: '100px' }]);
        fixture.detectChanges();
        expect(component.hasColumnFilters()).toBe(false);
        expect(component.hasFlexibleColumns()).toBe(false);
    });

    it('should detect full-width rows', () => {
        fixture.componentRef.setInput('fullWidthRow', (row: TestData) => row.role === 'Admin');
        fixture.detectChanges();

        expect(component.isFullWidthRow(TEST_DATA[0])).toBe(true);
        expect(component.isFullWidthRow(TEST_DATA[1])).toBe(false);
    });

    it('should disable rows via isRowDisabled function', () => {
        fixture.componentRef.setInput('isRowDisabled', (row: TestData) => row.role === 'Admin');
        fixture.detectChanges();

        expect(component.isDisabled(TEST_DATA[0])).toBe(true);
        expect(component.isDisabled(TEST_DATA[1])).toBe(false);
        expect(component.isDisabled(TEST_DATA[3])).toBe(true);
    });

    it('should disable rows via disabledRowIds', () => {
        fixture.componentRef.setInput('disabledRowIds', ['2', '3']);
        fixture.detectChanges();

        expect(component.isDisabled(TEST_DATA[0])).toBe(false);
        expect(component.isDisabled(TEST_DATA[1])).toBe(true);
        expect(component.isDisabled(TEST_DATA[2])).toBe(true);
    });

    it('should disable rows via disabledRowIds Set', () => {
        fixture.componentRef.setInput('disabledRowIds', new Set(['1']));
        fixture.detectChanges();

        expect(component.isDisabled(TEST_DATA[0])).toBe(true);
        expect(component.isDisabled(TEST_DATA[1])).toBe(false);
    });

    it('should prevent selection of disabled rows via toggleRow', () => {
        fixture.componentRef.setInput('enableRowSelection', true);
        fixture.componentRef.setInput('isRowDisabled', (row: TestData) => row.id === '1');
        fixture.detectChanges();

        component.toggleRow(TEST_DATA[0]);
        expect(component.isRowSelected(TEST_DATA[0])).toBe(false);

        component.toggleRow(TEST_DATA[1]);
        expect(component.isRowSelected(TEST_DATA[1])).toBe(true);
    });

    it('should skip disabled rows in toggleAll', () => {
        fixture.componentRef.setInput('enableRowSelection', true);
        fixture.componentRef.setInput('isRowDisabled', (row: TestData) => row.id === '2');
        fixture.detectChanges();

        component.toggleAll();
        expect(component.isRowSelected(TEST_DATA[0])).toBe(true);
        expect(component.isRowSelected(TEST_DATA[1])).toBe(false);
        expect(component.isRowSelected(TEST_DATA[2])).toBe(true);
    });

    it('should skip disabled rows in toggleAll when disabled via disabledRowIds (not just isRowDisabled)', () => {
        fixture.componentRef.setInput('enableRowSelection', true);
        fixture.componentRef.setInput('disabledRowIds', ['2']);
        fixture.detectChanges();

        component.toggleAll();
        expect(component.isRowSelected(TEST_DATA[0])).toBe(true);
        expect(component.isRowSelected(TEST_DATA[1])).toBe(false);
        expect(component.isRowSelected(TEST_DATA[2])).toBe(true);
    });

    it('isAllSelected is false when every selectable row is disabled', () => {
        fixture.componentRef.setInput('enableRowSelection', true);
        fixture.componentRef.setInput('disabledRowIds', TEST_DATA.map((r) => r.id));
        fixture.detectChanges();

        expect(component.isAllSelected()).toBe(false);
    });

    it('should skip disabled rows during keyboard navigation', () => {
        fixture.componentRef.setInput('isRowDisabled', (row: TestData) => row.id === '2');
        fixture.detectChanges();

        component.focusedCell.set({ rowIndex: 0, columnKey: 'id' });
        const downEvent = new KeyboardEvent('keydown', { key: 'ArrowDown' });
        component.onTableKeydown(downEvent);
        expect(component.focusedCell()?.rowIndex).toBe(2);
    });

    it('dropping a row on the upper half of another row moves it just above that row', () => {
        const reorderSpy = vi.fn();
        fixture.componentRef.setInput('enableRowDrag', true);
        fixture.detectChanges();
        component.rowReorder.subscribe(reorderSpy);

        const dataTransfer = { effectAllowed: '', dropEffect: '', setData: vi.fn() };
        const noop = () => undefined;
        component.onRowDragStart({ dataTransfer } as unknown as DragEvent, TEST_DATA[0]);
        component.onRowDragOver({
            dataTransfer,
            clientY: 125,
            currentTarget: { getBoundingClientRect: () => ({ top: 120, height: 40 }) },
            preventDefault: noop,
            stopPropagation: noop,
        } as unknown as DragEvent, 3);
        component.onRowDrop({ preventDefault: noop, stopPropagation: noop } as unknown as DragEvent);

        expect(reorderSpy).toHaveBeenCalledWith(expect.objectContaining({
            row: TEST_DATA[0],
            targetRow: TEST_DATA[3],
            position: 'above',
            fromIndex: 0,
            toIndex: 2,
        }));
        expect(component.data().map((r) => r.name)).toEqual(['Bob', 'Charlie', 'Alice', 'David', 'Eve']);
    });

    it('should prevent dragging disabled rows', () => {
        fixture.componentRef.setInput('enableRowDrag', true);
        fixture.componentRef.setInput('isRowDisabled', (row: TestData) => row.id === '1');
        fixture.detectChanges();

        const event = { dataTransfer: { effectAllowed: '', setData: vi.fn() } } as any;
        component.onRowDragStart(event, TEST_DATA[0]);
        expect(component.draggedRowId()).toBeNull();

        component.onRowDragStart(event, TEST_DATA[1]);
        expect(component.draggedRowId()).toBe('2');
    });

    function cellEl(rowIndex: number, columnKey: string): HTMLElement {
        return fixture.debugElement.query(
            By.css(`[data-row-index="${rowIndex}"] [data-column="${columnKey}"]`),
        ).nativeElement as HTMLElement;
    }

    it('extends the cell range on shift + mousedown from the focused anchor', () => {
        fixture.componentRef.setInput('enableCellRangeSelection', true);
        fixture.detectChanges();
        component.focusedCell.set({ rowIndex: 0, columnKey: 'id' });

        cellEl(2, 'role').dispatchEvent(
            new MouseEvent('mousedown', { bubbles: true, button: 0, shiftKey: true }),
        );

        expect(component.cellRange()).toEqual({ startRow: 0, startCol: 'id', endRow: 2, endCol: 'role' });
        globalThis.dispatchEvent(new MouseEvent('mouseup'));
    });

    it('selects a range by click-dragging without shift', () => {
        fixture.componentRef.setInput('enableCellRangeSelection', true);
        fixture.detectChanges();

        const targetCell = cellEl(2, 'name');
        const doc = document as Document & { elementFromPoint?: (x: number, y: number) => Element | null };
        doc.elementFromPoint = () => targetCell;

        cellEl(0, 'id').dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
        const target = targetCell.getBoundingClientRect();
        globalThis.dispatchEvent(
            new MouseEvent('mousemove', { clientX: target.left + target.width / 2, clientY: target.top + target.height / 2 }),
        );

        expect(component.cellRange()).toEqual({ startRow: 0, startCol: 'id', endRow: 2, endCol: 'name' });
        globalThis.dispatchEvent(new MouseEvent('mouseup'));
    });

    it('onTableMouseDown ignores non-left clicks, disabled range selection, active edits, and interactive-element targets', () => {
        fixture.componentRef.setInput('enableCellRangeSelection', true);
        fixture.detectChanges();

        // Non-left button
        component.onTableMouseDown({ button: 1, target: cellEl(0, 'id') } as unknown as MouseEvent);
        expect(component.cellRange()).toBeNull();

        // Range selection disabled
        fixture.componentRef.setInput('enableCellRangeSelection', false);
        fixture.detectChanges();
        component.onTableMouseDown({ button: 0, target: cellEl(0, 'id') } as unknown as MouseEvent);
        expect(component.cellRange()).toBeNull();
        fixture.componentRef.setInput('enableCellRangeSelection', true);
        fixture.detectChanges();

        // Actively editing a cell
        component.editingCell.set({ rowIndex: 0, columnKey: 'id' });
        component.onTableMouseDown({ button: 0, target: cellEl(0, 'id') } as unknown as MouseEvent);
        expect(component.cellRange()).toBeNull();
        component.editingCell.set(null);

        // Click lands on an interactive element inside the cell
        const button = document.createElement('button');
        cellEl(0, 'id').append(button);
        component.onTableMouseDown({ button: 0, target: button } as unknown as MouseEvent);
        expect(component.cellRange()).toBeNull();
        button.remove();

        // Click lands outside any recognizable cell
        component.onTableMouseDown({ button: 0, target: document.createElement('div') } as unknown as MouseEvent);
        expect(component.cellRange()).toBeNull();
    });

    it('drives a touch-based range drag from the held finger, not one already resting', () => {
        fixture.componentRef.setInput('enableCellRangeSelection', true);
        fixture.detectChanges();

        const targetCell = cellEl(2, 'name');
        const startCell = cellEl(0, 'id');
        const doc = document as Document & { elementFromPoint?: (x: number, y: number) => Element | null };
        doc.elementFromPoint = (x: number) => (x === 10 ? startCell : targetCell);

        const resting = { identifier: 1, clientX: 5, clientY: 500 };
        const finger = (clientX: number) => ({ identifier: 7, clientX, clientY: 10 });
        const touch = (type: string, touches: object[], changedTouches: object[]): Event =>
            Object.assign(new Event(type, { bubbles: true, cancelable: true }), { touches, changedTouches });

        vi.useFakeTimers();
        try {
            component.scrollContainerRef()!.nativeElement.dispatchEvent(touch('touchstart', [finger(10)], [finger(10)]));
            vi.advanceTimersByTime(500);
        } finally {
            vi.useRealTimers();
        }
        globalThis.dispatchEvent(touch('touchend', [finger(10)], [resting]));
        globalThis.dispatchEvent(touch('touchmove', [resting, finger(40)], [finger(40)]));

        expect(component.cellRange()).toEqual({ startRow: 0, startCol: 'id', endRow: 2, endCol: 'name' });
        globalThis.dispatchEvent(touch('touchend', [], [finger(40)]));
    });

    it.each([
        { rows: 'unchanged', kept: undefined, endRow: 1 },
        { rows: 'cut to one meanwhile', kept: 1, endRow: 0 },
    ])('a cancelled touch range drag puts the previous selection and focus back, rows $rows', ({ kept, endRow }) => {
        fixture.componentRef.setInput('enableCellRangeSelection', true);
        fixture.detectChanges();
        const doc = document as Document & { elementFromPoint?: (x: number, y: number) => Element | null };
        // The press lands on an unselected cell: a hold on a selected one starts no drag.
        doc.elementFromPoint = (x: number) => (x === 10 ? cellEl(1, 'name') : cellEl(2, 'name'));
        const range = { startRow: 0, startCol: 'id', endRow: 1, endCol: 'id' };
        component.focusedCell.set({ rowIndex: 0, columnKey: 'id' });
        component.cellRange.set(range);
        const finger = (clientX: number) => ({ identifier: 7, clientX, clientY: 10 });
        const touch = (type: string, touches: object[], changedTouches: object[]): Event =>
            Object.assign(new Event(type, { bubbles: true, cancelable: true }), { touches, changedTouches });

        vi.useFakeTimers();
        try {
            component.scrollContainerRef()!.nativeElement.dispatchEvent(touch('touchstart', [finger(10)], [finger(10)]));
            vi.advanceTimersByTime(500);
        } finally {
            vi.useRealTimers();
        }
        globalThis.dispatchEvent(touch('touchmove', [finger(40)], [finger(40)]));
        expect(component.cellRange()).toEqual({ startRow: 1, startCol: 'name', endRow: 2, endCol: 'name' });
        if (kept !== undefined) {
            fixture.componentRef.setInput('data', component.data().slice(0, kept));
            fixture.detectChanges();
        }
        globalThis.dispatchEvent(touch('touchcancel', [], [finger(40)]));

        expect(component.cellRange()).toEqual({ ...range, endRow });
        expect(component.focusedCell()).toEqual({ rowIndex: 0, columnKey: 'id' });
    });

    it('starts a range drag on long-press when cell range selection is enabled', () => {
        fixture.componentRef.setInput('enableCellRangeSelection', true);
        fixture.detectChanges();

        const targetCell = cellEl(1, 'name');
        const doc = document as Document & { elementFromPoint?: (x: number, y: number) => Element | null };
        doc.elementFromPoint = () => targetCell;

        const container = component.scrollContainerRef()!.nativeElement;
        vi.useFakeTimers();
        try {
            const touchStart = Object.assign(new Event('touchstart', { bubbles: true, cancelable: true }), {
                touches: [{ clientX: 10, clientY: 10 }],
            }) as unknown as TouchEvent;
            container.dispatchEvent(touchStart);
            vi.advanceTimersByTime(500);
        } finally {
            vi.useRealTimers();
        }

        expect(component.cellRange()).toEqual({ startRow: 1, startCol: 'name', endRow: 1, endCol: 'name' });
    });

    // A hold on a selected cell is how a touch user reaches the selection's context menu (the menu's
    // directive reads the selection at touchstart); restarting the range there would erase what the menu is about.
    it('keeps the selection when a long-press lands on a selected cell, and starts a new range anywhere else', () => {
        fixture.componentRef.setInput('enableCellRangeSelection', true);
        fixture.detectChanges();
        const doc = document as Document & { elementFromPoint?: (x: number, y: number) => Element | null };
        const container = component.scrollContainerRef()!.nativeElement;
        const hold = (cell: HTMLElement): void => {
            doc.elementFromPoint = () => cell;
            const touchStart = Object.assign(new Event('touchstart', { bubbles: true, cancelable: true }), {
                touches: [{ clientX: 10, clientY: 10 }],
            }) as unknown as TouchEvent;
            vi.useFakeTimers();
            try {
                container.dispatchEvent(touchStart);
                vi.advanceTimersByTime(500);
            } finally {
                vi.useRealTimers();
            }
        };
        const liftFinger = (): void => {
            globalThis.dispatchEvent(new Event('touchend'));
        };

        // Inside a multi-cell range.
        const range = { startRow: 0, startCol: 'id', endRow: 1, endCol: 'id' };
        component.cellRange.set(range);
        hold(cellEl(1, 'id'));
        liftFinger();
        expect(component.cellRange()).toEqual(range);

        // Outside that live range: a new range replaces it, as it always did.
        hold(cellEl(2, 'name'));
        expect(component.cellRange()).toEqual({ startRow: 2, startCol: 'name', endRow: 2, endCol: 'name' });
        liftFinger();

        // The focused cell with no range: a lone hold leaves exactly this, since a 1x1 range collapses to a focus.
        component.cellRange.set(null);
        component.focusedCell.set({ rowIndex: 1, columnKey: 'name' });
        hold(cellEl(1, 'name'));
        expect(component.cellRange()).toBeNull();
        liftFinger();

        // Anywhere else a range starts, as it always did.
        hold(cellEl(2, 'name'));
        expect(component.cellRange()).toEqual({ startRow: 2, startCol: 'name', endRow: 2, endCol: 'name' });
        liftFinger();
    });

    it('long-press is a no-op while range selection is disabled, while editing a cell, or when no cell is under the touch point', () => {
        const container = component.scrollContainerRef()!.nativeElement;
        const doc = document as Document & { elementFromPoint?: (x: number, y: number) => Element | null };
        // A real cell under the finger, so only the guard under test can stop the range.
        doc.elementFromPoint = () => cellEl(1, 'name');
        const touchStart = Object.assign(new Event('touchstart', { bubbles: true, cancelable: true }), {
            touches: [{ clientX: 10, clientY: 10 }],
        }) as unknown as TouchEvent;

        vi.useFakeTimers();
        try {
            container.dispatchEvent(touchStart);
            vi.advanceTimersByTime(500);
            expect(component.cellRange()).toBeNull();

            fixture.componentRef.setInput('enableCellRangeSelection', true);
            fixture.detectChanges();

            component.editingCell.set({ rowIndex: 0, columnKey: 'id' });
            container.dispatchEvent(touchStart);
            vi.advanceTimersByTime(500);
            expect(component.cellRange()).toBeNull();
            component.editingCell.set(null);

            doc.elementFromPoint = () => null;
            container.dispatchEvent(touchStart);
            vi.advanceTimersByTime(500);
            expect(component.cellRange()).toBeNull();
        } finally {
            vi.useRealTimers();
        }
    });

    it('keeps the anchor-only range while a range drag moves over no cell', () => {
        fixture.componentRef.setInput('enableCellRangeSelection', true);
        fixture.detectChanges();
        const doc = document as Document & { elementFromPoint?: (x: number, y: number) => Element | null };
        doc.elementFromPoint = () => null;

        cellEl(1, 'name').dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
        globalThis.dispatchEvent(new MouseEvent('mousemove', { clientX: 5000, clientY: 5000 }));

        expect(component.cellRange()).toEqual({ startRow: 1, startCol: 'name', endRow: 1, endCol: 'name' });
        globalThis.dispatchEvent(new MouseEvent('mouseup'));
    });

    it('starts no range from a mousedown that is not on a data cell', () => {
        fixture.componentRef.setInput('enableCellRangeSelection', true);
        fixture.componentRef.setInput('enableRowSelection', true);
        fixture.detectChanges();
        const host: HTMLElement = fixture.nativeElement;
        const mouseDownOn = (target: EventTarget | null) =>
            component.onTableMouseDown({ button: 0, shiftKey: false, target, preventDefault: () => undefined } as unknown as MouseEvent);

        const badIndexRow = document.createElement('div');
        badIndexRow.dataset['rowIndex'] = 'not-a-number';
        const badIndexCell = document.createElement('div');
        badIndexCell.dataset['column'] = 'id';
        badIndexRow.append(badIndexCell);

        const targets: (EventTarget | null)[] = [
            null,
            host.querySelector('[data-slot="table-head"][data-column-id="name"]'),
            host.querySelector('[data-row-index="0"]'),
            badIndexCell,
            host.querySelector('[data-row-index="0"] [data-column="_selection"]'),
        ];
        expect(targets.slice(1).every((t) => t !== null)).toBe(true);
        for (const target of targets) {
            mouseDownOn(target);
            expect(component.cellRange()).toBeNull();
            expect(component.focusedCell()).toBeNull();
        }
    });

    it('collapses a no-drag click to a plain focus (no range)', () => {
        fixture.componentRef.setInput('enableCellRangeSelection', true);
        fixture.detectChanges();

        cellEl(1, 'name').dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
        globalThis.dispatchEvent(new MouseEvent('mouseup'));

        expect(component.cellRange()).toBeNull();
        expect(component.focusedCell()).toEqual({ rowIndex: 1, columnKey: 'name' });
    });

    it('styles the active cell and range cells distinctly', () => {
        component.focusedCell.set({ rowIndex: 1, columnKey: 'name' });
        component.cellRange.set({ startRow: 1, startCol: 'name', endRow: 2, endCol: 'role' });
        expect(component.getCellClass({ accessorKey: 'name', _width: 'auto' } as any, 1)).toContain('ring-primary');
        expect(component.getCellClass({ accessorKey: 'role', _width: 'auto' } as any, 2)).toContain('bg-primary/15');
    });

    it('disables native text selection while range selection is enabled', () => {
        fixture.componentRef.setInput('enableCellRangeSelection', true);
        fixture.detectChanges();
        const container = fixture.debugElement.query(By.css('[tabindex="0"].overflow-auto')).nativeElement as HTMLElement;
        expect(container.classList.contains('select-none')).toBe(true);
    });

    it('should detect cells in range', () => {
        fixture.componentRef.setInput('enableCellRangeSelection', true);
        fixture.detectChanges();

        component.cellRange.set({ startRow: 0, startCol: 'id', endRow: 2, endCol: 'name' });
        expect(component.isCellInRange(1, 'id')).toBe(true);
        expect(component.isCellInRange(1, 'name')).toBe(true);
        expect(component.isCellInRange(1, 'role')).toBe(false);
        expect(component.isCellInRange(3, 'id')).toBe(false);
    });

    it('should clear cell range on Escape', () => {
        fixture.componentRef.setInput('enableCellRangeSelection', true);
        fixture.detectChanges();

        component.cellRange.set({ startRow: 0, startCol: 'id', endRow: 2, endCol: 'name' });
        const escEvent = new KeyboardEvent('keydown', { key: 'Escape' });
        component.onTableKeydown(escEvent);
        expect(component.cellRange()).toBeNull();
    });

    it('should auto-detect footer when columns have aggregateFn', () => {
        fixture.componentRef.setInput('columns', [
            { accessorKey: 'id', header: 'ID', aggregateFn: 'count' },
            { accessorKey: 'name', header: 'Name' },
            { accessorKey: 'role', header: 'Role' },
        ]);
        fixture.detectChanges();

        expect(component.hasFooter()).toBe(true);
        expect(component.footerValues().get('id')).toBe('5');
    });

    it('offers the custom pageSizeOptions in the rendered page-size selector', () => {
        fixture.componentRef.setInput('pageSizeOptions', [25, 50, 100]);
        fixture.detectChanges();

        const host: HTMLElement = fixture.nativeElement;
        host.querySelector<HTMLElement>('[data-slot="select-trigger"]')!.click();
        fixture.detectChanges();

        const offered = [...host.querySelectorAll('[data-slot="select-item"]')].map((item) => item.textContent?.trim());
        expect(offered).toEqual(['25', '50', '100']);
    });

    it('renders no page-size selector when showPageSizeSelector is false', () => {
        const host: HTMLElement = fixture.nativeElement;
        expect(host.querySelector('[data-slot="select-trigger"]')).not.toBeNull();

        fixture.componentRef.setInput('showPageSizeSelector', false);
        fixture.detectChanges();

        expect(host.querySelector('[data-slot="select-trigger"]')).toBeNull();
    });

    describe('Column Resizing', () => {
        it('should not show resize handles when enableColumnResize is false', () => {
            fixture.componentRef.setInput('enableColumnResize', false);
            fixture.detectChanges();

            const resizeHandles = fixture.debugElement.queryAll(By.css('[role="separator"]'));
            expect(resizeHandles).toHaveLength(0);
        });

        it('should compute right pin offsets for pinned columns', () => {
            const pinnedCols: ColumnDef<TestData>[] = [
                { accessorKey: 'id', header: 'ID', pin: 'right', width: '80px' },
                { accessorKey: 'name', header: 'Name', pin: 'right', width: '120px' },
                { accessorKey: 'role', header: 'Role', width: '150px' },
            ];
            fixture.componentRef.setInput('columns', pinnedCols);
            fixture.detectChanges();

            const cols = component.enhancedColumns();
            const idCol = cols.find(col => col.accessorKey === 'id');
            const nameCol = cols.find(col => col.accessorKey === 'name');
            expect(nameCol?._stickyRight).toBe(0);
            expect(idCol?._stickyRight).toBe(120);
        });

        it('should prepend expander column when row expansion is enabled', () => {
            fixture.componentRef.setInput('enableRowExpansion', true);
            fixture.detectChanges();

            const firstColumn = component.enhancedColumns()[0];
            expect(firstColumn.accessorKey).toBe('_expander');
        });

        it('should move columns using moveColumn API', () => {
            component.moveColumn('role', 0);
            fixture.detectChanges();

            const keys = component.enhancedColumns().map(col => String(col.accessorKey));
            expect(keys[0]).toBe('role');
        });

        it('is a no-op when moveColumn is called with an unknown column key', () => {
            const before = component.columnOrder();
            component.moveColumn('does-not-exist', 0);
            expect(component.columnOrder()).toEqual(before);
        });
    });

    describe('Model initial state via setInput', () => {
        it('should accept initial columnFilters and reflect in filteredData', () => {
            fixture.componentRef.setInput('columns', [
                { accessorKey: 'id', header: 'ID' },
                { accessorKey: 'name', header: 'Name' },
                { accessorKey: 'role', header: 'Role', enableFiltering: true },
            ]);
            fixture.componentRef.setInput('columnFilters', { role: 'Admin' });
            fixture.detectChanges();

            expect(component.filteredData()).toHaveLength(2);
            expect(component.filteredData().every(row => row.role === 'Admin')).toBe(true);
        });

        it('should accept initial columnWidths and reflect in enhancedColumns', () => {
            fixture.componentRef.setInput('columnWidths', { name: '300px' });
            fixture.detectChanges();

            const nameCol = component.enhancedColumns().find(col => col.accessorKey === 'name');
            expect(nameCol?._width).toBe('300px');
        });
    });

    describe('Row Selection API', () => {
        beforeEach(() => {
            fixture.componentRef.setInput('enableRowSelection', true);
            fixture.detectChanges();
        });

        it('should return correct T[] from selectedRows computed', () => {
            component.rowSelection.set({ '1': true, '3': true });
            fixture.detectChanges();

            const selected = component.selectedRows();
            expect(selected).toHaveLength(2);
            expect(selected.map(r => r.name)).toEqual(['Alice', 'Charlie']);
        });

        it('should select rows via selectRows()', () => {
            component.selectRows([TEST_DATA[0], TEST_DATA[2]]);
            fixture.detectChanges();

            expect(component.isRowSelected(TEST_DATA[0])).toBe(true);
            expect(component.isRowSelected(TEST_DATA[2])).toBe(true);
            expect(component.isRowSelected(TEST_DATA[1])).toBe(false);
        });

        it('should deselect rows via unselectRows()', () => {
            component.selectRows(TEST_DATA);
            fixture.detectChanges();

            component.unselectRows([TEST_DATA[1], TEST_DATA[3]]);
            fixture.detectChanges();

            expect(component.isRowSelected(TEST_DATA[0])).toBe(true);
            expect(component.isRowSelected(TEST_DATA[1])).toBe(false);
            expect(component.isRowSelected(TEST_DATA[3])).toBe(false);
            expect(component.selectedRows()).toHaveLength(3);
        });

        it('should clear all selection via clearSelection()', () => {
            component.selectRows(TEST_DATA);
            fixture.detectChanges();

            component.clearSelection();
            fixture.detectChanges();

            expect(component.selectedRows()).toHaveLength(0);
            expect(component.isAllSelected()).toBe(false);
        });

        it('should select all visible rows via selectAll()', () => {
            component.selectAll();
            fixture.detectChanges();

            expect(component.isAllSelected()).toBe(true);
            expect(component.selectedRows()).toHaveLength(TEST_DATA.length);
        });
    });

    describe('Expand All / Collapse All', () => {
        beforeEach(() => {
            fixture.componentRef.setInput('enableRowExpansion', true);
            fixture.detectChanges();
        });

        it('default getRowId never throws for id-less rows: content for plain rows, a stable identity for circular or BigInt ones', () => {
            // The default accepts any row shape; the component is typed to this fixture's rows.
            const getId = component.getRowId() as unknown as (row: unknown) => string;
            expect(getId({ id: 7 })).toBe('7');
            expect(getId({ name: 'a' })).toBe('{"name":"a"}');
            expect(getId({ big: 10n })).toBe('{"big":"10"}');
            const loop: Record<string, unknown> = { name: 'loop' };
            loop['self'] = loop;
            const other: Record<string, unknown> = { name: 'loop' };
            other['self'] = other;
            expect(getId(loop)).toBe(getId(loop));
            expect(getId(loop)).not.toBe(getId(other));
        });

        it('should return false from isAllExpanded when there are no rows at all', () => {
            fixture.componentRef.setInput('data', []);
            fixture.detectChanges();
            expect(component.isAllExpanded()).toBe(false);
        });

        it('should return true from isExpansionIndeterminate when some rows are expanded', () => {
            const getId = component.getRowId();
            component.expandedRows.set({ [getId(TEST_DATA[0])]: true });
            fixture.detectChanges();

            expect(component.isExpansionIndeterminate()).toBe(true);
            expect(component.isAllExpanded()).toBe(false);
        });

        it('should collapse all filtered rows via toggleAllExpanded when all are expanded', () => {
            component.toggleAllExpanded(); // expand all
            fixture.detectChanges();
            expect(component.isAllExpanded()).toBe(true);
            TEST_DATA.forEach(row => {
                expect(component.isRowExpanded(row)).toBe(true);
            });

            component.toggleAllExpanded(); // collapse all
            fixture.detectChanges();
            expect(component.isAllExpanded()).toBe(false);
            TEST_DATA.forEach(row => {
                expect(component.isRowExpanded(row)).toBe(false);
            });
        });

        it('should only affect filtered rows when a filter is active', () => {
            component.onFilterChange('Admin'); // Alice + David
            fixture.detectChanges();

            component.toggleAllExpanded();
            fixture.detectChanges();

            expect(component.isAllExpanded()).toBe(true);
            expect(component.isRowExpanded(TEST_DATA[0])).toBe(true); // Alice (Admin)
            expect(component.isRowExpanded(TEST_DATA[3])).toBe(true); // David (Admin)
            expect(component.isRowExpanded(TEST_DATA[1])).toBe(false); // Bob (not in filter)
        });
    });

    describe('getFilterOutputs and column filter integration', () => {
        it('should wire filterChange output to onColumnFilterChange', () => {
            const col: ColumnDef<TestData> = {
                accessorKey: 'role',
                header: 'Role',
                enableFiltering: true,
            };

            const outputs = component.getFilterOutputs(col);
            expect(outputs['filterChange']).toBeDefined();

            outputs['filterChange']('Admin');
            fixture.detectChanges();

            expect(component.columnFilters()).toEqual({ role: 'Admin' });
        });

        it('should apply custom filterFn for column filters during local filtering', () => {
            const columns: ColumnDef<TestData>[] = [
                { accessorKey: 'id', header: 'ID' },
                { accessorKey: 'name', header: 'Name' },
                {
                    accessorKey: 'role',
                    header: 'Role',
                    enableFiltering: true,
                    filterFn: (row: TestData, filterValue: unknown): boolean => {
                        const roles = filterValue as string[];
                        return roles.includes(row.role);
                    },
                },
            ];

            fixture.componentRef.setInput('columns', columns);
            fixture.componentRef.setInput('columnFilters', { role: ['Manager'] });
            fixture.detectChanges();

            expect(component.filteredData()).toHaveLength(1);
            expect(component.filteredData()[0].name).toBe('Eve');
        });

        it('should not apply column filters locally when localFiltering is false', () => {
            const columns: ColumnDef<TestData>[] = [
                { accessorKey: 'id', header: 'ID' },
                { accessorKey: 'name', header: 'Name' },
                {
                    accessorKey: 'role',
                    header: 'Role',
                    enableFiltering: true,
                    filterFn: (row: TestData, filterValue: unknown): boolean => {
                        const roles = filterValue as string[];
                        return roles.includes(row.role);
                    },
                },
            ];

            fixture.componentRef.setInput('columns', columns);
            fixture.componentRef.setInput('localFiltering', false);
            fixture.componentRef.setInput('columnFilters', { role: ['Admin'] });
            fixture.detectChanges();

            expect(component.filteredData()).toHaveLength(TEST_DATA.length);
        });

        it('should merge custom filterComponentOutputs with filterChange', () => {
            const customHandler = vi.fn();
            const col: ColumnDef<TestData> = {
                accessorKey: 'role',
                header: 'Role',
                enableFiltering: true,
                filterComponentOutputs: { customOutput: customHandler },
            };

            const outputs = component.getFilterOutputs(col);
            expect(outputs['customOutput']).toBe(customHandler);
            expect(outputs['filterChange']).toBeDefined();
        });

        it('should reset pagination when column filter changes', () => {
            component.paginationState.set({ pageIndex: 3, pageSize: 10 });
            component.onColumnFilterChange('role', 'Admin');
            fixture.detectChanges();

            expect(component.paginationState().pageIndex).toBe(0);
        });

        it('should report active filter via isColumnFilterActive', () => {
            const col: ColumnDef<TestData> = {
                accessorKey: 'role',
                header: 'Role',
                enableFiltering: true,
            };

            expect(component.isColumnFilterActive(col)).toBe(false);

            component.onColumnFilterChange('role', 'Admin');
            fixture.detectChanges();

            expect(component.isColumnFilterActive(col)).toBe(true);
        });

        it('should report inactive filter for empty values', () => {
            const col: ColumnDef<TestData> = {
                accessorKey: 'role',
                header: 'Role',
                enableFiltering: true,
            };

            component.onColumnFilterChange('role', '');
            expect(component.isColumnFilterActive(col)).toBe(false);

            component.onColumnFilterChange('role', null);
            expect(component.isColumnFilterActive(col)).toBe(false);
        });

        it('should report inactive filter for empty DateRange', () => {
            const col: ColumnDef<TestData> = {
                accessorKey: 'role',
                header: 'Role',
                enableFiltering: true,
            };

            component.onColumnFilterChange('role', { start: null, end: null });
            expect(component.isColumnFilterActive(col)).toBe(false);

            component.onColumnFilterChange('role', { start: new Date(), end: null });
            expect(component.isColumnFilterActive(col)).toBe(true);
        });
    });

    describe('getFilterInputs', () => {
        it('should return static filterComponentInputs as-is', () => {
            const col: ColumnDef<TestData> = {
                accessorKey: 'role',
                header: 'Role',
                enableFiltering: true,
                filterComponentInputs: { placeholder: 'Filter roles...' },
            };

            const result = component.getFilterInputs(col);
            expect(result).toEqual({ placeholder: 'Filter roles...' });
        });

        it('should return empty object when filterComponentInputs is undefined', () => {
            const col: ColumnDef<TestData> = {
                accessorKey: 'role',
                header: 'Role',
                enableFiltering: true,
            };

            const result = component.getFilterInputs(col);
            expect(result).toEqual({});
        });

        it('re-evaluates a filterComponentInputs factory on every call', () => {
            let currentOptions = ['Admin'];
            const col: ColumnDef<TestData> = {
                accessorKey: 'role',
                header: 'Role',
                enableFiltering: true,
                filterComponentInputs: () => ({ options: currentOptions }),
            };

            expect(component.getFilterInputs(col)).toEqual({ options: ['Admin'] });

            currentOptions = ['Admin', 'User', 'Manager'];
            expect(component.getFilterInputs(col)).toEqual({ options: ['Admin', 'User', 'Manager'] });
        });
    });
});

interface TreeData {
    id: string;
    name: string;
    role: string;
    children?: TreeData[];
}

const TREE_DATA: TreeData[] = [
    {
        id: '1', name: 'Engineering', role: 'Department',
        children: [
            {
                id: '1-1', name: 'Frontend', role: 'Team',
                children: [
                    { id: '1-1-1', name: 'Alice', role: 'Developer' },
                    { id: '1-1-2', name: 'Bob', role: 'Developer' },
                ],
            },
            {
                id: '1-2', name: 'Backend', role: 'Team',
                children: [
                    { id: '1-2-1', name: 'Charlie', role: 'Developer' },
                ],
            },
        ],
    },
    {
        id: '2', name: 'Marketing', role: 'Department',
        children: [
            { id: '2-1', name: 'Diana', role: 'Manager' },
        ],
    },
    { id: '3', name: 'Finance', role: 'Department' },
];

const TREE_COLUMNS: ColumnDef<TreeData>[] = [
    { accessorKey: 'id', header: 'ID' },
    { accessorKey: 'name', header: 'Name', enableSorting: true },
    { accessorKey: 'role', header: 'Role' },
];

describe('DataTableComponent - Sub-Rows (Tree Data)', () => {
    let component: DataTableComponent<TreeData>;
    let fixture: ComponentFixture<DataTableComponent<TreeData>>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [DataTableComponent],
        }).compileComponents();

        fixture = TestBed.createComponent(DataTableComponent<TreeData>);
        component = fixture.componentInstance;

        fixture.componentRef.setInput('data', TREE_DATA);
        fixture.componentRef.setInput('columns', TREE_COLUMNS);
        fixture.componentRef.setInput('enableSubRows', true);
        fixture.componentRef.setInput('showPagination', false);
        fixture.componentRef.setInput('showToolbar', false);

        fixture.detectChanges();
    });

    describe('Tree Flattening and Visibility', () => {
        it('should show only root rows when all collapsed (default)', () => {
            const rows = component.processedTreeRows();
            expect(rows).toHaveLength(3);
            expect(rows.map(r => r.row.id)).toEqual(['1', '2', '3']);
        });

        it('should show children when parent is expanded', () => {
            component.toggleSubRowExpanded(TREE_DATA[0]);
            fixture.detectChanges();

            const rows = component.processedTreeRows();
            const ids = rows.map(r => r.row.id);
            expect(ids).toContain('1-1');
            expect(ids).toContain('1-2');
            expect(ids).not.toContain('1-1-1');
        });

        it('should show grandchildren when both parent and child expanded', () => {
            component.expandSubRow(TREE_DATA[0]);
            component.expandSubRow(TREE_DATA[0].children![0]);
            fixture.detectChanges();

            const rows = component.processedTreeRows();
            const ids = rows.map(r => r.row.id);
            expect(ids).toContain('1-1-1');
            expect(ids).toContain('1-1-2');
        });

        it('should set correct depth on flattened rows', () => {
            component.expandSubRow(TREE_DATA[0]);
            component.expandSubRow(TREE_DATA[0].children![0]);
            fixture.detectChanges();

            const rows = component.processedTreeRows();
            const alice = rows.find(r => r.row.id === '1-1-1')!;
            expect(alice.depth).toBe(2);

            const frontend = rows.find(r => r.row.id === '1-1')!;
            expect(frontend.depth).toBe(1);

            const engineering = rows.find(r => r.row.id === '1')!;
            expect(engineering.depth).toBe(0);
        });

        it('should mark leaf rows correctly', () => {
            component.expandSubRow(TREE_DATA[0]);
            component.expandSubRow(TREE_DATA[0].children![0]);
            fixture.detectChanges();

            const rows = component.processedTreeRows();
            const alice = rows.find(r => r.row.id === '1-1-1')!;
            expect(alice.isLeaf).toBe(true);

            const frontend = rows.find(r => r.row.id === '1-1')!;
            expect(frontend.isLeaf).toBe(false);

            const finance = rows.find(r => r.row.id === '3')!;
            expect(finance.isLeaf).toBe(true);
        });

        it('should collapse children when parent is collapsed', () => {
            component.expandSubRow(TREE_DATA[0]);
            component.expandSubRow(TREE_DATA[0].children![0]);
            fixture.detectChanges();

            let rows = component.processedTreeRows();
            expect(rows.map(r => r.row.id)).toContain('1-1-1');

            component.collapseSubRow(TREE_DATA[0]);
            fixture.detectChanges();

            rows = component.processedTreeRows();
            expect(rows.map(r => r.row.id)).not.toContain('1-1');
            expect(rows.map(r => r.row.id)).not.toContain('1-1-1');
        });

        it('collapseSubRow pins the node closed against a non-zero subRowDefaultExpanded', () => {
            fixture.componentRef.setInput('subRowDefaultExpanded', -1);
            fixture.detectChanges();
            expect(component.isSubRowExpanded(TREE_DATA[0])).toBe(true);

            component.collapseSubRow(TREE_DATA[0]);
            fixture.detectChanges();

            expect(component.isSubRowExpanded(TREE_DATA[0])).toBe(false);
            expect(component.processedTreeRows().map(r => r.row.id)).not.toContain('1-1');
        });
    });

    describe('expandAllSubRows / collapseAllSubRows', () => {
        it('should expand all sub-rows', () => {
            component.expandAllSubRows(-1);
            fixture.detectChanges();

            const rows = component.processedTreeRows();
            expect(rows).toHaveLength(9);
        });

        it('collapseAllSubRows pins nodes closed against a non-zero subRowDefaultExpanded', () => {
            fixture.componentRef.setInput('subRowDefaultExpanded', -1);
            fixture.detectChanges();
            expect(component.processedTreeRows()).toHaveLength(9);

            component.collapseAllSubRows();
            fixture.detectChanges();

            expect(component.processedTreeRows()).toHaveLength(3);
            expect(component.isAllSubRowsExpanded()).toBe(false);
        });

        it('should report isAllSubRowsExpanded correctly', () => {
            expect(component.isAllSubRowsExpanded()).toBe(false);

            component.expandAllSubRows(-1);
            fixture.detectChanges();

            expect(component.isAllSubRowsExpanded()).toBe(true);
        });
    });

    describe('subRowDefaultExpanded', () => {
        it('should expand to depth 1 when subRowDefaultExpanded is 1', () => {
            fixture.componentRef.setInput('subRowDefaultExpanded', 1);
            fixture.detectChanges();

            const rows = component.processedTreeRows();
            const ids = rows.map(r => r.row.id);
            expect(ids).toContain('1-1');
            expect(ids).toContain('1-2');
            expect(ids).toContain('2-1');
            expect(ids).not.toContain('1-1-1');
        });

    });

    describe('Selection Cascade', () => {
        beforeEach(() => {
            fixture.componentRef.setInput('enableRowSelection', true);
            fixture.componentRef.setInput('subRowDefaultExpanded', -1);
            fixture.detectChanges();
        });

        it('should not cascade selection when mode is self', () => {
            fixture.componentRef.setInput('subRowSelectionMode', 'self');
            fixture.detectChanges();

            component.toggleRowWithCascade(TREE_DATA[0]);
            fixture.detectChanges();

            expect(component.isRowSelected(TREE_DATA[0])).toBe(true);
            expect(component.isRowSelected(TREE_DATA[0].children![0])).toBe(false);
        });

        it('should deselect descendants when parent is toggled off in descendants mode', () => {
            fixture.componentRef.setInput('subRowSelectionMode', 'descendants');
            fixture.detectChanges();

            component.toggleRowWithCascade(TREE_DATA[0]);
            fixture.detectChanges();
            expect(component.isRowSelected(TREE_DATA[0])).toBe(true);
            expect(component.isRowSelected(TREE_DATA[0].children![0])).toBe(true);
            expect(component.isRowSelected(TREE_DATA[0].children![0].children![0])).toBe(true);
            expect(component.isRowSelected(TREE_DATA[0].children![0].children![1])).toBe(true);
            expect(component.isRowSelected(TREE_DATA[0].children![1])).toBe(true);
            expect(component.isRowSelected(TREE_DATA[0].children![1].children![0])).toBe(true);
            expect(component.isRowSelected(TREE_DATA[1])).toBe(false);

            component.toggleRowWithCascade(TREE_DATA[0]);
            fixture.detectChanges();
            expect(component.isRowSelected(TREE_DATA[0])).toBe(false);
            expect(component.isRowSelected(TREE_DATA[0].children![0])).toBe(false);
            expect(component.isRowSelected(TREE_DATA[0].children![0].children![0])).toBe(false);
        });

        it('should show indeterminate when some descendants are selected', () => {
            fixture.componentRef.setInput('subRowSelectionMode', 'descendants');
            fixture.detectChanges();

            component.toggleRow(TREE_DATA[0].children![0].children![0]);
            fixture.detectChanges();

            expect(component.isSubRowSelectionIndeterminate(TREE_DATA[0])).toBe(true);
            expect(component.isSubRowSelectionIndeterminate(TREE_DATA[0].children![0])).toBe(true);
        });

        it('toggleRowWithCascade is a no-op on a disabled row', () => {
            fixture.componentRef.setInput('subRowSelectionMode', 'descendants');
            fixture.componentRef.setInput('isRowDisabled', (r: TreeData) => r.id === '1');
            fixture.detectChanges();

            component.toggleRowWithCascade(TREE_DATA[0]);
            fixture.detectChanges();
            expect(component.isRowSelected(TREE_DATA[0])).toBe(false);
        });

        it('cascades only to filtered-visible descendants and toggles them back off', () => {
            fixture.componentRef.setInput('subRowSelectionMode', 'filteredDescendants');
            fixture.componentRef.setInput('subRowFilterMode', 'includeParentOnChildMatch');
            fixture.detectChanges();
            component.onFilterChange('Alice');
            fixture.detectChanges();

            component.toggleRowWithCascade(TREE_DATA[0]);
            fixture.detectChanges();
            expect(component.isRowSelected(TREE_DATA[0].children![0].children![0])).toBe(true); // Alice, visible
            expect(component.isRowSelected(TREE_DATA[0].children![0].children![1])).toBe(false); // Bob, filtered out

            component.toggleRowWithCascade(TREE_DATA[0]);
            fixture.detectChanges();
            expect(component.isRowSelected(TREE_DATA[0].children![0].children![0])).toBe(false);
        });

        it('reports no indeterminate ancestors of a selected row when subRowSelectionMode is self', () => {
            fixture.componentRef.setInput('subRowSelectionMode', 'self');
            fixture.detectChanges();

            component.toggleRow(TREE_DATA[0].children![0].children![0]);
            fixture.detectChanges();

            expect(component.isRowSelected(TREE_DATA[0].children![0].children![0])).toBe(true);
            expect(component.isSubRowSelectionIndeterminate(TREE_DATA[0])).toBe(false);
            expect(component.isSubRowSelectionIndeterminate(TREE_DATA[0].children![0])).toBe(false);
        });

        it('should bubble up parent selection when all children selected', () => {
            fixture.componentRef.setInput('subRowSelectionMode', 'descendants');
            fixture.detectChanges();

            component.toggleRowWithCascade(TREE_DATA[0].children![0].children![0]);
            component.toggleRowWithCascade(TREE_DATA[0].children![0].children![1]);
            fixture.detectChanges();

            expect(component.isRowSelected(TREE_DATA[0].children![0])).toBe(true);
        });
    });

    describe('Filtering Modes', () => {
        it('should keep parent when child matches (includeParentOnChildMatch)', () => {
            fixture.componentRef.setInput('subRowFilterMode', 'includeParentOnChildMatch');
            fixture.componentRef.setInput('subRowDefaultExpanded', -1);
            fixture.detectChanges();

            component.onFilterChange('Alice');
            fixture.detectChanges();

            const rows = component.processedTreeRows();
            const ids = rows.map(r => r.row.id);
            expect(ids).toContain('1');
            expect(ids).toContain('1-1');
            expect(ids).toContain('1-1-1');
            expect(ids).not.toContain('1-1-2');
            expect(ids).not.toContain('1-2');
            expect(ids).not.toContain('2');
        });

        it('should filter parents only with excludeChildren mode', () => {
            fixture.componentRef.setInput('subRowFilterMode', 'excludeChildren');
            fixture.componentRef.setInput('subRowDefaultExpanded', -1);
            fixture.detectChanges();

            component.onFilterChange('Engineering');
            fixture.detectChanges();
            // A matching root keeps its whole subtree, although no child matches.
            expect(component.processedTreeRows().map(r => r.row.id)).toEqual(['1', '1-1', '1-1-1', '1-1-2', '1-2', '1-2-1']);

            component.onFilterChange('Alice');
            fixture.detectChanges();
            // Only roots are tested, so a matching child cannot pull its parent in.
            expect(component.processedTreeRows()).toEqual([]);
        });

        it('should include all children when parent matches (includeChildren)', () => {
            fixture.componentRef.setInput('subRowFilterMode', 'includeChildren');
            fixture.componentRef.setInput('subRowDefaultExpanded', -1);
            fixture.detectChanges();

            component.onFilterChange('Engineering');
            fixture.detectChanges();

            const rows = component.processedTreeRows();
            const ids = rows.map(r => r.row.id);
            expect(ids).toContain('1');
            expect(ids).toContain('1-1');
            expect(ids).toContain('1-2');
        });

        it('includeChildren keeps a shell of non-matching ancestors when only a descendant matches', () => {
            fixture.componentRef.setInput('subRowFilterMode', 'includeChildren');
            fixture.componentRef.setInput('subRowDefaultExpanded', -1);
            fixture.detectChanges();

            component.onFilterChange('Bob');
            fixture.detectChanges();

            const rows = component.processedTreeRows();
            const ids = rows.map(r => r.row.id);
            expect(ids).toContain('1');
            expect(ids).toContain('1-1');
            expect(ids).toContain('1-1-2');
            expect(ids).not.toContain('1-1-1');
            expect(ids).not.toContain('1-2');
        });

        it('uses a custom globalFilterFn when filtering tree data', () => {
            fixture.componentRef.setInput('globalFilterFn', (row: TreeData, filter: string) => row.role.toLowerCase() === filter);
            fixture.componentRef.setInput('subRowDefaultExpanded', -1);
            fixture.detectChanges();

            component.onFilterChange('manager');
            fixture.detectChanges();

            const rows = component.processedTreeRows();
            expect(rows.map((r) => r.row.id)).toContain('2-1');
        });

        it('skips empty column filters and columns without enableFiltering, and excludes rows that fail the default substring match', () => {
            fixture.componentRef.setInput('columns', [
                { accessorKey: 'id', header: 'ID' },
                { accessorKey: 'name', header: 'Name', enableFiltering: true },
                { accessorKey: 'role', header: 'Role' },
            ] as ColumnDef<TreeData>[]);
            fixture.componentRef.setInput('subRowDefaultExpanded', -1);
            fixture.detectChanges();

            component.onColumnFilterChange('role', ''); // empty -> skipped
            component.onColumnFilterChange('id', 'zzz'); // no enableFiltering -> skipped
            component.onColumnFilterChange('name', 'ali'); // substring match on Alice only
            fixture.detectChanges();

            const rows = component.processedTreeRows();
            expect(rows.map((r) => r.row.id)).toContain('1-1-1');
            expect(rows.map((r) => r.row.id)).not.toContain('1-1-2');
        });

        it('applies a per-column filterFn and the default substring match when filtering tree data', () => {
            fixture.componentRef.setInput('columns', [
                { accessorKey: 'id', header: 'ID' },
                {
                    accessorKey: 'name', header: 'Name', enableFiltering: true,
                    filterFn: (row: TreeData, value: unknown) => row.name.toLowerCase().startsWith(String(value).toLowerCase()),
                },
                { accessorKey: 'role', header: 'Role', enableFiltering: true },
            ] as ColumnDef<TreeData>[]);
            fixture.componentRef.setInput('subRowDefaultExpanded', -1);
            fixture.detectChanges();

            component.onColumnFilterChange('name', 'Al');
            component.onColumnFilterChange('role', 'developer');
            fixture.detectChanges();

            const rows = component.processedTreeRows();
            expect(rows.map((r) => r.row.id)).toContain('1-1-1');
            expect(rows.map((r) => r.row.id)).not.toContain('1-1-2');
        });
    });

    describe('Local filtering/sorting toggles for tree data', () => {
        it('filteredTreeData returns the raw data unfiltered when localFiltering is off', () => {
            fixture.componentRef.setInput('localFiltering', false);
            fixture.detectChanges();
            component.onFilterChange('Alice');
            fixture.detectChanges();
            expect(component.filteredTreeData()).toEqual(TREE_DATA);
        });

        it('sortedTreeData skips sorting when localSorting or enableSubRowSorting is off', () => {
            component.onSortChange('name', 'desc');
            fixture.componentRef.setInput('localSorting', false);
            fixture.detectChanges();
            const unsorted = component.sortedTreeData();
            expect(unsorted[0].name).toBe('Engineering');

            fixture.componentRef.setInput('localSorting', true);
            fixture.componentRef.setInput('enableSubRowSorting', false);
            fixture.detectChanges();
            expect(component.sortedTreeData()[0].name).toBe('Engineering');
        });
    });

    describe('Sorting Within Groups', () => {
        it('should sort children within their parent group', () => {
            fixture.componentRef.setInput('subRowDefaultExpanded', -1);
            fixture.detectChanges();

            component.onSortChange('name', 'desc');
            fixture.detectChanges();

            const rows = component.processedTreeRows();
            const rootNames = rows.filter(r => r.depth === 0).map(r => r.row.name);
            expect(rootNames[0]).toBe('Marketing');

            const frontendChildren = rows.filter(r => r.parentId === '1-1');
            expect(frontendChildren[0].row.name).toBe('Bob');
            expect(frontendChildren[1].row.name).toBe('Alice');
        });
    });

    describe('Coexistence with Detail Row Expansion', () => {
        it('should support both sub-row and detail-row expansion on same row', () => {
            fixture.componentRef.setInput('enableRowExpansion', true);
            fixture.componentRef.setInput('subRowDefaultExpanded', 0);
            fixture.detectChanges();

            component.expandSubRow(TREE_DATA[0]);
            component.toggleRowExpanded(TREE_DATA[0]);
            fixture.detectChanges();

            expect(component.isSubRowExpanded(TREE_DATA[0])).toBe(true);
            expect(component.isRowExpanded(TREE_DATA[0])).toBe(true);

            const rows = component.processedTreeRows();
            const ids = rows.map(r => r.row.id);
            expect(ids).toContain('1');
            expect(ids).toContain('1-1');
            expect(ids).toContain('1-2');
        });
    });

    describe('Pagination', () => {
        it('should paginate root rows only when subRowsPaginated is false', () => {
            fixture.componentRef.setInput('showPagination', true);
            fixture.componentRef.setInput('subRowsPaginated', false);
            fixture.componentRef.setInput('subRowDefaultExpanded', -1);
            component.paginationState.set({ pageIndex: 0, pageSize: 2 });
            fixture.detectChanges();

            const rows = component.processedTreeRows();
            const rootIds = rows.filter(r => r.depth === 0).map(r => r.row.id);
            expect(rootIds).toEqual(['1', '2']);
            expect(rows.find(r => r.row.id === '3')).toBeUndefined();
            expect(component.activeTotalItems()).toBe(3);
        });

        it('should paginate all visible rows when subRowsPaginated is true', () => {
            fixture.componentRef.setInput('showPagination', true);
            fixture.componentRef.setInput('subRowsPaginated', true);
            fixture.componentRef.setInput('subRowDefaultExpanded', -1);
            component.paginationState.set({ pageIndex: 0, pageSize: 3 });
            fixture.detectChanges();

            expect(component.processedTreeRows().map(r => r.row.id)).toEqual(['1', '1-1', '1-1-1']);
            expect(component.processedData().map(r => r.id)).toEqual(['1', '1-1', '1-1-1']);
            expect(component.activeTotalItems()).toBe(9);
        });

        it('processedData/processedTreeRows return every visible row and activeTotalItems reports `total` when localPagination is off', () => {
            fixture.componentRef.setInput('localPagination', false);
            fixture.componentRef.setInput('total', 42);
            fixture.componentRef.setInput('subRowDefaultExpanded', -1);
            fixture.detectChanges();

            expect(component.processedData()).toHaveLength(9);
            expect(component.processedTreeRows()).toHaveLength(9);
            expect(component.activeTotalItems()).toBe(42);
        });

        it('processedTreeRows returns an empty array when enableSubRows is off', () => {
            fixture.componentRef.setInput('enableSubRows', false);
            fixture.detectChanges();

            expect(component.processedTreeRows()).toEqual([]);
        });
    });

    describe('Keyboard navigation with sub-rows', () => {
        it('moves focus down through the flattened tree rows on ArrowDown', () => {
            fixture.componentRef.setInput('subRowDefaultExpanded', -1);
            fixture.detectChanges();
            // Row 2 is the grandchild 1-1-1; only a flattened walk reaches its sibling at 3.
            component.focusedCell.set({ rowIndex: 2, columnKey: 'id' });
            component.onTableKeydown(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
            expect(component.focusedCell()).toEqual({ rowIndex: 3, columnKey: 'id' });
            expect(component.processedTreeRows()[3].row.id).toBe('1-1-2');
        });
    });

    describe('API Methods', () => {
        it('should return correct depth via getRowDepth', () => {
            expect(component.getRowDepth(TREE_DATA[0])).toBe(0);
            expect(component.getRowDepth(TREE_DATA[0].children![0])).toBe(1);
            expect(component.getRowDepth(TREE_DATA[0].children![0].children![0])).toBe(2);
        });

        it('should return correct path via getRowPath', () => {
            expect(component.getRowPath('1-1-1')).toEqual(['1', '1-1', '1-1-1']);
            expect(component.getRowPath('1')).toEqual(['1']);
        });

        it('should return parent row via getParentRow', () => {
            const parent = component.getParentRow(TREE_DATA[0].children![0]);
            expect(parent).not.toBeNull();
            expect(parent!.id).toBe('1');
        });

        it('should return null for root row parent', () => {
            expect(component.getParentRow(TREE_DATA[0])).toBeNull();
        });

        it('getRowContext enriches the context with tree depth/leaf/parent info when sub-rows are active', () => {
            fixture.componentRef.setInput('subRowDefaultExpanded', -1);
            fixture.detectChanges();
            const ctx = component.getRowContext(TREE_DATA[0].children![0], 1);
            expect(ctx.depth).toBe(1);
            expect(ctx.isLeaf).toBe(false);
            expect(ctx.parentRow?.id).toBe('1');
        });

        it('getParentRow recurses into nested children to find a deep grandchild parent', () => {
            const parent = component.getParentRow(TREE_DATA[0].children![0].children![0]);
            expect(parent?.id).toBe('1-1');
        });

        it('findRowById returns null for an id that is not present in the tree (private)', () => {
            const findRowById = (component as unknown as {
                findRowById: (id: string) => TreeData | null;
            }).findRowById.bind(component);
            expect(findRowById('does-not-exist')).toBeNull();
        });

        it('should return child rows via getChildRows', () => {
            const children = component.getChildRows(TREE_DATA[0]);
            expect(children).toHaveLength(2);
            expect(children[0].id).toBe('1-1');
        });

        it('should select children via selectChildren', () => {
            fixture.componentRef.setInput('enableRowSelection', true);
            fixture.detectChanges();

            component.selectChildren(TREE_DATA[0]);
            fixture.detectChanges();

            expect(component.isRowSelected(TREE_DATA[0].children![0])).toBe(true);
            expect(component.isRowSelected(TREE_DATA[0].children![0].children![0])).toBe(true);
            expect(component.isRowSelected(TREE_DATA[0])).toBe(false);

            component.deselectChildren(TREE_DATA[0]);
            fixture.detectChanges();

            expect(component.isRowSelected(TREE_DATA[0].children![0])).toBe(false);
        });
    });

    describe('getSubRowComponentInputs', () => {
        it('should include _subRowContext in component inputs', () => {
            component.expandSubRow(TREE_DATA[0]);
            component.expandSubRow(TREE_DATA[0].children![0]);
            fixture.detectChanges();

            const treeRow: FlattenedTreeRow<TreeData> = {
                row: TREE_DATA[0].children![0].children![0],
                depth: 2,
                parentId: '1-1',
                parentRow: TREE_DATA[0].children![0],
                path: ['1', '1-1', '1-1-1'],
                isLeaf: true,
                childCount: 0,
                isExpanded: false,
            };

            const col: ColumnDef<TreeData> = {
                accessorKey: 'name',
                header: 'Name',
                componentInputs: (row) => ({ label: row.name }),
            };

            const result = component.getSubRowComponentInputs(col, treeRow);
            expect(result['label']).toBe('Alice');
            expect(result['_subRowContext']).toBeDefined();
            const ctx = result['_subRowContext'] as Record<string, unknown>;
            expect(ctx['depth']).toBe(2);
            expect(ctx['parentId']).toBe('1-1');
            expect(ctx['isLeaf']).toBe(true);
            expect(ctx['path']).toEqual(['1', '1-1', '1-1-1']);
        });
    });

    describe('enhancedColumns with sub-rows', () => {
        it('should mark user treeExpander column as tree expander host', () => {
            const customCols: ColumnDef<TreeData>[] = [
                { accessorKey: 'name', header: 'Name', treeExpander: true },
                { accessorKey: 'role', header: 'Role' },
            ];
            fixture.componentRef.setInput('columns', customCols);
            fixture.detectChanges();

            const cols = component.enhancedColumns();
            expect(cols.some(c => c.accessorKey === '_subRowExpander')).toBe(false);
            const hostCol = cols.find(c => c._isTreeExpanderHost);
            expect(hostCol).toBeTruthy();
            expect(hostCol!.accessorKey).toBe('name');
            expect(hostCol!.treeExpander).toBe(true);
        });
    });

    describe('treeExpanderColumn', () => {
        it('resolves the tree-expander-host column when sub-rows are enabled', () => {
            expect(component.treeExpanderColumn()?.accessorKey).toBe('id');
        });

        it('is null when sub-rows are disabled', () => {
            fixture.componentRef.setInput('enableSubRows', false);
            fixture.detectChanges();
            expect(component.treeExpanderColumn()).toBeNull();
        });
    });

});

describe('DataTableComponent - Addon host slots & context', () => {
    let component: DataTableComponent<TestData>;
    let fixture: ComponentFixture<DataTableComponent<TestData>>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({ imports: [DataTableComponent] }).compileComponents();
        fixture = TestBed.createComponent(DataTableComponent<TestData>);
        component = fixture.componentInstance;
        fixture.componentRef.setInput('data', TEST_DATA);
        fixture.componentRef.setInput('columns', TEST_COLUMNS);
        fixture.detectChanges();
    });

    function registerCellSlot(
        onClick: (event: Event, context: RowActionContext<TestData>) => void = () => {},
    ): void {
        component.registerCellAction({ id: 'context-menu', icon: 'more-vertical', ariaLabel: 'Row actions', onClick });
    }

    it('removes the _actions column when the slot is unregistered', () => {
        const remove = component.registerCellAction({ id: 'context-menu', onClick: () => {} });
        fixture.detectChanges();
        const actionsCol = component.enhancedColumns().find(c => c.accessorKey === '_actions');
        expect(actionsCol).toBeTruthy();
        expect(actionsCol!.enableSorting).toBe(false);
        expect(actionsCol!.enableHiding).toBe(false);

        remove();
        fixture.detectChanges();
        expect(component.enhancedColumns().find(c => c.accessorKey === '_actions')).toBeUndefined();
    });

    it('renders one ⋮ button per row for a registered cell slot', () => {
        registerCellSlot();
        fixture.detectChanges();

        const buttons = fixture.debugElement.queryAll(By.css('[aria-label="Row actions"]'));
        expect(buttons).toHaveLength(component.processedData().length);
    });

    it('invokes the slot onClick with the row context when a ⋮ button is clicked', () => {
        let captured: RowActionContext<TestData> | undefined;
        registerCellSlot((...[, context]) => { captured = context; });
        fixture.detectChanges();

        fixture.debugElement.queryAll(By.css('[aria-label="Row actions"]'))[2].nativeElement.click();
        expect(captured?.row).toBe(component.processedData()[2]);
        expect(captured?.index).toBe(2);
    });

    it('keeps global filtering working with the _actions column present', () => {
        registerCellSlot();
        fixture.detectChanges();

        component.onFilterChange('Alice');
        fixture.detectChanges();
        expect(component.filteredData().map(r => r.name)).toEqual(['Alice']);

        // The _actions column has no value; searching must not match its stringified `undefined`.
        component.onFilterChange('undef');
        fixture.detectChanges();
        expect(component.filteredData()).toEqual([]);
    });

    it('renders one ⋮ header button per data column for a registered header slot', () => {
        component.registerHeaderAction({ id: 'context-menu', icon: 'more-vertical', onClick: () => {} });
        fixture.detectChanges();

        const buttons = fixture.debugElement.queryAll(By.css('[aria-label^="Column menu for"]'));
        expect(buttons).toHaveLength(TEST_COLUMNS.length);
    });

    it('getRowContext reports the row, index, and selection state', () => {
        fixture.componentRef.setInput('enableRowSelection', true);
        component.rowSelection.set({ '1': true });
        fixture.detectChanges();

        const ctx = component.getRowContext(TEST_DATA[0], 0);
        expect(ctx.row).toBe(TEST_DATA[0]);
        expect(ctx.index).toBe(0);
        expect(ctx.selected).toBe(true);
        expect(component.getRowContext(TEST_DATA[1], 1).selected).toBe(false);
    });
});

describe('buildTreeFromFlat', () => {
    interface FlatItem {
        id: string;
        parentId: string | null;
        name: string;
        children?: FlatItem[];
    }

    it('should build tree from flat array', () => {
        const flat: FlatItem[] = [
            { id: '1', parentId: null, name: 'Root A' },
            { id: '2', parentId: null, name: 'Root B' },
            { id: '1-1', parentId: '1', name: 'Child A1' },
            { id: '1-2', parentId: '1', name: 'Child A2' },
            { id: '2-1', parentId: '2', name: 'Child B1' },
            { id: '1-1-1', parentId: '1-1', name: 'Grandchild A1-1' },
        ];

        const tree = buildTreeFromFlat(
            flat,
            r => r.id,
            r => r.parentId,
            (r, children) => ({ ...r, children })
        );

        expect(tree).toHaveLength(2);
        expect(tree[0].name).toBe('Root A');
        expect(tree[0].children!).toHaveLength(2);
        expect(tree[0].children![0].children!).toHaveLength(1);
        expect(tree[0].children![0].children![0].name).toBe('Grandchild A1-1');
        expect(tree[1].children!).toHaveLength(1);
        expect(tree[1].children![0].children).toBeUndefined();
    });

    it('should return empty array for empty input', () => {
        const tree = buildTreeFromFlat<FlatItem>(
            [],
            r => r.id,
            r => r.parentId,
            (r, children) => ({ ...r, children })
        );
        expect(tree).toEqual([]);
    });

    it('keeps every row exactly once: orphans surface at the root, a cycle breaks at its first row', () => {
        const flat: FlatItem[] = [
            { id: 'a', parentId: 'c', name: '' },
            { id: 'b', parentId: 'a', name: '' },
            { id: 'c', parentId: 'b', name: '' },
            { id: 'd', parentId: 'gone', name: '' },
            { id: 'd1', parentId: 'd', name: '' },
            { id: 'e', parentId: 'e', name: '' },
            { id: 'r', parentId: null, name: '' },
        ];
        const tree = buildTreeFromFlat(flat, r => r.id, r => r.parentId, (r, children) => ({ ...r, children }));
        const nested = (rows: FlatItem[]): string[] => rows.map(r => r.children ? `${r.id}(${nested(r.children).join(',')})` : r.id);
        expect(nested(tree)).toEqual(['d(d1)', 'r', 'a(b(c))', 'e']);
    });
});

interface DateTestData {
    id: string;
    name: string;
    createdAt: string;
}

const DATE_TEST_DATA: DateTestData[] = [
    { id: '1', name: 'Alpha', createdAt: '2024-03-01T10:00:00Z' },
    { id: '2', name: 'Beta', createdAt: '2024-03-15T14:30:00Z' },
    { id: '3', name: 'Gamma', createdAt: '2024-04-01T09:00:00Z' },
    { id: '4', name: 'Delta', createdAt: '2024-04-15T16:45:00Z' },
    { id: '5', name: 'Epsilon', createdAt: '2024-05-01T08:00:00Z' },
];

describe('DataTableComponent - Date filter integration', () => {
    let component: DataTableComponent<DateTestData>;
    let fixture: ComponentFixture<DataTableComponent<DateTestData>>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [DataTableComponent],
        }).compileComponents();

        fixture = TestBed.createComponent(DataTableComponent<DateTestData>);
        component = fixture.componentInstance;
    });

    describe('single date filter (dateFilterFn)', () => {
        const columns: ColumnDef<DateTestData>[] = [
            { accessorKey: 'id', header: 'ID' },
            { accessorKey: 'name', header: 'Name' },
            {
                accessorKey: 'createdAt',
                header: 'Created',
                enableFiltering: true,
                filterFn: (row: DateTestData, filterValue: unknown): boolean =>
                    dateFilterFn(row, filterValue as Date | null, r => r.createdAt),
            },
        ];

        beforeEach(() => {
            fixture.componentRef.setInput('data', DATE_TEST_DATA);
            fixture.componentRef.setInput('columns', columns);
            fixture.detectChanges();
        });

        it('should filter to exact date match', () => {
            fixture.componentRef.setInput('columnFilters', { createdAt: new Date(2024, 2, 15) });
            fixture.detectChanges();

            expect(component.filteredData()).toHaveLength(1);
            expect(component.filteredData()[0].name).toBe('Beta');
        });

    });

    describe('date range filter (dateRangeFilterFn)', () => {
        const columns: ColumnDef<DateTestData>[] = [
            { accessorKey: 'id', header: 'ID' },
            { accessorKey: 'name', header: 'Name' },
            {
                accessorKey: 'createdAt',
                header: 'Created',
                enableFiltering: true,
                filterFn: (row: DateTestData, filterValue: unknown): boolean =>
                    dateRangeFilterFn(row, filterValue as DateRange | null, r => r.createdAt),
            },
        ];

        beforeEach(() => {
            fixture.componentRef.setInput('data', DATE_TEST_DATA);
            fixture.componentRef.setInput('columns', columns);
            fixture.detectChanges();
        });

        it('should include boundary dates', () => {
            const range: DateRange = {
                start: new Date(2024, 2, 15),
                end: new Date(2024, 4, 1),
            };
            fixture.componentRef.setInput('columnFilters', { createdAt: range });
            fixture.detectChanges();

            expect(component.filteredData()).toHaveLength(4);
            expect(component.filteredData().map(r => r.name)).toEqual(['Beta', 'Gamma', 'Delta', 'Epsilon']);
        });

    });
});

describe('DataTableComponent - Row Grouping', () => {
    interface OrderData {
        id: string;
        status: string;
        amount: number;
    }

    const ORDER_DATA: OrderData[] = [
        { id: 'o1', status: 'pending', amount: 10 },
        { id: 'o2', status: 'shipped', amount: 20 },
        { id: 'o3', status: 'pending', amount: 30 },
        { id: 'o4', status: 'delivered', amount: 40 },
        { id: 'o5', status: 'shipped', amount: 50 },
    ];

    const ORDER_COLUMNS: ColumnDef<OrderData>[] = [
        { accessorKey: 'id', header: 'ID' },
        { accessorKey: 'status', header: 'Status' },
        { accessorKey: 'amount', header: 'Amount', aggregateFn: 'sum' },
    ];

    let fixture: ComponentFixture<DataTableComponent<OrderData>>;
    let component: DataTableComponent<OrderData>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [DataTableComponent],
        }).compileComponents();

        fixture = TestBed.createComponent(DataTableComponent<OrderData>);
        component = fixture.componentInstance;
        fixture.componentRef.setInput('data', ORDER_DATA);
        fixture.componentRef.setInput('columns', ORDER_COLUMNS);
        fixture.componentRef.setInput('groupBy', 'status');
        fixture.detectChanges();
    });

    it('partitions rows into insertion-ordered groups', () => {
        const rows = component.groupedDisplayRows();
        const groupKeys = rows
            .filter((r) => r.kind === 'group')
            .map((r) => (r as { groupKey: string }).groupKey);
        expect(groupKeys).toEqual(['pending', 'shipped', 'delivered']);

        const pendingGroup = rows.find(
            (r) => r.kind === 'group' && r.groupKey === 'pending',
        ) as { count: number };
        expect(pendingGroup.count).toBe(2);
    });

    it('hides a collapsed group\'s data rows from the display list', () => {
        fixture.componentRef.setInput('collapsedGroups', { pending: true });
        fixture.detectChanges();

        const rows = component.groupedDisplayRows();
        const dataRowsForPending = rows.filter(
            (r) => r.kind === 'data' && r.row.status === 'pending',
        );
        expect(dataRowsForPending).toHaveLength(0);

        const pendingGroup = rows.find(
            (r) => r.kind === 'group' && r.groupKey === 'pending',
        ) as { collapsed: boolean };
        expect(pendingGroup.collapsed).toBe(true);
    });

    it('computes per-group aggregates correctly', () => {
        const rows = component.groupedDisplayRows();
        const shippedGroup = rows.find(
            (r) => r.kind === 'group' && r.groupKey === 'shipped',
        ) as { aggregates: Map<string, string> };
        expect(shippedGroup.aggregates.get('amount')).toBe('70');

        const pendingGroup = rows.find(
            (r) => r.kind === 'group' && r.groupKey === 'pending',
        ) as { aggregates: Map<string, string> };
        expect(pendingGroup.aggregates.get('amount')).toBe('40');
    });

    it('omits aggregates when groupAggregates is false', () => {
        fixture.componentRef.setInput('groupAggregates', false);
        fixture.detectChanges();

        const rows = component.groupedDisplayRows();
        const shippedGroup = rows.find(
            (r) => r.kind === 'group' && r.groupKey === 'shipped',
        ) as { aggregates: Map<string, string> };
        expect(shippedGroup.aggregates.size).toBe(0);
    });

    it('disables grouping and warns when combined with enableSubRows', () => {
        const warnSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const globalScope = globalThis as { ngDevMode?: unknown };
        const previousDevMode = globalScope.ngDevMode;
        globalScope.ngDevMode = true;

        fixture.componentRef.setInput('enableSubRows', true);
        fixture.detectChanges();
        component.ngAfterViewInit();

        expect(component.groupingActive()).toBe(false);
        expect(component.groupedDisplayRows()).toHaveLength(0);
        expect(
            warnSpy.mock.calls.some((call) =>
                String(call[0]).includes('groupBy is set together with'),
            ),
        ).toBe(true);

        globalScope.ngDevMode = previousDevMode;
        warnSpy.mockRestore();
    });

    it('collapseAllGroups collapses every group, expandAllGroups clears state', () => {
        component.collapseAllGroups();
        fixture.detectChanges();
        expect(component.collapsedGroups()).toEqual({
            pending: true,
            shipped: true,
            delivered: true,
        });

        const collapsedRows = component.groupedDisplayRows();
        expect(collapsedRows.every((r) => r.kind === 'group')).toBe(true);

        component.expandAllGroups();
        fixture.detectChanges();
        expect(component.collapsedGroups()).toEqual({});
        expect(component.groupedDisplayRows()).toHaveLength(8);
    });

    it('toggleGroupCollapsed flips the collapsed state of a single group', () => {
        expect(component.collapsedGroups()).toEqual({});
        component.toggleGroupCollapsed('pending');
        expect(component.collapsedGroups()).toEqual({ pending: true });
        component.toggleGroupCollapsed('pending');
        expect(component.collapsedGroups()).toEqual({ pending: false });
    });

    /** Text of each `<span>` in a rendered group header: label, count, then aggregate chips. */
    function groupHeaderSpans(): string[][] {
        const rows = Array.from(
            fixture.nativeElement.querySelectorAll('[data-group-key]') as NodeListOf<HTMLElement>,
        );
        return rows.map((row) =>
            Array.from(row.querySelectorAll('span')).map((span) => span.textContent!.trim()),
        );
    }

    it('renders an empty group label for a row whose group value is null', () => {
        fixture.componentRef.setInput('data', [
            ...ORDER_DATA,
            { id: 'o6', status: null as unknown as string, amount: 60 },
        ]);
        fixture.detectChanges();

        const headers = groupHeaderSpans();
        expect(headers.map((spans) => spans[0])).toEqual(['pending', 'shipped', 'delivered', '']);
        expect(headers[3][1]).toBe('(1)');
    });

    it('renders group aggregate chips in column order, not alphabetical key order', () => {
        fixture.componentRef.setInput('columns', [
            { accessorKey: 'id', header: 'ID', aggregateFn: 'count' },
            { accessorKey: 'status', header: 'Status' },
            { accessorKey: 'amount', header: 'Amount', aggregateFn: 'sum' },
        ] as ColumnDef<OrderData>[]);
        fixture.detectChanges();

        const [pending] = groupHeaderSpans();
        expect(pending.slice(2)).toEqual(['ID: 2', 'Amount: 40']);
    });

    it('paginator total reflects groupedDisplayRows length in grouped mode', () => {
        expect(component.activeTotalItems()).toBe(component.groupedDisplayRows().length);
        expect(component.activeTotalItems()).toBe(8);

        component.collapseAllGroups();
        fixture.detectChanges();
        expect(component.activeTotalItems()).toBe(3);
    });

    it('pagedGroupedDisplayRows slices by the current page', () => {
        fixture.componentRef.setInput('paginationState', { pageIndex: 0, pageSize: 3 });
        fixture.detectChanges();
        const page0 = component.pagedGroupedDisplayRows();
        expect(page0).toHaveLength(3);
        expect(page0[0].kind).toBe('group');
        expect((page0[0] as { groupKey: string }).groupKey).toBe('pending');
        expect((page0[1] as { row: OrderData }).row.id).toBe('o1');
        expect((page0[2] as { row: OrderData }).row.id).toBe('o3');

        fixture.componentRef.setInput('paginationState', { pageIndex: 1, pageSize: 3 });
        fixture.detectChanges();
        const page1 = component.pagedGroupedDisplayRows();
        expect(page1).toHaveLength(3);
        expect((page1[0] as { groupKey: string }).groupKey).toBe('shipped');
        expect((page1[1] as { row: OrderData }).row.id).toBe('o2');
        expect((page1[2] as { row: OrderData }).row.id).toBe('o5');

        fixture.componentRef.setInput('paginationState', { pageIndex: 2, pageSize: 3 });
        fixture.detectChanges();
        const page2 = component.pagedGroupedDisplayRows();
        expect(page2).toHaveLength(2);
        expect((page2[0] as { groupKey: string }).groupKey).toBe('delivered');
        expect((page2[1] as { row: OrderData }).row.id).toBe('o4');
    });

    // The rendered index is the contract every callback, event and addon reads through getRenderedRowAt: the row
    // in the element stamped data-row-index="i" must be getRenderedRowAt(i). Grouping reorders the rows on screen
    // (pending: o1, o3 · shipped: o2, o5 · delivered: o4) while the sorted data stays o1..o5.
    describe('rendered row index', () => {
        const renderedIds = (): { index: string | undefined; id: string }[] =>
            Array.from(fixture.nativeElement.querySelectorAll('[data-row-index]') as NodeListOf<HTMLElement>)
                .map((row) => ({ index: row.dataset['rowIndex'], id: row.querySelector('[data-column="id"]')!.textContent!.trim() }));

        it('numbers the data rows in the order they are drawn, group headers not counted', () => {
            expect(renderedIds()).toEqual([
                { index: '0', id: 'o1' }, { index: '1', id: 'o3' },
                { index: '2', id: 'o2' }, { index: '3', id: 'o5' },
                { index: '4', id: 'o4' },
            ]);
            expect(renderedIds().every(({ index, id }) => component.getRenderedRowAt(Number(index))?.id === id)).toBe(true);
        });

        it('restarts at 0 on every page', () => {
            fixture.componentRef.setInput('paginationState', { pageIndex: 1, pageSize: 3 });
            fixture.detectChanges();

            expect(renderedIds()).toEqual([{ index: '0', id: 'o2' }, { index: '1', id: 'o5' }]);
            expect(component.getRenderedRowAt(0)?.id).toBe('o2');
            expect(component.getRenderedRowAt(2)).toBeUndefined();
        });

        it('numbers a page that opens on data rows whose group header is on the previous page', () => {
            fixture.componentRef.setInput('paginationState', { pageIndex: 1, pageSize: 2 });
            fixture.detectChanges();

            expect(renderedIds()).toEqual([{ index: '0', id: 'o3' }]);
            expect(component.getRenderedRowAt(0)?.id).toBe('o3');
            expect(component.getRenderedRowAt(1)).toBeUndefined();
        });

        it('skips the rows of a collapsed group, on a later page too', () => {
            fixture.componentRef.setInput('collapsedGroups', { pending: true });
            fixture.componentRef.setInput('paginationState', { pageIndex: 2, pageSize: 2 });
            fixture.detectChanges();

            expect(renderedIds()).toEqual([{ index: '0', id: 'o4' }]);
            expect(component.getRenderedRowAt(0)?.id).toBe('o4');
            expect(component.getRenderedRowAt(1)).toBeUndefined();
        });

        it('skips the rows of a collapsed group when nothing is paged', () => {
            fixture.componentRef.setInput('collapsedGroups', { pending: true });
            fixture.componentRef.setInput('showPagination', false);
            fixture.detectChanges();

            expect(renderedIds()).toEqual([{ index: '0', id: 'o2' }, { index: '1', id: 'o5' }, { index: '2', id: 'o4' }]);
            expect(component.getRenderedRowAt(0)?.id).toBe('o2');
            expect(component.getRenderedRowAt(3)).toBeUndefined();
        });

        // A small page size, so that wrongly slicing the list drops rows (the default size 10 holds the whole list).
        it('numbers the whole list again when paging is switched off after a page was visited', () => {
            const everyRow = [
                { index: '0', id: 'o1' }, { index: '1', id: 'o3' }, { index: '2', id: 'o2' }, { index: '3', id: 'o5' }, { index: '4', id: 'o4' },
            ];
            fixture.componentRef.setInput('paginationState', { pageIndex: 1, pageSize: 2 });
            fixture.detectChanges();
            expect(renderedIds()).toEqual([{ index: '0', id: 'o3' }]);

            fixture.componentRef.setInput('showPagination', false);
            fixture.detectChanges();
            expect(renderedIds()).toEqual(everyRow);

            // Rows supplied a page at a time (server-side paging): nothing is sliced here either.
            fixture.componentRef.setInput('showPagination', true);
            fixture.componentRef.setInput('localPagination', false);
            fixture.detectChanges();
            expect(renderedIds()).toEqual(everyRow);
            expect(component.getRenderedRowAt(1)?.id).toBe('o3');
        });

        it('leaves the rendered rows to the sub-rows path when groupBy is set together with enableSubRows', () => {
            const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
            fixture.componentRef.setInput('enableSubRows', true);
            fixture.detectChanges();

            expect(component.groupingActive()).toBe(false);
            expect(renderedIds().map(({ id }) => id)).toEqual(['o1', 'o2', 'o3', 'o4', 'o5']);
            expect(component.getRenderedRowAt(1)?.id).toBe('o2');
            errorSpy.mockRestore();
        });

        it('leaves the rendered rows to the virtual list when groupBy is set together with enableVirtualScroll', () => {
            const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
            fixture.componentRef.setInput('enableVirtualScroll', true);
            fixture.detectChanges();

            expect(component.groupingActive()).toBe(false);
            expect(renderedIds().length).toBeGreaterThan(0);
            expect(renderedIds().every(({ index, id }) => component.getRenderedRowAt(Number(index))?.id === id)).toBe(true);
            errorSpy.mockRestore();
        });

        // The test runner loads no Tailwind, so the focus ring and the range tint are read from the classes that carry them.
        it('selects a range across a group boundary by rendered index', () => {
            fixture.componentRef.setInput('enableCellRangeSelection', true);
            fixture.detectChanges();
            const cell = (row: number, column: string): HTMLElement =>
                fixture.nativeElement.querySelector(`[data-row-index="${row}"] [data-column="${column}"]`);

            cell(1, 'id').dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
            (document as Document & { elementFromPoint?: () => Element | null }).elementFromPoint = () => cell(2, 'status');
            document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 1, clientY: 1 }));
            document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
            fixture.detectChanges();

            expect(component.cellRange()).toEqual({ startRow: 1, startCol: 'id', endRow: 2, endCol: 'status' });
            const tintedRows = new Set(Array.from(fixture.nativeElement.querySelectorAll('[data-row-index] [data-column].bg-primary\\/15') as NodeListOf<HTMLElement>)
                .map((c) => c.closest<HTMLElement>('[data-row-index]')!.dataset['rowIndex']));
            expect([...tintedRows].sort((a, b) => Number(a) - Number(b))).toEqual(['1', '2']);
        });

        it('draws the focus ring on the cell at the focused rendered index', () => {
            component.focusCell(3, 'id');
            fixture.detectChanges();

            const ringed = Array.from(fixture.nativeElement.querySelectorAll('[data-row-index] [data-column="id"].ring-2') as NodeListOf<HTMLElement>)
                .map((cell) => cell.textContent!.trim());
            expect(ringed).toEqual(['o5']);
        });

        // What an index points at moves when rows are collapsed, paged away or reordered. The editor holds a pending
        // draft for one row, so it must stay on that row; focus and range are drawn by index (ring and tint), so
        // they stay put on screen but must never point past the last row.
        describe('state addressed by rendered index', () => {
            const AMOUNT_EDITABLE: ColumnDef<OrderData>[] = [
                { accessorKey: 'id', header: 'ID' },
                { accessorKey: 'status', header: 'Status' },
                {
                    accessorKey: 'amount', header: 'Amount', editable: true,
                    valueSetter: (row, value) => ({ ...row, amount: Number(value) }),
                    editValidator: (value) => (Number(value) >= 0 ? true : 'Must not be negative'),
                },
            ];
            const amountOf = (id: string): number | undefined => component.data().find((row) => row.id === id)?.amount;

            it('keeps the editor on its row when a group above it collapses', () => {
                fixture.componentRef.setInput('columns', AMOUNT_EDITABLE);
                fixture.detectChanges();
                component.startEditing(3, 'amount');
                expect(component.getRenderedRowAt(3)?.id).toBe('o5');

                component.toggleGroupCollapsed('pending');
                fixture.detectChanges();
                expect(component.editingCell()).toEqual({ rowIndex: 1, columnKey: 'amount' });
                component.onEditValueChange('99');
                component.commitEdit();

                expect([amountOf('o5'), amountOf('o2'), amountOf('o4')]).toEqual([99, 20, 40]);
            });

            it('moves the focus with the editor when the focused cell is the one being edited', () => {
                fixture.componentRef.setInput('columns', AMOUNT_EDITABLE);
                fixture.detectChanges();
                component.focusCell(3, 'amount');
                component.startEditing(3, 'amount');

                component.toggleGroupCollapsed('pending');
                fixture.detectChanges();

                expect(component.focusedCell()).toEqual({ rowIndex: 1, columnKey: 'amount' });
            });

            it('leaves the focus where it is when another cell is focused', () => {
                fixture.componentRef.setInput('columns', AMOUNT_EDITABLE);
                fixture.detectChanges();
                component.focusCell(2, 'id');
                component.startEditing(3, 'amount');

                component.toggleGroupCollapsed('pending');
                fixture.detectChanges();

                expect(component.focusedCell()).toEqual({ rowIndex: 2, columnKey: 'id' });
            });

            it('cancels, as it always did, when a commit finds no rows drawn at all', async () => {
                fixture.componentRef.setInput('columns', AMOUNT_EDITABLE);
                fixture.detectChanges();
                component.startEditing(3, 'amount');
                component.onEditValueChange('99');

                component.collapseAllGroups();
                fixture.detectChanges();
                expect(component.editingCell()).toEqual({ rowIndex: 3, columnKey: 'amount' });
                component.commitEdit();
                await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

                expect(component.editingCell()).toBeNull();
                expect(component.data()).toEqual(ORDER_DATA);
                // Cancelling hands the keyboard back to the grid.
                expect(document.activeElement).toBe(fixture.nativeElement.querySelector('[tabindex="0"]'));
            });

            it('trims a range whose first row is the last one still drawn, without dropping it', () => {
                component.cellRange.set({ startRow: 2, startCol: 'id', endRow: 4, endCol: 'amount' });
                component.toggleGroupCollapsed('pending');
                fixture.detectChanges();

                expect(component.cellRange()).toEqual({ startRow: 2, startCol: 'id', endRow: 2, endCol: 'amount' });
            });

            it('keeps the editor on its row when the rows are reordered', () => {
                fixture.componentRef.setInput('columns', AMOUNT_EDITABLE);
                fixture.componentRef.setInput('groupBy', undefined);
                fixture.detectChanges();
                component.startEditing(0, 'amount');
                expect(component.getRenderedRowAt(0)?.id).toBe('o1');

                fixture.componentRef.setInput('data', [...ORDER_DATA].reverse());
                fixture.detectChanges();
                expect(component.editingCell()).toEqual({ rowIndex: 4, columnKey: 'amount' });
            });

            it('drops the edit, writing nothing, when its row leaves the page', () => {
                fixture.componentRef.setInput('columns', AMOUNT_EDITABLE);
                fixture.detectChanges();
                component.startEditing(4, 'amount');
                component.onEditValueChange('-5');
                component.commitEdit();
                expect(component.cellEditError()).not.toBeNull();

                fixture.componentRef.setInput('paginationState', { pageIndex: 1, pageSize: 3 });
                fixture.detectChanges();

                expect(component.editingCell()).toBeNull();
                expect(component.editValue()).toBeNull();
                expect(component.cellEditError()).toBeNull();
                expect(component.data()).toEqual(ORDER_DATA);
            });

            it('moves a validation message along with the editor, and reports a repeated rejection only once', () => {
                fixture.componentRef.setInput('columns', AMOUNT_EDITABLE);
                fixture.detectChanges();
                const reported: number[] = [];
                component.editError.subscribe((event) => reported.push(event.rowIndex));
                component.startEditing(3, 'amount');
                component.onEditValueChange('-5');
                component.commitEdit();
                expect(component.cellEditError()?.rowIndex).toBe(3);

                component.toggleGroupCollapsed('pending');
                fixture.detectChanges();
                expect(component.editingCell()?.rowIndex).toBe(1);
                expect(component.cellEditError()?.rowIndex).toBe(1);
                component.commitEdit();

                expect(reported).toEqual([3]);
            });

            it('commits into the row the editor was opened on even before the table has re-rendered', () => {
                fixture.componentRef.setInput('columns', AMOUNT_EDITABLE);
                fixture.detectChanges();
                component.startEditing(3, 'amount');
                component.onEditValueChange('99');

                component.toggleGroupCollapsed('pending');
                component.commitEdit();

                expect([amountOf('o5'), amountOf('o2')]).toEqual([99, 20]);
            });

            it('does not take focus from elsewhere when it drops an edit', async () => {
                fixture.componentRef.setInput('columns', AMOUNT_EDITABLE);
                fixture.detectChanges();
                const elsewhere = document.createElement('input');
                document.body.append(elsewhere);
                try {
                    component.startEditing(4, 'amount');
                    elsewhere.focus();

                    fixture.componentRef.setInput('paginationState', { pageIndex: 1, pageSize: 3 });
                    fixture.detectChanges();
                    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

                    expect(component.editingCell()).toBeNull();
                    expect(document.activeElement).toBe(elsewhere);
                } finally {
                    elsewhere.remove();
                }
            });

            it('clears a focused cell that no longer has a row', () => {
                component.focusCell(1, 'id');
                component.toggleGroupCollapsed('pending');
                component.toggleGroupCollapsed('shipped');
                fixture.detectChanges();

                expect(component.getRenderedRowAt(1)).toBeUndefined();
                expect(component.focusedCell()).toBeNull();
            });

            it('leaves focus, range and the editor alone while the list is empty, as when a server page is loading', () => {
                fixture.componentRef.setInput('columns', AMOUNT_EDITABLE);
                fixture.detectChanges();
                component.focusCell(3, 'id');
                component.cellRange.set({ startRow: 3, startCol: 'id', endRow: 4, endCol: 'amount' });
                component.startEditing(3, 'amount');

                component.collapseAllGroups();
                fixture.detectChanges();

                expect(component.processedData()).toEqual([]);
                expect(component.focusedCell()).toEqual({ rowIndex: 3, columnKey: 'id' });
                expect(component.cellRange()).toEqual({ startRow: 3, startCol: 'id', endRow: 4, endCol: 'amount' });
                expect(component.editingCell()).toEqual({ rowIndex: 3, columnKey: 'amount' });
            });

            it('keeps a focused cell whose row is still drawn', () => {
                component.focusCell(1, 'id');
                component.toggleGroupCollapsed('delivered');
                fixture.detectChanges();

                expect(component.focusedCell()).toEqual({ rowIndex: 1, columnKey: 'id' });
            });

            it('trims a range that runs past the last row', () => {
                component.cellRange.set({ startRow: 0, startCol: 'id', endRow: 4, endCol: 'amount' });
                component.toggleGroupCollapsed('delivered');
                component.toggleGroupCollapsed('pending');
                fixture.detectChanges();

                expect(component.cellRange()).toEqual({ startRow: 0, startCol: 'id', endRow: 1, endCol: 'amount' });
            });

            it('trims a range that was dragged upwards, so that its start is the larger row', () => {
                component.cellRange.set({ startRow: 4, startCol: 'id', endRow: 0, endCol: 'amount' });
                component.toggleGroupCollapsed('delivered');
                fixture.detectChanges();

                expect(component.cellRange()).toEqual({ startRow: 3, startCol: 'id', endRow: 0, endCol: 'amount' });
            });

            it('drops a range that begins at the first row that is gone', () => {
                component.cellRange.set({ startRow: 3, startCol: 'id', endRow: 4, endCol: 'amount' });
                component.toggleGroupCollapsed('pending');
                fixture.detectChanges();

                expect(component.getRenderedRowAt(3)).toBeUndefined();
                expect(component.cellRange()).toBeNull();
            });
        });

        // Keys and paste address rows by rendered index, so in a grouped table they must walk and fill the rows in the
        // order they are drawn (o1, o3, o2, o5, o4), not the sorted order (o1..o5), and never into a collapsed group.
        describe('keyboard and paste', () => {
            const key = (name: string, init: KeyboardEventInit = {}): void =>
                component.onTableKeydown(new KeyboardEvent('keydown', { key: name, ...init }));
            const focusedId = (): string | undefined => {
                const focused = component.focusedCell();
                return focused ? component.getRenderedRowAt(focused.rowIndex)?.id : undefined;
            };

            it('ArrowDown crosses from one group to the next in drawn order', () => {
                component.focusCell(1, 'id');
                expect(focusedId()).toBe('o3');

                key('ArrowDown');

                expect(focusedId()).toBe('o2');
            });

            it('ArrowUp crosses back over the group boundary', () => {
                component.focusCell(2, 'id');
                expect(focusedId()).toBe('o2');

                key('ArrowUp');

                expect(focusedId()).toBe('o3');
            });

            it('stops at the last drawn row, not at a row hidden in a collapsed group', () => {
                component.toggleGroupCollapsed('delivered');
                fixture.detectChanges();
                component.focusCell(3, 'id');
                expect(focusedId()).toBe('o5');

                key('ArrowDown');

                expect(component.focusedCell()).toEqual({ rowIndex: 3, columnKey: 'id' });
            });

            it('stops at the last row of the page', () => {
                fixture.componentRef.setInput('paginationState', { pageIndex: 1, pageSize: 3 });
                fixture.detectChanges();
                component.focusCell(1, 'id');
                expect(focusedId()).toBe('o5');

                key('ArrowDown');

                expect(component.focusedCell()).toEqual({ rowIndex: 1, columnKey: 'id' });
            });

            it('Ctrl+End goes to the last drawn row, past which a collapsed group hides one', () => {
                component.toggleGroupCollapsed('delivered');
                fixture.detectChanges();
                component.focusCell(0, 'id');

                key('End', { ctrlKey: true });

                expect(focusedId()).toBe('o5');
            });

            it('pastes down the rows as drawn, not down the sorted order', async () => {
                fixture.componentRef.setInput('columns', [
                    { accessorKey: 'id', header: 'ID' },
                    { accessorKey: 'status', header: 'Status' },
                    {
                        accessorKey: 'amount', header: 'Amount',
                        valueSetter: (row: OrderData, value: unknown) => ({ ...row, amount: Number(value) }),
                    },
                ] as ColumnDef<OrderData>[]);
                fixture.componentRef.setInput('enableClipboardPaste', true);
                fixture.detectChanges();
                vi.stubGlobal('navigator', { clipboard: { readText: vi.fn(() => Promise.resolve('111\n222')) } });
                try {
                    component.focusCell(1, 'amount');
                    expect(focusedId()).toBe('o3');

                    key('v', { ctrlKey: true });
                    await Promise.resolve();
                    await Promise.resolve();

                    const amount = (id: string): number | undefined => component.data().find((row) => row.id === id)?.amount;
                    // o3 is drawn last in its group and o2 is drawn after it; o4 follows o3 only in the sorted order.
                    expect([amount('o3'), amount('o2'), amount('o4')]).toEqual([111, 222, 40]);
                } finally {
                    vi.unstubAllGlobals();
                }
            });
        });

        it('copies the selected rows in the order they are drawn', async () => {
            fixture.componentRef.setInput('rowSelection', { o2: true, o3: true, o4: true });
            fixture.detectChanges();
            const writeText = vi.fn<(text: string) => Promise<void>>(async () => undefined);
            vi.stubGlobal('navigator', { clipboard: { writeText } });
            try {
                await component.copySelectedToClipboard();
                expect(writeText.mock.calls[0][0].split('\n').map((line) => line.split('\t')[0])).toEqual(['ID', 'o3', 'o2', 'o4']);
            } finally {
                vi.unstubAllGlobals();
            }
        });

        it('copies the selected rows in sorted order when groupBy is set together with enableVirtualScroll', async () => {
            const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
            fixture.componentRef.setInput('enableVirtualScroll', true);
            fixture.componentRef.setInput('rowSelection', { o2: true, o3: true });
            fixture.detectChanges();
            const writeText = vi.fn<(text: string) => Promise<void>>(async () => undefined);
            vi.stubGlobal('navigator', { clipboard: { writeText } });
            try {
                await component.copySelectedToClipboard();
                expect(writeText.mock.calls[0][0].split('\n').map((line) => line.split('\t')[0])).toEqual(['ID', 'o2', 'o3']);
            } finally {
                vi.unstubAllGlobals();
                errorSpy.mockRestore();
            }
        });

        it('still copies selected rows that are hidden in a collapsed group', async () => {
            fixture.componentRef.setInput('rowSelection', { o1: true, o2: true });
            fixture.componentRef.setInput('collapsedGroups', { pending: true });
            fixture.detectChanges();
            const writeText = vi.fn<(text: string) => Promise<void>>(async () => undefined);
            vi.stubGlobal('navigator', { clipboard: { writeText } });
            try {
                await component.copySelectedToClipboard();
                expect(writeText.mock.calls[0][0].split('\n').map((line) => line.split('\t')[0])).toEqual(['ID', 'o1', 'o2']);
            } finally {
                vi.unstubAllGlobals();
            }
        });

        it('hands a row action the rendered index of its own row', () => {
            const clicked: { id: string; index: number }[] = [];
            component.registerCellAction({
                id: 'menu',
                ariaLabel: 'Row actions',
                onClick: (...[, context]) => clicked.push({ id: context.row.id, index: context.index }),
            });
            fixture.detectChanges();

            const buttons = Array.from(fixture.nativeElement.querySelectorAll('[aria-label="Row actions"]') as NodeListOf<HTMLElement>);
            buttons.forEach((button) => button.click());

            expect(clicked).toEqual([
                { id: 'o1', index: 0 }, { id: 'o3', index: 1 }, { id: 'o2', index: 2 }, { id: 'o5', index: 3 }, { id: 'o4', index: 4 },
            ]);
        });
    });
});

describe('DataTableComponent — i18n integration', () => {
    interface Row { id: number; name: string }
    const ROWS: Row[] = [{ id: 1, name: 'A' }, { id: 2, name: 'B' }];
    const COLS: ColumnDef<Row>[] = [
        { accessorKey: 'id', header: 'ID' },
        { accessorKey: 'name', header: 'Name' },
    ];

    async function setup(
        locale?: string | DataTableLocale,
        providerLocale?: string,
    ): Promise<ComponentFixture<DataTableComponent<Row>>> {
        const { provideUiLocale } = await import('../../lib/i18n');
        await TestBed.configureTestingModule({
            imports: [DataTableComponent],
            providers: providerLocale ? [provideUiLocale(providerLocale)] : [],
        }).compileComponents();
        const fixture = TestBed.createComponent(DataTableComponent<Row>);
        fixture.componentRef.setInput('data', ROWS);
        fixture.componentRef.setInput('columns', COLS);
        if (locale !== undefined) fixture.componentRef.setInput('locale', locale);
        fixture.detectChanges();
        return fixture;
    }

    it('defaults all chrome strings to English when no locale is configured', async () => {
        const fixture = await setup();
        const cmp = fixture.componentInstance;
        expect(cmp.filterPlaceholder()).toBe('Filter...');
        expect(cmp.columnsLabel()).toBe('Columns');
        expect(cmp.noResultsLabel()).toBe('No results found.');
        expect(cmp.rowsPerPageLabel()).toBe('Rows per page');
        expect(cmp.pageLabel()).toBe('Page');
        expect(cmp.ofLabel()).toBe('of');
        expect(cmp.toggleColumnAriaLabel('Name')).toBe('Toggle Name column');
        const host = fixture.nativeElement as HTMLElement;
        expect(host.hasAttribute('dir')).toBe(false);
    });

    it('localises chrome strings + sets dir="rtl" when locale="he"', async () => {
        const fixture = await setup('he');
        const cmp = fixture.componentInstance;
        expect(cmp.filterPlaceholder()).toBe('...סינון');
        expect(cmp.columnsLabel()).toBe('עמודות');
        expect(cmp.noResultsLabel()).toBe('לא נמצאו תוצאות.');
        expect(cmp.rowsPerPageLabel()).toBe('שורות בעמוד');
        expect(cmp.pageLabel()).toBe('עמוד');
        expect(cmp.ofLabel()).toBe('מתוך');
        expect(cmp.toggleColumnAriaLabel('שם')).toBe('החלף תצוגה של עמודת שם');
        expect(cmp.rangeLabels().count).toBe('כמות');
        const host = fixture.nativeElement as HTMLElement;
        const srOnly = Array.from(host.querySelectorAll('.sr-only'), (el) => el.textContent?.trim());
        expect(srOnly).toContain('עבור לעמוד הבא');
        expect(host.getAttribute('dir')).toBe('rtl');
    });

    it('accepts a fully custom DataTableLocale object as input', async () => {
        const custom: DataTableLocale = {
            ...DATA_TABLE_LOCALES['en'],
            code: 'xx', rtl: true,
            filterPlaceholder: 'XX_FILTER',
            columnsLabel: 'XX_COLUMNS',
            noResultsLabel: 'XX_NO_RESULTS',
            rowsPerPageLabel: 'XX_RPP',
            pageLabel: 'XX_PAGE',
            ofLabel: 'XX_OF',
            sortAscending: 'XX_SORT_ASC',
            sortDescending: 'XX_SORT_DESC',
            clearSort: 'XX_CLEAR',
            pinLeft: 'XX_PIN_L',
            pinRight: 'XX_PIN_R',
            unpin: 'XX_UNPIN',
            hideColumn: 'XX_HIDE',
            showAllColumns: 'XX_SHOW_ALL',
            toggleColumnAriaLabel: 'XX_TOGGLE {column}',
            toggleColumns: 'XX_TOGGLE_COLS',
            searchPlaceholder: 'XX_SEARCH',
            selectAllRows: 'XX_SELECT_ALL',
            clearAll: 'XX_CLEAR_ALL',
        };
        const fixture = await setup(custom);
        const cmp = fixture.componentInstance;
        expect(cmp.filterPlaceholder()).toBe('XX_FILTER');
        expect(cmp.toggleColumnAriaLabel('Name')).toBe('XX_TOGGLE Name');
        expect(fixture.nativeElement.getAttribute('dir')).toBe('rtl');
    });

    it('falls back to UI_LOCALE_ID when no locale input is set', async () => {
        const fixture = await setup(undefined, 'fr');
        const cmp = fixture.componentInstance;
        expect(cmp.filterPlaceholder()).toBe('Filtrer...');
        expect(cmp.columnsLabel()).toBe('Colonnes');
    });

    it('re-broadcasts its locale via UI_LOCALE_ID so embedded filter sub-components auto-localise', async () => {
        // The data-table provides `UI_LOCALE_ID` via provideComponentLocale,
        // so any descendant component that injects UI_LOCALE_ID (e.g.
        // ui-data-table-multiselect-filter, ui-data-table-date-filter,
        // ui-data-table-date-range-filter) sees the parent's locale
        // without each column needing to forward `filterComponentInputs.locale`.
        const { UI_LOCALE_ID } = await import('../../lib/i18n');
        const fixture = await setup('he');
        const childInjector = fixture.debugElement.injector;
        const broadcast = childInjector.get(UI_LOCALE_ID);
        expect(broadcast()).toBe('he');
    });

    it('renders English fallbacks when a custom DataTableLocale partial omits keys (no "undefined" strings reach the DOM)', async () => {
        // Consumers escape strict typing via `as DataTableLocale` casts or
        // dynamic translation sources. Every key the dictionary omits reads
        // the English entry: the template's raw reads and the pagination
        // child included, not only the label computeds.
        const partial = { code: 'xx', pageLabel: 'Seite' } as unknown as DataTableLocale;
        const fixture = await setup(partial);
        fixture.componentRef.setInput('enableColumnResize', true);
        fixture.componentRef.setInput('enableRowSelection', true);
        fixture.detectChanges();
        const cmp = fixture.componentInstance;
        const root = fixture.nativeElement as HTMLElement;
        const resizeNames = Array.from(
            root.querySelectorAll('[role="separator"]'),
            (el) => el.getAttribute('aria-label'),
        );
        expect(resizeNames).toEqual([
            'Resize ID column (double-click or double-tap to auto-fit)',
            'Resize Name column (double-click or double-tap to auto-fit)',
        ]);
        const checkboxNames = Array.from(
            root.querySelectorAll('input[type="checkbox"]'),
            (el) => el.getAttribute('aria-label'),
        );
        expect(checkboxNames).toEqual(['Select all', 'Select row', 'Select row']);
        const pagerNames = Array.from(
            root.querySelectorAll('ui-data-table-pagination .sr-only'),
            (el) => el.textContent?.trim(),
        );
        expect(pagerNames).toEqual(['Go to first page', 'Go to previous page', 'Go to next page', 'Go to last page']);
        expect(cmp.pageLabel()).toBe('Seite');
        expect(cmp.filterPlaceholder()).toBe('Filter...');
        expect(cmp.columnsLabel()).toBe('Columns');
        expect(cmp.noResultsLabel()).toBe('No results found.');
        expect(cmp.rowsPerPageLabel()).toBe('Rows per page');
        expect(cmp.ofLabel()).toBe('of');
        expect(cmp.toggleColumnsLabel()).toBe('Toggle columns');
        expect(cmp.toggleColumnAriaLabel('Name')).toBe('Toggle Name column');
    });
});

// ---------------------------------------------------------------------------
// Coverage-extension suites
// ---------------------------------------------------------------------------

interface NumRow {
    id: string;
    name: string;
    score: number;
}

const NUM_DATA: NumRow[] = [
    { id: '1', name: 'Alice', score: 30 },
    { id: '2', name: 'Bob', score: 10 },
    { id: '3', name: 'Charlie', score: 50 },
    { id: '4', name: 'David', score: 20 },
    { id: '5', name: 'Eve', score: 40 },
];

const NUM_COLUMNS: ColumnDef<NumRow>[] = [
    { accessorKey: 'id', header: 'ID' },
    { accessorKey: 'name', header: 'Name', editable: true },
    { accessorKey: 'score', header: 'Score' },
];

async function makeNumTable(): Promise<{
    fixture: ComponentFixture<DataTableComponent<NumRow>>;
    component: DataTableComponent<NumRow>;
}> {
    await TestBed.configureTestingModule({ imports: [DataTableComponent] }).compileComponents();
    const fixture = TestBed.createComponent(DataTableComponent<NumRow>);
    const component = fixture.componentInstance;
    fixture.componentRef.setInput('data', structuredClone(NUM_DATA));
    fixture.componentRef.setInput('columns', NUM_COLUMNS);
    fixture.detectChanges();
    return { fixture, component };
}

describe('DataTableComponent - Export & Clipboard', () => {
    let fixture: ComponentFixture<DataTableComponent<NumRow>>;
    let component: DataTableComponent<NumRow>;

    beforeEach(async () => {
        ({ fixture, component } = await makeNumTable());
    });

    it('builds export rows with headers and all visible data', () => {
        const data = component.getExportData();
        expect(data[0]).toEqual(['ID', 'Name', 'Score']);
        expect(data).toHaveLength(6); // header + 5 rows
        expect(data[1]).toEqual(['1', 'Alice', '30']);
    });

    it('omits headers when includeHeaders is false', () => {
        const data = component.getExportData({ includeHeaders: false });
        expect(data).toHaveLength(5);
        expect(data[0]).toEqual(['1', 'Alice', '30']);
    });

    it('exports only filtered rows by default', () => {
        component.onFilterChange('Alice');
        fixture.detectChanges();
        const data = component.getExportData();
        expect(data).toHaveLength(2); // header + Alice
        expect(data[1][1]).toBe('Alice');
    });

    it('exports unfiltered data when onlyFiltered is false', () => {
        component.onFilterChange('Alice');
        fixture.detectChanges();
        const data = component.getExportData({ onlyFiltered: false });
        expect(data).toHaveLength(6);
    });

    it('exports rows in the active sort order, not raw data order', () => {
        // raw order by score: Alice 30, Bob 10, Charlie 50, David 20, Eve 40
        component.onSortChange('score', 'asc');
        fixture.detectChanges();
        const names = component.getExportData({ includeHeaders: false }).map((r) => r[1]);
        expect(names).toEqual(['Bob', 'David', 'Alice', 'Eve', 'Charlie']);
    });

    it('respects onlyVisible by dropping hidden columns', () => {
        component.setColumnVisibility('score', false);
        fixture.detectChanges();
        const data = component.getExportData({ onlyVisible: true });
        expect(data[0]).toEqual(['ID', 'Name']);
        const all = component.getExportData({ onlyVisible: false });
        expect(all[0]).toEqual(['ID', 'Name', 'Score']);
    });

    it('queryState reflects the live global filter and sort (export seam)', () => {
        component.onFilterChange('Alice');
        component.onSortChange('score', 'desc');
        fixture.detectChanges();
        const query = component.queryState();
        expect(query.globalFilter).toBe('Alice');
        expect(query.sort).toEqual({ column: 'score', direction: 'desc' });
        expect(query.columnFilters).toEqual({});
    });

    it('queryState carries per-column filters and the advanced filter, so a server export matches what the user sees', () => {
        const tree: QueryGroup = {
            type: 'group',
            combinator: 'and',
            rules: [{ type: 'condition', id: 'c1', field: 'score', operator: 'equals', value: 30 }],
        };
        component.onColumnFilterChange('name', 'Bob');
        component.onAdvancedFilterChange(tree);
        fixture.detectChanges();
        expect(component.queryState().columnFilters).toEqual({ name: 'Bob' });
        expect(component.queryState().advancedFilter).toEqual(tree);
    });

    it('copyRowToClipboard writes tab-separated cell values', async () => {
        const writeText = vi.fn<(text: string) => Promise<void>>(async () => undefined);
        vi.stubGlobal('navigator', { clipboard: { writeText } });
        await component.copyRowToClipboard(NUM_DATA[0]);
        expect(writeText).toHaveBeenCalledWith('1\tAlice\t30');
        vi.unstubAllGlobals();
    });

    it('copyAllToClipboard writes header + every row', async () => {
        const writeText = vi.fn<(text: string) => Promise<void>>(async () => undefined);
        vi.stubGlobal('navigator', { clipboard: { writeText } });
        await component.copyAllToClipboard();
        const text = writeText.mock.calls[0][0] as string;
        const lines = text.split('\n');
        expect(lines[0]).toBe('ID\tName\tScore');
        expect(lines).toHaveLength(6);
        vi.unstubAllGlobals();
    });

    it('copyAllToClipboard quotes cells a spreadsheet would run as formulas, but keeps plain numbers numeric', async () => {
        fixture.componentRef.setInput('data', [
            { id: '1', name: '=HYPERLINK("http://evil.example","click")', score: -12 },
            { id: '2', name: '@SUM(A1:A2)', score: 3.5 },
            { id: '3', name: '- item', score: 4 },
            { id: '4', name: 'two\nlines\tand "quotes"', score: 5 },
        ]);
        fixture.detectChanges();
        const writeText = vi.fn<(text: string) => Promise<void>>(async () => undefined);
        vi.stubGlobal('navigator', { clipboard: { writeText } });
        try {
            await component.copyAllToClipboard();
            // Parsing our own copy back proves it is quoted the way Excel writes it.
            expect(parseClipboardGrid(writeText.mock.calls[0][0])).toEqual([
                ['ID', 'Name', 'Score'],
                ['1', '\'=HYPERLINK("http://evil.example","click")', '-12'],
                ['2', "'@SUM(A1:A2)", '3.5'],
                ['3', "'- item", '4'],
                ['4', 'two\nlines\tand "quotes"', '5'],
            ]);
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it('copies a one-column grid so a comma inside a cell survives the paste round trip', async () => {
        fixture.componentRef.setInput('columns', [{ accessorKey: 'name', header: 'Name' }]);
        fixture.componentRef.setInput('data', [{ id: '1', name: 'Smith, John' }, { id: '2', name: 'Ada' }]);
        fixture.detectChanges();
        const writeText = vi.fn<(text: string) => Promise<void>>(async () => undefined);
        vi.stubGlobal('navigator', { clipboard: { writeText } });
        try {
            await component.copyAllToClipboard();
            expect(parseClipboardGrid(writeText.mock.calls[0][0])).toEqual([['Name'], ['Smith, John'], ['Ada']]);
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it('copySelectedToClipboard writes only selected rows with header', async () => {
        fixture.componentRef.setInput('enableRowSelection', true);
        fixture.detectChanges();
        component.rowSelection.set({ '2': true, '4': true });
        fixture.detectChanges();

        const writeText = vi.fn<(text: string) => Promise<void>>(async () => undefined);
        vi.stubGlobal('navigator', { clipboard: { writeText } });
        await component.copySelectedToClipboard();
        const text = writeText.mock.calls[0][0] as string;
        const lines = text.split('\n');
        expect(lines[0]).toBe('ID\tName\tScore');
        expect(lines).toHaveLength(3); // header + Bob + David
        expect(lines[1]).toContain('Bob');
        expect(lines[2]).toContain('David');
        vi.unstubAllGlobals();
    });

    it('copySelectedToClipboard is a no-op when nothing is selected', async () => {
        const writeText = vi.fn<(text: string) => Promise<void>>(async () => undefined);
        vi.stubGlobal('navigator', { clipboard: { writeText } });
        await component.copySelectedToClipboard();
        expect(writeText).not.toHaveBeenCalled();
        vi.unstubAllGlobals();
    });

    it('clipboard copy helpers are disabled when enableCopy is false', async () => {
        fixture.componentRef.setInput('enableCopy', false);
        fixture.detectChanges();
        const writeText = vi.fn<(text: string) => Promise<void>>(async () => undefined);
        vi.stubGlobal('navigator', { clipboard: { writeText } });
        await component.copyRowToClipboard(NUM_DATA[0]);
        await component.copyAllToClipboard();
        await component.copySelectedToClipboard();
        component.focusedCell.set({ rowIndex: 0, columnKey: 'name' });
        await component.copyCellToClipboard();
        expect(writeText).not.toHaveBeenCalled();
        vi.unstubAllGlobals();
    });

    it('copyCellToClipboard is a no-op when no cell is focused', async () => {
        const writeText = vi.fn<(text: string) => Promise<void>>(async () => undefined);
        vi.stubGlobal('navigator', { clipboard: { writeText } });
        component.focusedCell.set(null);
        await component.copyCellToClipboard();
        expect(writeText).not.toHaveBeenCalled();
        vi.unstubAllGlobals();
    });

    it('copyCellToClipboard copies the focused cell value', async () => {
        const writeText = vi.fn<(text: string) => Promise<void>>(async () => undefined);
        vi.stubGlobal('navigator', { clipboard: { writeText } });
        component.focusedCell.set({ rowIndex: 2, columnKey: 'name' });
        await component.copyCellToClipboard();
        expect(writeText).toHaveBeenCalledWith('Charlie');
        vi.unstubAllGlobals();
    });
});

@Component({
    selector: 'test-score-badge',
    template: '<span>{{ score() }} pts</span>',
})
class ScoreBadgeComponent {
    readonly score = input(0);
}

describe('DataTableComponent - getCellStringValue', () => {
    let fixture: ComponentFixture<DataTableComponent<NumRow>>;
    let component: DataTableComponent<NumRow>;

    beforeEach(async () => {
        ({ fixture, component } = await makeNumTable());
    });

    it('exports the rendered text of a component-rendered column, not its raw value, whatever characters the row id holds', () => {
        const col: ColumnDef<NumRow> = {
            accessorKey: 'score',
            header: 'Score',
            component: ScoreBadgeComponent,
            componentInputs: (row) => ({ score: row.score }),
        };
        // ids a selector must quote: a leading digit, a Windows path with quotes, a multi-line key
        const rows: NumRow[] = [
            { id: '1', name: 'Alpha', score: 30 },
            { id: String.raw`C:\exports\"Q1"`, name: 'Path', score: 12 },
            { id: 'batch 7\nretry', name: 'Multi-line', score: 5 },
        ];
        fixture.componentRef.setInput('data', rows);
        fixture.componentRef.setInput('columns', [NUM_COLUMNS[0], col]);
        fixture.detectChanges();

        expect(rows.map((row) => component.getCellStringValue(row, col))).toEqual(['30 pts', '12 pts', '5 pts']);
        expect(component.getExportData()[1]).toEqual(['1', '30 pts']);
    });

    it('falls back to the raw value for a row that is not rendered', () => {
        const col: ColumnDef<NumRow> = {
            accessorKey: 'score',
            header: 'Score',
            component: ScoreBadgeComponent,
            componentInputs: (row) => ({ score: row.score }),
        };
        fixture.componentRef.setInput('columns', [NUM_COLUMNS[0], col]);
        fixture.detectChanges();

        expect(component.getCellStringValue({ id: '99', name: 'Ghost', score: 7 }, col)).toBe('7');
    });

    it('uses the cell renderer when provided', () => {
        const col: ColumnDef<NumRow> = { accessorKey: 'score', header: 'Score', cell: (r) => `$${r.score}` };
        expect(component.getCellStringValue(NUM_DATA[0], col)).toBe('$30');
    });

    it('returns empty string for null/undefined values', () => {
        const col: ColumnDef<NumRow> = { accessorKey: 'missing' as keyof NumRow, header: 'X' };
        expect(component.getCellStringValue({ id: '9', name: 'N', score: 1 }, col)).toBe('');
    });

    it('serialises plain objects via JSON', () => {
        const col: ColumnDef<NumRow> = { accessorKey: 'name', header: 'N', accessorFn: () => ({ a: 1 }) };
        expect(component.getCellStringValue(NUM_DATA[0], col)).toBe('{"a":1}');
    });

    it('uses a custom toString on object values', () => {
        const col: ColumnDef<NumRow> = {
            accessorKey: 'name', header: 'N',
            accessorFn: () => ({ toString: () => 'CUSTOM' }),
        };
        expect(component.getCellStringValue(NUM_DATA[0], col)).toBe('CUSTOM');
    });
});

describe('DataTableComponent - Cell click / dblclick / touch editing', () => {
    let component: DataTableComponent<NumRow>;

    beforeEach(async () => {
        ({ component } = await makeNumTable());
    });

    it('onCellClick focuses the clicked cell', () => {
        const evt = { stopPropagation: vi.fn() } as unknown as Event;
        component.onCellClick(1, { accessorKey: 'name', header: 'Name' } as ColumnDef<NumRow>, evt);
        expect(component.focusedCell()).toEqual({ rowIndex: 1, columnKey: 'name' });
    });

    it('onCellClick ignores special columns', () => {
        const evt = { stopPropagation: vi.fn() } as unknown as Event;
        component.onCellClick(1, { accessorKey: '_selection', header: '' } as ColumnDef<NumRow>, evt);
        expect(component.focusedCell()).toBeNull();
    });

    it('onCellDblClick starts editing an editable cell', () => {
        const evt = { stopPropagation: vi.fn() } as unknown as Event;
        component.onCellDblClick(0, NUM_COLUMNS[1], evt);
        expect(component.editingCell()).toEqual({ rowIndex: 0, columnKey: 'name' });
    });

    it('onCellDblClick ignores special columns and lets the event propagate to their controls', () => {
        const evt = new MouseEvent('dblclick', { bubbles: true });
        const stopPropagation = vi.spyOn(evt, 'stopPropagation');
        component.onCellDblClick(0, { accessorKey: '_actions', header: '' } as ColumnDef<NumRow>, evt);
        expect(component.editingCell()).toBeNull();
        expect(stopPropagation).not.toHaveBeenCalled();
    });

    it('onCellTouchEnd ignores a double-tap on special columns and leaves its default action alone', () => {
        const expander = { accessorKey: '_expander', header: '' } as ColumnDef<NumRow>;
        component.onCellTouchEnd(new Event('touchend', { cancelable: true }) as TouchEvent, 0, expander);
        const secondTap = new Event('touchend', { cancelable: true }) as TouchEvent;
        component.onCellTouchEnd(secondTap, 0, expander);
        expect(component.editingCell()).toBeNull();
        expect(secondTap.defaultPrevented).toBe(false);
    });

    it('double-tap on a cell starts editing; single tap does not', () => {
        const makeTouch = () => ({ preventDefault: vi.fn() } as unknown as TouchEvent);
        component.onCellTouchEnd(makeTouch(), 0, NUM_COLUMNS[1]);
        expect(component.editingCell()).toBeNull();
        // Second tap on the same cell within the delay window
        component.onCellTouchEnd(makeTouch(), 0, NUM_COLUMNS[1]);
        expect(component.editingCell()).toEqual({ rowIndex: 0, columnKey: 'name' });
    });

    it('onTableClick clears the focused cell', () => {
        component.focusedCell.set({ rowIndex: 1, columnKey: 'name' });
        component.onTableClick();
        expect(component.focusedCell()).toBeNull();
    });
});

describe('DataTableComponent - Keyboard navigation extras', () => {
    let fixture: ComponentFixture<DataTableComponent<NumRow>>;
    let component: DataTableComponent<NumRow>;

    beforeEach(async () => {
        ({ fixture, component } = await makeNumTable());
    });

    it('initialises focus on first ArrowDown when nothing is focused', () => {
        expect(component.focusedCell()).toBeNull();
        component.onTableKeydown(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
        expect(component.focusedCell()).toEqual({ rowIndex: 0, columnKey: 'id' });
    });

    it('End moves to the last column of the row', () => {
        component.focusedCell.set({ rowIndex: 0, columnKey: 'id' });
        component.onTableKeydown(new KeyboardEvent('keydown', { key: 'End' }));
        expect(component.focusedCell()?.columnKey).toBe('score');
    });

    it('Ctrl+End jumps to the last row last column', () => {
        component.focusedCell.set({ rowIndex: 0, columnKey: 'id' });
        component.onTableKeydown(new KeyboardEvent('keydown', { key: 'End', ctrlKey: true }));
        expect(component.focusedCell()).toEqual({ rowIndex: 4, columnKey: 'score' });
    });

    it('Home (no ctrl) moves to first column, same row', () => {
        component.focusedCell.set({ rowIndex: 3, columnKey: 'score' });
        component.onTableKeydown(new KeyboardEvent('keydown', { key: 'Home' }));
        expect(component.focusedCell()).toEqual({ rowIndex: 3, columnKey: 'id' });
    });

    it('PageDown / PageUp move by the number of whole rows that fit in the viewport', () => {
        const rows: NumRow[] = Array.from({ length: 30 }, (...[, i]) => ({ id: String(i + 1), name: `Person ${i + 1}`, score: i }));
        fixture.componentRef.setInput('data', rows);
        fixture.componentRef.setInput('paginationState', { pageIndex: 0, pageSize: 50 });
        fixture.detectChanges();
        // 130px viewport / 40px rows: 3 whole rows fit.
        const container = component.scrollContainerRef()!.nativeElement;
        Object.defineProperty(container, 'clientHeight', { value: 130, configurable: true });

        component.focusedCell.set({ rowIndex: 5, columnKey: 'name' });
        component.onTableKeydown(new KeyboardEvent('keydown', { key: 'PageDown' }));
        expect(component.focusedCell()).toEqual({ rowIndex: 8, columnKey: 'name' });
        component.onTableKeydown(new KeyboardEvent('keydown', { key: 'PageUp' }));
        expect(component.focusedCell()).toEqual({ rowIndex: 5, columnKey: 'name' });
    });

    it('ArrowLeft clamps at the first column', () => {
        component.focusedCell.set({ rowIndex: 0, columnKey: 'id' });
        component.onTableKeydown(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
        expect(component.focusedCell()?.columnKey).toBe('id');
    });

    it('ArrowUp/ArrowRight move within bounds and clamp at the last column', () => {
        component.focusedCell.set({ rowIndex: 2, columnKey: 'id' });
        component.onTableKeydown(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
        expect(component.focusedCell()?.rowIndex).toBe(1);

        component.focusedCell.set({ rowIndex: 0, columnKey: 'score' });
        component.onTableKeydown(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
        expect(component.focusedCell()?.columnKey).toBe('score');
    });

    it('Tab is prevented while it moves the focused cell and released at the grid edge so focus can leave', () => {
        const press = (shiftKey: boolean) => {
            const event = new KeyboardEvent('keydown', { key: 'Tab', shiftKey, cancelable: true });
            component.onTableKeydown(event);
            return event;
        };

        component.focusedCell.set({ rowIndex: 0, columnKey: 'score' });
        expect(press(false).defaultPrevented).toBe(true);
        expect(component.focusedCell()).toEqual({ rowIndex: 1, columnKey: 'id' });

        component.focusedCell.set({ rowIndex: 4, columnKey: 'score' });
        expect(press(false).defaultPrevented).toBe(false);
        expect(component.focusedCell()).toEqual({ rowIndex: 4, columnKey: 'score' });

        component.focusedCell.set({ rowIndex: 0, columnKey: 'id' });
        expect(press(true).defaultPrevented).toBe(false);
        expect(component.focusedCell()).toEqual({ rowIndex: 0, columnKey: 'id' });
    });

    it('ArrowLeft/ArrowRight move visually: in an RTL grid they swap, Home/End/Tab stay in column order', () => {
        const press = (key: string) => component.onTableKeydown(new KeyboardEvent('keydown', { key, cancelable: true }));
        component.focusedCell.set({ rowIndex: 1, columnKey: 'name' });
        press('ArrowRight');
        expect(component.focusedCell()?.columnKey).toBe('score');

        fixture.nativeElement.setAttribute('dir', 'rtl');
        fixture.nativeElement.style.direction = 'rtl';
        component.focusedCell.set({ rowIndex: 1, columnKey: 'name' });
        press('ArrowRight');
        expect(component.focusedCell()?.columnKey).toBe('id');
        component.focusedCell.set({ rowIndex: 1, columnKey: 'name' });
        press('ArrowLeft');
        expect(component.focusedCell()?.columnKey).toBe('score');

        component.focusedCell.set({ rowIndex: 1, columnKey: 'name' });
        press('Tab');
        expect(component.focusedCell()?.columnKey).toBe('score');
        press('Home');
        expect(component.focusedCell()?.columnKey).toBe('id');
    });

    it('Shift+Tab wraps to previous row last column', () => {
        component.focusedCell.set({ rowIndex: 1, columnKey: 'id' });
        component.onTableKeydown(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true }));
        expect(component.focusedCell()).toEqual({ rowIndex: 0, columnKey: 'score' });
    });

    it('Shift+Tab from a mid-row cell moves to the previous column in the same row', () => {
        component.focusedCell.set({ rowIndex: 1, columnKey: 'score' });
        component.onTableKeydown(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true }));
        expect(component.focusedCell()).toEqual({ rowIndex: 1, columnKey: 'name' });
    });

    it('Shift+Tab at the first cell of the first row stays put', () => {
        component.focusedCell.set({ rowIndex: 0, columnKey: 'id' });
        component.onTableKeydown(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true }));
        expect(component.focusedCell()).toEqual({ rowIndex: 0, columnKey: 'id' });
    });

    it('ignores unhandled keys and editing-blocked navigation', () => {
        component.focusedCell.set({ rowIndex: 0, columnKey: 'id' });
        component.onTableKeydown(new KeyboardEvent('keydown', { key: 'q' }));
        expect(component.focusedCell()).toEqual({ rowIndex: 0, columnKey: 'id' });

        component.editingCell.set({ rowIndex: 0, columnKey: 'id' });
        component.onTableKeydown(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
        expect(component.focusedCell()).toEqual({ rowIndex: 0, columnKey: 'id' });
        component.editingCell.set(null);
    });

    it('Tab with nothing focused starts focus at the first cell; other nav keys are ignored', () => {
        component.focusedCell.set(null);
        component.onTableKeydown(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
        expect(component.focusedCell()).toBeNull();

        component.onTableKeydown(new KeyboardEvent('keydown', { key: 'Tab' }));
        expect(component.focusedCell()).toEqual({ rowIndex: 0, columnKey: 'id' });
    });

    it('handleNavigationKeydown is a no-op when there are no rows to navigate', () => {
        fixture.componentRef.setInput('data', []);
        fixture.detectChanges();
        component.focusedCell.set(null);
        component.onTableKeydown(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
        expect(component.focusedCell()).toBeNull();
    });

    it('computeNextCell falls back to the current row/col for a key with no defined navigation behavior', () => {
        const computeNextCell = (component as unknown as {
            computeNextCell: (
                key: string, shiftKey: boolean, ctrlKey: boolean,
                rowIndex: number, colIndex: number, colKeys: string[], totalRows: number,
            ) => { row: number; col: number };
        }).computeNextCell.bind(component);
        const result = computeNextCell('Unhandled', false, false, 2, 1, ['id', 'name', 'score'], 5);
        expect(result).toEqual({ row: 2, col: 1 });
    });

    it('findNextEnabledRow falls back to the current row when every other row is disabled', () => {
        fixture.componentRef.setInput('isRowDisabled', (r: NumRow) => r.id !== '1');
        fixture.detectChanges();
        component.focusedCell.set({ rowIndex: 0, columnKey: 'id' });
        component.onTableKeydown(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
        expect(component.focusedCell()?.rowIndex).toBe(0);
    });

    it('F2 starts editing the focused editable cell', () => {
        component.focusedCell.set({ rowIndex: 0, columnKey: 'name' });
        component.onTableKeydown(new KeyboardEvent('keydown', { key: 'F2' }));
        expect(component.editingCell()).toEqual({ rowIndex: 0, columnKey: 'name' });
    });

    it('Ctrl+C copies the focused cell to the clipboard', () => {
        const writeText = vi.fn<(text: string) => Promise<void>>(async () => undefined);
        vi.stubGlobal('navigator', { clipboard: { writeText } });
        component.focusedCell.set({ rowIndex: 2, columnKey: 'name' });
        const evt = new KeyboardEvent('keydown', { key: 'c', ctrlKey: true });
        component.onTableKeydown(evt);
        expect(writeText).toHaveBeenCalledWith('Charlie');
        vi.unstubAllGlobals();
    });

    it('Ctrl+C copies a selected cell range', async () => {
        fixture.componentRef.setInput('enableCellRangeSelection', true);
        fixture.detectChanges();
        const writeText = vi.fn<(text: string) => Promise<void>>(async () => undefined);
        vi.stubGlobal('navigator', { clipboard: { writeText } });

        component.cellRange.set({ startRow: 0, startCol: 'id', endRow: 1, endCol: 'name' });
        component.onTableKeydown(new KeyboardEvent('keydown', { key: 'c', ctrlKey: true }));
        await Promise.resolve();
        const text = writeText.mock.calls[0][0] as string;
        expect(text).toBe('1\tAlice\n2\tBob');
        vi.unstubAllGlobals();
    });

    it('copyCellRangeToClipboard skips rows past the end of the data', async () => {
        fixture.componentRef.setInput('enableCellRangeSelection', true);
        fixture.detectChanges();
        const writeText = vi.fn<(text: string) => Promise<void>>(async () => undefined);
        vi.stubGlobal('navigator', { clipboard: { writeText } });

        component.cellRange.set({ startRow: 0, startCol: 'id', endRow: 50, endCol: 'name' });
        await component.copyCellRangeToClipboard();
        const text = writeText.mock.calls[0][0] as string;
        expect(text.split('\n')).toHaveLength(NUM_DATA.length);
        vi.unstubAllGlobals();
    });

    it('Ctrl+C falls back to selected rows when no cell is focused', async () => {
        fixture.componentRef.setInput('enableRowSelection', true);
        fixture.detectChanges();
        component.rowSelection.set({ '1': true });
        fixture.detectChanges();

        const writeText = vi.fn<(text: string) => Promise<void>>(async () => undefined);
        vi.stubGlobal('navigator', { clipboard: { writeText } });
        component.onTableKeydown(new KeyboardEvent('keydown', { key: 'c', ctrlKey: true }));
        await Promise.resolve();
        expect(writeText).toHaveBeenCalled();
        const text = writeText.mock.calls[0][0] as string;
        expect(text).toContain('Alice');
        vi.unstubAllGlobals();
    });

    it('Ctrl+C is a no-op when nothing is focused, ranged, or selected', () => {
        const writeText = vi.fn<(text: string) => Promise<void>>(async () => undefined);
        vi.stubGlobal('navigator', { clipboard: { writeText } });
        component.focusedCell.set(null);
        component.cellRange.set(null);
        component.onTableKeydown(new KeyboardEvent('keydown', { key: 'c', ctrlKey: true }));
        expect(writeText).not.toHaveBeenCalled();
        vi.unstubAllGlobals();
    });

    it('Ctrl+C is a no-op when enableCopy is false', () => {
        fixture.componentRef.setInput('enableCopy', false);
        fixture.detectChanges();
        const writeText = vi.fn<(text: string) => Promise<void>>(async () => undefined);
        vi.stubGlobal('navigator', { clipboard: { writeText } });
        component.cellRange.set({ startRow: 0, startCol: 'id', endRow: 1, endCol: 'name' });
        component.onTableKeydown(new KeyboardEvent('keydown', { key: 'c', ctrlKey: true }));
        expect(writeText).not.toHaveBeenCalled();
        vi.unstubAllGlobals();
    });

    it('copyCellRangeToClipboard is a no-op when there is no active range', async () => {
        const writeText = vi.fn<(text: string) => Promise<void>>(async () => undefined);
        vi.stubGlobal('navigator', { clipboard: { writeText } });
        component.cellRange.set(null);
        await component.copyCellRangeToClipboard();
        expect(writeText).not.toHaveBeenCalled();
        vi.unstubAllGlobals();
    });
});

describe('DataTableComponent - Inline edit keyboard flow', () => {
    let fixture: ComponentFixture<DataTableComponent<NumRow>>;
    let component: DataTableComponent<NumRow>;

    beforeEach(async () => {
        ({ fixture, component } = await makeNumTable());
        fixture.componentRef.setInput('columns', [
            { accessorKey: 'id', header: 'ID' },
            { accessorKey: 'name', header: 'Name', editable: true, valueSetter: (r: NumRow, v: unknown) => ({ ...r, name: String(v) }) },
            { accessorKey: 'score', header: 'Score', editable: true, valueSetter: (r: NumRow, v: unknown) => ({ ...r, score: Number(v) }) },
        ]);
        fixture.detectChanges();
    });

    it('Enter commits the edit', () => {
        component.startEditing(0, 'name');
        component.onEditValueChange('Renamed');
        component.onEditKeydown(new KeyboardEvent('keydown', { key: 'Enter' }));
        expect(component.editingCell()).toBeNull();
        expect(component.data()[0].name).toBe('Renamed');
    });

    it('Escape cancels the edit', () => {
        component.startEditing(0, 'name');
        component.onEditValueChange('Throwaway');
        component.onEditKeydown(new KeyboardEvent('keydown', { key: 'Escape' }));
        expect(component.editingCell()).toBeNull();
        expect(component.data()[0].name).toBe('Alice');
    });

    it('Tab commits and advances editing into the next editable cell', () => {
        component.focusedCell.set({ rowIndex: 0, columnKey: 'name' });
        component.startEditing(0, 'name');
        component.onEditValueChange('Edited');
        component.onEditKeydown(new KeyboardEvent('keydown', { key: 'Tab' }));
        expect(component.data()[0].name).toBe('Edited');
        // focus advanced to score column, which is editable -> editing started
        expect(component.focusedCell()?.columnKey).toBe('score');
        expect(component.editingCell()).toEqual({ rowIndex: 0, columnKey: 'score' });
    });

    it('a rejected edit keeps the editor open and reports its message on that cell only', () => {
        const nameCol: ColumnDef<NumRow> = {
            accessorKey: 'name',
            header: 'Name',
            editable: true,
            editValidator: (v: unknown) => String(v).trim() !== '' || 'Name is required',
        };
        fixture.componentRef.setInput('columns', [{ accessorKey: 'id', header: 'ID' }, nameCol]);
        fixture.detectChanges();

        component.startEditing(0, 'name');
        component.onEditValueChange('  ');
        component.onEditKeydown(new KeyboardEvent('keydown', { key: 'Enter' }));

        expect(component.editingCell()).toEqual({ rowIndex: 0, columnKey: 'name' });
        expect(component.data()[0].name).toBe('Alice');
        expect(component.editErrorFor(0, nameCol)).toBe('Name is required');
        expect(component.editErrorFor(1, nameCol)).toBeNull();
    });

    it('Tab in the editor of the last cell commits but is not prevented, so focus can leave the grid', () => {
        component.focusedCell.set({ rowIndex: 4, columnKey: 'score' });
        component.startEditing(4, 'score');
        component.onEditValueChange('99');
        const event = new KeyboardEvent('keydown', { key: 'Tab', cancelable: true });
        component.onEditKeydown(event);
        expect(event.defaultPrevented).toBe(false);
        expect(component.editingCell()).toBeNull();
        expect(component.data()[4].score).toBe(99);
    });

    it('Tab with nothing focused still commits the edit', () => {
        component.startEditing(0, 'name');
        component.focusedCell.set(null);
        component.onEditValueChange('Tabbed');
        component.onEditKeydown(new KeyboardEvent('keydown', { key: 'Tab' }));
        expect(component.data()[0].name).toBe('Tabbed');
        expect(component.editingCell()).toBeNull();
        expect(component.focusedCell()).toBeNull();
    });
});


describe('DataTableComponent - Cell flash', () => {
    let fixture: ComponentFixture<DataTableComponent<NumRow>>;
    let component: DataTableComponent<NumRow>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({ imports: [DataTableComponent] }).compileComponents();
        fixture = TestBed.createComponent(DataTableComponent<NumRow>);
        component = fixture.componentInstance;
        fixture.componentRef.setInput('data', structuredClone(NUM_DATA));
        fixture.componentRef.setInput('columns', NUM_COLUMNS);
        fixture.componentRef.setInput('enableCellFlash', true);
        fixture.componentRef.setInput('getRowId', (r: NumRow) => r.id);
        fixture.detectChanges();
    });

    /** The `data-flash` of the rendered cell, `''` when it is not flashing. Row ids are 1-based row numbers. */
    const flashOf = (rowId: string, column: string): string => {
        fixture.detectChanges();
        const cell = fixture.nativeElement.querySelector(
            `[data-row-index="${Number(rowId) - 1}"] [data-column="${column}"]`) as HTMLElement;
        return cell.dataset['flash'] ?? '';
    };

    // A duration that is not above 0 has no pulse to run, and must not break the update.
    it.each([500, -1, Number.NaN])('flashes "up" on an increase and "down" on a decrease, cellFlashDuration %s', (duration) => {
        fixture.componentRef.setInput('cellFlashDuration', duration);
        const next = structuredClone(NUM_DATA);
        next[0] = { ...next[0], score: 999 }; // Alice 30 -> 999 (up)
        next[1] = { ...next[1], score: 1 };   // Bob 10 -> 1 (down)
        component.data.set(next);
        fixture.detectChanges();

        expect(flashOf('1', 'score')).toBe('up');
        expect(flashOf('2', 'score')).toBe('down');
    });

    it('flashes "changed" unless one number became a bigger or a smaller one', () => {
        const next = structuredClone(NUM_DATA);
        next[0] = { ...next[0], name: 'Alicia' };
        // Cleared, blanked, and rewritten as the same number in another type.
        next[1] = { ...next[1], score: null as unknown as number };
        next[2] = { ...next[2], score: '' as unknown as number };
        next[3] = { ...next[3], score: '20.0' as unknown as number };
        component.data.set(next);
        fixture.detectChanges();
        expect([flashOf('1', 'name'), flashOf('2', 'score'), flashOf('3', 'score'), flashOf('4', 'score')])
            .toEqual(['changed', 'changed', 'changed', 'changed']);
    });

    it('does not flash the cells that did not change', () => {
        const next = structuredClone(NUM_DATA);
        next[0] = { ...next[0], score: 999 };
        component.data.set(next);
        fixture.detectChanges();

        expect(flashOf('1', 'score')).toBe('up');
        expect(flashOf('1', 'name')).toBe('');
        expect(flashOf('2', 'score')).toBe('');
    });

    it('skips columns with enableCellFlash=false and special (underscore-prefixed) accessor keys', () => {
        let reads = 0;
        /** An opted-out column may hold something large: its content is never walked. */
        const history = { get entries(): string[] { reads++; return []; } };
        fixture.componentRef.setInput('columns', [
            { accessorKey: 'id', header: 'ID' },
            { accessorKey: 'name', header: 'Name' },
            { accessorKey: 'score', header: 'Score', enableCellFlash: false },
            {
                accessorKey: 'history' as keyof NumRow, header: 'History', enableCellFlash: false,
                accessorFn: () => history, cell: () => '',
            },
            { accessorKey: '_internal' as keyof NumRow, header: 'Internal', accessorFn: (r: NumRow) => r.score },
        ] as ColumnDef<NumRow>[]);
        fixture.detectChanges();

        const next = structuredClone(NUM_DATA);
        next[0] = { ...next[0], score: 999 };
        component.data.set(next);
        fixture.detectChanges();

        expect(flashOf('1', 'score')).toBe('');
        expect(flashOf('1', '_internal')).toBe('');
        expect(reads).toBe(0);
    });

    it('gives every changed cell its own full window, restarted by a repeat change', () => {
        vi.useFakeTimers();
        try {
            fixture.componentRef.setInput('cellFlashDuration', 50);
            const rows = structuredClone(NUM_DATA);
            const change = (index: number, score: number): void => {
                rows[index] = { ...rows[index], score };
                component.data.set([...rows]);
                fixture.detectChanges();
            };
            const flashes = (): string[] => [flashOf('1', 'score'), flashOf('2', 'score')];

            change(0, 999);
            vi.advanceTimersByTime(30);
            change(1, 999);
            expect(flashes()).toEqual(['up', 'up']);
            change(0, 1000);
            expect(flashes()).toEqual(['up', 'up']);
            change(0, 1);

            vi.advanceTimersByTime(40);
            expect(flashes()).toEqual(['down', 'up']);
            vi.advanceTimersByTime(10);
            expect(flashes()).toEqual(['', '']);
        } finally {
            vi.useRealTimers();
        }
    });

    it('compares what a re-fetched cell holds, reading dotted keys as the table renders them', () => {
        /** A decimal library's shape: both `valueOf` and `toJSON` give the digits as a string. */
        class Decimal {
            constructor(private readonly digits: string) {}
            valueOf(): string { return this.digits; }
            toJSON(): string { return this.digits; }
        }
        /** Nothing to read from outside: serialized, every instance is `{}`. */
        class Account {
            readonly #owner: string;
            constructor(owner: string) { this.#owner = owner; }
            toString(): string { return this.#owner; }
        }
        /** As Temporal objects do, refuses to become a primitive. */
        class Instant {
            valueOf(): never { throw new TypeError('use compare()'); }
        }
        const kept = new Account('Ada');
        const cyclic: { self?: unknown } = {};
        cyclic.self = cyclic;
        /** A fetch of its own: one object it refers to twice. */
        const lines = (line = { qty: 1 }) => [line, line];
        const fetch = (changed: boolean) => ({
            id: '1',
            history: [new Date('2026-01-05')],
            lines: lines(),
            codes: [changed ? '7' : 7],
            placed: new Date('2026-01-05'),
            shipped: new Date(changed ? '2026-01-09' : '2026-01-06'),
            ratio: Number.NaN,
            quote: { price: changed ? 11 : 10 },
            tags: ['rush'],
            meta: changed ? { b: 2, a: 1 } : { a: 1, b: 2 },
            roles: new Set(changed ? ['write', 'read'] : ['read', 'write']),
            labels: new Set(changed ? ['a', 'b'] : ['a']),
            prices: new Map(changed ? [['eur', 2], ['usd', 1]] : [['usd', 1], ['eur', 2]]),
            stock: new Map([['berlin', changed ? 4 : 5]]),
            filters: { picked: new Set([changed ? 'open' : 'closed']) },
            total: new Decimal(changed ? '10.25' : '9.50'),
            fee: new Decimal('2.00'),
            owner: new Account(changed ? 'Grace' : 'Ada'),
            reviewer: kept,
            due: new Instant(),
            node: cyclic,
        });
        const expected = {
            history: '', lines: '', codes: 'changed', placed: '', shipped: 'up', ratio: '', 'quote.price': 'up', tags: '', meta: '', roles: '', labels: 'changed',
            prices: '', stock: 'changed', filters: 'changed', total: 'up', fee: '', owner: 'changed', reviewer: '',
            due: 'changed', node: '',
        };
        fixture.componentRef.setInput('columns', Object.keys(expected).map(key => ({ accessorKey: key, header: key, cell: () => key })));
        fixture.componentRef.setInput('data', [fetch(false)]);
        fixture.componentRef.setInput('enableCellFlash', false);
        fixture.detectChanges();
        fixture.componentRef.setInput('enableCellFlash', true);
        fixture.detectChanges();

        fixture.componentRef.setInput('data', [fetch(true)]);

        expect(Object.fromEntries(Object.keys(expected).map(column => [column, flashOf('1', column)]))).toEqual(expected);
    });

    it('flashes a changed sub-row', () => {
        const child = { id: '8', name: 'Child', score: 1 };
        /** As an API marks a leaf: `children` holds something that is no list. */
        const leaf = { id: '9', name: 'Leaf', score: 1, children: false };
        const tree = (score: number) => [{
            id: '7', name: 'Parent', score: 5, owner: { name: `Ada ${score}` }, children: [
                // From the second fetch the child has an owner too: nothing was there to have changed from.
                { ...child, score, ...(score > 1 && { owner: { name: 'Bo' } }) },
                { ...leaf, score },
            ],
        }];
        /** Written for parent rows, whose cells alone call it: a leaf has no owner, and a template draws its cell. */
        const owner = {
            accessorKey: 'owner' as keyof NumRow, header: 'Owner', cell: () => '',
            accessorFn: (row: NumRow) => (row as unknown as { owner: { name: string } }).owner.name,
        };
        fixture.componentRef.setInput('columns', [...NUM_COLUMNS, owner]);
        fixture.componentRef.setInput('enableSubRows', true);
        fixture.componentRef.setInput('data', tree(1));
        fixture.detectChanges();

        fixture.componentRef.setInput('data', tree(2));
        fixture.detectChanges();

        expect(Array.from(component.flashingCells(), ([key, flash]) => [key, flash.direction])).toEqual([['7:owner', 'changed'], ['8:score', 'up'], ['9:score', 'up']]);
    });

    it('drops its tints when turned off, and does not flash what changed meanwhile', () => {
        const change = (score: number): void => {
            const next = structuredClone(NUM_DATA);
            next[0] = { ...next[0], score };
            component.data.set(next);
            fixture.detectChanges();
        };
        change(999);

        fixture.componentRef.setInput('enableCellFlash', false);
        expect(flashOf('1', 'score')).toBe('');

        change(1);
        fixture.componentRef.setInput('enableCellFlash', true);
        expect(flashOf('1', 'score')).toBe('');
    });

    it('does not flash a column that was just added', () => {
        fixture.componentRef.setInput('columns', NUM_COLUMNS.filter(col => col.accessorKey !== 'score'));
        fixture.detectChanges();

        fixture.componentRef.setInput('columns', NUM_COLUMNS);

        expect(flashOf('1', 'score')).toBe('');
    });

    // Scaled like the flash animation; at --motion 0 the still tint keeps the full window.
    it.each([
        { motion: '1', window: 50 },
        { motion: '1.5', window: 75 },
        { motion: '0', window: 50 },
    ])('clears flashingCells once cellFlashDuration x --motion $motion elapses', ({ motion, window }) => {
        vi.useFakeTimers();
        document.documentElement.style.setProperty('--motion', motion);
        try {
            fixture.componentRef.setInput('cellFlashDuration', 50);
            const next = structuredClone(NUM_DATA);
            next[0] = { ...next[0], score: 999 };
            component.data.set(next);
            fixture.detectChanges();

            expect(flashOf('1', 'score')).toBe('up');

            vi.advanceTimersByTime(window - 1);
            expect(flashOf('1', 'score')).toBe('up');

            vi.advanceTimersByTime(1);
            expect(flashOf('1', 'score')).toBe('');
        } finally {
            document.documentElement.style.removeProperty('--motion');
            vi.useRealTimers();
        }
    });

    it('flashes cells whose value comes from an accessorFn', () => {
        fixture.componentRef.setInput('columns', [
            { accessorKey: 'id', header: 'ID' },
            { accessorKey: 'score', header: 'Score', accessorFn: (r: NumRow) => r.score * 2 },
        ] as ColumnDef<NumRow>[]);
        fixture.detectChanges();

        const next = structuredClone(NUM_DATA);
        next[0] = { ...next[0], score: 999 };
        component.data.set(next);
        fixture.detectChanges();

        expect(flashOf('1', 'score')).toBe('up');
    });
});

describe('DataTableComponent - Row drag reorder', () => {
    let fixture: ComponentFixture<DataTableComponent<NumRow>>;
    let component: DataTableComponent<NumRow>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({ imports: [DataTableComponent] }).compileComponents();
        fixture = TestBed.createComponent(DataTableComponent<NumRow>);
        component = fixture.componentInstance;
        fixture.componentRef.setInput('data', structuredClone(NUM_DATA));
        fixture.componentRef.setInput('columns', NUM_COLUMNS);
        fixture.componentRef.setInput('enableRowDrag', true);
        fixture.componentRef.setInput('getRowId', (r: NumRow) => r.id);
        fixture.componentRef.setInput('showPagination', false);
        fixture.detectChanges();
    });

    function makeRowEl(top: number, height: number): HTMLElement {
        return {
            getBoundingClientRect: () => ({ top, height, bottom: top + height, left: 0, width: 100 }),
        } as unknown as HTMLElement;
    }

    function startDrag(row: NumRow = NUM_DATA[0]): void {
        component.onRowDragStart({ dataTransfer: { effectAllowed: '', setData: vi.fn() } } as unknown as DragEvent, row);
    }

    /** A dragover on the 40px row at y=100; the default clientY lands in its lower half ('below'). */
    function dragOverEvent(clientY = 135): DragEvent {
        return {
            currentTarget: makeRowEl(100, 40),
            clientY,
            dataTransfer: { dropEffect: '' },
            preventDefault: vi.fn(),
            stopPropagation: vi.fn(),
        } as unknown as DragEvent;
    }

    function dropEvent(): DragEvent {
        return { preventDefault: vi.fn(), stopPropagation: vi.fn() } as unknown as DragEvent;
    }

    /** A fake scroll container 500px tall whose rAF-driven auto-scroll runs synchronously. */
    function mockAutoScrollContainer(): { container: HTMLElement; restore: () => void } {
        const container = { scrollTop: 100, getBoundingClientRect: () => ({ top: 0, bottom: 500 }) } as unknown as HTMLElement;
        vi.spyOn(component, 'scrollContainerRef').mockReturnValue({ nativeElement: container } as never);
        vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((cb: FrameRequestCallback) => {
            cb(0);
            return 1;
        });
        return { container, restore: () => vi.restoreAllMocks() };
    }

    it('onRowDragStart sets draggedRowId and dataTransfer payload', () => {
        const setData = vi.fn();
        const event = { dataTransfer: { effectAllowed: '', setData } } as unknown as DragEvent;
        component.onRowDragStart(event, NUM_DATA[0]);
        expect(component.draggedRowId()).toBe('1');
        expect(setData).toHaveBeenCalledWith('text/plain', '1');
    });

    it('onRowDragOver records drop index/position and isRowBeingDragged reflects state', () => {
        const setData = vi.fn();
        component.onRowDragStart({ dataTransfer: { effectAllowed: '', setData } } as unknown as DragEvent, NUM_DATA[0]);
        expect(component.isRowBeingDragged(NUM_DATA[0])).toBe(true);

        const overEvent = {
            currentTarget: makeRowEl(100, 40),
            clientY: 135, // > 0.5 of the row -> 'below'
            dataTransfer: { dropEffect: '' },
            preventDefault: vi.fn(),
            stopPropagation: vi.fn(),
        } as unknown as DragEvent;
        component.onRowDragOver(overEvent, 2);
        expect(component.getDropEdge(2)).toBe('bottom');
    });

    it('computes a live drag-preview reorder of the data', () => {
        const setData = vi.fn();
        component.onRowDragStart({ dataTransfer: { effectAllowed: '', setData } } as unknown as DragEvent, NUM_DATA[0]);
        component.onRowDragOver({
            currentTarget: makeRowEl(100, 40),
            clientY: 135,
            dataTransfer: { dropEffect: '' },
            preventDefault: vi.fn(),
            stopPropagation: vi.fn(),
        } as unknown as DragEvent, 2);

        const preview = component.dragPreviewData();
        expect(preview).not.toBeNull();
        // Alice moved below index 2 (Charlie) -> order: Bob, Charlie, Alice, David, Eve
        expect(preview!.map((r) => r.name)).toEqual(['Bob', 'Charlie', 'Alice', 'David', 'Eve']);
    });

    function dragFirstRowBelowIndexTwo(): void {
        const setData = vi.fn();
        component.onRowDragStart({ dataTransfer: { effectAllowed: '', setData } } as unknown as DragEvent, NUM_DATA[0]);
        component.onRowDragOver({
            currentTarget: makeRowEl(100, 40),
            clientY: 135,
            dataTransfer: { dropEffect: '' },
            preventDefault: vi.fn(),
            stopPropagation: vi.fn(),
        } as unknown as DragEvent, 2);
        component.onRowDrop({ preventDefault: vi.fn(), stopPropagation: vi.fn() } as unknown as DragEvent);
    }

    it('localReorder (default) applies the move to data before rowReorder is emitted', () => {
        let dataAtEmit: string[] = [];
        const emitted: unknown[] = [];
        component.rowReorder.subscribe((event) => {
            emitted.push(event);
            dataAtEmit = component.data().map((r) => r.name);
        });

        dragFirstRowBelowIndexTwo();

        expect(emitted).toEqual([expect.objectContaining({ fromIndex: 0, toIndex: 2 })]);
        expect(component.draggedRowId()).toBeNull();
        expect(component.data().map((r) => r.name)).toEqual(['Bob', 'Charlie', 'Alice', 'David', 'Eve']);
        expect(dataAtEmit).toEqual(['Bob', 'Charlie', 'Alice', 'David', 'Eve']);
    });

    it('localReorder=false leaves data to the consumer, still emitting rowReorder', () => {
        fixture.componentRef.setInput('localReorder', false);
        fixture.detectChanges();

        const reorderSpy = vi.fn();
        component.rowReorder.subscribe(reorderSpy);

        dragFirstRowBelowIndexTwo();

        expect(component.data().map((r) => r.name)).toEqual(['Alice', 'Bob', 'Charlie', 'David', 'Eve']);
        expect(reorderSpy).toHaveBeenCalledTimes(1);
    });

    it('onRowDrop does not emit when the dragged row has left the data or the drop target index is out of range', () => {
        const reorderSpy = vi.fn();
        component.rowReorder.subscribe(reorderSpy);

        // Dragged row disappears from data before drop.
        const setData = vi.fn();
        component.onRowDragStart({ dataTransfer: { effectAllowed: '', setData } } as unknown as DragEvent, NUM_DATA[0]);
        component.onRowDragOver({
            currentTarget: makeRowEl(100, 40),
            clientY: 135,
            dataTransfer: { dropEffect: '' },
            preventDefault: vi.fn(),
            stopPropagation: vi.fn(),
        } as unknown as DragEvent, 2);
        component.data.set(component.data().filter((r) => r.id !== '1'));
        component.onRowDrop({ preventDefault: vi.fn(), stopPropagation: vi.fn() } as unknown as DragEvent);
        expect(reorderSpy).not.toHaveBeenCalled();

        // Drop target index beyond the end of the data.
        component.data.set(structuredClone(NUM_DATA));
        fixture.detectChanges();
        component.onRowDragStart({ dataTransfer: { effectAllowed: '', setData } } as unknown as DragEvent, NUM_DATA[0]);
        component.onRowDragOver(dragOverEvent(), 999);
        component.onRowDrop(dropEvent());
        expect(reorderSpy).not.toHaveBeenCalled();
    });

    it('reorderData moves a flat row to the position implied by previousId', () => {
        const event = {
            row: NUM_DATA[0],
            targetRow: NUM_DATA[2],
            position: 'below' as const,
            previousId: '3',
            nextId: '4',
            fromIndex: 0,
            toIndex: 2,
        };
        const result = component.reorderData(structuredClone(NUM_DATA), event);
        expect(result.map((r) => r.name)).toEqual(['Bob', 'Charlie', 'Alice', 'David', 'Eve']);
    });

    it('reorderData falls back to nextId, then to the end of the list, and is a no-op for an unknown row', () => {
        const byNextId = component.reorderData(structuredClone(NUM_DATA), {
            row: NUM_DATA[0], targetRow: NUM_DATA[2], position: 'above',
            previousId: null, nextId: '3', fromIndex: 0, toIndex: 1,
        });
        expect(byNextId.map((r) => r.name)).toEqual(['Bob', 'Alice', 'Charlie', 'David', 'Eve']);

        const toEnd = component.reorderData(structuredClone(NUM_DATA), {
            row: NUM_DATA[0], targetRow: NUM_DATA[4], position: 'below',
            previousId: null, nextId: null, fromIndex: 0, toIndex: 4,
        });
        expect(toEnd.map((r) => r.name)).toEqual(['Bob', 'Charlie', 'David', 'Eve', 'Alice']);

        const unknownRow = { id: 'unknown', name: 'Ghost', score: 0 };
        const unchanged = component.reorderData(structuredClone(NUM_DATA), {
            row: unknownRow, targetRow: NUM_DATA[1], position: 'below',
            previousId: null, nextId: null, fromIndex: 0, toIndex: 1,
        });
        expect(unchanged.map((r) => r.name)).toEqual(['Alice', 'Bob', 'Charlie', 'David', 'Eve']);

        const nextIdNotFound = component.reorderData(structuredClone(NUM_DATA), {
            row: NUM_DATA[0], targetRow: NUM_DATA[2], position: 'above',
            previousId: null, nextId: 'not-a-real-id', fromIndex: 0, toIndex: 4,
        });
        expect(nextIdNotFound.map((r) => r.name)).toEqual(['Bob', 'Charlie', 'David', 'Eve', 'Alice']);
    });

    it('dragging over a row near the top or bottom edge auto-scrolls the container that way', () => {
        const { container, restore } = mockAutoScrollContainer();
        try {
            startDrag();
            component.onRowDragOver(dragOverEvent(10), 2); // 10px below the top edge
            expect(container.scrollTop).toBe(90);
            component.onRowDragOver(dragOverEvent(250), 2); // mid-viewport
            expect(container.scrollTop).toBe(90);
            component.onRowDragOver(dragOverEvent(490), 2); // 10px above the bottom edge
            expect(container.scrollTop).toBe(100);
        } finally {
            restore();
            component.onRowDragEnd();
        }
    });

    it('handleDragAutoScroll is a no-op without a scroll container', () => {
        vi.spyOn(component, 'scrollContainerRef').mockReturnValue(undefined as never);
        expect(() =>
            (component as unknown as { handleDragAutoScroll: (y: number) => void }).handleDragAutoScroll(10),
        ).not.toThrow();
        vi.restoreAllMocks();
    });

    it('onRowDrop clears the drag without emitting when dragging was disabled mid-drag or there is no drop target', () => {
        const reorderSpy = vi.fn();
        component.rowReorder.subscribe(reorderSpy);

        startDrag();
        component.onRowDragOver(dragOverEvent(), 2);
        fixture.componentRef.setInput('enableRowDrag', false);
        fixture.detectChanges();
        component.onRowDrop(dropEvent());
        expect(reorderSpy).not.toHaveBeenCalled();
        expect(component.draggedRowId()).toBeNull();
        expect(component.data().map((r) => r.name)).toEqual(['Alice', 'Bob', 'Charlie', 'David', 'Eve']);

        fixture.componentRef.setInput('enableRowDrag', true);
        fixture.detectChanges();
        startDrag();
        component.onRowDrop(dropEvent());
        expect(reorderSpy).not.toHaveBeenCalled();
        expect(component.draggedRowId()).toBeNull();
    });

    it('onRowDragEnd clears the drop target and detaches the drag wheel handler', () => {
        startDrag();
        component.onRowDragOver(dragOverEvent(), 2);
        expect(component.getDropEdge(2)).toBe('bottom');
        component.onRowDragEnd();
        expect(component.draggedRowId()).toBeNull();

        const container = { scrollTop: 10, scrollLeft: 0 } as HTMLElement;
        vi.spyOn(component, 'scrollContainerRef').mockReturnValue({ nativeElement: container } as never);
        try {
            document.dispatchEvent(new WheelEvent('wheel', { deltaY: 20, cancelable: true }));
            expect(container.scrollTop).toBe(10);
        } finally {
            vi.restoreAllMocks();
        }

        // A fresh drag must not inherit the previous drag's drop target.
        startDrag(NUM_DATA[1]);
        expect(component.getDropEdge(2)).toBeNull();
        component.onRowDragEnd();
    });

    it('respects rowDragAllowDrop predicate to block a drop target', () => {
        fixture.componentRef.setInput('rowDragAllowDrop', () => false);
        fixture.detectChanges();
        const setData = vi.fn();
        component.onRowDragStart({ dataTransfer: { effectAllowed: '', setData } } as unknown as DragEvent, NUM_DATA[0]);
        const preventDefault = vi.fn();
        component.onRowDragOver({
            currentTarget: makeRowEl(100, 40),
            clientY: 135,
            dataTransfer: { dropEffect: '' },
            preventDefault,
            stopPropagation: vi.fn(),
        } as unknown as DragEvent, 2);
        // blocked -> dragOverIndex not set, no drop edge
        expect(component.getDropEdge(2)).toBeNull();
        expect(preventDefault).not.toHaveBeenCalled();
    });

    it('dragPreviewData is null when hovering the dragged row over its own resting position', () => {
        const setData = vi.fn();
        component.onRowDragStart({ dataTransfer: { effectAllowed: '', setData } } as unknown as DragEvent, NUM_DATA[0]);
        component.onRowDragOver({
            currentTarget: makeRowEl(100, 40),
            clientY: 135, // below -> toIndex resolves back to fromIndex (0)
            dataTransfer: { dropEffect: '' },
            preventDefault: vi.fn(),
            stopPropagation: vi.fn(),
        } as unknown as DragEvent, 0);
        expect(component.dragPreviewData()).toBeNull();
    });

    it('dragPreviewData is null once the dragged row is no longer present in the data', () => {
        const setData = vi.fn();
        component.onRowDragStart({ dataTransfer: { effectAllowed: '', setData } } as unknown as DragEvent, NUM_DATA[0]);
        component.onRowDragOver({
            currentTarget: makeRowEl(100, 40),
            clientY: 135,
            dataTransfer: { dropEffect: '' },
            preventDefault: vi.fn(),
            stopPropagation: vi.fn(),
        } as unknown as DragEvent, 2);
        expect(component.dragPreviewData()).not.toBeNull();

        component.data.set(component.data().filter((r) => r.id !== '1'));
        expect(component.dragPreviewData()).toBeNull();
    });

    it('onRowDragOver is a no-op when row dragging is disabled or nothing is being dragged', () => {
        const overEvent = {
            currentTarget: makeRowEl(100, 40),
            clientY: 135,
            dataTransfer: { dropEffect: '' },
            preventDefault: vi.fn(),
            stopPropagation: vi.fn(),
        } as unknown as DragEvent;

        // Nothing being dragged: the dragover is not claimed as a drop target.
        component.onRowDragOver(overEvent, 2);
        expect(component.getDropEdge(2)).toBeNull();
        expect(overEvent.preventDefault).not.toHaveBeenCalled();

        // Row dragging disabled entirely.
        const setData = vi.fn();
        component.onRowDragStart({ dataTransfer: { effectAllowed: '', setData } } as unknown as DragEvent, NUM_DATA[0]);
        fixture.componentRef.setInput('enableRowDrag', false);
        fixture.detectChanges();
        component.onRowDragOver(overEvent, 2);
        expect(component.getDropEdge(2)).toBeNull();
    });

    it('onRowDragOver ignores drop targets on a disabled row', () => {
        fixture.componentRef.setInput('isRowDisabled', (r: NumRow) => r.id === '3');
        fixture.detectChanges();
        const setData = vi.fn();
        component.onRowDragStart({ dataTransfer: { effectAllowed: '', setData } } as unknown as DragEvent, NUM_DATA[0]);
        component.onRowDragOver({
            currentTarget: makeRowEl(100, 40),
            clientY: 135,
            dataTransfer: { dropEffect: '' },
            preventDefault: vi.fn(),
            stopPropagation: vi.fn(),
        } as unknown as DragEvent, 2); // index 2 -> Charlie (id '3'), disabled
        expect(component.getDropEdge(2)).toBeNull();
    });

    it('the drag wheel handler scrolls the container and stops default/propagation while dragging', () => {
        const setData = vi.fn();
        component.onRowDragStart({ dataTransfer: { effectAllowed: '', setData } } as unknown as DragEvent, NUM_DATA[0]);

        const container = { scrollTop: 10, scrollLeft: 5 } as HTMLElement;
        vi.spyOn(component, 'scrollContainerRef').mockReturnValue({ nativeElement: container } as never);

        const wheelEvent = new WheelEvent('wheel', { deltaY: 20, deltaX: 3 });
        const preventDefault = vi.spyOn(wheelEvent, 'preventDefault');
        const stopPropagation = vi.spyOn(wheelEvent, 'stopPropagation');
        document.dispatchEvent(wheelEvent);

        expect(preventDefault).toHaveBeenCalled();
        expect(stopPropagation).toHaveBeenCalled();
        expect(container.scrollTop).toBe(30);
        expect(container.scrollLeft).toBe(8);
        vi.restoreAllMocks();
        component.onRowDragEnd();
    });

    it('the drag wheel handler leaves the wheel event alone without a scroll container', () => {
        startDrag();
        vi.spyOn(component, 'scrollContainerRef').mockReturnValue(undefined as never);
        const wheel = new WheelEvent('wheel', { deltaY: 20, cancelable: true });
        try {
            document.dispatchEvent(wheel);
            expect(wheel.defaultPrevented).toBe(false);
        } finally {
            vi.restoreAllMocks();
            component.onRowDragEnd();
        }
    });

    it('the document drag handler auto-scrolls the container only while a row is actively being dragged', () => {
        const { container, restore } = mockAutoScrollContainer();
        // 10px below the container's top edge.
        const dragEvent = Object.assign(new Event('drag', { bubbles: true }), { clientY: 10 });
        try {
            document.dispatchEvent(dragEvent);
            expect(container.scrollTop).toBe(100);

            startDrag();
            document.dispatchEvent(dragEvent);
            expect(container.scrollTop).toBe(90);

            // The listener is still attached, but the drag id was cleared without
            // clearRowDragState (a mid-flight state reset): the handler must no-op.
            component.draggedRowId.set(null);
            document.dispatchEvent(dragEvent);
            expect(container.scrollTop).toBe(90);
        } finally {
            restore();
            component.onRowDragEnd();
        }
    });

    it('onContainerDragOver is a no-op when the scroll container is unavailable or there are no rows', () => {
        const setData = vi.fn();
        component.onRowDragStart({ dataTransfer: { effectAllowed: '', setData } } as unknown as DragEvent, NUM_DATA[0]);

        vi.spyOn(component, 'scrollContainerRef').mockReturnValue(undefined as never);
        expect(() =>
            component.onContainerDragOver({ clientY: 200, preventDefault: vi.fn() } as unknown as DragEvent),
        ).not.toThrow();
        vi.restoreAllMocks();

        fixture.componentRef.setInput('data', []);
        fixture.detectChanges();
        const emptyContainer = { querySelectorAll: () => [] as unknown as NodeListOf<HTMLElement> } as unknown as HTMLElement;
        vi.spyOn(component, 'scrollContainerRef').mockReturnValue({ nativeElement: emptyContainer } as never);
        expect(() =>
            component.onContainerDragOver({ clientY: 200, preventDefault: vi.fn() } as unknown as DragEvent),
        ).not.toThrow();
        vi.restoreAllMocks();
    });
});

describe('DataTableComponent - Tree row drag (tree mode)', () => {
    interface TNode { id: string; name: string; children?: TNode[] }
    const T_DATA: TNode[] = [
        { id: 'a', name: 'A', children: [{ id: 'a1', name: 'A1' }, { id: 'a2', name: 'A2' }] },
        { id: 'b', name: 'B' },
    ];
    const T_COLS: ColumnDef<TNode>[] = [
        { accessorKey: 'id', header: 'ID' },
        { accessorKey: 'name', header: 'Name' },
    ];

    let fixture: ComponentFixture<DataTableComponent<TNode>>;
    let component: DataTableComponent<TNode>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({ imports: [DataTableComponent] }).compileComponents();
        fixture = TestBed.createComponent(DataTableComponent<TNode>);
        component = fixture.componentInstance;
        fixture.componentRef.setInput('data', structuredClone(T_DATA));
        fixture.componentRef.setInput('columns', T_COLS);
        fixture.componentRef.setInput('enableSubRows', true);
        fixture.componentRef.setInput('getRowId', (r: TNode) => r.id);
        fixture.componentRef.setInput('enableRowDrag', true);
        fixture.componentRef.setInput('rowDragMode', 'tree');
        fixture.componentRef.setInput('subRowDefaultExpanded', -1);
        fixture.componentRef.setInput('showPagination', false);
        fixture.detectChanges();
    });

    it('reorderData with position "on" nests the moved node as a child of the target', () => {
        const event = {
            row: T_DATA[1], // B
            targetRow: T_DATA[0], // A
            position: 'on' as const,
            previousId: null,
            nextId: null,
            fromIndex: 3,
            toIndex: 0,
        };
        const result = component.reorderData(structuredClone(T_DATA), event);
        const a = result.find((n) => n.id === 'a')!;
        expect(a.children!.map((c) => c.id)).toContain('b');
        expect(result.some((n) => n.id === 'b')).toBe(false);
    });

    it('reorderData with position "above" places the moved node before the target sibling', () => {
        const event = {
            row: T_DATA[1], // B
            targetRow: T_DATA[0].children![0], // A1
            position: 'above' as const,
            previousId: null,
            nextId: null,
            fromIndex: 3,
            toIndex: 1,
        };
        const result = component.reorderData(structuredClone(T_DATA), event);
        const a = result.find((n) => n.id === 'a')!;
        expect(a.children!.map((c) => c.id)).toEqual(['b', 'a1', 'a2']);
    });

    it('reorderData with position "on" nests deep into a matching descendant, and is a no-op for an unknown row', () => {
        const nested = component.reorderData(structuredClone(T_DATA), {
            row: T_DATA[1], targetRow: T_DATA[0].children![1], position: 'on',
            previousId: null, nextId: null, fromIndex: 3, toIndex: 2,
        });
        const a2 = nested.find((n) => n.id === 'a')!.children!.find((c) => c.id === 'a2')!;
        expect(a2.children?.map((c) => c.id)).toEqual(['b']);

        const unknownRow: TNode = { id: 'ghost', name: 'Ghost' };
        const unchanged = component.reorderData(structuredClone(T_DATA), {
            row: unknownRow, targetRow: T_DATA[0], position: 'on',
            previousId: null, nextId: null, fromIndex: 0, toIndex: 0,
        });
        expect(unchanged).toEqual(T_DATA);
    });

    it('reorderData keeps the tree when the target is the node itself or inside its subtree', () => {
        const a = T_DATA[0];
        for (const target of [a, a.children![0]]) {
            for (const position of ['above', 'on', 'below'] as const) {
                const result = component.reorderData(structuredClone(T_DATA), {
                    row: a, targetRow: target, position, previousId: null, nextId: null, fromIndex: 0, toIndex: 1,
                });
                expect(result, `${target.id} ${position}`).toEqual(T_DATA);
            }
        }
    });

    describe('dragging a tree node over its own subtree', () => {
        const over = (index: number, clientY = 50) => {
            const preventDefault = vi.fn();
            const dataTransfer = { dropEffect: '' };
            component.onRowDragOver({
                currentTarget: { getBoundingClientRect: () => ({ top: 0, height: 100, bottom: 100, left: 0, width: 100 }) },
                clientY, dataTransfer, preventDefault, stopPropagation: vi.fn(),
            } as unknown as DragEvent, index);
            return { preventDefault, dataTransfer };
        };
        const dropped = () => {
            const emitted: unknown[] = [];
            component.rowReorder.subscribe((e) => emitted.push(e));
            component.onRowDrop({ preventDefault: vi.fn(), stopPropagation: vi.fn() } as unknown as DragEvent);
            return emitted;
        };
        const startDrag = (row: TNode) =>
            component.onRowDragStart({ dataTransfer: { effectAllowed: '', setData: vi.fn() } } as unknown as DragEvent, row);

        it('refuses a descendant, and the drop then goes nowhere, not to the row hovered before it', () => {
            startDrag(T_DATA[0]);
            expect(over(3).preventDefault).toHaveBeenCalled(); // 'b' is a valid target
            const { preventDefault, dataTransfer } = over(1); // 'a1' is inside the dragged 'a'
            expect(preventDefault).not.toHaveBeenCalled();
            expect(dataTransfer.dropEffect).toBe('none');
            expect(dropped()).toEqual([]);
        });

        it('a vetoed or disabled row does not leave the previously hovered row as the drop target', () => {
            fixture.componentRef.setInput('rowDragAllowDrop', (...[, target]: [TNode, TNode]) => target.id !== 'a2');
            fixture.detectChanges();
            startDrag(T_DATA[1]);
            over(1, 90); // 'a1' is allowed, lower band: a preview would reorder
            expect(over(2, 90).preventDefault).not.toHaveBeenCalled(); // 'a2' is vetoed
            expect(component.dragPreviewData()).toBeNull(); // the table does not keep reordering under the pointer
            expect(dropped()).toEqual([]);
        });

        it('keeps auto-scrolling while the pointer is over a refused row', async () => {
            const container = component.scrollContainerRef()!.nativeElement;
            // Shorter than the four rows, so there is something to scroll (the container is a flex child of the host).
            Object.assign(container.style, { flex: 'none', height: '60px', maxHeight: '60px', overflow: 'auto' });
            // Given explicitly: without layout there is no bottom edge to be near.
            vi.spyOn(container, 'getBoundingClientRect').mockReturnValue({ top: 0, bottom: 60 } as DOMRect);
            startDrag(T_DATA[0]);
            over(1, 55); // inside the dragged node's own subtree, at the bottom edge
            await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
            expect(container.scrollTop).toBeGreaterThan(0);
        });

        it('refuses dropping a node on itself', () => {
            startDrag(T_DATA[0]);
            over(3);
            expect(over(0).preventDefault).not.toHaveBeenCalled(); // 'a' itself, middle band = "on"
            expect(dropped()).toEqual([]);
        });

        it('does not retarget to a descendant when the pointer is below the last row', () => {
            const nested: TNode[] = [{ id: 'b', name: 'B' }, T_DATA[0]]; // last rendered row is 'a2', inside 'a'
            fixture.componentRef.setInput('data', structuredClone(nested));
            fixture.detectChanges();
            expect(component.processedData().at(-1)!.id).toBe('a2'); // the precondition: the last row is inside the dragged node
            startDrag(nested[1]);
            over(0); // a valid target first
            component.onContainerDragOver({ clientY: 100000, preventDefault: vi.fn() } as unknown as DragEvent);
            expect(dropped()).toEqual([]);
        });
    });

    function makeRowEl(top: number, height: number): HTMLElement {
        return { getBoundingClientRect: () => ({ top, height, bottom: top + height, left: 0, width: 100 }) } as unknown as HTMLElement;
    }

    it('buildRowReorderEvent tags parentId when dropping "on" a target in tree mode', () => {
        const setData = vi.fn();
        component.onRowDragStart({ dataTransfer: { effectAllowed: '', setData } } as unknown as DragEvent, T_DATA[1]); // 'b'
        component.onRowDragOver({
            currentTarget: makeRowEl(0, 100),
            clientY: 50, // relative 0.5 -> 'on' in tree mode
            dataTransfer: { dropEffect: '' },
            preventDefault: vi.fn(),
            stopPropagation: vi.fn(),
        } as unknown as DragEvent, 0); // row 0 is 'a'

        let emitted: { position: string; parentId?: string } | null = null;
        component.rowReorder.subscribe((e) => (emitted = e as unknown as typeof emitted));
        component.onRowDrop({ preventDefault: vi.fn(), stopPropagation: vi.fn() } as unknown as DragEvent);
        expect(emitted).toMatchObject({ position: 'on', parentId: 'a' });
    });

    it('dragPreviewData is null while hovering with position "on" (tree mode nesting)', () => {
        const setData = vi.fn();
        component.onRowDragStart({ dataTransfer: { effectAllowed: '', setData } } as unknown as DragEvent, T_DATA[1]);
        component.onRowDragOver({
            currentTarget: makeRowEl(0, 100),
            clientY: 50, // relative 0.5 -> 'on' in tree mode
            dataTransfer: { dropEffect: '' },
            preventDefault: vi.fn(),
            stopPropagation: vi.fn(),
        } as unknown as DragEvent, 0);
        expect(component.dragPreviewData()).toBeNull();
    });

    it('computeDragPosition in tree mode resolves above/on/below by relative Y', () => {
        const setData = vi.fn();
        component.onRowDragStart({ dataTransfer: { effectAllowed: '', setData } } as unknown as DragEvent, T_DATA[1]);

        const overAt = (relY: number): DragEvent => ({
            currentTarget: makeRowEl(0, 100),
            clientY: relY * 100,
            dataTransfer: { dropEffect: '' },
            preventDefault: vi.fn(),
            stopPropagation: vi.fn(),
        } as unknown as DragEvent);

        component.onRowDragOver(overAt(0.1), 0);
        expect(component.getDropEdge(0)).toBe('top');
        component.onRowDragOver(overAt(0.5), 0);
        expect(component.getDropEdge(0)).toBe('on');
        component.onRowDragOver(overAt(0.9), 0);
        expect(component.getDropEdge(0)).toBe('bottom');
    });
});

describe('DataTableComponent - flat-mode row drag with sub-rows (depth compatibility)', () => {
    interface TNode { id: string; name: string; children?: TNode[] }
    const T_DATA: TNode[] = [
        { id: 'a', name: 'A', children: [{ id: 'a1', name: 'A1' }] },
        { id: 'b', name: 'B' },
    ];
    const T_COLS: ColumnDef<TNode>[] = [
        { accessorKey: 'id', header: 'ID' },
        { accessorKey: 'name', header: 'Name' },
    ];

    it('blocks the drop when the dragged and target rows are at different tree depths in flat mode', async () => {
        await TestBed.configureTestingModule({ imports: [DataTableComponent] }).compileComponents();
        const fixture = TestBed.createComponent(DataTableComponent<TNode>);
        const component = fixture.componentInstance;
        fixture.componentRef.setInput('data', structuredClone(T_DATA));
        fixture.componentRef.setInput('columns', T_COLS);
        fixture.componentRef.setInput('enableSubRows', true);
        fixture.componentRef.setInput('getRowId', (r: TNode) => r.id);
        fixture.componentRef.setInput('enableRowDrag', true);
        fixture.componentRef.setInput('rowDragMode', 'flat');
        fixture.componentRef.setInput('subRowDefaultExpanded', -1);
        fixture.componentRef.setInput('showPagination', false);
        fixture.detectChanges();

        const setData = vi.fn();
        component.onRowDragStart({ dataTransfer: { effectAllowed: '', setData } } as unknown as DragEvent, T_DATA[0]); // root 'a', depth 0
        const overEvent = {
            currentTarget: { getBoundingClientRect: () => ({ top: 0, height: 40, bottom: 40, left: 0, width: 100 }) },
            clientY: 30,
            dataTransfer: { dropEffect: '' },
            preventDefault: vi.fn(),
            stopPropagation: vi.fn(),
        } as unknown as DragEvent;
        // index 1 is the nested child 'a1' (depth 1) once expanded
        component.onRowDragOver(overEvent, 1);
        expect(overEvent.dataTransfer!.dropEffect).toBe('none');
        expect(component.getDropEdge(1)).toBeNull();
    });

    it('accepts the drop when the dragged and target rows are at the same tree depth in flat mode', async () => {
        await TestBed.configureTestingModule({ imports: [DataTableComponent] }).compileComponents();
        const fixture = TestBed.createComponent(DataTableComponent<TNode>);
        const component = fixture.componentInstance;
        fixture.componentRef.setInput('data', structuredClone(T_DATA));
        fixture.componentRef.setInput('columns', T_COLS);
        fixture.componentRef.setInput('enableSubRows', true);
        fixture.componentRef.setInput('getRowId', (r: TNode) => r.id);
        fixture.componentRef.setInput('enableRowDrag', true);
        fixture.componentRef.setInput('rowDragMode', 'flat');
        fixture.componentRef.setInput('subRowDefaultExpanded', -1);
        fixture.componentRef.setInput('showPagination', false);
        fixture.detectChanges();

        const setData = vi.fn();
        component.onRowDragStart({ dataTransfer: { effectAllowed: '', setData } } as unknown as DragEvent, T_DATA[1]); // root 'b', depth 0
        const overEvent = {
            currentTarget: { getBoundingClientRect: () => ({ top: 0, height: 40, bottom: 40, left: 0, width: 100 }) },
            clientY: 30,
            dataTransfer: { dropEffect: '' },
            preventDefault: vi.fn(),
            stopPropagation: vi.fn(),
        } as unknown as DragEvent;
        // Flattened order is [a (depth 0), a1 (depth 1), b (depth 0)]: index 0 is root 'a'.
        component.onRowDragOver(overEvent, 0);
        expect(overEvent.dataTransfer!.dropEffect).toBe('move');
        expect(component.getDropEdge(0)).toBe('bottom');
    });
});

describe('DataTableComponent - Column resize drag', () => {
    let fixture: ComponentFixture<DataTableComponent<NumRow>>;
    let component: DataTableComponent<NumRow>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({ imports: [DataTableComponent] }).compileComponents();
        fixture = TestBed.createComponent(DataTableComponent<NumRow>);
        component = fixture.componentInstance;
        fixture.componentRef.setInput('data', structuredClone(NUM_DATA));
        fixture.componentRef.setInput('columns', [
            { accessorKey: 'id', header: 'ID', width: '100px', minWidth: '60px' },
            { accessorKey: 'name', header: 'Name', width: '200px' },
            { accessorKey: 'score', header: 'Score' },
        ]);
        fixture.componentRef.setInput('enableColumnResize', true);
        fixture.detectChanges();
    });

    it('starts no column resize from a right or middle press on the handle', () => {
        // The first handle is the ID column's.
        const handle = fixture.nativeElement.querySelector('[role="separator"]') as HTMLElement;
        const drag = (button: number): void => {
            handle.dispatchEvent(new MouseEvent('mousedown', { button, clientX: 100, bubbles: true, cancelable: true }));
            document.dispatchEvent(new MouseEvent('mousemove', { clientX: 160, bubbles: true }));
            document.dispatchEvent(new MouseEvent('mouseup', { button, bubbles: true }));
        };

        drag(1);
        drag(2);
        expect(component.columnWidths()).toEqual({});

        drag(0);
        expect(component.columnWidths()['id']).toBeDefined();
    });

    it('resizing a width-less column starts from its rendered width, or 150px when there is no container or header cell to measure', () => {
        const scoreCell = fixture.nativeElement.querySelector('[data-column="score"]') as HTMLElement;
        Object.defineProperty(scoreCell, 'offsetWidth', { configurable: true, value: 180 });
        let scoreCol = component.enhancedColumns().find((c) => c.accessorKey === 'score')!;
        component.onResizeStart(new MouseEvent('mousedown', { clientX: 100 }), scoreCol);
        document.dispatchEvent(new MouseEvent('mousemove', { clientX: 160, bubbles: true })); // +60
        document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
        expect(component.columnWidths()['score']).toBe('240px');

        component.columnWidths.set({});
        scoreCol = component.enhancedColumns().find((c) => c.accessorKey === 'score')!;
        vi.spyOn(component, 'scrollContainerRef').mockReturnValue(undefined as never);
        try {
            component.onResizeStart(new MouseEvent('mousedown', { clientX: 100 }), scoreCol);
            document.dispatchEvent(new MouseEvent('mousemove', { clientX: 160, bubbles: true })); // +60
            document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
            expect(component.columnWidths()['score']).toBe('210px');
        } finally {
            vi.restoreAllMocks();
        }

        component.columnWidths.set({});
        scoreCol = component.enhancedColumns().find((c) => c.accessorKey === 'score')!;
        const headerlessContainer = { querySelector: () => null } as unknown as HTMLElement;
        vi.spyOn(component, 'scrollContainerRef').mockReturnValue({ nativeElement: headerlessContainer } as never);
        try {
            component.onResizeStart(new MouseEvent('mousedown', { clientX: 100 }), scoreCol);
            document.dispatchEvent(new MouseEvent('mousemove', { clientX: 160, bubbles: true })); // +60
            document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
            expect(component.columnWidths()['score']).toBe('210px');
        } finally {
            vi.restoreAllMocks();
        }
    });

    it('mouse drag widens the column and emits columnResize on release', () => {
        const resizeSpy = vi.fn();
        component.columnResize.subscribe(resizeSpy);
        const idCol = component.enhancedColumns().find((c) => c.accessorKey === 'id')!;

        component.onResizeStart(new MouseEvent('mousedown', { clientX: 100 }), idCol);
        document.dispatchEvent(new MouseEvent('mousemove', { clientX: 160, bubbles: true })); // +60
        expect(component.columnWidths()['id']).toBe('160px');

        document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
        expect(resizeSpy).toHaveBeenCalledWith(expect.objectContaining({
            columnKey: 'id',
            newWidth: '160px',
        }));
        expect(component.isResizingColumn(idCol)).toBe(false);
    });

    // UC-14. A press that never moved resized nothing, so it reports nothing: one
    // double-click or double-tap auto-fit must reach the consumer once, not as the
    // auto-fit plus a no-op `columnResize` for every press of the gesture.
    it('reports a resize only for a press that changed the width', () => {
        const resizeSpy = vi.fn();
        component.columnResize.subscribe(resizeSpy);
        const idCol = component.enhancedColumns().find((c) => c.accessorKey === 'id')!;
        const point = { identifier: 7, clientX: 100, clientY: 0 };
        const touchStart = {
            touches: [point], changedTouches: [point], targetTouches: [point],
            preventDefault: vi.fn(), stopPropagation: vi.fn(),
        } as unknown as TouchEvent;

        component.onResizeStart(new MouseEvent('mousedown', { clientX: 100 }), idCol);
        document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
        component.onResizeTouchStart(touchStart, idCol);
        document.dispatchEvent(new TouchEvent('touchend', { bubbles: true }));
        expect(resizeSpy).not.toHaveBeenCalled();

        component.onResizeStart(new MouseEvent('mousedown', { clientX: 100 }), idCol);
        document.dispatchEvent(new MouseEvent('mousemove', { clientX: 130, bubbles: true }));
        document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
        expect(resizeSpy).toHaveBeenCalledTimes(1);
        expect(resizeSpy).toHaveBeenCalledWith({ columnKey: 'id', oldWidth: '100px', newWidth: '130px' });
    });

    it('clamps the column width to its minWidth', () => {
        const idCol = component.enhancedColumns().find((c) => c.accessorKey === 'id')!;
        component.onResizeStart(new MouseEvent('mousedown', { clientX: 100 }), idCol);
        document.dispatchEvent(new MouseEvent('mousemove', { clientX: 0, bubbles: true })); // -100 -> clamps
        expect(component.columnWidths()['id']).toBe('60px');
        document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });

    const resting = { identifier: 1, clientX: 900, clientY: 0 };
    const finger = (clientX: number, identifier = 7) => ({ identifier, clientX, clientY: 0 });
    const touch = (type: string, touches: object[], changedTouches: object[]): TouchEvent =>
        Object.assign(new Event(type, { bubbles: true, cancelable: true }), {
            touches, changedTouches, targetTouches: changedTouches,
        }) as unknown as TouchEvent;

    it('a touch resize follows its own finger, with another resting and a second one on a handle', () => {
        const nameCol = component.enhancedColumns().find((c) => c.accessorKey === 'name')!;
        const idCol = component.enhancedColumns().find((c) => c.accessorKey === 'id')!;
        const second = finger(500, 9);
        component.onResizeTouchStart(touch('touchstart', [resting, finger(100)], [finger(100)]), nameCol);
        component.onResizeTouchStart(touch('touchstart', [resting, finger(100), second], [second]), idCol);
        expect(component.isResizingColumn(nameCol)).toBe(true);

        const move = touch('touchmove', [resting, finger(250), second], [finger(250)]);
        document.dispatchEvent(move);
        document.dispatchEvent(touch('touchend', [resting, finger(250)], [second]));
        // name starts at 200px, delta = 250 - 100 = +150 -> 350px
        expect(component.columnWidths()['name']).toBe('350px');
        expect(move.defaultPrevented).toBe(true);
        expect(component.isResizingColumn(nameCol)).toBe(true);

        document.dispatchEvent(touch('touchend', [resting], [finger(250)]));
        expect(component.isResizingColumn(nameCol)).toBe(false);
    });

    it('a cancelled touch resize puts the width back and reports nothing', () => {
        const resizeSpy = vi.fn();
        component.columnResize.subscribe(resizeSpy);
        const nameCol = component.enhancedColumns().find((c) => c.accessorKey === 'name')!;
        component.onResizeTouchStart(touch('touchstart', [finger(100)], [finger(100)]), nameCol);
        document.dispatchEvent(touch('touchmove', [finger(250)], [finger(250)]));
        expect(component.columnWidths()['name']).toBe('350px');

        document.dispatchEvent(touch('touchcancel', [], [finger(250)]));

        expect(component.columnWidths()).toEqual({});
        expect(component.isResizingColumn(nameCol)).toBe(false);
        expect(document.body.style.cursor).toBe('');
        expect(resizeSpy).not.toHaveBeenCalled();
    });

    it('a resize that replaces an unreleased one reports it first', () => {
        const resizeSpy = vi.fn();
        component.columnResize.subscribe(resizeSpy);
        const [idCol, nameCol] = ['id', 'name'].map((key) => component.enhancedColumns().find((c) => c.accessorKey === key)!);

        component.onResizeStart(new MouseEvent('mousedown', { clientX: 100 }), idCol);
        document.dispatchEvent(new MouseEvent('mousemove', { clientX: 160, bubbles: true }));
        // The release is lost; the next press is on another column's handle.
        component.onResizeStart(new MouseEvent('mousedown', { clientX: 300 }), nameCol);

        expect(resizeSpy.mock.calls).toEqual([[{ columnKey: 'id', oldWidth: '100px', newWidth: '160px' }]]);
        document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });

    it('resizeLineClass reflects active vs idle state', () => {
        const idCol = component.enhancedColumns().find((c) => c.accessorKey === 'id')!;
        expect(component.resizeLineClass(idCol)).toContain('bg-transparent');
        component.onResizeStart(new MouseEvent('mousedown', { clientX: 100 }), idCol);
        expect(component.resizeLineClass(idCol)).toContain('bg-primary/70');
        document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });

    it('onResizeDoubleClick prevents default/propagation and auto-fits the column', () => {
        const idCol = component.enhancedColumns().find((c) => c.accessorKey === 'id')!;
        const event = { preventDefault: vi.fn(), stopPropagation: vi.fn() } as unknown as MouseEvent;
        const autoSizeSpy = vi.spyOn(component, 'autoSizeColumn');

        component.onResizeDoubleClick(event, idCol);

        expect(event.preventDefault).toHaveBeenCalled();
        expect(event.stopPropagation).toHaveBeenCalled();
        expect(autoSizeSpy).toHaveBeenCalledWith('id');
        autoSizeSpy.mockRestore();
    });
});

describe('DataTableComponent - Virtual scroll', () => {
    interface VRow { id: number; name: string }

    @Component({ selector: 'dt-recycled-name-cell', template: '{{ label() }}' })
    class RecycledNameCellComponent {
        readonly label = input('');
    }

    const V_DATA: VRow[] = Array.from({ length: 1000 }, (...[, i]) => ({ id: i, name: `Row ${i}` }));
    const V_COLS: ColumnDef<VRow>[] = [
        { accessorKey: 'id', header: 'ID', width: '120px' },
        { accessorKey: 'name', header: 'Name', width: '200px' },
    ];

    let fixture: ComponentFixture<DataTableComponent<VRow>>;
    let component: DataTableComponent<VRow>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({ imports: [DataTableComponent] }).compileComponents();
        fixture = TestBed.createComponent(DataTableComponent<VRow>);
        component = fixture.componentInstance;
        fixture.componentRef.setInput('data', V_DATA);
        fixture.componentRef.setInput('columns', V_COLS);
        fixture.componentRef.setInput('enableVirtualScroll', true);
        fixture.componentRef.setInput('showPagination', false);
        fixture.componentRef.setInput('virtualRowHeight', 40);
        fixture.componentRef.setInput('getRowId', (r: VRow) => String(r.id));
        fixture.detectChanges();
    });

    it('updates the visible window and padding after a scroll event', () => {
        // Drive the scroll computeds directly; avoid re-running template change
        // detection (the JSDOM-less viewport has height 0, which would trip
        // NG0100 on the padding style binding).
        (component as unknown as { viewportHeight: { set: (v: number) => void } }).viewportHeight.set(400);
        const scrollEl = { scrollTop: 4000, scrollLeft: 0 } as HTMLElement;
        const rafSpy = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((cb: FrameRequestCallback) => {
            cb(0);
            return 1;
        });
        component.onVirtualScroll({ target: scrollEl } as unknown as Event);
        rafSpy.mockRestore();

        const range = component.virtualRowRange();
        expect(range.start).toBeGreaterThan(50); // ~4000/40 = 100, minus buffer
        expect(range.end).toBeLessThan(1000);
        expect(range.paddingTop).toBe(range.start * 40);
        const visible = component.virtualVisibleRows();
        expect(visible[0].id).toBe(range.start);
    });

    it('getVirtualRowIndex offsets a local index by the window start', () => {
        (component as unknown as { viewportHeight: { set: (v: number) => void } }).viewportHeight.set(400);
        const scrollEl = { scrollTop: 2000, scrollLeft: 0 } as HTMLElement;
        const rafSpy = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((cb: FrameRequestCallback) => {
            cb(0);
            return 1;
        });
        component.onVirtualScroll({ target: scrollEl } as unknown as Event);
        rafSpy.mockRestore();
        const start = component.virtualRowRange().start;
        expect(component.getVirtualRowIndex(3)).toBe(start + 3);
    });

    it('"auto" mode activates virtual scroll past the row threshold without pagination', () => {
        fixture.componentRef.setInput('enableVirtualScroll', 'auto');
        fixture.detectChanges();
        expect(component.isVirtualScrollActive()).toBe(true);
    });

    it('"auto" mode stays off when pagination is active', () => {
        fixture.componentRef.setInput('enableVirtualScroll', 'auto');
        fixture.componentRef.setInput('showPagination', true);
        fixture.componentRef.setInput('localPagination', true);
        fixture.detectChanges();
        expect(component.isVirtualScrollActive()).toBe(false);
    });

    it('recycles pooled cell components when the virtual window scrolls with virtualRecycleComponents', () => {
        fixture.componentRef.setInput('columns', [
            V_COLS[0],
            { ...V_COLS[1], component: RecycledNameCellComponent, componentInputs: (r: VRow) => ({ label: r.name }) },
        ]);
        fixture.componentRef.setInput('virtualRecycleComponents', true);
        (component as unknown as { viewportHeight: { set: (v: number) => void } }).viewportHeight.set(400);
        fixture.detectChanges();
        expect(component.recycleStats.created).toBeGreaterThan(0);
        expect(component.recycleStats.recycled).toBe(0);

        // Queue frames rather than running them inline: Angular's scheduler also
        // requests a frame from inside the signal write, where it must not tick.
        const frames: FrameRequestCallback[] = [];
        const rafSpy = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((cb: FrameRequestCallback) => {
            frames.push(cb);
            return frames.length;
        });
        try {
            component.onVirtualScroll({ target: { scrollTop: 4000, scrollLeft: 0 } } as unknown as Event);
            for (const cb of frames.splice(0)) cb(0);
        } finally {
            rafSpy.mockRestore();
        }
        fixture.detectChanges();

        expect(component.recycleStats.recycled).toBeGreaterThan(0);
        const labels = Array.from(
            fixture.nativeElement.querySelectorAll('dt-recycled-name-cell') as NodeListOf<HTMLElement>,
            (el) => el.textContent!.trim(),
        );
        expect(labels[0]).toBe(`Row ${component.virtualRowRange().start}`);
    });

    it('reports a non-virtual column range spanning every scrollable column', () => {
        fixture.componentRef.setInput('enableVirtualScroll', false);
        fixture.detectChanges();
        const range = component.virtualColumnRange();
        expect(range).toEqual({ start: 0, end: 2, paddingLeft: 0, paddingRight: 0 });
    });

    it('scrolls the newly-focused cell into view via keyboard navigation while virtual scroll is active', () => {
        const scrollSpy = vi.spyOn(component, 'scrollToRow').mockImplementation(() => { /* noop */ });
        component.focusedCell.set({ rowIndex: 0, columnKey: 'id' });
        component.onTableKeydown(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
        expect(scrollSpy).toHaveBeenCalledWith(1);
        scrollSpy.mockRestore();
    });
});

describe('DataTableComponent - skeletonRowsArray', () => {
    it('builds an array sized by skeletonRows for loading placeholders', async () => {
        await TestBed.configureTestingModule({ imports: [DataTableComponent] }).compileComponents();
        const fixture = TestBed.createComponent(DataTableComponent<TestData>);
        const component = fixture.componentInstance;
        fixture.componentRef.setInput('data', TEST_DATA);
        fixture.componentRef.setInput('columns', TEST_COLUMNS);
        fixture.componentRef.setInput('skeletonRows', 4);
        fixture.detectChanges();
        expect(component.skeletonRowsArray()).toHaveLength(4);
    });
});

describe('DataTableComponent - Configuration validation warnings', () => {
    interface Row { id: string; name: string }
    const ROWS: Row[] = [{ id: '1', name: 'A' }];

    async function setupWithDevMode(
        configure: (ref: ComponentFixture<DataTableComponent<Row>>) => void,
    ): Promise<string[]> {
        const errors: string[] = [];
        const errSpy = vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
            errors.push(String(args[0]));
        });
        const scope = globalThis as { ngDevMode?: unknown };
        const prev = scope.ngDevMode;
        scope.ngDevMode = true;

        await TestBed.configureTestingModule({ imports: [DataTableComponent] }).compileComponents();
        const fixture = TestBed.createComponent(DataTableComponent<Row>);
        fixture.componentRef.setInput('data', ROWS);
        fixture.componentRef.setInput('columns', [
            { accessorKey: 'id', header: 'ID' },
            { accessorKey: 'name', header: 'Name' },
        ]);
        configure(fixture);
        fixture.detectChanges();
        fixture.componentInstance.ngAfterViewInit();

        scope.ngDevMode = prev;
        errSpy.mockRestore();
        return errors;
    }

    it('warns when pagination and virtual scroll are both enabled', async () => {
        const errors = await setupWithDevMode((f) => {
            f.componentRef.setInput('enableVirtualScroll', true);
            f.componentRef.setInput('showPagination', true);
            f.componentRef.setInput('localPagination', true);
        });
        expect(errors.some((e) => e.includes('mutually exclusive'))).toBe(true);
    });

    it('warns on server pagination without total', async () => {
        const errors = await setupWithDevMode((f) => {
            f.componentRef.setInput('localPagination', false);
        });
        expect(errors.some((e) => e.includes('without providing [total]'))).toBe(true);
    });

    it('warns when virtualVariableRowHeight is set but virtual scroll is inactive', async () => {
        const errors = await setupWithDevMode((f) => {
            f.componentRef.setInput('virtualVariableRowHeight', true);
        });
        expect(errors.some((e) => e.includes('virtualVariableRowHeight is enabled'))).toBe(true);
    });

    it('warns when editable columns lack a valueSetter', async () => {
        const errors = await setupWithDevMode((f) => {
            f.componentRef.setInput('columns', [
                { accessorKey: 'id', header: 'ID' },
                { accessorKey: 'name', header: 'Name', editable: true },
            ]);
        });
        expect(errors.some((e) => e.includes('editable=true but no valueSetter'))).toBe(true);
    });

    it('warns about duplicate accessor keys', async () => {
        const errors = await setupWithDevMode((f) => {
            f.componentRef.setInput('columns', [
                { accessorKey: 'id', header: 'ID' },
                { accessorKey: 'id', header: 'ID2' },
            ]);
        });
        expect(errors.some((e) => e.includes('Duplicate accessorKey'))).toBe(true);
    });

    it('warns about sticky + pin conflicts', async () => {
        const errors = await setupWithDevMode((f) => {
            f.componentRef.setInput('columns', [
                { accessorKey: 'id', header: 'ID', sticky: true, pin: 'left' as const },
                { accessorKey: 'name', header: 'Name' },
            ]);
        });
        expect(errors.some((e) => e.includes('both sticky and pin'))).toBe(true);
    });

    it('warns about multiple render strategies on a column', async () => {
        @Component({ selector: 'test-cell', standalone: true, template: 'x' })
        class TestCellComponent {}

        const errors = await setupWithDevMode((f) => {
            f.componentRef.setInput('columns', [
                { accessorKey: 'id', header: 'ID' },
                { accessorKey: 'name', header: 'Name', cell: () => 'x', component: TestCellComponent },
            ]);
        });
        expect(errors.some((e) => e.includes('multiple rendering strategies'))).toBe(true);
    });

    it('warns when virtualRecycleComponents is set but virtual scroll is inactive', async () => {
        const errors = await setupWithDevMode((f) => {
            f.componentRef.setInput('virtualRecycleComponents', true);
        });
        expect(errors.some((e) => e.includes('virtualRecycleComponents is enabled'))).toBe(true);
    });

    it('warns when enableVirtualScroll="auto" has no effect with pagination active', async () => {
        const errors = await setupWithDevMode((f) => {
            f.componentRef.setInput('enableVirtualScroll', 'auto');
            f.componentRef.setInput('showPagination', true);
            f.componentRef.setInput('localPagination', true);
        });
        expect(errors.some((e) => e.includes('has no effect when pagination is active'))).toBe(true);
    });

    it('warns when enableSubRows and enableRowExpansion are both enabled', async () => {
        const errors = await setupWithDevMode((f) => {
            f.componentRef.setInput('enableSubRows', true);
            f.componentRef.setInput('enableRowExpansion', true);
            f.componentRef.setInput('getRowId', (r: Row) => r.id);
        });
        expect(errors.some((e) => e.includes('two separate expander controls'))).toBe(true);
    });

    it('warns when groupBy is combined with enableSubRows or virtual scroll', async () => {
        const errors = await setupWithDevMode((f) => {
            f.componentRef.setInput('groupBy', 'name');
            f.componentRef.setInput('enableVirtualScroll', true);
        });
        expect(errors.some((e) => e.includes('mutually exclusive with these features'))).toBe(true);
    });

    it('warns when enableSubRows uses the default getRowId', async () => {
        const errors = await setupWithDevMode((f) => {
            f.componentRef.setInput('enableSubRows', true);
        });
        expect(errors.some((e) => e.includes('unstable IDs for tree data'))).toBe(true);
    });

    it('warns when enableCellFlash uses the default getRowId', async () => {
        const errors = await setupWithDevMode((f) => {
            f.componentRef.setInput('enableCellFlash', true);
        });
        expect(errors.some((e) => e.includes('Cell flash detection requires stable row IDs'))).toBe(true);
    });

    it('warns when enableFloatingFilters is set but no column has enableFiltering', async () => {
        const errors = await setupWithDevMode((f) => {
            f.componentRef.setInput('enableFloatingFilters', true);
        });
        expect(errors.some((e) => e.includes('floating filter row will be empty'))).toBe(true);
    });

    it('does not warn (skips validation) outside dev mode', async () => {
        const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
        const scope = globalThis as { ngDevMode?: unknown };
        const prev = scope.ngDevMode;
        scope.ngDevMode = false;

        await TestBed.configureTestingModule({ imports: [DataTableComponent] }).compileComponents();
        const fixture = TestBed.createComponent(DataTableComponent<Row>);
        fixture.componentRef.setInput('data', ROWS);
        fixture.componentRef.setInput('columns', [{ accessorKey: 'id', header: 'ID', editable: true }]);
        fixture.detectChanges();
        fixture.componentInstance.ngAfterViewInit();

        scope.ngDevMode = prev;
        expect(errSpy).not.toHaveBeenCalled();
        errSpy.mockRestore();
    });
});


describe('DataTableComponent - scrollToColumn', () => {
    interface VRow { id: number }
    it('sets scrollLeft to the cumulative width of preceding scrollable columns', async () => {
        await TestBed.configureTestingModule({ imports: [DataTableComponent] }).compileComponents();
        const fixture = TestBed.createComponent(DataTableComponent<VRow>);
        const component = fixture.componentInstance;
        fixture.componentRef.setInput('data', Array.from({ length: 600 }, (...[, i]) => ({ id: i })));
        fixture.componentRef.setInput('columns', [
            { accessorKey: 'a', header: 'A', width: '100px' },
            { accessorKey: 'b', header: 'B', width: '150px' },
            { accessorKey: 'c', header: 'C', width: '200px' },
        ] as ColumnDef<VRow>[]);
        fixture.componentRef.setInput('enableVirtualScroll', true);
        fixture.componentRef.setInput('showPagination', false);
        fixture.detectChanges();

        const container = { scrollLeft: 0, scrollTop: 0 } as HTMLElement;
        vi.spyOn(component, 'scrollContainerRef').mockReturnValue({ nativeElement: container } as never);

        component.scrollToColumn('c');
        expect(container.scrollLeft).toBe(250); // 100 + 150

        component.scrollToColumn('ghost');
        expect(container.scrollLeft).toBe(250);
        vi.restoreAllMocks();
    });
});

describe('DataTableComponent - scroll-to helpers & container drag', () => {
    interface VRow { id: number; name: string }
    const V_DATA: VRow[] = Array.from({ length: 800 }, (...[, i]) => ({ id: i, name: `R${i}` }));
    const V_COLS: ColumnDef<VRow>[] = [
        { accessorKey: 'id', header: 'ID', width: '120px' },
        { accessorKey: 'name', header: 'Name', width: '200px' },
    ];

    let fixture: ComponentFixture<DataTableComponent<VRow>>;
    let component: DataTableComponent<VRow>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({ imports: [DataTableComponent] }).compileComponents();
        fixture = TestBed.createComponent(DataTableComponent<VRow>);
        component = fixture.componentInstance;
        fixture.componentRef.setInput('data', V_DATA);
        fixture.componentRef.setInput('columns', V_COLS);
        fixture.componentRef.setInput('enableVirtualScroll', true);
        fixture.componentRef.setInput('showPagination', false);
        fixture.componentRef.setInput('virtualRowHeight', 40);
        fixture.componentRef.setInput('getRowId', (r: VRow) => String(r.id));
        fixture.detectChanges();
    });

    it('scrollToRow sets scrollTop to index * rowHeight', () => {
        const container = { scrollTop: 0, scrollLeft: 0 } as HTMLElement;
        vi.spyOn(component, 'scrollContainerRef').mockReturnValue({ nativeElement: container } as never);
        component.scrollToRow(10);
        expect(container.scrollTop).toBe(400); // 10 * 40
        vi.restoreAllMocks();
    });

    it('scrollToCell scrolls both axes', () => {
        const container = { scrollTop: 0, scrollLeft: 0 } as HTMLElement;
        vi.spyOn(component, 'scrollContainerRef').mockReturnValue({ nativeElement: container } as never);
        component.scrollToCell(5, 'name');
        expect(container.scrollTop).toBe(200); // 5 * 40
        expect(container.scrollLeft).toBe(120); // width of 'id'
        vi.restoreAllMocks();
    });

    it('onContainerDragOver extends the drop target to the last row past the bottom edge', () => {
        fixture.componentRef.setInput('enableRowDrag', true);
        fixture.detectChanges();

        const setData = vi.fn();
        component.onRowDragStart({ dataTransfer: { effectAllowed: '', setData } } as unknown as DragEvent, V_DATA[0]);

        const lastRow = { getBoundingClientRect: () => ({ bottom: 100 } as DOMRect) } as HTMLElement;
        const container = {
            scrollTop: 0,
            getBoundingClientRect: () => ({ top: 0, bottom: 500 } as DOMRect),
            querySelectorAll: () => [lastRow] as unknown as NodeListOf<HTMLElement>,
        } as unknown as HTMLElement;
        vi.spyOn(component, 'scrollContainerRef').mockReturnValue({ nativeElement: container } as never);
        const rafSpy = vi.spyOn(globalThis, 'requestAnimationFrame').mockReturnValue(1 as unknown as number);

        // onContainerDragOver targets the last index of the full processed data set.
        const lastIndex = component.processedData().length - 1;
        component.onContainerDragOver({ clientY: 200, preventDefault: vi.fn() } as unknown as DragEvent);
        expect(component.getDropEdge(lastIndex)).toBe('bottom');

        rafSpy.mockRestore();
        vi.restoreAllMocks();
    });

    it('onContainerDragOver is a no-op when there is no active drag or no querySelectorAll matches', () => {
        const lastIndex = component.processedData().length - 1;
        // No active drag: the dragover is not claimed as a drop target.
        const idleEvent = { clientY: 200, preventDefault: vi.fn() } as unknown as DragEvent;
        component.onContainerDragOver(idleEvent);
        expect(component.getDropEdge(lastIndex)).toBeNull();
        expect(idleEvent.preventDefault).not.toHaveBeenCalled();

        fixture.componentRef.setInput('enableRowDrag', true);
        fixture.detectChanges();
        const setData = vi.fn();
        component.onRowDragStart({ dataTransfer: { effectAllowed: '', setData } } as unknown as DragEvent, V_DATA[0]);

        const container = {
            scrollTop: 0,
            getBoundingClientRect: () => ({ top: 0, bottom: 500 } as DOMRect),
            querySelectorAll: () => [] as unknown as NodeListOf<HTMLElement>,
        } as unknown as HTMLElement;
        vi.spyOn(component, 'scrollContainerRef').mockReturnValue({ nativeElement: container } as never);
        component.onContainerDragOver({ clientY: 200, preventDefault: vi.fn() } as unknown as DragEvent);
        expect(component.getDropEdge(lastIndex)).toBeNull();
        vi.restoreAllMocks();
    });

    it('ignores scroll events raised by a row-resize scroll compensation until the next frame', () => {
        const frames: FrameRequestCallback[] = [];
        const rafSpy = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((cb: FrameRequestCallback) => {
            frames.push(cb);
            return frames.length;
        });
        const flushFrames = (): void => {
            for (const cb of frames.splice(0)) cb(0);
        };
        const scrollTo = (scrollTop: number): void => {
            component.onVirtualScroll({ target: { scrollTop, scrollLeft: 0 } } as unknown as Event);
        };
        try {
            (component as unknown as { viewportHeight: { set: (v: number) => void } }).viewportHeight.set(400);
            scrollTo(4000);
            flushFrames();

            // Row 1, above the viewport, grows by 60px: the table scrolls to compensate.
            const container = { scrollTop: 4000 } as HTMLElement;
            vi.spyOn(component, 'scrollContainerRef').mockReturnValue({ nativeElement: container } as never);
            (component as unknown as { handleRowResizes: (e: ResizeObserverEntry[]) => void }).handleRowResizes([
                { target: { dataset: { virtualRowIndex: '1' } }, borderBoxSize: [{ blockSize: 100 }] },
            ] as unknown as ResizeObserverEntry[]);
            expect(container.scrollTop).toBe(4060);
            const compensated = component.virtualRowRange().start;

            scrollTo(20000);
            flushFrames();
            expect(component.virtualRowRange().start).toBe(compensated);

            scrollTo(20000);
            flushFrames();
            expect(component.virtualRowRange().start).toBeGreaterThan(compensated);
        } finally {
            rafSpy.mockRestore();
            vi.restoreAllMocks();
        }
    });

    it('a measured row height feeds the variable-height scroll offsets', () => {
        fixture.componentRef.setInput('virtualVariableRowHeight', true);
        fixture.detectChanges();
        const container = { scrollTop: 0 } as HTMLElement;
        vi.spyOn(component, 'scrollContainerRef').mockReturnValue({ nativeElement: container } as never);
        try {
            component.scrollToRow(3);
            expect(container.scrollTop).toBe(120); // 3 rows at the 40px estimate

            (component as unknown as { handleRowResizes: (e: ResizeObserverEntry[]) => void }).handleRowResizes([
                { target: { dataset: { virtualRowIndex: '2' } }, borderBoxSize: [{ blockSize: 80 }] },
            ] as unknown as ResizeObserverEntry[]);
            component.scrollToRow(3);
            expect(container.scrollTop).toBe(160); // 40 + 40 + 80
        } finally {
            vi.restoreAllMocks();
        }
    });

    it('handleRowResizes ignores entries without a virtualRowIndex dataset or a negligible height delta', () => {
        const cache = (component as unknown as { rowHeightCache: Map<number, number> }).rowHeightCache;
        cache.set(1, 40);
        const entries = [
            { target: { dataset: {} }, borderBoxSize: [{ blockSize: 999 }] },
            { target: { dataset: { virtualRowIndex: '1' } }, borderBoxSize: [{ blockSize: 40.2 }] },
        ] as unknown as ResizeObserverEntry[];
        (component as unknown as { handleRowResizes: (e: ResizeObserverEntry[]) => void }).handleRowResizes(entries);
        expect(cache.get(1)).toBe(40);
        expect(cache.has(NaN)).toBe(false);
    });

    it('handleRowResizes adjusts scroll position when a row above the viewport grows', () => {
        const container = { scrollTop: 500 } as HTMLElement;
        vi.spyOn(component, 'scrollContainerRef').mockReturnValue({ nativeElement: container } as never);
        vi.spyOn(component, 'virtualRowRange').mockReturnValue({ start: 5, end: 10, paddingTop: 0, paddingBottom: 0 });
        const rafSpy = vi.spyOn(globalThis, 'requestAnimationFrame').mockReturnValue(1 as unknown as number);
        const entries = [
            { target: { dataset: { virtualRowIndex: '1' } }, borderBoxSize: [{ blockSize: 100 }] },
        ] as unknown as ResizeObserverEntry[];
        (component as unknown as { handleRowResizes: (e: ResizeObserverEntry[]) => void }).handleRowResizes(entries);
        expect(container.scrollTop).toBe(560); // 500 + (100 - 40)
        rafSpy.mockRestore();
        vi.restoreAllMocks();
    });

});

describe('DataTableComponent - lifecycle guards when the view has not rendered', () => {
    it('ngAfterViewInit no-ops without a rendered scroll container', async () => {
        await TestBed.configureTestingModule({ imports: [DataTableComponent] }).compileComponents();
        const fixture = TestBed.createComponent(DataTableComponent<TestData>);
        const component = fixture.componentInstance;
        fixture.componentRef.setInput('data', TEST_DATA);
        fixture.componentRef.setInput('columns', TEST_COLUMNS);
        expect(() => component.ngAfterViewInit()).not.toThrow();
    });
});

/**
 * A ResizeObserver that records what the table observes and delivers entries
 * only when a test fires them, so measurements are deterministic.
 */
class CapturingResizeObserver {
    readonly observed: Element[] = [];
    constructor(private readonly cb: ResizeObserverCallback) {
        roInstances.push(this);
    }
    observe(el: Element): void {
        this.observed.push(el);
    }
    unobserve(el: Element): void {
        const i = this.observed.indexOf(el);
        if (i >= 0) this.observed.splice(i, 1);
    }
    disconnect(): void { /* noop */ }
    fire(entries: Partial<ResizeObserverEntry>[]): void {
        this.cb(entries as ResizeObserverEntry[], this as unknown as ResizeObserver);
    }
}

let roInstances: CapturingResizeObserver[] = [];

/** Replaces the file-level no-op stub; the file-level afterEach restores the original. */
function installCapturingResizeObserver(): void {
    roInstances = [];
    (globalThis as ResizeObserverGlobal).ResizeObserver = CapturingResizeObserver as unknown as typeof ResizeObserver;
}

function rowResizeEntry(row: Element, height: number): Partial<ResizeObserverEntry> {
    return { target: row, borderBoxSize: [{ blockSize: height, inlineSize: 0 }] };
}

function renderedVirtualRows(fixture: ComponentFixture<unknown>): HTMLElement[] {
    return Array.from((fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('[data-virtual-row-index]'));
}

describe('DataTableComponent - built-in control columns on a touch screen', () => {
    it('widens the expander column while the pointer is coarse', async () => {
        const listeners = new Set<(event: MediaQueryListEvent) => void>();
        const query = {
            matches: true,
            addEventListener: (...[, fn]: [string, (event: MediaQueryListEvent) => void]) => listeners.add(fn),
            removeEventListener: (...[, fn]: [string, (event: MediaQueryListEvent) => void]) => listeners.delete(fn),
        };
        const view = globalThis as { matchMedia?: unknown };
        const original = view.matchMedia;
        view.matchMedia = (media: string) => ({ ...query, media });
        try {
            await TestBed.configureTestingModule({ imports: [DataTableComponent] }).compileComponents();
            const fixture = TestBed.createComponent(DataTableComponent<TestData>);
            fixture.componentRef.setInput('data', TEST_DATA);
            fixture.componentRef.setInput('columns', TEST_COLUMNS);
            fixture.componentRef.setInput('enableRowExpansion', true);
            fixture.componentInstance.registerCellAction({ id: 'menu', onClick: () => undefined });
            fixture.detectChanges();
            const widths = (): Record<string, string> => Object.fromEntries(
                fixture.componentInstance.enhancedColumns()
                    .filter((col) => String(col.accessorKey).startsWith('_'))
                    .map((col) => [String(col.accessorKey), col._width]),
            );

            expect(widths()).toEqual({ _expander: '64px', _actions: '50px' });
            for (const fn of listeners) fn({ matches: false } as MediaQueryListEvent);
            expect(widths()).toEqual({ _expander: '40px', _actions: '50px' });

            fixture.destroy();
            expect(listeners.size).toBe(0);
        } finally {
            if (original === undefined) delete view.matchMedia;
            else view.matchMedia = original;
        }
    });
});

describe('DataTableComponent - where ResizeObserver does not exist', () => {
    it('windows a variable-height virtual table by the row-height estimate', async () => {
        // the file-level afterEach puts the original back
        delete (globalThis as ResizeObserverGlobal).ResizeObserver;
        await TestBed.configureTestingModule({ imports: [DataTableComponent] }).compileComponents();
        const fixture = TestBed.createComponent(DataTableComponent<{ id: number }>);
        fixture.componentRef.setInput('data', Array.from({ length: 600 }, (...[, i]) => ({ id: i })));
        fixture.componentRef.setInput('columns', [{ accessorKey: 'id', header: 'ID', width: '120px' }]);
        fixture.componentRef.setInput('enableVirtualScroll', true);
        fixture.componentRef.setInput('virtualVariableRowHeight', true);
        fixture.detectChanges();

        const { end, paddingBottom } = fixture.componentInstance.virtualRowRange();
        expect(renderedVirtualRows(fixture).map((row) => Number(row.dataset['virtualRowIndex'])))
            .toEqual(Array.from({ length: end }, (...[, i]) => i));
        // no virtualRowHeight set: the 40px desktop estimate
        expect(paddingBottom).toBe((600 - end) * 40);
        expect(() => fixture.destroy()).not.toThrow();
    });
});

describe('DataTableComponent - variable row height virtual scroll', () => {
    interface VRow { id: number }
    let fixture: ComponentFixture<DataTableComponent<VRow>>;
    let component: DataTableComponent<VRow>;

    beforeEach(async () => {
        installCapturingResizeObserver();
        await TestBed.configureTestingModule({ imports: [DataTableComponent] }).compileComponents();
        fixture = TestBed.createComponent(DataTableComponent<VRow>);
        component = fixture.componentInstance;
        fixture.componentRef.setInput('data', Array.from({ length: 600 }, (...[, i]) => ({ id: i })));
        fixture.componentRef.setInput('columns', [{ accessorKey: 'id', header: 'ID', width: '120px' }] as ColumnDef<VRow>[]);
        fixture.componentRef.setInput('enableVirtualScroll', true);
        fixture.componentRef.setInput('virtualVariableRowHeight', true);
        fixture.componentRef.setInput('showPagination', false);
        fixture.componentRef.setInput('virtualRowHeight', 40);
        fixture.componentRef.setInput('getRowId', (r: VRow) => String(r.id));
        fixture.detectChanges();
    });

    it('windows the rows by the default per-row height estimate plus the buffer', () => {
        (component as unknown as { viewportHeight: { set: (v: number) => void } }).viewportHeight.set(400);
        const end = Math.ceil(400 / 40) + component.virtualRowBuffer();
        expect(component.virtualRowRange()).toEqual({ start: 0, end, paddingTop: 0, paddingBottom: (600 - end) * 40 });
    });

    it('scrollToRow offsets by the measured heights of the rows above the target', () => {
        const container = { scrollTop: 0 } as HTMLElement;
        vi.spyOn(component, 'scrollContainerRef').mockReturnValue({ nativeElement: container } as never);
        component.scrollToRow(3);
        expect(container.scrollTop).toBe(120); // 3 rows at the 40px estimate

        const row1 = renderedVirtualRows(fixture).find((row) => row.dataset['virtualRowIndex'] === '1')!;
        roInstances[0].fire([rowResizeEntry(row1, 100)]);
        component.scrollToRow(3);
        expect(container.scrollTop).toBe(180); // 40 + 100 + 40
        vi.restoreAllMocks();
    });

    it('observes exactly the rendered rows after the window scrolls', () => {
        (component as unknown as { viewportHeight: { set: (v: number) => void } }).viewportHeight.set(200);
        fixture.detectChanges();
        const rowObserver = roInstances[0];
        const firstWindowRow = renderedVirtualRows(fixture)[0];
        expect(rowObserver.observed).toContain(firstWindowRow);

        (component as unknown as { virtualScrollTop: { set: (v: number) => void } }).virtualScrollTop.set(20000);
        fixture.detectChanges();

        const rendered = renderedVirtualRows(fixture);
        // 20000 / 40px = row 500; a 200px viewport shows 5 rows; 5 rows of buffer on each side
        expect(rendered.map((row) => Number(row.dataset['virtualRowIndex']))).toEqual(
            Array.from({ length: 15 }, (...[, i]) => 495 + i),
        );
        expect(new Set(rowObserver.observed)).toEqual(new Set(rendered));
        expect(rowObserver.observed).not.toContain(firstWindowRow);
    });
});

describe('DataTableComponent - ResizeObserver constructor/viewport callbacks', () => {
    let fixture: ComponentFixture<DataTableComponent<TestData>>;
    let component: DataTableComponent<TestData>;

    beforeEach(async () => {
        installCapturingResizeObserver();

        await TestBed.configureTestingModule({ imports: [DataTableComponent] }).compileComponents();
        fixture = TestBed.createComponent(DataTableComponent<TestData>);
        component = fixture.componentInstance;
        fixture.componentRef.setInput('data', TEST_DATA);
        fixture.componentRef.setInput('columns', TEST_COLUMNS);
        fixture.detectChanges();
    });

    it('re-windows the rendered rows when the row observer reports taller rows', () => {
        fixture.componentRef.setInput('data', Array.from({ length: 50 }, (...[, i]) => ({ id: String(i), name: `User ${i}`, role: 'User' })));
        fixture.componentRef.setInput('enableVirtualScroll', true);
        fixture.componentRef.setInput('virtualVariableRowHeight', true);
        fixture.componentRef.setInput('showPagination', false);
        fixture.componentRef.setInput('virtualRowHeight', 40);
        fixture.detectChanges();
        const [rowRO, viewportRO] = roInstances;
        const container = viewportRO.observed[0] as HTMLElement;
        Object.defineProperty(container, 'clientHeight', { configurable: true, value: 200 });
        viewportRO.fire([{ target: container }]);
        fixture.detectChanges();
        expect(renderedVirtualRows(fixture)).toHaveLength(10); // 200px / 40px = 5 rows, + 5 buffer

        rowRO.fire(renderedVirtualRows(fixture).slice(0, 5).map((row) => rowResizeEntry(row, 100)));
        fixture.detectChanges();

        expect(renderedVirtualRows(fixture)).toHaveLength(7); // 200px / 100px = 2 rows, + 5 buffer
    });

    it('updates viewportHeight/viewportWidth from the ngAfterViewInit ResizeObserver callback', () => {
        const viewportRO = roInstances.find((r) => r.observed.length > 0);
        expect(viewportRO).toBeTruthy();
        const el = viewportRO!.observed[0] as HTMLElement;
        Object.defineProperty(el, 'clientHeight', { configurable: true, value: 555 });
        Object.defineProperty(el, 'clientWidth', { configurable: true, value: 777 });

        viewportRO!.fire([{ target: el }]);

        expect((component as unknown as { viewportHeight: () => number }).viewportHeight()).toBe(555);
        expect((component as unknown as { viewportWidth: () => number }).viewportWidth()).toBe(777);
    });
});

describe('DataTableComponent - deep tree reorder removal', () => {
    interface TNode { id: string; name: string; children?: TNode[] }
    const T_DATA: TNode[] = [
        {
            id: 'a', name: 'A',
            children: [
                { id: 'a1', name: 'A1', children: [{ id: 'a1x', name: 'Deep' }] },
            ],
        },
        { id: 'b', name: 'B' },
    ];
    const T_COLS: ColumnDef<TNode>[] = [
        { accessorKey: 'id', header: 'ID' },
        { accessorKey: 'name', header: 'Name' },
    ];

    it('reorderData removes a deeply nested node and re-inserts it at root level', async () => {
        await TestBed.configureTestingModule({ imports: [DataTableComponent] }).compileComponents();
        const fixture = TestBed.createComponent(DataTableComponent<TNode>);
        const component = fixture.componentInstance;
        fixture.componentRef.setInput('data', structuredClone(T_DATA));
        fixture.componentRef.setInput('columns', T_COLS);
        fixture.componentRef.setInput('enableSubRows', true);
        fixture.componentRef.setInput('getRowId', (r: TNode) => r.id);
        fixture.componentRef.setInput('enableRowDrag', true);
        fixture.componentRef.setInput('rowDragMode', 'tree');
        fixture.componentRef.setInput('subRowDefaultExpanded', -1);
        fixture.componentRef.setInput('showPagination', false);
        fixture.detectChanges();

        const event = {
            row: T_DATA[0].children![0].children![0], // 'a1x' deep node
            targetRow: T_DATA[1], // 'b'
            position: 'below' as const,
            previousId: null,
            nextId: null,
            fromIndex: 3,
            toIndex: 4,
        };
        const result = component.reorderData(structuredClone(T_DATA), event);
        // a1x removed from its deep position
        const a1 = result[0].children![0];
        expect(a1.children ?? []).toHaveLength(0);
        // a1x now sits after 'b' at root
        expect(result.map((n) => n.id)).toEqual(['a', 'b', 'a1x']);
    });
});

interface ScoreRow {
    id: string;
    name: string;
    score: number;
}

const SCORE_DATA: ScoreRow[] = [
    { id: '1', name: 'Alice', score: 0 },
    { id: '2', name: 'Bob', score: 50 },
    { id: '3', name: 'Charlie', score: 100 },
];

describe('DataTableComponent conditional formatting (A1)', () => {
    let component: DataTableComponent<ScoreRow>;
    let fixture: ComponentFixture<DataTableComponent<ScoreRow>>;

    function setColumns(scoreCol: Partial<ColumnDef<ScoreRow>>): void {
        fixture.componentRef.setInput('columns', [
            { accessorKey: 'name', header: 'Name' },
            { accessorKey: 'score', header: 'Score', ...scoreCol },
        ] as ColumnDef<ScoreRow>[]);
        fixture.detectChanges();
    }

    function scoreColumn(): ColumnDef<ScoreRow> {
        return component.columns().find((c) => c.accessorKey === 'score')!;
    }

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [DataTableComponent],
        }).compileComponents();
        fixture = TestBed.createComponent(DataTableComponent<ScoreRow>);
        component = fixture.componentInstance;
        fixture.componentRef.setInput('data', SCORE_DATA);
        fixture.componentRef.setInput('columns', [
            { accessorKey: 'name', header: 'Name' },
            { accessorKey: 'score', header: 'Score' },
        ] as ColumnDef<ScoreRow>[]);
        fixture.detectChanges();
    });

    it('returns null when the column declares no conditional formatting', () => {
        expect(component.getCellFormatting(scoreColumn(), SCORE_DATA[1])).toBeNull();
    });

    it('applies cellClassRules whose predicate matches and joins multiple', () => {
        setColumns({
            cellClassRules: [
                { when: (v) => (v as number) >= 50, class: 'text-green-600' },
                { when: (v) => (v as number) === 100, class: 'font-bold' },
                { when: (v) => (v as number) < 0, class: 'text-red-600' },
            ],
        });
        expect(component.getCellFormatting(scoreColumn(), SCORE_DATA[2])?.class).toBe(
            'text-green-600 font-bold',
        );
        expect(component.getCellFormatting(scoreColumn(), SCORE_DATA[0])?.class).toBe('');
    });

    it('returns the style object from cellStyleRules', () => {
        setColumns({
            cellStyleRules: (v) => ((v as number) > 75 ? { color: 'gold' } : undefined),
        });
        expect(component.getCellFormatting(scoreColumn(), SCORE_DATA[2])?.style).toEqual({
            color: 'gold',
        });
        expect(component.getCellFormatting(scoreColumn(), SCORE_DATA[0])?.style).toEqual({});
    });

    it('produces a color-mix background from colorScale based on value position', () => {
        setColumns({ colorScale: { min: 0, max: 100, from: 'white', to: 'red' } });
        const mid = component.getCellFormatting(scoreColumn(), SCORE_DATA[1])?.style[
            'background-color'
        ];
        expect(mid).toBe('color-mix(in srgb, red 50%, white)');
    });

    it('computes a clamped data bar width as a percentage', () => {
        setColumns({ dataBar: { min: 0, max: 100, color: 'steelblue' } });
        expect(component.getCellFormatting(scoreColumn(), SCORE_DATA[1])?.dataBar).toEqual({
            width: '50%',
            color: 'steelblue',
            track: null,
        });
        // value at/above max clamps to 100%
        expect(
            component.getCellFormatting(scoreColumn(), SCORE_DATA[2])?.dataBar?.width,
        ).toBe('100%');
    });

    it('resolves an icon from iconSet', () => {
        setColumns({
            iconSet: (v) => ((v as number) >= 100 ? { glyph: '🏆', class: 'text-amber-500' } : undefined),
        });
        expect(component.getCellFormatting(scoreColumn(), SCORE_DATA[2])?.icon).toEqual({
            glyph: '🏆',
            class: 'text-amber-500',
        });
        expect(component.getCellFormatting(scoreColumn(), SCORE_DATA[0])?.icon).toBeNull();
    });

    it('renders data bars in the DOM with the computed width', () => {
        setColumns({ dataBar: { min: 0, max: 100, color: 'steelblue' } });
        const bars = fixture.debugElement.queryAll(By.css('[data-slot="cell-data-bar"]'));
        expect(bars).toHaveLength(3);
        const widths = bars.map((b) => (b.nativeElement as HTMLElement).style.width);
        expect(widths).toEqual(['0%', '50%', '100%']);
    });

    it('renders a data-bar track only when track is set', () => {
        setColumns({ dataBar: { min: 0, max: 100, color: 'steelblue' } });
        expect(
            fixture.debugElement.queryAll(By.css('[data-slot="cell-data-bar-track"]')),
        ).toHaveLength(0);

        setColumns({ dataBar: { min: 0, max: 100, color: 'steelblue', track: '#eee' } });
        const tracks = fixture.debugElement.queryAll(By.css('[data-slot="cell-data-bar-track"]'));
        expect(tracks).toHaveLength(3);
        expect((tracks[0].nativeElement as HTMLElement).style.backgroundColor).toBeTruthy();
    });

    it('renders icon-set glyphs and conditional classes in the DOM', () => {
        setColumns({
            iconSet: (v) => ((v as number) >= 100 ? { glyph: '🏆' } : undefined),
            cellClassRules: [{ when: (v) => (v as number) >= 100, class: 'is-top' }],
        });
        const icons = fixture.debugElement.queryAll(By.css('span[data-slot="cell-icon"]'));
        expect(icons).toHaveLength(1);
        expect((icons[0].nativeElement as HTMLElement).textContent).toContain('🏆');
        const topCells = fixture.debugElement.queryAll(By.css('[data-slot="cell-formatted"].is-top'));
        expect(topCells).toHaveLength(1);
    });

    it('renders a named ui-icon when iconSet returns { name }', () => {
        setColumns({
            iconSet: (v) => ((v as number) >= 100 ? { name: 'chevron-up' } : undefined),
        });
        const namedIcons = fixture.debugElement.queryAll(By.css('ui-icon[data-slot="cell-icon"]'));
        expect(namedIcons).toHaveLength(1);
        // glyph branch must not also render
        const glyphSpans = fixture.debugElement.queryAll(By.css('span[data-slot="cell-icon"]'));
        expect(glyphSpans).toHaveLength(0);
    });

    it('does not wrap cells when the column declares no formatting', () => {
        const formatted = fixture.debugElement.queryAll(By.css('[data-slot="cell-formatted"]'));
        expect(formatted).toHaveLength(0);
    });

    it('colorScale and dataBar resolve to null for non-numeric / non-finite values', () => {
        setColumns({
            colorScale: { min: 0, max: 100, from: 'white', to: 'red' },
            dataBar: { min: 0, max: 100, color: 'steelblue' },
        });
        const rows = [
            { id: '4', name: 'Dana', score: 'not-a-number' } as unknown as ScoreRow,
            { id: '5', name: 'Eli', score: Infinity },
            { id: '6', name: 'Fay', score: Number.NaN },
        ];
        for (const row of rows) {
            const formatting = component.getCellFormatting(scoreColumn(), row);
            expect(formatting?.style['background-color']).toBeUndefined();
            expect(formatting?.dataBar).toBeNull();
        }
    });

    it('dataBar resolves to null for a non-numeric, non-string value (e.g. boolean)', () => {
        setColumns({ dataBar: { min: 0, max: 100, color: 'steelblue' } });
        const booleanRow = { name: 'X', score: true } as unknown as ScoreRow;
        expect(component.getCellFormatting(scoreColumn(), booleanRow)?.dataBar).toBeNull();
    });

    it('coerces numeric-looking strings via parseFloat for colorScale/dataBar', () => {
        setColumns({ dataBar: { min: 0, max: 100, color: 'steelblue' } });
        const stringRow = { name: 'X', score: '25.5' } as unknown as ScoreRow;
        expect(component.getCellFormatting(scoreColumn(), stringRow)?.dataBar?.width).toBe('25.5%');
    });

    it('_positionPercent returns 0 when min equals max (degenerate scale)', () => {
        setColumns({ dataBar: { min: 50, max: 50, color: 'steelblue' } });
        expect(component.getCellFormatting(scoreColumn(), SCORE_DATA[1])?.dataBar?.width).toBe('0%');
    });
});

describe('computeAggregateValue (A2 util)', () => {
    it('sums, averages, min/max numeric values and ignores non-numeric', () => {
        const values = ['Alice', 10, null, 20, '', 'Bob', 30, '  ', 40];
        expect(computeAggregateValue(values, 'sum')).toBe('100');
        expect(computeAggregateValue(values, 'avg')).toBe('25');
        expect(computeAggregateValue(values, 'min')).toBe('10');
        expect(computeAggregateValue(values, 'max')).toBe('40');
    });

    it('counts every value (numeric or not)', () => {
        expect(computeAggregateValue(['Alice', 10, 20], 'count')).toBe('3');
    });

    it('returns empty string for numeric aggregates over no numbers', () => {
        expect(computeAggregateValue(['a', 'b'], 'sum')).toBe('');
    });

    it('rounds averages to two decimals', () => {
        expect(computeAggregateValue([1, 2], 'avg')).toBe('1.5');
        expect(computeAggregateValue([1, 1, 2], 'avg')).toBe('1.33');
    });

    it('supports a custom aggregate function', () => {
        expect(computeAggregateValue([1, 2, 3], (vals) => `n=${vals.length}`)).toBe('n=3');
    });

    it('returns empty string for an unrecognized aggregate keyword', () => {
        const bogus = 'median' as unknown as Parameters<typeof computeAggregateValue>[1];
        expect(computeAggregateValue([1, 2, 3], bogus)).toBe('');
    });
});

interface SalesRow {
    rep: string;
    q1: number;
    q2: number;
}

const SALES_DATA: SalesRow[] = [
    { rep: 'Alice', q1: 10, q2: 20 },
    { rep: 'Bob', q1: 30, q2: 40 },
];

const SALES_COLUMNS: ColumnDef<SalesRow>[] = [
    { accessorKey: 'rep', header: 'Rep' },
    { accessorKey: 'q1', header: 'Q1' },
    { accessorKey: 'q2', header: 'Q2' },
];

describe('DataTableComponent range-selection actions (A2)', () => {
    let component: DataTableComponent<SalesRow>;
    let fixture: ComponentFixture<DataTableComponent<SalesRow>>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [DataTableComponent],
        }).compileComponents();
        fixture = TestBed.createComponent(DataTableComponent<SalesRow>);
        component = fixture.componentInstance;
        fixture.componentRef.setInput('data', SALES_DATA);
        fixture.componentRef.setInput('columns', SALES_COLUMNS);
        fixture.componentRef.setInput('enableCellRangeSelection', true);
        fixture.componentRef.setInput('enableRangeActions', true);
        fixture.detectChanges();
    });

    it('computes live aggregates over a numeric range', () => {
        component.cellRange.set({ startRow: 0, startCol: 'q1', endRow: 1, endCol: 'q2' });
        const stats = component.rangeSelectionStats();
        expect(stats).toEqual({ count: 4, numericCount: 4, sum: '100', avg: '25', min: '10', max: '40' });
    });

    it('counts non-numeric cells but only aggregates numbers', () => {
        component.cellRange.set({ startRow: 0, startCol: 'rep', endRow: 1, endCol: 'q2' });
        const stats = component.rangeSelectionStats();
        expect(stats?.count).toBe(6);
        expect(stats?.numericCount).toBe(4);
        expect(stats?.sum).toBe('100');
    });

    it('is null when enableRangeActions is off', () => {
        fixture.componentRef.setInput('enableRangeActions', false);
        component.cellRange.set({ startRow: 0, startCol: 'q1', endRow: 1, endCol: 'q2' });
        expect(component.rangeSelectionStats()).toBeNull();
    });

    it('is null for a single-cell range', () => {
        component.cellRange.set({ startRow: 0, startCol: 'q1', endRow: 0, endCol: 'q1' });
        expect(component.rangeSelectionStats()).toBeNull();
    });

    it('builds a chart payload with numeric columns as series and a label column as categories', () => {
        component.cellRange.set({ startRow: 0, startCol: 'rep', endRow: 1, endCol: 'q2' });
        const payload = component.rangeChartPayload();
        expect(payload?.categories).toEqual(['Alice', 'Bob']);
        expect(payload?.series).toEqual([
            { name: 'Q1', values: [10, 30] },
            { name: 'Q2', values: [20, 40] },
        ]);
    });

    it('falls back to Row N categories when the range has no label column', () => {
        component.cellRange.set({ startRow: 0, startCol: 'q1', endRow: 1, endCol: 'q2' });
        expect(component.rangeChartPayload()?.categories).toEqual(['Row 1', 'Row 2']);
    });

    it('emits rangeChartOpen with the payload when openRangeChart is called', () => {
        component.cellRange.set({ startRow: 0, startCol: 'q1', endRow: 1, endCol: 'q2' });
        let emitted: unknown = null;
        component.rangeChartOpen.subscribe((p) => (emitted = p));
        component.openRangeChart();
        expect(emitted).toEqual(component.rangeChartPayload());
    });

    it('renders the readout bar with the live sum when a range is selected', () => {
        expect(fixture.debugElement.queryAll(By.css('[data-slot="range-actions"]'))).toHaveLength(0);
        component.cellRange.set({ startRow: 0, startCol: 'q1', endRow: 1, endCol: 'q2' });
        fixture.detectChanges();
        const bar = fixture.debugElement.query(By.css('[data-slot="range-actions"]'));
        expect(bar).toBeTruthy();
        expect((bar.nativeElement as HTMLElement).textContent).toContain('100');
    });

    it('rangeChartPayload is null with no active range', () => {
        component.cellRange.set(null);
        expect(component.rangeChartPayload()).toBeNull();
    });

    it('rangeChartPayload is null when the selected range has no numeric columns', () => {
        component.cellRange.set({ startRow: 0, startCol: 'rep', endRow: 1, endCol: 'rep' });
        expect(component.rangeChartPayload()).toBeNull();
    });

    it('rangeChartPayload is null when every row of the selected range is past the end of the data', () => {
        component.cellRange.set({ startRow: 100, startCol: 'q1', endRow: 101, endCol: 'q2' });
        expect(component.rangeChartPayload()).toBeNull();
    });

    it('openRangeChart does not emit when there is no chartable payload', () => {
        component.cellRange.set(null);
        let emitted: unknown = 'untouched';
        component.rangeChartOpen.subscribe((p) => (emitted = p));
        component.openRangeChart();
        expect(emitted).toBe('untouched');
    });

    it('normalizedCellRange skips rows past the end of the data during aggregation', () => {
        component.cellRange.set({ startRow: 0, startCol: 'q1', endRow: 50, endCol: 'q2' });
        const stats = component.rangeSelectionStats();
        expect(stats?.count).toBe(4);
    });
});

interface FillRow {
    id: string;
    n: number;
    label: string;
}

describe('DataTableComponent fill handle (B1)', () => {
    let component: DataTableComponent<FillRow>;
    let fixture: ComponentFixture<DataTableComponent<FillRow>>;
    let data: FillRow[];

    beforeEach(async () => {
        await TestBed.configureTestingModule({ imports: [DataTableComponent] }).compileComponents();
        fixture = TestBed.createComponent(DataTableComponent<FillRow>);
        component = fixture.componentInstance;
        data = [
            { id: '1', n: 1, label: 'Item 1' },
            { id: '2', n: 2, label: 'Item 2' },
            { id: '3', n: 0, label: '' },
            { id: '4', n: 0, label: '' },
        ];
        fixture.componentRef.setInput('data', data);
        fixture.componentRef.setInput('columns', [
            { accessorKey: 'id', header: 'ID' },
            { accessorKey: 'n', header: 'N', valueSetter: (row: FillRow, v: unknown) => ({ ...row, n: v as number }) },
            { accessorKey: 'label', header: 'Label', valueSetter: (row: FillRow, v: unknown) => ({ ...row, label: v as string }) },
        ] as ColumnDef<FillRow>[]);
        fixture.componentRef.setInput('enableCellRangeSelection', true);
        fixture.componentRef.setInput('enableFillHandle', true);
        fixture.detectChanges();
    });

    it('fills a numeric series down from a selected range', () => {
        component.cellRange.set({ startRow: 0, startCol: 'n', endRow: 1, endCol: 'n' });
        component.fillDownTo(3);
        const rows = component.data();
        expect(rows.map((r) => r.n)).toEqual([1, 2, 3, 4]);
    });

    it('emits fillSeries with the filled rows and columns', () => {
        let event: unknown = null;
        component.fillSeries.subscribe((e) => (event = e));
        component.cellRange.set({ startRow: 0, startCol: 'n', endRow: 1, endCol: 'n' });
        component.fillDownTo(3);
        expect(event).toEqual({
            source: { minRow: 0, maxRow: 1 },
            filled: { startRow: 2, endRow: 3 },
            columnKeys: ['n'],
        });
    });

    it('is a no-op when the target row is not below the source', () => {
        component.cellRange.set({ startRow: 0, startCol: 'n', endRow: 1, endCol: 'n' });
        component.fillDownTo(1);
        expect(component.data().map((r) => r.n)).toEqual([1, 2, 0, 0]);
    });

    it('falls back to the focused cell as a 1×1 source when no range is selected', () => {
        component.focusedCell.set({ rowIndex: 0, columnKey: 'n' });
        component.fillDownTo(2);
        // single value repeats
        expect(component.data().map((r) => r.n)).toEqual([1, 1, 1, 0]);
    });

    it('has no handle position when nothing is focused or selected', () => {
        component.focusedCell.set(null);
        component.cellRange.set(null);
        fixture.detectChanges();
        expect(component['computeFillHandlePosition']()).toBeNull();
    });

    it('has no handle position when the scroll container is unavailable', () => {
        component.focusedCell.set({ rowIndex: 0, columnKey: 'n' });
        vi.spyOn(component, 'scrollContainerRef').mockReturnValue(undefined);
        expect(component['computeFillHandlePosition']()).toBeNull();
        vi.restoreAllMocks();
    });

    it('has no handle position when the target row is not rendered', () => {
        component.focusedCell.set({ rowIndex: 999, columnKey: 'n' });
        expect(component['computeFillHandlePosition']()).toBeNull();
    });

    it('has no handle position when the target column cell is not rendered in the row', () => {
        component.focusedCell.set({ rowIndex: 0, columnKey: 'not-a-real-column' });
        expect(component['computeFillHandlePosition']()).toBeNull();
    });

    it('positions the overlay via the after-render effect end-to-end', async () => {
        component.focusedCell.set({ rowIndex: 1, columnKey: 'n' });
        fixture.detectChanges();
        await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
        fixture.detectChanges();
        expect(component.fillHandlePosition()).not.toBeNull();
        expect(fixture.debugElement.queryAll(By.css('[data-slot="fill-handle"]'))).toHaveLength(1);
    });

    it('renders the overlay handle when a position is set, gated by enableFillHandle', () => {
        component.fillHandlePosition.set({ top: 12, left: 34 });
        fixture.detectChanges();
        expect(fixture.debugElement.queryAll(By.css('[data-slot="fill-handle"]'))).toHaveLength(1);

        fixture.componentRef.setInput('enableFillHandle', false);
        fixture.detectChanges();
        expect(fixture.debugElement.queryAll(By.css('[data-slot="fill-handle"]'))).toHaveLength(0);
    });

    it('extends the fill preview from a real mouse drag via elementFromPoint', () => {
        const rowEl = fixture.debugElement.query(By.css('[data-row-index="3"]')).nativeElement as HTMLElement;
        const doc = document as Document & { elementFromPoint?: (x: number, y: number) => Element | null };
        doc.elementFromPoint = () => rowEl;
        component.focusedCell.set({ rowIndex: 0, columnKey: 'n' });
        component.onFillHandleStart(new MouseEvent('mousedown'));
        expect(component.isCellInFillPreview(2, 'n')).toBe(false);
        document.dispatchEvent(new MouseEvent('mousemove', { clientX: 5, clientY: 5, bubbles: true }));
        expect(component.isCellInFillPreview(2, 'n')).toBe(true);
        expect(component.isCellInFillPreview(3, 'n')).toBe(true);
        expect(component.isCellInFillPreview(2, 'label')).toBe(false);
        document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });

    const finger = (clientY: number, identifier = 7) => ({ identifier, clientX: 5, clientY });
    const resting = { identifier: 1, clientX: 900, clientY: 0 };
    const touch = (type: string, touches: object[], changedTouches: object[]): TouchEvent =>
        Object.assign(new Event(type, { bubbles: true, cancelable: true }), { touches, changedTouches }) as unknown as TouchEvent;
    /** The row under a point is its `clientY`; a resting finger (y 0) is over row 0. */
    const rowsByPoint = (): void => {
        const doc = document as Document & { elementFromPoint?: (x: number, y: number) => Element | null };
        doc.elementFromPoint = (...[, y]) => fixture.debugElement.query(By.css(`[data-row-index="${y}"]`)).nativeElement as HTMLElement;
        component.focusedCell.set({ rowIndex: 0, columnKey: 'n' });
    };

    it('a right or middle press on the fill handle writes no cell', () => {
        rowsByPoint();
        component.fillHandlePosition.set({ top: 12, left: 34 });
        fixture.detectChanges();
        const handle = fixture.nativeElement.querySelector('[data-slot="fill-handle"]') as HTMLElement;
        const before = structuredClone(component.data());

        for (const button of [1, 2]) {
            handle.dispatchEvent(new MouseEvent('mousedown', { button, bubbles: true, cancelable: true }));
            document.dispatchEvent(new MouseEvent('mousemove', { clientX: 5, clientY: 3, bubbles: true }));
            expect(component.isCellInFillPreview(2, 'n')).toBe(false);
            document.dispatchEvent(new MouseEvent('mouseup', { button, bubbles: true }));
        }

        expect(component.data()).toEqual(before);
    });

    it('a touch fill drag follows its own finger and fills on that finger leaving', () => {
        rowsByPoint();
        const second = finger(1, 9);
        component.onFillHandleStart(touch('touchstart', [resting, finger(0)], [finger(0)]));
        component.onFillHandleStart(touch('touchstart', [resting, finger(0), second], [second]));

        document.dispatchEvent(touch('touchmove', [resting, finger(3), second], [finger(3)]));
        document.dispatchEvent(touch('touchend', [resting, finger(3)], [second]));
        expect(component.isCellInFillPreview(3, 'n')).toBe(true);
        expect(component.data().map((r) => r.n)).toEqual([1, 2, 0, 0]);

        document.dispatchEvent(touch('touchend', [resting], [finger(3)]));
        expect(component.data().map((r) => r.n)).toEqual([1, 1, 1, 1]);
    });

    it('a cancelled touch fill drag fills nothing', () => {
        rowsByPoint();
        component.onFillHandleStart(touch('touchstart', [finger(0)], [finger(0)]));
        document.dispatchEvent(touch('touchmove', [finger(3)], [finger(3)]));

        document.dispatchEvent(touch('touchcancel', [], [finger(3)]));

        expect(component.isCellInFillPreview(3, 'n')).toBe(false);
        expect(component.data().map((r) => r.n)).toEqual([1, 2, 0, 0]);
    });

    it('is a no-op with no fillSeries emitted when the column has no valueSetter', () => {
        component.cellRange.set({ startRow: 0, startCol: 'id', endRow: 1, endCol: 'id' });
        let event: unknown = null;
        component.fillSeries.subscribe((e) => (event = e));
        component.fillDownTo(3);
        expect(event).toBeNull();
    });

    it('skips rows past the end of the data when the fill target overruns it', () => {
        component.cellRange.set({ startRow: 0, startCol: 'n', endRow: 0, endCol: 'n' });
        component.fillDownTo(10);
        expect(component.data().map((r) => r.n)).toEqual([1, 1, 1, 1]);
    });

    it('fillDownTo is a no-op when the focused cell column is not navigable', () => {
        component.cellRange.set(null);
        component.focusedCell.set({ rowIndex: 0, columnKey: 'not-a-real-column' });
        let event: unknown = null;
        component.fillSeries.subscribe((e) => (event = e));
        component.fillDownTo(3);
        expect(event).toBeNull();
        expect(component.data().map((r) => r.n)).toEqual([1, 2, 0, 0]);
    });

    it('onFillHandleStart is a no-op when there is no source range or focused cell', () => {
        component.focusedCell.set(null);
        component.cellRange.set(null);
        const evt = new MouseEvent('mousedown');
        const spy = vi.spyOn(evt, 'preventDefault');
        component.onFillHandleStart(evt);
        expect(spy).not.toHaveBeenCalled();
    });
});

describe('DataTableComponent smart paste (B2)', () => {
    let component: DataTableComponent<FillRow>;
    let fixture: ComponentFixture<DataTableComponent<FillRow>>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({ imports: [DataTableComponent] }).compileComponents();
        fixture = TestBed.createComponent(DataTableComponent<FillRow>);
        component = fixture.componentInstance;
        fixture.componentRef.setInput('data', [
            { id: '1', n: 0, label: '' },
            { id: '2', n: 0, label: '' },
            { id: '3', n: 0, label: '' },
        ]);
        fixture.componentRef.setInput('columns', [
            { accessorKey: 'id', header: 'ID' },
            {
                accessorKey: 'n',
                header: 'N',
                valueSetter: (row: FillRow, v: unknown) => ({ ...row, n: v as number }),
                editValidator: (v: unknown) => (v as number) < 100 || 'too big',
            },
            { accessorKey: 'label', header: 'Label', valueSetter: (row: FillRow, v: unknown) => ({ ...row, label: v as string }) },
        ] as ColumnDef<FillRow>[]);
        fixture.componentRef.setInput('enableClipboardPaste', true);
        fixture.detectChanges();
    });

    it('writes a grid from the start cell across columns and rows, coercing numbers', () => {
        component['pasteGridAt'](0, 'n', [['10', 'a'], ['20', 'b']]);
        const rows = component.data();
        expect(rows[0]).toMatchObject({ n: 10, label: 'a' });
        expect(rows[1]).toMatchObject({ n: 20, label: 'b' });
        // numeric column received real numbers, not strings
        expect(typeof rows[0].n).toBe('number');
    });

    it('skips columns without a valueSetter and cells beyond the data', () => {
        let event: { cellsApplied: number; cellsRejected: number } | null = null;
        component.cellsPaste.subscribe((e) => (event = e));
        // 'id' has no valueSetter so it keeps its value; the second grid row falls past the last data row
        component['pasteGridAt'](2, 'id', [['x', '42'], ['y', '43']]);
        expect(component.data()).toEqual([
            { id: '1', n: 0, label: '' },
            { id: '2', n: 0, label: '' },
            { id: '3', n: 42, label: '' },
        ]);
        expect(event).toMatchObject({ cellsApplied: 1, cellsRejected: 0 });
    });

    it('rejects cells failing the editValidator and reports counts', () => {
        let event: { cellsApplied: number; cellsRejected: number } | null = null;
        component.cellsPaste.subscribe((e) => (event = e));
        component['pasteGridAt'](0, 'n', [['5'], ['999']]);
        expect(component.data().map((r) => r.n)).toEqual([5, 0, 0]);
        expect(event).toMatchObject({ cellsApplied: 1, cellsRejected: 1, rowsAffected: 2 });
    });

    it('is a no-op when the start column is not navigable', () => {
        let event: unknown = null;
        component.cellsPaste.subscribe((e) => (event = e));
        component['pasteGridAt'](0, 'not-a-column', [['5']]);
        expect(event).toBeNull();
    });

    it('coerces boolean-typed cells from the current cell value', () => {
        fixture.componentRef.setInput('data', [{ id: '1', n: 0, label: '', active: true } as unknown as FillRow]);
        fixture.componentRef.setInput('columns', [
            { accessorKey: 'id', header: 'ID' },
            { accessorKey: 'active', header: 'Active', valueSetter: (row: FillRow, v: unknown) => ({ ...row, active: v as boolean }) },
        ] as ColumnDef<FillRow>[]);
        fixture.detectChanges();
        component['pasteGridAt'](0, 'active', [['false']]);
        expect((component.data()[0] as unknown as { active: boolean }).active).toBe(false);
    });

    it('does not read the clipboard for a non-paste combo or for Ctrl+V with no focused cell', () => {
        const readText = vi.fn(() => Promise.resolve('9'));
        vi.stubGlobal('navigator', { clipboard: { readText } });
        try {
            component.focusedCell.set({ rowIndex: 0, columnKey: 'n' });
            component.onTableKeydown(new KeyboardEvent('keydown', { key: 'x', ctrlKey: true }));

            component.onTableKeydown(new KeyboardEvent('keydown', { key: 'V', ctrlKey: true, shiftKey: true }));
            component.focusedCell.set(null);
            component.onTableKeydown(new KeyboardEvent('keydown', { key: 'v', ctrlKey: true }));

            expect(readText).not.toHaveBeenCalled();
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it('onTableKeydown short-circuits to handlePasteKeydown on Ctrl+V, on a Hebrew layout too', async () => {
        const readText = vi.fn(() => Promise.resolve('9'));
        vi.stubGlobal('navigator', { clipboard: { readText } });
        component.focusedCell.set({ rowIndex: 0, columnKey: 'n' });
        component.onTableKeydown(new KeyboardEvent('keydown', { key: 'ה', code: 'KeyV', ctrlKey: true }));
        await Promise.resolve();
        await Promise.resolve();
        expect(component.data()[0].n).toBe(9);
        vi.unstubAllGlobals();
    });

    it('round-trips a copied range back through paste, formula-guarded cells included', async () => {
        const labels = ['=total', '- item', '@user', '-12', "'plain apostrophe text", "'=x"];
        fixture.componentRef.setInput('data', labels.map((label, i) => ({ id: String(i + 1), n: i, label })));
        fixture.detectChanges();
        let clipboard = '';
        vi.stubGlobal('navigator', {
            clipboard: {
                writeText: async (text: string) => { clipboard = text; },
                readText: async () => clipboard,
            },
        });
        try {
            component.cellRange.set({ startRow: 0, startCol: 'n', endRow: labels.length - 1, endCol: 'label' });
            await component.copyCellRangeToClipboard();
            expect(clipboard.split('\n').map((line) => line.split('\t')[1])).toEqual(
                ["'=total", "'- item", "'@user", '-12', "'plain apostrophe text", "''=x"],
            );

            fixture.componentRef.setInput('data', labels.map((...[, i]) => ({ id: String(i + 1), n: 0, label: '' })));
            fixture.detectChanges();
            component.cellRange.set(null);
            component.focusedCell.set({ rowIndex: 0, columnKey: 'n' });
            component.onTableKeydown(new KeyboardEvent('keydown', { key: 'v', ctrlKey: true }));
            await vi.waitFor(() => expect(component.data().map((r) => r.label)).toEqual(labels));
            expect(component.data().map((r) => r.n)).toEqual([0, 1, 2, 3, 4, 5]);
        } finally {
            vi.unstubAllGlobals();
        }
    });
});

describe('DataTableComponent edit history (B3)', () => {
    let component: DataTableComponent<FillRow>;
    let fixture: ComponentFixture<DataTableComponent<FillRow>>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({ imports: [DataTableComponent] }).compileComponents();
        fixture = TestBed.createComponent(DataTableComponent<FillRow>);
        component = fixture.componentInstance;
        fixture.componentRef.setInput('data', [
            { id: '1', n: 1, label: 'Item 1' },
            { id: '2', n: 2, label: 'Item 2' },
            { id: '3', n: 0, label: '' },
            { id: '4', n: 0, label: '' },
        ]);
        fixture.componentRef.setInput('columns', [
            { accessorKey: 'id', header: 'ID' },
            { accessorKey: 'n', header: 'N', valueSetter: (row: FillRow, v: unknown) => ({ ...row, n: v as number }) },
            { accessorKey: 'label', header: 'Label', valueSetter: (row: FillRow, v: unknown) => ({ ...row, label: v as string }) },
        ] as ColumnDef<FillRow>[]);
        fixture.componentRef.setInput('enableCellRangeSelection', true);
        fixture.componentRef.setInput('enableFillHandle', true);
        fixture.componentRef.setInput('enableEditHistory', true);
        fixture.detectChanges();
    });

    it('Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z drive undo/redo through onTableKeydown', () => {
        component.cellRange.set({ startRow: 0, startCol: 'n', endRow: 1, endCol: 'n' });
        component.fillDownTo(3);
        expect(component.data().map((r) => r.n)).toEqual([1, 2, 3, 4]);

        expect(component.canUndo()).toBe(true);
        component.onTableKeydown(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true }));
        expect(component.data().map((r) => r.n)).toEqual([1, 2, 0, 0]);

        component.onTableKeydown(new KeyboardEvent('keydown', { key: 'y', ctrlKey: true }));
        expect(component.data().map((r) => r.n)).toEqual([1, 2, 3, 4]);

        // Z on a Hebrew layout.
        component.onTableKeydown(new KeyboardEvent('keydown', { key: 'ז', code: 'KeyZ', ctrlKey: true }));
        expect(component.data().map((r) => r.n)).toEqual([1, 2, 0, 0]);

        component.onTableKeydown(new KeyboardEvent('keydown', { key: 'ז', code: 'KeyZ', ctrlKey: true, shiftKey: true }));
        expect(component.data().map((r) => r.n)).toEqual([1, 2, 3, 4]);
    });

    it('does not undo on a plain z or on Ctrl+Z while a cell is being edited', () => {
        component.cellRange.set({ startRow: 0, startCol: 'n', endRow: 1, endCol: 'n' });
        component.fillDownTo(3);

        component.onTableKeydown(new KeyboardEvent('keydown', { key: 'z' }));
        expect(component.data().map((r) => r.n)).toEqual([1, 2, 3, 4]);

        component.editingCell.set({ rowIndex: 0, columnKey: 'n' });
        component.onTableKeydown(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true }));
        expect(component.data().map((r) => r.n)).toEqual([1, 2, 3, 4]);
        component.editingCell.set(null);
    });

    it('passes a Ctrl-modified key other than z/y on to cell navigation', () => {
        component.focusedCell.set({ rowIndex: 0, columnKey: 'id' });
        component.onTableKeydown(new KeyboardEvent('keydown', { key: 'End', ctrlKey: true }));
        expect(component.focusedCell()).toEqual({ rowIndex: 3, columnKey: 'label' });
    });

    it('tracks canUndo / canRedo', () => {
        expect(component.canUndo()).toBe(false);
        component.cellRange.set({ startRow: 0, startCol: 'n', endRow: 1, endCol: 'n' });
        component.fillDownTo(3);
        expect(component.canUndo()).toBe(true);
        expect(component.canRedo()).toBe(false);
        component.undoEdit();
        expect(component.canUndo()).toBe(false);
        expect(component.canRedo()).toBe(true);
    });

    it('undoes an inline edit', () => {
        component.editingCell.set({ rowIndex: 0, columnKey: 'n' });
        component.editValue.set(99);
        component.commitEdit();
        expect(component.data()[0].n).toBe(99);
        component.undoEdit();
        expect(component.data()[0].n).toBe(1);
    });

    it('clears the redo stack when a new edit happens after an undo', () => {
        component.cellRange.set({ startRow: 0, startCol: 'n', endRow: 1, endCol: 'n' });
        component.fillDownTo(3);
        component.undoEdit();
        expect(component.canRedo()).toBe(true);
        // a fresh fill should drop the redo history
        component.cellRange.set({ startRow: 0, startCol: 'label', endRow: 1, endCol: 'label' });
        component.fillDownTo(3);
        expect(component.canRedo()).toBe(false);
    });

    it('does not record history when disabled', () => {
        fixture.componentRef.setInput('enableEditHistory', false);
        component.cellRange.set({ startRow: 0, startCol: 'n', endRow: 1, endCol: 'n' });
        component.fillDownTo(3);
        expect(component.canUndo()).toBe(false);
    });

    it('undoEdit/redoEdit are no-ops with empty stacks', () => {
        expect(() => component.undoEdit()).not.toThrow();
        expect(() => component.redoEdit()).not.toThrow();
        expect(component.canUndo()).toBe(false);
        expect(component.canRedo()).toBe(false);
    });

    it('applyValueSetter is a no-op when the row is not found in data (private)', () => {
        const applyValueSetter = (component as unknown as {
            applyValueSetter: (col: ColumnDef<FillRow>, row: FillRow, newValue: unknown) => void;
        }).applyValueSetter.bind(component);
        const col = component.columns().find((c) => c.accessorKey === 'n')!;
        const before = component.data();
        applyValueSetter(col, { id: 'not-in-data', n: 999, label: '' }, 123);
        expect(component.data()).toBe(before);
    });

    it('writeCellByKey is a no-op for a column with no valueSetter or an unknown row id (private)', () => {
        const writeCellByKey = (component as unknown as {
            writeCellByKey: (rowId: string, columnKey: string, value: unknown) => void;
        }).writeCellByKey.bind(component);
        const before = component.data();

        writeCellByKey('1', 'id', 'ignored'); // 'id' column has no valueSetter
        expect(component.data()).toBe(before);

        writeCellByKey('not-a-real-id', 'n', 42);
        expect(component.data()).toBe(before);
    });
});

describe('DataTableComponent - theme preset', () => {
    const isJsdom = navigator.userAgent.includes('jsdom');
    let fixture: ComponentFixture<DataTableComponent<TestData>>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({ imports: [DataTableComponent] }).compileComponents();
        fixture = TestBed.createComponent(DataTableComponent<TestData>);
        fixture.componentRef.setInput('data', TEST_DATA);
        fixture.componentRef.setInput('columns', TEST_COLUMNS);
    });

    afterEach(() => {
        document.documentElement.classList.remove('dark');
    });

    const primary = (): string =>
        getComputedStyle(fixture.nativeElement as HTMLElement).getPropertyValue('--primary').trim();

    it('carries no preset attribute while the theme is unset', () => {
        fixture.detectChanges();
        expect((fixture.nativeElement as HTMLElement).hasAttribute('data-ui-theme')).toBe(false);
    });

    it('reflects the theme name onto the host', () => {
        fixture.componentRef.setInput('theme', 'violet');
        fixture.detectChanges();
        expect((fixture.nativeElement as HTMLElement).dataset['uiTheme']).toBe('violet');
    });

    (isJsdom ? it.skip : it)('resolves the preset tokens on the host, and the dark variant under a .dark ancestor', () => {
        fixture.componentRef.setInput('theme', 'slate');
        fixture.detectChanges();
        expect(primary()).toBe('oklch(0.208 0.042 265.755)');

        document.documentElement.classList.add('dark');
        expect(primary()).toBe('oklch(0.929 0.013 255.508)');
    });
});

describe('DataTableComponent - paging only what a pager can reach', () => {
    interface Member {
        id: string;
        name: string;
        team: string;
        children?: Member[];
    }

    const COLUMNS: ColumnDef<Member>[] = [
        { accessorKey: 'name', header: 'Name' },
        { accessorKey: 'team', header: 'Team' },
    ];
    const member = (i: number): Member => ({ id: `m${i}`, name: `Member ${i}`, team: ['Design', 'Platform', 'Sales'][i % 3] });
    const flatMembers = Array.from({ length: 60 }, (...[, i]) => member(i));
    // 30 leads with one report each: 60 rows once every node is expanded
    const treeMembers = Array.from({ length: 30 }, (...[, i]) => ({ ...member(i), children: [member(100 + i)] }));

    async function render(data: Member[], inputs: Record<string, unknown>): Promise<ComponentFixture<DataTableComponent<Member>>> {
        await TestBed.configureTestingModule({ imports: [DataTableComponent] }).compileComponents();
        const fixture = TestBed.createComponent(DataTableComponent<Member>);
        fixture.componentRef.setInput('data', data);
        fixture.componentRef.setInput('columns', COLUMNS);
        for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
        fixture.detectChanges();
        return fixture;
    }

    it.each([
        { mode: 'flat', data: flatMembers, inputs: {}, last: 'Member 59' },
        { mode: 'grouped', data: flatMembers, inputs: { groupBy: 'team' }, last: 'Member 59' },
        { mode: 'tree', data: treeMembers, inputs: { enableSubRows: true, subRowDefaultExpanded: -1 }, last: 'Member 129' },
    ])('renders every row when the pagination controls are hidden, in $mode mode', async ({ data, inputs, last }) => {
        const fixture = await render(data, { ...inputs, showPagination: false });

        const names = [...(fixture.nativeElement as HTMLElement).querySelectorAll('ui-table-body [data-column="name"]')]
            .map((cell) => cell.textContent?.trim());
        expect(names).toHaveLength(60);
        expect(names).toContain(last);
    });

    it('maps a rendered index to its row across the whole list under virtual scroll, which the pager cannot page', async () => {
        const fixture = await render(flatMembers, { enableVirtualScroll: true });

        expect(fixture.componentInstance.getRenderedRowAt(59)?.name).toBe('Member 59');
    });
});
