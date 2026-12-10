import type { Meta, StoryObj } from '@storybook/angular';
import { moduleMetadata } from '@storybook/angular';
import { JsonPipe } from '@angular/common';
import { afterNextRender, ChangeDetectionStrategy, Component, input, signal, viewChild } from '@angular/core';
import { FormRendererComponent } from './form-renderer.component';
import { FormFieldTemplateDirective } from './form-renderer.directives';
import { FORM_RENDERER_LOCALES } from './form-renderer.locales';
import { FormRendererActionsComponent } from './sub/form-renderer-actions.component';
import { ButtonComponent } from '../button';
import { RatingComponent } from '../rating';
import type { FormCustomValidator, FormFieldTypeDefinition, FormSchema, FormValue } from '../../lib/form-schema';
import { CONTACT_HE } from './__fixtures__/contact-he';
import { INSURANCE_CLAIM } from './__fixtures__/insurance-claim';
import { JOB_APPLICATION } from './__fixtures__/job-application';

const CHOICES = [
    { value: 'email', label: 'Email' },
    { value: 'phone', label: 'Phone' },
    { value: 'post', label: 'Post' },
];

/** One field of every built-in type, each with the props it takes. */
const ALL_TYPES: FormSchema = {
    version: 1,
    title: 'Every field type',
    nodes: [
        {
            kind: 'section', title: 'Text', columns: 2, nodes: [
                { kind: 'field', key: 'text', type: 'text', label: 'Text', placeholder: 'Ada Lovelace' },
                { kind: 'field', key: 'email', type: 'email', label: 'Email', placeholder: 'ada@example.com' },
                { kind: 'field', key: 'url', type: 'url', label: 'Website', placeholder: 'https://' },
                { kind: 'field', key: 'password', type: 'password', label: 'Password' },
                { kind: 'field', key: 'textarea', type: 'textarea', label: 'Notes', span: 2, props: { rows: 3 } },
            ],
        },
        {
            kind: 'section', title: 'Numbers and time', columns: 3, nodes: [
                { kind: 'field', key: 'number', type: 'number', label: 'Seats', props: { min: 1, max: 10 }, defaultValue: 2 },
                { kind: 'field', key: 'currency', type: 'currency', label: 'Budget', props: { currency: 'EUR' } },
                { kind: 'field', key: 'phone', type: 'phone', label: 'Phone', props: { defaultCountry: 'GB' } },
                { kind: 'field', key: 'date', type: 'date', label: 'Start date' },
                { kind: 'field', key: 'time', type: 'time', label: 'Start time' },
                { kind: 'field', key: 'duration', type: 'duration', label: 'Duration' },
            ],
        },
        {
            kind: 'section', title: 'Choices', columns: 2, nodes: [
                { kind: 'field', key: 'select', type: 'select', label: 'Contact by', options: CHOICES, placeholder: 'Choose one' },
                { kind: 'field', key: 'radio', type: 'radio', label: 'Preferred channel', options: CHOICES },
                { kind: 'field', key: 'checkboxes', type: 'checkboxes', label: 'Channels', options: CHOICES },
                { kind: 'field', key: 'toggle', type: 'toggle-group', label: 'Plan', options: [{ value: 'free', label: 'Free' }, { value: 'pro', label: 'Pro' }] },
                { kind: 'field', key: 'checkbox', type: 'checkbox', label: 'Subscribe to the newsletter' },
                { kind: 'field', key: 'switch', type: 'switch', label: 'Dark mode' },
                { kind: 'field', key: 'tags', type: 'tags', label: 'Tags' },
            ],
        },
        {
            kind: 'section', title: 'Rich input', columns: 2, nodes: [
                { kind: 'field', key: 'slider', type: 'slider', label: 'Volume', props: { min: 0, max: 100 } },
                { kind: 'field', key: 'rating', type: 'rating', label: 'Rating', props: { max: 5 } },
                { kind: 'field', key: 'color', type: 'color', label: 'Accent colour' },
                { kind: 'field', key: 'otp', type: 'otp', label: 'Verification code', props: { length: 6 } },
                { kind: 'field', key: 'signature', type: 'signature', label: 'Signature', span: 2, props: { height: 140 } },
                { kind: 'field', key: 'file', type: 'file', label: 'Attachments', span: 2, props: { accept: '.pdf,.png' } },
            ],
        },
    ],
};

