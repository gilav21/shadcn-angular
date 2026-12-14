import {
    ChangeDetectionStrategy,
    Component,
    ElementRef,
    afterNextRender,
    inject,
    signal,
    ViewChild,
    input,
} from '@angular/core';
import { DROPDOWN_MENU, DropdownMenuService } from '../dropdown-menu.component';
import { hasInteractiveContent } from '../../../lib/a11y';
import { leaveByTab } from '../../../lib/menu-keys';

@Component({
    selector: 'ui-dropdown-menu-trigger',
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
    <span
      [class]="class()"
      #trigger
      [attr.role]="wrapsInteractive() ? null : 'button'"
      [attr.tabindex]="wrapsInteractive() ? null : 0"
      (click)="onClick($event)"
      (keydown)="onKeydown($event)"
      [attr.data-slot]="'dropdown-trigger'"
    >
      <ng-content />
    </span>
  `,
    host: { class: 'contents' },
})
export class DropdownMenuTriggerComponent {
    /** Extra classes for the element that wraps the projected trigger. */
    readonly class = input('');

    private readonly menu = inject(DROPDOWN_MENU, { optional: true });
    private readonly service = inject(DropdownMenuService);
    private readonly el = inject<ElementRef<HTMLElement>>(ElementRef);

    @ViewChild('trigger') triggerEl!: ElementRef<HTMLElement>;

    /** See `lib/a11y.ts` — stays transparent when the projected content is already a control. */
    readonly wrapsInteractive = signal(false);

    constructor() {
        afterNextRender(() => {
            this.wrapsInteractive.set(hasInteractiveContent(this.el.nativeElement));
        });
        setTimeout(() => {
            const triggerButton = this.el.nativeElement.querySelector<HTMLElement>('[data-slot="dropdown-trigger"]');
            if (triggerButton) {
                this.service.registerTrigger(triggerButton);
            }
        });
    }

    /**
     * Toggles the menu and stops propagation, so an ancestor's click handler (a
     * clickable row around a row-actions menu) does not also run. The popups'
     * outside-click listeners run in the capture phase, so they still see this click.
     */
    onClick(event: MouseEvent): void {
        event.stopPropagation();
        this.menu?.toggle();
    }

    /**
     * Enter/Space toggle, as a click does. They are only handled for the
     * wrapper's own activation — projected focusable content already turns them
     * into a bubbling click. ArrowDown opens the menu from either, and Tab
     * closes an open one.
     */
    onKeydown(event: KeyboardEvent): void {
        if (event.key === 'ArrowDown') {
            event.preventDefault();
            this.menu?.show();
            return;
        }
        if (event.key === 'Tab') {
            this.closeForTab(event);
            return;
        }
        if (event.target !== event.currentTarget) return;
        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            this.menu?.toggle();
        }
    }

    /** With no item to take it, focus is still on the trigger and the panel's keys never see this Tab. */
    private closeForTab(event: KeyboardEvent): void {
        if (!this.menu?.open()) return;
        const root = this.el.nativeElement.closest('[data-slot="dropdown-menu"]');
        const panel = root?.querySelector<HTMLElement>('[data-slot="dropdown-content"]') ?? null;
        leaveByTab(event, panel, () => this.menu?.hide());
    }
}
