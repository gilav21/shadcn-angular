import { Directive, ElementRef, afterRenderEffect, inject, input } from '@angular/core';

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
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    readonly name = input.required<string>({ alias: 'uiQueryControlName' });

    protected readonly applyName = afterRenderEffect(() => {
        const name = this.name();
        this.host.nativeElement.querySelector('input, button[aria-haspopup]')?.setAttribute('aria-label', name);
    });
}
