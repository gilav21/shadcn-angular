import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    computed,
    contentChild,
    contentChildren,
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
import { NG_VALUE_ACCESSOR, type ControlValueAccessor } from '@angular/forms';
import {
    collectFields,
    compileFormSchema,
    defaultFormValue,
    withFormDefaults,
    pruneHiddenValues,
    suitsFormField,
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
import { StepperComponent, type StepConfig, type StepGuard } from '../stepper';
import { FORM_RENDERER, FormFieldModel, type FormFieldModelHost, type FormRendererContext } from './form-renderer.context';
import { FormFieldTemplateDirective } from './form-renderer.directives';
import { FormRendererActionsComponent } from './sub/form-renderer-actions.component';
import { FORM_RENDERER_LOCALES, formRendererMessages, pluralForm, type FormRendererLocale, type FormRendererPlural } from './form-renderer.locales';
import { FormRendererFieldComponent } from './sub/form-renderer-field.component';
import { FormRendererSectionComponent } from './sub/form-renderer-section.component';

let rendererCount = 0;

const NO_FIELD_TYPES: readonly FormFieldTypeDefinition[] = [];
/**
 * Languages written right to left. A locale with a word table says so itself
 * (`rtl`); this covers one without (`fa`, `ur`), whose schema text still shows.
 */
const RTL_LANGUAGES = new Set(['ar', 'he', 'fa', 'ur', 'ps', 'sd', 'ug', 'yi', 'dv', 'ckb']);
const NO_VALIDATORS: Readonly<Record<string, FormCustomValidator>> = {};

/** Elements a keyboard user can land on, for moving focus to the first invalid field. */
const FOCUSABLE = 'input:not([type="hidden"]), textarea, select, button, [tabindex]:not([tabindex="-1"])';

/** A field's value before the user's edit. */
interface FieldEdit {
    readonly key: string;
    readonly before: unknown;
}

/** Where focus was in a field: the kind of part, its place among that kind, and the caret of a text control. */
interface FocusPlace {
    readonly key: string;
    readonly kind: string;
    readonly index: number;
    readonly caret: readonly [number, number] | null;
}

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
    imports: [NgTemplateOutlet, ButtonComponent, SeparatorComponent, StepperComponent, FormRendererFieldComponent, FormRendererSectionComponent],
    templateUrl: './form-renderer.component.html',
    styleUrl: './form-renderer.component.css',
    providers: [
        { provide: FORM_RENDERER, useExisting: forwardRef(() => FormRendererComponent) },
        { provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => FormRendererComponent), multi: true },
    ],
    host: { class: 'block', '[attr.dir]': 'dir()' },
})
export class FormRendererComponent implements FormRendererContext, ControlValueAccessor {
    /**
     * The form to render. A schema with mistakes shows the dev panel listing them instead of the form.
     * A new schema object is a new form, even when equal: a stepped form returns to its first step
     * and fields are untouched again. For labels in several languages, give `LocalizedText` and switch
     * `locale`: that needs no new schema.
     */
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
    protected readonly dir = computed<'rtl' | null>(() => {
        if (this.i18n.dir()) return 'rtl';
        // BCP 47 tags are case-insensitive: FA-IR is fa-IR.
        return RTL_LANGUAGES.has(this.textLocale().split(/[-_]/)[0].toLowerCase()) ? 'rtl' : null;
    });
    /**
     * The language schema text resolves to: the requested locale, even one the
     * renderer has no word table for (`it`, `pt-PT`), so a schema can carry
     * languages the UI words do not.
     */
    readonly textLocale = computed(() => {
        const requested = this.locale();
        if (typeof requested === 'string') return requested;
        return requested?.code ?? this.t().code;
    });

