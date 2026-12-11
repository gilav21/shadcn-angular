import {
  Component,
  ChangeDetectionStrategy,
  input,
  output,
  computed,
  signal,
  forwardRef,
  effect,
  untracked,
  ElementRef,
  inject,
  ViewChild,
  OnDestroy,
  DestroyRef,
} from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import { bindOverlayLayer } from '../../../lib/overlay-stack.service';
import { cn } from '../../../lib/utils';
import { isOutsideClick, listenForDocumentClicks } from '../../../lib/outside-click';
import { UI_LOCALE_ID, createLocaleSelector } from '../../../lib/i18n';
import { CALENDAR_LOCALE_EN, CALENDAR_LOCALES } from '../../../lib/i18n/calendar.locales';
import type { TopLayerHandle } from '../../../lib/top-layer';
import {
  CalendarComponent,
  DateRange,
  atTime,
  dateLocale,
  orderRange,
  timeOfDay,
  type CalendarDateValue,
  type CalendarTime,
  type CalendarYearRange,
} from '../../calendar';
import { DEFAULT_POPUP_POSITION, calculatePopupPosition, computePopupClasses, computePopupStyles, promotePopup, PopupPosition } from '../date-picker.component';

/**
 * DateRangePickerComponent - For selecting a date range
 *
 * Usage:
 * <ui-date-range-picker (rangeChange)="onRangeChange($event)" />
 */
@Component({
  selector: 'ui-date-range-picker',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CalendarComponent],
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => DateRangePickerComponent),
      multi: true,
    },
  ],
  templateUrl: './date-range-picker.component.html',
  styleUrl: './date-range-picker.component.css',
  host: {
    class: 'contents',
  },
})
export class DateRangePickerComponent implements ControlValueAccessor, OnDestroy {
  /** Merged onto the trigger button, whose default width is `w-full sm:w-[300px]` (wider than the single picker, to fit two formatted dates). The popup is unaffected. */
  readonly class = input('');
  /** Muted text on the trigger while no start date is chosen. Once only a start exists the label becomes `<start> - ...`; with both it is `<start> - <end>`. Defaults to the locale dictionary's `dateRangePlaceholder`. */
  readonly placeholder = input<string>();
  /** Disables the trigger button and makes {@link toggleOpen} a no-op. OR-ed with the state a form pushes through {@link setDisabledState}. */
  readonly disabled = input(false);
  private readonly formDisabled = signal(false);
  protected readonly isDisabled = computed(() => this.disabled() || this.formDisabled());
  /**
   * Adds the calendar's start/end time selectors (see {@link time}) and appends 2-digit
   * hours and minutes to both trigger labels. It also suppresses the
   * auto-close once both ends are picked, so the times can still be set.
   */
  readonly showTime = input(false);
  /** BCP 47 tag for the calendar and the trigger label — month/day names and field order, not a timezone. Falls back to `UI_LOCALE_ID`. */
  readonly locale = input<string>();
  private readonly globalLocale = inject(UI_LOCALE_ID);
  private readonly i18n = createLocaleSelector(this.locale, CALENDAR_LOCALES);
  protected readonly placeholderText = computed(
    () => this.placeholder() ?? this.i18n().dateRangePlaceholder ?? CALENDAR_LOCALE_EN.dateRangePlaceholder,
  );
  /** Earliest selectable day (`Date` or `'YYYY-MM-DD'`); see the calendar's `min`. */
  readonly min = input<CalendarDateValue>(null);
  /** Latest selectable day (`Date` or `'YYYY-MM-DD'`); see the calendar's `max`. */
  readonly max = input<CalendarDateValue>(null);
  /** Rejects individual days; see the calendar's `disabledDate`. */
  readonly disabledDate = input<(date: Date) => boolean>();
  /** The years the year select lists; derived from {@link min} and {@link max} when unset. */
  readonly yearRange = input<CalendarYearRange>();

