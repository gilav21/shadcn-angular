import {
  Component,
  ChangeDetectionStrategy,
  input,
  computed,
  signal,
  effect,
  model,
  untracked,
  inject,
  ChangeDetectorRef,
  ElementRef,
} from '@angular/core';
import { cn } from '../../lib/utils';
import { UI_LOCALE_ID, createLocaleBindings, type LocaleInput } from '../../lib/i18n';
import { CALENDAR_LOCALE_EN, CALENDAR_LOCALES, type CalendarLocale } from '../../lib/i18n/calendar.locales';
import { ButtonComponent, buttonVariants } from '../button';
import {
  SelectComponent,
  SelectTriggerComponent,
  SelectValueComponent,
  SelectContentComponent,
  SelectItemComponent,
} from '../select';
import {
  clampDay,
  clampYear,
  dateLocale,
  dayForKey,
  isSameDay,
  isSameMonth,
  startOfDay,
  yearRangeFor,
  type CalendarWeekStart,
  type CalendarYearRange,
} from './calendar.utils';

export type CalendarMode = 'single' | 'range' | 'multi';
export type CalendarTimeMode = 'single' | 'range';
/** A single selectable date value: a `Date`, an ISO date string, or null. */
export type CalendarDateValue = Date | string | null;

export interface DateRange {
  start: Date | null;
  end: Date | null;
}

export interface TimeRange {
  start: string;
  end: string;
}

/** What a selected day is to the selection, as announced to assistive technology. */
type DayState = 'selected' | 'rangeStart' | 'rangeEnd' | 'inRange';

let calendarIdCounter = 0;

/**
 * Month grid following the WAI-ARIA date picker pattern: one tab stop, arrow
 * keys move by day and week, Home/End to the ends of the week, PageUp/PageDown
 * by month and, with Shift, by year.
 */
@Component({
  selector: 'ui-calendar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ButtonComponent,
    SelectComponent,
    SelectTriggerComponent,
    SelectValueComponent,
    SelectContentComponent,
    SelectItemComponent,
  ],
  templateUrl: './calendar.component.html',
  styleUrl: './calendar.component.css',
  host: { class: 'contents', '(click)': 'focusPressedTimeField($event)' },
})
export class CalendarComponent {
  /** Extra classes merged onto the calendar's bordered container (`p-3 … inline-block`). */
  class = input('');
  /**
   * Selection behaviour, which also dictates the shape carried by {@link selected}:
   * `'single'` → `Date`, `'range'` → {@link DateRange}, `'multi'` → `Date[]`.
   * Changing it at runtime does not convert an already-set value, so reset
   * {@link selected} alongside it.
   */
  mode = input<CalendarMode>('single');
  /** Replaces the static month caption with a `ui-select` month picker. Off by default. */
  showMonthSelect = input(false);
  /**
   * Replaces the static year caption with a `ui-select` year picker. It lists
   * {@link yearRange}, else the years of {@link min} to {@link max} (a missing
   * end reaching 100 years from the other and always including the current
   * year), else the current year back 100 years. With nothing selected the
   * calendar opens within {@link yearRange}.
   */
  showYearSelect = input(false);
  /** The years the year select lists, both ends included. Overrides what {@link min} and {@link max} imply. */
  readonly yearRange = input<CalendarYearRange>();
  /** Earliest selectable day (`Date` or `'YYYY-MM-DD'`); its time of day is ignored. */
  readonly min = input<CalendarDateValue>(null);
  /** Latest selectable day (`Date` or `'YYYY-MM-DD'`); its time of day is ignored. */
  readonly max = input<CalendarDateValue>(null);
  /**
   * Rejects individual days: return `true` to make a day unselectable. Called
   * with local midnight, on every change detection pass, so keep it cheap.
   */
  readonly disabledDate = input<(date: Date) => boolean>();
  /** Renders the `<input type="time">` footer below the day grid; see {@link timeMode}. */
  showTimeSelect = input(false);
  /**
   * Shape of the time footer when {@link showTimeSelect} is on: `'single'` shows one
   * time field bound to {@link updateTime}, `'range'` shows start/end fields whose
   * values are mirrored into {@link selectedTimeRange}. Ignored while
   * {@link showTimeSelect} is `false`.
   */
  timeMode = input<CalendarTimeMode>('single');
  /**
   * First column of the week as a `Date.getDay()` index — `0` = Sunday (default),
   * `1` = Monday, … `6` = Saturday. Rotates both the weekday header and the
   * leading blank cells of the grid.
   */
  weekStartsOn = input<CalendarWeekStart>(0);
  /**
   * Mirrors the direction of the arrow icons. Set automatically from the active
   * {@link locale} whenever that locale declares `rtl`, so an explicit binding is
   * overwritten on locale change.
   */
  rtl = model<boolean>(false);
  /**
   * Locale id or inline {@link CalendarLocale} overrides for day/month names and
   * control labels. Screen readers hear days and weekday headers as `Intl` names
   * them for its `code`; for a language `Intl` lacks, in the app locale.
   */
  locale = input<LocaleInput<CalendarLocale>>();
  private readonly appLocale = inject(UI_LOCALE_ID);
  /**
   * Two-way selection. Accepts `Date`s, `'YYYY-MM-DD'` strings, or arrays of either
   * on the way in; always emits parsed `Date`s (or a {@link DateRange}) on the way
   * out. The first non-null value also scrolls the calendar to that month — later
   * changes do not move the view.
   */
  selected = model<Date | DateRange | Date[] | string | string[] | null>(null);
  /**
   * Two-way `HH:mm` pair backing the `timeMode: 'range'` footer. Acts as the
   * time-of-day applied to days picked afterwards; days already in
   * {@link selected} keep the time they were stored with.
   */
  selectedTimeRange = model<TimeRange>({ start: '', end: '' });

