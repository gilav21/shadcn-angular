import { Directive, ElementRef, OnChanges, OnDestroy, inject, input } from '@angular/core';
import { motionScale } from '../../../lib/media';
import type { CellFlash } from '../data-table.types';

/**
 * Where the pulse starts: the stylesheet's still tint, brighter. The ring is the focused cell's, itself a
 * box-shadow.
 */
const BRIGHT_TINT = 'var(--_ring, 0 0 transparent), inset 0 0 0 100vmax color-mix(in oklab, var(--_flash) 60%, transparent)';

/**
 * Shows a data table cell's flash: its direction as `data-flash`, which the stylesheet tints, and a bright pulse
 * settling into that tint. The pulse is placed by the flash's start, so a cell that moves, or is created while
 * the flash runs, shows what is left of it, and every new flash pulses from the beginning.
 *
 * Lifecycle hooks rather than an effect: every data cell carries this, flashing or not.
 */
@Directive({
    selector: '[uiDataTableCellFlash]',
    host: { '[attr.data-flash]': 'flash()?.direction ?? null' },
})
export class DataTableCellFlashDirective implements OnChanges, OnDestroy {
    /** The cell's flash as {@link DataTableComponent.getCellFlash} gives it: `null` while the cell is not flashing. */
    readonly flash = input<CellFlash | null>(null, { alias: 'uiDataTableCellFlash' });
    private readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    private pulse: Animation | null = null;

    ngOnChanges(): void {
        this.pulse?.cancel();
        this.pulse = this.startPulse(this.flash());
    }

    ngOnDestroy(): void {
        this.pulse?.cancel();
    }

    private startPulse(flash: CellFlash | null): Animation | null {
        // jsdom, which a consumer's tests may run in, has no Web Animations.
        if (!flash || typeof this.element.animate !== 'function') return null;
        const duration = flash.duration * motionScale();
        // None at --motion 0, nor for a negative or NaN duration, which `animate` rejects.
        if (Number.isNaN(duration) || duration <= 0) return null;

        const animation = this.element.animate([{ boxShadow: BRIGHT_TINT, offset: 0 }], { duration, easing: 'ease-out' });
        animation.currentTime = performance.now() - flash.start;
        return animation;
    }
}
