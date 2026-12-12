import { Component, ChangeDetectionStrategy, computed, inject, linkedSignal, signal } from '@angular/core';
import { JsonPipe } from '@angular/common';
import {
  QueryBuilderComponent,
  QueryValueEditorDirective,
  RatingComponent,
  TableBodyComponent,
  TableCellComponent,
  TableComponent,
  TableHeadComponent,
  TableHeaderComponent,
  TableRowComponent,
} from '../../../../../packages/components/ui';
import { UI_LOCALE_ID, interpolate } from '../../../../../packages/components/lib/i18n';
import { evaluateQuery, serializeQuery, validateQuery, type QueryField, type QueryGroup } from '../../../../../packages/components/lib/query';
import { toSql } from '../../../../../packages/components/lib/query-export';
import { QUERY_BUILDER_DEMO_LOCALES } from './query-builder-demo.locales';

interface Customer {
  id: number;
  name: string;
  age: number;
  signupDate: string;
  active: boolean;
  country: string;
  tags: string[];
}

const CUSTOMERS: Customer[] = [
  { id: 1, name: 'Ada Lovelace', age: 36, signupDate: '2026-02-11', active: true, country: 'US', tags: ['vip'] },
  { id: 2, name: 'Grace Hopper', age: 52, signupDate: '2025-09-30', active: true, country: 'US', tags: [] },
  { id: 3, name: 'Lena Fischer', age: 29, signupDate: '2026-05-02', active: false, country: 'DE', tags: ['trial'] },
  { id: 4, name: 'Noa Levi', age: 41, signupDate: '2026-07-19', active: true, country: 'IL', tags: ['vip', 'churn'] },
  { id: 5, name: 'Kenji Sato', age: 33, signupDate: '2024-12-01', active: true, country: 'JP', tags: ['churn'] },
  { id: 6, name: 'Jonas Becker', age: 47, signupDate: '2026-03-23', active: true, country: 'DE', tags: [] },
  { id: 7, name: 'Maya Cohen', age: 24, signupDate: '2026-10-05', active: false, country: 'IL', tags: ['trial'] },
];

const START_QUERY: QueryGroup = {
  type: 'group',
  combinator: 'and',
  rules: [
    { type: 'condition', field: 'active', operator: 'isTrue' },
    {
      type: 'group',
      combinator: 'or',
      rules: [
        { type: 'condition', field: 'country', operator: 'in', value: ['DE', 'IL'] },
        { type: 'condition', field: 'age', operator: 'gte', value: 50 },
      ],
    },
  ],
};

const FLAT_QUERY: QueryGroup = {
  type: 'group',
  combinator: 'and',
  rules: [
    { type: 'condition', field: 'name', operator: 'startsWith', value: 'N' },
    { type: 'condition', field: 'age', operator: 'between', value: [30, 45] },
  ],
};

const RATING_QUERY: QueryGroup = {
  type: 'group',
  combinator: 'and',
  rules: [
    { type: 'condition', field: 'product', operator: 'contains', value: 'lamp' },
    { type: 'condition', field: 'stars', operator: 'gte', value: 4 },
  ],
};