  private readonly viewDate = signal(new Date());
  private readonly focusedDay = signal<Date | null>(null);
  /** A time typed into the single field while it had no date to go on; the next pick takes it. */
  private readonly pickTime = signal('');
  private readonly changes = inject(ChangeDetectorRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly dayStates: readonly DayState[] = ['selected', 'rangeStart', 'rangeEnd', 'inRange'];
  protected readonly stateIdPrefix = `ui-calendar-${++calendarIdCounter}`;

  private readonly i18n = createLocaleBindings(this.locale, CALENDAR_LOCALES);
  private readonly activeLocale = this.i18n.t;
  /** `'rtl'` when the active locale is RTL, otherwise `null` — bind to `[attr.dir]`. */
  protected readonly dir = this.i18n.dir;

  constructor() {
    effect(() => {
      const val = this.selected();
      if (val && !this.viewDateInitialized) {
        let d: Date | null = null;
        if (typeof val === 'string') d = this.parseDate(val);
        else if (val instanceof Date) d = val;
        else if (Array.isArray(val) && val.length > 0) d = this.parseDate(val[0]);
        else if (typeof val === 'object' && val !== null && 'start' in val) d = (val).start;

        if (d) {
          this.viewDate.set(new Date(d));
          this.viewDateInitialized = true;
        }
      }
    }, { allowSignalWrites: true });

    // With no date to show a month for, open on the closest month, within the listed years, that has a day to pick.
    effect(() => {
      const min = this.minDay();
      const max = this.maxDay();
      const years = this.yearRange();
      if (this.selectionDates().length > 0) {
        // A time waiting for a pick is spent once anything selects, a parent included.
        untracked(() => this.pickTime.set(''));
        return;
      }
      untracked(() => this.viewDate.set(clampDay(clampYear(this.viewDate(), years), min, max)));
    });

    effect(() => {
      const localeRtl = this.activeLocale().rtl;
      if (localeRtl === undefined) return;
      untracked(() => this.rtl.set(localeRtl));
    });
  }

  private viewDateInitialized = false;

  readonly dayNames = computed(() => this.activeLocale().dayNames);
  readonly monthNames = computed(() => this.activeLocale().monthNames);
  readonly timeLabel = computed(() => this.activeLocale().timeLabel ?? CALENDAR_LOCALE_EN.timeLabel);
  readonly startTimeLabel = computed(() => this.activeLocale().startTimeLabel ?? CALENDAR_LOCALE_EN.startTimeLabel);
  readonly endTimeLabel = computed(() => this.activeLocale().endTimeLabel ?? CALENDAR_LOCALE_EN.endTimeLabel);
  readonly prevMonthLabel = computed(() => this.activeLocale().prevMonthLabel ?? CALENDAR_LOCALE_EN.prevMonthLabel);
  readonly nextMonthLabel = computed(() => this.activeLocale().nextMonthLabel ?? CALENDAR_LOCALE_EN.nextMonthLabel);
  readonly monthSelectLabel = computed(() => this.activeLocale().monthLabel ?? CALENDAR_LOCALE_EN.monthLabel);
  readonly yearSelectLabel = computed(() => this.activeLocale().yearLabel ?? CALENDAR_LOCALE_EN.yearLabel);

  protected readonly stateLabels = computed<Record<DayState, string>>(() => {
    const locale = this.activeLocale();
    return {
      selected: locale.selectedLabel ?? CALENDAR_LOCALE_EN.selectedLabel,
      rangeStart: locale.rangeStartLabel ?? CALENDAR_LOCALE_EN.rangeStartLabel,
      rangeEnd: locale.rangeEndLabel ?? CALENDAR_LOCALE_EN.rangeEndLabel,
      inRange: locale.inRangeLabel ?? CALENDAR_LOCALE_EN.inRangeLabel,
    };
  });

  private readonly intlTag = computed(() => {
    const locale = this.locale();
    return dateLocale(locale && typeof locale === 'object' ? locale.code : locale, this.appLocale());
  });

  private readonly dayFormat = computed(
    () => new Intl.DateTimeFormat(this.intlTag(), { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }),
  );

  /** Full weekday names in column order, for the headers that show short ones. */
  protected readonly weekdayNames = computed(() => {
    const format = new Intl.DateTimeFormat(this.intlTag(), { weekday: 'long' });
    const start = this.weekStartsOn();
    // 1 January 2023 was a Sunday.
    return Array.from({ length: 7 }, (...[, column]) => format.format(new Date(2023, 0, 1 + ((start + column) % 7))));
  });

  private readonly minDay = computed(() => this.toDay(this.min()));
  private readonly maxDay = computed(() => this.toDay(this.max()));

  orderedDayNames = computed(() => {
    const start = this.weekStartsOn();
    const names = this.dayNames();
    if (start === 0) return names;
    return [...names.slice(start), ...names.slice(0, start)];
  });

  classes = computed(() => cn(
    'p-3 bg-background rounded-md border inline-block',
    this.class()
  ));

  currentMonth = computed(() => this.viewDate().getMonth());
  currentYear = computed(() => this.viewDate().getFullYear());
  currentMonthName = computed(() => this.monthNames()[this.currentMonth()]);

  years = computed(() => {
    const { from, to } = this.yearRange()
      ?? yearRangeFor(this.minDay(), this.maxDay(), new Date().getFullYear());
    return Array.from({ length: Math.max(0, to - from + 1) }, (...[, index]) => to - index);
  });

  calendarDays = computed(() => {
    const year = this.currentYear();
    const month = this.currentMonth();
    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);

    const startOffset = this.weekStartsOn();
    const startingDay = (firstDay.getDay() - startOffset + 7) % 7;
    const totalDays = lastDay.getDate();

    const days: (Date | null)[] = [];

    for (let i = 0; i < startingDay; i++) {
      days.push(null);
    }

    for (let i = 1; i <= totalDays; i++) {
      days.push(new Date(year, month, i));
    }

    return days;
  });

