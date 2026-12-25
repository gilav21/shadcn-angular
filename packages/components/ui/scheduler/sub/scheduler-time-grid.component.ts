import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, inject, input, linkedSignal, viewChild } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { cn } from '../../../lib/utils';
import { focusAfterRender, hasModifier, sideStep } from '../scheduler.keyboard';
import { SchedulerStore } from '../scheduler.store';
import { DAY, bannerBars, clockMinutes, dayColumn, markingBands, instantOfWall, isoDay, wallOf } from '../scheduler.utils';
import { SchedulerEventBlockComponent } from './scheduler-event-block.component';

const MINUTE = 60_000;

/** The day, week, work week and N-day views: an all-day row over hour columns. */
@Component({
    selector: 'ui-scheduler-time-grid',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [NgTemplateOutlet, SchedulerEventBlockComponent],
    templateUrl: './scheduler-time-grid.component.html',
    styleUrl: './scheduler-time-grid.component.css',
})
export class SchedulerTimeGridComponent {
    readonly class = input('');

    protected readonly classes = computed(() => cn(this.class()));
    protected readonly store = inject(SchedulerStore);
    private readonly scroller = viewChild.required<ElementRef<HTMLElement>>('scroller');
    private readonly body = viewChild.required<ElementRef<HTMLElement>>('body');
    private readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    private readonly injector = inject(Injector);

    protected readonly columns = computed(() => {
        const wall = this.store.wall();
        const hours = this.store.hours();
        const markings = this.store.wallMarkings();
        return this.store.days().map(day => ({
            ...dayColumn(wall, day, hours),
            markings: markingBands(markings, day, hours),
            header: this.store.dayHeader(day),
            name: this.store.dayName(day),
            working: this.store.viewOptions().workingDays.includes(new Date(day).getUTCDay()),
        }));
    });

    protected readonly banners = computed(() => bannerBars(this.store.wall(), this.store.days()));

    protected readonly lanes = computed(() => this.banners().reduce((most, bar) => Math.max(most, bar.lane + 1), 0));

    /** Hours the grid spans: its height is this many hour rows. */
    protected readonly hourCount = computed(() => (this.store.hours().max - this.store.hours().min) / 60);

    /** Minutes per slot, as drawn and as reported. */
    private readonly slot = computed(() => Math.max(5, this.store.inputs.slotDuration() || 30));

    /** A line at every slot boundary; the ones on the hour are drawn stronger. */
    protected readonly lines = computed(() => {
        const { min, max } = this.store.hours();
        const step = this.slot();
        const count = Math.ceil((max - min) / step);
        return Array.from({ length: count }, (...[, index]) => {
            const minute = min + index * step;
            return { top: ((minute - min) / (max - min)) * 100, hour: minute % 60 === 0 };
        });
    });

    protected readonly hourLabels = computed(() => {
        const { min, max } = this.store.hours();
        const format = this.store.formatter({ hour: 'numeric' });
        const zone = this.store.zone();
        const secondary = this.store.secondaryZone();
        // One gutter serves every column. The middle day speaks for most of them in a week with a clock change.
        const days = this.store.days();
        const day = days[Math.floor(days.length / 2)];
        const first = Math.ceil(min / 60);
        return Array.from({ length: Math.max(0, Math.ceil(max / 60) - first) }, (...[, index]) => {
            const minute = (first + index) * 60;
            const wall = day + minute * MINUTE;
            const hour = format.format(wall);
            return {
                top: ((minute - min) / (max - min)) * 100,
                // A 24-hour locale writes the hour alone as "15", which does not read as a time.
                text: /^\d+$/.test(hour) ? this.store.time(wall) : hour,
                secondary: secondary ? this.store.time(wallOf(instantOfWall(wall, zone), secondary)) : '',
            };
        });
    });

    protected readonly zoneNames = computed(() => {
        const secondary = this.store.secondaryZone();
        return secondary ? { primary: this.zoneName(this.store.zone()), secondary: this.zoneName(secondary) } : undefined;
    });

    /** The working hours as percentages of the column, for the shading around them. */
    protected readonly working = computed(() => {
        const { min, max } = this.store.hours();
        const hours = this.store.inputs.workingHours();
        const percent = (minute: number): number => ((Math.min(max, Math.max(min, minute)) - min) / (max - min)) * 100;
        return { start: percent(clockMinutes(hours.start, min)), end: percent(clockMinutes(hours.end, max)) };
    });

    /** The current-time line: today's column and the height in it, when both are visible. */
    protected readonly nowLine = computed(() => {
        const wall = wallOf(this.store.now(), this.store.zone());
        const day = Math.floor(wall / DAY) * DAY;
        const { min, max } = this.store.hours();
        const minute = (wall - day) / MINUTE;
        return minute >= min && minute <= max ? { day, top: ((minute - min) / (max - min)) * 100 } : undefined;
    });

    /**
     * Where the keyboard is: a day, and the minute its slot starts (`null` is the
     * all-day row). The row outlives a change of days; the day does not.
     */
    private readonly cursor = linkedSignal<readonly number[], { day?: number; minute: number | null }>({
        source: () => this.store.days(),
        computation: (...[, previous]) => ({ minute: previous ? previous.value.minute : this.workingStart() }),
    });

    /** The one tab stop of the grid. */
    protected readonly active = computed(() => {
        const days = this.store.days();
        const { day, minute } = this.cursor();
        const date = this.store.day();
        const fallback = days.includes(date) ? date : days[0];
        return { day: day !== undefined && days.includes(day) ? day : fallback, minute };
    });

