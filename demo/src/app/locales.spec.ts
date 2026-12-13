import { describe, expect, it } from 'vitest';

/**
 * Every dictionary is typed `Record<string, Shape>`, so the compiler accepts a
 * locale that is missing entirely and does not stop a translation left as ''.
 * This pins both, for all dictionaries at once, without mounting a page: the
 * demo's own and the component library's, whose labels reach screen readers
 * in every locale the library ships.
 */
const modules = {
  ...import.meta.glob<Record<string, unknown>>('./**/*.locales.ts', { eager: true }),
  ...import.meta.glob<Record<string, unknown>>('../../../packages/components/**/*.locales.ts', { eager: true }),
};

type Dictionary = Record<string, Record<string, unknown>>;

function isDictionary(value: unknown): value is Dictionary {
  return typeof value === 'object' && value !== null && 'en' in value;
}

const dictionaries = Object.entries(modules).flatMap(([file, mod]) =>
  Object.entries(mod)
    .filter((entry): entry is [string, Dictionary] => isDictionary(entry[1]))
    .map(([name, dictionary]) => ({ file, name, dictionary })),
);

/**
 * Optional keys the data table falls back to English for, translated so far
 * only in en and he. Listed per dictionary so a new gap still fails; remove a
 * key once its translations land.
 */
const UNTRANSLATED_OPTIONAL_KEYS: Readonly<Record<string, readonly string[]>> = {
  DATA_TABLE_LOCALES: ['rangeCount', 'rangeSum', 'rangeAvg', 'rangeMin', 'rangeMax', 'rangeChart', 'nlFilterPlaceholder'],
};

/** `code` and `rtl` describe the locale rather than translate anything, and some dictionaries omit them. */
function translatable(entry: Record<string, unknown>, dictionaryName: string): Record<string, unknown> {
  const skipped = new Set(['code', 'rtl', ...(UNTRANSLATED_OPTIONAL_KEYS[dictionaryName] ?? [])]);
  return Object.fromEntries(Object.entries(entry).filter(([key]) => !skipped.has(key)));
}

/** The `{name}` placeholders `interpolate` fills, in a stable order: a translation moves them, never renames them. */
function tokens(text: string): string {
  return (text.match(/\{[^{}]+\}/g) ?? []).sort((a, b) => a.localeCompare(b)).join(' ');
}

/** What is wrong with the translation `value` of the English string `reference`. */
function stringProblems(reference: string, value: unknown, path: string): string[] {
  if (typeof value !== 'string') return [`${path}: expected a string`];
  if (value.trim() === '') return [`${path}: empty`];
  if (tokens(value) === tokens(reference)) return [];
  return [`${path}: has placeholders [${tokens(value)}], en has [${tokens(reference)}]`];
}

const PLURAL_CATEGORIES: ReadonlySet<string> = new Set(['zero', 'one', 'two', 'few', 'many', 'other']);

/** A text with a count, one form per CLDR plural category (`{ one, other }`): its keys are categories, and `other` is required. */
function isPlural(reference: unknown): reference is { other: string } & Record<string, string> {
  if (typeof reference !== 'object' || reference === null || Array.isArray(reference)) return false;
  const keys = Object.keys(reference);
  return keys.includes('other') && keys.every(key => PLURAL_CATEGORIES.has(key));
}

/**
 * Plural forms follow the locale's own rules, not English's: each language has
 * the categories `Intl.PluralRules` gives it (Hebrew `two`, Arabic `few` and
 * `many`, Japanese only `other`), may leave one out to read `other`, and a
 * form for one item may spell the number out. `other` keeps every placeholder.
 */
function pluralProblems(reference: { other: string }, value: unknown, path: string, code: string): string[] {
  if (!isPlural(value)) return [`${path}: expected plural forms with an \`other\``];
  const used = new Set<string>(new Intl.PluralRules(code).resolvedOptions().pluralCategories);
  const allowed = new Set(tokens(reference.other).split(' '));
  return Object.entries(value).flatMap(([category, text]) => {
    const at = `${path}.${category}`;
    if (!used.has(category)) return [`${at}: ${code} has no "${category}" plural form`];
    if (category === 'other') return stringProblems(reference.other, text, at);
    if (text.trim() === '') return [`${at}: empty`];
    const extra = tokens(text).split(' ').filter(token => token !== '' && !allowed.has(token));
    return extra.length > 0 ? [`${at}: has placeholders [${extra.join(' ')}] that en's other lacks`] : [];
  });
}

/** Paths at which `value` is not shaped like `reference`, is empty, or drops a placeholder. */
function problems(reference: unknown, value: unknown, path: string, code: string): string[] {
  if (typeof reference === 'string') return stringProblems(reference, value, path);
  if (isPlural(reference)) return pluralProblems(reference, value, path, code);
  if (Array.isArray(reference)) {
    if (!Array.isArray(value)) return [`${path}: expected an array`];
    if (value.length !== reference.length) return [`${path}: ${value.length} items, en has ${reference.length}`];
    return reference.flatMap((item, i) => problems(item, value[i], `${path}[${i}]`, code));
  }
  if (typeof reference === 'object' && reference !== null) {
    if (typeof value !== 'object' || value === null) return [`${path}: expected an object`];
    const expected = Object.keys(reference);
    const actual = Object.keys(value);
    const drift = [
      ...expected.filter(key => !actual.includes(key)).map(key => `${path}.${key}: missing`),
      ...actual.filter(key => !expected.includes(key)).map(key => `${path}.${key}: not in en`),
    ];
    return [
      ...drift,
      ...expected
        .filter(key => actual.includes(key))
        .flatMap(key => problems((reference as Record<string, unknown>)[key], (value as Record<string, unknown>)[key], `${path}.${key}`, code)),
    ];
  }
  return typeof value === typeof reference ? [] : [`${path}: expected ${typeof reference}`];
}

describe('locale dictionaries (demo and component library)', () => {
  it('finds the dictionaries this check is meant to cover', () => {
    // A moved glob or renamed suffix would otherwise pass with nothing to check.
    expect(dictionaries.length).toBeGreaterThan(100);
  });

  it('gives every dictionary a Hebrew entry', () => {
    const missing = dictionaries.filter(d => !('he' in d.dictionary)).map(d => d.file);
    expect(missing).toEqual([]);
  });

  it('keeps every locale entry the same shape as en, with its placeholders and no empty strings', () => {
    const failures = dictionaries.flatMap(({ file, name, dictionary }) =>
      Object.entries(dictionary).flatMap(([code, entry]) =>
        problems(translatable(dictionary['en'], name), translatable(entry, name), `${file} ${name}.${code}`, code),
      ),
    );
    expect(failures).toEqual([]);
  });
});
