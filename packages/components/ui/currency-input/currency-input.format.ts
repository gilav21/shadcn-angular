/**
 * Reading and writing money in a locale, without hard-coding a single
 * character of it.
 *
 * ### Why none of this is a regular expression over `[0-9.,]`
 *
 * A locale's number is not ASCII, and the trap is deeper than swapped
 * separators. Measured before this file existed
 * (`specs/form-controls-small-spec.md` §3.6):
 *
 * | Locale | `format(12345.6)` |
 * |---|---|
 * | `en-US` | `$12,345.60` |
 * | `de-DE` | `12.345,60 €` — dot groups, comma decimal |
 * | `fr-FR` | `12 345,60 €` — that space is `U+202F`, not a space |
 * | `ja-JP` | `￥12,346` — no decimals at all, by the currency's own scale |
 * | `ar-EG` | `‏١٢٬٣٤٥٫٦٠ ج.م.‏` — **Arabic-Indic digits** |
 *
 * The `ar-EG` row is why this is a module and not three lines inside the
 * component. `١٢٣` is not `123`, so a parser built on `[0-9]` does not merely
 * mis-read Arabic input — it returns `null` for the exact string it formatted
 * a moment earlier. This library ships `ar` locales throughout, so that is a
 * shipping bug rather than a hypothetical.
 *
 * Everything here therefore asks `Intl` and assumes nothing.
 */

/** The pieces of a locale's number formatting, discovered rather than assumed. */
export interface CurrencyParts {
  /** Thousands separator. Empty when the locale does not group. */
  readonly group: string;
  /** Decimal separator. */
  readonly decimal: string;
  /** This locale's glyphs for 0–9, in order. */
  readonly digits: readonly string[];
  /**
   * The currency symbol as this locale writes it.
   *
   * Kept so a parser can remove it by name. Guessing at it is not an option:
   * the Egyptian pound is `ج.م.`, which **contains full stops**, and a parser
   * that strips everything except digits and dots is left holding
   * `12345.60..` — three decimal points, and a rejected amount.
   */
  readonly symbol: string;
  /** Decimal places this currency has: 2 for USD, 0 for JPY, 3 for KWD. */
  readonly scale: number;
}

/**
 * How many decimal places a currency has.
 *
 * From the currency, not from a guess of 2 — `JPY` has none and `KWD` has
 * three, and showing a yen amount with cents is simply wrong.
 */
export function currencyScale(locale: string, currency: string): number {
  return formatterFor(locale, currency).resolvedOptions().maximumFractionDigits ?? 2;
}

/** Everything needed to read this locale's numbers back. */
export function currencyParts(locale: string, currency: string): CurrencyParts {
  // A number with both a group and a decimal, so both parts are present.
  const parts = formatterFor(locale, currency).formatToParts(12345.6);
  const plain = new Intl.NumberFormat(locale, { useGrouping: false });

  return {
    group: parts.find(part => part.type === 'group')?.value ?? '',
    decimal: parts.find(part => part.type === 'decimal')?.value ?? '.',
    // Formatting each digit alone is the only reliable way to learn a
    // locale's numerals; there is no `Intl` API that lists them.
    digits: Array.from({ length: 10 }, (...[, digit]) => plain.format(digit)),
    symbol: parts.find(part => part.type === 'currency')?.value ?? '',
    scale: currencyScale(locale, currency),
  };
}

/** The amount as the locale writes it, symbol and all. For display at rest. */
export function formatCurrency(
  value: number,
  locale: string,
  currency: string,
): string {
  return formatterFor(locale, currency).format(value);
}

/**
 * The amount as it should look while being edited.
 *
 * No symbol and no grouping — both fight a caret. The decimal separator is
 * still the locale's, because that is the key the person is about to press.
 */
export function formatEditable(
  value: number,
  locale: string,
  currency: string,
): string {
  return new Intl.NumberFormat(locale, {
    useGrouping: false,
    minimumFractionDigits: 0,
    maximumFractionDigits: currencyScale(locale, currency),
  }).format(value);
}

/**
 * Read an amount a person typed, or `null` if there is no number in it.
 *
 * Deliberately forgiving: someone pasting a formatted amount, typing the
 * symbol, or using ASCII digits in an Arabic locale all get the number they
 * meant. Being strict here would reject the field's own output.
 */
