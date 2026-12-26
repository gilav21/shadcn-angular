import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, afterNextRender, booleanAttribute, computed, contentChild, contentChildren, effect, inject, input, model, output, untracked, viewChild } from '@angular/core';
import { cn } from '../../lib/utils';
import { createLocaleBindings, provideComponentLocale } from '../../lib/i18n';
import type { LocaleInput } from '../../lib/i18n';
import type { OverlapConfig, SchedulerAdapter, SchedulerItemType, SchedulerMarking, SchedulerRule, SchedulerViolation, Weekday, Occurrence, RulesOptions } from '../../lib/scheduler';
import { SCHEDULER_LOCALES } from './scheduler.locales';
import type { SchedulerLocale } from './scheduler.locales';
import { shortcutOf } from './scheduler.keyboard';
import type { SchedulerShortcut } from './scheduler.keyboard';
import type { ShownConflict } from './scheduler.conflicts';
import { SchedulerStore } from './scheduler.store';
import type { SchedulerSource } from './scheduler.store';
import type { SchedulerBlock, SchedulerCalendar, SchedulerEventClick, SchedulerFilter, SchedulerSlot, SchedulerTimeSlot, SchedulerHours, SchedulerRange, SchedulerSlotClick, SchedulerView } from './scheduler.types';
import { instantOfWall, isoDay, toDayStamp } from './scheduler.utils';
import { SchedulerDayHeaderDirective } from './sub/scheduler-day-header.directive';
import { SchedulerEventDirective } from './sub/scheduler-event.directive';
import { SchedulerItemDirective } from './sub/scheduler-item.directive';
import { SheetComponent, SheetContentComponent } from '../sheet';
import { SchedulerAgendaComponent } from './sub/scheduler-agenda.component';
import { SchedulerMonthComponent } from './sub/scheduler-month.component';
import { SchedulerSidePanelComponent } from './sub/scheduler-side-panel.component';
import { SchedulerYearComponent } from './sub/scheduler-year.component';
import { SchedulerTimeGridComponent } from './sub/scheduler-time-grid.component';
import { SchedulerToolbarComponent } from './sub/scheduler-toolbar.component';

const TIME_GRID_VIEWS: readonly SchedulerView[] = ['day', 'week', 'workWeek', 'days'];
const ALL_VIEWS: readonly SchedulerView[] = [...TIME_GRID_VIEWS, 'month', 'year', 'agenda'];

/** Below this width the scheduler lays out for a phone. */
const NARROW = 640;

/** A swipe is a quick, mostly sideways drag of at least this many px; anything else is a scroll or a tap. */
const SWIPE = 60;
const SWIPE_MS = 800;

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
    imports: [SheetComponent, SheetContentComponent, SchedulerToolbarComponent, SchedulerTimeGridComponent, SchedulerMonthComponent, SchedulerYearComponent, SchedulerAgendaComponent, SchedulerSidePanelComponent],
    providers: [SchedulerStore, provideComponentLocale(() => SchedulerComponent)],
    templateUrl: './scheduler.component.html',
    styleUrl: './scheduler.component.css',
    host: {
        '[class]': 'classes()',
        '[attr.dir]': 'dir()',
        'data-slot': 'scheduler',
        '(keydown)': 'onKey($event)',
    },
})
export class SchedulerComponent<T = unknown> {
    protected readonly store = inject<SchedulerStore<T>>(SchedulerStore);
    private readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    private readonly injector = inject(Injector);
    private touch?: { x: number; y: number; at: number };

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
    /** The view a narrow scheduler opens in, in place of the default week, where `views` offers it. */
    readonly mobileView = input<SchedulerView>('days');
    /** The most columns the `days` view shows while narrow. */
    readonly mobileDayCount = input(3);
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
    /** What must hold; items that break a marking level are flagged. With none, the calendar is a plain one. */
    readonly rules = input<readonly SchedulerRule<T>[]>([]);
    /** Shorthand for double-booking rules: `{ worker: 'block', room: { markAt: 3 } }`. */
    readonly overlap = input<OverlapConfig>();
    /** Periods nothing can be booked in: drawn hatched, and their slots cannot be activated. */
    readonly blocks = input<readonly SchedulerBlock[]>([]);
    /** Shaded, blocked and skipping periods; blocks and shades scoped to keys show only where those are asked for. */
    readonly markings = input<readonly SchedulerMarking[]>([]);
    /** Draws the occurrences a `skip` marking cancels as ghosts. */
    readonly showSkipped = input(false, { transform: booleanAttribute });
    /** The dates your `items` cover. Conflicts whose rule reads further are labelled as partial. */
    readonly loadedRange = input<SchedulerRange>();
    /** Every key of a dimension, so rules can judge those with no items (an uncovered ward). */
    readonly ruleKeys = input<RulesOptions<T>['keys']>();
    /** The record of a key, read by `{ fromKey }` bounds (a worker's contract hours). */
    readonly ruleKeyData = input<RulesOptions<T>['keyData']>();
    /** Per dimension, the only keys to show: `{ worker: ['w-3'] }`. */
    readonly filter = input<SchedulerFilter>({});
    /** A dimension whose keys give items their colour, in place of the item type. */
    readonly colorBy = input<string>();
    /** The dimension the side panel lists and switches on and off; `calendars` names and colours its keys. */
    readonly sideList = input('calendar');
    /** Named periods that replace the equal slots of the time grid. */
    readonly timeSlots = input<readonly SchedulerTimeSlot[]>([]);
    /** Classes for an item, by whatever your own data says of it. */
    readonly itemClass = input<(occurrence: Occurrence<T>, violations: readonly SchedulerViolation[]) => string>();
    /** Classes for a slot of the time grid, its all-day cells and the days of the month. */
    readonly slotClass = input<(slot: SchedulerSlot) => string>();
    readonly class = input('');

