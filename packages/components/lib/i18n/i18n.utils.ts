import { computed, inject, type Signal } from '@angular/core';
import { UI_LOCALE_ID } from './i18n.token';
import type { LocaleInput, LocaleMeta } from './i18n.types';

/**
 * Pure locale resolver — resolve a per-component input + a global locale key
 * to a concrete dictionary.
 *
 * Resolution order:
 * 1. `input` is a non-null object → the consumer-supplied custom locale.
 * 2. `input` is a non-empty string → look up `registry[input]`, then its
 *    language subtag (`he-IL` → `he`, `zh-Hant-TW` → `zh`).
 * 3. If step 2 missed (or `input` was `undefined`/`''`) → look up
 *    `globalKey` the same way.
 * 4. If that also missed → `registry[fallback]` (default `'en'`).
 * 5. If even the fallback is absent the registry is malformed; throw a
 *    descriptive error so the failure mode is loud, not a silent
 *    `undefined` reaching a template.
 *
 * A region tag reaches its language because registries are keyed by language
 * while `UI_LOCALE_ID` and a field's formatting `locale` are usually full
 * BCP-47 tags: an app on `de-DE` should read the German names, not English.
 *
 * Whatever was chosen is laid over `registry[fallback]`, so a key that a
 * partial dictionary omits (a hand-written custom locale, or one written
 * before the key existed) reads the English entry. The merge goes one level
 * into a section that is a plain object (`toolbar`, `advancedFilter`), so a
 * partial section falls back key by key too. This is the library's one
 * fallback path: a component does not guard keys with `??`. Arrays (month
 * names) and anything nested deeper are taken whole.
 *
 * Treating `''` the same as `undefined` means components binding `locale`
 * to a form control / query param that hasn't been set yet still inherit
 * the app-wide global locale.
 */
export function resolveLocale<T extends LocaleMeta>(
    input: LocaleInput<T> | undefined,
    registry: Record<string, T>,
    globalKey: string,
    fallback = 'en',
): T {
    const base = registry[fallback];
    if (input && typeof input === 'object') return withFallback(input, base);
    const explicit = typeof input === 'string' ? lookupLocale(registry, input) : undefined;
    const resolved = explicit ?? lookupLocale(registry, globalKey) ?? base;
    if (!resolved) {
        throw new Error(
            `[shadcn-angular i18n] Locale registry is missing the "${fallback}" fallback entry. ` +
                `Every registry must define at least the fallback locale.`,
        );
    }
    return withFallback(resolved, base);
}

/**
 * `registry`'s entry for a BCP-47 `tag`: the exact key, else the language
 * subtag — except a Chinese tag in Traditional script (`zh-Hant`, or the
 * `TW`/`HK`/`MO` regions that default to it), which must not be read as the
 * Simplified `zh` entry. Own keys only, so a tag such as `constructor` finds
 * nothing rather than `Object.prototype`'s member.
 */
function lookupLocale<T>(registry: Record<string, T>, tag: string): T | undefined {
    if (tag.length === 0) return undefined;
    if (Object.hasOwn(registry, tag)) return registry[tag];
    const [language, ...subtags] = tag.toLowerCase().split(/[-_]/);
    if (language === 'zh' && isTraditionalChinese(subtags)) return undefined;
    return Object.hasOwn(registry, language) ? registry[language] : undefined;
}

/** CLDR's likely script for these subtags is Hant: `zh-Hant-*`, or `zh-TW`/`-HK`/`-MO` without `Hans`. */
function isTraditionalChinese(subtags: readonly string[]): boolean {
    if (subtags.includes('hant')) return true;
    return !subtags.includes('hans') && subtags.some((subtag) => TRADITIONAL_CHINESE_REGIONS.has(subtag));
}

const TRADITIONAL_CHINESE_REGIONS = new Set(['tw', 'hk', 'mo']);

const definedEntries = (record: object): [string, unknown][] =>
    Object.entries(record).filter(([, value]) => value !== undefined);