  /** {@link calendarDays} cut into the rows of the grid. */
  protected readonly weeks = computed(() => {
    const days = this.calendarDays();
    return Array.from({ length: Math.ceil(days.length / 7) }, (...[, week]) => days.slice(week * 7, week * 7 + 7));
  });

  /** The one day of the grid that Tab reaches: the last focused, else the selected, else today, else the 1st. */
  private readonly tabStop = computed(() => {
    const view = this.viewDate();
    const found = [this.focusedDay(), ...this.selectionDates(), new Date()]
      .find((day) => day !== null && isSameMonth(day, view))
      ?? new Date(view.getFullYear(), view.getMonth(), 1);
    const allowed = clampDay(found, this.minDay(), this.maxDay());
    return isSameMonth(allowed, view) ? allowed : found;
  });

  /** The single time field: the time of the first selected date. */
  selectedTimeString = computed(() => this.formatTimeFromDate(this.selectionDates()[0] ?? null) || this.pickTime());

  readonly startTimeString = computed(() => {
    const val = this.selected();
    const mode = this.mode();

    if (mode === 'range') {
      const range = val as DateRange | null;
      return this.formatTimeFromDate(range?.start ?? null) || this.selectedTimeRange().start;
    }

    if (mode === 'single') {
      const parsed = this.parseDate(val as CalendarDateValue);
      return this.formatTimeFromDate(parsed) || this.selectedTimeRange().start;
    }

    return this.selectedTimeRange().start;
  });