    /** The visible period, `end` exclusive; emitted on first render and on every change of it. */
    readonly rangeChange = output<SchedulerRange>();
    readonly eventClick = output<SchedulerEventClick<T>>();
    readonly slotClick = output<SchedulerSlotClick>();
    /** What the rules find in the visible period, on first render and when it changes. */
    readonly violationsChange = output<readonly SchedulerViolation[]>();
    /** A calendar was switched on or off in the side panel. */
    readonly calendarsChange = output<SchedulerCalendar[]>();

    private readonly i18n = createLocaleBindings(this.locale, SCHEDULER_LOCALES);
    protected readonly dir = this.i18n.dir;

    private readonly eventTemplate = contentChild(SchedulerEventDirective);
    private readonly itemTemplates = contentChildren(SchedulerItemDirective);
    private readonly dayHeader = contentChild(SchedulerDayHeaderDirective);
    private readonly timeGrid = viewChild(SchedulerTimeGridComponent);
    protected readonly toolbar = contentChild(SchedulerToolbarComponent, { descendants: false });

    protected readonly isTimeGrid = computed(() => TIME_GRID_VIEWS.includes(this.view()));
    protected readonly announcement = this.store.title;
    protected readonly current = computed(() => this.view());

    protected readonly classes = computed(() =>
        cn('bg-background text-foreground flex h-[480px] w-full min-w-0 flex-col overflow-hidden rounded-lg border sm:h-[600px] md:h-[720px]', this.class()),
    );

    constructor() {
        this.store.connect(this.source());
        const destroy = inject(DestroyRef);
        afterNextRender(() => this.watchWidth(destroy));

        let shown: number | undefined;
        effect(() => {
            const day = this.store.day();
            untracked(() => {
                if (shown !== undefined && day !== shown) {
                    this.store.leavePick(day);
                    // A day picked in the phone's side panel is why it was opened.
                    this.store.panelOpen.set(false);
                }
                shown = day;
            });
        });

        let reported = '';
        effect(() => {
            const violations = this.store.conflicts().map(each => each.violation);
            const found = violations.map(each => `${each.instanceId}:${each.value}:${each.severity}:${each.occurrenceKeys.join()}`).join(';');
            if (found === reported) return;
            reported = found;
            untracked(() => this.violationsChange.emit(violations));
        });

        effect(() => {
            const sought = this.store.sought();
            if (sought) untracked(() => this.focusItem(sought));
        });

        effect(() => {
            const { start, end } = this.store.period();
            const zone = this.store.zone();
            untracked(() => this.rangeChange.emit({ start: new Date(instantOfWall(start, zone)), end: new Date(instantOfWall(end, zone)) }));
        });
    }

    /** The inputs and outputs as the store reads them. */
    private source(): SchedulerSource<T> {
        return {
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
            mobileDayCount: this.mobileDayCount,
            sidePanel: this.sidePanel,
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
            rules: this.rules,
            overlap: this.overlap,
            blocks: this.blocks,
            markings: this.markings,
            showSkipped: this.showSkipped,
            loadedRange: this.loadedRange,
            ruleKeys: this.ruleKeys,
            ruleKeyData: this.ruleKeyData,
            filter: this.filter,
            colorBy: this.colorBy,
            sideList: this.sideList,
            timeSlots: this.timeSlots,
            itemClass: this.itemClass,
            slotClass: this.slotClass,
            t: this.i18n.t,
            eventTemplate: computed(() => this.eventTemplate()?.template),
            itemTemplates: computed(() => new Map(this.itemTemplates().map(each => [each.uiSchedulerItem(), each.template]))),
            dayHeaderTemplate: computed(() => this.dayHeader()?.template),
            eventClick: click => this.eventClick.emit(click),
            slotClick: click => this.slotClick.emit(click),
            calendarsChange: calendars => this.calendarsChange.emit(calendars),
        };
    }

