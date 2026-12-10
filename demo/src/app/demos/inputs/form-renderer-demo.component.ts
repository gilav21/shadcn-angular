import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { JsonPipe } from '@angular/common';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { form, FormField, validate, type ValidationError } from '@angular/forms/signals';
import { map } from 'rxjs';
import {
  ButtonComponent,
  FormFieldTemplateDirective,
  FormRendererActionsComponent,
  FormRendererComponent,
  RatingComponent,
} from '../../../../../packages/components/ui';
import { UI_LOCALE_ID, interpolate } from '../../../../../packages/components/lib/i18n';
import {
  validateFormValue,
  withFormDefaults,
  type FormErrors,
  type FormFieldTypeDefinition,
  type FormSchema,
  type FormValue,
} from '../../../../../packages/components/lib/form-schema';
import { formSchemaValidator } from '../../../../../packages/components/lib/form-schema-reactive';
import { CONTACT_HE } from '../../../../../packages/components/ui/form-renderer/__fixtures__/contact-he';
import { INSURANCE_CLAIM } from '../../../../../packages/components/ui/form-renderer/__fixtures__/insurance-claim';
import { JOB_APPLICATION } from '../../../../../packages/components/ui/form-renderer/__fixtures__/job-application';
import { FORM_RENDERER_DEMO_LOCALES } from './form-renderer-demo.locales';

/** A review form with a custom `stars` type. */
const REVIEW: FormSchema = {
  version: 1,
  nodes: [
    { kind: 'field', key: 'stars', type: 'stars', label: 'Overall', validators: [{ kind: 'min', value: 1, message: 'Pick at least one star' }] },
    { kind: 'field', key: 'website', type: 'url', label: 'Your blog (optional)', description: 'We link to reviews we feature.' },
    { kind: 'field', key: 'comment', type: 'textarea', label: 'Anything to add?' },
  ],
};

/** Schema errors as Signal Forms errors: the adapter `docs/signal-forms.md` shows, kept in your code. */
function schemaErrors(errors: FormErrors): ValidationError[] {
  return Object.entries(errors).flatMap(([key, list]) => list.map((error) => ({ kind: `${key}.${error.code}`, message: error.message })));
}

const SIMPLE_CODE = `<ui-form-renderer [schema]="schema" [(value)]="answers" (formSubmit)="save($event)" />

schema: FormSchema = {
  version: 1,
  nodes: [
    { kind: 'field', key: 'email', type: 'email', label: 'Email',
      validators: [{ kind: 'required' }, { kind: 'email' }] },
    { kind: 'field', key: 'needsVisa', type: 'switch', label: 'Do you need a visa to work here?' },
    { kind: 'field', key: 'visaType', type: 'select', label: 'Visa type',
      options: [{ value: 'skilled', label: 'Skilled worker' }],
      validators: [{ kind: 'required' }],
      visibleWhen: { type: 'group', combinator: 'and', rules: [
        { type: 'condition', field: 'needsVisa', operator: 'isTrue' }] } },
  ],
};`;

const STEPS_CODE = `schema: FormSchema = {
  version: 1,
  steps: [
    { title: 'What happened', nodes: [
      { kind: 'field', key: 'incidentDate', type: 'date', label: 'Date', validators: [{ kind: 'required' }] },
    ] },
    { title: 'Your details', nodes: [
      { kind: 'field', key: 'policyNumber', type: 'text', label: 'Policy number', validators: [{ kind: 'required' }] },
    ] },
  ],
};`;

const SIGNAL_CODE = `import { form, FormField, validate, type ValidationError } from '@angular/forms/signals';
import { validateFormValue, withFormDefaults, type FormErrors, type FormValue } from './components/lib/form-schema';

function schemaErrors(errors: FormErrors): ValidationError[] {
  return Object.entries(errors).flatMap(([key, list]) =>
    list.map((error) => ({ kind: \`\${key}.\${error.code}\`, message: error.message })));
}

model = signal({ profile: {} as FormValue });
profileForm = form(this.model, (path) => {
  validate(path.profile, ({ value }) =>
    schemaErrors(validateFormValue(schema, withFormDefaults(schema, value()))));
});

<ui-form-renderer [formField]="profileForm.profile" [schema]="schema" />`;

const REACTIVE_CODE = `profile = new FormControl<FormValue | null>({}, formSchemaValidator(this.schema));

<ui-form-renderer [formControl]="profile" [schema]="schema" />`;