  readonly isOpen = signal(false);
  /** The value: each end is its day combined with the time of its field, in day order. */
  readonly rangeValue = signal<DateRange>({ start: null, end: null });
  protected readonly timeValue = signal<CalendarTime>({ start: '', end: '' });
  /**
   * The `HH:mm` of the start and end fields, apart from the days, for `[(time)]` two-way
   * binding with {@link timeChange}. Each end of the value is its day combined with its
   * time (midnight while empty), whether or not {@link showTime} shows the fields. Only a
   * non-empty initial value is applied; a range written through a form control brings its
   * own times.
   */
  readonly time = input<CalendarTime>({ start: '', end: '' });
  /**
   * Emits the range on every calendar click — including the half-finished
   * `{ start, end: null }` state after the first click — so a consumer must
   * check `end` before treating it as a complete range. Fires alongside the
   * `ControlValueAccessor` change callback.
   */
  readonly rangeChange = output<DateRange>();
  /** Emits the `HH:mm` start/end times on every change of the fields (the `[(time)]` half). The range changes with them and is emitted through {@link rangeChange} and the form control. */
  readonly timeChange = output<CalendarTime>();

  private isFirstTimeInput = true;

  private onChange: (value: DateRange) => void = () => { };
  private onTouched: () => void = () => { };