    /** The first of `keys` the view shows, brought into sight. */
    private focusItem(conflict: ShownConflict): void {
        afterNextRender(() => {
            const keys = conflict.violation.occurrenceKeys;
            const blocks = Array.from(this.element.querySelectorAll<HTMLElement>('[data-slot="scheduler-view"] [data-occurrence]'));
            const target = blocks.find(each => keys.includes(each.dataset['occurrence'] ?? ''));
            if (!target) {
                this.store.revealConflict(conflict);
                return;
            }
            target.scrollIntoView({ block: 'center', inline: 'nearest' });
            target.focus({ preventScroll: true });
        }, { injector: this.injector });
    }

    protected onKey(event: KeyboardEvent): void {
        const shortcut = this.store.panelOpen() ? undefined : shortcutOf(event);
        if (!shortcut || !this.run(shortcut, event.target as HTMLElement)) return;
        event.preventDefault();
    }

    /** False for a view that is not offered. */
    private run(shortcut: SchedulerShortcut, target: HTMLElement): boolean {
        const fromView = target.closest('[data-slot="scheduler-view"]') !== null;
        if (fromView && this.scrolls(shortcut)) return false;
        if (shortcut === 'today') this.store.goToday();
        else if (shortcut === 'previousPeriod') this.store.step(-1);
        else if (shortcut === 'nextPeriod') this.store.step(1);
        else if (this.views().includes(shortcut)) this.showView(shortcut, target);
        else return false;
        if (fromView) this.keepFocus();
        return true;
    }

    /** The agenda and the year are long pages: inside them the Page keys scroll, as anywhere. */
    private scrolls(shortcut: SchedulerShortcut): boolean {
        const paging = shortcut === 'previousPeriod' || shortcut === 'nextPeriod';
        return paging && (this.view() === 'agenda' || this.view() === 'year');
    }

    /** The view opens around the day the keyboard is on. */
    private showView(view: SchedulerView, target: HTMLElement): void {
        const date = target.closest<HTMLElement>('[data-cell]')?.dataset['date'];
        if (date && date !== isoDay(this.store.day())) this.store.goToDay(toDayStamp(date, this.store.zone()));
        this.store.setView(view);
    }

    /** A new period or view replaces the cell that had focus: move to the new one, so the keys keep working. */
    private keepFocus(): void {
        afterNextRender(() => {
            const view = this.element.querySelector<HTMLElement>('[data-slot="scheduler-view"]');
            const stop = '[data-cell][tabindex="0"]';
            const next = view?.querySelector<HTMLElement>(`${stop}[data-date="${isoDay(this.store.day())}"]`) ?? view?.querySelector<HTMLElement>(stop);
            (next ?? view)?.focus();
        }, { injector: this.injector });
    }

    protected swipeStart(event: TouchEvent): void {
        const finger = event.touches[0];
        // The list behind "+N more" sits inside the month, but dragging over it is not a swipe of it.
        const own = event.touches.length === 1 && !(event.target as Element).closest('[data-slot="scheduler-more"]');
        this.touch = own ? { x: finger.clientX, y: finger.clientY, at: event.timeStamp } : undefined;
    }

    protected swipeEnd(event: TouchEvent): void {
        const start = this.touch;
        this.touch = undefined;
        if (!start || event.timeStamp - start.at > SWIPE_MS) return;
        const finger = event.changedTouches[0];
        const dx = finger.clientX - start.x;
        if (Math.abs(dx) < SWIPE || Math.abs(dx) < 2 * Math.abs(finger.clientY - start.y)) return;
        // The next period comes in from the end side.
        this.store.step((dx < 0) === this.store.rtl() ? -1 : 1);
    }

    protected swipeCancel(): void {
        this.touch = undefined;
    }

    private watchWidth(destroy: DestroyRef): void {
        let measured = false;
        const measure = (): void => {
            // Zero while hidden (an inactive tab, a closed accordion): not a width to lay out for.
            const width = this.element.clientWidth;
            if (width === 0) return;
            this.store.narrow.set(width < NARROW);
            // A wide layout has no sheet; left open it would swallow the keys and come back later.
            if (width >= NARROW) this.store.panelOpen.set(false);
            if (!measured) this.giveWayToNarrow();
            measured = true;
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(this.element);
        destroy.onDestroy(() => observer.disconnect());
    }

    /** Only the default view gives way, and only once: a later rotation must not undo a choice. */
    private giveWayToNarrow(): void {
        const view = this.mobileView();
        if (this.store.narrow() && this.view() === 'week' && this.views().includes(view)) this.view.set(view);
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
