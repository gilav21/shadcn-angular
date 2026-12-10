import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { cn } from '../../../lib/utils';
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
        <ui-field-set [class]="classes()">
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
    /** The resolved section description, shown under the legend. */
    readonly description = input('');
    /** Extra classes for the `<fieldset>`. */
    readonly class = input('');

    protected readonly classes = computed(() => cn('min-w-0', this.class()));
}