  readonly endTimeString = computed(() => {
    const val = this.selected();
    const mode = this.mode();

    if (mode === 'range') {
      const range = val as DateRange | null;
      return this.formatTimeFromDate(range?.end ?? null) || this.selectedTimeRange().end;
    }

    return this.selectedTimeRange().end;
  });

  /**
   * Class list for one day button — merges today/selected/in-range states plus the
   * squared-off corners that make a range read as one bar. Called per cell on every
   * change detection pass, so keep it side-effect free.
   */
  getDayClasses(day: Date): string {
    const isToday = this.isToday(day);
    const isSelected = this.isSelected(day);
    const isInRange = this.isInRange(day);
    const isDisabled = this.isDayDisabled(day);

    return cn(
      'inline-flex h-9 w-9 items-center justify-center rounded-md text-sm',
      'hover:bg-accent hover:text-accent-foreground',
      'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',

      isToday && !isSelected && 'bg-accent text-accent-foreground',
      isSelected && 'bg-primary text-primary-foreground hover:bg-primary hover:text-primary-foreground z-10',
      isInRange && !isSelected && 'bg-accent/80 text-accent-foreground rounded-none',

      this.isRangeStart(day) && 'rounded-e-none',
      this.isRangeEnd(day) && 'rounded-s-none',

      isDisabled && 'opacity-50 cursor-not-allowed',
      isDisabled && !isSelected && 'hover:bg-transparent hover:text-current',
      day.getMonth() !== this.currentMonth() && 'opacity-50 pointer-events-none'
    );
  }

  protected dayButtonClasses(day: Date): string {
    return cn(buttonVariants({ variant: 'ghost' }), this.getDayClasses(day));
  }

  /** Whether `day` is outside {@link min}…{@link max} or rejected by {@link disabledDate}. */
  isDayDisabled(day: Date): boolean {
    const date = startOfDay(day);
    const min = this.minDay();
    const max = this.maxDay();
    if ((min && date < min) || (max && date > max)) return true;
    return this.disabledDate()?.(date) ?? false;
  }

  protected isToday(day: Date): boolean {
    return isSameDay(day, new Date());
  }

  protected isTabStop(day: Date): boolean {
    return isSameDay(day, this.tabStop());
  }

  protected dayLabel(day: Date): string {
    return this.dayFormat().format(day);
  }

  /** Id of the hidden text describing `day`'s part in the selection, or `null` when it has none. */
  protected stateId(day: Date): string | null {
    const state = this.dayState(day);
    return state && `${this.stateIdPrefix}-${state}`;
  }

  protected dayState(day: Date): DayState | null {
    if (this.isInRange(day)) return 'inRange';
    if (!this.isSelected(day)) return null;
    if (this.mode() !== 'range') return 'selected';

    const { start, end } = this.selected() as DateRange;
    const opens = !!start && isSameDay(day, start);
    const closes = !!end && isSameDay(day, end);
    if (opens && closes) return 'selected';
    return opens ? 'rangeStart' : 'rangeEnd';
  }

  protected onDayClick(day: Date): void {
    // Not left to the focus event: Safari does not focus a clicked button.
    this.focusedDay.set(day);
    this.selectDay(day);
  }

  protected onDayFocus(day: Date): void {
    this.focusedDay.set(day);
  }

  /**
   * The time input is only as wide as its time, so a press on the rest of its field would
   * land on nothing. Handled here, on the host, rather than as a click listener on the
   * field's wrapper, which is not an interactive element.
   */
  protected focusPressedTimeField(event: MouseEvent): void {
    if (!(event.target instanceof Element)) return;
    const input = event.target.closest('[data-slot="calendar-time-field"]')?.querySelector('input');
    if (input && event.target !== input) input.focus();
  }