  private readonly el = inject(ElementRef);
  private readonly document = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);

  @ViewChild('popupEl') popupEl?: ElementRef<HTMLElement>;
  @ViewChild('triggerEl') triggerEl?: ElementRef<HTMLElement>;

  private readonly adjustedPosition = signal<PopupPosition>({ ...DEFAULT_POPUP_POSITION });

  private topLayer: TopLayerHandle | null = null;

  constructor() {
    listenForDocumentClicks(this.document, this.destroyRef, () => this.isOpen(), event => this.onDocumentClick(event));
    effect(() => {
      const timeInput = this.time();
      const isInitialRun = this.isFirstTimeInput;
      this.isFirstTimeInput = false;
      if (isInitialRun && !timeInput.start && !timeInput.end) return;
      untracked(() => this.applyTime(timeInput));
    });
    // A disabled picker keeps no popup to pick from, whether the input or the form disabled it.
    effect(() => {
      if (!this.isDisabled()) return;
      this.keepFocusFromTheClosingPopup();
      this.isOpen.set(false);
    });
    // Non-modal layer: the stack gives Escape to the innermost open layer.
    bindOverlayLayer(() => this.isOpen(), {
      modal: false,
      dismiss: () => {
        this.triggerEl?.nativeElement.focus();
        this.isOpen.set(false);
      },
    });
    effect(() => {
      if (!this.isOpen()) {
        this.releasePopup();
        return;
      }
      this.adjustedPosition.set({ offsetX: 0, actualSide: 'bottom' });
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          this.positionPopup();
        });
      });
    });
  }

  /** The focused day goes away with the popup, so the trigger takes the focus back. */
  private closeAfterPick(): void {
    if (this.popupEl?.nativeElement.contains(document.activeElement)) this.triggerEl?.nativeElement.focus();
    this.isOpen.set(false);
  }

  /**
   * Focus inside a popup that goes away falls to the document, and the disabled trigger
   * cannot take it, so the element around them does.
   */
  private keepFocusFromTheClosingPopup(): void {
    const holder = this.triggerEl?.nativeElement.parentElement;
    if (!holder || !this.popupEl?.nativeElement.contains(document.activeElement)) return;
    holder.tabIndex = -1;
    holder.addEventListener('blur', () => holder.removeAttribute('tabindex'), { once: true });
    holder.focus();
  }

  /** Releases the top-layer promotion when the component is torn down while open. */
  ngOnDestroy(): void {
    this.releasePopup();
  }

  readonly buttonClasses = computed(() => cn(
    'inline-flex w-full sm:w-[300px] items-center justify-start rounded-md border border-input bg-background text-sm font-normal ring-offset-background',
    'hover:bg-accent hover:text-accent-foreground',
    'focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2',
    'disabled:cursor-not-allowed disabled:opacity-50',
    this.class()
  ));

  readonly popupClasses = computed(() => computePopupClasses(this.adjustedPosition()));

  readonly popupStyles = computed(() => computePopupStyles(this.adjustedPosition()));

  /**
   * Promotes the open panel into the top layer, where the helper's own
   * flip/clamp logic positions it, and only falls back to
   * {@link calculatePopupPosition} when the promotion did not happen.
   */
  private positionPopup(): void {
    const panel = this.popupEl?.nativeElement;
    const anchor = this.triggerEl?.nativeElement;
    if (!panel) return;
    this.releasePopup();
    if (anchor) {
      const handle = promotePopup(panel, anchor);
      if (handle.promoted) {
        this.topLayer = handle;
        return;
      }
    }
    this.adjustedPosition.set(calculatePopupPosition(panel));
  }

  private releasePopup(): void {
    this.topLayer?.release();
    this.topLayer = null;
  }

  /** Opens or closes the calendar popup (the trigger's click handler); ignored while the input or the form disables the picker. Opening re-runs the flip/shift positioning against the viewport. */
  toggleOpen(): void {
    if (this.isDisabled()) return;
    this.isOpen.update(v => !v);
  }

  /**
   * Calendar `selectedChange` handler: stores the range, emits
   * {@link rangeChange}, notifies the form control and marks it touched. Values
   * that are not a `{ start, end }` object are ignored outright — the existing
   * range is kept rather than cleared. The popup closes only once both ends are
   * set and {@link showTime} is off.
   */
  onRangeSelect(value: unknown): void {
    if (value && typeof value === 'object' && 'start' in value) {
      const range = this.withTimes(value as DateRange, this.timeValue());
      this.publish(range);
      this.onTouched();

      if (range.start && range.end && !this.showTime()) {
        this.closeAfterPick();
      }
    }
  }

  /**
   * Calendar time-selector handler: stores the times, emits {@link timeChange}, and moves
   * the ends of the range to them, which is emitted like any other selection. It does not
   * touch the popup's open state.
   */
  onTimeChange(time: CalendarTime): void {
    this.timeValue.set(time);
    this.timeChange.emit(time);
    const { start, end } = this.rangeValue();
    if (start || end) this.publish(this.withTimes({ start, end }, time));
    this.onTouched();
  }

  private publish(range: DateRange): void {
    this.rangeValue.set(range);
    this.rangeChange.emit(range);
    this.onChange(range);
  }

  /**
   * `range` with each end moved to its time of day. A range never comes out inverted: on a
   * single day an end time earlier than the start time (an empty end time is midnight) lifts
   * the end to the start.
   */
  private withTimes(range: DateRange, time: CalendarTime): DateRange {
    const start = range.start && atTime(range.start, time.start);
    const end = range.end && atTime(range.end, time.end);
    return { start, end: start && end && end < start ? new Date(start) : end };
  }

  /** Takes times from outside: the ends of the range move to them, silently like any input. */
  private applyTime(time: CalendarTime): void {
    this.timeValue.set(time);
    this.rangeValue.set(this.withTimes(this.rangeValue(), time));
  }

  /**
   * Document-level click-outside dismissal, listening in the capture phase so it also sees
   * clicks whose target stops propagation. Any click outside this picker's own element
   * closes the popup. A half-picked range survives the close and can be finished on reopen.
   */
  onDocumentClick(event: MouseEvent): void {
    // This picker's own wrapper, not any picker's: a click inside another picker is outside this one.
    if (isOutsideClick(event, this.el.nativeElement)) {
      this.isOpen.set(false);
    }
  }

  /**
   * Renders one end of the trigger label: short month, numeric day and year in
   * {@link locale} (or `UI_LOCALE_ID`), plus 2-digit hour and minute when {@link showTime} is on.
   * The abbreviated month keeps both dates on one line; the single-date picker
   * uses the long month instead.
   */
  formatDate(date: Date): string {
    const options: Intl.DateTimeFormatOptions = {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      ...(this.showTime() ? { hour: '2-digit', minute: '2-digit' } : {})
    };
    return date.toLocaleDateString(dateLocale(this.locale(), this.globalLocale()), options);
  }

  /**
   * `ControlValueAccessor`: sets both ends of the range, which brings its own times; `null`
   * resets to `{ start: null, end: null }` and empty times and restores the {@link placeholder}.
   * A range written end-before-start is read start-to-end.
   */
  writeValue(value: DateRange | null): void {
    const range = value ? orderRange(value) : { start: null, end: null };
    this.rangeValue.set(range);
    this.timeValue.set({
      start: range.start ? timeOfDay(range.start) : '',
      end: range.end ? timeOfDay(range.end) : '',
    });
  }

  /** `ControlValueAccessor`: the form value is the `DateRange`, each end carrying its time. It also fires for the intermediate `end: null` state, so validate completeness in the form. */
  registerOnChange(fn: (value: DateRange) => void): void {
    this.onChange = fn;
  }

  /** `ControlValueAccessor`: marked touched on the first date click, not on opening or blurring the trigger. */
  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }

  /** `ControlValueAccessor`: `control.disable()` disables the trigger. */
  setDisabledState(isDisabled: boolean): void {
    this.formDisabled.set(isDisabled);
  }
}
