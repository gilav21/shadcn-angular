import { Injectable, computed, inject, linkedSignal, signal } from '@angular/core';
import type { ModelSignal, Signal, TemplateRef } from '@angular/core';
import { SCHEDULER_EVENT_ADAPTER, assertTimeZone, overlapRules, parseRRule, resolveItemType, toOccurrences, weekStartFor, workingDaysFor } from '../../lib/scheduler';
import type { MarkingOccurrence, Occurrence, RulesOptions, OverlapConfig, SchedulerAdapter, SchedulerItemType, SchedulerMarking, SchedulerRule, SchedulerViolation, Weekday } from '../../lib/scheduler';
import { blockingMarking, drawnMarkings, findConflicts, markingProblem } from './scheduler.conflicts';
import type { ShownConflict } from './scheduler.conflicts';
import { UI_LOCALE_ID } from '../../lib/i18n';
import type { LocaleInput } from '../../lib/i18n';
import type { SchedulerLocale } from './scheduler.locales';
import type { SchedulerBlock, SchedulerCalendar, SchedulerDay, SchedulerFilter, SchedulerSlot, SchedulerTimeSlot, SchedulerEventClick, SchedulerHours, SchedulerRange, SchedulerSlotClick, SchedulerView } from './scheduler.types';
import { DAY, clampDayCount, clockMinutes, dayOfWall, instantOfWall, isoDay, stepDay, toDayStamp, toWall, viewRange, visibleDays, wallOf } from './scheduler.utils';
import type { DayRange, HourBounds, ViewOptions } from './scheduler.utils';

/** What the shell hands the store: its inputs, as signals. */
export interface SchedulerSource<T> {
    readonly items: Signal<readonly T[]>;
    readonly adapter: Signal<SchedulerAdapter<T> | undefined>;
    readonly itemTypes: Signal<readonly SchedulerItemType<T>[]>;
    readonly view: ModelSignal<SchedulerView>;
    readonly date: ModelSignal<Date | string>;
    readonly selectedDays: ModelSignal<readonly string[]>;
    readonly views: Signal<readonly SchedulerView[]>;
    readonly calendars: Signal<readonly SchedulerCalendar[]>;
    readonly showWeekNumbers: Signal<boolean>;
    readonly dayCount: Signal<number>;
    readonly mobileDayCount: Signal<number>;
    readonly sidePanel: Signal<boolean>;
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
    readonly rules: Signal<readonly SchedulerRule<T>[]>;
    readonly overlap: Signal<OverlapConfig | undefined>;
    readonly blocks: Signal<readonly SchedulerBlock[]>;
    readonly markings: Signal<readonly SchedulerMarking[]>;
    readonly showSkipped: Signal<boolean>;
    readonly loadedRange: Signal<SchedulerRange | undefined>;
    readonly ruleKeys: Signal<RulesOptions<T>['keys']>;
    readonly ruleKeyData: Signal<RulesOptions<T>['keyData']>;
    readonly filter: Signal<SchedulerFilter>;
    readonly colorBy: Signal<string | undefined>;
    readonly sideList: Signal<string>;
    readonly timeSlots: Signal<readonly SchedulerTimeSlot[]>;
    readonly itemClass: Signal<((occurrence: Occurrence<T>, violations: readonly SchedulerViolation[]) => string) | undefined>;
    readonly slotClass: Signal<((slot: SchedulerSlot) => string) | undefined>;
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
    /** Cancelled by a `skip` marking, and drawn as a ghost. */
    skipped: boolean;
}

/** More columns than this are unreadable. */
const MAX_PICKED = 14;

const WEEK = 7 * DAY;

