import { Injectable, computed, inject, linkedSignal, signal } from '@angular/core';
import type { ModelSignal, Signal, TemplateRef } from '@angular/core';
import { SCHEDULER_EVENT_ADAPTER, assertTimeZone, parseRRule, resolveItemType, toOccurrences, weekStartFor, workingDaysFor } from '../../lib/scheduler';
import type { Occurrence, SchedulerAdapter, SchedulerItemType, Weekday } from '../../lib/scheduler';
import { UI_LOCALE_ID } from '../../lib/i18n';
import type { LocaleInput } from '../../lib/i18n';
import type { SchedulerLocale } from './scheduler.locales';
import type { SchedulerCalendar, SchedulerDay, SchedulerEventClick, SchedulerHours, SchedulerSlotClick, SchedulerView } from './scheduler.types';
import { DAY, clampDayCount, clockMinutes, dayOfWall, instantOfWall, isoDay, stepDay, toDayStamp, toWall, viewRange, visibleDays } from './scheduler.utils';
import type { DayRange, HourBounds, ViewOptions } from './scheduler.utils';

/** What the shell hands the store: its inputs, as signals. */
export interface SchedulerSource<T> {
    readonly items: Signal<readonly T[]>;
    readonly adapter: Signal<SchedulerAdapter<T> | undefined>;
    readonly itemTypes: Signal<readonly SchedulerItemType<T>[]>;
    readonly view: ModelSignal<SchedulerView>;
    readonly date: ModelSignal<Date | string>;
    readonly views: Signal<readonly SchedulerView[]>;
    readonly calendars: Signal<readonly SchedulerCalendar[]>;
    readonly showWeekNumbers: Signal<boolean>;
    readonly dayCount: Signal<number>;
    readonly agendaDays: Signal<number>;
    readonly timeZone: Signal<string | undefined>;
    readonly secondaryTimeZone: Signal<string | undefined>;
    readonly weekStartsOn: Signal<Weekday | undefined>;
    readonly workingDays: Signal<readonly number[] | undefined>;
    readonly workingHours: Signal<SchedulerHours>;
    readonly slotDuration: Signal<number>;
    readonly hourHeight: Signal<number | undefined>;
    readonly minTime: Signal<string>;
    readonly maxTime: Signal<string>;
    readonly scrollTime: Signal<string | undefined>;
    readonly locale: Signal<LocaleInput<SchedulerLocale> | undefined>;
    readonly t: Signal<SchedulerLocale>;
    readonly eventTemplate: Signal<TemplateRef<unknown> | undefined>;
    readonly itemTemplates: Signal<ReadonlyMap<string, TemplateRef<unknown>>>;
    readonly dayHeaderTemplate: Signal<TemplateRef<unknown> | undefined>;
    eventClick(click: SchedulerEventClick<T>): void;
    slotClick(click: SchedulerSlotClick): void;
    calendarsChange(calendars: SchedulerCalendar[]): void;
}

/** An occurrence as a view draws it: `occurrence` is real time, `wall` the display zone's clock. */
export interface DrawnOccurrence<T> {
    occurrence: Occurrence<T>;
    wall: Occurrence<T>;
}

const browserZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone;

const isZone = (zone: string): boolean => {
    try {
        assertTimeZone(zone);
        return true;
    } catch {
        return false;
    }
};

/** Whether `Intl` can write dates in `tag`; a malformed one (`en_US`) throws rather than answering. */
const isDateLocale = (tag: string): boolean => {
    try {
        return Intl.DateTimeFormat.supportedLocalesOf(tag).length > 0;
    } catch {
        return false;
    }
};

/**
 * The shell's state, shared with its sub-components. Everything is derived from
 * the shell's inputs; the only state of its own is the clock.
 */
@Injectable()
export class SchedulerStore<T = unknown> {
    private source!: SchedulerSource<T>;
    private readonly reported = new Set<string>();
    /** The shell's `locale`, else the app-wide one. */
    private readonly localeId = inject(UI_LOCALE_ID);

    /** The current instant; the time grid advances it once a minute. */
    readonly now = signal(Date.now());

    connect(source: SchedulerSource<T>): void {
        this.source = source;
    }

    get inputs(): SchedulerSource<T> {
        return this.source;
    }

    readonly t = computed(() => this.source.t());

    /** The BCP 47 tag dates are written in: it keeps its region (`en-GB`), which the dictionary's code does not have. */
    readonly localeCode = computed(() => (isDateLocale(this.localeId()) ? this.localeId() : this.t().code));

    readonly zone = computed(() => this.validZone(this.source.timeZone()) ?? browserZone());

    readonly secondaryZone = computed(() => this.validZone(this.source.secondaryTimeZone()));

    readonly adapter = computed<SchedulerAdapter<T>>(() => this.source.adapter() ?? (SCHEDULER_EVENT_ADAPTER as unknown as SchedulerAdapter<T>));

