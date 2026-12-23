import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { cn } from '../../../lib/utils';
import { SchedulerStore } from '../scheduler.store';
import { DAY, isoDay } from '../scheduler.utils';
import type { DayRange } from '../scheduler.utils';

/** One small month: busy days carry a dot, `range` is tinted. Used by the year view and the side panel. */
@Component({
    selector: 'ui-scheduler-mini-month',
    changeDetection: ChangeDetectionStrategy.OnPush,
    templateUrl: './scheduler-mini-month.component.html',
    styleUrl: './scheduler-mini-month.component.css',
})
export class SchedulerMiniMonthComponent {
    readonly class = input('');
    /** Day stamp of the first of the month. */
    readonly month = input.required<number>();
    readonly busy = input<ReadonlySet<number>>(new Set());
    readonly range = input<DayRange | null>(null);
    readonly pick = output<number>();

    protected readonly classes = computed(() => cn(this.class()));
    protected readonly store = inject(SchedulerStore);

    protected readonly key = computed(() => isoDay(this.month()).slice(0, 7));

    protected readonly name = computed(() => this.store.formatter({ month: 'long' }).format(this.month()));

    private readonly offset = computed(() => (new Date(this.month()).getUTCDay() - this.store.viewOptions().weekStartsOn + 7) % 7);

    protected readonly weekdays = computed(() => {
        const format = this.store.formatter({ weekday: 'narrow' });
        const first = this.month() - this.offset() * DAY;
        return Array.from({ length: 7 }, (...[, index]) => format.format(first + index * DAY));
    });

    /** Week rows; `null` pads the days of the neighbouring months. */
    protected readonly weeks = computed(() => {
        const month = this.month();
        const date = new Date(month);
        const length = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
        const number = this.store.formatter({ day: 'numeric' });
        const range = this.range();
        const cells = Array.from({ length: Math.ceil((this.offset() + length) / 7) * 7 }, (...[, index]) => {
            const day = month + (index - this.offset()) * DAY;
            if (index < this.offset() || index >= this.offset() + length) return null;
            return {
                day,
                iso: isoDay(day),
                label: number.format(day),
                name: this.store.dayName(day),
                today: day === this.store.today(),
                busy: this.busy().has(day),
                inRange: range !== null && day >= range.start && day < range.end,
            };
        });
        return Array.from({ length: cells.length / 7 }, (...[, index]) => cells.slice(index * 7, index * 7 + 7));
    });
}