  /** Grid navigation. The horizontal arrows follow the direction the grid is laid out in. */
  protected onDayKeydown(event: KeyboardEvent, day: Date): void {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const inlineStep = getComputedStyle(event.target as HTMLElement).direction === 'rtl' ? -1 : 1;
    const target = dayForKey(day, event.key, event.shiftKey, { inlineStep, weekStartsOn: this.weekStartsOn() });
    if (!target) return;
    event.preventDefault();
    event.stopPropagation();
    const allowed = clampDay(target, this.minDay(), this.maxDay());
    // From a day outside the bounds clamping can point backwards, and a key never moves against itself.
    if (Math.sign(allowed.getTime() - day.getTime()) !== Math.sign(target.getTime() - day.getTime())) return;
    this.focusDay(allowed);
  }

  private focusDay(day: Date): void {
    this.viewDate.set(day);
    this.focusedDay.set(day);
    // Rendered now rather than on the next tick: a repeating key must start from the day just reached.
    this.changes.detectChanges();
    this.host.nativeElement.querySelector<HTMLElement>('[data-slot="calendar-day"][tabindex="0"]')?.focus();
  }

  private toDay(value: CalendarDateValue): Date | null {
    const date = this.parseDate(value);
    return date && startOfDay(date);
  }

  /** The dates of {@link selected} in the order of its shape, whatever the {@link mode}. */
  private selectionDates(): Date[] {
    const val = this.selected();
    if (!val) return [];
    let values: CalendarDateValue[];
    if (this.mode() === 'range') {
      const range = val as DateRange;
      values = [range.start, range.end];
    } else {
      values = [val as CalendarDateValue | CalendarDateValue[]].flat();
    }
    return values.map((value) => this.parseDate(value)).filter((date) => date !== null);
  }

  private parseDate(val: CalendarDateValue): Date | null {
    if (!val) return null;
    if (val instanceof Date) return val;
    if (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val)) {
      const [y, m, d] = val.split('-').map(Number);
      return new Date(y, m - 1, d);
    }
    const d = new Date(val);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  /**
   * Whether `day` is a selected date — compared by calendar day only, so the
   * time-of-day carried by {@link selected} is ignored. In `'range'` mode only the
   * two endpoints count; interior days report through {@link isInRange}.
   */
  isSelected(day: Date): boolean {
    const val = this.selected();
    const mode = this.mode();

    if (!val) return false;

    if (mode === 'single') {
      const d = this.parseDate(val as Date | string);
      return d ? isSameDay(day, d) : false;
    }

    if (mode === 'multi') {
      const arr = (val as (Date | string)[]);
      return arr.some(v => {
        const d = this.parseDate(v);
        return d ? isSameDay(d, day) : false;
      });
    }

    if (mode === 'range') {
      const range = val as DateRange;
      if (range.start && isSameDay(day, range.start)) return true;
      if (range.end && isSameDay(day, range.end)) return true;
      return false;
    }

    return false;
  }

  /**
   * Whether `day` falls strictly between the range endpoints (endpoints themselves
   * return `false` — see {@link isSelected}). Always `false` outside `'range'` mode
   * or while the range is half-open. Endpoints stored out of order are tolerated.
   */
  isInRange(day: Date): boolean {
    if (this.mode() !== 'range') return false;
    const val = this.selected() as DateRange | null;
    if (!val?.start || !val.end) return false;

    // By calendar day: an endpoint carrying a time of day is still an endpoint, not a day inside.
    const time = startOfDay(day).getTime();
    const start = startOfDay(val.start).getTime();
    const end = startOfDay(val.end).getTime();

    return time > Math.min(start, end) && time < Math.max(start, end);
  }

  /**
   * Whether `day` is the opening endpoint of a *complete* range — used only to flatten
   * the trailing corners. Stays `false` while the user has picked a start but no end,
   * so a half-open range still renders as a lone rounded pill.
   */
  isRangeStart(day: Date): boolean {
    if (this.mode() !== 'range') return false;
    const val = this.selected() as DateRange | null;
    return !!(val?.start && isSameDay(day, val.start) && val.end);
  }

  /**
   * Mirror of {@link isRangeStart} for the closing endpoint — flattens the leading
   * corners, and likewise requires both endpoints to be set.
   */
  isRangeEnd(day: Date): boolean {
    if (this.mode() !== 'range') return false;
    const val = this.selected() as DateRange | null;
    return !!(val?.end && isSameDay(day, val.end) && val.start);
  }

