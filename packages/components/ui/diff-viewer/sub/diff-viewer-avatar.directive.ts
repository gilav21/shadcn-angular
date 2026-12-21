import { Directive, inject, TemplateRef } from '@angular/core';
import type { DiffAvatarContext } from '../diff-viewer.types';

/**
 * Draws every author's avatar the app's own way, in place of the default (D14):
 *
 * ```html
 * <ui-diff-viewer [threads]="threads">
 *   <ng-template uiDiffAvatar let-author>
 *     <my-avatar [user]="author" />
 *   </ng-template>
 * </ui-diff-viewer>
 * ```
 */
@Directive({ selector: 'ng-template[uiDiffAvatar]' })
export class DiffAvatarTemplateDirective {
    readonly template = inject<TemplateRef<DiffAvatarContext>>(TemplateRef);

    /** Types the template's `let-` variables. */
    static ngTemplateContextGuard(_dir: DiffAvatarTemplateDirective, _ctx: unknown): _ctx is DiffAvatarContext {
        return true;
    }
}
