import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    computed,
    effect,
    ElementRef,
    forwardRef,
    inject,
    Injector,
    input,
    model,
    output,
    signal,
    untracked,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import {
    compileFormSchema,
    defaultFormValue,
    pruneHiddenValues,
    resolveLocalizedText,
    validateFormSchema,
    visibleValueReader,
    type CompiledFormSchema,
    type FormCustomValidator,
    type FormErrors,
    type FormFieldTypeDefinition,
    type FormNode,
    type FormSchema,
    type FormValidateOptions,
    type FormValue,
    type LocalizedText,
} from '../../lib/form-schema';
import { createLocaleBindings, interpolate, type LocaleInput } from '../../lib/i18n';
import { cn } from '../../lib/utils';
import { ButtonComponent } from '../button';
import { SeparatorComponent } from '../separator';
import { FORM_RENDERER, FormFieldModel, type FormFieldModelHost, type FormRendererContext } from './form-renderer.context';
import { FORM_RENDERER_LOCALES, formRendererMessages, type FormRendererLocale } from './form-renderer.locales';
import { FormRendererFieldComponent } from './sub/form-renderer-field.component';
import { FormRendererSectionComponent } from './sub/form-renderer-section.component';

let rendererCount = 0;

const NO_FIELD_TYPES: readonly FormFieldTypeDefinition[] = [];
const NO_VALIDATORS: Readonly<Record<string, FormCustomValidator>> = {};

/** Elements a keyboard user can land on, for moving focus to the first invalid field. */
const FOCUSABLE = 'input:not([type="hidden"]), textarea, select, button, [tabindex]:not([tabindex="-1"])';

/**
 * Renders a {@link FormSchema} with the library's own controls, owns the
 * form's value and validation, and emits the submission.
 *
 * ```html
 * <ui-form-renderer [schema]="schema" [(value)]="answers" (formSubmit)="save($event)" />
 * ```
 *
 * `value` is a `model()`, which makes the renderer a Signal Forms
 * `FormValueControl` without importing `@angular/forms/signals`.
 */
@Component({
    selector: 'ui-form-renderer',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [NgTemplateOutlet, ButtonComponent, SeparatorComponent, FormRendererFieldComponent, FormRendererSectionComponent],
    templateUrl: './form-renderer.component.html',
    styleUrl: './form-renderer.component.css',
    providers: [{ provide: FORM_RENDERER, useExisting: forwardRef(() => FormRendererComponent) }],
    host: { class: 'block', '[attr.dir]': 'dir()' },
})
export class FormRendererComponent implements FormRendererContext {
    /** The form to render. A schema with mistakes shows the dev panel listing them instead of the form. */
    readonly schema = input.required<FormSchema>();
    /** The form's value, keyed by field `key`. Missing keys are filled with the fields' defaults. */
    readonly value = model<FormValue>({});
    /** Disables every control. */
    readonly disabled = input(false);
    /** Custom field types, rendered through `UiComponentOutletDirective`. */
    readonly fieldTypes = input<readonly FormFieldTypeDefinition[]>(NO_FIELD_TYPES);
    /** Named functions for the schema's `custom` validators. */
    readonly validators = input<Readonly<Record<string, FormCustomValidator>>>(NO_VALIDATORS);
    /** Submit hidden fields' values too, instead of only the visible fields'. */
    readonly keepHiddenValues = input(false);
    /** The submit button's text; the locale's word by default. */
    readonly submitLabel = input<string>();
    /** Show a reset button beside submit. */
    readonly showReset = input(false);
    /** The renderer's words, and the language `LocalizedText` in the schema resolves to. RTL locales mirror the form. */
    readonly locale = input<LocaleInput<FormRendererLocale>>();
    /** Extra classes for the `<form>`. */
    readonly class = input('');

