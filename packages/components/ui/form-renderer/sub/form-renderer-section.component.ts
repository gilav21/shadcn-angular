import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { FieldDescriptionComponent, FieldLegendComponent, FieldSetComponent } from '../../field';

/**
 * A schema `section`: a `<fieldset>` whose legend is the section title. The
 * form projects the section's column grid into it.
 */
@Component({
    selector: 'ui-form-renderer-section',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [FieldSetComponent, FieldLegendComponent, FieldDescriptionComponent],
    template: `
        <ui-field-set [class]="'min-w-0 ' + class()">
            @if (title()) {
                <ui-field-legend>{{ title() }}</ui-field-legend>
            }
            @if (description()) {
                <ui-field-description>{{ description() }}</ui-field-description>
            }
            <ng-content />
        </ui-field-set>
    `,
    host: { 'data-slot': 'form-renderer-section', class: 'contents' },
})
export class FormRendererSectionComponent {
    /** The resolved section title; no legend when empty. */
    readonly title = input('');
    readonly description = input('');
    /** Extra classes for the `<fieldset>`. */
    readonly class = input('');
}
