import {
    Directive,
    ElementRef,
    OnDestroy,
    inject,
    input,
    Renderer2,
    afterRenderEffect,
} from '@angular/core';
import { motionScale } from '../lib/media';

@Directive({
    selector: '[uiRipple]',
    host: {
        '[style.overflow]': 'uiRippleDisabled() ? null : "hidden"',
        '(click)': 'onRipple($event)',
    },
})
export class UiRippleDirective implements OnDestroy {
    private readonly el = inject(ElementRef);
    private readonly renderer = inject(Renderer2);

    /** Ripple colour. Defaults to a translucent tint of the current text colour, so it works on any background. */
    uiRippleColor = input('color-mix(in srgb, currentColor 35%, transparent)');
    /** How long one ripple takes to finish, in milliseconds. Multiplied by `--motion`. */
    uiRippleDuration = input(600);
    /** Stops the host from rippling. */
    uiRippleDisabled = input(false);

    private activeRipples: HTMLSpanElement[] = [];

    /** Whether this directive wrote the host's inline `position`, so it only ever clears its own. */
    private positioned = false;

    constructor() {
        // Before the first click too: an absolutely positioned child of the host (a badge dot)
        // must already measure from the host, as it did when `relative` was always applied.
        afterRenderEffect(() => {
            const host = this.el.nativeElement as HTMLElement;
            if (this.uiRippleDisabled()) this.releasePosition(host);
            else this.ensureContainingBlock(host);
        });
    }

    /**
     * The ripple is absolutely positioned, so the host must be a containing block. A host the
     * consumer already positioned (fixed, absolute, sticky) keeps it: an inline `relative`
     * would beat their class and drop a floating button back into the page flow. Decided when
     * the ripple is enabled and on every click, so a class that changes the position in between
     * is honoured from the next click on. Without a stylesheet a directive cannot do better;
     * `ui-button` has one, and positions itself in CSS where any utility of the consumer wins.
     */
    private ensureContainingBlock(host: HTMLElement): void {
        this.releasePosition(host);
        // jsdom reports an unpositioned element as '' rather than 'static'.
        const position = getComputedStyle(host).position;
        if (position === 'static' || position === '') {
            host.style.position = 'relative';
            this.positioned = true;
        }
    }

    private releasePosition(host: HTMLElement): void {
        // A `[style.position]` the consumer bound since then has replaced ours: leave it.
        if (this.positioned && host.style.position === 'relative') host.style.position = '';
        this.positioned = false;
    }

    onRipple(event: MouseEvent): void {
        if (this.uiRippleDisabled()) return;
        const host = this.el.nativeElement as HTMLElement;
        this.ensureContainingBlock(host);
        const scale = motionScale();
        if (scale === 0) return;

        const rect = host.getBoundingClientRect();
        // A keyboard-initiated click has no pointer position (detail 0, coords 0,0).
        const noPointer = event.detail === 0 && event.clientX === 0 && event.clientY === 0;
        const x = noPointer ? rect.width / 2 : event.clientX - rect.left;
        const y = noPointer ? rect.height / 2 : event.clientY - rect.top;
        const diameter = Math.max(rect.width, rect.height) * 2;

        const ripple = this.renderer.createElement('span') as HTMLSpanElement;
        this.renderer.setStyle(ripple, 'position', 'absolute');
        this.renderer.setStyle(ripple, 'width', `${diameter}px`);
        this.renderer.setStyle(ripple, 'height', `${diameter}px`);
        this.renderer.setStyle(ripple, 'left', `${x - diameter / 2}px`);
        this.renderer.setStyle(ripple, 'top', `${y - diameter / 2}px`);
        this.renderer.setStyle(ripple, 'borderRadius', '50%');
        this.renderer.setStyle(ripple, 'pointerEvents', 'none');
        this.renderer.setStyle(ripple, 'backgroundColor', this.uiRippleColor());
        this.renderer.appendChild(host, ripple);
        this.activeRipples.push(ripple);

        ripple.animate(
            [
                { transform: 'scale(0)', opacity: '1' },
                { transform: 'scale(1)', opacity: '0' },
            ],
            {
                duration: this.uiRippleDuration() * scale,
                easing: 'cubic-bezier(0.2, 0.6, 0.35, 1)',
                fill: 'forwards',
            }
        ).onfinish = () => {
            ripple.remove();
            const idx = this.activeRipples.indexOf(ripple);
            if (idx >= 0) this.activeRipples.splice(idx, 1);
        };
    }

    ngOnDestroy(): void {
        this.activeRipples.forEach(r => r.remove());
        this.activeRipples = [];
    }
}