  /**
   * Applies a day click for the active {@link mode} and writes the result to
   * {@link selected}: single replaces, multi toggles, range fills start → end and
   * restarts once both ends are set (a day before the current start swaps the two,
   * and the start's own day closes a one-day range). A disabled day is ignored.
   * With the single time field shown, the new date takes its time.
   * The argument is never mutated: the stored value is a copy carrying the chosen
   * time-of-day, so passing a `Date` you still hold a reference to — such as a cell
   * of the `calendarDays()` grid — is safe.
   */
  selectDay(date: Date): void {
    if (this.isDayDisabled(date)) return;
    const day = new Date(date);
    const mode = this.mode();
    const isTimeRange = this.showTimeSelect() && this.timeMode() === 'range';
    let newVal: Date | DateRange | Date[];

    if (mode === 'single') {
      newVal = this.selectSingleDay(day, isTimeRange);
    } else if (mode === 'multi') {
      newVal = this.selectMultiDay(day, isTimeRange);
    } else {
      newVal = this.selectRangeDay(day, isTimeRange);
    }

    this.selected.set(newVal);
    this.pickTime.set('');
  }

  /** The time the single time field gives a newly picked day, or `''` without that field. */
  private singleFieldTime(): string {
    return this.showTimeSelect() && this.timeMode() === 'single' ? this.selectedTimeString() : '';
  }

  private selectSingleDay(day: Date, isTimeRange: boolean): Date {
    if (isTimeRange) {
      this.applyTimeStringToDate(day, this.selectedTimeRange().start);
    } else {
      const [current] = this.selectionDates();
      if (current) {
        day.setHours(current.getHours(), current.getMinutes());
      } else {
        this.applyTimeStringToDate(day, this.singleFieldTime());
      }
    }
    return day;
  }

  private selectMultiDay(day: Date, isTimeRange: boolean): Date[] {
    const currentSelected = this.selected();
    const current = (currentSelected as (Date | string)[]) ?? [];
    const parsedCurrent = current.map(v => this.parseDate(v)).filter(Boolean) as Date[];
    const exists = parsedCurrent.some(d => isSameDay(d, day));

    if (exists) {
      return parsedCurrent.filter(d => !isSameDay(d, day));
    }
    this.applyTimeStringToDate(day, isTimeRange ? this.selectedTimeRange().start : this.singleFieldTime());
    return [...parsedCurrent, day];
  }

  private selectRangeDay(day: Date, isTimeRange: boolean): DateRange {
    const current = (this.selected() as DateRange | null) ?? { start: null, end: null };
    const shared = this.singleFieldTime();
    const times = isTimeRange ? this.selectedTimeRange() : { start: shared, end: shared };

    if (!current.start || current.end) {
      this.applyTimeStringToDate(day, times.start);
      return { start: day, end: null };
    }
    // Which pick opens the range is decided by calendar day: a grid day is at midnight.
    if (startOfDay(day) < startOfDay(current.start)) {
      const end = new Date(current.start);
      this.applyTimeStringToDate(day, times.start);
      this.applyTimeStringToDate(end, times.end);
      return { start: day, end };
    }
    this.applyTimeStringToDate(day, times.end);
    // A one-day range with no end time of its own ends when it starts, not at the midnight before.
    const hasEndTime = isTimeRange && times.end !== '';
    if (!hasEndTime && day < current.start) return { start: current.start, end: new Date(current.start) };
    return { start: current.start, end: day };
  }

  /**
   * `(change)` handler for the single time field. Stamps the `HH:mm` value onto
   * every date of the selection and keeps its shape. In `'single'` mode with
   * nothing selected it selects the month being viewed at that time; in the
   * other modes the time waits for the days picked next. A cleared field is
   * ignored.
   */
  updateTime(event: Event): void {
    const val = (event.target as HTMLInputElement).value;
    if (!val) return;

    const mode = this.mode();
    if (mode === 'single') {
      this.stampSingleDate(val);
      return;
    }
    const dates = this.selectionDates();
    if (dates.length === 0) {
      this.pickTime.set(val);
      return;
    }
    const stamp = (date: Date): Date => {
      const copy = new Date(date);
      this.applyTimeStringToDate(copy, val);
      return copy;
    };
    if (mode === 'multi') {
      this.selected.set(dates.map(stamp));
      return;
    }
    const range = this.selected() as DateRange;
    this.selected.set({ start: range.start && stamp(range.start), end: range.end && stamp(range.end) });
  }