/** A review form with a custom `stars` type drawn by `ui-rating`. */
const REVIEW: FormSchema = {
    version: 1,
    title: 'Rate your stay',
    nodes: [
        { kind: 'field', key: 'stars', type: 'stars', label: 'Overall', validators: [{ kind: 'min', value: 1, message: 'Pick at least one star' }] },
        { kind: 'field', key: 'website', type: 'url', label: 'Your blog (optional)', description: 'We link to reviews we feature.' },
        { kind: 'field', key: 'comment', type: 'textarea', label: 'Anything to add?' },
    ],
};

const REVIEW_TYPES: readonly FormFieldTypeDefinition[] = [
    { type: 'stars', component: RatingComponent, defaultValue: 0, ruleType: 'number' },
];

/** A sign-up whose email check is a function the schema names: the schema stays plain JSON. */
const SIGN_UP: FormSchema = {
    version: 1,
    title: 'Create a work account',
    nodes: [
        {
            kind: 'field', key: 'workEmail', type: 'email', label: 'Work email',
            validators: [{ kind: 'required' }, { kind: 'email' }, { kind: 'custom', name: 'noFreeMail', params: { domains: 'gmail.com, outlook.com' }, message: 'Use your work address, not {domains}' }],
        },
    ],
};

const FREE_MAIL = /@(gmail|outlook)\.com$/i;

/** The functions `custom` validators name, supplied at run time. */
const SIGN_UP_VALIDATORS: Readonly<Record<string, FormCustomValidator>> = {
    noFreeMail: (value) => (typeof value === 'string' && FREE_MAIL.test(value) ? 'Use your work address' : null),
};

/**
 * A url field drawn by your own control, wired through `ctx`: its id for the
 * label, the description and error ids, the invalid and required state, the
 * disabled state, and the value.
 */
const URL_TEMPLATE = `<ng-template uiFormField="url" let-ctx>
                        <input [id]="ctx.id" type="url" placeholder="https://" [value]="ctx.value ?? ''"
                            [attr.aria-describedby]="ctx.describedBy" [attr.aria-invalid]="ctx.invalid"
                            [required]="ctx.required" [disabled]="ctx.disabled"
                            (input)="ctx.setValue($any($event.target).value)"
                            class="h-9 w-full rounded-lg border border-input bg-transparent px-3 text-sm aria-invalid:border-destructive disabled:opacity-50" />
                    </ng-template>`;

/**
 * Shows the job application as a submit with errors leaves it: every error
 * visible and the summary announced. Story scaffolding, not shipped.
 */
@Component({
    selector: 'ui-form-renderer-errors-story',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [FormRendererComponent],
    template: `<ui-form-renderer [schema]="schema()" [locale]="locale()" />`,
})
class FormRendererErrorsStoryComponent {
    readonly schema = input<FormSchema>(JOB_APPLICATION);
    readonly locale = input('en');
    private readonly renderer = viewChild.required(FormRendererComponent);

    constructor() {
        afterNextRender(() => this.renderer().submit());
    }
}

const meta: Meta<FormRendererComponent> = {
    title: 'UI/FormRenderer',
    component: FormRendererComponent,
    tags: ['autodocs'],
    decorators: [
        moduleMetadata({
            imports: [
                FormRendererComponent, FormFieldTemplateDirective, FormRendererActionsComponent, FormRendererErrorsStoryComponent,
                ButtonComponent, JsonPipe,
            ],
        }),
    ],
    argTypes: {
        schema: { control: 'object', description: 'The form as data: fields, sections or steps, rules and validators. A schema with mistakes shows the dev panel instead.' },
        value: { control: 'object', description: 'The value, keyed by field `key`. Two-way: `[(value)]` receives every edit.' },
        disabled: { control: 'boolean', description: 'Disables every control and the buttons.' },
        keepHiddenValues: { control: 'boolean', description: 'Submit hidden fields\' values too.' },
        submitLabel: { control: 'text', description: 'The submit button\'s text; the locale\'s word by default.' },
        showReset: { control: 'boolean', description: 'Show a reset button beside submit.' },
        locale: {
            control: 'select',
            options: Object.keys(FORM_RENDERER_LOCALES),
            description: 'The renderer\'s words and the language schema text resolves to. A right-to-left locale mirrors the form.',
        },
        class: { control: 'text', description: 'Extra classes merged onto the `<form>`.' },
        fieldTypes: { control: false, description: 'Your own field types: a `type` name, the component that draws it, its default value and how rules compare it. See Custom Types.' },
        validators: { control: false, description: 'The functions `custom` validators name, keyed by name. See Named Validators.' },
        formSubmit: { action: 'formSubmit', description: 'Emits the values of the visible fields on a valid submit.' },
        validityChange: { action: 'validityChange', description: 'Emits whether the form is valid when that changes.' },
    },
    args: {
        schema: JOB_APPLICATION,
        value: {},
        disabled: false,
        keepHiddenValues: false,
        submitLabel: undefined,
        showReset: true,
        locale: 'en',
        class: '',
        fieldTypes: [],
        validators: {},
    },
};

