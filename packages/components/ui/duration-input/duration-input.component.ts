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
import {
  formatList,
  formatNumber,
  localeDigits,
  resolveLocale,
  toAsciiDigits,
  UI_LOCALE_ID,
} from '../../lib/i18n';
import { DURATION_INPUT_LOCALES } from './duration-input.locales';
import {
  LEADING_WIDTH,
  SEGMENT_WIDTH,
  fromParts,
  segmentMax,
  segmentText,
  toParts,
  type DurationParts,
  type DurationUnit,
} from './duration-input.format';

const durationInputWrapperVariants = cva(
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

export type DurationInputVariant = 'outline' | 'underline' | 'ghost';

/** One editable segment, as the template renders it. */
export interface DurationSegment {
  readonly unit: DurationUnit;
  readonly value: number;
  readonly text: string;
  readonly isLeading: boolean;
  readonly max: number;
  readonly label: string;
  /** The segment's amount as its locale says it — "1 hour", "2 heures". */
  readonly valueText: string;
  /** Width in `ch`, sized to this segment's own digits. */
  readonly width: number;
}

/** The leading segment is unpadded; every following one is two digits wide. */
function widthFor(index: number): number {
  return index === 0 ? LEADING_WIDTH : SEGMENT_WIDTH;
}

/**
 * How wide a segment's box needs to be, in `ch`.
 *
 * Sized to the digits it actually holds, because the leading segment has no
 * fixed width: it absorbs everything above it, so it may hold `5400` as
 * readily as `1`. Leaving it `auto` is what a text input does *not* handle —
 * an input with no width falls back to its `size` attribute, which defaults to
 * **20 characters**, so a one-digit hour rendered a 181px box.
 *
 * The `+ 1` is breathing room so the caret has somewhere to sit past the last
 * digit.
 */
function boxWidth(text: string, placeholder: string): number {
  return Math.max(2, text.length, placeholder.length) + 1;
}

/** Which way an arrow key moves a segment; 0 for a key this control ignores. */
function stepFor(key: string): number {
  if (key === 'ArrowUp') return 1;
  if (key === 'ArrowDown') return -1;
  return 0;
}

/** Gives each instance's value-text element a document-unique id. */
let durationInputInstances = 0;

/** The `Intl` unit each segment is spoken in, so plurals and words come from the locale. */
const INTL_UNIT: Record<DurationUnit, string> = {
  hours: 'hour',
  minutes: 'minute',
  seconds: 'second',
};

/** "1 hour", "30 minutes", "2 Stunden" — the amount with its unit, pluralised by the locale. */
function spokenAmount(value: number, unit: DurationUnit, locale: string): string {
  return formatNumber(value, locale, { style: 'unit', unit: INTL_UNIT[unit], unitDisplay: 'long' });
}

/** Arabic-Indic, Persian and full-width digits, readable whatever the field's own locale is. */
const FOREIGN_DIGITS: readonly (readonly string[])[] = ['arab', 'arabext', 'fullwide'].map(system =>
  localeDigits(`en-u-nu-${system}`),
);

/** `text` with every digit this field reads written as ASCII. One character stays one character. */
function asciiDigits(text: string, locale: string): string {
  return [localeDigits(locale), ...FOREIGN_DIGITS].reduce((read, digits) => toAsciiDigits(read, digits), text);
}

/**
 * The digits `segment` takes from a field holding `text` with the caret at `caret`.
 *
 * A bounded segment holds as many digits as its maximum has, ending at the one
 * just typed: `45` then `6` reads `56`, not 456 minutes rolled into the hours.
 */
function typedDigits(text: string, caret: number, segment: DurationSegment): string {
  const digits = text.replace(/\D/g, '');
  if (segment.max === Number.MAX_SAFE_INTEGER) return digits;
  const width = String(segment.max).length;
  if (digits.length <= width) return digits;
  return text.slice(0, caret).replace(/\D/g, '').slice(-width) || digits.slice(-width);
}

const NO_UNITS: ReadonlySet<DurationUnit> = new Set();

/**
 * A length of time, edited one unit at a time.
 *
 * ### The value is seconds
 *
 * Not milliseconds and not an ISO-8601 string — see
 * `specs/form-controls-small-spec.md` §3.2. `formatIso8601` and `parseIso8601`
 * ship alongside for APIs that speak it.
 *
 * ### Why segments rather than one text field
 *
 * A single field has to guess what `130` means, and every guess is wrong for
 * somebody. Separate segments make the question unnecessary: the caret is in
 * the minutes box, so the digits are minutes. It is also how
 * `<input type="time">` behaves, which means the muscle memory already exists.
 *
 * Only the leading segment is unbounded. Minutes under an hours segment stop
 * at 59 because sixty of them are an hour — but a field showing minutes alone
 * must allow 90, or a ninety-minute duration could not be typed at all.
 *
 * ### A fieldset, and a numeric keypad without a number field
 *
 * The segments are a named group of related controls, which is what a
 * fieldset *is* — so the grouping is carried by a native element rather than
 * by an ARIA role bolted onto a div. Focus is watched with the bubbling
 * focusout event rather than blur, because blur does not bubble and moving
 * between two segments is not leaving the control.
 *
 * Each segment is a text field that declares a numeric input mode rather than
 * a number field: a number field brings spinner arrows that would sit inside
 * every segment, and accepts `e`, `+` and `-`, none of which belong in a
 * duration.
 */
@Component({
  selector: 'ui-duration-input',
  exportAs: 'uiDurationInput',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => DurationInputComponent),
      multi: true,
    },
  ],
  templateUrl: './duration-input.component.html',
  styleUrl: './duration-input.component.css',
  host: { class: 'contents' },
})
export class DurationInputComponent implements ControlValueAccessor {
  /**
   * The duration in seconds. `null` shows empty segments.
   *
   * A `model()` named exactly `value` is what makes this a valid Signal Forms
   * `FormValueControl`, and it doubles as the `valueChange` output.
   */
  readonly value = model<number | null>(null);