/** The latest of a pick. Callers have already checked that there is one. */
const lastOf = (days: readonly number[]): number => days.at(-1) ?? 0;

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

    /** Narrower than a phone breakpoint; measured by the shell. */
    readonly narrow = signal(false);

    /** The side panel of a narrow scheduler, which opens over the calendar. */
    readonly panelOpen = signal(false);

    /** The list of conflicts the toolbar opens. */
    readonly conflictsOpen = signal(false);

    /** A conflict asked for: the shell moves the focus to its item once the view shows it. */
    readonly sought = signal<ShownConflict | undefined>(undefined);

    /** Said aloud as the keyboard moves through the hours of a day, which no focus change announces. */
    readonly notice = signal('');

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
        dayCount: clampDayCount(this.narrow() ? Math.min(this.source.dayCount(), this.source.mobileDayCount()) : this.source.dayCount()),
        agendaDays: this.source.agendaDays(),
    }));

    readonly view = computed(() => this.source.view());

    readonly rtl = computed(() => this.t().rtl === true);

    readonly day = computed(() => toDayStamp(this.source.date(), this.zone()));

    readonly today = computed(() => toDayStamp(new Date(this.now()), this.zone()));

    /** Day stamps picked one by one, ascending. They apply to the day view, and only when there are at least two. */
    private readonly picked = computed<number[]>(() => {
        if (this.view() !== 'day') return [];
        const zone = this.zone();
        const days = [...new Set(this.source.selectedDays().map(each => toDayStamp(each, zone)))].sort((a, b) => a - b);
        return days.length > 1 ? days : [];
    });

    readonly days = computed(() => (this.picked().length > 0 ? this.picked() : visibleDays(this.view(), this.day(), this.viewOptions())), {
        equal: (a, b) => a.length === b.length && a.every((day, index) => day === b[index]),
    });

    readonly period = computed<DayRange>(() => {
        const picked = this.picked();
        return picked.length > 0 ? { start: picked[0], end: lastOf(picked) + DAY } : viewRange(this.view(), this.day(), this.viewOptions());
    }, {
        equal: (a, b) => a.start === b.start && a.end === b.end,
    });

    /** The named periods as minutes of the day, earliest first; empty for a grid of equal slots. */
    readonly periods = computed(() => this.source.timeSlots()
        .map(each => ({ label: each.label, start: clockMinutes(each.start, -1), end: clockMinutes(each.end, -1) }))
        .filter(each => each.start >= 0 && each.end > each.start)
        .sort((a, b) => a.start - b.start));

    /** `minTime` to `maxTime`; with named periods, left at their defaults, the periods' own span. */
    readonly hours = computed<HourBounds>(() => {
        const periods = this.periods();
        const [from, to] = [this.source.minTime(), this.source.maxTime()];
        const untouched = from === '00:00' && to === '24:00' && periods.length > 0;
        const min = untouched ? periods[0].start : clockMinutes(from, 0);
        const max = untouched ? Math.max(...periods.map(each => each.end)) : clockMinutes(to, 1440);
        return max > min ? { min, max } : { min: 0, max: 1440 };
    });

    readonly title = computed(() => {
        const picked = this.picked();
        if (picked.length > 0) return this.pickedTitle(picked);
        const { start, end } = this.period();
        const format = this.formatter(this.view() === 'year' ? { year: 'numeric' } : this.titleOptions());
        return this.view() === 'month'
            ? this.formatter({ month: 'long', year: 'numeric' }).format(this.day())
            : format.formatRange(start, end - DAY);
    });

    /** The keys of the listed dimension, for a list nobody named. */
    private readonly listedKeys = computed<SchedulerCalendar[]>(() => {
        const dimension = this.source.sideList();
        if (dimension === 'calendar') return [];
        const adapter = this.adapter();
        const keys = new Set(this.source.items().flatMap(item => adapter.dimensionKeys(item, dimension)));
        return [...keys].sort((a, b) => a.localeCompare(b)).map(id => ({ id, name: id }));
    });

    /** Keys of an unnamed list that were switched off: the list is rebuilt whenever the items change. */
    private readonly switchedOff = new Set<string>();

    /** The side list as it was last toggled; the input wins again when it changes. */
    readonly calendars = linkedSignal<readonly SchedulerCalendar[]>(() => {
        const named = this.source.calendars();
        return named.length > 0 ? named : this.listedKeys().map(each => ({ ...each, visible: !this.switchedOff.has(each.id) }));
    });

    private readonly calendarById = computed(() => new Map(this.calendars().map(each => [each.id, each])));

    /** The items of the visible period, in real time and on the display clock. */
    readonly drawn = computed<DrawnOccurrence<T>[]>(() => this.expand(this.period()));

    readonly wall = computed(() => this.drawn().map(each => each.wall));

    private readonly rules = computed<readonly SchedulerRule<T>[]>(() => {
        const overlap = this.source.overlap();
        if (!overlap) return this.source.rules();
        try {
            return [...this.source.rules(), ...overlapRules<T>(overlap)];
        } catch (error) {
            this.report(`overlap:${String(error)}`, `Scheduler: unusable overlap setting — ${String(error)}`);
            return this.source.rules();
        }
    });

    /** The markings with the `blocks` shorthand among them. */
    private readonly markings = computed<readonly SchedulerMarking[]>(() => {
        const zone = this.zone();
        const { start, end } = this.period();
        const range = { start: instantOfWall(start, zone), end: instantOfWall(end, zone) };
        const blocks = this.source.blocks().map((block, index): SchedulerMarking => ({ ...block, id: `block-${index}`, effect: 'block' }));
        return [...this.source.markings(), ...blocks].filter(marking => {
            const problem = markingProblem(marking, range, zone);
            if (problem) this.report(`marking:${marking.id}`, `Scheduler: marking "${marking.id}" cannot be read and is left out — ${problem}`);
            return !problem;
        });
    });

    /** Hidden calendars still take part: switching one off does not undo a double booking. */
    readonly conflicts = computed<ShownConflict[]>(() => {
        const rules = this.rules();
        if (rules.length === 0) return [];
        const zone = this.zone();
        const adapter = this.readable();
        const { start, end } = this.period();
        return findConflicts({
            items: this.source.items().filter(item => this.isReadable(item, adapter)),
            adapter,
            rules,
            markings: this.markings(),
            itemTypes: this.source.itemTypes(),
            zone,
            range: { start: instantOfWall(start, zone), end: instantOfWall(end, zone) },
            weekStartsOn: this.viewOptions().weekStartsOn,
            locale: this.localeCode(),
            loaded: this.source.loadedRange(),
            keys: this.source.ruleKeys(),
            keyData: this.source.ruleKeyData(),
            shows: Object.keys(this.source.filter()).length > 0 ? item => this.passesFilter(item, adapter) : undefined,
        });
    });

    private readonly conflictsByItem = computed(() => {
        const byItem = new Map<string, SchedulerViolation[]>();
        for (const { violation } of this.conflicts()) {
            for (const key of violation.occurrenceKeys) byItem.set(key, [...(byItem.get(key) ?? []), violation]);
        }
        return byItem;
    });

    violationsOf(key: string): readonly SchedulerViolation[] {
        return this.conflictsByItem().get(key) ?? [];
    }

    /** The shaded and blocked periods of the visible period, on real time. */
    private readonly periodMarkings = computed<MarkingOccurrence[]>(() => {
        const zone = this.zone();
        const { start, end } = this.period();
        return drawnMarkings(this.markings(), { start: instantOfWall(start, zone), end: instantOfWall(end, zone) }, zone, this.source.filter());
    });

    /** The same on the display clock, for the views to draw. */
    readonly wallMarkings = computed(() => {
        const zone = this.zone();
        return this.periodMarkings().map(({ marking, start, end }) => ({ marking, start: wallOf(start, zone), end: wallOf(end, zone) }));
    });

    /** Stays when an item of the conflict is on screen; else goes to it, in the day view if this one cannot show it. */
    showConflict(conflict: ShownConflict): void {
        this.conflictsOpen.set(false);
        this.panelOpen.set(false);
        if (!this.isOnScreen(conflict.violation.occurrenceKeys)) {
            const day = dayOfWall(wallOf(conflict.at, this.zone()));
            if (this.view() !== 'year' && !this.days().includes(day)) this.goToDay(day);
            // A year has no items to go to, and a work week skips its weekend.
            if (this.view() === 'year' || !this.days().includes(day)) this.openDay(day);
        }
        this.sought.set({ ...conflict });
    }

    /**
     * For a picked conflict on screen with none of its blocks rendered: folded
     * under "+N more", or outside the grid's hours. Its day alone shows more.
     */
    revealConflict(conflict: ShownConflict): void {
        if (this.view() === 'day' || !this.offersDayView() || !this.isOnScreen(conflict.violation.occurrenceKeys)) return;
        this.openDay(dayOfWall(wallOf(conflict.at, this.zone())));
        this.sought.set({ ...conflict });
    }

    private isOnScreen(keys: readonly string[]): boolean {
        if (this.view() === 'year') return false;
        const days = this.days();
        // A month and a list show their whole period; `days` holds only their anchor day.
        const spans = this.view() === 'month' || this.view() === 'agenda' ? [this.period()] : days.map(day => ({ start: day, end: day + DAY }));
        return this.drawn().some(({ occurrence, wall }) => keys.includes(occurrence.key) && spans.some(span => wall.start < span.end && wall.end > span.start));
    }

    /** The day stamps of `range` that hold at least one visible item. */
    busyDays(range: DayRange): Set<number> {
        const busy = new Set<number>();
        for (const { wall, skipped } of this.expand(range)) {
            if (skipped) continue;
            const last = Math.min(range.end, Math.max(wall.end, wall.start + 1));
            for (let day = Math.max(range.start, dayOfWall(wall.start)); day < last; day += DAY) busy.add(day);
        }
        return busy;
    }

    toggleCalendar(id: string, visible: boolean): void {
        const next = this.calendars().map(each => (each.id === id ? { ...each, visible } : each));
        if (visible) this.switchedOff.delete(id);
        else this.switchedOff.add(id);
        this.calendars.set(next);
        this.source.calendarsChange(next);
    }

    /** An item of switched-off calendars only is hidden; one without a calendar always shows. */
    private isShown(item: T, adapter: SchedulerAdapter<T>): boolean {
        const keys = adapter.dimensionKeys(item, this.source.sideList());
        return this.passesFilter(item, adapter) && (keys.length === 0 || keys.some(key => this.calendarById().get(key)?.visible !== false));
    }

    private passesFilter(item: T, adapter: SchedulerAdapter<T>): boolean {
        return Object.entries(this.source.filter()).every(([dimension, only]) => adapter.dimensionKeys(item, dimension).some(key => only.includes(key)));
    }

    private expand({ start, end }: DayRange): DrawnOccurrence<T>[] {
        const zone = this.zone();
        const adapter = this.readable();
        const items = this.source.items().filter(item => this.isReadable(item, adapter));
        // Two days of margin: an all-day item of a far zone is pinned to its date, which can lie outside the instants of the period.
        const range = { start: instantOfWall(start - 2 * DAY, zone), end: instantOfWall(end + 2 * DAY, zone) };
        // Hidden calendars are dropped after expansion: without its override, a series shows the occurrence that was moved away.
        const placed = toOccurrences(items, adapter, range, zone, this.markings());
        const ghosts = this.source.showSkipped() ? placed.skippedOccurrences : [];
        const skipped = new Set(ghosts.map(each => each.key));
        return [...placed.occurrences, ...ghosts]
            .filter(occurrence => this.isShown(occurrence.item, adapter))
            .map(occurrence => ({ occurrence, wall: toWall(occurrence, zone, adapter.timeZone(occurrence.item) ?? zone), skipped: skipped.has(occurrence.key) }));
    }

    private readonly originals = computed(() => new Map(this.drawn().map(each => [each.occurrence.key, each.occurrence])));

    /** The real-time occurrence behind a drawn one. */
    original(key: string): Occurrence<T> {
        const found = this.originals().get(key);
        if (!found) throw new Error(`Scheduler: no drawn occurrence ${key}`);
        return found;
    }

    itemClass(key: string): string {
        const classOf = this.source.itemClass();
        return classOf ? classOf(this.original(key), this.violationsOf(key)) : '';
    }

    /** The developer's class for a slot given in wall time. */
    slotClass(start: number, end: number, allDay: boolean): string {
        const classOf = this.source.slotClass();
        if (!classOf) return '';
        const zone = this.zone();
        return classOf({ start: new Date(instantOfWall(start, zone)), end: new Date(instantOfWall(end, zone)), allDay });
    }

    private readonly skippedKeys = computed(() => new Set(this.drawn().filter(each => each.skipped).map(each => each.occurrence.key)));

    isSkipped(key: string): boolean {
        return this.skippedKeys().has(key);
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

    /** A colour for each key of the `colorBy` dimension: the one the side list names, else the next of the palette. */
    private readonly keyColors = computed(() => {
        const dimension = this.source.colorBy();
        if (!dimension) return undefined;
        const adapter = this.adapter();
        const keys = [...new Set(this.source.items().flatMap(item => adapter.dimensionKeys(item, dimension)))].sort((a, b) => a.localeCompare(b));
        return new Map(keys.map((key, index) => [key, this.calendarById().get(key)?.color ?? `var(--chart-${(index % 5) + 1})`]));
    });

    private keyColor(item: T): string | undefined {
        const dimension = this.source.colorBy();
        const [key] = dimension ? this.adapter().dimensionKeys(item, dimension) : [];
        return key ? this.keyColors()?.get(key) : undefined;
    }

    /** `item.color`, else its `colorBy` key's, else its type's, else its calendar's. */
    color(item: T): string {
        const own = this.adapter().get(item, 'color');
        if (typeof own === 'string' && own) return own;
        const keyed = this.keyColor(item);
        if (keyed) return keyed;
        const type = resolveItemType(item, this.adapter(), this.source.itemTypes())?.color;
        const calendar = this.adapter().dimensionKeys(item, this.source.sideList()).map(key => this.calendarById().get(key)?.color).find(Boolean);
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
        // A timed slot the spring change skips would end where it starts; a day is as long as its clocks say.
        const to = allDay ? instantOfWall(end, zone) : Math.max(instantOfWall(end, zone), from + (end - start));
        const blocked = blockingMarking({ start: from, end: to }, this.periodMarkings(), allDay);
        if (blocked) {
            this.notice.set(this.t().blocked.replace('{label}', blocked.marking.label ?? blocked.marking.id));
            return;
        }
        this.source.slotClick({ start: new Date(from), end: new Date(to), allDay });
    }

    goToDay(day: number): void {
        this.dropPicked();
        // The calendar date itself: an instant would name another day in a zone further west.
        this.source.date.set(isoDay(day));
    }

    /** Goes to a day and shows it alone, where the day view is offered. */
    openDay(day: number): void {
        this.goToDay(day);
        if (this.offersDayView()) this.setView('day');
    }

    /** A date set from outside, away from the picked days, ends the pick. */
    leavePick(day: number): void {
        const zone = this.zone();
        if (!this.source.selectedDays().some(each => toDayStamp(each, zone) === day)) this.dropPicked();
    }

    private offersDayView(): boolean {
        return this.source.views().includes('day');
    }

    goToday(): void {
        this.now.set(Date.now());
        this.goToDay(toDayStamp(new Date(this.now()), this.zone()));
    }

    /** Adds a day to the ones shown side by side, or takes it out; the pick starts from the current date. */
    toggleDay(day: number): void {
        if (!this.offersDayView()) {
            this.goToDay(day);
            return;
        }
        const picked = this.picked();
        const base = picked.length > 0 ? picked : [this.day()];
        const next = base.includes(day) ? base.filter(each => each !== day) : [...base, day].sort((a, b) => a - b);
        if (next.length === 0 || next.length > MAX_PICKED) return;
        this.source.view.set('day');
        if (next.length === 1) {
            this.goToDay(next[0]);
            return;
        }
        this.source.selectedDays.set(next.map(isoDay));
        if (!next.includes(this.day())) this.source.date.set(isoDay(next[0]));
    }

    step(direction: 1 | -1): void {
        const picked = this.picked();
        if (picked.length > 0) {
            this.shiftPicked(picked, direction);
            return;
        }
        this.goToDay(stepDay(this.view(), this.day(), direction, this.viewOptions()));
    }

    setView(view: SchedulerView): void {
        this.dropPicked();
        this.source.view.set(view);
    }

    private dropPicked(): void {
        if (this.source.selectedDays().length > 0) this.source.selectedDays.set([]);
    }

    /** Whole weeks, enough to clear the pick, so every column keeps its weekday. */
    private shiftPicked(picked: readonly number[], direction: 1 | -1): void {
        const shift = direction * (Math.floor((lastOf(picked) - picked[0]) / WEEK) + 1) * WEEK;
        const day = this.day() + shift;
        this.source.selectedDays.set(picked.map(each => isoDay(each + shift)));
        this.source.date.set(isoDay(day));
    }

    /** A range would claim the days between, so a short pick is listed and a long one counted. */
    private pickedTitle(picked: readonly number[]): string {
        const format = this.formatter({ year: 'numeric', month: 'short', day: 'numeric' });
        if (picked.length > 4) {
            const count = this.t().days.replace('{count}', String(picked.length));
            return `${count} · ${format.formatRange(picked[0], lastOf(picked))}`;
        }
        const short = this.formatter({ month: 'short', day: 'numeric' });
        return picked.map((each, index) => (index === picked.length - 1 ? format : short).format(each)).join(', ');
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
