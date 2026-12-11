import { Directive, TemplateRef, inject, input } from '@angular/core';
import type { QueryCondition, QueryField, QueryOperator } from '../../lib/query';

/** What a custom value editor template receives as `let-ctx`. */
export interface QueryValueEditorContext {
    /** The condition's current value. */
    readonly value: unknown;
    /** Writes a new value; the builder emits the new query. */
    readonly setValue: (value: unknown) => void;
    readonly field: QueryField;
    readonly operator: QueryOperator;
    readonly condition: QueryCondition;
    /** The accessible name the editor's control should carry ("Value for condition 2"). */
    readonly label: string;
    /**
     * The id of the condition's issue message when the issue is about the
     * value, else `null`: bind it as the control's `aria-describedby`, with
     * `aria-invalid`. A text box, combobox or popup button in the template
     * gets both automatically.
     */
    readonly issueId: string | null;
}

/**
 * Registers the value editor for every field of one type — typically a
 * custom type such as `'rating'`. Wins over the built-in editor for that type.
 *
 * ```html
 * <ui-query-builder [fields]="fields" [(query)]="query">
 *   <ng-template uiQueryValueEditor="rating" let-ctx>
 *     <ui-rating [value]="ctx.value" (valueChange)="ctx.setValue($event)" />
 *   </ng-template>
 * </ui-query-builder>
 * ```
 */
@Directive({
    selector: 'ng-template[uiQueryValueEditor]',
})
export class QueryValueEditorDirective {
    /** The field type this template edits. */
    readonly type = input.required<string>({ alias: 'uiQueryValueEditor' });
    /** The projected template that edits a value of {@link type}. */
    readonly template = inject<TemplateRef<{ $implicit: QueryValueEditorContext }>>(TemplateRef);
}