  /**
   * Which units to show, largest first.
   *
   * The largest one absorbs everything above it, so `['minutes','seconds']`
   * renders 90 minutes as `90:00` rather than silently dropping an hour.
   */
  readonly units = input<readonly DurationUnit[]>(['hours', 'minutes']);
  /** OR-ed with the state a reactive form pushes via `setDisabledState`. */
  readonly disabled = input<boolean>(false);
  /** BCP-47 tag the value is spoken in. Falls back to the app-wide `UI_LOCALE_ID`. */
  readonly locale = input<string>();
  /** Accessible name for the group of segments. Unset, it is the locale's `duration`. */
  readonly ariaLabel = input<string>();
  /** Id of the hidden element holding {@link valueText}; the group's `aria-describedby` points at it. */
  protected readonly valueTextId = `duration-input-value-${++durationInputInstances}`;
  /** Extra classes merged onto the wrapper. */
  readonly class = input('');
  /** Visual style of the wrapper: `outline`, `underline` or `ghost`. */
  readonly variant = input<DurationInputVariant>('outline');

  private readonly _currentValue = signal<number | null>(null);
  private readonly _formDisabled = signal(false);
  /** Segments the user has emptied: they stay blank, counting as zero, while another holds a number. */
  private readonly _emptied = signal<ReadonlySet<DurationUnit>>(NO_UNITS);
  private readonly globalLocale = inject(UI_LOCALE_ID);

  readonly resolvedLocale = computed(() => this.locale() ?? this.globalLocale());
  /**
   * Dictionary for the accessible names, in the app's UI language
   * (`UI_LOCALE_ID`), not the formatting `locale`: a field formatted `de-DE`
   * in an English app is still named in English.
   */
  private readonly t = computed(() => resolveLocale(undefined, DURATION_INPUT_LOCALES, this.globalLocale()));
  /** The field's accessible name: {@link ariaLabel}, else the locale's `duration`. */
  protected readonly resolvedAriaLabel = computed(() => this.ariaLabel() ?? this.t().duration);

  readonly isDisabled = computed(() => this.disabled() || this._formDisabled());

  readonly segments = computed<readonly DurationSegment[]>(() => {
    const units = this.units();
    const current = this._currentValue();
    const parts = toParts(current ?? 0, units);
    const locale = this.resolvedLocale();
    const emptied = this._emptied();
    const names = this.t();

    return units.map((unit, index) => {
      const blank = current === null || emptied.has(unit);
      const text = blank ? '' : segmentText(parts[unit], widthFor(index));
      const placeholder = index === 0 ? '0' : '00';

      return {
        unit,
        value: parts[unit],
        text,
        isLeading: index === 0,
        max: segmentMax(unit, index === 0),
        label: names[unit],
        valueText: spokenAmount(parts[unit], unit, locale),
        width: boxWidth(text, placeholder),
      };
    });
  });

  /**
   * What a screen reader hears for the whole control — the group's accessible
   * description. Zero-valued units are left out; a zero duration is still a
   * value, so it reads as zero of the smallest unit rather than as nothing.
   */
  readonly valueText = computed(() => {
    if (this._currentValue() === null) return '';
    const segments = this.segments();
    const nonZero = segments.filter(segment => segment.value > 0);
    const spoken = nonZero.length > 0 ? nonZero : segments.slice(-1);
    return formatList(
      spoken.map(segment => segment.valueText),
      this.resolvedLocale(),
      { style: 'long', type: 'unit' },
    );
  });

  readonly wrapperClasses = computed(() =>
    cn(durationInputWrapperVariants({ variant: this.variant() }), this.class()),
  );

  private onChange: (value: number | null) => void = () => {};
  private onTouched: () => void = () => {};

  constructor() {
    // Only a change of `value` is followed. Re-applying the one it had at creation would
    // overwrite what a form wrote before this first ran.
    let seen = this.value();
    effect(() => {
      const next = this.value();
      if (next === seen) return;
      seen = next;
      if (next !== untracked(this._currentValue)) this.show(next);
    });
  }

