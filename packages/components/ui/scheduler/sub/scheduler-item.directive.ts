import { Directive, TemplateRef, inject, input } from '@angular/core';
import type { SchedulerAdapter } from '../../../lib/scheduler';
import type { SchedulerEventContext } from './scheduler-event.directive';

/** The content of one item type's blocks: `<ng-template uiSchedulerItem="shift" let-occ>`. */
@Directive({ selector: 'ng-template[uiSchedulerItem]' })
export class SchedulerItemDirective<T = unknown> {
    /** The item type's id. */
    readonly uiSchedulerItem = input.required<string>();
    /** Types the context with your own item. */
    readonly uiSchedulerItemOf = input<SchedulerAdapter<T>>();
    readonly template = inject<TemplateRef<SchedulerEventContext<T>>>(TemplateRef);

    static ngTemplateContextGuard<T>(_dir: SchedulerItemDirective<T>, _ctx: unknown): _ctx is SchedulerEventContext<T> {
        return true;
    }
}