    readonly viewOptions = computed<ViewOptions>(() => ({
        weekStartsOn: this.source.weekStartsOn() ?? weekStartFor(this.localeCode()),
        workingDays: this.source.workingDays() ?? workingDaysFor(this.localeCode()),
        dayCount: clampDayCount(this.source.dayCount()),
        agendaDays: this.source.agendaDays(),
    }));

    readonly view = computed(() => this.source.view());

    readonly day = computed(() => toDayStamp(this.source.date(), this.zone()));

    readonly today = computed(() => toDayStamp(new Date(this.now()), this.zone()));

    readonly days = computed(() => visibleDays(this.view(), this.day(), this.viewOptions()), {
        equal: (a, b) => a.length === b.length && a.every((day, index) => day === b[index]),
    });

    readonly period = computed<DayRange>(() => viewRange(this.view(), this.day(), this.viewOptions()), {
        equal: (a, b) => a.start === b.start && a.end === b.end,
    });

    readonly hours = computed<HourBounds>(() => {
        const min = clockMinutes(this.source.minTime(), 0);
        const max = clockMinutes(this.source.maxTime(), 1440);
        return max > min ? { min, max } : { min: 0, max: 1440 };
    });

    readonly title = computed(() => {
        const { start, end } = this.period();
        const format = this.formatter(this.view() === 'year' ? { year: 'numeric' } : this.titleOptions());
        return this.view() === 'month'
            ? this.formatter({ month: 'long', year: 'numeric' }).format(this.day())
            : format.formatRange(start, end - DAY);
    });

    /** The calendar list as it was last toggled; the input wins again when it changes. */
    readonly calendars = linkedSignal(() => this.source.calendars());

    private readonly calendarById = computed(() => new Map(this.calendars().map(each => [each.id, each])));

    /** The items of the visible period, in real time and on the display clock. */
    readonly drawn = computed<DrawnOccurrence<T>[]>(() => this.expand(this.period()));

    readonly wall = computed(() => this.drawn().map(each => each.wall));

    /** The day stamps of `range` that hold at least one visible item. */
    busyDays(range: DayRange): Set<number> {
        const busy = new Set<number>();
        for (const { wall } of this.expand(range)) {
            const last = Math.min(range.end, Math.max(wall.end, wall.start + 1));
            for (let day = Math.max(range.start, dayOfWall(wall.start)); day < last; day += DAY) busy.add(day);
        }
        return busy;
    }

    toggleCalendar(id: string, visible: boolean): void {
        const next = this.calendars().map(each => (each.id === id ? { ...each, visible } : each));
        this.calendars.set(next);
        this.source.calendarsChange(next);
    }

    /** An item of switched-off calendars only is hidden; one without a calendar always shows. */
    private isShown(item: T, adapter: SchedulerAdapter<T>): boolean {
        const keys = adapter.dimensionKeys(item, 'calendar');
        return keys.length === 0 || keys.some(key => this.calendarById().get(key)?.visible !== false);
    }

    private expand({ start, end }: DayRange): DrawnOccurrence<T>[] {
        const zone = this.zone();
        const adapter = this.readable();
        const items = this.source.items().filter(item => this.isReadable(item, adapter) && this.isShown(item, adapter));
        // Two days of margin: an all-day item of a far zone is pinned to its date, which can lie outside the instants of the period.
        const range = { start: instantOfWall(start - 2 * DAY, zone), end: instantOfWall(end + 2 * DAY, zone) };
        return toOccurrences(items, adapter, range, zone).occurrences.map(occurrence => ({
            occurrence,
            wall: toWall(occurrence, zone, adapter.timeZone(occurrence.item) ?? zone),
        }));
    }

    private readonly originals = computed(() => new Map(this.drawn().map(each => [each.occurrence.key, each.occurrence])));

    /** The real-time occurrence behind a drawn one. */
    original(key: string): Occurrence<T> {
        const found = this.originals().get(key);
        if (!found) throw new Error(`Scheduler: no drawn occurrence ${key}`);
        return found;
    }

    /** A formatter for wall times and day stamps, which are both encoded as UTC. */
    formatter(options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
        return new Intl.DateTimeFormat(this.localeCode(), { ...options, timeZone: 'UTC' });
    }

    private readonly timeFormat = computed(() => this.formatter({ hour: 'numeric', minute: '2-digit' }));

    time(wall: number): string {
        return this.timeFormat().format(wall);
    }

    dayHeader(day: number): SchedulerDay {
        const weekday = this.formatter({ weekday: 'short' }).format(day);
        const dayOfMonth = this.formatter({ day: 'numeric' }).format(day);
        return { iso: isoDay(day), label: `${weekday} ${dayOfMonth}`, weekday, dayOfMonth, isToday: day === this.today() };
    }

    dayName(day: number): string {
        return this.formatter({ weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }).format(day);
    }