  /** Selecting the whole segment is what makes the next digit replace it. */
  protected selectSegment(event: Event): void {
    (event.target as HTMLInputElement).select();
  }

  /** An open IME composition is left alone: rewriting the field would cancel it. */
  protected onFieldInput(unit: DurationUnit, event: Event): void {
    if (event instanceof InputEvent && event.isComposing) return;
    const field = event.target as HTMLInputElement;
    this.onSegmentInput(unit, field.value, field);
  }

  /** Digits typed into one segment, in ASCII or another script. Anything else is ignored, not rejected. */
  onSegmentInput(unit: DurationUnit, raw: string, field?: HTMLInputElement): void {
    const segment = this.segment(unit);
    if (!segment) return;
    const text = asciiDigits(raw, this.resolvedLocale());
    const digits = typedDigits(text, field?.selectionStart ?? text.length, segment);
    if (digits !== '') this.setSegment(unit, Number.parseInt(digits, 10));
    else if (raw === '') this.emptySegment(unit);

    // The binding rewrites the field only when its text changes, so anything the value does not
    // hold would stay. Accepted ASCII digits are left alone: rewriting them would move the caret.
    const held = this.segment(unit);
    if (field && held && (digits !== raw || Number(digits) !== (held.text === '' ? 0 : held.value))) {
      this.rewriteField(raw, held.text, field);
      // A key that was rejected had replaced the selection; the next digit should still replace.
      if (digits === '') field.select();
    }
  }

  /**
   * Writes the held `text` into `field`. The caret keeps the digits that followed it after it,
   * counted from the end because padding is added at the start.
   */
  private rewriteField(raw: string, text: string, field: HTMLInputElement): void {
    const after = asciiDigits(raw.slice(field.selectionStart ?? raw.length), this.resolvedLocale());
    const following = after.replace(/\D/g, '').length;
    field.value = text;
    const caret = Math.max(0, text.length - following);
    field.setSelectionRange(caret, caret);
  }

  /** Arrow keys step the segment under the caret, as a spinbutton does. */
  onSegmentKeydown(unit: DurationUnit, event: KeyboardEvent): void {
    const step = stepFor(event.key);
    if (step === 0) return;

    event.preventDefault();
    const segment = this.segment(unit);
    if (!segment) return;

    /*
     * Wraps rather than stopping, on a bounded segment only.
     *
     * Stepping 59 minutes up should read 0, not stay at 59 — the latter looks
     * like the control has stopped responding. The leading segment is
     * unbounded, so there is nothing to wrap around.
     */
    const next = segment.value + step;
    const wrapped = segment.isLeading
      ? Math.max(0, next)
      : ((next % (segment.max + 1)) + segment.max + 1) % (segment.max + 1);

    this.setSegment(unit, wrapped);

    // Writing the new number drops the selection; without it the next digit would append.
    const field = event.target as HTMLInputElement;
    field.value = this.segment(unit)?.text ?? '';
    field.select();
  }

  onBlur(): void {
    this.onTouched();
  }

  /** Renders a form value as-is, without emitting. */
  writeValue(value: number | null): void {
    this.show(value);
  }

  registerOnChange(fn: (value: number | null) => void): void {
    this.onChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }

  setDisabledState(isDisabled: boolean): void {
    this._formDisabled.set(isDisabled);
  }

  private segment(unit: DurationUnit): DurationSegment | undefined {
    return this.segments().find(candidate => candidate.unit === unit);
  }

  private show(value: number | null): void {
    this._emptied.set(NO_UNITS);
    this._currentValue.set(value);
  }

  private setSegment(unit: DurationUnit, next: number): void {
    const units = this.units();
    const parts = toParts(this._currentValue() ?? 0, units);
    const updated: DurationParts = { ...parts, [unit]: Math.max(0, next) };
    // A segment that now holds a number, typed or rolled over into it, is no longer blank.
    const total = fromParts(updated);
    const shown = toParts(total, units);
    this._emptied.update(emptied => new Set([...emptied].filter(other => other !== unit && shown[other] === 0)));
    this.commit(total);
  }

  /** Once every segment shown has been emptied there is no duration left to hold. */
  private emptySegment(unit: DurationUnit): void {
    const current = this._currentValue();
    if (current === null) return;

    const units = this.units();
    const emptied = new Set(this._emptied()).add(unit);
    if (units.every(other => emptied.has(other))) {
      this._emptied.set(NO_UNITS);
      this.commit(null);
      return;
    }
    this._emptied.set(emptied);
    this.commit(fromParts({ ...toParts(current, units), [unit]: 0 }));
  }

  /**
   * The one path a user-driven change takes: store it, tell the form, then
   * publish through {@link value}, which emits `valueChange` exactly once.
   */
  private commit(value: number | null): void {
    this._currentValue.set(value);
    this.onChange(value);
    // A form subscriber may have written a corrected value back; publishing ours would undo it.
    if (this._currentValue() === value) this.value.set(value);
  }
}
