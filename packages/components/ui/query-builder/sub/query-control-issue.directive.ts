import { Directive, ElementRef, afterRenderEffect, inject, input } from '@angular/core';
import { QUERY_CONTROL_SELECTOR, applyToControls } from './query-control-name.directive';

/** Adds the issue to the control's own description (kept in `data-query-own-describedby`). */
function markInvalid(control: HTMLElement, id: string): void {
    if (control.dataset['queryIssue'] === undefined) control.dataset['queryOwnDescribedby'] = control.getAttribute('aria-describedby') ?? '';
    const own = control.dataset['queryOwnDescribedby'];
    control.setAttribute('aria-describedby', own ? `${own} ${id}` : id);
    control.setAttribute('aria-invalid', 'true');
    control.dataset['queryIssue'] = id;
}

/** Restores the control's own description, if it had one. */
function clearInvalid(control: HTMLElement): void {
    const own = control.dataset['queryOwnDescribedby'];
    if (own) control.setAttribute('aria-describedby', own);
    else control.removeAttribute('aria-describedby');
    control.removeAttribute('aria-invalid');
    delete control.dataset['queryIssue'];
    delete control.dataset['queryOwnDescribedby'];
}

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
        // Array.from: a NodeList is iterable only with the dom.iterable lib, which a consumer may not enable.
        for (const control of Array.from(this.host.querySelectorAll<HTMLElement>(QUERY_CONTROL_SELECTOR))) {
            if (id) markInvalid(control, id);
            else if (control.dataset['queryIssue'] !== undefined) clearInvalid(control);
        }
    };

    protected readonly applyIssue = afterRenderEffect(this.apply);

    constructor() {
        applyToControls(this.host, this.apply);
    }
}
