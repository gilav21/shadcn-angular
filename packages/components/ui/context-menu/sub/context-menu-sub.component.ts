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

/** A position in viewport coordinates, as `clientX` and `clientY` give it. */
export interface PointerPoint {
    x: number;
    y: number;
}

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
    private pointer: PointerPoint | null = null;
    private readonly contextMenu = inject(CONTEXT_MENU, { optional: true });
    private readonly parent = inject<ContextMenuSubComponent>(CONTEXT_MENU_SUB, { optional: true, skipSelf: true });
    private readonly unregister: (() => void) | undefined;
    /** The subs hanging off this one, which add themselves. */
    private readonly nested = new Set<ContextMenuSubComponent>();

    constructor() {
        this.unregister = this.contextMenu?.registerFlyout(this);
        this.parent?.nested.add(this);
        // The flyout is portalled to <body>, so closing the root menu (an item click, Escape, an outside click) or the
        // flyout this one hangs off does not tear it down with them.
        effect(() => {
            if (this.contextMenu?.open() === false || this.parent?.isOpen() === false) {
                untracked(() => this.dismiss());
            }
        });
    }

    /** Cancels a close still pending from {@link leave}, so a sub destroyed inside the grace period leaves no timer behind. */
    ngOnDestroy(): void {
        this.unregister?.();
        this.parent?.nested.delete(this);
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
        this.keepFocus(gone);
        this.dismiss();
    }

    /**
     * Focus would go with a closing flyout, or with those hanging off it: leaves it
     * on the trigger of `closing`, in a menu that stays, for the arrow keys.
     */
    private keepFocus(closing: ContextMenuSubComponent): void {
        if (this.holdsFocus()) closing.getTriggerElement()?.focus({ preventScroll: true });
    }

    /** Whether the focused element is in this flyout, or in one hanging off it. */
    private holdsFocus(): boolean {
        return (this.content?.holdsFocus() ?? false) || Array.from(this.nested).some(sub => sub.holdsFocus());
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
     * to the flyout without it vanishing, since both end up here on
     * `mouseenter`. Idempotent while already open.
     *
     * Does the same for every sub this one is nested in: a flyout is not open
     * without those, and their panels are apart in `<body>`, so a pointer in
     * this one counts as having left them.
     */
    enter(): void {
        this.open(null);
    }

    /**
     * {@link enter} for a pointer that arrived at `point` (viewport coordinates): the flyout, when it opens, keeps
     * that pointer off itself for a frame if it was placed over it. See {@link pointerAtOpen}.
     */
    enterAt(point: PointerPoint): void {
        this.open(point);
    }

    private open(point: PointerPoint | null): void {
        this.parent?.enter();
        clearTimeout(this.timeoutId);
        // A point belongs to the open it arrived with: every open sets it, so a key's open, which has none, does not
        // inherit one left by a flyout that never rendered.
        this.pointer = point;
        this.isOpen.set(true);
    }

    /** The point the pointer opened this flyout at, or null if a key (or anything but a pointer) opened it. */
    pointerAtOpen(): PointerPoint | null {
        return this.pointer;
    }

    /**
     * Schedules the flyout to close after a 100ms grace period, so a pointer
     * moving off the trigger and onto the flyout (or back) can cancel it via
     * {@link enter}. Keyboard closes go through the same method and therefore
     * also wait out the delay. Destroying the component cancels a pending
     * timer. Focus still in the flyout when it closes goes to its trigger.
     */
    leave(): void {
        // One pending close at a time: `enter` and `dismiss` can only cancel the one they know of.
        clearTimeout(this.timeoutId);
        this.timeoutId = setTimeout(() => {
            this.keepFocus(this);
            this.isOpen.set(false);
        }, 100);
    }

    /**
     * The pointer left this flyout, for all it knows out of the whole menu:
     * {@link leave} for it and every flyout it hangs off. The panel the pointer
     * went to, if one of those, cancels again with {@link enter}.
     */
    leaveFlyout(): void {
        this.leave();
        this.parent?.leaveFlyout();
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
