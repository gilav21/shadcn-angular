import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  forwardRef,
  inject,
  input,
  model,
  signal,
  untracked,
} from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import { cva } from 'class-variance-authority';
import { cn } from '../../lib/utils';
import { formatDate, resolveLocale, UI_LOCALE_ID } from '../../lib/i18n';
import { TIME_PICKER_LOCALES, type TimePickerLocale } from './time-picker.locales';
import {
  dayPeriodFor,
  displayHour,
  formatTimeValue,
  hoursFromDisplay,
  parseSegmentDigits,
  parseTimeValue,
  segmentBounds,
  segmentDisplay,
  stepSegment,
  timeLayout,
  type DayPeriod,
  type TimeLayout,
  type TimeSegmentKind,
} from './time-picker.format';

const timePickerWrapperVariants = cva(
  'inline-flex w-fit items-center gap-0.5 border-input bg-transparent px-2 transition-colors focus-within:border-ring focus-within:ring-ring/50 focus-within:ring-[3px] aria-disabled:pointer-events-none aria-disabled:opacity-50',
  {
    variants: {
      variant: {
        outline: 'dark:bg-input/30 rounded-lg border',
        underline: 'rounded-none border-b border-x-0 border-t-0 shadow-none focus-within:ring-0',
        ghost: 'border-none shadow-none focus-within:ring-0',
      },
    },
    defaultVariants: { variant: 'outline' },
  },
);

export type TimePickerVariant = 'outline' | 'underline' | 'ghost';

/** One rendered piece of the field: a number box, or the meridiem button. */
export interface TimeSegment {
  readonly kind: TimeSegmentKind;
  readonly text: string;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly label: string;
  /** The separator that follows this segment; empty after the last one. */
  readonly separator: string;
}

/** Gives each instance's value-text element a document-unique id. */
let timePickerInstances = 0;

/** Which dictionary entry names each segment to a screen reader. */
const SEGMENT_NAME = {
  hour: 'hour',
  minute: 'minute',
  second: 'second',
  dayPeriod: 'period',
} as const satisfies Record<TimeSegmentKind, keyof TimePickerLocale>;

/** The deletions a person makes; the others (`deleteCompositionText`) are an input method swapping the text it is composing. */
const USER_DELETIONS: ReadonlySet<string> = new Set([
  'deleteContentBackward',
  'deleteContentForward',
  'deleteByCut',
  'deleteByDrag',
]);

/** Which way an arrow key moves a segment; 0 for a key this control ignores. */
function stepFor(key: string): number {
  if (key === 'ArrowUp') return 1;
  if (key === 'ArrowDown') return -1;
  return 0;
}

/**
 * A time of day, edited one segment at a time.
 *
 * ### The value is `"HH:mm"`, never a `Date`
 *
 * A `Date` is an instant and a time of day is not — see
 * `specs/form-controls-small-spec.md` §3.2. `"HH:mm"` is what
 * `<input type="time">` uses, what a SQL `TIME` column takes, and what JSON
 * round-trips unchanged. The stored value is always 24-hour; **12-hour is a
 * rendering choice**, made from the locale rather than from an input.
 *
 * ### The layout comes from the locale
 *
 * Segment order, separators, the names of the two halves of the day and the
 * digits themselves are all read from `Intl` — see §3.7 for the 82-locale
 * sweep behind that. `zh-TW` renders `下午9:05`, meridiem first, and this
 * control renders it that way because the locale says so, not because anything
 * here knows about Chinese.
 *
 * ### Incomplete is empty
 *
 * An hour with no minute is not a time, so the value stays `null` until both
 * are set. This is what a native time input does, and anything else means a
 * form can submit half a reading.
 *
 * ### Why a fieldset, and why it is forced left-to-right
 *
 * The segments are a named group of related controls, which is what a
 * fieldset *is* — so the grouping is carried by a native element rather than
 * by an ARIA role bolted onto a div.
 *
 * The direction is pinned left-to-right on purpose, and it is measured rather
 * than assumed: across all 82 locales in the §3.7 sweep the hour always
 * precedes the minute, because no locale reads a clock right-to-left. In an
 * RTL page a default-direction row would reverse the boxes and render 23:05
 * as 05:23 — not a different convention, just wrong.
 *
 * Focus is watched with the bubbling focusout event rather than blur, because
 * blur does not bubble and moving between two segments is not leaving the
 * control.
 */
