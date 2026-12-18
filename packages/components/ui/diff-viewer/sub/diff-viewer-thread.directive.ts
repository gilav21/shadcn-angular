import { Directive, inject, TemplateRef } from '@angular/core';
import type { DiffThreadContext } from '../diff-viewer.types';

/**
 * Renders every review thread the app's own way, in place of the default conversation (UC-17).
 * The template gets the thread and the same actions the default thread uses
 * ({@link DiffThreadContext}); every action only emits, as the default's do. The viewer keeps
 * the thread's frame around it, so placement (inline or rail), severity marks on the lines,
 * thread navigation and focus work unchanged.
 *
 * ```html
 * <ui-diff-viewer [threads]="threads" commentable [currentUser]="me">
 *   <ng-template uiDiffThread let-thread let-resolve="resolve" let-canWrite="canWrite">
 *     <my-thread-card [thread]="thread" />
 *     @if (canWrite && thread.state === 'open') {
 *       <button (click)="resolve()">Resolve</button>
 *     }
 *   </ng-template>
 * </ui-diff-viewer>
 * ```
 */
@Directive({ selector: 'ng-template[uiDiffThread]' })
export class DiffThreadTemplateDirective {
    readonly template = inject<TemplateRef<DiffThreadContext>>(TemplateRef);

    /** Types the template's `let-` variables. */
    static ngTemplateContextGuard(_dir: DiffThreadTemplateDirective, _ctx: unknown): _ctx is DiffThreadContext {
        return true;
    }
}
