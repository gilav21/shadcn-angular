import {
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    effect,
    ElementRef,
    inject,
    input,
} from '@angular/core';
import { bindMenuKeys, ownMenuItems } from '../../../lib/menu-keys';
import { cn } from '../../../lib/utils';
import { DROPDOWN_MENU, DropdownMenuService } from '../dropdown-menu.component';

@Component({
    selector: 'ui-dropdown-menu-content',
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
    @if (menu?.open()) {
      <div
        [class]="classes()"
        [attr.data-slot]="'dropdown-content'"
        role="menu"
        tabindex="-1"
        (keydown)="onKeydown($event)"
      >
        <ng-content />
      </div>
    }
  `,
    host: { class: 'contents' },
})
export class DropdownMenuContentComponent {
    readonly menu = inject(DROPDOWN_MENU, { optional: true });
    readonly service = inject(DropdownMenuService);
    readonly el = inject(ElementRef);
    /** Extra classes merged onto the popup panel, after the alignment classes so they can override them. */
    class = input('');
    /**
     * Which edge of the panel lines up with the trigger — `start`/`end` flip
     * with text direction, `center` does not. Pure CSS anchoring with no
     * collision detection, so an `end`-aligned menu near the viewport edge can
     * still overflow.
     */
    align = input<'start' | 'center' | 'end'>('start');

    classes = computed(() => {
        const alignClasses = {
            start: 'ltr:left-0 rtl:right-0',
            center: 'left-1/2 -translate-x-1/2',
            end: 'ltr:right-0 rtl:left-0',
        };
        return cn(
            'absolute top-full z-50 mt-1 min-w-[8rem] max-w-[calc(100vw-2rem)] rounded-md border bg-popover p-1 text-popover-foreground shadow-md',
            alignClasses[this.align()],
            this.class()
        );
    });

    constructor() {
        const unbind = bindMenuKeys(this.el.nativeElement, () => this.closeForTab());
        inject(DestroyRef).onDestroy(unbind);

        effect(() => {
            if (this.menu?.open()) {
                setTimeout(() => {
                    this.focusFirstItem();
                });
            }
        });
    }

    /**
     * Moves focus to the first enabled item. Called automatically one tick
     * after the menu opens; call it manually only after changing the items
     * while open.
     */
    focusFirstItem(): void {
        this.getFocusableItems()[0]?.focus();
    }

    /**
     * Arrows move focus with wraparound. Home, End and type-to-find come from
     * `lib/menu-keys`, as does Tab, which closes the menu and moves on from the
     * trigger. Escape is the overlay stack's (it closes the menu and returns
     * focus to the trigger).
     */
    onKeydown(event: KeyboardEvent): void {
        if (event.key === 'ArrowDown') {
            event.preventDefault();
            this.focusNextItem(event.target as HTMLElement);
        } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            this.focusPrevItem(event.target as HTMLElement);
        }
    }

    /** Focus goes to the trigger first, so the browser's Tab continues from there. */
    private closeForTab(): void {
        this.service.focusTrigger();
        this.menu?.hide();
    }

    /**
     * Focuses the item after `currentItem`, wrapping to the first. Passing an
     * element that is not in {@link getFocusableItems} focuses the first item.
     */
    focusNextItem(currentItem: HTMLElement): void {
        const items = this.getFocusableItems();
        const index = items.indexOf(currentItem);
        const nextIndex = (index + 1) % items.length;
        items[nextIndex]?.focus();
    }

    /**
     * Focuses the item before `currentItem`, wrapping to the last. Passing an
     * element that is not in {@link getFocusableItems} focuses the last item.
     */
    focusPrevItem(currentItem: HTMLElement): void {
        const items = this.getFocusableItems();
        const index = items.indexOf(currentItem);
        // An element outside the ring (the panel itself) has index -1: step back from it to the last item, as the context-menu root does.
        const prevIndex = index <= 0 ? items.length - 1 : index - 1;
        items[prevIndex]?.focus();
    }

    /**
     * The menu's focus ring in DOM order: every `role="menuitem"` without
     * `data-disabled` that belongs to this panel directly. Queried live, and
     * scoped — items inside an open submenu belong to that submenu's own
     * `role="menu"` and stay out of the root ring.
     */
    getFocusableItems(): HTMLElement[] {
        const content = (this.el.nativeElement as HTMLElement).querySelector<HTMLElement>('[data-slot="dropdown-content"]');
        return content ? ownMenuItems(content) : [];
    }
}
