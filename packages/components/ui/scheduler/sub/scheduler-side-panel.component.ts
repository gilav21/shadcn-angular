import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal } from '@angular/core';
import { cn } from '../../../lib/utils';
import { ButtonComponent } from '../../button';
import { CheckboxComponent } from '../../checkbox';
import { SchedulerStore } from '../scheduler.store';
import { DAY, addMonthsTo } from '../scheduler.utils';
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

    /** The days shown. The month and year views show all the mini month does: marking them would say nothing. */
    protected readonly marked = computed(() => {
        const view = this.store.view();
        if (view === 'month' || view === 'year') return new Set<number>();
        if (view !== 'agenda') return new Set(this.store.days());
        const { start, end } = this.store.period();
        return new Set(Array.from({ length: (end - start) / DAY }, (...[, index]) => start + index * DAY));
    });

    protected browse(months: number): void {
        this.month.set(addMonthsTo(this.month(), months));
    }
}
