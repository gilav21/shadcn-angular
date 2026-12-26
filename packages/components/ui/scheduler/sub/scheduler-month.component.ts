import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, inject, input, linkedSignal, signal, viewChild } from '@angular/core';
import { cn } from '../../../lib/utils';
import { isoWeek, layoutMonthWeek } from '../../../lib/scheduler';
import { PopoverComponent, PopoverContentComponent, PopoverTriggerComponent } from '../../popover';
import { focusAfterRender, hasModifier, sideStep } from '../scheduler.keyboard';
import { SchedulerStore } from '../scheduler.store';
import { DAY, isoDay, onDay } from '../scheduler.utils';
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
    private readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    private readonly injector = inject(Injector);

    /** The day the keyboard is on, the one tab stop of the grid; a change of date takes it along. */
    protected readonly cursor = linkedSignal(() => this.store.day());

    /** Heights in px of the weeks' area and of one lane; 0 until measured. */
    private readonly area = signal(0);
    private readonly lane = signal(LANE);

    private readonly days = computed(() => {
        const { start, end } = this.store.period();
        return Array.from({ length: Math.round((end - start) / DAY) }, (...[, index]) => start + index * DAY);
    });

    /** Bars that fit a week row. From the week count too: the area keeps its height when a month has more weeks. */
    private readonly lanes = computed(() => {
        const row = this.area() / (this.days().length / 7);
        return row > 0 ? Math.max(1, Math.floor((row - HEAD - MORE) / this.lane())) : 3;
    });

    protected readonly weekdays = computed(() => {
        const format = this.store.formatter({ weekday: 'short' });
        return this.days().slice(0, 7).map(day => format.format(day));
    });

    protected readonly weeks = computed(() => {
        const wall = this.store.wall();
        const markings = this.store.wallMarkings();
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
                    markings: markings.filter(each => each.start < day + DAY && each.end > day),
                    className: this.store.slotClass(day, day + DAY, true),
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
            // The lane follows the density.
            observer.observe(this.probe().nativeElement);
            destroy.onDestroy(() => observer.disconnect());
            measure();
        });
    }

    protected open(day: number, open: boolean): void {
        // The popover that was open before closes after the next one has opened.
        this.opened.update(current => {
            if (open) return day;
            return current === day ? null : current;
        });
    }

    protected activate(event: Event, day: number): void {
        // "+N more" and what it opens sit inside the cell, but are not a click on the day.
        if ((event.target as Element).closest('[data-slot="scheduler-more"]')) return;
        this.store.activateSlot(day, day + DAY, true);
    }

    protected onKey(event: KeyboardEvent, day: number): void {
        // "+N more" and the events inside a cell keep their own keys.
        if (event.target !== event.currentTarget || hasModifier(event)) return;
        const column = Math.round((day - this.store.period().start) / DAY) % 7;
        const moves: Partial<Record<string, number>> = { ArrowUp: -7, ArrowDown: 7, Home: -column, End: 6 - column };
        const move = sideStep(event.key, this.store.rtl()) || moves[event.key];
        if (move === undefined) return;
        event.preventDefault();
        const next = day + move * DAY;
        const { start, end } = this.store.period();
        if (next < start || next >= end) this.store.goToDay(next);
        this.cursor.set(next);
        focusAfterRender(this.element, `[data-slot="scheduler-month-cell"][data-date="${isoDay(next)}"]`, this.injector);
    }

    protected goTo(event: Event, day: number): void {
        event.stopPropagation();
        this.store.openDay(day);
    }

    private measure(): void {
        this.area.set(this.body().nativeElement.clientHeight);
        this.lane.set(this.probe().nativeElement.offsetHeight || LANE);
    }
}
