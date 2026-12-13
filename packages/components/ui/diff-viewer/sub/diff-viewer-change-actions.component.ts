import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { interpolate } from '../../../lib/i18n';
import { cn } from '../../../lib/utils';
import { ButtonComponent } from '../../button';
import { IconComponent } from '../../icon';
import type { DiffViewerLocale } from '../diff-viewer.locales';

/**
 * The bar above one change of `ui-diff-viewer`: Copy original / Copy modified, each copying that
 * side's lines of the change without signs or numbers. A side the change does not have (a pure
 * insertion has no original lines) gets no button.
 */
@Component({
    selector: 'ui-diff-viewer-change-actions',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [ButtonComponent, IconComponent],
    template: `
        <div class="diff-change-actions-buttons sticky inline-flex flex-wrap items-center gap-1">
            @if (hasOld()) {
                <ui-button
                    data-slot="diff-viewer-change-copy-old"
                    variant="ghost"
                    size="sm"
                    class="h-6 gap-1 px-2 text-xs font-normal pointer-coarse:min-h-11 pointer-coarse:min-w-11"
                    [ariaLabel]="name('old')"
                    (click)="copySide.emit('old')"
                ><ui-icon [name]="copied() === 'old' ? 'check' : 'copy'" size="xs" aria-hidden="true" />{{ copied() === 'old' ? t().copied : t().copyChangeOldShort }}</ui-button>
            }
            @if (hasNew()) {
                <ui-button
                    data-slot="diff-viewer-change-copy-new"
                    variant="ghost"
                    size="sm"
                    class="h-6 gap-1 px-2 text-xs font-normal pointer-coarse:min-h-11 pointer-coarse:min-w-11"
                    [ariaLabel]="name('new')"
                    (click)="copySide.emit('new')"
                ><ui-icon [name]="copied() === 'new' ? 'check' : 'copy'" size="xs" aria-hidden="true" />{{ copied() === 'new' ? t().copied : t().copyChangeNewShort }}</ui-button>
            }
        </div>
    `,
    styles: `
        :host {
            display: block;
        }
        /* Pinned to the visible start of a body that scrolls sideways, so the buttons never scroll away. */
        .diff-change-actions-buttons {
            inset-inline-start: 0;
        }
        @layer components {
            .diff-change-actions-buttons {
                padding-inline: calc(0.25rem * var(--_d, 1));
            }
        }
    `,
    host: {
        '[class]': 'classes()',
        '[attr.data-slot]': '"diff-viewer-change-actions"',
        '[attr.data-change-actions]': 'index()',
    },
})
export class DiffViewerChangeActionsComponent {
    /** The change's 0-based index. */
    readonly index = input.required<number>();
    /** The change removes or replaces lines, so it has original text to copy. */
    readonly hasOld = input(true);
    /** The change adds or replaces lines, so it has modified text to copy. */
    readonly hasNew = input(true);
    /** The side whose copy just succeeded, which shows "Copied" for a moment. */
    readonly copied = input<'old' | 'new' | null>(null);
    /** The resolved locale dictionary of the viewer. */
    readonly t = input.required<DiffViewerLocale>();
    /** Extra classes merged onto the bar. */
    readonly class = input('');

    /** Asks the viewer to copy one side of this change. */
    readonly copySide = output<'old' | 'new'>();

    protected readonly classes = computed(() => cn('diff-change-actions border-t border-border text-muted-foreground', this.class()));

    protected name(side: 'old' | 'new'): string {
        const t = this.t();
        if (this.copied() === side) return t.copied;
        return interpolate(side === 'old' ? t.copyChangeOld : t.copyChangeNew, { index: this.index() + 1 });
    }
}
