import {
  Component,
  ChangeDetectionStrategy,
  input,
  computed,
  DestroyRef,
  inject,
  ElementRef,
} from '@angular/core';
import { cn } from '../../../lib/utils';
import { bindMenuKeys, ownMenuItems } from '../../../lib/menu-keys';
import { bindOverlayLayer } from '../../../lib/overlay-stack.service';
import { MenubarService } from '../menubar.component';
import { MENUBAR_MENU, type MenubarMenuComponent } from './menubar-menu.component';

@Component({
  selector: 'ui-menubar-content',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (menu.isOpen()) {
      <div
        [class]="classes()"
        [attr.data-slot]="'menubar-content'"
        [attr.data-menubar-content]="menu.id"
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
export class MenubarContentComponent {
  /**
   * Extra classes for the dropdown panel. The panel is absolutely positioned
   * under the trigger and edge-aligned per direction (`ltr:left-0 rtl:right-0`)
   * with `min-w-[12rem] max-w-[calc(100vw-2rem)]` — override the width here,
   * and the alignment classes if you need it flipped.
   */
  class = input('');
  readonly menu = inject<MenubarMenuComponent>(MENUBAR_MENU);
  readonly service = inject(MenubarService);
  readonly el = inject(ElementRef);

  constructor() {
    // Non-modal layer while this menu is the open one; the stack gives Escape to the innermost layer.
    bindOverlayLayer(() => this.menu.isOpen(), { modal: false, dismiss: () => this.menu.closeAndFocusTrigger() });
    // Tab closes the menu and moves on from its trigger.
    const unbind = bindMenuKeys(this.el.nativeElement, () => this.menu.closeAndFocusTrigger());
    inject(DestroyRef).onDestroy(unbind);
  }

  classes = computed(() => cn(
    'absolute top-full z-50 mt-1 min-w-[12rem] max-w-[calc(100vw-2rem)] rounded-md border bg-popover p-1 text-popover-foreground shadow-md',
    'animate-in fade-in-0 zoom-in-95',
    'ltr:left-0 rtl:right-0',
    this.class()
  ));

  /**
   * Keyboard map for an open menu: ArrowDown/ArrowUp move through the items
   * ({@link focusNextItem} / {@link focusPrevItem}, wrapping at both ends),
   * Escape is the overlay stack's (it closes the menu and returns
   * focus to its trigger), and ArrowLeft/ArrowRight step to the adjacent menu in the bar (mirrored under
   * RTL) which opens it in place. Home, End, type-to-find and Tab come from
   * `lib/menu-keys`: Tab closes the menu rather than walking controls inside it,
   * and a printable key pressed on an item is the search's, so it does not reach
   * a `(keydown)` handler on that item.
   */
  onKeydown(event: KeyboardEvent): void {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      this.focusNextItem(event.target as HTMLElement);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      this.focusPrevItem(event.target as HTMLElement);
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      this.handleArrowNav(event.key);
    }
  }

  private handleArrowNav(key: 'ArrowLeft' | 'ArrowRight'): void {
    const trigger = this.service.menus.get(this.menu.id)?.trigger;
    if (key === 'ArrowLeft') {
      if (this.service.isRtl()) {
        trigger?.focusNextTrigger();
      } else {
        trigger?.focusPrevTrigger();
      }
    } else if (this.service.isRtl()) {
      trigger?.focusPrevTrigger();
    } else {
      trigger?.focusNextTrigger();
    }
  }

  /**
   * Moves focus to the item after `currentItem`, wrapping from the last back to
   * the first. Disabled items are skipped — see {@link getFocusableItems}. If
   * `currentItem` is not itself a focusable item the search starts at index -1,
   * so focus lands on the first item.
   */
  focusNextItem(currentItem: HTMLElement): void {
    const items = this.getFocusableItems();
    const index = items.indexOf(currentItem);
    const nextIndex = (index + 1) % items.length;
    items[nextIndex]?.focus();
  }

  /**
   * Mirror of {@link focusNextItem} — moves focus to the previous item, wrapping
   * from the first around to the last.
   */
  focusPrevItem(currentItem: HTMLElement): void {
    const items = this.getFocusableItems();
    const index = items.indexOf(currentItem);
    // An element outside the ring (the panel itself) has index -1: step back from it to the last item, as the context-menu root does.
    const prevIndex = index <= 0 ? items.length - 1 : index - 1;
    items[prevIndex]?.focus();
  }

  /**
   * The arrow-key ring for this menu: every `[role="menuitem"]` inside the open
   * panel that does not carry `data-disabled`, so a disabled `ui-menubar-item`
   * is genuinely removed from keyboard navigation rather than just dimmed. The
   * lookup is a document-wide query keyed on the menu's generated id. Items of
   * an open `ui-menubar-sub-content` belong to that submenu and stay out.
   */
  getFocusableItems(): HTMLElement[] {
    const contentDiv = document.querySelector<HTMLElement>(`[data-menubar-content="${this.menu.id}"]`);
    return contentDiv ? ownMenuItems(contentDiv) : [];
  }
}