const isSection = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * `dictionary` with every key it omits — or sets to `undefined`, as an untyped
 * (JSON-loaded) dictionary can — read from `base`, one level deep into
 * plain-object sections, except `rtl`: that describes the locale rather than
 * translating anything, and an omitted `rtl` means "unknown" (a component may
 * keep the consumer's own direction then), not "the fallback's direction".
 */
function withFallback<T extends LocaleMeta>(dictionary: T, base: T | undefined): T {
    if (base === undefined || dictionary === base) return dictionary;
    // Each key is read through the object, not taken from its own entries: a
    // locale written as a class keeps its getters and methods on the prototype.
    const read = dictionary as unknown as Record<string, unknown>;
    const merged: Record<string, unknown> = Object.fromEntries(definedEntries(dictionary));
    for (const [key, inherited] of Object.entries(base)) {
        merged[key] = mergeKey(read[key], inherited, dictionary);
    }
    if (dictionary.rtl === undefined) delete merged['rtl'];
    return merged as T;
}

/** One key of {@link withFallback}: `own` if set, filled from `inherited` key by key for a section. */
function mergeKey(own: unknown, inherited: unknown, owner: object): unknown {
    if (own === undefined) return inherited;
    // A method read off its object would lose `this`.
    if (typeof own === 'function') return own.bind(owner);
    if (isSection(own) && isSection(inherited)) return { ...inherited, ...Object.fromEntries(definedEntries(own)) };
    return own;
}

/**
 * Component helper — build a `Signal<T>` that resolves the active locale,
 * reacting to both the per-instance `locale` input and the global
 * `UI_LOCALE_ID` signal.
 *
 * Must be called in an injection context (component constructor or field
 * initializer).
 *
 * ```ts
 * readonly locale = input<LocaleInput<PaginationLocale>>();
 * protected readonly t = createLocaleSelector(this.locale, PAGINATION_LOCALES);
 * ```
 */
export function createLocaleSelector<T extends LocaleMeta>(
    localeInput: Signal<LocaleInput<T> | undefined>,
    registry: Record<string, T>,
    fallback = 'en',
): Signal<T> {
    if (typeof localeInput !== 'function') {
        throw new TypeError(
            '[shadcn-angular i18n] createLocaleSelector received a non-Signal `localeInput`. ' +
                'Common cause: the `locale = input(...)` field is declared AFTER the field that ' +
                'calls createLocaleSelector / createLocaleBindings. Declare `locale` BEFORE ' +
                'any field that depends on `this.locale` so its initializer has already run.',
        );
    }
    const globalLocale = inject(UI_LOCALE_ID);
    return computed(() => resolveLocale(localeInput(), registry, globalLocale(), fallback));
}

/**
 * A sub-component's effective `locale` input: its own when set, otherwise the
 * parent compound component's.
 *
 * `provideComponentLocale` re-broadcasts only the parent's locale *code*
 * through `UI_LOCALE_ID`, so a custom dictionary object on the parent would
 * reach a sub-component as a code it cannot look up, and the sub-component
 * would fall back to the app locale. A sub-component that reads the **same
 * dictionary type** as its parent passes the parent's input through this
 * instead. Only for the same dictionary type — a parent's object is
 * meaningless to a sub-component with a different dictionary.
 *
 * ```ts
 * private readonly carousel = inject(CAROUSEL);
 * readonly locale = input<LocaleInput<CarouselLocale>>();
 * protected readonly t = createLocaleSelector(
 *     inheritLocale(this.locale, () => this.carousel.locale()),
 *     CAROUSEL_LOCALES,
 * );
 * ```
 */
export function inheritLocale<T extends LocaleMeta>(
    own: Signal<LocaleInput<T> | undefined>,
    parent: () => LocaleInput<T> | undefined,
): Signal<LocaleInput<T> | undefined> {
    return computed(() => {
        const value = own();
        return value === undefined || value === '' ? parent() : value;
    });
}

/**
 * The `locale` a component hands a child that reads **another** dictionary
 * type, so that everything inside speaks one language: `registry`'s words for
 * the component's own code (a region reads its language, an unknown code
 * English), with the component's code and direction.
 *
 * Hand a child this, never the bare code and never nothing: with a code its
 * registry does not have — a hand-written dictionary for another language — the
 * child would fall back to the app's language. (A child reading the *same*
 * dictionary type takes the dictionary itself, see {@link inheritLocale}.)
 *
 * ```ts
 * protected readonly spinnerLocale = localeForChild(this.t, SPINNER_LOCALES);
 * // <ui-spinner [locale]="spinnerLocale()" />
 * ```
 */
export function localeForChild<T extends LocaleMeta>(own: Signal<LocaleMeta>, registry: Record<string, T>): Signal<T> {
    return computed(() => {
        const { code, rtl } = own();
        return { ...resolveLocale(code, registry, 'en'), code, rtl };
    });
}

/**
 * Convenience bundle: the resolved locale, an `isRtl` signal, and a `dir`
 * signal ready to bind to `[attr.dir]`. Use this in components to avoid
 * duplicating the same three computed signals across the library.
 *
 * ```ts
 * private readonly i18n = createLocaleBindings(this.locale, PAGINATION_LOCALES);
 * protected readonly t = this.i18n.t;
 * protected readonly dir = this.i18n.dir;
 * ```
 *
 * `dir` resolves to `'rtl'` when the active locale is RTL and to `null`
 * otherwise. Binding `[attr.dir]="dir()"` therefore emits `dir="rtl"`
 * only when needed — and crucially never `dir="ltr"`, so an ancestor
 * `<html dir="rtl">` continues to apply for LTR-base locales the
 * component doesn't recognise as explicitly RTL.
 *
 * Must be called in an injection context.
 */
export interface LocaleBindings<T extends LocaleMeta> {
    readonly t: Signal<T>;
    readonly isRtl: Signal<boolean>;
    readonly dir: Signal<'rtl' | null>;
}

export function createLocaleBindings<T extends LocaleMeta>(
    localeInput: Signal<LocaleInput<T> | undefined>,
    registry: Record<string, T>,
    fallback = 'en',
): LocaleBindings<T> {
    const t = createLocaleSelector(localeInput, registry, fallback);
    const isRtl = computed(() => t().rtl === true);
    const dir = computed<'rtl' | null>(() => (isRtl() ? 'rtl' : null));
    return { t, isRtl, dir };
}

/**
 * Replace `{placeholder}` tokens in a template with values from `values`.
 *
 * Placeholder names may contain any character except `}` — so `{user.name}`,
 * `{count-total}`, and `{0}` are all valid.
 *
 * ```ts
 * interpolate('Page {n} of {total}', { n: 3, total: 7 }); // 'Page 3 of 7'
 * ```
 *
 * Unknown placeholders are left as-is (e.g. `{unknown}`) so missing values
 * surface at runtime instead of silently rendering `undefined` or an empty
 * string.
 *
 * Note: the JS template-literal form `${name}` is NOT a special case — only
 * the bare `{name}` braces are recognised. A template like `'$${x}'` with
 * `{ x: 'v' }` yields `'$$v'`, which is rarely what a translator intends.
 */
export function interpolate(
    template: string,
    values: Record<string, string | number>,
): string {
    return template.replaceAll(/\{([^}]{1,256})\}/g, (match, k: string) =>
        Object.hasOwn(values, k) ? String(values[k]) : match,
    );
}

