import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { JsonPipe } from '@angular/common';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { map } from 'rxjs';
import {
  ButtonComponent,
  FormFieldTemplateDirective,
  FormRendererActionsComponent,
  FormRendererComponent,
  InputComponent,
  RatingComponent,
} from '../../../../../packages/components/ui';
import { UI_LOCALE_ID, interpolate } from '../../../../../packages/components/lib/i18n';
import type { FormFieldTypeDefinition, FormSchema, FormValue } from '../../../../../packages/components/lib/form-schema';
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

const SIMPLE_CODE = `<ui-form-renderer [schema]="schema" [(value)]="answers" (formSubmit)="save($event)" />

schema: FormSchema = {
  version: 1,
  nodes: [
    { kind: 'field', key: 'email', type: 'email', label: 'Email',
      validators: [{ kind: 'required' }, { kind: 'email' }] },
    { kind: 'field', key: 'needsVisa', type: 'switch', label: 'I need a visa' },
    { kind: 'field', key: 'visaType', type: 'select', label: 'Visa type',
      options: [{ value: 'skilled', label: 'Skilled worker' }],
      visibleWhen: { type: 'group', combinator: 'and', rules: [
        { type: 'condition', field: 'needsVisa', operator: 'isTrue' }] } },
  ],
};`;

const REACTIVE_CODE = `profile = new FormControl<FormValue | null>({}, formSchemaValidator(this.schema));

<ui-form-renderer [formControl]="profile" [schema]="schema" />`;

const CUSTOM_CODE = `fieldTypes = [{ type: 'stars', component: RatingComponent, defaultValue: 0, ruleType: 'number' }];

<ui-form-renderer [schema]="schema" [fieldTypes]="fieldTypes">
  <ng-template uiFormField="url" let-ctx>
    <ui-input [elementId]="ctx.id" type="url" [value]="ctx.value ?? ''"
      [ariaDescribedby]="ctx.describedBy ?? undefined" [clearable]="true"
      (valueChange)="ctx.setValue($event)" />
  </ng-template>
  <ui-form-renderer-actions>
    <ui-button type="submit">Send review</ui-button>
  </ui-form-renderer-actions>
</ui-form-renderer>`;

@Component({
  selector: 'app-form-renderer-demo',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    JsonPipe,
    ReactiveFormsModule,
    ButtonComponent,
    FormFieldTemplateDirective,
    FormRendererActionsComponent,
    FormRendererComponent,
    InputComponent,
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
            <ui-input [elementId]="ctx.id" type="url" placeholder="https://" [value]="ctx.value ?? ''"
              [ariaDescribedby]="ctx.describedBy ?? undefined" [disabled]="ctx.disabled" [clearable]="true"
              (valueChange)="ctx.setValue($event)" />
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

  protected readonly profile = new FormControl<FormValue | null>({ firstName: 'Ada' }, formSchemaValidator(JOB_APPLICATION));
  /** `events` covers value, status, touched and pristine changes. */
  private readonly profileState = toSignal(this.profile.events.pipe(map(() => this.state())), { initialValue: this.state() });
  protected readonly controlState = computed(() => interpolate(this.t().controlState, this.profileState()));

  private state(): Record<string, string> {
    return { valid: String(this.profile.valid), dirty: String(this.profile.dirty), touched: String(this.profile.touched) };
  }

  protected readonly simpleCode = SIMPLE_CODE;
  protected readonly reactiveCode = REACTIVE_CODE;
  protected readonly customCode = CUSTOM_CODE;
}
