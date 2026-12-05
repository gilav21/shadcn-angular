import { Directive, ElementRef, afterEveryRender, inject, input } from '@angular/core';

/** The focusable elements of the library controls a condition is built from: text boxes, comboboxes and popup buttons. */
export const QUERY_CONTROL_SELECTOR = 'input, button[role="combobox"], button[aria-haspopup]';

/**
 * Names the focusable element inside a library control that takes no
 * `ariaLabel` of its own (`ui-number-input`, `ui-date-picker`,
 * `ui-autocomplete`, `ui-chip-list`): its text box, or else its popup button.
 * The control binds no `aria-label` there, so nothing it renders overwrites
 * this one. Re-applied after every render: the control may replace its inner
 * element, and the new one must not go unnamed.
 */
@Directive({
    selector: '[uiQueryControlName]',
})
export class QueryControlNameDirective {
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    readonly name = input.required<string>({ alias: 'uiQueryControlName' });

    protected readonly applyName = afterEveryRender(() => {
        const control = this.host.nativeElement.querySelector(QUERY_CONTROL_SELECTOR);
        if (control && control.getAttribute('aria-label') !== this.name()) control.setAttribute('aria-label', this.name());
    });
}
