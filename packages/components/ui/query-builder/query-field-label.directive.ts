import { Directive, TemplateRef, inject } from '@angular/core';
import type { QueryField } from '../../lib/query';

/**
 * Renders each field in the field picker in place of its plain label — an
 * icon, a type hint, a description.
 *
 * ```html
 * <ng-template uiQueryFieldLabel let-field>
 *   <ui-icon [name]="iconFor(field)" size="xs" /> {{ field.label }}
 * </ng-template>
 * ```
 */
@Directive({
    selector: 'ng-template[uiQueryFieldLabel]',
})
export class QueryFieldLabelDirective {
    readonly template = inject<TemplateRef<{ $implicit: QueryField }>>(TemplateRef);
}