    /** Disabled by a parent form (Reactive Forms `disable()`). */
    protected readonly parentDisabled = signal(false);
    readonly formDisabled = computed(() => this.disabled() || this.parentDisabled());
    private readonly rebuilds = signal(0);
    /** Per field: how many outside writes changed its value. */
    private readonly fieldRebuilds = signal<ReadonlyMap<string, number>>(new Map());
    readonly strings = this.i18n.t;
    private readonly templates = contentChildren(FormFieldTemplateDirective);
    /** The last `uiFormField` template for a type wins. */
    readonly fieldTemplates = computed(() => new Map(this.templates().map((directive) => [directive.type(), directive.template])));
    /** Whether the consumer projected `<ui-form-renderer-actions>` in place of the submit and reset buttons. */
    private readonly actions = contentChild(FormRendererActionsComponent);
    protected readonly customActions = computed(() => this.actions() !== undefined);
    /** Where the custom actions show: in place of submit, so on a stepped form only on the last step. */
    protected readonly showCustomActions = computed(() => this.customActions() && (!this.stepped() || this.lastStep()));
    private onChange: (value: FormValue) => void = () => undefined;
    private onTouched: () => void = () => undefined;
    /** The field the user last edited and what it held before, until the renderer next sees a write: a write back to that value changes none of its bindings. */
    private lastEdit: FieldEdit | null = null;
    /** The last value the renderer itself produced; any other value was written from outside. */
    private produced: FormValue | undefined;
    protected readonly announcement = signal('');
    /** The step just moved to, spoken but not shown: the stepper already shows it. */
    protected readonly stepStatus = signal('');

    private readonly step = signal(0);
    /** The step shown, for a schema with `steps`. Moves only through {@link nextStep} (which checks the step), {@link previousStep} and a submit. */
    readonly activeStep = this.step.asReadonly();
    protected readonly stepped = computed(() => Array.isArray(this.schema().steps));
    protected readonly stepConfigs = computed<StepConfig[]>(() =>
        (this.schema().steps ?? []).map((step, index) => ({
            value: String(index),
            title: this.text(step.title),
            description: this.text(step.description) || undefined,
        })),
    );
    protected readonly lastStep = computed(() => this.activeStep() >= this.stepConfigs().length - 1);
    /** A disabled form stays on its step: the stepper is the one control its disabled buttons do not cover. */
    protected readonly stepGuard: StepGuard = () => !this.formDisabled();
    /** The nodes on screen: the whole form, or the active step's. */
    protected readonly currentNodes = computed<readonly FormNode[]>(() => {
        const schema = this.schema();
        return schema.steps ? (schema.steps[this.activeStep()]?.nodes ?? []) : (schema.nodes ?? []);
    });
    /** Field keys per step, in order. */
    private readonly stepKeys = computed(() => (this.schema().steps ?? []).map((step) => collectFields(step.nodes).map((field) => field.key)));

    /** Mistakes in `schema`, a `custom` validator naming none of `validators` included; any at all replace the form with the dev panel. */
    readonly issues = computed(() => validateFormSchema(this.schema(), { fieldTypes: this.fieldTypes(), validators: this.validators() }));
    /** The schema compiled, or `null` while it has issues: compiling assumes the shape `validateFormSchema` checks. */
    private readonly compiled = computed(() => (this.issues().length > 0 ? null : compileFormSchema(this.schema(), this.fieldTypes())));