    /** A valid submission: the visible fields' values (all values with `keepHiddenValues`). */
    readonly formSubmit = output<FormValue>();
    /** Emits whenever the form turns valid or invalid. */
    readonly validityChange = output<boolean>();

    readonly idPrefix = `form-renderer-${++rendererCount}`;
    private readonly i18n = createLocaleBindings(this.locale, FORM_RENDERER_LOCALES);
    protected readonly t = this.i18n.t;
    protected readonly dir = this.i18n.dir;
    readonly textLocale = computed(() => this.t().code);

    /** Disabled by a parent form (Reactive Forms `disable()`). */
    protected readonly parentDisabled = signal(false);
    readonly formDisabled = computed(() => this.disabled() || this.parentDisabled());
    private readonly submitAttempted = signal(false);
    readonly submitted = this.submitAttempted.asReadonly();
    private readonly rebuilds = signal(0);
    readonly generation = this.rebuilds.asReadonly();
    readonly requiredText = computed(() => this.t().required);
    /** The last value the renderer itself produced; any other value was written from outside. */
    private produced: FormValue | undefined;
    protected readonly announcement = signal('');

    /** Mistakes in `schema`; any at all replace the form with the dev panel. */
    readonly issues = computed(() => validateFormSchema(this.schema(), { fieldTypes: this.fieldTypes() }));
    private readonly compiled = computed(() => compileFormSchema(this.schema(), this.fieldTypes()));

    private readonly read = visibleValueReader(
        (key) => this.models().get(key)?.visible() ?? true,
        (key) => this.models().get(key)?.value(),
    );
    private readonly visibleValue = computed(() =>
        Object.fromEntries(Object.entries(this.value()).filter(([key]) => this.models().get(key)?.visible() !== false)),
    );
    private readonly validateOptions = computed<FormValidateOptions>(() => ({
        validators: this.validators(),
        messages: formRendererMessages(this.t()),
        locale: this.textLocale(),
        fieldTypes: this.fieldTypes(),
    }));
    private readonly modelHost: FormFieldModelHost = {
        value: this.value,
        read: this.read,
        visibleValue: () => this.visibleValue(),
        validateOptions: this.validateOptions,
    };
    /** One live model per field key, rebuilt only when the schema or the field types change. */
    private readonly models = computed(() => {
        const compiled = this.compiled();
        return new Map(compiled.fields.map((field, index) => [field.node.key, new FormFieldModel(field, index, this.modelHost)]));
    });

    /** Every visible, enabled field that fails a check, by key. Empty while the schema has issues. */
    readonly errors = computed<FormErrors>(() => {
        if (this.issues().length > 0) return {};
        const errors: FormErrors = {};
        for (const [key, fieldModel] of this.models()) {
            const list = fieldModel.errors();
            if (list.length > 0) errors[key] = [...list];
        }
        return errors;
    });
    /** Whether the value passes every check. A schema with issues is never valid. */
    readonly valid = computed(() => this.issues().length === 0 && Object.keys(this.errors()).length === 0);

    protected readonly classes = computed(() => cn('min-w-0', this.class()));
    protected readonly title = computed(() => this.text(this.schema().title));
    protected readonly description = computed(() => this.text(this.schema().description));
    protected readonly submitText = computed(() => this.submitLabel() ?? this.t().submit);
    protected readonly issuesTitle = computed(() => interpolate(this.t().schemaIssues, { count: this.issues().length }));

    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly injector = inject(Injector);
    private renderedSchema: CompiledFormSchema | null = null;

    /** Normalizes the value whenever the schema changes: defaults filled, a replaced schema's stale keys dropped. */
    protected readonly normalizeValue = effect(() => {
        const compiled = this.compiled();
        if (this.issues().length > 0) return;
        untracked(() => this.normalize(compiled));
    });
    /** Controls that cannot be cleared (radio, file, tags) follow an outside write only when rebuilt. */
    protected readonly rebuildOnOutsideWrite = effect(() => {
        const value = this.value();
        if (value === this.produced) return;
        const first = this.produced === undefined;
        this.produced = value;
        if (!first) untracked(() => this.rebuilds.update((count) => count + 1));
    });
    protected readonly reportValidity = effect(() => {
        const valid = this.valid();
        untracked(() => this.validityChange.emit(valid));
    });

