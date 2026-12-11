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
import { bindOverlayLayer } from '../../lib/overlay-stack.service';
import { cn, getClippingRect } from '../../lib/utils';
import { isOutsideClick, listenForDocumentClicks } from '../../lib/outside-click';
import { UI_LOCALE_ID, createLocaleSelector } from '../../lib/i18n';
import { CALENDAR_LOCALE_EN, CALENDAR_LOCALES } from '../../lib/i18n/calendar.locales';
import { anchorToTopLayer, type TopLayerAlign, type TopLayerHandle } from '../../lib/top-layer';
import {
  CalendarComponent,
  atTime,
  dateLocale,
  timeOfDay,
  type CalendarDateValue,
  type CalendarTime,
  type CalendarYearRange,
} from '../calendar';
export { DateRangePickerComponent } from './sub/date-range-picker.component';

export type PopupPosition = { offsetX: number; actualSide: 'top' | 'bottom' };

export const DEFAULT_POPUP_POSITION: PopupPosition = { offsetX: 0, actualSide: 'bottom' };

export function calculatePopupPosition(element: HTMLElement): PopupPosition {
  const rect = element.getBoundingClientRect();
  const boundary = getClippingRect(element);

  let offsetX = 0;
  let actualSide: 'top' | 'bottom' = 'bottom';

  if (rect.right > boundary.right) {
    offsetX = boundary.right - rect.right - 8;
  } else if (rect.left < boundary.left) {
    offsetX = boundary.left - rect.left + 8;
  }

  const overflowBottom = rect.bottom - boundary.bottom;
  const parentEl = element.parentElement;
  const parentRect = parentEl?.getBoundingClientRect();
  const spaceAbove = parentRect ? parentRect.top - boundary.top : 0;
  const spaceBelow = parentRect ? boundary.bottom - parentRect.bottom : 0;

  if (overflowBottom > 0) {
    actualSide = spaceAbove > spaceBelow ? 'top' : 'bottom';
  }

  return { offsetX, actualSide };
}

export function computePopupClasses(position: PopupPosition): string {
  const sideClasses = {
    top: 'bottom-full mb-1',
    bottom: 'top-full mt-1',
  };
  return cn(
    'absolute ltr:left-0 rtl:right-0 z-50 max-w-[calc(100vw-2rem)] rounded-md border bg-popover p-0 text-popover-foreground shadow-md animate-in fade-in-0 zoom-in-95',
    sideClasses[position.actualSide]
  );
}

export function computePopupStyles(position: PopupPosition): string {
  if (position.offsetX !== 0) {
    return `transform: translateX(${position.offsetX}px);`;
  }
  return '';
}

/**
 * Which edge of the trigger the popup lines up with, honouring the writing
 * direction: the panel is start-aligned, which is the trigger's right edge in
 * RTL — the same thing the `ltr:left-0 rtl:right-0` fallback classes do.
 */
export function popupAlign(anchor: HTMLElement): TopLayerAlign {
  return getComputedStyle(anchor).direction === 'rtl' ? 'end' : 'start';
}

/**
 * Promote the calendar panel into the top layer so it escapes any
 * `overflow: hidden` ancestor (a card, an accordion panel, a scroll area).
 * A `z-index` cannot do this. The returned handle's `release()` must be called
 * when the popup closes; a handle with `promoted: false` means the panel was
 * left alone and the `absolute` fallback positioning still applies.
 */
export function promotePopup(panel: HTMLElement, anchor: HTMLElement): TopLayerHandle {
  return anchorToTopLayer(panel, anchor, { gap: 4, side: 'bottom', align: popupAlign(anchor) });
}

/**
 * DatePickerComponent - A date selection component combining Popover and Calendar
 * 
 * Usage:
 * <ui-date-picker [(date)]="selectedDate" placeholder="Select a date" />
 * <ui-date-picker [showTime]="true" placeholder="Pick date & time" />
 * 
 * Or with reactive forms:
 * <ui-date-picker formControlName="birthDate" />
 */