    private readonly read = visibleValueReader(
        (key) => this.models().get(key)?.visible() ?? true,
        (key) => this.models().get(key)?.value(),
    );
    /** The value as a record: a binding may hand the model `null` or `undefined` (data not loaded yet), which reads as an empty form until it is normalized. */
    private readonly record = computed<FormValue>(() => {
        const value: unknown = this.value();
        return isFormRecord(value) ? value : {};
    });
    private readonly visibleValue = computed(() =>
        Object.fromEntries(Object.entries(this.record()).filter(([key]) => this.models().get(key)?.visible() !== false)),
    );
    private readonly validateOptions = computed<FormValidateOptions>(() => ({
        validators: this.validators(),
        messages: formRendererMessages(this.t()),
        locale: this.textLocale(),
        fieldTypes: this.fieldTypes(),
    }));
    private readonly modelHost: FormFieldModelHost = {
        value: this.record,
        read: this.read,
        visibleValue: () => this.visibleValue(),
        validateOptions: this.validateOptions,
    };
    /** One live model per field key, rebuilt only when the schema or the field types change. */
    private readonly models = computed(() => {
        const compiled = this.compiled();
        if (compiled === null) return new Map<string, FormFieldModel>();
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
    protected readonly issuesTitle = computed(() => this.counted(this.t().schemaIssues, this.issues().length));

    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly injector = inject(Injector);
    private renderedSchema: CompiledFormSchema | null = null;

    /** Normalizes the value whenever the schema changes: defaults filled, a replaced schema's stale keys dropped. */
    protected readonly normalizeValue = effect(() => {
        const compiled = this.compiled();
        if (compiled === null) return;
        untracked(() => this.normalize(compiled));
    });
    /** An outside write is filled from defaults; controls that cannot be cleared (radio, file, tags) follow it only when rebuilt. */
    protected readonly rebuildOnOutsideWrite = effect(() => {
        const value = this.value();
        const shown = this.produced;
        this.produced = value;
        // An equal copy (a store, a spread in a valueChange handler) is not a new value: rebuilding would drop focus.
        if (shown === undefined || sameValue(value, shown)) {
            // The edit is rendered: its bindings hold it now, not the value before it.
            this.lastEdit = null;
            return;
        }
        untracked(() => {
            // A later outside write is filled from defaults as the first value is; the schema effect alone never sees it.
            const compiled = this.compiled();
            if (compiled !== null) this.normalize(compiled);
            this.rebuildChanged(shown, this.value());
        });
    });
    protected readonly reportValidity = effect(() => {
        const valid = this.valid();
        untracked(() => this.validityChange.emit(valid));
    });

    /** Resolves schema text in the renderer's language. */
    protected text(value: LocalizedText | undefined): string {
        return resolveLocalizedText(value, this.textLocale());
    }

    /**
     * A node's identity in its list: a field's key, else its kind and place. Never its place alone: the
     * next step's field at the same index would inherit this one's control and what it shows.
     */
    protected nodeId(index: number, node: FormNode): string {
        return node.kind === 'field' ? `field:${node.key}` : `${node.kind}:${index}`;
    }

    /** The live model of a field node, for the template. */
    protected modelOf(node: FormNode): FormFieldModel | undefined {
        return node.kind === 'field' ? this.models().get(node.key) : undefined;
    }

    generationOf(key: string): string {
        return `${this.rebuilds()}.${this.fieldRebuilds().get(key) ?? 0}`;
    }

    setFieldValue(key: string, value: unknown): void {
        this.lastEdit = { key, before: this.record()[key] };
        this.value.update((current) => ({ ...current, [key]: value }));
        this.produced = this.value();
        this.onChange(this.value());
    }

    touchField(key: string): void {
        this.models().get(key)?.touched.set(true);
        this.onTouched();
    }

    /**
     * ControlValueAccessor: a value from a parent form. Keys it lacks show their
     * defaults; they are not reported back, so the control stays pristine. A
     * value equal to the current one (the renderer's own edit echoed back) is
     * ignored, so an edit emits once. `null` (a reset control) is an empty form
     * shown as a fresh one: errors and summary hidden, back on the first step.
     * A non-null reset (`nonNullable`, `reset(value)`) cannot be told from any
     * other write: call the renderer's `reset()` for a fresh form instead.
     */
    writeValue(value: unknown): void {
        if (value === null || value === undefined) this.restart();
        const next = withFormDefaults(this.schema(), value, this.fieldTypes());
        if (!sameValue(next, this.value())) this.value.set(next);
    }

    registerOnChange(fn: (value: FormValue) => void): void {
        this.onChange = fn;
    }

    registerOnTouched(fn: () => void): void {
        this.onTouched = fn;
    }

    setDisabledState(isDisabled: boolean): void {
        this.parentDisabled.set(isDisabled);
    }

    /** Shows every field's errors, as a submit does, and marks a parent form's control touched. */
    markAllTouched(): void {
        for (const fieldModel of this.models().values()) fieldModel.touched.set(true);
        this.onTouched();
    }

    /**
     * Checks the active step: shows its errors and blocks, or moves to the
     * next step and announces it. Returns whether it moved.
     */
    nextStep(): boolean {
        // A broken schema has no steps to move between: its step list is not read, so a stored step of the wrong shape cannot throw.
        if (this.issues().length > 0 || this.lastStep()) return false;
        const keys = this.stepKeys()[this.activeStep()] ?? [];
        if (!this.checkFields(keys)) return false;
        this.showStep(this.activeStep() + 1);
        return true;
    }

    /** Moves to the previous step without checking anything. */
    previousStep(): void {
        // As nextStep: a broken schema's step list is not read, however far the last valid schema had moved.
        if (this.issues().length === 0 && this.activeStep() > 0) this.showStep(this.activeStep() - 1);
    }

    /**
     * Validates and, when valid, emits {@link formSubmit}. With errors it shows
     * them all, announces how many fields need attention and moves focus to
     * the first. Returns whether the form was submitted.
     */
    submit(): boolean {
        // A broken schema shows the dev panel and is never valid: there is nothing to submit or to point at.
        if (this.issues().length > 0) return false;
        this.markAllTouched();
        if (!this.valid()) {
            const errors = this.errors();
            const firstStep = this.stepKeys().findIndex((keys) => keys.some((key) => Object.hasOwn(errors, key)));
            if (firstStep >= 0 && firstStep !== this.activeStep()) {
                this.step.set(firstStep);
                this.stepStatus.set(this.stepText(firstStep));
            }
            this.reportErrors(Object.keys(errors).length);
            return false;
        }
        const value = this.record();
        this.formSubmit.emit(this.keepHiddenValues() ? { ...value } : pruneHiddenValues(this.schema(), value, this.fieldTypes()));
        this.announcement.set(this.t().submitted);
        return true;
    }

    /**
     * Restores every field's default and hides the errors again. The reset is
     * the user's edit, so a parent form's control receives it and turns dirty.
     */
    reset(): void {
        this.value.set(defaultFormValue(this.schema(), this.fieldTypes()));
        this.produced = this.value();
        this.onChange(this.value());
        this.restart();
    }

    /** Moves focus into the first field that shows an error, in document order. Returns whether one was found. */
    focusFirstInvalid(): boolean {
        return focusWithin(this.host.nativeElement.querySelector('[data-slot="form-renderer-field"][data-invalid]'));
    }

    protected onSubmit(event: Event): void {
        // The renderer may sit inside a consumer's own <form>: its submit is not theirs.
        event.preventDefault();
        event.stopPropagation();
        // Projected actions are the consumer's buttons: a disabled form must refuse them itself.
        if (this.formDisabled()) return;
        // Before the last step, Enter and the Next button both submit the form element: they mean "next".
        if (this.stepped() && !this.lastStep()) this.nextStep();
        else this.submit();
    }

    /** A click on the stepper: linear, so it only ever goes back to a step already passed. */
    protected onStepChange(index: number): void {
        this.showStep(index);
    }

    /** Touches `keys`; when any has an error, announces how many and focuses the first. Returns whether all are valid. */
    private checkFields(keys: readonly string[]): boolean {
        for (const key of keys) this.touchField(key);
        const errors = this.errors();
        const invalid = keys.filter((key) => Object.hasOwn(errors, key)).length;
        if (invalid > 0) this.reportErrors(invalid);
        return invalid === 0;
    }

    /**
     * Shows step `index`, announces it and moves focus into its first field:
     * the button or input that had focus may not exist on the new step.
     */
    private showStep(index: number): void {
        this.step.set(index);
        this.stepStatus.set(this.stepText(index));
        // The last step's error count does not describe this one.
        this.announcement.set('');
        afterNextRender(() => {
            const nodes = this.host.nativeElement.querySelector<HTMLElement>('[data-slot="form-renderer-nodes"]');
            // A step of text only has nothing to focus: its container takes focus (tabindex -1) instead.
            if (!focusWithin(nodes)) nodes?.focus();
        }, { injector: this.injector });
    }

    /** Plural rules of the word table's language, which wrote `forms`, not of the requested tag. */
    private counted(forms: FormRendererPlural, count: number): string {
        return interpolate(pluralForm(forms, count, this.t().code), { count });
    }

    private stepText(index: number): string {
        const steps = this.stepConfigs();
        return interpolate(this.t().stepOf, { current: index + 1, total: steps.length, title: steps[index]?.title ?? '' });
    }

    /** Announces how many fields need attention, then focuses the first of them once it is rendered. */
    private reportErrors(count: number): void {
        const summary = this.counted(this.t().errorSummary, count);
        // Cleared first and set after the render, so a repeated submit with the same count is announced again.
        this.announcement.set('');
        afterNextRender(() => {
            this.announcement.set(summary);
            this.focusFirstInvalid();
        }, { injector: this.injector });
    }

    /** Shows the form as new: no field touched, nothing announced, the first step. */
    private restart(): void {
        // Every control anew, not only those whose value changed: some hold a draft outside the value (an hour typed alone).
        this.rebuilds.update((count) => count + 1);
        for (const fieldModel of this.models().values()) fieldModel.touched.set(false);
        this.announcement.set('');
        this.stepStatus.set('');
        this.step.set(0);
    }

    protected onReset(event: Event): void {
        event.preventDefault();
        event.stopPropagation();
        if (this.formDisabled()) return;
        this.reset();
    }

    /** Rebuilds the fields whose value an outside write changed from what they show: the others already show theirs, and keep their focus. */
    private rebuildChanged(shown: unknown, written: unknown): void {
        const focus = this.focusPlace();
        const edit = this.lastEdit;
        // The write the bindings now hold: an earlier edit no longer says what they last showed.
        this.lastEdit = null;
        if (!isFormRecord(shown) || !isFormRecord(written)) {
            this.rebuilds.update((count) => count + 1);
            if (focus) this.restoreFocus(focus);
            return;
        }
        const changed = [...new Set([...Object.keys(shown), ...Object.keys(written)])].filter(
            (key) => !sameEntry(shown[key], written[key]) && (key !== focus?.key || bindingsMiss({ key, held: shown[key], value: written[key] }, edit)),
        );
        this.fieldRebuilds.update((builds) => {
            const next = new Map(builds);
            for (const key of changed) next.set(key, (next.get(key) ?? 0) + 1);
            return next;
        });
        if (focus && changed.includes(focus.key)) this.restoreFocus(focus);
    }

    /** Where focus is among the fields, to give it back once its field is rebuilt. `null` on the server, which has no `HTMLElement`. */
    private focusPlace(): FocusPlace | null {
        if (typeof globalThis.HTMLElement !== 'function') return null;
        const active = this.host.nativeElement.ownerDocument.activeElement;
        if (!(active instanceof HTMLElement)) return null;
        const field = active.closest<HTMLElement>('[data-slot="form-renderer-field"]');
        const key = field?.dataset['key'];
        if (!field || key === undefined || !this.host.nativeElement.contains(field)) return null;
        const kind = focusKind(active);
        const index = focusables(field).filter((part) => focusKind(part) === kind).indexOf(active);
        return { key, kind, index, caret: textSelection(active) };
    }

    /**
     * Focuses the same part of the rebuilt field, caret included, so typing goes on: the same kind of element at the
     * same place among its kind, as parts before it come and go (a chip's remove button), else the field's first part.
     */
    private restoreFocus(place: FocusPlace): void {
        afterNextRender(() => {
            const field = this.host.nativeElement.querySelector<HTMLElement>(`[data-slot="form-renderer-field"][data-key="${CSS.escape(place.key)}"]`);
            if (!field || field.contains(field.ownerDocument.activeElement)) return;
            const parts = focusables(field);
            const target = parts.filter((part) => focusKind(part) === place.kind)[place.index] ?? parts[0];
            target?.focus();
            const caret = place.caret;
            if (!caret || !(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) return;
            // A microtask: ngModel writes the new control's text in one queued during the render, moving the caret to the end.
            queueMicrotask(() => {
                if (target.selectionStart !== null) target.setSelectionRange(caret[0], caret[1]);
            });
        }, { injector: this.injector });
    }

    /** Whether a value kept across a schema replace suits the new field: a control shows nothing it cannot read, and `required` must not pass on it. */
    private carries(compiled: CompiledFormSchema, key: string, value: unknown): boolean {
        const field = compiled.byKey.get(key);
        return field === undefined || suitsFormField(field.node, value);
    }

    private normalize(compiled: CompiledFormSchema): void {
        const replaced = this.renderedSchema !== null && this.renderedSchema.schema !== compiled.schema;
        this.renderedSchema = compiled;
        const current = this.record();
        const defaults = defaultFormValue(compiled.schema, this.fieldTypes());
        if (replaced) {
            // A new form: its first step, no message left from the last one, and fresh controls (a radio never clears itself).
            this.step.set(0);
            this.stepStatus.set('');
            this.announcement.set('');
            this.rebuilds.update((count) => count + 1);
        }
        const next: FormValue = replaced ? {} : { ...current };
        for (const [key, fallback] of Object.entries(defaults)) {
            next[key] = Object.hasOwn(current, key) && current[key] !== undefined && (!replaced || this.carries(compiled, key, current[key])) ? current[key] : fallback;
        }
        // A value that was no record (null) is replaced even by an empty form.
        if (current === this.value() && sameValue(current, next)) return;
        this.value.set(next);
        // An outside write that came with the schema effect (new field types): the rebuild effect will find nothing new, so rebuild here.
        if (!replaced && this.produced !== undefined && this.produced !== current) this.rebuildChanged(this.produced, next);
        this.produced = next;
        // Defaults filled in are not an edit. A replaced schema's value is: a parent form must hold it, and it turns dirty.
        if (replaced) this.onChange(next);
    }
}

/** Focuses the first element inside `root` that takes focus. Returns whether one did. */
function focusWithin(root: Element | null): boolean {
    // Array.from: a consumer's tsconfig may lack DOM.Iterable, where a NodeList cannot be iterated.
    for (const candidate of Array.from(root?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])) {
        candidate.focus();
        if (candidate.ownerDocument.activeElement === candidate) return true;
    }
    return false;
}

/**
 * Whether the focused field's control would go on showing something other than the written `value`, so that only a
 * new control shows it: a write back to what the field held before the user's edit (a parent rejecting it) changes
 * none of its bindings, and clearing a field that `held` something is a write several controls ignore (radio, select,
 * a single toggle group, the colour picker). Any other write, a field already empty cleared again included (a parent
 * turning '' into `null`), reaches the control through its bindings, which keeps focus, undo history and an IME
 * composition where they are.
 */
function bindingsMiss(write: { key: string; held: unknown; value: unknown }, edit: FieldEdit | null): boolean {
    if (edit?.key === write.key && sameEntry(write.value, edit.before)) return true;
    return isCleared(write.value) && !isCleared(write.held);
}

/** No value at all: what a reset or a parent clearing a field writes. */
function isCleared(value: unknown): boolean {
    return value === null || value === undefined || value === '' || (Array.isArray(value) && value.length === 0);
}

/** The elements of `root` that take focus, in order. Array.from: a consumer's tsconfig may lack DOM.Iterable. */
function focusables(root: Element): HTMLElement[] {
    return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE));
}