/** The copy-paste url template: kept identical to the live one in the template below. */
const URL_TEMPLATE = `<ng-template uiFormField="url" let-ctx>
    <input [id]="ctx.id" type="url" placeholder="https://" [value]="ctx.value ?? ''"
      [attr.aria-describedby]="ctx.describedBy" [attr.aria-invalid]="ctx.invalid"
      [required]="ctx.required" [disabled]="ctx.disabled"
      (input)="ctx.setValue($any($event.target).value)"
      class="h-9 w-full rounded-lg border border-input bg-transparent px-3 text-sm aria-invalid:border-destructive disabled:opacity-50" />
  </ng-template>`;

const CUSTOM_ACTIONS = `<ui-form-renderer-actions>
    <ui-button type="submit">Send review</ui-button>
    <ui-button type="reset" variant="ghost">Start over</ui-button>
  </ui-form-renderer-actions>`;

const CUSTOM_CODE = `fieldTypes = [{ type: 'stars', component: RatingComponent, defaultValue: 0, ruleType: 'number' }];

<ui-form-renderer [schema]="schema" [fieldTypes]="fieldTypes">
  ${URL_TEMPLATE}
  ${CUSTOM_ACTIONS}
</ui-form-renderer>`;

const RTL_CODE = `<ui-form-renderer [schema]="schema" locale="he" />

{ kind: 'field', key: 'name', type: 'text',
  label: { he: 'שם מלא', en: 'Full name' } }`;

@Component({
  selector: 'app-form-renderer-demo',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    JsonPipe,
    ReactiveFormsModule,
    FormField,
    ButtonComponent,
    FormFieldTemplateDirective,
    FormRendererActionsComponent,
    FormRendererComponent,
  ],
  template: `
    <section class="space-y-10">
      <div class="space-y-2">
        <h2 id="form-renderer" class="text-2xl font-semibold scroll-m-20">{{ t().heading }}</h2>
        <p class="text-muted-foreground">{{ t().description }}</p>
      </div>

      <div class="space-y-3">
        <h3 class="text-lg font-medium">{{ t().simpleHeading }}</h3>
        <p class="text-muted-foreground text-sm">{{ t().simpleDescription }}</p>
        <ui-form-renderer [schema]="jobApplication" [(value)]="answers" [showReset]="true" [locale]="localeId()" (formSubmit)="submitted.set($event)" />
        <div class="grid gap-3 md:grid-cols-2">
          <div class="min-w-0 space-y-1">
            <p class="text-sm font-medium">{{ t().valueLabel }}</p>
            <pre tabindex="0" class="bg-muted max-h-72 overflow-auto rounded-md p-3 text-xs" dir="ltr">{{ answers() | json }}</pre>
          </div>
          <div class="min-w-0 space-y-1">
            <p class="text-sm font-medium">{{ t().submittedLabel }}</p>
            <pre tabindex="0" class="bg-muted max-h-72 overflow-auto rounded-md p-3 text-xs" dir="ltr">{{ submitted() ? (submitted() | json) : t().nothingSubmitted }}</pre>
          </div>
        </div>
        <div class="min-w-0 space-y-1">
          <p class="text-sm font-medium">{{ t().codeLabel }}</p>
          <pre tabindex="0" class="bg-muted max-h-96 overflow-auto rounded-md p-3 text-xs leading-relaxed" dir="ltr">{{ simpleCode }}</pre>
        </div>
      </div>

      <div class="space-y-3">
        <h3 class="text-lg font-medium">{{ t().stepsHeading }}</h3>
        <p class="text-muted-foreground text-sm">{{ t().stepsDescription }}</p>
        <ui-form-renderer [schema]="insuranceClaim" [locale]="localeId()" />
        <pre tabindex="0" class="bg-muted max-h-96 overflow-auto rounded-md p-3 text-xs leading-relaxed" dir="ltr">{{ stepsCode }}</pre>
      </div>

      <div class="space-y-3">
        <h3 class="text-lg font-medium">{{ t().signalHeading }}</h3>
        <p class="text-muted-foreground text-sm">{{ t().signalDescription }}</p>
        <ui-form-renderer [formField]="profileForm.profile" [schema]="jobApplication" [locale]="localeId()" />
        <p class="text-sm font-medium" aria-live="polite">{{ signalState() }}</p>
        <pre tabindex="0" class="bg-muted max-h-72 overflow-auto rounded-md p-3 text-xs leading-relaxed" dir="ltr">{{ signalCode }}</pre>
      </div>

      <div class="space-y-3">
        <h3 class="text-lg font-medium">{{ t().reactiveHeading }}</h3>
        <p class="text-muted-foreground text-sm">{{ t().reactiveDescription }}</p>
        <ui-form-renderer [formControl]="profile" [schema]="jobApplication" [locale]="localeId()" />
        <p class="text-sm font-medium" aria-live="polite">{{ controlState() }}</p>
        <pre tabindex="0" class="bg-muted max-h-72 overflow-auto rounded-md p-3 text-xs leading-relaxed" dir="ltr">{{ reactiveCode }}</pre>
      </div>

      <div class="space-y-3">
        <h3 class="text-lg font-medium">{{ t().customHeading }}</h3>
        <p class="text-muted-foreground text-sm">{{ t().customDescription }}</p>
        <ui-form-renderer [schema]="review" [fieldTypes]="reviewTypes" [(value)]="reviewValue">
          <ng-template uiFormField="url" let-ctx>
            <input [id]="ctx.id" type="url" placeholder="https://" [value]="ctx.value ?? ''"
              [attr.aria-describedby]="ctx.describedBy" [attr.aria-invalid]="ctx.invalid"
              [required]="ctx.required" [disabled]="ctx.disabled"
              (input)="ctx.setValue($any($event.target).value)"
              class="h-9 w-full rounded-lg border border-input bg-transparent px-3 text-sm aria-invalid:border-destructive disabled:opacity-50" />
          </ng-template>
          <ui-form-renderer-actions>
            <ui-button type="submit">Send review</ui-button>
            <ui-button type="reset" variant="ghost">Start over</ui-button>
          </ui-form-renderer-actions>
        </ui-form-renderer>
        <pre tabindex="0" class="bg-muted max-h-72 overflow-auto rounded-md p-3 text-xs" dir="ltr">{{ reviewValue() | json }}</pre>
        <pre tabindex="0" class="bg-muted max-h-96 overflow-auto rounded-md p-3 text-xs leading-relaxed" dir="ltr">{{ customCode }}</pre>
      </div>

      <div class="space-y-3">
        <h3 class="text-lg font-medium">{{ t().rtlHeading }}</h3>
        <p class="text-muted-foreground text-sm">{{ t().rtlDescription }}</p>
        <ui-form-renderer [schema]="contactHe" locale="he" />
        <pre tabindex="0" class="bg-muted max-h-72 overflow-auto rounded-md p-3 text-xs leading-relaxed" dir="ltr">{{ rtlCode }}</pre>
      </div>
    </section>
  `,
})
export class FormRendererDemoComponent {
  private readonly uiLocale = inject(UI_LOCALE_ID);
  protected readonly localeId = computed(() => (FORM_RENDERER_DEMO_LOCALES[this.uiLocale()] ? this.uiLocale() : 'en'));
  protected readonly t = computed(() => FORM_RENDERER_DEMO_LOCALES[this.localeId()]);

