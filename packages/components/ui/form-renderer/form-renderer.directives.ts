import { Directive, inject, input, TemplateRef } from '@angular/core';
import type { FormFieldError, FormFieldNode } from '../../lib/form-schema';

/** What a {@link FormFieldTemplateDirective} template receives as `let-ctx`. */
export interface FormFieldControlContext {
    /** The field's current value. */
    readonly value: unknown;
    /** Writes the field's value. */
    readonly setValue: (value: unknown) => void;
    /** The field's errors, whether shown yet or not. */
    readonly errors: readonly FormFieldError[];
    /** Whether the errors are shown (the field was touched, or the form submitted). */
    readonly invalid: boolean;
    /** The id the field's `<label for>` names: put it on the element that holds the value. */
    readonly id: string;
    /** Ids of the description and the shown error, for `aria-describedby`; `null` when there are none. */
    readonly describedBy: string | null;
    /** Whether the field is required now (`requiredWhen` included). */
    readonly required: boolean;
    /** Whether the field is disabled, by the form or by `enabledWhen`. */
    readonly disabled: boolean;
    /** The schema node, for its `props` and `options`. */
    readonly field: FormFieldNode;
}

/** The template context of a `uiFormField` template: `let-ctx` reads `$implicit`. */
export interface FormFieldTemplateContext {
    readonly $implicit: FormFieldControlContext;
}

/**
 * Renders every field of one type with your template instead of the built-in
 * control. The renderer keeps the label, description and error; the template
 * draws the control and wires it through `ctx`.
 *
 * ```html
 * <ng-template uiFormField="text" let-ctx>
 *   <input [id]="ctx.id" [value]="ctx.value" [attr.aria-describedby]="ctx.describedBy"
 *          [attr.aria-invalid]="ctx.invalid" (input)="ctx.setValue($any($event.target).value)" />
 * </ng-template>
 * ```
 */
@Directive({
    selector: 'ng-template[uiFormField]',
})
export class FormFieldTemplateDirective {
    /** The field type this template renders, built-in or custom. */
    readonly type = input.required<string>({ alias: 'uiFormField' });
    readonly template = inject<TemplateRef<FormFieldTemplateContext>>(TemplateRef);

    static ngTemplateContextGuard(
        _dir: FormFieldTemplateDirective,
        _ctx: unknown,
    ): _ctx is FormFieldTemplateContext {
        return true;
    }
}
