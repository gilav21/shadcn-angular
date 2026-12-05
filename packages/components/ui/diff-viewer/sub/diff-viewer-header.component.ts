import { ChangeDetectionStrategy, Component, computed, contentChild, inject, input, TemplateRef } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { cn } from '../../../lib/utils';
import { DIFF_VIEWER, type DiffViewerHeaderContext } from '../diff-viewer.types';

/**
 * Replaces the default header of `ui-diff-viewer`. Project plain content, or an
 * `<ng-template>` to read the summary and navigation from the viewer:
 *
 * ```html
 * <ui-diff-viewer-header>
 *   <ng-template let-summary let-next="nextChange">
 *     +{{ summary.added }} −{{ summary.removed }}
 *   </ng-template>
 * </ui-diff-viewer-header>
 * ```
 */
@Component({
    selector: 'ui-diff-viewer-header',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [NgTemplateOutlet],
    styleUrl: './diff-viewer-header.component.css',
    template: `
        <div [class]="classes()" data-slot="diff-viewer-header">
            @if (template(); as tpl) {
                <ng-container *ngTemplateOutlet="tpl; context: viewer.headerContext()" />
            }
            <ng-content />
        </div>
    `,
})
export class DiffViewerHeaderComponent {
    /** Extra classes merged onto the header bar. */
    readonly class = input('');

    protected readonly viewer = inject(DIFF_VIEWER);
    protected readonly template = contentChild<TemplateRef<DiffViewerHeaderContext>>(TemplateRef, { descendants: false });

    protected readonly classes = computed(() =>
        cn('diff-viewer-header flex flex-wrap items-center gap-2 border-b border-border bg-muted/40 text-sm', this.class()),
    );
}
