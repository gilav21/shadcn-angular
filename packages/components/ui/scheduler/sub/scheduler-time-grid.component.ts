import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, computed, inject, input, viewChild } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { cn } from '../../../lib/utils';
import { SchedulerStore } from '../scheduler.store';
import { DAY, bannerBars, clockMinutes, dayColumn, instantOfWall, wallOf } from '../scheduler.utils';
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

    protected readonly columns = computed(() => {
        const wall = this.store.wall();
        const hours = this.store.hours();
        return this.store.days().map(day => ({
            ...dayColumn(wall, day, hours),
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

    /** Enter on a day column: the first working slot of that day. */
    protected activateDay(day: number): void {
        this.activateSlotAt(day, clockMinutes(this.store.inputs.workingHours().start, this.store.hours().min));
    }

    /** A click or tap on a day column: the slot under the pointer. */
    protected activateAt(event: MouseEvent, day: number): void {
        const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
        const { min, max } = this.store.hours();
        this.activateSlotAt(day, min + ((event.clientY - box.top) / box.height) * (max - min));
    }

    /** The drawn slot holding `minute`: slots are counted from the first visible hour. */
    private activateSlotAt(day: number, minute: number): void {
        const { min, max } = this.store.hours();
        const slot = this.slot();
        const last = min + (Math.ceil((max - min) / slot) - 1) * slot;
        const start = Math.min(last, Math.max(min, min + Math.floor((minute - min) / slot) * slot));
        this.store.activateSlot(day + start * MINUTE, day + Math.min(max, start + slot) * MINUTE, false);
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
