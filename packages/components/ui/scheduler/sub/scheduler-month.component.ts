import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, computed, inject, input, signal, viewChild } from '@angular/core';
import { cn } from '../../../lib/utils';
import { isoWeek, layoutMonthWeek } from '../../../lib/scheduler';
import { PopoverComponent, PopoverContentComponent, PopoverTriggerComponent } from '../../popover';
import { SchedulerStore } from '../scheduler.store';
import { DAY, onDay } from '../scheduler.utils';
import { SchedulerEventBlockComponent } from './scheduler-event-block.component';

/** Heights in px of what a week row holds besides its bars: the day number and "+N more". */
const HEAD = 26;
const MORE = 20;
const LANE = 22;

/** The month view: week rows with bars over the days they cover, and "+N more" for what does not fit. */
@Component({
    selector: 'ui-scheduler-month',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [PopoverComponent, PopoverTriggerComponent, PopoverContentComponent, SchedulerEventBlockComponent],
    templateUrl: './scheduler-month.component.html',
    styleUrl: './scheduler-month.component.css',
})
export class SchedulerMonthComponent {
    readonly class = input('');

    protected readonly classes = computed(() => cn(this.class()));
    protected readonly store = inject(SchedulerStore);
    private readonly body = viewChild.required<ElementRef<HTMLElement>>('body');
    private readonly probe = viewChild.required<ElementRef<HTMLElement>>('probe');

    /** Bars that fit a week row, from its measured height. */
    private readonly lanes = signal(3);

    private readonly days = computed(() => {
        const { start, end } = this.store.period();
        return Array.from({ length: Math.round((end - start) / DAY) }, (...[, index]) => start + index * DAY);
    });

    protected readonly weekdays = computed(() => {
        const format = this.store.formatter({ weekday: 'short' });
        return this.days().slice(0, 7).map(day => format.format(day));
    });

    protected readonly weeks = computed(() => {
        const wall = this.store.wall();
        const days = this.days();
        const month = new Date(this.store.day()).getUTCMonth();
        const number = this.store.formatter({ day: 'numeric' });
        const plain = new Intl.NumberFormat(this.store.localeCode(), { useGrouping: false });
        return Array.from({ length: days.length / 7 }, (...[, index]) => {
            const week = days.slice(index * 7, index * 7 + 7);
            const { bars, hidden } = layoutMonthWeek(wall, week[0], 'UTC', this.lanes());
            const weekNumber = isoWeek(week[3], 'UTC').week;
            return {
                key: week[0],
                number: plain.format(weekNumber),
                numberLabel: this.store.t().weekNumber.replace('{count}', plain.format(weekNumber)),
                days: week.map((day, column) => ({
                    day,
                    iso: new Date(day).toISOString().slice(0, 10),
                    label: number.format(day),
                    name: this.store.dayName(day),
                    outside: new Date(day).getUTCMonth() !== month,
                    today: day === this.store.today(),
                    bars: bars.filter(bar => bar.startDay === column),
                    more: hidden[column].length > 0 ? this.store.t().more.replace('{count}', plain.format(hidden[column].length)) : '',
                    moreShort: '+' + plain.format(hidden[column].length),
                })),
            };
        });
    });

    /** The day whose "+N more" popover is open. */
    protected readonly opened = signal<number | null>(null);

    /** Everything on the open day, not only what is hidden. */
    protected readonly openedEvents = computed(() => {
        const day = this.opened();
        return day === null ? [] : onDay(this.store.wall(), day);
    });

    constructor() {
        const destroy = inject(DestroyRef);
        afterNextRender(() => {
            const measure = (): void => this.measure();
            const observer = new ResizeObserver(measure);
            observer.observe(this.body().nativeElement);
            destroy.onDestroy(() => observer.disconnect());
            measure();
        });
    }

    protected open(day: number, open: boolean): void {
        this.opened.set(open ? day : null);
    }

    protected activate(event: Event, day: number): void {
        // "+N more" and what it opens sit inside the cell, but are not a click on the day.
        if ((event.target as Element).closest('[data-slot="scheduler-more"]')) return;
        this.store.activateSlot(day, day + DAY, true);
    }

    protected goTo(event: Event, day: number): void {
        event.stopPropagation();
        this.store.goToDay(day);
        this.store.setView('day');
    }

    private measure(): void {
        const weeks = this.days().length / 7;
        const row = this.body().nativeElement.clientHeight / weeks;
        const lane = this.probe().nativeElement.offsetHeight || LANE;
        if (row > 0) this.lanes.set(Math.max(1, Math.floor((row - HEAD - MORE) / lane)));
    }
}
