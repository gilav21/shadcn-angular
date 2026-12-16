import {
    Directive,
    input,
    inject,
    ElementRef,
    NgZone,
    OnDestroy,
    Renderer2,
    signal,
} from '@angular/core';
import { dismissOnOutsideTouch, isTouchDevice } from '../../../lib/touch';
import { inheritThemeTokens } from '../../../lib/theme-presets';
import { describeBy, isKeyboardFocus } from '../../../lib/a11y';
import { bindOverlayLayer } from '../../../lib/overlay-stack.service';
import { getClippingRect } from '../../../lib/utils';
import { nextTooltipId, TOUCH_AUTO_DISMISS_MS } from '../tooltip.component';

@Directive({
    selector: '[uiTooltip]',
    host: {
        '(mouseenter)': 'onMouseEnter()',
        '(mouseleave)': 'onMouseLeave()',
        '(focusin)': 'onFocusIn($event)',
        '(focusout)': 'onFocusOut($event)',
        '(touchstart)': 'onTouchStart()',
    },
})
export class TooltipDirective implements OnDestroy {
    /**
     * Plain-text tooltip label, and the directive's own selector. The bubble is
     * created as a detached `div` appended to `document.body`, so it escapes
     * `overflow: hidden` ancestors — text only, no markup. Read once per open,
     * so changing it while the tooltip is showing has no effect until it
     * reopens.
     */
    uiTooltip = input.required<string>();
    /**
     * Preferred side. Unlike `ui-tooltip`, this is only a preference: the
     * bubble flips to the opposite side and is then clamped 8px inside the
     * viewport when it would otherwise overflow.
     */
    tooltipSide = input<'top' | 'bottom' | 'left' | 'right'>('top');
    /**
     * Suppresses opening (hover and touch alike) — use it for a conditional
     * hint. Does not close a tooltip that is already open.
     */
    tooltipDisabled = input(false);

    private readonly el = inject(ElementRef);
    private readonly renderer = inject(Renderer2);
    private readonly zone = inject(NgZone);
    private tooltipElement: HTMLElement | null = null;
    private delayTimeoutId: ReturnType<typeof setTimeout> | null = null;
    private dismissTimeoutId: ReturnType<typeof setTimeout> | null = null;
    private removeDismissListener: (() => void) | null = null;
    private readonly tooltipId = nextTooltipId();
    private readonly shown = signal(false);
    private undescribe?: () => void;
    private hovered = false;
    private focused = false;

    constructor() {
        // The stack gives Escape to the innermost open layer, wherever focus is.
        bindOverlayLayer(() => this.shown(), { modal: false, dismiss: () => this.dismissTouch() });
    }

    /**
     * Opens the bubble after a fixed 200ms hover dwell. Ignored when
     * {@link tooltipDisabled} is set, and on touch devices where
     * {@link onTouchStart} owns the interaction.
     */
    onMouseEnter(): void {
        if (this.tooltipDisabled() || isTouchDevice()) return;
        this.hovered = true;
        this.clearDelayTimeout();

        this.delayTimeoutId = setTimeout(() => {
            this.showTooltip();
        }, 200);
    }

    /**
     * Cancels a pending open and removes the bubble from the body, unless the
     * keyboard is still on the host. Ignored on touch devices.
     */
    onMouseLeave(): void {
        if (isTouchDevice()) return;
        this.hovered = false;
        // A hover can still be waiting to open a bubble that Escape closed under a focused host.
        this.clearDelayTimeout();
        if (this.focused) return;
        this.hideTooltip();
    }

    /** Keyboard path: keyboard focus on the host, or on a control inside it, opens the bubble with no delay. */
    onFocusIn(event: FocusEvent): void {
        if (this.tooltipDisabled() || !isKeyboardFocus(event)) return;
        this.focused = true;
        this.clearDelayTimeout();
        this.showTooltip();
    }

    /** Removes the bubble when focus leaves the host and the pointer is not on it. */
    onFocusOut(event: FocusEvent): void {
        if ((this.el.nativeElement as HTMLElement).contains(event.relatedTarget as Node | null)) return;
        this.focused = false;
        if (!this.hovered) this.hideTooltip();
    }

    /**
     * Touch alternative to hover: taps toggle the bubble, which then
     * auto-dismisses after `TOUCH_AUTO_DISMISS_MS` or on the next touch outside
     * the host (a second tap on the host toggles it off). The touch that showed
     * it never dismisses it, and the host's own click/tap behaviour is left
     * intact.
     */
    onTouchStart(): void {
        if (this.tooltipDisabled() || !isTouchDevice()) return;
        this.toggleTouch();
    }

    private toggleTouch(): void {
        if (this.tooltipElement) {
            this.dismissTouch();
            return;
        }
        this.showTooltip();
        this.scheduleDismiss();
    }

    private scheduleDismiss(): void {
        this.clearDismiss();

        this.dismissTimeoutId = setTimeout(() => {
            this.dismissTouch();
        }, TOUCH_AUTO_DISMISS_MS);

        this.zone.runOutsideAngular(() => {
            this.removeDismissListener = dismissOnOutsideTouch(this.el.nativeElement, () => {
                this.zone.run(() => this.dismissTouch());
            });
        });
    }