export function parseCurrency(
  raw: string,
  locale: string,
  currency: string,
): number | null {
  const { group: localeGroup, decimal: localeDecimal, digits, symbol } = currencyParts(locale, currency);

  let text = raw.trim();
  if (text === '') return null;

  /*
   * The symbol comes off first, by name.
   *
   * `ج.م.` — the Egyptian pound — contains full stops, so a strip that keeps
   * "digits and dots" keeps two of them and the amount then reads as having
   * three decimal points. Removing the symbol Intl actually used is the only
   * way to tell a decimal point from a full stop inside a currency name.
   */
  if (symbol !== '') text = text.split(symbol).join('');
  // Bidi marks travel with right-to-left currency formatting.
  text = text.replace(/[‎‏؜]/g, '');

  // What stood between the symbol and the amount (a U+00A0 in `kr 1 234,56`) is no group, even
  // where the locale's own group is a space.
  text = text.trim();

  // Locale numerals first, so the separator and sign work below apply to
  // ASCII regardless of what was typed.
  digits.forEach((glyph, digit) => {
    if (glyph !== String(digit)) text = text.split(glyph).join(String(digit));
  });

  // A locale that writes neither separator in ASCII (ar, fa) has no reading of its own for a typed `,` or `.`:
  // its own glyphs become the ASCII ones, and then the text reads as it does everywhere else.
  const asciiSeparators = !/[.,]/.test(localeGroup + localeDecimal);
  const group = asciiSeparators ? ',' : localeGroup;
  const decimal = asciiSeparators ? '.' : localeDecimal;
  // A locale that does not group has an empty glyph, and splitting on it would put a comma between every character.
  if (asciiSeparators && localeGroup !== '') text = text.split(localeGroup).join(group);
  if (asciiSeparators && localeDecimal !== '') text = text.split(localeDecimal).join(decimal);

  const negative = /[-−]/.test(text) || /^\(.*\)$/.test(text.trim());
  // Everything but digits and separators — currency symbols, bidi marks, stray letters and any
  // space the keyboard typed in place of the locale's own group — goes.
  const kept = new Set(['.', ',', group, decimal]);
  text = Array.from(text).filter(ch => /\d/.test(ch) || kept.has(ch)).join('');
  // A separator still waiting for its digits (`12,345,` on the way to `12,345,678`) adds nothing to the amount.
  text = untilLastDigit(text);

  const plain = plainDecimal(text, group, decimal);
  if (plain === null) return null;
  const parsed = Number.parseFloat(plain);
  if (!Number.isFinite(parsed)) return null;
  return negative ? -parsed : parsed;
}

/** `text` without the separators after its last digit. */
function untilLastDigit(text: string): string {
  let end = text.length;
  while (end > 0 && !/\d/.test(text[end - 1])) end--;
  return text.slice(0, end);
}

/**
 * Digits and separators as a plain `1234.5`, or `null` when they are not one number.
 *
 * The invariant: **a group separator is accepted only where the locale could have put
 * one** (every group after the first is three digits, or two in lakh grouping, and the
 * last is three). A separator anywhere else is read as the decimal point when it is the
 * only one, and the text is rejected when it is not. Stripping every group separator
 * wherever it sat read `12.50` as 1250 in `de-DE` and `12,50` as 1250 in `en-US`.
 *
 * A separator that is also valid grouping stays a group: `1.500` is fifteen hundred in
 * `de-DE`, as it is when pasted from a formatted amount. An amount written with both
 * kinds the other way round (`1,234.5` pasted into a German field) is read the way its
 * own writer meant it.
 */
function plainDecimal(text: string, group: string, decimal: string): string | null {
  return localeReading(text, group, decimal) ?? writtenWithBothKinds(text);
}

/**
 * An amount that carries both `.` and `,` (or the locale's own group): the one that comes
 * last, and only once, is the decimal point, and the other must group the digits before it.
 */
function writtenWithBothKinds(text: string): string | null {
  const separators = Array.from(text).filter(ch => !/\d/.test(ch));
  const decimal = separators.at(-1);
  if (decimal === undefined || new Set(separators).size !== 2) return null;
  const pieces = text.split(decimal);
  if (pieces.length !== 2 || !/^\d*$/.test(pieces[1])) return null;
  const group = separators.find(ch => ch !== decimal) ?? '';
  const integer = ungrouped(pieces[0], group);
  return integer === null ? null : `${integer}.${pieces[1]}`;
}

