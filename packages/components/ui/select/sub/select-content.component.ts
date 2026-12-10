import {
    AfterViewInit,
    ChangeDetectionStrategy,
    Component,
    computed,
    effect,
    ElementRef,
    inject,
    input,
    signal,
    ViewChild,
} from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { cn, getClippingRect } from '../../../lib/utils';
import { jumpIndex } from '../../../lib/typeahead';
import { isSelectItemDisabled, SELECT, revealSelectOption, selectItemText } from '../select.component';

@Component({
    selector: 'ui-select-content',
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
    @if (select?.open()) {
      <div
        #contentEl
        [class]="classes()"
        [style]="positionStyles()"
        role="listbox"
        tabindex="-1"
        [attr.id]="select?.listId"
        [attr.data-slot]="'select-content'"
        [attr.data-position]="position()"
        (keydown)="onKeydown($event)">
        <ng-content />
      </div>
    }
  `,
    host: { class: 'contents' },
})
export class SelectContentComponent implements AfterViewInit {
    readonly select = inject(SELECT, { optional: true });
    private readonly document = inject(DOCUMENT);

    /** Extra classes merged onto the popup panel, after the positioning classes so they can override them. */
    class = input('');
    /**
     * Fallback anchoring strategy, used only when there is no parent
     * `<ui-select>` — the parent's own `position` input wins. `item-aligned`
     * overlays the popup so the selected row sits on the trigger, `popper`
     * drops it beside the trigger; item-aligned silently degrades to popper
     * when it would clip the scroll boundary.
     */
    position = input<'popper' | 'item-aligned'>('item-aligned');
    /**
     * Preferred popper side. Only a preference: the side flips when the
     * opposite one has more room for the content, so a popup can still open
     * downward with `side="top"`. Ignored while positioning stays item-aligned.
     */
    side = input<'top' | 'bottom'>('bottom');

    @ViewChild('contentEl') contentEl?: ElementRef<HTMLElement>;

    private readonly offsetY = signal(0);
    private readonly effectivePosition = signal<'popper' | 'item-aligned'>('item-aligned');
    private readonly effectiveSide = signal<'top' | 'bottom'>('bottom');
    private previousActiveElement: HTMLElement | null = null;

    constructor() {
        effect(() => {
            if (this.select?.open()) {
                this.previousActiveElement = this.document.activeElement as HTMLElement;

                setTimeout(() => {
                    this.calculatePosition();
                    this.focusContent();
                }, 0);
            } else {
                this.restorePreviousFocus();
                this.effectivePosition.set(this.select?.position() ?? this.position());
                this.effectiveSide.set(this.side());
            }
        });
    }

    /**
     * Gives focus back to where it was before the popup opened, but only focus that closing the
     * popup would lose: after a click or Tab onto another control it stays there.
     */
    private restorePreviousFocus(): void {
        const previous = this.previousActiveElement;
        this.previousActiveElement = null;
        if (!previous || !this.document.body.contains(previous)) return;

        const active = this.document.activeElement;
        const lost = !active || active === this.document.body || !!this.contentEl?.nativeElement.contains(active);
        // A click on plain page text leaves focus on the body too: do not scroll back for it.
        if (lost) previous.focus({ preventScroll: true });
    }

    ngAfterViewInit(): void {
        if (this.select?.open()) {
            this.calculatePosition();
            this.focusContent();
        }
    }

    private calculatePosition(): void {
        const requestedPos = this.select?.position() ?? this.position();
        const contentEl = this.contentEl?.nativeElement;

        if (requestedPos === 'item-aligned' && contentEl) {
            const selectedOffset = this.select?.getSelectedItemOffset() ?? 0;
            const triggerEl = this.select?.getTriggerElement();

            if (triggerEl) {
                const triggerRect = triggerEl.getBoundingClientRect();
                const contentHeight = contentEl.scrollHeight;
                const boundary = getClippingRect(contentEl);
                const viewportPadding = 8;

                const proposedTop = triggerRect.top - selectedOffset - 4;
                const proposedBottom = proposedTop + contentHeight;

                const wouldOverflowTop = proposedTop < boundary.top + viewportPadding;
                const wouldOverflowBottom = proposedBottom > boundary.bottom - viewportPadding;

                if (wouldOverflowTop || wouldOverflowBottom) {
                    this.effectivePosition.set('popper');
                    this.offsetY.set(0);
                    this.resolvePopperSide(triggerRect, contentHeight, boundary, viewportPadding);
                } else {
                    this.effectivePosition.set('item-aligned');
                    this.offsetY.set(-(selectedOffset + 4));
                    this.effectiveSide.set('bottom');
                }
            } else {
                this.effectivePosition.set('item-aligned');
                this.offsetY.set(-(selectedOffset + 4));
                this.effectiveSide.set('bottom');
            }
        } else {
            this.effectivePosition.set('popper');
            this.offsetY.set(0);
            const triggerEl = this.select?.getTriggerElement();
            if (contentEl && triggerEl) {
                const triggerRect = triggerEl.getBoundingClientRect();
                const contentHeight = contentEl.scrollHeight;
                const boundary = getClippingRect(contentEl);
                this.resolvePopperSide(triggerRect, contentHeight, boundary, 8);
            } else {
                this.effectiveSide.set(this.side());
            }
        }
    }

    private resolvePopperSide(
        triggerRect: DOMRect,
        contentHeight: number,
        boundary: DOMRect,
        padding: number,
    ): void {
        const preferredSide = this.side();
        const spaceBelow = boundary.bottom - triggerRect.bottom - padding;
        const spaceAbove = triggerRect.top - boundary.top - padding;

        if (preferredSide === 'top') {
            this.effectiveSide.set(contentHeight <= spaceAbove || spaceAbove >= spaceBelow ? 'top' : 'bottom');
        } else {
            this.effectiveSide.set(contentHeight <= spaceBelow || spaceBelow >= spaceAbove ? 'bottom' : 'top');
        }
    }

    private focusContent(): void {
        if (!this.contentEl?.nativeElement) return;

        const content = this.contentEl.nativeElement;
        const selectedItem = content.querySelector<HTMLElement>('[data-state="checked"]');

        if (selectedItem) {
            selectedItem.focus({ preventScroll: true });
            revealSelectOption(content, selectedItem);
        } else {
            content.focus({ preventScroll: true });
        }
    }

    /**
     * Roving-focus key handler over the projected `<ui-select-item>` elements:
     * arrows move focus and wrap around the ends, Home/End/PageUp/PageDown jump,
     * typing focuses the item whose text starts with it, Enter/Space click the
     * focused item (Space is part of the search while one is under way), Tab
     * closes and returns focus to the trigger. Items marked `data-disabled` are excluded from the ring.
     */
    onKeydown(event: KeyboardEvent): void {
        if (!this.contentEl?.nativeElement) return;

        if (event.key === 'Tab') {
            // The panel unmounts on close, so the Tab must not start from an item about to
            // disappear. Focus goes to the trigger first and the default Tab then walks on from it:
            // one press leaves the select, and nothing is committed (only Enter/Space select, as in data-driven mode).
            this.select?.getTriggerElement()?.focus();
            this.select?.close();
            return;
        }

        const rows = Array.from(this.contentEl.nativeElement.querySelectorAll<HTMLElement>('[data-slot="select-item"]'));
        const items = rows.filter(row => !isSelectItemDisabled(row));

        if (!items.length || this.focusByKey(event, rows)) return;
        this.walkItems(event, items);
    }

    /** Arrows wrap around the enabled items; Enter and Space click the focused one. */
    private walkItems(event: KeyboardEvent, items: readonly HTMLElement[]): void {
        const currentFocus = this.document.activeElement as HTMLElement;
        const currentIndex = items.indexOf(currentFocus);

        if (event.key === 'ArrowDown') {
            event.preventDefault();
            const nextIndex = (currentIndex + 1) % items.length;
            items[nextIndex]?.focus();
        } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            // Nothing focused (-1) must not step to -2, which wraps to the second-to-last item.
            const prevIndex = (Math.max(currentIndex, 0) - 1 + items.length) % items.length;
            items[prevIndex]?.focus();
        } else if (event.key === 'Enter' || event.key === ' ') {
            if (currentIndex >= 0) {
                items[currentIndex].click();
                event.preventDefault();
            }
        }
    }

    /** Typing, Home, End, PageUp and PageDown focus an item; `true` when the key was one of them. */
    private focusByKey(event: KeyboardEvent, rows: readonly HTMLElement[]): boolean {
        const current = rows.indexOf(this.document.activeElement as HTMLElement);
        const isEnabled = (i: number): boolean => !isSelectItemDisabled(rows[i]);
        const target = this.select?.typeahead.handle(event, rows.map(selectItemText), current, isEnabled)
            ?? jumpIndex(event.key, current, rows.length, isEnabled);
        if (target === null) return false;
        event.preventDefault();
        if (target >= 0) rows[target].focus();
        return true;
    }

    positionStyles = computed(() => {
        const pos = this.effectivePosition();
        if (pos === 'item-aligned') {
            const offset = this.offsetY();
            return `top: ${offset}px; margin-top: 0;`;
        }
        return '';
    });

    classes = computed(() => {
        const pos = this.effectivePosition();
        const isItemAligned = pos === 'item-aligned';
        const side = this.effectiveSide();

        const popperSideClass = side === 'top' ? 'bottom-full mb-1' : 'top-full mt-1';

        return cn(
            'absolute z-50 max-h-96 min-w-[8rem] w-full max-w-[calc(100vw-2rem)] overflow-y-auto rounded-md border bg-popover p-1 text-popover-foreground shadow-md',
            'animate-in fade-in-0 zoom-in-95',
            isItemAligned ? 'top-0' : popperSideClass,
            'ltr:left-0 rtl:right-0',
            this.class()
        );
    });
}
