import {
    Component,
    ChangeDetectionStrategy,
    signal,
    InjectionToken,
    forwardRef,
    OnDestroy,
    computed,
    input,
    inject,
    effect,
    untracked,
    Injector,
} from '@angular/core';
import type { ContextMenuSubTriggerComponent } from './context-menu-sub-trigger.component';
import type { ContextMenuSubContentComponent } from './context-menu-sub-content.component';
import { cn } from '../../../lib/utils';
import { CONTEXT_MENU } from '../context-menu.component';

export const CONTEXT_MENU_SUB = new InjectionToken<ContextMenuSubComponent>('CONTEXT_MENU_SUB');

@Component({
    selector: 'ui-context-menu-sub',
    changeDetection: ChangeDetectionStrategy.OnPush,
    providers: [{ provide: CONTEXT_MENU_SUB, useExisting: forwardRef(() => ContextMenuSubComponent) }],
    template: `<ng-content />`,
    host: {
        '[class]': 'classes()',
        '[attr.data-slot]': '"context-menu-sub"',
    },
})
export class ContextMenuSubComponent implements OnDestroy {
    /** Extra classes merged onto the element this component renders, after its built-in styling. */
    readonly class = input('');
    readonly classes = computed(() => cn('relative block w-full', this.class()));

    isOpen = signal(false);
    /** This sub-menu's injector, for content stamped from a template declared outside it. */
    readonly injector = inject(Injector);
    private timeoutId: ReturnType<typeof setTimeout> | undefined;
    private readonly contextMenu = inject(CONTEXT_MENU, { optional: true });
    private readonly parent = inject<ContextMenuSubComponent>(CONTEXT_MENU_SUB, { optional: true, skipSelf: true });
    private readonly unregister: (() => void) | undefined;

    constructor() {
        this.unregister = this.contextMenu?.registerFlyout(this);
        // The flyout is portalled to <body>, so closing the root menu (an item
        // click, Escape, an outside click) does not tear it down with the root.
        effect(() => {
            if (this.contextMenu && !this.contextMenu.open()) {
                untracked(() => this.dismiss());
            }
        });
    }

    /** Cancels a close still pending from {@link leave}, so a sub destroyed inside the grace period leaves no timer behind. */
    ngOnDestroy(): void {
        this.unregister?.();
        clearTimeout(this.timeoutId);
    }

    /** Closes the flyout at once, dropping any pending close. {@link leave} is the version with a grace period. */
    dismiss(): void {
        clearTimeout(this.timeoutId);
        this.isOpen.set(false);
    }

    /**
     * Places the open flyout beside its trigger again, after the panel the
     * trigger is in has moved or scrolled; closes it once the trigger has
     * scrolled out of view.
     */
    follow(): void {
        if (!this.isOpen()) return;
        const gone = this.scrolledAway();
        if (!gone) {
            this.content?.calculatePosition();
            return;
        }
        // Focus would go with the flyout: leave it on the row of the menu that is still there, for the arrow keys.
        if (this.content?.holdsFocus()) gone.getTriggerElement()?.focus({ preventScroll: true });
        this.dismiss();
    }

    /**
     * The outermost sub, of this one and those it is nested in, whose trigger is entirely outside its panel, or
     * outside a scroll area within the panel.
     */
    private scrolledAway(): ContextMenuSubComponent | null {
        const outer = this.parent?.scrolledAway();
        if (outer) return outer;
        const trigger = this.getTriggerElement();
        const panel = trigger?.closest('[role="menu"]');
        if (!trigger || !panel) return null;
        const row = trigger.getBoundingClientRect();
        const hides = (box: Element): boolean => {
            const view = box.getBoundingClientRect();
            return row.bottom < view.top || row.top > view.bottom;
        };
        for (let box = trigger.parentElement; box && box !== panel; box = box.parentElement) {
            // Only a box that clips hides its content; a `display: contents` host has no box at all.
            const { overflowY } = getComputedStyle(box);
            if (overflowY && overflowY !== 'visible' && hides(box)) return this;
        }
        return hides(panel) ? this : null;
    }

    private trigger: ContextMenuSubTriggerComponent | null = null;
    private content: ContextMenuSubContentComponent | null = null;

    /** Called by a projected `<ui-context-menu-sub-trigger>` from its constructor; the last one to register wins, so nest exactly one per sub. */
    registerTrigger(t: ContextMenuSubTriggerComponent): void { this.trigger = t; }
    /** Called by a projected `<ui-context-menu-sub-content>` from its constructor; the last one to register wins, so nest exactly one per sub. */
    registerContent(c: ContextMenuSubContentComponent): void { this.content = c; }

    /**
     * The registered trigger's inner row element, used by the content to
     * anchor its flyout. `null` before the trigger's view initialises or when
     * no trigger is projected — the content then skips positioning and stays
     * at its last coordinates.
     */
    getTriggerElement(): HTMLElement | null {
        return this.trigger?.triggerEl?.nativeElement ?? null;
    }

    /**
     * Opens the flyout immediately and cancels any pending close from
     * {@link leave} — which is what lets the pointer travel from the trigger
     * to the flyout without it vanishing, since both call this on
     * `mouseenter`. Idempotent while already open.
     */
    enter(): void {
        clearTimeout(this.timeoutId);
        this.isOpen.set(true);
    }

    /**
     * Schedules the flyout to close after a 100ms grace period, so a pointer
     * moving off the trigger and onto the flyout (or back) can cancel it via
     * {@link enter}. Keyboard closes go through the same method and therefore
     * also wait out the delay. Destroying the component cancels a pending
     * timer.
     */
    leave(): void {
        // One pending close at a time: `enter` and `dismiss` can only cancel the one they know of.
        clearTimeout(this.timeoutId);
        this.timeoutId = setTimeout(() => {
            this.isOpen.set(false);
        }, 100);
    }

    /**
     * Returns focus to the branch trigger on the next macrotask, after the
     * flyout portal has been torn down — focusing synchronously would be
     * undone by the removal of the currently focused element. No-op if no
     * trigger has registered.
     */
    focusTrigger(): void {
        setTimeout(() => {
            this.trigger?.focus();
        }, 0);
    }

    /**
     * Moves focus into the flyout on the next macrotask, giving the portal
     * time to mount after {@link enter}. Delegates to
     * {@link ContextMenuSubContentComponent.focusFirst}, so it lands on the
     * first entry that matches `[role="menuitem"]:not([data-disabled])`.
     */
    focusContent(): void {
        // A focused trigger may have been scrolled out of its panel since; its flyout is placed beside it.
        this.getTriggerElement()?.scrollIntoView?.({ block: 'nearest' });
        setTimeout(() => {
            this.content?.focusFirst();
        }, 0);
    }
}