    /** `item.color`, else its type's colour, else its calendar's. */
    color(item: T): string {
        const own = this.adapter().get(item, 'color');
        if (typeof own === 'string' && own) return own;
        const type = resolveItemType(item, this.adapter(), this.source.itemTypes())?.color;
        const calendar = this.adapter().dimensionKeys(item, 'calendar').map(key => this.calendarById().get(key)?.color).find(Boolean);
        return type ?? calendar ?? 'var(--chart-1)';
    }

    template(item: T): TemplateRef<unknown> | undefined {
        const templates = this.source.itemTemplates();
        const type = templates.size > 0 ? resolveItemType(item, this.adapter(), this.source.itemTypes())?.id ?? this.adapter().type(item) : undefined;
        return (type === undefined ? undefined : templates.get(type)) ?? this.source.eventTemplate();
    }

    /** What an item is called by a screen reader: title, when, where, and whether it repeats. */
    describe(wall: Occurrence<T>): string {
        const t = this.t();
        const location = this.location(wall.item);
        return [this.adapter().title(wall.item), this.when(wall), location, wall.isRecurring ? t.repeats : '']
            .filter(Boolean)
            .join(', ');
    }

    location(item: T): string {
        const location = this.adapter().get(item, 'location');
        return typeof location === 'string' ? location : '';
    }

    private when(wall: Occurrence<T>): string {
        const date = this.formatter({ weekday: 'long', month: 'long', day: 'numeric' });
        if (wall.allDay) return `${date.formatRange(wall.start, wall.end - DAY)}, ${this.t().allDay}`;
        const full = this.formatter({ weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });
        return full.formatRange(wall.start, wall.end);
    }

    activate(key: string, nativeEvent: Event): void {
        this.source.eventClick({ occurrence: this.original(key), nativeEvent });
    }

    /** An empty slot, given in wall time. */
    activateSlot(start: number, end: number, allDay: boolean): void {
        const zone = this.zone();
        const from = instantOfWall(start, zone);
        // A slot the spring change skips would end where it starts.
        const to = Math.max(instantOfWall(end, zone), from + (end - start));
        this.source.slotClick({ start: new Date(from), end: new Date(to), allDay });
    }

    goToDay(day: number): void {
        // The calendar date itself: an instant would name another day in a zone further west.
        this.source.date.set(isoDay(day));
    }

    goToday(): void {
        this.now.set(Date.now());
        this.goToDay(toDayStamp(new Date(this.now()), this.zone()));
    }

    step(direction: 1 | -1): void {
        this.goToDay(stepDay(this.view(), this.day(), direction, this.viewOptions()));
    }

    setView(view: SchedulerView): void {
        this.source.view.set(view);
    }

    private titleOptions(): Intl.DateTimeFormatOptions {
        return this.view() === 'day'
            ? { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }
            : { year: 'numeric', month: 'short', day: 'numeric' };
    }

    private validZone(zone: string | undefined): string | undefined {
        if (!zone) return undefined;
        if (isZone(zone)) return zone;
        this.report(`zone:${zone}`, `Scheduler: unknown time zone "${zone}"`);
        return undefined;
    }

    /** The adapter with the two series fields that would otherwise throw made safe: a bad rule shows the item once. */
    private readable(): SchedulerAdapter<T> {
        const adapter = this.adapter();
        const safe = Object.create(adapter) as SchedulerAdapter<T>;
        const timeZone = (item: T): string | undefined => this.validZone(adapter.timeZone(item));
        const recurrence: SchedulerAdapter<T>['recurrence'] = (item, zone) => {
            const series = adapter.recurrence(item, zone);
            if (!series?.rrule) return series;
            try {
                parseRRule(series.rrule);
                return series;
            } catch (error) {
                this.report(`rrule:${adapter.id(item)}`, `Scheduler: item "${adapter.id(item)}" has an unusable rrule and is shown once — ${String(error)}`);
                return { ...series, rrule: undefined };
            }
        };
        return Object.defineProperties(safe, { timeZone: { value: timeZone }, recurrence: { value: recurrence } });
    }

    /** One unreadable item must not blank the calendar: it is left out and reported. */
    private isReadable(item: T, adapter: SchedulerAdapter<T>): boolean {
        const zone = this.zone();
        try {
            // An invalid `Date` reads as NaN without throwing, and a series starting at NaN would throw while expanding.
            if (!Number.isFinite(adapter.start(item, zone) + adapter.end(item, zone))) throw new RangeError('it has an invalid date');
            adapter.recurrence(item, zone);
            return true;
        } catch (error) {
            this.report(`item:${adapter.id(item)}`, `Scheduler: item "${adapter.id(item)}" cannot be read and is not shown — ${String(error)}`);
            return false;
        }
    }

    private report(key: string, message: string): void {
        if (this.reported.has(key)) return;
        this.reported.add(key);
        console.error(message);
    }
}
