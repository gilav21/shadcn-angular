import { ChangeDetectionStrategy, Component, booleanAttribute, computed, contentChild, contentChildren, effect, inject, input, model, output, untracked, viewChild } from '@angular/core';
import { cn } from '../../lib/utils';
import { createLocaleBindings, provideComponentLocale } from '../../lib/i18n';
import type { LocaleInput } from '../../lib/i18n';
import type { SchedulerAdapter, SchedulerItemType, Weekday } from '../../lib/scheduler';
import { SCHEDULER_LOCALES } from './scheduler.locales';
import type { SchedulerLocale } from './scheduler.locales';
import { SchedulerStore } from './scheduler.store';
import type { SchedulerSource } from './scheduler.store';
import type { SchedulerCalendar, SchedulerEventClick, SchedulerHours, SchedulerRange, SchedulerSlotClick, SchedulerView } from './scheduler.types';
import { instantOfWall, toDayStamp } from './scheduler.utils';
import { SchedulerDayHeaderDirective } from './sub/scheduler-day-header.directive';
import { SchedulerEventDirective } from './sub/scheduler-event.directive';
import { SchedulerItemDirective } from './sub/scheduler-item.directive';
import { SchedulerAgendaComponent } from './sub/scheduler-agenda.component';
import { SchedulerMonthComponent } from './sub/scheduler-month.component';
import { SchedulerSidePanelComponent } from './sub/scheduler-side-panel.component';
import { SchedulerYearComponent } from './sub/scheduler-year.component';
import { SchedulerTimeGridComponent } from './sub/scheduler-time-grid.component';
import { SchedulerToolbarComponent } from './sub/scheduler-toolbar.component';

const TIME_GRID_VIEWS: readonly SchedulerView[] = ['day', 'week', 'workWeek', 'days'];
const ALL_VIEWS: readonly SchedulerView[] = [...TIME_GRID_VIEWS, 'month', 'year', 'agenda'];

/**
 * A calendar over your own objects: bind `items`, and an `adapter` when they
 * are not `SchedulerEvent`s. It displays and navigates; it does not edit, and
 * it loads nothing — fetch in response to `rangeChange`.
 *
 * @example
 * <ui-scheduler [items]="events()" [(view)]="view" [(date)]="date" (rangeChange)="load($event)" />
 */
@Component({
    selector: 'ui-scheduler',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [SchedulerToolbarComponent, SchedulerTimeGridComponent, SchedulerMonthComponent, SchedulerYearComponent, SchedulerAgendaComponent, SchedulerSidePanelComponent],
    providers: [SchedulerStore, provideComponentLocale(() => SchedulerComponent)],
    templateUrl: './scheduler.component.html',
    styleUrl: './scheduler.component.css',
    host: {
        '[class]': 'classes()',
        '[attr.dir]': 'dir()',
        'data-slot': 'scheduler',
    },
})
export class SchedulerComponent<T = unknown> {
    private readonly store = inject<SchedulerStore<T>>(SchedulerStore);

    readonly items = input<readonly T[]>([]);
    /** Where the scheduler finds start, end and the rest in your items. Default: the `SchedulerEvent` shape. */
    readonly adapter = input<SchedulerAdapter<T>>();
    readonly itemTypes = input<readonly SchedulerItemType<T>[]>([]);
    readonly view = model<SchedulerView>('week');
    /** The day the view is built around: `YYYY-MM-DD`, or an instant read in the display zone. Navigating sets the former. */
    readonly date = model<Date | string>(new Date());
    /**
     * Separate days shown side by side, as `YYYY-MM-DD`: Ctrl/Cmd+click or a
     * long press in the side panel's mini month. Used by the `day` view when
     * there are at least two.
     */
    readonly selectedDays = model<readonly string[]>([]);
    /** The views the switcher offers. */
    readonly views = input<readonly SchedulerView[]>(ALL_VIEWS);
    /** Calendars the items belong to: their colours, and the list of the side panel. */
    readonly calendars = input<readonly SchedulerCalendar[]>([]);
    /** A mini month and the calendar list beside the views. Hidden where the scheduler is narrow. */
    readonly sidePanel = input(false, { transform: booleanAttribute });
    /** ISO week numbers in the month view. */
    readonly showWeekNumbers = input(false, { transform: booleanAttribute });
    /** Days of the `days` view, 1–7. */
    readonly dayCount = input(3);
    readonly agendaDays = input(30);
    /** IANA zone the calendar is drawn in. Default: the browser's. */
    readonly timeZone = input<string>();
    /** A second hour gutter in this zone. */
    readonly secondaryTimeZone = input<string>();
    /** 0 = Sunday. Default: the locale's. */
    readonly weekStartsOn = input<Weekday>();
    /** 0 = Sunday. Default: the days outside the locale's weekend. */
    readonly workingDays = input<readonly number[]>();
    readonly workingHours = input<SchedulerHours>({ start: '09:00', end: '17:00' });
    /** Minutes per slot. */
    readonly slotDuration = input(30);
    /** Pixels per hour row. Default: from the density. */
    readonly hourHeight = input<number>();
    readonly minTime = input('00:00');
    readonly maxTime = input('24:00');
    /** `HH:mm` at the top of the grid when it opens. Default: the start of the working hours. */
    readonly scrollTime = input<string>();
    readonly locale = input<LocaleInput<SchedulerLocale>>();
    readonly class = input('');

