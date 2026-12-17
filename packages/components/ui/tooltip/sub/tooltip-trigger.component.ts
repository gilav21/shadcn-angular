import {
    Component,
    ChangeDetectionStrategy,
    signal,
    inject,
    NgZone,
    ElementRef,
    OnDestroy,
    input,
    effect,
    untracked,
} from '@angular/core';
import { dismissOnOutsideTouch, isTouchDevice } from '../../../lib/touch';
import { describeBy, isKeyboardFocus } from '../../../lib/a11y';
import { TooltipComponent, TOUCH_AUTO_DISMISS_MS } from '../tooltip.component';

@Component({
    selector: 'ui-tooltip-trigger',
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
    <span
      [class]="class()"
      (mouseenter)="onMouseEnter()"
      (mouseleave)="onMouseLeave()"
      (touchstart)="onTouchStart()"
      (focusin)="onFocus($event)"
      (focusout)="onBlur($event)"
      [attr.data-slot]="'tooltip-trigger'"
    >
      <ng-content />
    </span>
  `,
    host: { class: 'contents' },
})
export class TooltipTriggerComponent implements OnDestroy {
    /** Extra classes for the element that wraps the projected trigger. */
    readonly class = input('');

    private readonly tooltip = inject(TooltipComponent, { optional: true });
    private readonly zone = inject(NgZone);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    private delayTimeoutId: ReturnType<typeof setTimeout> | null = null;
    private dismissTimeoutId: ReturnType<typeof setTimeout> | null = null;
    private readonly removeDismissListener = signal<(() => void) | null>(null);
    private hovered = false;
    private focused = false;
    private undescribe?: () => void;

    constructor() {
        effect(() => {
            const open = this.tooltip?.open() ?? false;
            untracked(() => {
                this.undescribe?.();
                this.undescribe = open && this.tooltip ? describeBy(this.host, this.tooltip.contentId) : undefined;
            });
        });
    }

    /**
     * Starts the open timer, honouring the parent's `delayDuration`. Ignored on
     * touch devices, where the emulated mouseenter would double up with
     * {@link onTouchStart}.
     */
    onMouseEnter(): void {
        if (isTouchDevice()) return;
        this.hovered = true;
        this.clearDelayTimeout();
        const delay = this.tooltip?.delayDuration() ?? 200;
        this.delayTimeoutId = setTimeout(() => {
            this.tooltip?.show();
        }, delay);
    }

    /**
     * Cancels a pending open and hides the tooltip, unless the keyboard is still
     * on the trigger. Ignored on touch devices, where dismissal is handled by
     * {@link onTouchStart} instead.
     */
    onMouseLeave(): void {
        if (isTouchDevice()) return;
        this.hovered = false;
        // A hover can still be waiting to open a bubble that Escape closed under a focused host.
        this.clearDelayTimeout();
        if (this.focused) return;
        this.tooltip?.hide();
    }

    /**
     * Touch alternative to hover: taps toggle the tooltip and an open tooltip
     * auto-dismisses after `TOUCH_AUTO_DISMISS_MS` or on the next touch outside
     * the trigger. The touch itself is left alone, so the browser still turns it
     * into the click of whatever control the trigger wraps.
     */
    onTouchStart(): void {
        if (!isTouchDevice()) return;
        this.toggleTouch();
    }

    /** Keyboard path: keyboard focus on the trigger, or on the control it wraps, shows the tooltip with no delay. */
    onFocus(event: FocusEvent): void {
        if (!isKeyboardFocus(event)) return;
        this.focused = true;
        this.tooltip?.show();
    }

    /** Hides the tooltip when focus leaves the trigger and the pointer is not on it. */
    onBlur(event: FocusEvent): void {
        if (this.host.contains(event.relatedTarget as Node | null)) return;
        this.focused = false;
        if (!this.hovered) this.tooltip?.hide();
    }

    ngOnDestroy(): void {
        this.undescribe?.();
        this.clearDelayTimeout();
        this.clearDismiss();
    }

    private toggleTouch(): void {
        if (this.tooltip?.open()) {
            this.dismissTouch();
            return;
        }
        this.tooltip?.show();
        this.scheduleDismiss();
    }

    private scheduleDismiss(): void {
        this.clearDismiss();

        this.dismissTimeoutId = setTimeout(() => {
            this.dismissTouch();
        }, TOUCH_AUTO_DISMISS_MS);

        this.zone.runOutsideAngular(() => {
            this.removeDismissListener.set(dismissOnOutsideTouch(this.host, () => {
                this.zone.run(() => this.dismissTouch());
            }));
        });
    }

    private dismissTouch(): void {
        this.clearDismiss();
        this.tooltip?.hide();
    }

    private clearDelayTimeout(): void {
        if (this.delayTimeoutId) {
            clearTimeout(this.delayTimeoutId);
            this.delayTimeoutId = null;
        }
    }

    private clearDismiss(): void {
        if (this.dismissTimeoutId) {
            clearTimeout(this.dismissTimeoutId);
            this.dismissTimeoutId = null;
        }
        const removeListener = this.removeDismissListener();
        if (removeListener) {
            removeListener();
            this.removeDismissListener.set(null);
        }
    }
}
