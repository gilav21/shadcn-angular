import { DestroyRef, Directive, ElementRef, afterNextRender, afterRenderEffect, inject, input } from '@angular/core';

/** The focusable elements of the library controls a condition is built from: text boxes, comboboxes and popup buttons. */
export const QUERY_CONTROL_SELECTOR = 'input, button[role="combobox"], button[aria-haspopup]';

/**
 * Runs `apply` whenever the elements below `host` are added, replaced or
 * re-texted: a library control may swap its inner element (an `@if` toggle),
 * and the new one must carry what the old one did; a popup button's text is
 * the picked value. Attribute changes are not observed, so what `apply` sets
 * never re-triggers it, and nothing runs on change detection elsewhere. The
 * observer starts after the first render: render hooks never run on the
 * server, which has no MutationObserver.
 */
export function applyToControls(host: HTMLElement, apply: () => void): void {
    let observer: MutationObserver | undefined;
    afterNextRender(() => {
        observer = new MutationObserver(apply);
        observer.observe(host, { childList: true, subtree: true, characterData: true });
    });
    inject(DestroyRef).onDestroy(() => observer?.disconnect());
}

/**
 * Names the focusable element inside a library control that takes no
 * `ariaLabel` of its own (`ui-number-input`, `ui-date-picker`,
 * `ui-autocomplete`, `ui-chip-list`): its text box, or else its popup button.
 * A popup button's name keeps its visible text — the picked date — after the
 * label ("Value for condition 3, Mar 14, 2027"), so the value is announced and
 * the visible text stays in the name (WCAG 2.5.3). Where a control binds its
 * own `aria-label` (`ui-chip-list` names its text box after its placeholder),
 * this one is re-applied over it.
 */
@Directive({
    selector: '[uiQueryControlName]',
})
export class QueryControlNameDirective {
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    readonly name = input.required<string>({ alias: 'uiQueryControlName' });

    private readonly apply = (): void => {
        const control = this.host.querySelector(QUERY_CONTROL_SELECTOR);
        if (!control) return;
        const shown = control instanceof HTMLButtonElement ? control.textContent?.trim() : '';
        const name = shown ? `${this.name()}, ${shown}` : this.name();
        if (control.getAttribute('aria-label') !== name) control.setAttribute('aria-label', name);
    };

    protected readonly applyName = afterRenderEffect(this.apply);

    constructor() {
        applyToControls(this.host, this.apply);
    }
}