    /** The visible period, `end` exclusive; emitted on first render and on every change of it. */
    readonly rangeChange = output<SchedulerRange>();
    readonly eventClick = output<SchedulerEventClick<T>>();
    readonly slotClick = output<SchedulerSlotClick>();
    /** A calendar was switched on or off in the side panel. */
    readonly calendarsChange = output<SchedulerCalendar[]>();

    private readonly i18n = createLocaleBindings(this.locale, SCHEDULER_LOCALES);
    protected readonly dir = this.i18n.dir;

    private readonly eventTemplate = contentChild(SchedulerEventDirective);
    private readonly itemTemplates = contentChildren(SchedulerItemDirective);
    private readonly dayHeader = contentChild(SchedulerDayHeaderDirective);
    private readonly timeGrid = viewChild(SchedulerTimeGridComponent);

    protected readonly isTimeGrid = computed(() => TIME_GRID_VIEWS.includes(this.view()));
    protected readonly announcement = this.store.title;
    protected readonly current = computed(() => this.view());

    protected readonly classes = computed(() =>
        cn('bg-background text-foreground flex h-[480px] w-full min-w-0 flex-col overflow-hidden rounded-lg border sm:h-[600px] md:h-[720px]', this.class()),
    );

    constructor() {
        const source: SchedulerSource<T> = {
            items: this.items,
            adapter: this.adapter,
            itemTypes: this.itemTypes,
            view: this.view,
            date: this.date,
            selectedDays: this.selectedDays,
            views: this.views,
            calendars: this.calendars,
            showWeekNumbers: this.showWeekNumbers,
            dayCount: this.dayCount,
            agendaDays: this.agendaDays,
            timeZone: this.timeZone,
            secondaryTimeZone: this.secondaryTimeZone,
            weekStartsOn: this.weekStartsOn,
            workingDays: this.workingDays,
            workingHours: this.workingHours,
            slotDuration: this.slotDuration,
            hourHeight: this.hourHeight,
            minTime: this.minTime,
            maxTime: this.maxTime,
            scrollTime: this.scrollTime,
            locale: this.locale,
            t: this.i18n.t,
            eventTemplate: computed(() => this.eventTemplate()?.template),
            itemTemplates: computed(() => new Map(this.itemTemplates().map(each => [each.uiSchedulerItem(), each.template]))),
            dayHeaderTemplate: computed(() => this.dayHeader()?.template),
            eventClick: click => this.eventClick.emit(click),
            slotClick: click => this.slotClick.emit(click),
            calendarsChange: calendars => this.calendarsChange.emit(calendars),
        };
        this.store.connect(source);

        let shown: number | undefined;
        effect(() => {
            const day = this.store.day();
            untracked(() => {
                if (shown !== undefined && day !== shown) this.store.leavePick(day);
                shown = day;
            });
        });

        effect(() => {
            const { start, end } = this.store.period();
            const zone = this.store.zone();
            untracked(() => this.rangeChange.emit({ start: new Date(instantOfWall(start, zone)), end: new Date(instantOfWall(end, zone)) }));
        });
    }

    today(): void {
        this.store.goToday();
    }

    next(): void {
        this.store.step(1);
    }

    previous(): void {
        this.store.step(-1);
    }

    goToDate(date: Date | string, view?: SchedulerView): void {
        if (view) this.view.set(view);
        this.store.goToDay(toDayStamp(date, this.store.zone()));
    }

    /** Scrolls the time grid so `time` (`HH:mm`) is at its top. */
    scrollToTime(time: string): void {
        this.timeGrid()?.scrollToTime(time);
    }
}
