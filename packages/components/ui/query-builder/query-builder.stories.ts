import type { Meta, StoryObj } from '@storybook/angular';
import { moduleMetadata } from '@storybook/angular';
import { JsonPipe } from '@angular/common';
import { QueryBuilderComponent } from './query-builder.component';
import { QueryValueEditorDirective } from './query-value-editor.directive';
import { QueryFieldLabelDirective } from './query-field-label.directive';
import { QUERY_BUILDER_LOCALES } from './query-builder.locales';
import { RatingComponent } from '../rating';
import { emptyQuery, type QueryField, type QueryGroup } from '../../lib/query';

/** A customer list: one field of every built-in type. */
const FIELDS: QueryField[] = [
    { name: 'name', label: 'Name', type: 'text' },
    { name: 'age', label: 'Age', type: 'number' },
    { name: 'signupDate', label: 'Signed up', type: 'date' },
    { name: 'active', label: 'Active', type: 'boolean' },
    {
        name: 'country',
        label: 'Country',
        type: 'select',
        options: [
            { label: 'United States', value: 'US' },
            { label: 'Germany', value: 'DE' },
            { label: 'Israel', value: 'IL' },
            { label: 'Japan', value: 'JP' },
        ],
    },
    {
        name: 'tags',
        label: 'Tags',
        type: 'multiselect',
        options: [
            { label: 'VIP', value: 'vip' },
            { label: 'Trial', value: 'trial' },
            { label: 'Churn risk', value: 'churn' },
        ],
    },
];

/** One condition per field type, as a saved query would hold them. */
const ALL_TYPES_QUERY: QueryGroup = {
    type: 'group',
    combinator: 'and',
    rules: [
        { type: 'condition', field: 'name', operator: 'contains', value: 'ann' },
        { type: 'condition', field: 'age', operator: 'between', value: [25, 40] },
        { type: 'condition', field: 'signupDate', operator: 'gte', value: '2026-01-01' },
        { type: 'condition', field: 'active', operator: 'isTrue' },
        { type: 'condition', field: 'country', operator: 'in', value: ['US', 'IL'] },
        { type: 'condition', field: 'tags', operator: 'containsAny', value: ['vip'] },
    ],
};

/** "Active customers in Germany, or anyone who is not a trial signed up this year." */
const NESTED_QUERY: QueryGroup = {
    type: 'group',
    combinator: 'or',
    rules: [
        {
            type: 'group',
            combinator: 'and',
            rules: [
                { type: 'condition', field: 'country', operator: 'equals', value: 'DE' },
                { type: 'condition', field: 'active', operator: 'isTrue' },
            ],
        },
        {
            type: 'group',
            combinator: 'and',
            not: true,
            rules: [
                { type: 'condition', field: 'tags', operator: 'containsAny', value: ['trial'] },
                { type: 'condition', field: 'signupDate', operator: 'lt', value: '2026-01-01' },
            ],
        },
    ],
};

const HEBREW_FIELDS: QueryField[] = [
    { name: 'name', label: 'שם', type: 'text' },
    { name: 'age', label: 'גיל', type: 'number' },
    {
        name: 'city',
        label: 'עיר',
        type: 'select',
        options: [
            { label: 'תל אביב', value: 'tlv' },
            { label: 'ירושלים', value: 'jlm' },
            { label: 'חיפה', value: 'hfa' },
        ],
    },
];

const HEBREW_QUERY: QueryGroup = {
    type: 'group',
    combinator: 'and',
    rules: [
        { type: 'condition', field: 'name', operator: 'contains', value: 'עדה' },
        {
            type: 'group',
            combinator: 'or',
            rules: [
                { type: 'condition', field: 'age', operator: 'gte', value: 30 },
                { type: 'condition', field: 'city', operator: 'equals', value: 'jlm' },
            ],
        },
    ],
};

/** A custom `rating` type with its own operators and a star editor. */
const REVIEW_FIELDS: QueryField[] = [
    { name: 'product', label: 'Product', type: 'text' },
    { name: 'stars', label: 'Rating', type: 'rating', operators: ['equals', 'gte', 'lte'] },
];

const REVIEW_QUERY: QueryGroup = {
    type: 'group',
    combinator: 'and',
    rules: [{ type: 'condition', field: 'stars', operator: 'gte', value: 4 }],
};

/** A hint per field type, shown beside each field in the picker. */
const TYPE_HINTS: Readonly<Record<string, string>> = { text: 'free text', rating: '1 to 5 stars' };

