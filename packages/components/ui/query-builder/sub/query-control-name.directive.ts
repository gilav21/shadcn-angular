import { DestroyRef, Directive, ElementRef, afterRenderEffect, inject, input } from '@angular/core';

/** The focusable elements of the library controls a condition is built from: text boxes, comboboxes and popup buttons. */
export const QUERY_CONTROL_SELECTOR = 'input, button[role="combobox"], button[aria-haspopup]';

/**
 * Runs `apply` when its signal inputs change and whenever the elements below
 * `host` are added or replaced: a library control may swap its inner element
 * (an `@if` toggle), and the new one must carry what the old one did. Only
 * child-list changes are observed, so the attributes `apply` sets never
 * re-trigger it, and nothing runs on change detection elsewhere in the app.
 */
export function applyToControls(host: HTMLElement, apply: () => void): void {
    const observer = new MutationObserver(apply);
    observer.observe(host, { childList: true, subtree: true });
    inject(DestroyRef).onDestroy(() => observer.disconnect());
}

/**
 * Names the focusable element inside a library control that takes no
 * `ariaLabel` of its own (`ui-number-input`, `ui-date-picker`,
 * `ui-autocomplete`, `ui-chip-list`): its text box, or else its popup button.
 * The control binds no `aria-label` there, so nothing it renders overwrites
 * this one.
 */
@Directive({
    selector: '[uiQueryControlName]',
})
export class QueryControlNameDirective {
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    readonly name = input.required<string>({ alias: 'uiQueryControlName' });

    private readonly apply = (): void => {
        const control = this.host.querySelector(QUERY_CONTROL_SELECTOR);
        if (control && control.getAttribute('aria-label') !== this.name()) control.setAttribute('aria-label', this.name());
    };

    protected readonly applyName = afterRenderEffect(this.apply);

    constructor() {
        applyToControls(this.host, this.apply);
    }
}
