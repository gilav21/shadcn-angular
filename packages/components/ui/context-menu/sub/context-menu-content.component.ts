import {
    Component,
    ChangeDetectionStrategy,
    input,
    computed,
    signal,
    inject,
    NgZone,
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
import { isImeKey } from '../../../lib/ime';
import { bindMenuKeys } from '../../../lib/menu-keys';
import { CONTEXT_MENU } from '../context-menu.component';

type RingMove = 'next' | 'prev';

const RING_MOVES: ReadonlyMap<string, RingMove> = new Map<string, RingMove>([
    ['ArrowDown', 'next'],
    ['ArrowUp', 'prev'],
]);

@Component({
    selector: 'ui-context-menu-content',
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
    <ng-template #contentTemplate>
      <div
        #contentEl
        [class]="classes()"
        [style.position]="'fixed'"
        [style.left.px]="adjustedPosition().x"
        [style.top.px]="adjustedPosition().y"
        [style.z-index]="9999"
        [attr.data-state]="contextMenu?.open() ? 'open' : 'closed'"
        [attr.data-slot]="'context-menu-content'"
        role="menu"
        tabindex="-1"
        (keydown)="onKeydown($event)"
      >
        <ng-content />
      </div>
    </ng-template>
  `,
    host: { class: 'contents' },
})
export class ContextMenuContentComponent implements OnDestroy {
    readonly contextMenu = inject(CONTEXT_MENU, { optional: true });
    private readonly document = inject(DOCUMENT);

    /**
     * Extra classes for the floating panel, merged after the defaults
     * (`min-w-[8rem]`, popover colours, `max-w-[calc(100vw-16px)]` /
     * `max-h-[calc(100dvh-16px)]` scroll clamps, enter animation). The panel is
     * portalled to `document.body` with `position: fixed` and `z-index: 9999`,
     * so apart from the theme tokens and the host's resolved `dir`, which are
     * copied onto the portal, it inherits nothing from the host — width,
     * padding and colours must be set here rather than on an ancestor. Avoid
     * overriding `position`/`left`/`top`: they are re-applied from the clamped
     * coordinates on every open.
     */
    class = input('');

    @ViewChild('contentTemplate', { static: true }) contentTemplate!: TemplateRef<unknown>;
    @ViewChild('contentEl') contentEl?: ElementRef<HTMLElement>;

    private readonly viewContainerRef = inject(ViewContainerRef);
    private embeddedViewRef: EmbeddedViewRef<unknown> | null = null;
    private portalHost: HTMLElement | null = null;
    private returnFocusTo: HTMLElement | null = null;
    private unwatchPanel: (() => void) | null = null;
    private readonly zone = inject(NgZone);

    adjustedPosition = signal({ x: 0, y: 0 });

    constructor() {
        // Only `open` and `position` may re-run this. Rendering and placing read the panel's own signals, which
        // placing also writes: tracked here, an open menu would place itself again without end.
        effect(() => {
            if (this.contextMenu?.open()) {
                const position = this.contextMenu.position();
                untracked(() => this.openAt(position));
            } else {
                untracked(() => this.hideContent());
            }
        });
    }

    private openAt({ x, y }: { x: number; y: number }): void {
        this.adjustedPosition.set({ x, y });
        this.showContent();
        this.startAtTop();
        // Placed before it can be painted: a panel that moves frames later can be tapped where it no longer is.
        this.calculatePosition();
        requestAnimationFrame(() => {
            requestAnimationFrame(() => this.focusInitial());
        });
    }

    /** A menu shown again elsewhere is the same panel, still scrolled and focused where it was. */
    private startAtTop(): void {
        const panel = this.panel();
        if (!panel) return;
        panel.scrollTop = 0;
        // An entry left focused out of sight would run on Enter without the user seeing it.
        if (panel.contains(this.activeElement())) (this.ringItems(panel)[0] ?? panel).focus({ preventScroll: true });
    }

    private showContent(): void {
        // Opening again from another focusable target while already open: hand focus back to that one.
        if (!this.focusBelongsToMenu()) this.returnFocusTo = this.activeElement();
        if (this.embeddedViewRef) return;

        this.portalHost = this.document.createElement('div');
        this.portalHost.dataset['contextMenuPortal'] = 'true';
        this.document.body.appendChild(this.portalHost);
        // The listener goes with the portal it is on.
        bindMenuKeys(this.portalHost);
        const origin: HTMLElement = this.viewContainerRef.element.nativeElement;
        inheritThemeTokens(origin, this.portalHost);
        // Portalled to <body>, the panel would take the page's direction; it must lay out in the one its host resolves to.
        this.portalHost.dir = getComputedStyle(origin).direction;
        this.embeddedViewRef = this.viewContainerRef.createEmbeddedView(this.contentTemplate);
        this.embeddedViewRef.detectChanges();

        this.embeddedViewRef.rootNodes.forEach((node: Node) => {
            this.portalHost?.appendChild(node);
        });
        this.watch();
    }

    private watch(): void {
        const panel = this.panel();
        if (!panel) return;
        // Outside Angular: the panel holds consumer content, and one rebuilt on every pass would loop.
        this.unwatchPanel = this.zone.runOutsideAngular(() =>
            watchPanel(panel, () => this.calculatePosition(), () => this.contextMenu?.followFlyouts()),
        );
    }

    /**
     * Closes the portal and hands focus back to where it was before the menu
     * opened. Only when focus is still the menu's own (inside a panel, or lost to
     * `<body>` when the panel's item was clicked away from): a user who moved on
     * to another field keeps it.
     */
    private hideContent(): void {
        const returnTo = this.focusBelongsToMenu() ? this.returnFocusTo : null;
        this.teardown();
        if (returnTo?.isConnected) returnTo.focus({ preventScroll: true });
    }

    private teardown(): void {
        this.returnFocusTo = null;
        this.unwatchPanel?.();
        this.unwatchPanel = null;
        this.embeddedViewRef?.destroy();
        this.embeddedViewRef = null;
        this.portalHost?.remove();
        this.portalHost = null;
    }

    /** Destroying the menu with the page or view it lives in is not the user closing it: focus is not moved. */
    ngOnDestroy(): void {
        this.teardown();
    }

    private activeElement(): HTMLElement | null {
        const active = this.document.activeElement;
        return active instanceof HTMLElement && active !== this.document.body ? active : null;
    }

    private focusBelongsToMenu(): boolean {
        // No focused element (`undefined`) is not outside the menu; only a focused element with no menu ancestor (`null`) is.
        return this.activeElement()?.closest('[data-context-menu-portal], [data-context-menu-sub-portal]') !== null;
    }

    /** The panel's arrow-key ring: its own enabled items, sub-menu triggers included, in DOM order. */
    private ringItems(panel: HTMLElement): HTMLElement[] {
        return Array.from(panel.querySelectorAll<HTMLElement>('[role="menuitem"]:not([data-disabled])'))
            .filter(item => item.closest('[role="menu"]') === panel);
    }

    /** Opening a menu moves focus to its first enabled item, or to the panel when every item is disabled. */
    private focusInitial(): void {
        const panel = this.panel();
        if (!panel) return;
        // This runs two frames after opening. A flyout is portalled outside the panel, so a user who already
        // arrowed into one is inside the menu too; stealing their focus would send their next key to the root.
        const active = this.activeElement();
        if (panel.contains(active) || active?.closest('[data-context-menu-sub-portal]')) return;
        (this.ringItems(panel)[0] ?? panel).focus({ preventScroll: true });
    }

    /**
     * Keyboard map for the open menu: ArrowDown/ArrowUp walk the enabled items
     * with wrap-around, Home/End and type-to-find come from `lib/menu-keys`, Tab closes the menu and
     * returns focus to where it was. Enter, Space and the sub-menu arrows belong
     * to the item that has focus. Escape is the overlay stack's. A printable key
     * pressed on an item is the search's, so it does not reach a `(keydown)`
     * handler on that item.
     */
    onKeydown(event: KeyboardEvent): void {
        if (event.ctrlKey || event.altKey || event.metaKey || isImeKey(event)) return;
        if (event.key === 'Tab') {
            event.preventDefault();
            this.contextMenu?.close();
            return;
        }
        const move = RING_MOVES.get(event.key);
        if (!move) return;
        event.preventDefault();
        this.focusRing(event.currentTarget as HTMLElement, move);
    }

    private focusRing(panel: HTMLElement, move: RingMove): void {
        const items = this.ringItems(panel);
        const current = items.indexOf(this.document.activeElement as HTMLElement);
        const last = items.length - 1;
        const next = current === last ? 0 : current + 1;
        const prev = current <= 0 ? last : current - 1;
        items[move === 'next' ? next : prev]?.focus();
    }

    private panel(): HTMLElement | null {
        return this.portalHost?.querySelector<HTMLElement>('[data-slot="context-menu-content"]') ?? null;
    }

    private calculatePosition(): void {
        const content = this.panel();
        if (!content) return;

        // The layout size: a bounding rect would include a scaling enter animation.
        const { offsetWidth: width, offsetHeight: height } = content;
        const viewportWidth = this.document.defaultView?.innerWidth ?? 0;
        const viewportHeight = this.document.defaultView?.innerHeight ?? 0;
        const pos = this.contextMenu?.position() ?? { x: 0, y: 0 };

        let x = pos.x;
        let y = pos.y;

        if (x + width > viewportWidth) {
            x = viewportWidth - width - 8;
        }
        if (x < 8) {
            x = 8;
        }

        if (y + height > viewportHeight) {
            y = viewportHeight - height - 8;
        }
        if (y < 8) {
            y = 8;
        }

        this.adjustedPosition.set({ x, y });
        // The signal write alone never re-renders this relocated view: the clamp never reached the panel.
        this.embeddedViewRef?.detectChanges();
    }

    classes = computed(() => cn(
        // `w-max`: shrink-to-fit would size the panel by the room beside it, so its width would depend on where it is.
        'w-max min-w-[8rem] outline-none focus-visible:ring-1 focus-visible:ring-ring max-w-[calc(100vw-16px)] max-h-[calc(100dvh-16px)] overflow-auto overscroll-contain rounded-md border bg-popover p-1 text-popover-foreground shadow-md',
        'animate-in fade-in-0 zoom-in-95',
        this.class()
    ));
}