    private dismissTouch(): void {
        this.clearDismiss();
        this.hideTooltip();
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
        if (this.removeDismissListener) {
            this.removeDismissListener();
            this.removeDismissListener = null;
        }
    }

    private showTooltip(): void {
        if (this.tooltipElement) return;

        const tooltipEl = this.createTooltipElement();
        this.tooltipElement = tooltipEl;
        this.undescribe = describeBy(this.el.nativeElement, this.tooltipId);
        this.shown.set(true);
        this.place();
        this.zone.runOutsideAngular(() => {
            globalThis.addEventListener('scroll', this.place, { capture: true, passive: true });
            globalThis.addEventListener('resize', this.place);
        });
    }

    /** The bubble is `fixed`: it follows the host through scrolls and resizes, and hides with it. */
    private readonly place = (): void => {
        const tooltipEl = this.tooltipElement;
        if (!tooltipEl) return;
        const target = this.resolveTargetElement();
        const hostRect = target.getBoundingClientRect();
        const tooltipRect = tooltipEl.getBoundingClientRect();
        const pos = this.computePosition(hostRect, tooltipRect);

        this.renderer.setStyle(tooltipEl, 'top', `${pos.top}px`);
        this.renderer.setStyle(tooltipEl, 'left', `${pos.left}px`);
        const clip = getClippingRect(target);
        const inView = hostRect.bottom > clip.top && hostRect.top < clip.bottom
            && hostRect.right > clip.left && hostRect.left < clip.right;
        this.renderer.setStyle(tooltipEl, 'visibility', inView ? 'visible' : 'hidden');
    };

    private createTooltipElement(): HTMLElement {
        const tooltipEl: HTMLElement = this.renderer.createElement('div');
        const text = this.renderer.createText(this.uiTooltip());
        this.renderer.appendChild(tooltipEl, text);
        this.renderer.setAttribute(tooltipEl, 'role', 'tooltip');
        this.renderer.setAttribute(tooltipEl, 'id', this.tooltipId);

        this.renderer.setAttribute(
            tooltipEl,
            'class',
            'fixed z-50 w-max max-w-[calc(100vw-2rem)] break-words rounded-md bg-primary px-3 py-1.5 text-xs text-primary-foreground pointer-events-none'
        );

        this.renderer.appendChild(document.body, tooltipEl);
        inheritThemeTokens(this.el.nativeElement, tooltipEl);
        return tooltipEl;
    }

    private resolveTargetElement(): HTMLElement {
        const hostEl = this.el.nativeElement as HTMLElement;
        if (getComputedStyle(hostEl).display === 'contents') {
            return (hostEl.firstElementChild as HTMLElement) ?? hostEl;
        }
        return hostEl;
    }

    private computePosition(hostRect: DOMRect, tooltipRect: DOMRect): { top: number; left: number } {
        const calculatePosition = (currentSide: string): { top: number; left: number } =>
            this.positionFor(currentSide, hostRect, tooltipRect);

        let side = this.tooltipSide();
        let pos = calculatePosition(side);

        const { innerWidth, innerHeight } = globalThis;

        if (side === 'top' && pos.top < 0) {
            side = 'bottom';
            pos = calculatePosition(side);
        } else if (side === 'bottom' && pos.top + tooltipRect.height > innerHeight) {
            side = 'top';
            pos = calculatePosition(side);
        }

        if (side === 'left' && pos.left < 0) {
            side = 'right';
            pos = calculatePosition(side);
        } else if (side === 'right' && pos.left + tooltipRect.width > innerWidth) {
            side = 'left';
            pos = calculatePosition(side);
        }

        return {
            top: Math.max(8, Math.min(innerHeight - tooltipRect.height - 8, pos.top)),
            left: Math.max(8, Math.min(innerWidth - tooltipRect.width - 8, pos.left)),
        };
    }

    private positionFor(currentSide: string, hostRect: DOMRect, tooltipRect: DOMRect): { top: number; left: number } {
        let t = 0;
        let l = 0;
        switch (currentSide) {
            case 'top':
                t = hostRect.top - tooltipRect.height - 8;
                l = hostRect.left + (hostRect.width - tooltipRect.width) / 2;
                break;
            case 'bottom':
                t = hostRect.bottom + 8;
                l = hostRect.left + (hostRect.width - tooltipRect.width) / 2;
                break;
            case 'left':
                t = hostRect.top + (hostRect.height - tooltipRect.height) / 2;
                l = hostRect.left - tooltipRect.width - 8;
                break;
            case 'right':
                t = hostRect.top + (hostRect.height - tooltipRect.height) / 2;
                l = hostRect.right + 8;
                break;
        }
        return { top: t, left: l };
    }

    private hideTooltip(): void {
        if (!this.tooltipElement) return;
        this.tooltipElement.remove();
        this.tooltipElement = null;
        this.undescribe?.();
        this.shown.set(false);
        globalThis.removeEventListener('scroll', this.place, { capture: true });
        globalThis.removeEventListener('resize', this.place);
    }

    ngOnDestroy(): void {
        this.clearDelayTimeout();
        this.clearDismiss();
        this.hideTooltip();
    }
}