@Component({
  selector: 'app-query-builder-demo',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    JsonPipe,
    QueryBuilderComponent,
    QueryValueEditorDirective,
    RatingComponent,
    TableComponent,
    TableHeaderComponent,
    TableBodyComponent,
    TableRowComponent,
    TableHeadComponent,
    TableCellComponent,
  ],
  template: `
    <section class="space-y-8">
      <div class="space-y-2">
        <h2 id="query-builder" class="text-2xl font-semibold scroll-m-20">{{ t().heading }}</h2>
        <p class="text-muted-foreground">{{ t().description }}</p>
      </div>

      <div class="space-y-3">
        <h3 class="text-lg font-medium">{{ t().filterHeading }}</h3>
        <p class="text-muted-foreground text-sm">{{ t().filterDescription }}</p>
        <ui-query-builder [fields]="fields()" [(query)]="query" />
        <p class="text-sm font-medium" aria-live="polite">
          {{ matchCount() }}
          @if (!complete()) {
            <span class="text-muted-foreground font-normal">{{ t().incomplete }}</span>
          }
        </p>
        <ui-table>
          <ui-table-header>
            <ui-table-row>
              <ui-table-head>{{ t().columnName }}</ui-table-head>
              <ui-table-head class="w-16 sm:w-[80px] flex-none">{{ t().columnAge }}</ui-table-head>
              <ui-table-head>{{ t().columnCountry }}</ui-table-head>
            </ui-table-row>
          </ui-table-header>
          <ui-table-body>
            @for (customer of matches(); track customer.id) {
              <ui-table-row>
                <ui-table-cell class="font-medium">{{ customer.name }}</ui-table-cell>
                <ui-table-cell class="w-16 sm:w-[80px] flex-none">{{ customer.age }}</ui-table-cell>
                <ui-table-cell>{{ countryLabel(customer.country) }}</ui-table-cell>
              </ui-table-row>
            } @empty {
              <ui-table-row>
                <ui-table-cell class="flex-1 text-muted-foreground">{{ t().noMatches }}</ui-table-cell>
              </ui-table-row>
            }
          </ui-table-body>
        </ui-table>
        <div class="grid gap-3 md:grid-cols-2">
          <div class="min-w-0 space-y-1">
            <p class="text-sm font-medium">{{ t().jsonLabel }}</p>
            <pre tabindex="0" class="bg-muted max-h-72 overflow-auto rounded-md p-3 text-xs" dir="ltr">{{ appliedQuery() | json }}</pre>
          </div>
          <div class="min-w-0 space-y-1">
            <p class="text-sm font-medium">{{ t().sqlLabel }}</p>
            <pre tabindex="0" class="bg-muted max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-md p-3 text-xs" dir="ltr">{{ sql() }}</pre>
          </div>
        </div>
        <div class="min-w-0 space-y-1">
          <p class="text-sm font-medium">{{ t().shareLabel }}</p>
          <pre tabindex="0" class="bg-muted overflow-x-auto rounded-md p-3 text-xs" dir="ltr">?filter={{ shared() }}</pre>
        </div>
        <div class="min-w-0 space-y-1">
          <p class="text-sm font-medium">{{ t().codeLabel }}</p>
          <pre tabindex="0" class="bg-muted max-h-96 overflow-auto rounded-md p-3 text-xs leading-relaxed" dir="ltr">{{ usageCode }}</pre>
        </div>
      </div>

      <div class="space-y-3">
        <h3 class="text-lg font-medium">{{ t().restrictedHeading }}</h3>
        <p class="text-muted-foreground text-sm">{{ t().restrictedDescription }}</p>
        <ui-query-builder
          [fields]="fields()"
          [(query)]="flatQuery"
          [allowGroups]="false"
          [allowNot]="false"
          [combinators]="['and']"
        />
      </div>

      <div class="space-y-3">
        <h3 class="text-lg font-medium">{{ t().customHeading }}</h3>
        <p class="text-muted-foreground text-sm">{{ t().customDescription }}</p>
        <ui-query-builder [fields]="ratingFields()" [(query)]="ratingQuery">
          <ng-template uiQueryValueEditor="rating" let-ctx>
            <ui-rating [value]="ctx.value ?? 0" (valueChange)="ctx.setValue($event)" [ariaLabel]="ctx.label" />
          </ng-template>
        </ui-query-builder>
        <pre tabindex="0" class="bg-muted max-h-72 overflow-auto rounded-md p-3 text-xs" dir="ltr">{{ ratingQuery() | json }}</pre>
        <pre tabindex="0" class="bg-muted max-h-72 overflow-auto rounded-md p-3 text-xs leading-relaxed" dir="ltr">{{ customEditorCode }}</pre>
      </div>
    </section>
  `,
})
export class QueryBuilderDemoComponent {
  private readonly localeId = inject(UI_LOCALE_ID);
  protected readonly t = computed(() => QUERY_BUILDER_DEMO_LOCALES[this.localeId()] ?? QUERY_BUILDER_DEMO_LOCALES['en']);

