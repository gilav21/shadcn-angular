import { ChangeDetectionStrategy, Component } from '@angular/core';

/**
 * Replaces the submit and reset buttons of `<ui-form-renderer>` with your own.
 * A `type="submit"` button inside submits the form (validating it first), a
 * `type="reset"` one resets it. On a stepped form, Back and Next stay; these
 * actions show on the last step, and the built-in Reset (`showReset`) on the
 * steps before it.
 *
 * Zero-box: it renders no element of its own, so it has no `class` input;
 * style the buttons you project.
 */
@Component({
    selector: 'ui-form-renderer-actions',
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: '<ng-content />',
    host: { 'data-slot': 'form-renderer-custom-actions', style: 'display: contents' },
})
export class FormRendererActionsComponent {}
