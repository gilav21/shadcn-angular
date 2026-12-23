import { Directive, TemplateRef, inject } from '@angular/core';
import type { SchedulerDay } from '../scheduler.types';

export interface SchedulerDayHeaderContext {
    $implicit: SchedulerDay;
}

/** A column header of the time grid: `<ng-template uiSchedulerDayHeader let-day>`. */
@Directive({ selector: 'ng-template[uiSchedulerDayHeader]' })
export class SchedulerDayHeaderDirective {
    readonly template = inject<TemplateRef<SchedulerDayHeaderContext>>(TemplateRef);

    static ngTemplateContextGuard(_dir: SchedulerDayHeaderDirective, _ctx: unknown): _ctx is SchedulerDayHeaderContext {
        return true;
    }
}