export default meta;
type Story = StoryObj<FormRendererComponent>;

/** The form, and the value it holds below it. */
const WITH_VALUE = `
    <div class="flex w-full max-w-3xl flex-col gap-4 p-4">
        <ui-form-renderer
            [schema]="schema"
            [(value)]="value"
            [disabled]="disabled"
            [keepHiddenValues]="keepHiddenValues"
            [submitLabel]="submitLabel"
            [showReset]="showReset"
            [locale]="locale"
            [class]="class"
            [fieldTypes]="fieldTypes"
            [validators]="validators"
            (formSubmit)="formSubmit?.($event)"
            (validityChange)="validityChange?.($event)"
        />
        <pre tabindex="0" class="max-h-64 overflow-auto rounded-md bg-muted p-3 text-xs" aria-label="Form value">{{ value | json }}</pre>
    </div>`;

const render: NonNullable<Story['render']> = (args) => ({ props: { ...args }, template: WITH_VALUE });

/**
 * A job application: a two-column section, a phone, a date of birth, a CV
 * upload, skills to tick, and a visa type that appears only when a visa is
 * needed. Every input is wired to the Controls panel.
 */
export const JobApplication: Story = { name: 'Job Application', render };

/** One field of every built-in type, each in its control. */
export const AllFieldTypes: Story = {
    name: 'All Field Types',
    args: { schema: ALL_TYPES, showReset: false },
    render,
};

/** A three-step claim: each step is checked before Next, and a submit with errors goes back to the first step that has one. */
export const InsuranceClaim: Story = {
    name: 'Steps (Insurance Claim)',
    args: { schema: INSURANCE_CLAIM },
    render,
};

/** After a submit with errors: every error under its field, and the count announced. */
export const ErrorsShown: Story = {
    name: 'Errors Shown',
    render: () => ({
        template: `<div class="w-full max-w-3xl p-4"><ui-form-renderer-errors-story /></div>`,
    }),
};

/** Hebrew: the form mirrors, columns read from the right, and the schema's Hebrew text shows. */
export const RightToLeft: Story = {
    name: 'RTL (Hebrew)',
    args: { schema: CONTACT_HE, locale: 'he' },
    render,
};

/**
 * The job application on the dark theme. Errors are not forced here: the dark
 * theme's `--destructive` text on `--background` is below WCAG AA (axe
 * color-contrast on every `ui-field-error`), a theme-token issue outside this
 * component.
 */
export const Dark: Story = {
    render: (args) => ({
        props: { ...args },
        template: `<div class="dark bg-background text-foreground">${WITH_VALUE}</div>`,
    }),
};

/**
 * Custom mode: a `stars` type drawn by `ui-rating`, every `url` field drawn
 * by your template with every `ctx` state wired, and your own buttons in
 * place of submit.
 */
export const CustomMode: Story = {
    name: 'Custom Types, Templates and Actions',
    render: () => ({
        props: { schema: REVIEW, fieldTypes: REVIEW_TYPES, value: signal<FormValue>({}) },
        template: `
            <div class="flex w-full max-w-3xl flex-col gap-4 p-4">
                <ui-form-renderer [schema]="schema" [fieldTypes]="fieldTypes" [(value)]="value">
                    ${URL_TEMPLATE}
                    <ui-form-renderer-actions>
                        <ui-button type="submit">Send review</ui-button>
                        <ui-button type="reset" variant="ghost">Start over</ui-button>
                    </ui-form-renderer-actions>
                </ui-form-renderer>
                <pre tabindex="0" class="max-h-64 overflow-auto rounded-md bg-muted p-3 text-xs" aria-label="Form value">{{ value() | json }}</pre>
            </div>`,
    }),
};

/** A `custom` validator by name: type a gmail.com address and leave the field to see its message. */
export const NamedValidators: Story = {
    name: 'Named Validators',
    args: { schema: SIGN_UP, validators: SIGN_UP_VALIDATORS, showReset: false },
    render,
};

/** At 320px every section is one column and nothing scrolls sideways, the stepper included. */
export const Mobile: Story = {
    args: { schema: INSURANCE_CLAIM },
    render: (args) => ({
        props: { ...args },
        template: `
            <div class="w-[320px] max-w-full border-x p-2" data-testid="phone-frame">
                <ui-form-renderer [schema]="schema" [(value)]="value" [locale]="locale" />
            </div>`,
    }),
};
