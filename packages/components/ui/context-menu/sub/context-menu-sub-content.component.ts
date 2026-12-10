import {
    Component,
    ChangeDetectionStrategy,
    input,
    computed,
    signal,
    inject,
    ElementRef,
    OnDestroy,
    ViewChild,
    effect,
    untracked,
    TemplateRef,
    ViewContainerRef,
    EmbeddedViewRef,
} from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { cn } from '../../../lib/utils';
import { watchPanel } from '../context-menu-panel.utils';
import { inheritThemeTokens } from '../../../lib/theme-presets';
import { CONTEXT_MENU } from '../context-menu.component';
import { CONTEXT_MENU_SUB, type ContextMenuSubComponent } from './context-menu-sub.component';

type PanelSize = Pick<DOMRect, 'width' | 'height'>;

@Component({
    selector: 'ui-context-menu-sub-content',
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
    <ng-template #subContentTemplate>
      <div
        #subContentEl
        [class]="classes()"
        [style.position]="'fixed'"
        [style.left.px]="portalPosition().x"
        [style.top.px]="portalPosition().y"
        [style.z-index]="10000"
        role="menu"
        tabindex="-1"
        [attr.data-slot]="'context-menu-sub-content'"
        (mouseenter)="sub.enter()"
        (mouseleave)="sub.leaveFlyout()"
        (keydown)="onKeydown($event)"
      >
        <ng-content />
      </div>
    </ng-template>
  `,
    host: { class: 'contents' },
})
export class ContextMenuSubContentComponent implements OnDestroy {
    /**
     * Extra classes for the flyout panel, merged after the defaults. Like the
     * root content it scrolls when taller than the viewport and is portalled to
     * `document.body` (`position: fixed`, `z-index: 10000` so it stacks above
     * the root menu), positioned 4px to the inline-end of its trigger —
     * flipping to the other side, then clamping 8px inside the viewport, when it
     * would overflow. Overriding `position`/`left`/`top` fights that logic.
     */
    class = input('');
    readonly sub = inject(CONTEXT_MENU_SUB) as ContextMenuSubComponent;
    private readonly contextMenu = inject(CONTEXT_MENU, { optional: true });
    private readonly document = inject(DOCUMENT);
    private readonly viewContainerRef = inject(ViewContainerRef);
    readonly el = inject(ElementRef);

    @ViewChild('subContentTemplate', { static: true }) subContentTemplate!: TemplateRef<unknown>;
    @ViewChild('subContentEl') subContentEl?: ElementRef<HTMLElement>;

    private embeddedViewRef: EmbeddedViewRef<unknown> | null = null;
    private portalHost: HTMLElement | null = null;
    private unwatchPanel: (() => void) | null = null;
    portalPosition = signal({ x: 0, y: 0 });

    constructor() {
        this.sub.registerContent(this);
        // Only `isOpen` may re-run this. Placing writes a signal the flyout's template reads: tracked here, an open
        // flyout would place itself again every other frame.
        effect(() => {
            if (this.sub.isOpen()) {
                untracked(() => this.openPortal());
            } else {
                untracked(() => this.hidePortal());
            }
        });
    }

    private openPortal(): void {
        this.showPortal();
        // Placed before it can be painted: a flyout that moves frames later can be tapped where it no longer is.
        this.calculatePosition();
        this.ignorePointerUnderFinger();
        // Again once the root panel it hangs off has settled.
        requestAnimationFrame(() => {
            requestAnimationFrame(() => {
                this.calculatePosition();
            });
        });
    }

    private showPortal(): void {
        if (this.embeddedViewRef) return;

        this.portalHost = this.document.createElement('div');
        this.portalHost.dataset['contextMenuSubPortal'] = 'true';
        this.document.body.appendChild(this.portalHost);
        const origin: HTMLElement = this.viewContainerRef.element.nativeElement;
        inheritThemeTokens(origin, this.portalHost);
        // Portalled to <body>, the panel would take the page's direction; it must lay out in the one its host resolves to.
        this.portalHost.dir = getComputedStyle(origin).direction;
        this.embeddedViewRef = this.viewContainerRef.createEmbeddedView(this.subContentTemplate);
        this.embeddedViewRef.detectChanges();

        this.embeddedViewRef.rootNodes.forEach((node: Node) => {
            this.portalHost?.appendChild(node);
        });
        this.watch();
    }

    /**
     * A tap's `mouseenter` opens the flyout, and the browser hit-tests again for the click that follows: a flyout
     * placed over the finger, as on a narrow screen, would run the entry under it. Only a flyout over the finger
     * needs the frame. Beside it, the frame is a window in which a tap aimed at the flyout falls through to the page,
     * and a tap on the page closes the menu.
     */
    private ignorePointerUnderFinger(): void {
        const finger = this.sub.pointerAtOpen();
        const panel = this.panel();
        if (!finger || !panel) return;
        // Where it was placed and its layout size: the bounding rect of a panel still in its scaling enter animation is
        // smaller than the box it ends in.
        const { x: left, y: top } = this.portalPosition();
        const overFinger = finger.x >= left && finger.x <= left + panel.offsetWidth
            && finger.y >= top && finger.y <= top + panel.offsetHeight;
        if (!overFinger) return;
        panel.style.pointerEvents = 'none';
        requestAnimationFrame(() => panel.style.removeProperty('pointer-events'));
    }

    private watch(): void {
        const panel = this.panel();
        if (!panel) return;
        // Its own sub-triggers move with it.
        this.unwatchPanel = watchPanel(panel, () => this.calculatePosition(), () => this.contextMenu?.followFlyouts());
    }

    private hidePortal(): void {
        this.unwatchPanel?.();
        this.unwatchPanel = null;
        if (this.embeddedViewRef) {
            this.embeddedViewRef.destroy();
            this.embeddedViewRef = null;
        }
        if (this.portalHost) {
            this.portalHost.remove();
            this.portalHost = null;
        }
    }

    private resolveX(triggerRect: DOMRect, size: PanelSize, viewportWidth: number, rtl: boolean): number {
        let x: number;
        if (rtl) {
            x = triggerRect.left - size.width - 4;
            if (x < 8) {
                x = triggerRect.right + 4;
            }
        } else {
            x = triggerRect.right + 4;
            if (x + size.width > viewportWidth - 8) {
                x = triggerRect.left - size.width - 4;
            }
        }
        if (x < 8) x = 8;
        if (x + size.width > viewportWidth - 8) {
            x = viewportWidth - size.width - 8;
        }
        return x;
    }

    private resolveY(triggerRect: DOMRect, size: PanelSize, viewportHeight: number): number {
        let y = triggerRect.top;
        if (y + size.height > viewportHeight - 8) {
            y = viewportHeight - size.height - 8;
        }
        if (y < 8) y = 8;
        return y;
    }

    private panel(): HTMLElement | null {
        return this.portalHost?.querySelector<HTMLElement>('[data-slot="context-menu-sub-content"]') ?? null;
    }

    /**
     * Places the open flyout beside its trigger. A no-op while the portal is
     * unmounted, or while the trigger is off the page, which leaves the flyout
     * where it is: a sub that cannot inject the one it is shown in (stamped from
     * a template declared elsewhere, without its {@link ContextMenuSubComponent.injector})
     * stays open when that one closes.
     */
    calculatePosition(): void {
        const triggerEl = this.sub.getTriggerElement();
        const content = this.panel();
        if (!triggerEl?.isConnected || !content) return;

        const triggerRect = triggerEl.getBoundingClientRect();
        // The layout size: a bounding rect would include a scaling enter animation.
        const size = { width: content.offsetWidth, height: content.offsetHeight };
        const viewportWidth = this.document.defaultView?.innerWidth ?? 0;
        const viewportHeight = this.document.defaultView?.innerHeight ?? 0;
        const rtl = this.contextMenu?.isRtl() ?? false;

        const x = this.resolveX(triggerRect, size, viewportWidth, rtl);
        const y = this.resolveY(triggerRect, size, viewportHeight);

        this.portalPosition.set({ x, y });
        // The signal write alone never re-renders this relocated view: the flyout stayed at 0,0.
        this.embeddedViewRef?.detectChanges();
    }

    ngOnDestroy(): void {
        this.hidePortal();
    }

    classes = computed(() => cn(
        // `w-max`: shrink-to-fit would size the flyout by the room beside it, so its width would depend on where it is.
        'w-max min-w-[8rem] max-w-[calc(100vw-16px)] max-h-[calc(100dvh-16px)] overflow-auto overscroll-contain rounded-md border bg-popover p-1 text-popover-foreground shadow-md',
        'animate-in fade-in-0 zoom-in-95',
        this.class()
    ));

    /** Whether the focused element is in this flyout. */
    holdsFocus(): boolean {
        return this.panel()?.contains(this.document.activeElement) ?? false;
    }

    /**
     * Moves focus to the first enabled entry of the open flyout — called by
     * {@link ContextMenuSubComponent.focusContent} one tick after the sub opens
     * from the keyboard. A no-op while the portal is unmounted. Only elements
     * matching `[role="menuitem"]:not([data-disabled])` qualify: plain
     * `<ui-context-menu-item>`s and nested `<ui-context-menu-sub-trigger>`s.
     */
    focusFirst(): void {
        if (!this.portalHost) return;
        const items = Array.from(this.portalHost.querySelectorAll<HTMLElement>('[role="menuitem"]:not([data-disabled])'));
        items[0]?.focus();
    }

    /**
     * Keyboard handling for the open flyout. ArrowDown/ArrowUp walk the
     * enabled entries with wrap-around ({@link focusNextItem} /
     * {@link focusPrevItem}); Home and End jump to the ends; Tab closes the
     * whole menu, returning focus to where it was before it opened; the
     * closing key is direction-aware — ArrowLeft in
     * LTR, ArrowRight in RTL — and Escape always closes; all three close the
     * flyout and return focus to its trigger. Every key event is stopped from
     * propagating, so the document-level Escape listener on the root menu never
     * sees it: Escape inside a sub closes only that sub, leaving the root menu
     * open. Keys other than these bubble no further but are not
     * `preventDefault`ed.
     */
    onKeydown(event: KeyboardEvent): void {
        event.stopPropagation();
        if (event.ctrlKey || event.altKey || event.metaKey) return;
        const closeKey = this.contextMenu?.isRtl() ? 'ArrowRight' : 'ArrowLeft';
        const item = event.target as HTMLElement;
        const actions: Record<string, () => void> = {
            [closeKey]: () => this.closeToTrigger(),
            Escape: () => this.closeToTrigger(),
            ArrowDown: () => this.focusNextItem(item),
            ArrowUp: () => this.focusPrevItem(item),
            Home: () => this.focusEdgeItem(item, 'first'),
            End: () => this.focusEdgeItem(item, 'last'),
            Tab: () => this.contextMenu?.close(),
        };

        if (!Object.hasOwn(actions, event.key)) return;
        event.preventDefault();
        actions[event.key]();
    }

    private closeToTrigger(): void {
        this.sub.leave();
        this.sub.focusTrigger();
    }

    /**
     * Focuses the entry after `currentItem` within the same `[role="menu"]`
     * container, wrapping from the last back to the first. Disabled entries
     * (`[data-disabled]`) are excluded from the ring, not merely skipped over.
     * If `currentItem` is not itself in the ring (index `-1`) the walk starts
     * at the first entry. Counterpart of {@link focusPrevItem}.
     */
    focusNextItem(currentItem: HTMLElement): void {
        const div = currentItem.closest<HTMLElement>('[role="menu"]') ?? currentItem;
        const items = Array.from(div.querySelectorAll<HTMLElement>('[role="menuitem"]:not([data-disabled])'));
        const index = items.indexOf(currentItem);
        const nextIndex = (index + 1) % items.length;
        items[nextIndex]?.focus();
    }

    /**
     * Focuses the entry before `currentItem` within the same `[role="menu"]`
     * container, wrapping from the first around to the last. Disabled entries
     * (`[data-disabled]`) are excluded from the ring; an element that is not in
     * the ring (index `-1`, the panel itself) lands on the last entry. Counterpart of
     * {@link focusNextItem}.
     */
    focusPrevItem(currentItem: HTMLElement): void {
        const div = currentItem.closest<HTMLElement>('[role="menu"]') ?? currentItem;
        const items = Array.from(div.querySelectorAll<HTMLElement>('[role="menuitem"]:not([data-disabled])'));
        const index = items.indexOf(currentItem);
        // An element outside the ring (the panel itself) has index -1: step back from it to the last item, as the context-menu root does.
        const prevIndex = index <= 0 ? items.length - 1 : index - 1;
        items[prevIndex]?.focus();
    }

    /** Home / End: focuses the first or last enabled entry of the flyout `currentItem` is in. */
    private focusEdgeItem(currentItem: HTMLElement, edge: 'first' | 'last'): void {
        const div = currentItem.closest<HTMLElement>('[role="menu"]') ?? currentItem;
        const items = Array.from(div.querySelectorAll<HTMLElement>('[role="menuitem"]:not([data-disabled])'));
        (edge === 'first' ? items[0] : items.at(-1))?.focus();
    }
}
