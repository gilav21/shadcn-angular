// The data-table's advanced filter is a `ui-query-builder` over fields derived
// from the column definitions — `specs/query-builder-spec.md` T-15, UC-13.
// The evaluator's parity cases moved to `lib/query.spec.ts`; these tests cover
// only what the table adds: deriving typed fields, reading cells through the
// column, and the toolbar popover.
import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { QueryField, QueryGroup } from '../../lib/query';
import { QUERY_BUILDER_LOCALES } from '../query-builder';
import { DataTableComponent } from './data-table.component';
import { DATA_TABLE_LOCALE_EN, type DataTableLocale } from './data-table.locales';
import { ColumnDef } from './data-table.types';
import { CODE_ONLY_ISSUES, droppedFilterWarnings, finishedQuery } from './data-table.utils';

let originalResizeObserver: typeof ResizeObserver | undefined;

beforeEach(() => {
  originalResizeObserver = globalThis.ResizeObserver;
  globalThis.ResizeObserver = class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  } as unknown as typeof ResizeObserver;
});

afterEach(() => {
  if (originalResizeObserver) {
    globalThis.ResizeObserver = originalResizeObserver;
  } else {
    Reflect.deleteProperty(globalThis, 'ResizeObserver');
  }
});

interface Invoice {
  id: string;
  customer: { name: string };
  amount: number;
  issued: string;
  // A SQL store's tinyint as well as a boolean: the checkbox shows 1 as checked.
  paid: boolean | number;
  status: 'draft' | 'sent' | 'overdue';
  region: string;
  reviewed: boolean;
  // A JSON API's string flag: without a checkbox editor nothing reads 'false' as truthy.
  archived: boolean | string;
  note: string;
  labels: string[];
}

const INVOICES: Invoice[] = [
  { id: 'INV-1', customer: { name: 'Acme' }, amount: 1200, issued: '2027-03-14T08:30:00Z', paid: 1, status: 'sent', region: 'emea', reviewed: true, archived: 'false', note: '', labels: ['urgent'] },
  { id: 'INV-2', customer: { name: 'Globex' }, amount: 50, issued: '2027-03-15', paid: 0, status: 'overdue', region: 'amer', reviewed: false, archived: true, note: 'call back', labels: [] },
  { id: 'INV-3', customer: { name: 'Initech' }, amount: 1800, issued: '2027-03-14T23:10:00Z', paid: false, status: 'draft', region: 'apac', reviewed: true, archived: false, note: '', labels: ['urgent', 'vip'] },
];

/** Every way a column can describe its filter type: explicit, through its editor, or not at all. */
const COLUMNS: ColumnDef<Invoice>[] = [
  // A text filter over a select editor: the editor's options do not turn a typed-in value into a choice.
  { accessorKey: 'id', header: 'Invoice', filterType: 'text', editType: 'select', editOptions: [{ label: 'First', value: 'INV-1' }] },
  { accessorKey: 'customer', header: 'Customer', accessorFn: (row) => row.customer.name },
  { accessorKey: 'amount', header: 'Amount', filterType: 'number' },
  { accessorKey: 'issued', header: 'Issued', editable: true, editType: 'date' },
  { accessorKey: 'paid', header: 'Paid', editType: 'checkbox' },
  {
    accessorKey: 'status',
    header: 'Status',
    editType: 'select',
    editOptions: [{ label: 'None', value: null }, { label: 'Unset', value: '' }, { label: 'Draft', value: 'draft' }, { label: 'Sent', value: 'sent' }, { label: 'Overdue', value: 'overdue' }],
  },
  {
    accessorKey: 'region',
    header: 'Region',
    editType: 'select',
    editOptions: [{ label: 'emea', value: 'emea' }],
    filterType: 'select',
    filterOptions: [{ label: 'EMEA', value: 'emea' }, { label: 'Americas', value: 'amer' }, { label: 'APAC', value: 'apac' }],
  },
  { accessorKey: 'reviewed', header: 'Reviewed', editType: 'select', editOptions: [{ label: 'Yes', value: true }, { label: 'No', value: false }] },
  { accessorKey: 'archived', header: 'Archived', filterType: 'boolean' },
  { accessorKey: 'note', header: 'Note' },
  // Options still loading: the list type stays, so a restored condition on it keeps filtering.
  { accessorKey: 'labels', header: 'Labels', filterType: 'multiselect', filterOptions: [] },
];

const group = (combinator: 'and' | 'or', rules: QueryGroup['rules'], not = false): QueryGroup =>
  ({ type: 'group', combinator, not, rules });