    /** Resolves schema text in the renderer's language. */
    protected text(value: LocalizedText | undefined): string {
        return resolveLocalizedText(value, this.textLocale());
    }

    /** The live model of a field node, for the template. */
    protected modelOf(node: FormNode): FormFieldModel | undefined {
        return node.kind === 'field' ? this.models().get(node.key) : undefined;
    }

    setFieldValue(key: string, value: unknown): void {
        this.value.update((current) => ({ ...current, [key]: value }));
        this.produced = this.value();
    }

    touchField(key: string): void {
        this.models().get(key)?.touched.set(true);
    }

    /** Shows every field's errors, as a submit does. */
    markAllTouched(): void {
        for (const fieldModel of this.models().values()) fieldModel.touched.set(true);
    }

    /**
     * Validates and, when valid, emits {@link formSubmit}. With errors it shows
     * them all, announces how many fields need attention and moves focus to
     * the first. Returns whether the form was submitted.
     */
    submit(): boolean {
        this.submitAttempted.set(true);
        this.markAllTouched();
        if (!this.valid()) {
            // Cleared first and set after the render, so a repeated submit with the same count is announced again.
            const summary = interpolate(this.t().errorSummary, { count: Object.keys(this.errors()).length });
            this.announcement.set('');
            afterNextRender(() => {
                this.announcement.set(summary);
                this.focusFirstInvalid();
            }, { injector: this.injector });
            return false;
        }
        const value = this.value();
        this.formSubmit.emit(this.keepHiddenValues() ? { ...value } : pruneHiddenValues(this.schema(), value, this.fieldTypes()));
        this.announcement.set(this.t().submitted);
        return true;
    }

    /** Restores every field's default and hides the errors again. */
    reset(): void {
        this.value.set(defaultFormValue(this.schema(), this.fieldTypes()));
        this.produced = this.value();
        for (const fieldModel of this.models().values()) fieldModel.touched.set(false);
        this.submitAttempted.set(false);
        this.announcement.set('');
        this.rebuilds.update((count) => count + 1);
    }

    /** Moves focus into the first field that shows an error, in document order. Returns whether one was found. */
    focusFirstInvalid(): boolean {
        const field = this.host.nativeElement.querySelector('[data-slot="form-renderer-field"][data-invalid]');
        for (const candidate of field?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []) {
            candidate.focus();
            if (candidate.ownerDocument.activeElement === candidate) return true;
        }
        return false;
    }

    protected onSubmit(event: Event): void {
        // The renderer may sit inside a consumer's own <form>: its submit is not theirs.
        event.preventDefault();
        event.stopPropagation();
        this.submit();
    }

    protected onReset(event: Event): void {
        event.preventDefault();
        event.stopPropagation();
        this.reset();
    }

    private normalize(compiled: CompiledFormSchema): void {
        const replaced = this.renderedSchema !== null && this.renderedSchema.schema !== compiled.schema;
        this.renderedSchema = compiled;
        const current = this.value();
        const defaults = defaultFormValue(compiled.schema, this.fieldTypes());
        const next: FormValue = replaced ? {} : { ...current };
        for (const [key, fallback] of Object.entries(defaults)) {
            next[key] = Object.hasOwn(current, key) ? current[key] : fallback;
        }
        if (sameValue(current, next)) return;
        this.value.set(next);
        this.produced = next;
    }
}

/** Same keys holding the same values (by identity). */
function sameValue(a: FormValue, b: FormValue): boolean {
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every((key) => Object.hasOwn(b, key) && Object.is(a[key], b[key]));
}