@Component({
  selector: 'ui-date-picker',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CalendarComponent],
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => DatePickerComponent),
      multi: true,
    },
  ],
  templateUrl: './date-picker.component.html',
  styleUrl: './date-picker.component.css',
  host: {
    class: 'contents',
  },
})
export class DatePickerComponent implements ControlValueAccessor, OnDestroy {
  /** Merged onto the trigger button, whose default width is `w-full sm:w-[240px]` — use it to widen/narrow the field or restyle the border. The popup is unaffected. */
  readonly class = input('');
  /** Muted text shown on the trigger while no date is selected; replaced by {@link formatDate} output once there is one. Defaults to the locale dictionary's `datePlaceholder`. */
  readonly placeholder = input<string>();
  /** Disables the trigger button and makes {@link toggleOpen} a no-op. OR-ed with the state a form pushes through {@link setDisabledState}. */
  readonly disabled = input(false);
  private readonly formDisabled = signal(false);
  protected readonly isDisabled = computed(() => this.disabled() || this.formDisabled());
  /**
   * Adds the calendar's time-of-day selector and includes 2-digit hours and
   * minutes in the trigger label. Also changes dismissal: with time on, picking
   * a day keeps the popup open so the time can still be set, instead of closing
   * on selection (see {@link onDateSelect}).
   */
  readonly showTime = input(false);
  /** BCP 47 tag for the calendar and the trigger label — month/day names and field order, not a timezone. Falls back to `UI_LOCALE_ID`. */
  readonly locale = input<string>();
  private readonly globalLocale = inject(UI_LOCALE_ID);
  private readonly i18n = createLocaleSelector(this.locale, CALENDAR_LOCALES);
  protected readonly placeholderText = computed(
    () => this.placeholder() ?? this.i18n().datePlaceholder ?? CALENDAR_LOCALE_EN.datePlaceholder,
  );
  /** Earliest selectable day (`Date` or `'YYYY-MM-DD'`); see the calendar's `min`. */
  readonly min = input<CalendarDateValue>(null);
  /** Latest selectable day (`Date` or `'YYYY-MM-DD'`); see the calendar's `max`. */
  readonly max = input<CalendarDateValue>(null);
  /** Rejects individual days; see the calendar's `disabledDate`. */
  readonly disabledDate = input<(date: Date) => boolean>();
  /** The years the year select lists; derived from {@link min} and {@link max} when unset. */
  readonly yearRange = input<CalendarYearRange>();
  /**
   * Initial/externally-set date, for `[(date)]` two-way binding with
   * {@link dateChange}. Pushing `null` clears the selection back to the
   * {@link placeholder}; only the initial `null` default is ignored, so a
   * date written through a form control is not clobbered on first render.
   */
  readonly date = input<Date | null>(null);
  /** Emits on every calendar selection (the `[(date)]` half). Fires alongside the `ControlValueAccessor` change callback, so forms and two-way binding stay in sync. */
  readonly dateChange = output<Date | null>();
  /**
   * The time of day of the value as `HH:mm`, apart from the day, for `[(time)]` two-way
   * binding with {@link timeChange}. The value is always its day combined with this time
   * (midnight while it is empty), whether or not {@link showTime} shows the field. Like
   * {@link date}, only a non-empty initial value is applied; a value written through a form
   * control brings its own time.
   */
  readonly time = input('');
  /** Emits the `HH:mm` of the time field on every change (the `[(time)]` half). The value changes with it and is emitted through {@link dateChange} and the form control. */
  readonly timeChange = output<string>();

  readonly isOpen = signal(false);
  /** The value: the picked day at {@link timeValue}. */
  readonly internalValue = signal<Date | null>(null);
  private readonly timeValue = signal('');
  protected readonly calendarTime = computed<CalendarTime>(() => ({ start: this.timeValue(), end: '' }));
  private onChange: (value: Date | null) => void = () => { };
  private onTouched: () => void = () => { };