@Component({
  selector: 'ui-time-picker',
  exportAs: 'uiTimePicker',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => TimePickerComponent),
      multi: true,
    },
  ],
  templateUrl: './time-picker.component.html',
  styleUrl: './time-picker.component.css',
  host: { class: 'contents' },
})
export class TimePickerComponent implements ControlValueAccessor {
  /**
   * The time as `"HH:mm"`, or `"HH:mm:ss"` with {@link withSeconds}.
   *
   * A `model()` named exactly `value` is what makes this a valid Signal Forms
   * `FormValueControl`, and it doubles as the `valueChange` output.
   */
  readonly value = model<string | null>(null);

  /** BCP-47 tag. Falls back to the app-wide `UI_LOCALE_ID`. */
  readonly locale = input<string>();
  /** Adds a seconds segment, and widens the value to `"HH:mm:ss"`. */
  readonly withSeconds = input<boolean>(false);
  /** OR-ed with the state a reactive form pushes via `setDisabledState`. */
  readonly disabled = input<boolean>(false);
  /** Accessible name for the group of segments. Unset, it is the locale's `time`. */
  readonly ariaLabel = input<string>();
  /** Id of the hidden element holding {@link valueText}; the group's `aria-describedby` points at it. */
  protected readonly valueTextId = `time-picker-value-${++timePickerInstances}`;
  /** Extra classes merged onto the wrapper. */
  readonly class = input('');
  /** Visual style of the wrapper: `outline`, `underline` or `ghost`. */
  readonly variant = input<TimePickerVariant>('outline');

  private readonly globalLocale = inject(UI_LOCALE_ID);

  private readonly _hours = signal<number | null>(null);
  private readonly _minutes = signal<number | null>(null);
  private readonly _seconds = signal<number>(0);
  private readonly _period = signal<DayPeriod>('am');
  private readonly _formDisabled = signal(false);
  /** The last `value` this component published or followed; only another one is a write from outside. */
  private followed: string | null = null;
  /**
   * The digits typed into one segment since it was focused, as a native time field keeps them:
   * what a keystroke means depends on the one before it, not on the text the field shows.
   */
  private typing: { readonly kind: TimeSegmentKind; readonly digits: string } | null = null;

  readonly resolvedLocale = computed(() => this.locale() ?? this.globalLocale());
  /**
   * Dictionary for the default accessible name, in the app's UI language
   * (`UI_LOCALE_ID`), not the formatting `locale`: a field formatted `de-DE`
   * in an English app is still named in English.
   */
  private readonly t = computed(() => resolveLocale(undefined, TIME_PICKER_LOCALES, this.globalLocale()));
  /** The field's accessible name: {@link ariaLabel}, else the locale's `time`. */
  protected readonly resolvedAriaLabel = computed(() => this.ariaLabel() ?? this.t().time);
  readonly isDisabled = computed(() => this.disabled() || this._formDisabled());

  readonly layout = computed<TimeLayout>(() =>
    timeLayout(this.resolvedLocale(), this.withSeconds()),
  );

  readonly segments = computed<readonly TimeSegment[]>(() => {
    const layout = this.layout();
    return layout.order.map((kind, index) => ({
      ...this.describe(kind, layout),
      separator: layout.separators[index] ?? '',
    }));
  });

