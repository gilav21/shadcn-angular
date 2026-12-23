import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal } from '@angular/core';
import { cn } from '../../../lib/utils';
import { ButtonComponent } from '../../button';
import { CheckboxComponent } from '../../checkbox';
import { SchedulerStore } from '../scheduler.store';
import { addMonthsTo } from '../scheduler.utils';
import { SchedulerMiniMonthComponent } from './scheduler-mini-month.component';

/** A mini month to move by, and the calendars to show or hide. */
@Component({
    selector: 'ui-scheduler-side-panel',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [ButtonComponent, CheckboxComponent, SchedulerMiniMonthComponent],
    templateUrl: './scheduler-side-panel.component.html',
    styleUrl: './scheduler-side-panel.component.css',
})
export class SchedulerSidePanelComponent {
    readonly class = input('');

    protected readonly classes = computed(() => cn(this.class()));
    protected readonly store = inject(SchedulerStore);

    /** The month browsed: the calendar's, until the arrows move it. */
    protected readonly month = linkedSignal(() => {
        const date = new Date(this.store.day());
        return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
    });

    protected readonly title = computed(() => this.store.formatter({ month: 'long', year: 'numeric' }).format(this.month()));

    protected readonly busy = computed(() => this.store.busyDays({ start: this.month(), end: addMonthsTo(this.month(), 1) }));

    /** In the month and year views the period is all the mini month shows: tinting it would say nothing. */
    protected readonly range = computed(() => (this.store.view() === 'month' || this.store.view() === 'year' ? null : this.store.period()));

    protected browse(months: number): void {
        this.month.set(addMonthsTo(this.month(), months));
    }
}