  /** The `'single'` mode date at `time`; without a selection, the viewed date unless it is disabled. */
  private stampSingleDate(time: string): void {
    const [current] = this.selectionDates();
    const date = new Date(current ?? this.viewDate());
    if (!current && this.isDayDisabled(date)) {
      this.pickTime.set(time);
      return;
    }
    this.applyTimeStringToDate(date, time);
    this.selected.set(date);
  }

  /**
   * `(change)` handler for the start field of the range time footer. Always records the
   * raw `HH:mm` in {@link selectedTimeRange}, then stamps it onto the range start in
   * `'range'` mode or onto the selected date in `'single'` mode; in `'multi'` mode it
   * only affects days picked afterwards. A cleared field is ignored.
   */
  updateStartTime(event: Event): void {
    const input = event.target as HTMLInputElement;
    const val = input.value;
    if (!val) return;

    const currentRange = this.selectedTimeRange();
    this.selectedTimeRange.set({ ...currentRange, start: val });

    const [hours, minutes] = val.split(':').map(Number);
    const mode = this.mode();
    const currentSel = this.selected();

    if (mode === 'range') {
      const range = (currentSel as DateRange) ?? { start: null, end: null };
      if (range.start) {
        const newStart = new Date(range.start);
        newStart.setHours(hours, minutes);
        const newRange = { ...range, start: newStart };
        this.selected.set(newRange);
      }
      return;
    }

    if (mode === 'single') {
      this.stampSingleDate(val);
    }
  }

  /**
   * `(change)` handler for the end field of the range time footer. Counterpart to
   * {@link updateStartTime}: records the `HH:mm` in {@link selectedTimeRange}, and
   * stamps it onto the range end only in `'range'` mode with an end already picked.
   *
   * In `'single'` and `'multi'` mode it deliberately leaves {@link selected}
   * alone: those selections are single `Date`s, which carry one time-of-day each
   * — already claimed by the start field — so writing the end time onto them
   * would overwrite the start time rather than record an end. The end of a
   * single-day span lives in `selectedTimeRange().end`, which is what
   * {@link endTimeString} reads back outside `'range'` mode.
   */
  updateEndTime(event: Event): void {
    const input = event.target as HTMLInputElement;
    const val = input.value;
    if (!val) return;

    const currentRange = this.selectedTimeRange();
    this.selectedTimeRange.set({ ...currentRange, end: val });

    const [hours, minutes] = val.split(':').map(Number);
    const mode = this.mode();
    const currentSel = this.selected();

    if (mode === 'range') {
      const range = (currentSel as DateRange) ?? { start: null, end: null };
      if (range.end) {
        const newEnd = new Date(range.end);
        newEnd.setHours(hours, minutes);
        const newRange = { ...range, end: newEnd };
        this.selected.set(newRange);
      }
    }
  }

  private formatTimeFromDate(date: Date | null): string {
    if (!date) return '';
    const hours = date.getHours().toString().padStart(2, '0');
    const minutes = date.getMinutes().toString().padStart(2, '0');
    return `${hours}:${minutes}`;
  }

  private applyTimeStringToDate(date: Date, timeStr: string): void {
    if (!timeStr) return;
    const [hours, minutes] = timeStr.split(':').map(Number);
    date.setHours(hours, minutes);
  }

  /** Moves the visible month back one, without touching {@link selected}. */
  previousMonth(): void {
    const current = this.viewDate();
    this.viewDate.set(new Date(current.getFullYear(), current.getMonth() - 1, 1));
  }

  /** Moves the visible month forward one, without touching {@link selected}. */
  nextMonth(): void {
    const current = this.viewDate();
    this.viewDate.set(new Date(current.getFullYear(), current.getMonth() + 1, 1));
  }

  /**
   * `(valueChange)` handler for the {@link showMonthSelect} picker; `month` is the
   * zero-based month index as a string. Jumps the view to the 1st of that month in
   * the current year.
   */
  onMonthChange(month: string): void {
    const monthNum = Number.parseInt(month, 10);
    const current = this.viewDate();
    this.viewDate.set(new Date(current.getFullYear(), monthNum, 1));
  }

  /**
   * `(valueChange)` handler for the {@link showYearSelect} picker; `year` is the
   * four-digit year as a string. Keeps the visible month and jumps to its 1st.
   */
  onYearChange(year: string): void {
    const yearNum = Number.parseInt(year, 10);
    const current = this.viewDate();
    this.viewDate.set(new Date(yearNum, current.getMonth(), 1));
  }
}
