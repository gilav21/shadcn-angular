import {
    Component,
    ChangeDetectionStrategy,
    model,
    InjectionToken,
    forwardRef,
} from '@angular/core';
import { cva, type VariantProps } from 'class-variance-authority';
import { bindOverlayLayer } from '../../lib/overlay-stack.service';

export const sheetVariants = cva(
    'fixed z-50 bg-background shadow-lg transition ease-in-out overflow-y-auto',
    {
        variants: {
            side: {
                top: 'inset-x-0 top-0 border-b',
                bottom: 'inset-x-0 bottom-0 border-t',
                left: 'inset-y-0 ltr:left-0 rtl:right-0 h-full w-3/4 ltr:border-r rtl:border-l sm:max-w-sm',
                right: 'inset-y-0 ltr:right-0 rtl:left-0 h-full w-3/4 ltr:border-l rtl:border-r sm:max-w-sm',
            },
        },
        defaultVariants: {
            side: 'right',
        },
    }
);

export type SheetSide = VariantProps<typeof sheetVariants>['side'];

export const SHEET = new InjectionToken<SheetComponent>('SHEET');

@Component({
    selector: 'ui-sheet',
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `<ng-content />`,
    host: { class: 'contents', '[attr.data-slot]': '"sheet"' },
    providers: [
        { provide: SHEET, useExisting: forwardRef(() => SheetComponent) },
    ],
})
export class SheetComponent {

    /**
     * Whether the sheet is open, two-way bindable (`[(open)]`). `openChange` fires when the value changes,
     * however it was changed.
     */
    readonly open = model(false);

    constructor() {
        // Modal: locks page scroll while open, and Escape reaches only the innermost layer.
        bindOverlayLayer(() => this.open(), { modal: true, dismiss: () => this.hide() });
    }

    /**
     * Opens the sheet. Locks body scroll and compensates for the removed
     * scrollbar with matching body padding, so the page behind does not shift.
     */
    show(): void {
        this.open.set(true);
    }

    /**
     * Closes the sheet and releases the body scroll lock. Same path taken by Escape, a backdrop click, the corner close button
     * and `ui-sheet-close`.
     */
    hide(): void {
        this.open.set(false);
    }

    /** Flips visibility. Used by `ui-sheet-trigger`. */
    toggle(): void {
        this.open.set(!this.open());
    }
}
