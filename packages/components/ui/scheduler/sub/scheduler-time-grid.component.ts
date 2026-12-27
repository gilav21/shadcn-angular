import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, inject, input, linkedSignal, signal, viewChild } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { PopoverComponent, PopoverContentComponent, PopoverTriggerComponent } from '../../popover';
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
    imports: [NgTemplateOutlet, PopoverComponent, PopoverContentComponent, PopoverTriggerComponent, SchedulerEventBlockComponent],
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
            styled: this.slotStyles(day),
            allDayClass: this.store.slotClass(day, day + DAY, true),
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

    /** The slots of a day in minutes: the named periods, else equal ones from the first visible hour. */
    private readonly slots = computed(() => {
        const { min, max } = this.store.hours();
        const periods = this.store.periods();
        if (periods.length > 0) return periods.filter(each => each.end > min && each.start < max).map(each => ({ start: Math.max(min, each.start), end: Math.min(max, each.end) }));
        const step = this.slot();
        return Array.from({ length: Math.ceil((max - min) / step) }, (...[, index]) => ({ start: min + index * step, end: Math.min(max, min + (index + 1) * step) }));
    });

    /** A line at every slot boundary; the ones on the hour are drawn stronger. */
    protected readonly lines = computed(() => {
        const { min, max } = this.store.hours();
        const named = this.store.periods().length > 0;
        const edges = this.slots().flatMap(each => (named ? [each.start, each.end] : [each.start]));
        return [...new Set(edges)].map(minute => ({ top: this.percent(minute), hour: named || minute % 60 === 0 })).filter(line => line.top < 100 && max > min);
    });

    /** The time between named periods, which nothing can be picked in. */
    protected readonly breaks = computed(() => {
        if (this.store.periods().length === 0) return [];
        const { min, max } = this.store.hours();
        const slots = this.slots();
        return [{ start: min, end: min }, ...slots, { start: max, end: max }].flatMap((each, index, list) => {
            const next = list[index + 1];
            return next && next.start > each.end ? [{ top: this.percent(each.end), height: this.percent(next.start) - this.percent(each.end) }] : [];
        });
    });

    private percent(minute: number): number {
        const { min, max } = this.store.hours();
        return ((minute - min) / (max - min)) * 100;
    }

    /** The slots of `day` the developer gave a class. */
    private slotStyles(day: number): { top: number; height: number; className: string }[] {
        if (!this.store.inputs.slotClass()) return [];
        return this.slots().flatMap(({ start, end }) => {
            const className = this.store.slotClass(day + start * MINUTE, day + end * MINUTE, false);
            return className ? [{ top: this.percent(start), height: this.percent(end) - this.percent(start), className }] : [];
        });
    }

    protected readonly hourLabels = computed(() => {
        const { min, max } = this.store.hours();
        const periods = this.store.periods();
        if (periods.length > 0) {
            return periods.filter(each => each.end > min && each.start < max).map(each => ({
                top: this.percent(Math.max(min, each.start)),
                // An unnamed slot has no label to fit: its time is drawn like an hour's.
                height: each.label ? this.percent(Math.min(max, each.end)) - this.percent(Math.max(min, each.start)) : undefined,
                name: each.label,
                text: this.store.time(each.start * MINUTE),
                range: `${this.store.time(each.start * MINUTE)} – ${this.store.time(each.end * MINUTE)}`,
                secondary: '',
            }));
        }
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
                height: undefined,
                name: '',
                range: '',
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
        const slot = this.slots().find(each => each.start === minute);
        const length = slot ? slot.end - slot.start : Math.min(this.slot(), max - minute);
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
        // Each once: slots sharing a start would be one row the arrows never leave.
        const starts = [...new Set(this.slots().map(each => each.start))];
        const { minute } = this.cursor();
        const first = starts[0] ?? this.store.hours().min;
        let next: number | null;
        if (minute === null) {
            next = direction > 0 ? first : null;
        } else {
            const to = starts.indexOf(minute) + direction;
            next = to < 0 ? null : starts[Math.min(to, starts.length - 1)];
        }
        this.store.notice.set(next === null ? this.store.t().allDay : this.slotName(day, next));
        this.focus(day, next);
        if (next !== null) afterNextRender(() => this.element.querySelector('[data-slot="scheduler-cursor"]')?.scrollIntoView({ block: 'nearest' }), { injector: this.injector });
    }

    /** Which edge of a period label its details line up with. */
    protected readonly detailsAlign = signal<'start' | 'end'>('start');

    /** The details open into the page from whichever side the gutter is on; centred, they would leave a phone screen. */
    protected alignDetails(event: Event): void {
        const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
        this.detailsAlign.set(box.left + box.width / 2 > globalThis.innerWidth / 2 ? 'end' : 'start');
    }

    /** What is said of a slot: its time, after the period's name where it has one. */
    private slotName(day: number, minute: number): string {
        const time = this.store.time(day + minute * MINUTE);
        // By start, as the slot is picked: overlapping periods both hold the minute.
        const { min } = this.store.hours();
        const period = this.store.periods().find(each => each.end > min && Math.max(min, each.start) === minute);
        return period?.label ? `${period.label}, ${time}` : time;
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
        const at = min + ((event.clientY - box.top) / box.height) * (max - min);
        // A break between periods is no slot.
        if (this.store.periods().length > 0 && !this.slots().some(each => at >= each.start && at < each.end)) return;
        const minute = this.slotStart(at);
        this.cursor.set({ day, minute });
        this.activateSlotAt(day, minute);
    }

    /** The start of the slot holding `minute`; in a break, of the one before it. */
    private slotStart(minute: number): number {
        let found = this.slots()[0]?.start ?? this.store.hours().min;
        for (const slot of this.slots()) {
            if (slot.start <= minute) found = slot.start;
        }
        return found;
    }

    private activateSlotAt(day: number, minute: number): void {
        const start = this.slotStart(minute);
        const end = this.slots().find(each => each.start === start)?.end ?? this.store.hours().max;
        this.store.activateSlot(day + start * MINUTE, day + end * MINUTE, false);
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
