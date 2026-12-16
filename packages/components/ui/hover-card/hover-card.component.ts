import {
    Component,
    ChangeDetectionStrategy,
    signal,
    inject,
    ElementRef,
    DestroyRef,
    computed,
    input,
} from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { cn } from '../../lib/utils';
import { isKeyboardFocus } from '../../lib/a11y';
import { bindOverlayLayer } from '../../lib/overlay-stack.service';
import { listenForDocumentClicks, isOutsideClick } from '../../lib/outside-click';
import { isTouchDevice } from '../../lib/touch';

let hoverCardCount = 0;

@Component({
    selector: 'ui-hover-card',
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `<ng-content />`,
    host: {
        '[class]': 'classes()',
        '[attr.data-slot]': '"hover-card"',
        '(focusin)': 'onFocusIn($event)',
        '(focusout)': 'onFocusOut($event)',
    },
})
export class HoverCardComponent {
    /** Extra classes merged onto the host, after `relative inline-block` — e.g. `block` to span the row. */
    readonly class = input('');
    readonly classes = computed(() => cn('relative inline-block', this.class()));

    readonly open = signal(false);
    readonly touchOpen = signal(false);
    private readonly openDelay = 200;
    private readonly closeDelay = 300;
    private openTimeout?: ReturnType<typeof setTimeout>;
    private closeTimeout?: ReturnType<typeof setTimeout>;
    private readonly el = inject(ElementRef<HTMLElement>);
    private readonly destroyRef = inject(DestroyRef);
    private readonly document = inject(DOCUMENT);
    private touchCleanup?: () => void;
    private hovered = false;
    private focused = false;

    /** Id of the card, which the trigger names as its description while the card is open. */
    readonly contentId = `ui-hover-card-${++hoverCardCount}`;

    constructor() {
        this.destroyRef.onDestroy(() => {
            clearTimeout(this.openTimeout);
            clearTimeout(this.closeTimeout);
            this.touchCleanup?.();
        });
        listenForDocumentClicks(this.document, (event) => this.touchOpen() && isOutsideClick(event, this.el.nativeElement), () => this.close());
        // The stack gives Escape to the innermost open layer, wherever focus is.
        bindOverlayLayer(() => this.open(), { modal: false, dismiss: () => this.dismiss() });
    }

    /** The pointer is on the trigger or the card. */
    pointerEntered(): void {
        this.hovered = true;
    }

    /** The pointer left the trigger or the card: a keyboard user still on it keeps the card. */
    pointerLeft(): void {
        this.hovered = false;
        if (!this.focused) this.hide();
    }

    protected onFocusIn(event: FocusEvent): void {
        if (isTouchDevice()) return;
        this.focused = isKeyboardFocus(event);
        this.show();
    }

    protected onFocusOut(event: FocusEvent): void {
        if (isTouchDevice() || (this.el.nativeElement as HTMLElement).contains(event.relatedTarget as Node | null)) return;
        this.focused = false;
        if (!this.hovered) this.hide();
    }

    private dismiss(): void {
        const host = this.el.nativeElement as HTMLElement;
        const card = host.querySelector('[data-slot="hover-card-content"]');
        // Focus inside the card goes back to the trigger before the card is removed; the open
        // that focus schedules is cancelled by the close below.
        if (card?.contains(this.document.activeElement)) {
            host.querySelector<HTMLElement>('[data-slot="hover-card-trigger"]')?.focus();
        }
        this.focused = false;
        this.cancelClose();
        this.close();
    }

    /**
     * Schedules the card to open after a 200ms hover dwell, cancelling any
     * pending close first so moving between trigger and card does not flicker.
     * Pointer/keyboard path only — it does not arm the click-outside listener,
     * so use {@link toggle} for touch.
     */
    show(): void {
        if (this.closeTimeout) {
            clearTimeout(this.closeTimeout);
            this.closeTimeout = undefined;
        }
        // The trigger calls show() for both hover and focus (and hide() for leave
        // and blur). Cancelling clears one handle, so a second timer for the same
        // direction would be orphaned and still fire: keep the earliest one.
        if (this.openTimeout) return;
        this.openTimeout = setTimeout(() => {
            this.openTimeout = undefined;
            this.open.set(true);
        }, this.openDelay);
    }

    /**
     * Schedules the card to close after a 300ms grace period — the window in
     * which the pointer can travel from the trigger onto the card, whose
     * mouseenter calls {@link cancelClose}. Cancels a pending open.
     */
    hide(): void {
        if (this.openTimeout) {
            clearTimeout(this.openTimeout);
            this.openTimeout = undefined;
        }
        if (this.closeTimeout) return;
        this.closeTimeout = setTimeout(() => {
            this.closeTimeout = undefined;
            this.open.set(false);
        }, this.closeDelay);
    }

    /**
     * Touch path: opens or closes immediately, with no delay. Opening also sets
     * `touchOpen`, and the card then closes on the first click or touch outside
     * the host, or on Escape. It never traps focus.
     */
    toggle(): void {
        if (this.open()) {
            this.close();
        } else {
            this.openImmediate();
        }
    }

    /**
     * Aborts a pending {@link hide} so the card stays open. Called by
     * `ui-hover-card-content` on mouseenter — that is what lets the pointer move
     * onto the card without dismissing it.
     */
    cancelClose(): void {
        if (this.closeTimeout) {
            clearTimeout(this.closeTimeout);
            this.closeTimeout = undefined;
        }
    }

    private openImmediate(): void {
        if (this.closeTimeout) {
            clearTimeout(this.closeTimeout);
            this.closeTimeout = undefined;
        }
        this.open.set(true);
        this.touchOpen.set(true);
        this.listenForOutsideTouch();
    }

    /** A tap on something that handles no click raises none on iOS, so the end of the touch counts too. */
    private listenForOutsideTouch(): void {
        this.touchCleanup?.();
        const onTouchEnd = (event: TouchEvent): void => {
            if (!(this.el.nativeElement as HTMLElement).contains(event.target as Node)) this.close();
        };
        this.document.addEventListener('touchend', onTouchEnd, true);
        this.touchCleanup = () => this.document.removeEventListener('touchend', onTouchEnd, true);
    }

    private close(): void {
        if (this.openTimeout) {
            clearTimeout(this.openTimeout);
            this.openTimeout = undefined;
        }
        // The card goes from under the pointer, so no mouseleave will report it gone.
        this.hovered = false;
        this.open.set(false);
        this.touchOpen.set(false);
        this.touchCleanup?.();
    }
}