/** Thin wrapper around `Intl.DateTimeFormat`. */
export function formatDate(
    date: Date,
    locale: string,
    options?: Intl.DateTimeFormatOptions,
): string {
    return new Intl.DateTimeFormat(locale, options).format(date);
}

/** Thin wrapper around `Intl.NumberFormat`. */
export function formatNumber(
    value: number,
    locale: string,
    options?: Intl.NumberFormatOptions,
): string {
    return new Intl.NumberFormat(locale, options).format(value);
}

/** Thin wrapper around `Intl.ListFormat`. */
export function formatList(
    items: readonly string[],
    locale: string,
    options?: Intl.ListFormatOptions,
): string {
    return new Intl.ListFormat(locale, options).format(items);
}

/** Thin wrapper around `Intl.RelativeTimeFormat`. */
export function formatRelativeTime(
    value: number,
    unit: Intl.RelativeTimeFormatUnit,
    locale: string,
    options?: Intl.RelativeTimeFormatOptions,
): string {
    return new Intl.RelativeTimeFormat(locale, options).format(value, unit);
}

/**
 * This locale's glyphs for 0–9, in order.
 *
 * A locale's digits are not necessarily ASCII: `ar-EG` writes `١٢٣`, `fa-IR`
 * writes `۱۲۳`. A field that formats with `Intl` and then parses with a
 * `[0-9]` class does not merely mishandle foreign input — it rejects the exact
 * string it just produced.
 */
export function localeDigits(locale: string): readonly string[] {
    const formatter = new Intl.NumberFormat(locale, { useGrouping: false });
    return Array.from({ length: 10 }, (...[, digit]) => formatter.format(digit));
}

/**
 * Rewrite a locale's digits as ASCII so the result can be parsed as a number.
 *
 * Pass the locale's own `digits` when they are already to hand; otherwise this
 * asks for them. Characters that are not digits are left exactly as they are —
 * separators and symbols are the caller's problem, not this function's.
 */
export function toAsciiDigits(text: string, digits: readonly string[]): string {
    let result = '';
    for (const char of text) {
        const value = digits.indexOf(char);
        result += value === -1 ? char : String(value);
    }
    return result;
}