  /**
   * What a screen reader hears for the whole control — the group's accessible
   * description: the time as the locale writes it ("2:30 PM", "14:30"), on the
   * same 12/24-hour clock the segments show. Empty while there is no time.
   *
   * `timeStyle` rather than `hour: 'numeric'`, which drops the leading zero a
   * 24-hour locale writes ("0:05" for "00:05"); `hourCycle` rather than
   * `hour12: false`, which some engines render as "24:05" at midnight.
   */
  readonly valueText = computed(() => {
    // What the segments show: `value` does not hear of a form write.
    const parts = parseTimeValue(this.asValue());
    if (parts === null) return '';
    const at = new Date(Date.UTC(1970, 0, 1, parts.hours, parts.minutes, parts.seconds));
    return formatDate(at, this.resolvedLocale(), {
      timeStyle: this.withSeconds() ? 'medium' : 'short',
      hourCycle: this.layout().hour12 ? 'h12' : 'h23',
      timeZone: 'UTC',
    });
  });

  readonly wrapperClasses = computed(() =>
    cn(timePickerWrapperVariants({ variant: this.variant() }), this.class()),
  );

  private onChange: (value: string | null) => void = () => {};
  private onTouched: () => void = () => {};

  constructor() {
    // `value` is this effect's only dependency, hence `untracked` around the
    // segment reads.
    // The default `null` is not applied at creation: that would clear what a form wrote
    // before this first ran.
    effect(() => {
      const incoming = this.value();
      if (incoming === this.followed) return;
      this.followed = incoming;
      untracked(() => {
        // A value the segments already show is not a write to render: typing an
        // hour without a minute commits `null`, and rendering that would wipe the hour.
        if (incoming !== this.asValue()) this.render(incoming);
      });
    });
  }

  /**
   * An `input` event of one segment's field. A single digit typed there goes to the segment's
   * typing buffer ({@link typeDigit}), so `0` then `9` is nine whatever the field showed before;
   * a single character that is not a digit is dropped and the buffer kept; a deletion empties the
   * segment, as in a native time field (not `14` to `1`, `0`, `00`; seconds read as `00`, which
   * is what an empty one means). Anything else (a paste, a field filled by script) is read whole
   * by {@link onSegmentInput}. Segments do not move on by themselves after two digits.
   */
  protected onFieldInput(kind: TimeSegmentKind, event: Event): void {
    const field = event.target as HTMLInputElement;
    const inputType = event instanceof InputEvent ? event.inputType : '';
    if (USER_DELETIONS.has(inputType)) {
      this.typing = null;
      this.clear(kind);
      field.value = this.describe(kind, this.layout()).text;
      return;
    }
    const typed = this.typedCharacter(event, inputType);
    if (typed === null) {
      this.onSegmentInput(kind, field.value, field);
      return;
    }
    const digit = parseSegmentDigits(typed, this.layout().digits);
    if (digit !== null) this.typeDigit(kind, digit);
    field.value = this.shownWhileTyping(kind);
  }

  /** Selecting what is there shows that the next digit replaces it. */
  protected onSegmentFocus(event: FocusEvent): void {
    (event.target as HTMLInputElement).select();
  }

  /** Leaving a segment shows what it holds, so a digit still waiting for its partner does not stay on screen. */
  protected onSegmentBlur(kind: TimeSegmentKind, event: FocusEvent): void {
    this.typing = null;
    (event.target as HTMLInputElement).value = this.describe(kind, this.layout()).text;
  }

  /**
   * The one character a keystroke added, or `null` when the event is not a keystroke (a paste puts
   * in several). A soft keyboard may report each key as part of a composition, whose data is the
   * whole composing text so far, so its last character is the key.
   */
  private typedCharacter(event: Event, inputType: string): string | null {
    if (!(event instanceof InputEvent)) return null;
    const characters = [...(event.data ?? '')];
    if (inputType === 'insertText' && characters.length === 1) return characters[0];
    if (inputType === 'insertCompositionText') return characters.at(-1) ?? null;
    return null;
  }

