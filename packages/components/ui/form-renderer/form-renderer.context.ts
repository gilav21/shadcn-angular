import { computed, InjectionToken, signal, type Signal, type TemplateRef } from '@angular/core';
import {
    fieldRuleState,
    formFieldValue,
    validateFieldValue,
    type CompiledFormField,
    type FormFieldError,
    type FormFieldState,
    type FormFieldTypeDefinition,
    type FormValidateOptions,
    type FormValue,
    type FormValueReader,
} from '../../lib/form-schema';
import type { FormFieldTemplateContext } from './form-renderer.directives';
import type { FormRendererLocale } from './form-renderer.locales';

/** What a field of `<ui-form-renderer>` reads from its form. */
export interface FormRendererContext {
    /** Prefix of every element id, unique per renderer so two forms on a page never collide. */
    readonly idPrefix: string;
    /** The language `LocalizedText` resolves to. */
    readonly textLocale: Signal<string>;
    /** Whether the whole form is disabled (input, Reactive Forms or Signal Forms). */
    readonly formDisabled: Signal<boolean>;
    readonly fieldTypes: Signal<readonly FormFieldTypeDefinition[]>;
    /** Writes one field's value. */
    setFieldValue(key: string, value: unknown): void;
    /** Marks a field touched; the renderer also reports it to a parent form. */
    touchField(key: string): void;
    /** The form's UI strings in its language. */
    readonly strings: Signal<FormRendererLocale>;
    /**
     * The build of one field's controls: it changes when the form is rebuilt (a
     * new schema, a reset) or an outside write changes that field's value, so
     * controls that cannot be cleared follow it. Other fields keep theirs, and
     * their focus.
     */
    generationOf(key: string): string;
    /** The consumer's `uiFormField` templates, by field type. */
    readonly fieldTemplates: Signal<ReadonlyMap<string, TemplateRef<FormFieldTemplateContext>>>;
}

export const FORM_RENDERER = new InjectionToken<FormRendererContext>('FORM_RENDERER');

/** The inputs a {@link FormFieldModel} needs from the renderer. */
export interface FormFieldModelHost {
    readonly value: Signal<FormValue>;
    /** Rules read through this: a hidden field reads as `undefined`. */
    readonly read: FormValueReader;
    /** The form value without hidden fields, for cross-field custom validators. */
    readonly visibleValue: () => FormValue;
    readonly validateOptions: Signal<FormValidateOptions>;
}

/**
 * One field's live state: a `computed()` per concern, each reading only the
 * value keys it depends on, so a keystroke in one field re-evaluates only the
 * fields whose rules read it (spec §3.2).
 */
export class FormFieldModel {
    readonly key: string;
    /** The field's own value; unchanged keys elsewhere do not notify it. */
    readonly value: Signal<unknown>;
    readonly visible: Signal<boolean>;
    readonly state: Signal<FormFieldState>;
    readonly errors: Signal<readonly FormFieldError[]>;
    readonly touched = signal(false);

    constructor(readonly field: CompiledFormField, readonly index: number, host: FormFieldModelHost) {
        this.key = field.node.key;
        this.value = computed(() => formFieldValue(host.value(), this.key));
        const visibleWhen = field.visibleWhen;
        this.visible = visibleWhen ? computed(() => visibleWhen(host.read)) : signal(true);
        this.state = computed(() => fieldRuleState(field, this.visible(), host.read));
        this.errors = computed(() =>
            validateFieldValue(field, this.state(), { value: this.value(), form: host.visibleValue }, host.validateOptions()),
        );
    }
}
