import { Directive, ElementRef, afterEveryRender, inject, input } from '@angular/core';
import { QUERY_CONTROL_SELECTOR } from './query-control-name.directive';

/**
 * Ties a condition's issue message to the focusable controls inside the host
 * (a select trigger's combobox, a text box, a picker's popup button): sets
 * `aria-invalid` and `aria-describedby` there, so a screen reader voices the
 * message when the control is focused. Re-applied after every render, since
 * a library control may replace its inner element; it removes only what it
 * set, never a description the control set itself.
 */
@Directive({
    selector: '[uiQueryControlIssue]',
})
export class QueryControlIssueDirective {
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    /** The id of the element holding the issue message, or `null` when the control is valid. */
    readonly issueId = input<string | null>(null, { alias: 'uiQueryControlIssue' });

    protected readonly applyIssue = afterEveryRender(() => {
        const id = this.issueId();
        for (const control of this.host.nativeElement.querySelectorAll<HTMLElement>(QUERY_CONTROL_SELECTOR)) {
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
    });
}