const meta: Meta<QueryBuilderComponent> = {
    title: 'UI/QueryBuilder',
    component: QueryBuilderComponent,
    tags: ['autodocs'],
    decorators: [
        moduleMetadata({
            imports: [QueryBuilderComponent, QueryValueEditorDirective, QueryFieldLabelDirective, RatingComponent, JsonPipe],
        }),
    ],
    argTypes: {
        fields: { control: 'object', description: 'The fields a condition can use: name, label, type, and options or operators where they apply.' },
        query: { control: 'object', description: 'The query tree. Two-way: `[(query)]` receives every edit.' },
        maxDepth: { control: { type: 'number', min: 1, max: 5 }, description: 'How deep groups may nest; at the limit "Add group" is hidden.' },
        allowNot: { control: 'boolean', description: 'Show the NOT toggle on each group.' },
        allowGroups: { control: 'boolean', description: 'Allow nested groups at all.' },
        combinators: { control: 'object', description: 'The combinators offered: `["and", "or"]`, or one of them alone.' },
        locale: {
            control: 'select',
            options: Object.keys(QUERY_BUILDER_LOCALES),
            description: 'A locale code from `QUERY_BUILDER_LOCALES`, or a full dictionary. A right-to-left locale mirrors the builder.',
        },
        disabled: { control: 'boolean', description: 'Disables every control (the builder is inert). A disabled form control does the same: the builder is a ControlValueAccessor.' },
        class: { control: 'text', description: 'Extra classes merged onto the host.' },
    },
    args: {
        fields: FIELDS,
        query: emptyQuery(),
        maxDepth: 3,
        allowNot: true,
        allowGroups: true,
        combinators: ['and', 'or'],
        locale: 'en',
        disabled: false,
        class: '',
    },
};

export default meta;
type Story = StoryObj<QueryBuilderComponent>;

/** The builder, and the JSON it emits below it. */
const WITH_JSON = `
    <div class="flex w-full max-w-3xl flex-col gap-4 p-4">
        <ui-query-builder
            [fields]="fields"
            [(query)]="query"
            [maxDepth]="maxDepth"
            [allowNot]="allowNot"
            [allowGroups]="allowGroups"
            [combinators]="combinators"
            [locale]="locale"
            [disabled]="disabled"
            [class]="class"
        />
        <pre tabindex="0" class="max-h-64 overflow-auto rounded-md bg-muted p-3 text-xs" aria-label="Query JSON">{{ query | json }}</pre>
    </div>`;

const render: NonNullable<Story['render']> = (args) => ({ props: { ...args }, template: WITH_JSON });

/** Interactive playground: every input is wired to the Controls panel. Start from an empty query and add conditions. */
export const Simple: Story = { render };

/** One condition per built-in type: text, number range, date, boolean, select list and multiselect. */
export const AllTypes: Story = {
    name: 'All Field Types',
    args: { query: ALL_TYPES_QUERY },
    render,
};

/** Nested groups and a negated group: "(Germany AND active) OR NOT (trial AND signed up before 2026)". */
export const NestedWithNot: Story = {
    name: 'Nested Groups + NOT',
    args: { query: NESTED_QUERY },
    render,
};

/** A flat AND list: no nested groups, no NOT, one combinator, and a name field limited to two operators. */
export const Restricted: Story = {
    args: {
        fields: [{ name: 'name', label: 'Name', type: 'text', operators: ['contains', 'equals'] }, ...FIELDS.slice(1)],
        query: ALL_TYPES_QUERY,
        allowGroups: false,
        allowNot: false,
        combinators: ['and'],
    },
    render,
};

/** A custom `rating` type edited with `ui-rating`, and field labels rendered by a template. */
export const CustomEditor: Story = {
    name: 'Custom Value Editor',
    args: { fields: REVIEW_FIELDS, query: REVIEW_QUERY },
    render: (args) => ({
        props: { ...args, hints: TYPE_HINTS },
        template: `
            <div class="flex w-full max-w-3xl flex-col gap-4 p-4">
                <ui-query-builder [fields]="fields" [(query)]="query">
                    <ng-template uiQueryFieldLabel let-field>
                        <span>{{ field.label }}</span>
                        <span class="ms-2 text-xs text-muted-foreground">{{ hints[field.type] ?? field.type }}</span>
                    </ng-template>
                    <ng-template uiQueryValueEditor="rating" let-ctx>
                        <ui-rating [value]="ctx.value ?? 0" (valueChange)="ctx.setValue($event)" [ariaLabel]="ctx.label" />
                    </ng-template>
                </ui-query-builder>
                <pre tabindex="0" class="max-h-64 overflow-auto rounded-md bg-muted p-3 text-xs" aria-label="Query JSON">{{ query | json }}</pre>
            </div>`,
    }),
};

/** Hebrew: the builder mirrors, rows read from the right, and every label is in Hebrew. */
export const RightToLeft: Story = {
    name: 'RTL (Hebrew)',
    args: { fields: HEBREW_FIELDS, query: HEBREW_QUERY, locale: 'he' },
    render,
};

/**
 * At 375px each condition stacks field, operator and value on their own rows;
 * nothing scrolls sideways. The builder lays out by container queries, so a
 * 375px-wide container is a phone screen to it, in the docs page and in the
 * test runner alike (a viewport parameter is applied by neither).
 */
export const Mobile: Story = {
    args: { query: NESTED_QUERY },
    render: (args) => ({
        props: { ...args },
        template: `
            <div class="w-[375px] max-w-full border-x p-2" data-testid="phone-frame">
                <ui-query-builder
                    [fields]="fields"
                    [(query)]="query"
                    [maxDepth]="maxDepth"
                    [allowNot]="allowNot"
                    [allowGroups]="allowGroups"
                    [combinators]="combinators"
                    [locale]="locale"
                />
            </div>`,
    }),
};