  /**
   * One digit into the buffer. Two digits fill a segment; a third, or a pair beyond the
   * segment's maximum (`2` then `3` in a 12-hour hour), starts over from the new digit.
   */
  private typeDigit(kind: TimeSegmentKind, digit: number): void {
    const bounds = segmentBounds(kind, this.layout().hour12);
    const held = this.typing?.kind === kind ? this.typing.digits : '';
    const joined = `${held}${digit}`;
    const digits = held.length < 2 && Number(joined) <= bounds.max ? joined : String(digit);
    this.typing = { kind, digits };
    // A first 0 in a segment that has no 0 (a 12-hour hour) waits for the digit that follows it:
    // the field shows it, the value keeps the previous hour, and leaving the segment drops it.
    if (Number(digits) >= bounds.min) this.apply(kind, Number(digits));
  }

  private shownWhileTyping(kind: TimeSegmentKind): string {
    const layout = this.layout();
    const typing = this.typing;
    if (typing?.kind === kind && Number(typing.digits) < segmentBounds(kind, layout.hour12).min) {
      return segmentDisplay(Number(typing.digits), kind, layout);
    }
    return this.describe(kind, layout).text;
  }

  /**
   * Digits put into one segment as a whole (a paste, an input method, a script), read through
   * the locale's own glyphs.
   *
   * A segment holds two digits, so a longer run keeps its last two, as a native
   * time field does. The field is then written back from the model: when the
   * clamped value equals the one already shown, the `[value]` binding sees no
   * change and would leave the stray keystrokes on screen (`59` + `4` = `594`).
   */
  onSegmentInput(kind: TimeSegmentKind, raw: string, field?: HTMLInputElement): void {
    this.typing = null;
    const typed = parseSegmentDigits(raw, this.layout().digits);
    if (typed !== null) {
      const bounds = segmentBounds(kind, this.layout().hour12);
      this.apply(kind, Math.min(Math.max(typed % 100, bounds.min), bounds.max));
    } else if (raw.trim() === '') {
      this.clear(kind);
    }
    // Otherwise the box holds only characters that are not digits: ignore them rather than wipe a valid segment.

    if (field) field.value = this.describe(kind, this.layout()).text;
  }

  /** Arrow keys step the segment under the caret, as a spinbutton does. */
  onSegmentKeydown(kind: TimeSegmentKind, event: KeyboardEvent): void {
    const step = stepFor(event.key);
    if (step === 0) return;

    event.preventDefault();
    this.typing = null;
    const layout = this.layout();
    if (kind === 'dayPeriod') {
      this.togglePeriod();
      return;
    }

    this.apply(kind, this.steppedValue(kind, step, layout));
    if (event.target instanceof HTMLInputElement) event.target.value = this.describe(kind, layout).text;
  }

  /** An empty segment starts at the end the arrow points away from: up gives its minimum, down its maximum. */
  private steppedValue(kind: Exclude<TimeSegmentKind, 'dayPeriod'>, step: number, layout: TimeLayout): number {
    const bounds = segmentBounds(kind, layout.hour12);
    if (this.rawOf(kind) !== null) return stepSegment(this.describe(kind, layout).value, step, bounds);
    return step > 0 ? bounds.min : bounds.max;
  }

  /** The meridiem is a two-state control, so activating it flips it. */
  togglePeriod(): void {
    const next: DayPeriod = this._period() === 'am' ? 'pm' : 'am';
    this._period.set(next);

    const hours = this._hours();
    if (hours !== null) {
      this._hours.set(hoursFromDisplay(displayHour(hours, true), next, true));
    }
    this.commit();
  }

  /**
   * `focusout` handler for the whole control: marks it touched only when focus
   * lands outside it, since moving from one segment to another also fires
   * `focusout`.
   */
  onFocusOut(event: FocusEvent): void {
    const control = event.currentTarget;
    const next = event.relatedTarget;
    if (control instanceof Node && next instanceof Node && control.contains(next)) return;
    this.onTouched();
  }