  protected readonly jobApplication = JOB_APPLICATION;
  protected readonly insuranceClaim = INSURANCE_CLAIM;
  protected readonly contactHe = CONTACT_HE;
  protected readonly review = REVIEW;
  protected readonly reviewTypes: readonly FormFieldTypeDefinition[] = [
    { type: 'stars', component: RatingComponent, defaultValue: 0, ruleType: 'number' },
  ];

  protected readonly answers = signal<FormValue>({});
  protected readonly submitted = signal<FormValue | null>(null);
  protected readonly reviewValue = signal<FormValue>({});

  private readonly model = signal<{ profile: FormValue }>({ profile: { firstName: 'Ada' } });
  protected readonly profileForm = form(this.model, (path) => {
    validate(path.profile, ({ value }) => schemaErrors(validateFormValue(JOB_APPLICATION, withFormDefaults(JOB_APPLICATION, value()))));
  });
  protected readonly signalState = computed(() => {
    const field = this.profileForm.profile();
    return interpolate(this.t().controlState, { valid: String(field.valid()), dirty: String(field.dirty()), touched: String(field.touched()) });
  });

  protected readonly profile = new FormControl<FormValue | null>({ firstName: 'Ada' }, formSchemaValidator(JOB_APPLICATION));
  /** `events` covers value, status, touched and pristine changes. */
  private readonly profileState = toSignal(this.profile.events.pipe(map(() => this.state())), { initialValue: this.state() });
  protected readonly controlState = computed(() => interpolate(this.t().controlState, this.profileState()));

  private state(): Record<string, string> {
    return { valid: String(this.profile.valid), dirty: String(this.profile.dirty), touched: String(this.profile.touched) };
  }

  protected readonly simpleCode = SIMPLE_CODE;
  protected readonly stepsCode = STEPS_CODE;
  protected readonly signalCode = SIGNAL_CODE;
  protected readonly reactiveCode = REACTIVE_CODE;
  protected readonly customCode = CUSTOM_CODE;
  protected readonly rtlCode = RTL_CODE;
}