describe('DataTableComponent advanced filter (T-15)', () => {
  let component: DataTableComponent<Invoice>;
  let fixture: ComponentFixture<DataTableComponent<Invoice>>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [DataTableComponent] }).compileComponents();
    fixture = TestBed.createComponent(DataTableComponent<Invoice>);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('data', INVOICES);
    fixture.componentRef.setInput('columns', COLUMNS);
    fixture.componentRef.setInput('enableAdvancedFilter', true);
    fixture.detectChanges();
  });

  const ids = (): string[] => component.filteredData().map((r) => r.id);

  it('derives a typed field from each column: filterType first, then editType, then untyped text; options from filterOptions, then editOptions without the blank one (isEmpty covers it); a list type without options yet keeps its type', () => {
    expect(component.queryFields()).toEqual([
      { name: 'id', label: 'Invoice', type: 'text' },
      { name: 'customer', label: 'Customer', type: 'text' },
      { name: 'amount', label: 'Amount', type: 'number' },
      { name: 'issued', label: 'Issued', type: 'date' },
      { name: 'paid', label: 'Paid', type: 'boolean' },
      {
        name: 'status',
        label: 'Status',
        type: 'select',
        options: [{ label: 'Draft', value: 'draft' }, { label: 'Sent', value: 'sent' }, { label: 'Overdue', value: 'overdue' }],
      },
      {
        name: 'region',
        label: 'Region',
        type: 'select',
        options: [{ label: 'EMEA', value: 'emea' }, { label: 'Americas', value: 'amer' }, { label: 'APAC', value: 'apac' }],
      },
      { name: 'reviewed', label: 'Reviewed', type: 'select', options: [{ label: 'Yes', value: 'true' }, { label: 'No', value: 'false' }] },
      { name: 'archived', label: 'Archived', type: 'boolean' },
      { name: 'note', label: 'Note', type: 'text' },
      { name: 'labels', label: 'Labels', type: 'multiselect', options: [] },
    ]);
  });

  it('filters with each field type, reading cells through the column (accessorFn included)', () => {
    component.advancedFilter.set(group('and', [{ type: 'condition', field: 'amount', operator: 'between', value: [1000, 1800] }]));
    expect(ids()).toEqual(['INV-1', 'INV-3']);

    // A day matches every time within it: both timestamps on the 14th, not the 15th.
    component.advancedFilter.set(group('and', [{ type: 'condition', field: 'issued', operator: 'equals', value: '2027-03-14' }]));
    expect(ids()).toEqual(['INV-1', 'INV-3']);

    component.advancedFilter.set(group('or', [
      { type: 'condition', field: 'paid', operator: 'isTrue' },
      { type: 'condition', field: 'status', operator: 'in', value: ['overdue'] },
    ]));
    expect(ids()).toEqual(['INV-1', 'INV-2']);

    component.advancedFilter.set(group('and', [{ type: 'condition', field: 'archived', operator: 'isTrue' }]));
    expect(ids()).toEqual(['INV-2']);

    component.advancedFilter.set(group('and', [{ type: 'condition', field: 'labels', operator: 'containsAny', value: ['vip'] }]));
    expect(ids()).toEqual(['INV-3']);

    component.advancedFilter.set(group('and', [
      { type: 'condition', field: 'customer', operator: 'startsWith', value: 'glo' },
      { type: 'condition', field: 'note', operator: 'isNotEmpty' },
    ]));
    expect(ids()).toEqual(['INV-2']);

    component.advancedFilter.set(group('and', [{ type: 'condition', field: 'region', operator: 'equals', value: 'apac' }], true));
    expect(ids()).toEqual(['INV-1', 'INV-2']);

    // A select over boolean edit options: the option the builder offers matches the boolean cells.
    component.advancedFilter.set(group('and', [{ type: 'condition', field: 'reviewed', operator: 'equals', value: 'false' }]));
    expect(ids()).toEqual(['INV-2']);

    // Tuple rows: a numeric accessorKey names its field '2', and its checkbox still reads 1 as checked.
    type Tuple = [string, string, number];
    const tuples = TestBed.createComponent(DataTableComponent<Tuple>);
    tuples.componentRef.setInput('data', [['T-1', 'Acme', 1], ['T-2', 'Globex', 0]] satisfies Tuple[]);
    tuples.componentRef.setInput('columns', [{ accessorKey: 0, header: 'Id' }, { accessorKey: 2, header: 'Active', editType: 'checkbox' }] satisfies ColumnDef<Tuple>[]);
    tuples.componentRef.setInput('enableAdvancedFilter', true);
    tuples.componentInstance.advancedFilter.set(group('and', [{ type: 'condition', field: '2', operator: 'isTrue' }]));
    tuples.detectChanges();
    expect(tuples.componentInstance.filteredData().map((row) => row[0])).toEqual(['T-1']);
  });

  it('advancedFilterCount counts the conditions it filters by across nested groups, not one still being built; clearAdvancedFilter resets it', () => {
    component.advancedFilter.set(group('and', [
      { type: 'condition', field: 'amount', operator: 'gt', value: 1000 },
      group('or', [
        { type: 'condition', field: 'customer', operator: 'contains', value: 'a' },
        { type: 'condition', field: 'customer', operator: 'contains', value: 'b' },
        { type: 'condition', field: 'issued', operator: 'equals', value: null },
      ]),
    ]));
    expect(component.advancedFilterCount()).toBe(3);

    component.clearAdvancedFilter();
    expect(component.advancedFilter()).toBeNull();
    expect(component.advancedFilterCount()).toBe(0);
  });

  it('onAdvancedFilterChange returns to page 0 so a narrowing edit cannot strand the view', () => {
    component.paginationState.set({ pageIndex: 2, pageSize: 1 });
    const tree = group('and', [{ type: 'condition', field: 'amount', operator: 'gt', value: 1000 }]);

    component.onAdvancedFilterChange(tree);

    expect(component.advancedFilter()).toEqual(tree);
    expect(component.paginationState().pageIndex).toBe(0);

    // An edit that applies nothing new yet (a condition just added) keeps the page the user is on.
    component.paginationState.set({ pageIndex: 1, pageSize: 1 });
    component.onAdvancedFilterChange(group('and', [...tree.rules, { type: 'condition', field: 'amount', operator: 'equals', value: null }]));
    expect(component.paginationState().pageIndex).toBe(1);
    expect(component.paginationState().pageSize).toBe(1);
  });

  it('a condition the builder marks, unfinished or invalid, and a group with nothing in it filter nothing and are not sent to a server', () => {
    const amountOver1000 = { type: 'condition', field: 'amount', operator: 'gt', value: 1000 } as const;
    // An OR beside: a group of unfinished conditions (one bound, an empty option list), a group of
    // invalid ones (a reversed range, text in a number field, an operator the field no longer
    // offers, as a migrated version-1 rule has, an option removed since, a column that is gone), and a group just added.
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    component.advancedFilter.set(group('or', [
      amountOver1000,
      group('and', [
        { type: 'condition', field: 'issued', operator: 'between', value: ['2027-03-15', null] },
        { type: 'condition', field: 'status', operator: 'in', value: [] },
      ]),
      group('or', [
        { type: 'condition', field: 'amount', operator: 'between', value: [100, 10] },
        { type: 'condition', field: 'amount', operator: 'gt', value: 'lots' },
        { type: 'condition', field: 'status', operator: 'contains', value: 'ver' },
        { type: 'condition', field: 'status', operator: 'equals', value: 'archived' },
        { type: 'condition', field: 'vendor', operator: 'equals', value: 'Acme' },
      ]),
      group('and', []),
    ]));
    fixture.detectChanges();

    expect(ids()).toEqual(['INV-1', 'INV-3']);
    // Each dropped condition is said once, in development. With the builder shown, the builder names a
    // column that is gone and the table a rule only code could bring in (the migrated `contains`);
    // without it, the table names every dropped condition it has not named yet.
    const logged = (): string[] => errors.mock.calls.map(([message]) => String(message));
    expect([...logged()].sort((a, b) => a.localeCompare(b))).toEqual([
      expect.stringMatching(/^\[query-builder\] Unknown field "vendor"/),
      '[ui-data-table] advancedFilter: "Status" does not support "contains". That condition filters nothing.',
    ]);
    fixture.componentRef.setInput('enableAdvancedFilter', false);
    fixture.detectChanges();
    expect(logged().slice(2)).toEqual([
      '[ui-data-table] advancedFilter: "Issued" needs both bounds. That condition filters nothing.',
      '[ui-data-table] advancedFilter: "Status" needs a value. That condition filters nothing.',
      expect.stringMatching(/^\[ui-data-table\] advancedFilter: "Amount": the first bound is after the second/),
      expect.stringMatching(/^\[ui-data-table\] advancedFilter: "Amount" needs a valid number/),
      expect.stringMatching(/^\[ui-data-table\] advancedFilter: "Status" needs one of its options/),
      expect.stringMatching(/^\[ui-data-table\] advancedFilter: Unknown field "vendor"/),
    ]);
    // A hidden toolbar hides the builder too: the table names every dropped condition itself.
    const hidden = TestBed.createComponent(DataTableComponent<Invoice>);
    for (const [name, value] of [['data', INVOICES], ['columns', COLUMNS], ['enableAdvancedFilter', true], ['showToolbar', false]] as const) {
      hidden.componentRef.setInput(name, value);
    }
    hidden.componentInstance.advancedFilter.set(component.advancedFilter());
    hidden.detectChanges();
    const fromTable = (messages: string[]) => messages.filter((m) => m.startsWith('[ui-data-table] advancedFilter:')).sort((a, b) => a.localeCompare(b));
    expect(fromTable(logged().slice(8))).toEqual(fromTable(logged().slice(0, 8)));
    errors.mockRestore();
    fixture.componentRef.setInput('enableAdvancedFilter', true);
    fixture.detectChanges();
    expect(component.advancedFilterCount()).toBe(1);
    expect(component.queryState().advancedFilter).toEqual(group('or', [amountOver1000]));
    expect(component.currentQuery().advancedFilter).toEqual(group('or', [amountOver1000]));
    expect(component.getViewState().advancedFilter?.rules).toHaveLength(4);

    // A bound tree that is no query filters nothing, and the builder gets an empty query, not the tree it would throw on.
    const warned = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    component.advancedFilter.set({ type: 'group', combinator: 'and' } as unknown as QueryGroup);
    fixture.detectChanges();
    expect(ids()).toEqual(['INV-1', 'INV-2', 'INV-3']);
    expect(component.advancedFilterGroup().rules).toEqual([]);
    expect(warned).toHaveBeenCalledWith('[ui-data-table] advancedFilter: Not a query: a group needs a list of rules. The filter filters nothing.');
    warned.mockRestore();
    // Such a tree is not saved, so the rest of the view still restores.
    expect(component.getViewState().advancedFilter).toBeNull();
    expect(component.applyViewState(component.getViewState())).toBe(true);

    // A tree the table filters by comes back from its own token: a server's, with numeric ids and no rule types.
    const served = { type: 'group', combinator: 'and', rules: [{ id: 7, field: 'amount', operator: 'gt', value: 1000 }] } as unknown as QueryGroup;
    component.advancedFilter.set(served);
    fixture.detectChanges();
    expect(ids()).toEqual(['INV-1', 'INV-3']);
    const token = component.getViewState();
    component.advancedFilter.set(null);
    expect(component.applyViewState(token)).toBe(true);
    expect(component.advancedFilter()).toEqual(served);
  });

  it('the toolbar popover holds a ui-query-builder over the derived fields, and what the user builds there filters the table', async () => {
    // The first field is a number: a new condition on it compares to no value yet.
    fixture.componentRef.setInput('columns', [COLUMNS[2], ...COLUMNS.filter((c) => c !== COLUMNS[2])]);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const trigger = host.querySelector<HTMLButtonElement>('[data-slot="advanced-filter-trigger"]')!;
    expect(trigger.textContent?.trim()).toBe('Filter');
    trigger.click();
    fixture.detectChanges();
    await fixture.whenStable();

    const builder = document.querySelector<HTMLElement>('ui-query-builder')!;
    expect(builder).toBeTruthy();
    Array.from(builder.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Add condition')!.click();
    fixture.detectChanges();

    // A new condition starts on the first field, Amount, with its first operator and no value yet; it hides no row.
    expect(component.advancedFilter()?.rules).toEqual([
      expect.objectContaining({ type: 'condition', field: 'amount', operator: 'equals', value: null }),
    ]);
    // No badge for it either, but "Clear all filters" can already remove it.
    expect(trigger.textContent?.trim()).toBe('Filter');
    expect(ids()).toEqual(['INV-1', 'INV-2', 'INV-3']);
    expect(Array.from(document.querySelectorAll('button'), (b) => b.textContent?.trim())).toContain('Clear all filters');

    const value = builder.querySelector<HTMLInputElement>('[data-slot="query-value"] input')!;
    value.value = '50';
    value.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(ids()).toEqual(['INV-2']);
    expect(trigger.textContent).toContain('1');
  });

  /*
   * Two classes: a library language (Hebrew: the builder's own Hebrew words),
   * and a consumer's dictionary for a language the builder has no words for
   * (Yiddish): English words, but still the table's right-to-left direction.
   */
  it.each([
    { language: 'a library language', locale: 'he', addCondition: QUERY_BUILDER_LOCALES['he'].addCondition },
    { language: 'a custom right-to-left dictionary', locale: { ...DATA_TABLE_LOCALE_EN, code: 'yi', rtl: true }, addCondition: QUERY_BUILDER_LOCALES['en'].addCondition },
    // …unless the dictionary brings the builder's words along.
    {
      language: 'a custom dictionary with builder words',
      locale: { ...DATA_TABLE_LOCALE_EN, code: 'yi', rtl: true, queryBuilder: { addCondition: 'צולייגן אַ באַדינג' } },
      addCondition: 'צולייגן אַ באַדינג',
    },
  ])('the builder follows the table\'s locale: $language opens a right-to-left builder in its words', async ({ locale, addCondition }) => {
    fixture.componentRef.setInput('locale', locale);
    fixture.detectChanges();
    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('[data-slot="advanced-filter-trigger"]')!.click();
    fixture.detectChanges();
    await fixture.whenStable();

    const builder = document.querySelector<HTMLElement>('ui-query-builder')!;
    expect(builder.getAttribute('dir')).toBe('rtl');
    expect(Array.from(builder.querySelectorAll('button'), (b) => b.textContent?.trim())).toContain(addCondition);
  });

  it('builder words in a table dictionary are laid over the builder\'s own for its code, section by section', async () => {
    const he = QUERY_BUILDER_LOCALES['he'];
    const words: DataTableLocale = { ...DATA_TABLE_LOCALE_EN, code: 'he', rtl: true, queryBuilder: { operators: { equals: 'שווה בדיוק' } } };
    fixture.componentRef.setInput('locale', words);
    fixture.detectChanges();
    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('[data-slot="advanced-filter-trigger"]')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    const builder = document.querySelector<HTMLElement>('ui-query-builder')!;
    Array.from(builder.querySelectorAll('button')).find((b) => b.textContent?.trim() === he.addCondition)!.click();
    fixture.detectChanges();
    await fixture.whenStable();

    // The first column is text: its first operator, `contains`, keeps the builder's Hebrew.
    const operator = builder.querySelectorAll('[data-slot="query-condition"] [role="combobox"]')[1];
    expect(operator.textContent?.trim()).toBe(he.operators.contains);
  });

  it('resolvedLoaderComponentInputs merges the loading trigger into the custom loader inputs', () => {
    fixture.componentRef.setInput('loaderComponentInputs', { color: 'blue' });
    component.setLoadingTrigger('sorting');
    expect(component.resolvedLoaderComponentInputs()).toEqual({ color: 'blue', trigger: 'sorting' });
  });
});

