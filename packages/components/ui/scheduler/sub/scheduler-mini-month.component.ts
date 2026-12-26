import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, computed, inject, input, linkedSignal, output } from '@angular/core';
import { onLongPress } from '../../../lib/touch';
import { cn } from '../../../lib/utils';
import { focusAfterRender, hasModifier, sideStep } from '../scheduler.keyboard';
import { SchedulerStore } from '../scheduler.store';
import { DAY, isoDay } from '../scheduler.utils';

/** One small month: busy days carry a dot, `marked` ones are tinted. Used by the year view and the side panel. */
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
    readonly marked = input<ReadonlySet<number>>(new Set());
    readonly pick = output<number>();
    /** A day picked with Ctrl/Cmd or a long press: add it to the days shown, or take it out. */
    readonly toggleDay = output<number>();

    /** The keyboard stepped off this month, to this day: the parent shows its month and focuses it. */
    readonly leave = output<number>();

    private readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    private readonly injector = inject(Injector);

    /** The day last focused here; the calendar's date until then. */
    protected readonly cursor = linkedSignal(() => this.store.day());

    /** The one tab stop: a month without the cursor offers today, else its first day. */
    protected readonly stop = computed(() => {
        const month = this.month();
        const inside = (day: number): boolean => isoDay(day).startsWith(isoDay(month).slice(0, 7));
        return [this.cursor(), this.store.today()].find(inside) ?? month;
    });

    protected onKey(event: KeyboardEvent, day: number): void {
        const moves: Partial<Record<string, number>> = { ArrowUp: -7, ArrowDown: 7 };
        const move = sideStep(event.key, this.store.rtl()) || moves[event.key];
        if (move === undefined || hasModifier(event)) return;
        event.preventDefault();
        const next = day + move * DAY;
        if (isoDay(next).slice(0, 7) !== this.key()) {
            this.leave.emit(next);
            return;
        }
        this.cursor.set(next);
        focusAfterRender(this.element, `[data-date="${isoDay(next)}"]`, this.injector);
    }

    /** A long press has been answered: the click that follows the lifted finger is not a pick. */
    protected held = false;

    constructor() {
        const stop = onLongPress(this.element, event => {
            const date = (event.target as Element).closest<HTMLElement>('[data-date]')?.dataset['date'];
            if (!date) return;
            this.held = true;
            this.toggleDay.emit(Date.parse(date));
        });
        inject(DestroyRef).onDestroy(stop);
    }

    protected press(event: MouseEvent, day: number): void {
        if (this.held) {
            this.held = false;
        } else if (event.ctrlKey || event.metaKey) {
            this.toggleDay.emit(day);
        } else {
            this.pick.emit(day);
        }
    }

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
        const marked = this.marked();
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
                inRange: marked.has(day),
            };
        });
        return Array.from({ length: cells.length / 7 }, (...[, index]) => cells.slice(index * 7, index * 7 + 7));
    });
}