  /**
   * Renders a form value as-is, without emitting — always, even `null` over a
   * half-typed time, so `form.reset()` clears every segment. A form write is
   * never an echo of our own commit.
   *
   * Known limitation: through a `[(value)]` binding, setting the bound signal
   * to `null` while it already holds `null` (which a half-typed time emits) is
   * a no-op by signal equality and cannot clear the typed digits; reset
   * through a form, or set a complete time.
   */
  writeValue(value: string | null): void {
    this.render(value);
  }

  registerOnChange(fn: (value: string | null) => void): void {
    this.onChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }

  setDisabledState(isDisabled: boolean): void {
    this._formDisabled.set(isDisabled);
  }

  /** One segment's current state, in the terms the locale renders it in. */
  private describe(
    kind: TimeSegmentKind,
    layout: TimeLayout,
  ): Omit<TimeSegment, 'separator'> {
    if (kind === 'dayPeriod') {
      const period = this._period();
      return {
        kind,
        text: layout.dayPeriods[period],
        value: period === 'am' ? 0 : 1,
        min: 0,
        max: 1,
        label: this.t()[SEGMENT_NAME[kind]],
      };
    }

    const bounds = segmentBounds(kind, layout.hour12);
    const raw = this.rawOf(kind);
    const shown = raw === null ? null : this.toShown(kind, raw, layout);

    return {
      kind,
      text: shown === null ? '' : segmentDisplay(shown, kind, layout),
      value: shown ?? bounds.min,
      min: bounds.min,
      max: bounds.max,
      label: this.t()[SEGMENT_NAME[kind]],
    };
  }

  private rawOf(kind: TimeSegmentKind): number | null {
    if (kind === 'hour') return this._hours();
    if (kind === 'minute') return this._minutes();
    return this._seconds();
  }

  private toShown(kind: TimeSegmentKind, raw: number, layout: TimeLayout): number {
    return kind === 'hour' ? displayHour(raw, layout.hour12) : raw;
  }

  private apply(kind: TimeSegmentKind, shown: number): void {
    if (kind === 'hour') {
      this._hours.set(hoursFromDisplay(shown, this._period(), this.layout().hour12));
    } else if (kind === 'minute') {
      this._minutes.set(shown);
    } else {
      this._seconds.set(shown);
    }
    this.commit();
  }

  private clear(kind: TimeSegmentKind): void {
    if (kind === 'hour') this._hours.set(null);
    else if (kind === 'minute') this._minutes.set(null);
    else this._seconds.set(0);
    this.commit();
  }

  /**
   * Show a value without emitting.
   *
   * The split between this and {@link commit} is what keeps a form writing in
   * from looking like a user typing — Risk R-3.
   */
  private render(value: string | null): void {
    this.typing = null;
    const parts = parseTimeValue(value);
    if (parts === null) {
      this._hours.set(null);
      this._minutes.set(null);
      this._seconds.set(0);
      return;
    }

    this._hours.set(parts.hours);
    this._minutes.set(parts.minutes);
    this._seconds.set(parts.seconds);
    this._period.set(dayPeriodFor(parts.hours));
  }

  /**
   * The one path a user-driven change takes.
   *
   * An hour with no minute is not a time, so the value stays `null` until both
   * are set — the same rule `<input type="time">` follows. Anything else lets
   * a form submit half a reading.
   */
  private commit(): void {
    const next = this.asValue();
    this.onChange(next);
    this.followed = next;
    this.value.set(next);
  }

  /** What the segments currently add up to, or `null` if they are incomplete. */
  private asValue(): string | null {
    const hours = this._hours();
    const minutes = this._minutes();
    if (hours === null || minutes === null) return null;
    return formatTimeValue({ hours, minutes, seconds: this._seconds() }, this.withSeconds());
  }
}