describe('droppedFilterWarnings', () => {
  const fields: QueryField[] = [{ name: 'id', label: 'Invoice', type: 'text' }, { name: 'amount', label: 'Amount', type: 'number' }];
  const condition = (field: string, operator: string, value?: unknown) =>
    ({ type: 'condition', field, operator, value }) as QueryGroup['rules'][number];
  // A rule a restored view or a binding brought in, and one a person is still typing.
  const filter = group('and', [condition('id', 'gt', 38), condition('ghost', 'contains', 'x'), condition('amount', 'equals', '')]);

  it('warns about a rule only code can bring in while the builder is shown, and about every dropped condition without it', () => {
    // The builder names an unknown field itself, so the table does not repeat it.
    expect(droppedFilterWarnings(filter, fields, CODE_ONLY_ISSUES)).toEqual([
      '[ui-data-table] advancedFilter: "Invoice" does not support "gt". That condition filters nothing.',
    ]);
    expect(droppedFilterWarnings(filter, fields)).toEqual([
      '[ui-data-table] advancedFilter: "Invoice" does not support "gt". That condition filters nothing.',
      expect.stringContaining('ghost'),
      '[ui-data-table] advancedFilter: "Amount" needs a value. That condition filters nothing.',
    ]);
    expect(droppedFilterWarnings(null, fields)).toEqual([]);
    // A bound tree that is no query filters nothing, and says why.
    const notAQuery = { type: 'group', combinator: 'none', rules: [condition('amount', 'gt', 1000)] } as unknown as QueryGroup;
    expect(droppedFilterWarnings(notAQuery, fields)).toEqual(['[ui-data-table] advancedFilter: Not a query: unknown combinator "none". The filter filters nothing.']);
    expect(finishedQuery(notAQuery, fields)).toBeNull();
  });
});
