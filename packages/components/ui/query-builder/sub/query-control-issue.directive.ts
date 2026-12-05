import { Directive, ElementRef, afterRenderEffect, inject, input } from '@angular/core';
import { QUERY_CONTROL_SELECTOR, applyToControls } from './query-control-name.directive';

/**
 * Ties a condition's issue message to the focusable controls inside the host
 * (a select trigger's combobox, a text box, a picker's popup button): sets
 * `aria-invalid` and `aria-describedby` there, so a screen reader voices the
 * message when the control is focused. Re-applied when a control replaces
 * its inner element; it removes only what it set, never a description the
 * control set itself.
 */
@Directive({
    selector: '[uiQueryControlIssue]',
})
export class QueryControlIssueDirective {
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    /** The id of the element holding the issue message, or `null` when the control is valid. */
    readonly issueId = input<string | null>(null, { alias: 'uiQueryControlIssue' });

    private readonly apply = (): void => {
        const id = this.issueId();
        for (const control of this.host.querySelectorAll<HTMLElement>(QUERY_CONTROL_SELECTOR)) {
            if (id) {
                if (control.getAttribute('aria-describedby') !== id) control.setAttribute('aria-describedby', id);
                control.setAttribute('aria-invalid', 'true');
                control.dataset['queryIssue'] = id;
            } else if (control.dataset['queryIssue']) {
                if (control.getAttribute('aria-describedby') === control.dataset['queryIssue']) control.removeAttribute('aria-describedby');
                control.removeAttribute('aria-invalid');
                delete control.dataset['queryIssue'];
            }
        }
    };

    protected readonly applyIssue = afterRenderEffect(this.apply);

    constructor() {
        applyToControls(this.host, this.apply);
    }
}