    /** The slot the keyboard is on, as percentages of the column. */
    protected readonly cursorBox = computed(() => {
        const { minute } = this.active();
        if (minute === null) return undefined;
        const { min, max } = this.store.hours();
        const length = Math.min(this.slot(), max - minute);
        return { top: ((minute - min) / (max - min)) * 100, height: (length / (max - min)) * 100 };
    });

    /** Focus by Tab or pointer moves the cursor to that cell. */
    protected enter(day: number, allDay: boolean): void {
        const { minute } = this.cursor();
        this.cursor.set({ day, minute: allDay ? null : minute ?? this.workingStart() });
    }

    protected onKey(event: KeyboardEvent, day: number): void {
        // The events inside a cell keep their own keys.
        if (event.target !== event.currentTarget || hasModifier(event)) return;
        const days = this.store.days();
        const index = days.indexOf(day);
        const side = sideStep(event.key, this.store.rtl());
        if (side !== 0) this.toColumn(index + side);
        else if (event.key === 'Home') this.toColumn(0);
        else if (event.key === 'End') this.toColumn(days.length - 1);
        else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') this.toRow(day, event.key === 'ArrowUp' ? -1 : 1);
        else return;
        event.preventDefault();
    }

    /** A column past either edge is in the period beside this one. */
    private toColumn(index: number): void {
        const past = index < 0 || index >= this.store.days().length;
        if (past) this.store.step(index < 0 ? -1 : 1);
        const edge = index < 0 ? -1 : 0;
        const day = this.store.days().at(past ? edge : index) ?? this.store.day();
        this.store.notice.set('');
        this.focus(day, this.cursor().minute);
    }

    /** Up and down the slots; above the first one is the all-day row. */
    private toRow(day: number, direction: 1 | -1): void {
        const { min, max } = this.store.hours();
        const { minute } = this.cursor();
        const slot = this.slot();
        let next: number | null;
        if (minute === null) {
            next = direction > 0 ? min : null;
        } else {
            const to = minute + direction * slot;
            next = to < min ? null : Math.min(to, min + (Math.ceil((max - min) / slot) - 1) * slot);
        }
        this.store.notice.set(next === null ? this.store.t().allDay : this.store.time(day + next * MINUTE));
        this.focus(day, next);
        if (next !== null) afterNextRender(() => this.element.querySelector('[data-slot="scheduler-cursor"]')?.scrollIntoView({ block: 'nearest' }), { injector: this.injector });
    }

    private focus(day: number, minute: number | null): void {
        this.cursor.set({ day, minute });
        const slot = minute === null ? 'scheduler-all-day-cell' : 'scheduler-column';
        focusAfterRender(this.element, `[data-slot="${slot}"][data-date="${isoDay(day)}"]`, this.injector);
    }

    private workingStart(): number {
        const { min } = this.store.hours();
        return this.slotStart(clockMinutes(this.store.inputs.workingHours().start, min));
    }

    constructor() {
        const destroyRef = inject(DestroyRef);
        afterNextRender(() => {
            this.startClock(destroyRef);
            this.scrollToTime(this.store.inputs.scrollTime() ?? this.store.inputs.workingHours().start);
        });
    }

    /** Scrolls the grid so `time` (`HH:mm`) is at its top. */
    scrollToTime(time: string): void {
        const { min, max } = this.store.hours();
        const body = this.body().nativeElement;
        const share = (clockMinutes(time, min) - min) / (max - min);
        // Room for the hour label, which sits centred on its line.
        this.scroller().nativeElement.scrollTop = Math.max(0, share * body.offsetHeight - 8);
    }

    /** Enter on a day column: the slot the keyboard is on. */
    protected activateDay(day: number): void {
        this.activateSlotAt(day, this.cursor().minute ?? this.workingStart());
    }

    /** A click or tap on a day column: the slot under the pointer. */
    protected activateAt(event: MouseEvent, day: number): void {
        const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
        const { min, max } = this.store.hours();
        const minute = this.slotStart(min + ((event.clientY - box.top) / box.height) * (max - min));
        this.cursor.set({ day, minute });
        this.activateSlotAt(day, minute);
    }

    /** The start of the drawn slot holding `minute`: slots are counted from the first visible hour. */
    private slotStart(minute: number): number {
        const { min, max } = this.store.hours();
        const slot = this.slot();
        const last = min + (Math.ceil((max - min) / slot) - 1) * slot;
        return Math.min(last, Math.max(min, min + Math.floor((minute - min) / slot) * slot));
    }

    private activateSlotAt(day: number, minute: number): void {
        const start = this.slotStart(minute);
        this.store.activateSlot(day + start * MINUTE, day + Math.min(this.store.hours().max, start + this.slot()) * MINUTE, false);
    }

    protected activateAllDay(day: number): void {
        this.store.activateSlot(day, day + DAY, true);
    }

    private zoneName(zone: string): string {
        const parts = new Intl.DateTimeFormat(this.store.localeCode(), { timeZone: zone, timeZoneName: 'short' }).formatToParts(this.store.now());
        return parts.find(part => part.type === 'timeZoneName')?.value ?? zone;
    }

    /** One timer aligned to the next minute, none while the tab is hidden. */
    private startClock(destroyRef: DestroyRef): void {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const tick = (): void => {
            clearTimeout(timer);
            if (document.hidden) return;
            this.store.now.set(Date.now());
            timer = setTimeout(tick, MINUTE - (Date.now() % MINUTE));
        };
        tick();
        document.addEventListener('visibilitychange', tick);
        destroyRef.onDestroy(() => {
            clearTimeout(timer);
            document.removeEventListener('visibilitychange', tick);
        });
    }
}