/** What a focusable part is, as far as a rebuilt control repeats it: its element, type, role and nearest slot. */
function focusKind(element: HTMLElement): string {
    const slot = element.closest<HTMLElement>('[data-slot]')?.dataset['slot'] ?? '';
    return [element.tagName, element.getAttribute('type') ?? '', element.getAttribute('role') ?? '', slot].join('|');
}

/** The caret of a text control, or `null` for an element without one (a button, an `<input type="number">`). */
function textSelection(element: HTMLElement): readonly [number, number] | null {
    if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)) return null;
    const { selectionStart, selectionEnd } = element;
    return selectionStart === null || selectionEnd === null ? null : [selectionStart, selectionEnd];
}

/** Same keys holding the same values, each compared by {@link sameEntry}. */
function sameValue(a: unknown, b: unknown): boolean {
    // A binding may hand over null or undefined: equal only to itself.
    if (!isFormRecord(a) || !isFormRecord(b)) return a === b;
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every((key) => Object.hasOwn(b, key) && sameEntry(a[key], b[key]));
}

/**
 * One field's value unchanged: equal data, as a store that copies hands back.
 * Lists item by item and plain objects key by key, a Date by its time;
 * anything else by identity, as two files of one name and size may differ. A
 * pair met again inside itself is a cycle, and is compared once.
 */
function sameEntry(a: unknown, b: unknown, comparing = new WeakMap<object, unknown>()): boolean {
    if (Object.is(a, b)) return true;
    if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
    if (!isData(a) || !isData(b) || Array.isArray(a) !== Array.isArray(b)) return false;
    if (comparing.get(a) === b) return true;
    comparing.set(a, b);
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every((key) => Object.hasOwn(b, key) && sameEntry(a[key], b[key], comparing));
}

/** A list or a plain object: data, compared item by item. */
function isData(value: unknown): value is Record<string, unknown> {
    if (Array.isArray(value)) return true;
    if (typeof value !== 'object' || value === null) return false;
    const prototype: unknown = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
}

function isFormRecord(value: unknown): value is FormValue {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