  private readonly el = inject(ElementRef);
  private readonly document = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);

  @ViewChild('popupEl') popupEl?: ElementRef<HTMLElement>;
  @ViewChild('triggerEl') triggerEl?: ElementRef<HTMLElement>;

  private readonly adjustedPosition = signal<PopupPosition>({ ...DEFAULT_POPUP_POSITION });

  private topLayer: TopLayerHandle | null = null;

  private isFirstDateInput = true;
  private isFirstTimeInput = true;

  constructor() {
    listenForDocumentClicks(this.document, this.destroyRef, () => this.isOpen(), event => this.onDocumentClick(event));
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
      const dateInput = this.date();
      const isInitialRun = this.isFirstDateInput;
      this.isFirstDateInput = false;
      if (dateInput === null && isInitialRun) return;
      untracked(() => this.write(dateInput));
    });
    effect(() => {
      const timeInput = this.time();
      const isInitialRun = this.isFirstTimeInput;
      this.isFirstTimeInput = false;
      if (timeInput === '' && isInitialRun) return;
      untracked(() => this.applyTime(timeInput));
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
    'inline-flex w-full sm:w-[240px] items-center justify-start rounded-md border border-input bg-background text-sm font-normal ring-offset-background',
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
    if (!this.isDisabled()) {
      this.isOpen.update(v => !v);
    }
  }

  /**
   * Calendar `selectedChange` handler: stores the date, emits
   * {@link dateChange}, notifies the form control, and marks it touched.
   * Anything that is not a `Date` is normalised to `null` (a cleared
   * selection). The popup closes here unless {@link showTime} is set.
   */
  onDateSelect(value: unknown): void {
    this.publish(value instanceof Date ? atTime(value, this.timeValue()) : null);
    this.onTouched();
    if (!this.showTime()) {
      this.closeAfterPick();
    }
  }

  /**
   * Calendar `timeChange` handler: stores the time, emits {@link timeChange}, and moves a
   * picked day to it, which is emitted like any other selection.
   */
  onTimeChange(time: CalendarTime): void {
    this.timeValue.set(time.start);
    this.timeChange.emit(time.start);
    const day = this.internalValue();
    if (day) this.publish(atTime(day, time.start));
    this.onTouched();
  }

  private publish(value: Date | null): void {
    this.internalValue.set(value);
    this.dateChange.emit(value);
    this.onChange(value);
  }

  /** Takes a value from outside: it brings its own time. */
  private write(value: Date | null): void {
    // The parent echoing back the day this picker just emitted brings nothing new: the time
    // field keeps what the user left in it, so `[(date)]` and `[(time)]` stay in step.
    const held = this.internalValue();
    if (value && value.getTime() === held?.getTime()) return;
    this.internalValue.set(value);
    this.timeValue.set(value ? timeOfDay(value) : '');
  }

  /** Takes a time from outside: a picked day moves to it, silently like any input. */
  private applyTime(time: string): void {
    this.timeValue.set(time);
    const day = this.internalValue();
    if (day) this.internalValue.set(atTime(day, time));
  }

  /**
   * Document-level click-outside dismissal, listening in the capture phase so it also sees
   * clicks whose target stops propagation. Any click outside this picker's own element
   * closes the popup. Closing this way does not touch the selected value.
   */
  onDocumentClick(event: MouseEvent): void {
    // This picker's own wrapper, not any picker's: a click inside another picker is outside this one.
    if (isOutsideClick(event, this.el.nativeElement)) {
      this.isOpen.set(false);
    }
  }

  /**
   * Renders the trigger label: long month, numeric day and year in
   * {@link locale} (or `UI_LOCALE_ID`), plus 2-digit hour and minute when {@link showTime} is on.
   * Exposed so a host template can reuse the exact same label formatting.
   */
  formatDate(date: Date): string {
    const options: Intl.DateTimeFormatOptions = {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      ...(this.showTime() ? { hour: '2-digit', minute: '2-digit' } : {})
    };
    return date.toLocaleDateString(dateLocale(this.locale(), this.globalLocale()), options);
  }

  /** `ControlValueAccessor`: sets the displayed date. Unlike the {@link date} input this *does* accept `null`, which clears the selection back to the {@link placeholder}. */
  writeValue(value: Date | null): void {
    this.write(value);
  }

  /** `ControlValueAccessor`: the callback fires on each calendar selection, with the same value as {@link dateChange}. */
  registerOnChange(fn: (value: Date | null) => void): void {
    this.onChange = fn;
  }

  /** `ControlValueAccessor`: marked touched on the first selection, not on opening or blurring the trigger. */
  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }

  /** `ControlValueAccessor`: `control.disable()` disables the trigger. */
  setDisabledState(isDisabled: boolean): void {
    this.formDisabled.set(isDisabled);
  }
}