  protected readonly fields = computed<QueryField[]>(() => {
    const t = this.t();
    return [
      { name: 'name', label: t.fieldName, type: 'text' },
      { name: 'age', label: t.fieldAge, type: 'number' },
      { name: 'signupDate', label: t.fieldSignup, type: 'date' },
      { name: 'active', label: t.fieldActive, type: 'boolean' },
      {
        name: 'country',
        label: t.fieldCountry,
        type: 'select',
        options: [
          { label: t.countryUs, value: 'US' },
          { label: t.countryDe, value: 'DE' },
          { label: t.countryIl, value: 'IL' },
          { label: t.countryJp, value: 'JP' },
        ],
      },
      {
        name: 'tags',
        label: t.fieldTags,
        type: 'multiselect',
        options: [
          { label: t.tagVip, value: 'vip' },
          { label: t.tagTrial, value: 'trial' },
          { label: t.tagChurn, value: 'churn' },
        ],
      },
    ];
  });

  protected readonly ratingFields = computed<QueryField[]>(() => [
    { name: 'product', label: this.t().fieldProduct, type: 'text' },
    { name: 'stars', label: this.t().fieldRating, type: 'rating', operators: ['equals', 'gte', 'lte'] },
  ]);

  protected readonly query = signal<QueryGroup>(START_QUERY);
  protected readonly flatQuery = signal<QueryGroup>(FLAT_QUERY);
  protected readonly ratingQuery = signal<QueryGroup>(RATING_QUERY);

  protected readonly complete = computed(() => validateQuery(this.query(), this.fields()).length === 0);

  /** The last query with no unfinished condition: the list does not empty while a value is being typed. */
  protected readonly appliedQuery = linkedSignal<QueryGroup, QueryGroup>({
    source: () => this.query(),
    computation: (query, previous) => (this.complete() ? query : previous?.value ?? START_QUERY),
  });

  protected readonly matches = computed(() => {
    const query = this.appliedQuery();
    const fields = this.fields();
    return CUSTOMERS.filter((customer) => evaluateQuery(query, customer, fields));
  });

  protected readonly matchCount = computed(() =>
    interpolate(this.t().matchCount, { count: this.matches().length, total: CUSTOMERS.length }),
  );

  protected readonly sql = computed(() => {
    const { sql, params } = toSql(this.appliedQuery(), this.fields(), { dialect: 'postgres' });
    return `WHERE ${sql}\n-- params: ${JSON.stringify(params)}`;
  });

  protected readonly shared = computed(() => serializeQuery(this.appliedQuery()));

  protected readonly usageCode = [
    "import { QueryBuilderComponent } from './components/ui/query-builder';",
    "import { evaluateQuery, emptyQuery, serializeQuery, parseQuery, type QueryField, type QueryGroup } from './components/lib/query';",
    "import { toSql } from './components/lib/query-export';",
    '',
    'readonly fields: QueryField[] = [',
    "  { name: 'name', label: 'Name', type: 'text' },",
    "  { name: 'age', label: 'Age', type: 'number' },",
    "  { name: 'country', label: 'Country', type: 'select', options: [{ label: 'Israel', value: 'IL' }] },",
    '];',
    'readonly query = signal<QueryGroup>(emptyQuery());',
    '',
    '// <ui-query-builder [fields]="fields" [(query)]="query" />',
    '',
    '// In the browser:',
    'const matches = customers.filter((c) => evaluateQuery(this.query(), c, this.fields));',
    '// On the server: placeholders only, field names checked against `fields`.',
    "const { sql, params } = toSql(this.query(), this.fields, { dialect: 'postgres' });",
    '// In a URL, and back:',
    'const text = serializeQuery(this.query());',
    'const parsed = parseQuery(text);   // { ok: true, query } or { ok: false, error }',
  ].join('\n');

  protected readonly customEditorCode = [
    "{ name: 'stars', label: 'Rating', type: 'rating', operators: ['equals', 'gte', 'lte'] }",
    '',
    '<ui-query-builder [fields]="fields" [(query)]="query">',
    '  <ng-template uiQueryValueEditor="rating" let-ctx>',
    '    <ui-rating [value]="ctx.value ?? 0" (valueChange)="ctx.setValue($event)" [ariaLabel]="ctx.label" />',
    '  </ng-template>',
    '</ui-query-builder>',
  ].join('\n');

  protected countryLabel(code: string): string {
    return this.fields().find((f) => f.name === 'country')?.options?.find((o) => o.value === code)?.label ?? code;
  }
}