function localeReading(text: string, group: string, decimal: string): string | null {
  const pieces = text.split(decimal);
  if (pieces.length > 2) return null;

  const [whole] = pieces;
  if (pieces.length === 2) {
    // The locale's own decimal separator: what is left of it is the whole part, grouped or not.
    const fraction = pieces[1];
    if (!/^\d*$/.test(fraction)) return null;
    const integer = ungrouped(whole, group);
    return integer === null ? null : `${integer}.${fraction}`;
  }

  const integer = ungrouped(whole, group);
  if (integer !== null) return integer;
  // Not grouped like the locale: a lone `.` or `,` is the decimal point. The locale's own group glyph
  // out of place (a U+202F inside `12 5`) is no decimal point of anyone's.
  const separators = Array.from(whole).filter(ch => !/\d/.test(ch));
  if (separators.length !== 1 || !/[.,]/.test(separators[0])) return null;
  return whole.replace(separators[0], '.');
}

/** The digits of `whole` when its group separators sit where `group` could be, else `null`. */
function ungrouped(whole: string, group: string): string | null {
  if (/^\d*$/.test(whole)) return whole;
  if (group === '') return null;
  const parts = whole.split(group);
  if (!parts.every(part => /^\d+$/.test(part))) return null;
  const [first, ...rest] = parts;
  // No locale writes `0,500` for five hundred.
  if (first.startsWith('0')) return null;
  const last = rest.at(-1) ?? '';
  if (last.length !== 3) return null;
  const middles = rest.slice(0, -1);
  const western = first.length <= 3 && middles.every(part => part.length === 3);
  const lakh = first.length <= 2 && middles.every(part => part.length === 2);
  return western || lakh ? parts.join('') : null;
}

/**
 * Round to the currency's own precision.
 *
 * Applied when an edit finishes, never per keystroke: rounding `12.345` to
 * `12.35` while someone is still typing takes the field away from them.
 * Bounding the value to the scale is also what keeps float drift invisible —
 * an amount can never carry more precision than the currency has.
 */
export function roundToCurrency(
  value: number,
  locale: string,
  currency: string,
): number {
  if (!Number.isFinite(value)) return value;
  // `Intl` rounds the decimal as written, as the display does. Scaling and
  // `Math.round` land halves like `10.075` or `-1.005` one unit short.
  return Number.parseFloat(roundingFormatter(currencyScale(locale, currency)).format(value));
}

const roundingFormatters = new Map<number, Intl.NumberFormat>();

/** Plain ASCII decimals at `scale` places, cached for the same reason as {@link formatterFor}. */
function roundingFormatter(scale: number): Intl.NumberFormat {
  let formatter = roundingFormatters.get(scale);
  if (!formatter) {
    formatter = new Intl.NumberFormat('en-US', { useGrouping: false, maximumFractionDigits: scale });
    roundingFormatters.set(scale, formatter);
  }
  return formatter;
}

/** The amount in minor units — cents, sen, fils — as a whole number. */
export function toMinorUnits(
  value: number,
  locale: string,
  currency: string,
): number {
  const factor = 10 ** currencyScale(locale, currency);
  // The outer round only clears float residue: the amount already has the currency's precision.
  return Math.round(roundToCurrency(value, locale, currency) * factor);
}

/**
 * Formatters are cached because building one is expensive and a field builds
 * the same one on every keystroke.
 */
const formatters = new Map<string, Intl.NumberFormat>();

function formatterFor(locale: string, currency: string): Intl.NumberFormat {
  const key = `${locale}|${currency}`;
  const existing = formatters.get(key);
  if (existing) return existing;

  /*
   * An unknown currency code throws from the `Intl` constructor, which would
   * take the whole field down over a typo in one input. A plain decimal is a
   * legible fallback, and the field still works.
   */
  let created: Intl.NumberFormat;
  try {
    created = new Intl.NumberFormat(locale, { style: 'currency', currency });
  } catch {
    created = new Intl.NumberFormat(locale, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }
  formatters.set(key, created);
  return created;
}
