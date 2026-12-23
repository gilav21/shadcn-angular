import { Directive, TemplateRef, inject, input } from '@angular/core';
import type { Occurrence, SchedulerAdapter } from '../../../lib/scheduler';

/** What an event template receives. */
export interface SchedulerEventContext<T> {
    $implicit: Occurrence<T>;
}

/**
 * The content of every event block. Bind the adapter to type the context with
 * your own item: `<ng-template [uiSchedulerEvent]="adapter" let-occ>`.
 */
@Directive({ selector: 'ng-template[uiSchedulerEvent]' })
export class SchedulerEventDirective<T = unknown> {
    readonly uiSchedulerEvent = input<SchedulerAdapter<T> | ''>('');
    readonly template = inject<TemplateRef<SchedulerEventContext<T>>>(TemplateRef);

    static ngTemplateContextGuard<T>(_dir: SchedulerEventDirective<T>, _ctx: unknown): _ctx is SchedulerEventContext<T> {
        return true;
    }
}
