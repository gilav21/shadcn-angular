import { describe, it, expect } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { Component, input, signal, type Signal } from '@angular/core';
import {
    interpolate,
    formatDate,
    formatNumber,
    formatList,
    formatRelativeTime,
    resolveLocale,
    createLocaleSelector,
    createLocaleBindings,
    localeForChild,
    localeDigits,
    toAsciiDigits,
    UI_LOCALE_ID,
    provideUiLocale,
    type LocaleInput,
    type LocaleMeta,
} from './index';

interface TestLocale extends LocaleMeta {
    greeting: string;
}

const TEST_LOCALES: Record<string, TestLocale> = {
    en: { code: 'en', greeting: 'Hello' },
    he: { code: 'he', rtl: true, greeting: 'שלום' },
    fr: { code: 'fr', greeting: 'Bonjour' },
};

describe('interpolate', () => {
    it('replaces single {placeholder} tokens', () => {
        expect(interpolate('Hello {name}', { name: 'World' })).toBe('Hello World');
    });

    it('replaces multiple tokens and coerces numbers to strings', () => {
        expect(interpolate('Page {n} of {total}', { n: 3, total: 7 })).toBe('Page 3 of 7');
    });

    it('leaves unknown placeholders untouched so missing values surface', () => {
        expect(interpolate('Hi {name}, you have {count}', { name: 'Ada' })).toBe(
            'Hi Ada, you have {count}',
        );
    });

    it('replaces every occurrence of a repeated token', () => {
        expect(interpolate('{x} and {x}', { x: 'me' })).toBe('me and me');
    });

    it('returns the template unchanged when there are no placeholders', () => {
        expect(interpolate('static text', { x: 1 })).toBe('static text');
    });

    it('accepts placeholder names with dots, hyphens, and digits', () => {
        expect(
            interpolate('{user.name} has {item-count} (id={0})', {
                'user.name': 'Ada',
                'item-count': 3,
                '0': 'x1',
            }),
        ).toBe('Ada has 3 (id=x1)');
    });
});

describe('formatDate / formatNumber / formatList / formatRelativeTime', () => {
    const date = new Date(Date.UTC(2024, 0, 15, 10, 30));

    it('formatDate honours the locale', () => {
        const en = formatDate(date, 'en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' });
        const de = formatDate(date, 'de-DE', { month: 'long', day: 'numeric', timeZone: 'UTC' });
        expect(en).toContain('January');
        expect(en).toContain('15');
        expect(de).toContain('Januar');
        expect(de).toContain('15');
    });

    it('formatNumber honours the locale-specific decimal separator', () => {
        expect(formatNumber(1234.5, 'en-US')).toContain('.');
        expect(formatNumber(1234.5, 'de-DE')).toContain(',');
    });

    it('formatList honours the locale', () => {
        const en = formatList(['a', 'b', 'c'], 'en-US', { style: 'long', type: 'conjunction' });
        expect(en).toContain('a');
        expect(en).toContain('b');
        expect(en).toContain('c');
        expect(en).toMatch(/\band\b/);
        const de = formatList(['a', 'b', 'c'], 'de-DE', { style: 'long', type: 'conjunction' });
        expect(de).toMatch(/\bund\b/);
    });

    it('formatRelativeTime honours the locale and unit', () => {
        const past = formatRelativeTime(-1, 'day', 'en-US', { numeric: 'auto' });
        const future = formatRelativeTime(3, 'hour', 'en-US', { numeric: 'always' });
        expect(past.toLowerCase()).toContain('yesterday');
        expect(future).toContain('3');
        expect(future).toContain('hour');
    });
});

describe('resolveLocale (pure)', () => {
    it('returns the registry entry for a string input', () => {
        expect(resolveLocale('he', TEST_LOCALES, 'en').greeting).toBe('שלום');
    });

    it('reads a custom locale, and the fallback entry for every key it omits', () => {
        const custom: TestLocale = { code: 'xx', greeting: 'Xy' };
        expect(resolveLocale(custom, TEST_LOCALES, 'he')).toEqual({ code: 'xx', greeting: 'Xy' });
        const partial = { code: 'xx' } as TestLocale;
        expect(resolveLocale(partial, TEST_LOCALES, 'he')).toEqual({ code: 'xx', greeting: 'Hello' });
        // `rtl` is not translated: an omitted one stays unknown, whatever the fallback's direction.
        expect(resolveLocale(partial, TEST_LOCALES, 'fr', 'he')).toStrictEqual({ code: 'xx', greeting: 'שלום' });
        const builtInPartial = { ...TEST_LOCALES, fr: { code: 'fr' } as TestLocale };
        expect(resolveLocale('fr', builtInPartial, 'he').greeting).toBe('Hello');
        // An untyped (e.g. JSON-mapped) dictionary can carry the key with no value.
        const untyped = { code: 'xx', greeting: undefined } as unknown as TestLocale;
        expect(resolveLocale(untyped, TEST_LOCALES, 'he').greeting).toBe('Hello');
    });

    it('reads a locale written as a class through its getters and methods', () => {
        interface CountingLocale extends LocaleMeta {
            greeting: string;
            items: (count: number) => string;
        }
        const registry: Record<string, CountingLocale> = {
            en: { code: 'en', greeting: 'Hello', items: (count) => `${count} items` },
        };
        class GermanLocale implements CountingLocale {
            readonly code = 'de';
            get greeting(): string {
                return 'Hallo';
            }
            items(count: number): string {
                return `${count} ${this.noun(count)}`;
            }
            /** Not a key of the dictionary: only reachable through `this`. */
            noun(count: number): string {
                return count === 1 ? 'Eintrag' : 'Einträge';
            }
        }
        const resolved = resolveLocale<CountingLocale>(new GermanLocale(), registry, 'en');
        expect(resolved.greeting).toBe('Hallo');
        expect(resolved.items(3)).toBe('3 Einträge');
    });

    it('fills a partial section of a custom locale key by key, but takes an array whole', () => {
        interface SectionedLocale extends LocaleMeta {
            toolbar: { bold: string; italic: string };
            months: string[];
        }
        const registry: Record<string, SectionedLocale> = {
            en: { code: 'en', toolbar: { bold: 'Bold', italic: 'Italic' }, months: ['January', 'February'] },
        };
        const partial = { code: 'xx', toolbar: { bold: 'Gras', italic: undefined }, months: ['janvier'] } as unknown as SectionedLocale;
        expect(resolveLocale(partial, registry, 'en')).toStrictEqual({
            code: 'xx',
            toolbar: { bold: 'Gras', italic: 'Italic' },
            months: ['janvier'],
        });
    });

    it('reads a region tag as its language unless the registry has the exact tag', () => {
        const registry = { ...TEST_LOCALES, 'fr-CA': { code: 'fr-CA', greeting: 'Allô' } };
        expect(resolveLocale('he-IL', registry, 'en').greeting).toBe('שלום');
        expect(resolveLocale(undefined, registry, 'fr-FR').greeting).toBe('Bonjour');
        expect(resolveLocale(undefined, registry, 'FR-be').greeting).toBe('Bonjour');
        expect(resolveLocale('fr-CA', registry, 'en').greeting).toBe('Allô');
        expect(resolveLocale('constructor', registry, 'he').greeting).toBe('שלום');
    });

    it('never reads a Traditional Chinese tag as the Simplified zh entry', () => {
        const registry = { ...TEST_LOCALES, zh: { code: 'zh', greeting: '你好' } };
        expect(resolveLocale('zh-CN', registry, 'en').greeting).toBe('你好');
        expect(resolveLocale('zh-Hans-HK', registry, 'en').greeting).toBe('你好');
        expect(resolveLocale('zh-TW', registry, 'en').greeting).toBe('Hello');
        expect(resolveLocale('zh-Hant', registry, 'en').greeting).toBe('Hello');
        expect(resolveLocale('zh-HK', registry, 'en').greeting).toBe('Hello');
    });

    it('falls back to the global key when input is undefined', () => {
        expect(resolveLocale(undefined, TEST_LOCALES, 'fr').greeting).toBe('Bonjour');
    });

    it('treats empty-string input the same as undefined (uses global key)', () => {
        expect(resolveLocale('', TEST_LOCALES, 'fr').greeting).toBe('Bonjour');
    });

    it('falls through to the global key when a string input misses the registry', () => {
        expect(resolveLocale('xx', TEST_LOCALES, 'fr').greeting).toBe('Bonjour');
    });

    it('falls back to the final fallback when both input and global key miss', () => {
        expect(resolveLocale('xx', TEST_LOCALES, 'yy').greeting).toBe('Hello');
    });

    it('respects a custom fallback key', () => {
        expect(resolveLocale('xx', TEST_LOCALES, 'yy', 'fr').greeting).toBe('Bonjour');
    });

    it('prefers a resolving input over the global key', () => {
        expect(resolveLocale('he', TEST_LOCALES, 'fr').greeting).toBe('שלום');
    });

    it('throws a descriptive error when the fallback entry is missing from the registry', () => {
        expect(() => resolveLocale('xx', {} as Record<string, TestLocale>, 'yy')).toThrow(
            /missing the "en" fallback/,
        );
    });
});

describe('UI_LOCALE_ID + provideUiLocale', () => {
    it('defaults to a constant "en" signal when no provider is configured', () => {
        TestBed.configureTestingModule({});
        expect(TestBed.inject(UI_LOCALE_ID)()).toBe('en');
    });

    it('honours a static-string provideUiLocale', () => {
        TestBed.configureTestingModule({ providers: [provideUiLocale('fr')] });
        expect(TestBed.inject(UI_LOCALE_ID)()).toBe('fr');
    });

    it('honours a Signal provideUiLocale and reflects updates', () => {
        const sig = signal('en');
        TestBed.configureTestingModule({ providers: [provideUiLocale(sig)] });
        const fromToken = TestBed.inject(UI_LOCALE_ID);
        expect(fromToken()).toBe('en');
        sig.set('he');
        expect(fromToken()).toBe('he');
    });

    it('exposes the token value as a read-only Signal even when given a WritableSignal', () => {
        const sig = signal('en');
        TestBed.configureTestingModule({ providers: [provideUiLocale(sig)] });
        const fromToken = TestBed.inject(UI_LOCALE_ID);
        expect('set' in fromToken).toBe(false);
        expect('update' in fromToken).toBe(false);
    });
});

describe('createLocaleSelector (component helper)', () => {
    @Component({
        standalone: true,
        template: `{{ t().greeting }}|{{ t().code }}|{{ t().rtl ? 'rtl' : 'ltr' }}`,
    })
    class GreetingComponent {
        readonly locale = input<LocaleInput<TestLocale>>();
        protected readonly t = createLocaleSelector(this.locale, TEST_LOCALES);
    }

    it('throws a descriptive error when called with a non-Signal localeInput', () => {
        TestBed.configureTestingModule({});
        TestBed.runInInjectionContext(() => {
            expect(() =>
                createLocaleSelector(
                    undefined as unknown as Signal<LocaleInput<TestLocale> | undefined>,
                    TEST_LOCALES,
                ),
            ).toThrow(/non-Signal `localeInput`/);
        });
    });

    function read(text: string): string {
        return text.trim();
    }

    it('defaults to English when no input and no provider', () => {
        TestBed.configureTestingModule({ imports: [GreetingComponent] });
        const fixture = TestBed.createComponent(GreetingComponent);
        fixture.detectChanges();
        expect(read(fixture.nativeElement.textContent)).toBe('Hello|en|ltr');
    });

    it('uses the per-instance locale input over the global token', () => {
        TestBed.configureTestingModule({
            imports: [GreetingComponent],
            providers: [provideUiLocale('fr')],
        });
        const fixture = TestBed.createComponent(GreetingComponent);
        fixture.componentRef.setInput('locale', 'he');
        fixture.detectChanges();
        expect(read(fixture.nativeElement.textContent)).toBe('שלום|he|rtl');
    });

    it('falls through to the global locale signal when no input is set', () => {
        const sig = signal('fr');
        TestBed.configureTestingModule({
            imports: [GreetingComponent],
            providers: [provideUiLocale(sig)],
        });
        const fixture = TestBed.createComponent(GreetingComponent);
        fixture.detectChanges();
        expect(read(fixture.nativeElement.textContent)).toBe('Bonjour|fr|ltr');

        sig.set('he');
        fixture.detectChanges();
        expect(read(fixture.nativeElement.textContent)).toBe('שלום|he|rtl');
    });

    it('falls through to the global locale signal when input is empty string', () => {
        TestBed.configureTestingModule({
            imports: [GreetingComponent],
            providers: [provideUiLocale('he')],
        });
        const fixture = TestBed.createComponent(GreetingComponent);
        fixture.componentRef.setInput('locale', '');
        fixture.detectChanges();
        expect(read(fixture.nativeElement.textContent)).toBe('שלום|he|rtl');
    });

    it('accepts a fully custom locale object as input', () => {
        TestBed.configureTestingModule({ imports: [GreetingComponent] });
        const fixture = TestBed.createComponent(GreetingComponent);
        fixture.componentRef.setInput('locale', { code: 'xx', greeting: 'Custom', rtl: true });
        fixture.detectChanges();
        expect(read(fixture.nativeElement.textContent)).toBe('Custom|xx|rtl');
    });
});

describe('createLocaleBindings (component helper)', () => {
    @Component({
        standalone: true,
        template: `<span [attr.dir]="dir()">{{ t().greeting }} {{ isRtl() }}</span>`,
    })
    class BindingsComponent {
        readonly locale = input<LocaleInput<TestLocale>>();
        private readonly i18n = createLocaleBindings(this.locale, TEST_LOCALES);
        protected readonly t = this.i18n.t;
        protected readonly isRtl = this.i18n.isRtl;
        protected readonly dir = this.i18n.dir;
    }

    it('emits dir="rtl" and isRtl=true for an RTL locale', () => {
        TestBed.configureTestingModule({ imports: [BindingsComponent] });
        const fixture = TestBed.createComponent(BindingsComponent);
        fixture.componentRef.setInput('locale', 'he');
        fixture.detectChanges();
        const span = fixture.nativeElement.querySelector('span') as HTMLSpanElement;
        expect(span.getAttribute('dir')).toBe('rtl');
        expect(span.textContent?.trim()).toBe('שלום true');
    });

    it('omits the dir attribute for LTR locales so ancestor dir="rtl" still applies', () => {
        TestBed.configureTestingModule({ imports: [BindingsComponent] });
        const fixture = TestBed.createComponent(BindingsComponent);
        fixture.componentRef.setInput('locale', 'fr');
        fixture.detectChanges();
        const span = fixture.nativeElement.querySelector('span') as HTMLSpanElement;
        expect(span.hasAttribute('dir')).toBe(false);
        expect(span.textContent?.trim()).toBe('Bonjour false');
    });
});

describe('digits that are not ASCII', () => {
    /**
     * A field that formats with `Intl` and then parses with a `[0-9]` class
     * does not merely mishandle foreign input — it rejects the exact string it
     * just produced. Both `currency-input` and `time-picker` depend on this.
     */
    it('reports a locale’s own glyphs for 0–9', () => {
        expect(localeDigits('en-US')).toEqual(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9']);
        expect(localeDigits('ar-EG')[3]).toBe('٣');
        expect(localeDigits('fa-IR')[3]).toBe('۳');
    });

    it('reports ten glyphs for every locale it is asked about', () => {
        for (const locale of ['en-US', 'ar-EG', 'fa-IR', 'hi-IN', 'th-TH', 'ja-JP']) {
            expect(localeDigits(locale)).toHaveLength(10);
        }
    });

    it('rewrites a locale’s digits as ASCII', () => {
        expect(toAsciiDigits('٣٠', localeDigits('ar-EG'))).toBe('30');
        expect(toAsciiDigits('۲۳', localeDigits('fa-IR'))).toBe('23');
    });

    it('leaves ASCII digits alone', () => {
        expect(toAsciiDigits('30', localeDigits('ar-EG'))).toBe('30');
    });

    /** Separators and symbols are the caller's problem, not this function's. */
    it('leaves everything that is not a digit exactly as it was', () => {
        expect(toAsciiDigits('١٢:٣٠ م', localeDigits('ar-EG'))).toBe('12:30 م');
    });

    it('round-trips what the locale formats', () => {
        for (const locale of ['en-US', 'ar-EG', 'fa-IR']) {
            const digits = localeDigits(locale);
            const shown = new Intl.NumberFormat(locale, { useGrouping: false }).format(2026);
            expect(toAsciiDigits(shown, digits)).toBe('2026');
        }
    });
});

describe('localeForChild', () => {
    it('gives a child the registry words for the language, under the own code and direction', () => {
        const own = signal<LocaleMeta>({ code: 'he-IL', rtl: true });
        const child = TestBed.runInInjectionContext(() => localeForChild(own, TEST_LOCALES));

        expect(child()).toEqual({ code: 'he-IL', rtl: true, greeting: 'שלום' });

        // A hand-written dictionary for a language the child lacks: English, never the app's.
        own.set({ code: 'xx', rtl: true });
        expect(child()).toEqual({ code: 'xx', rtl: true, greeting: 'Hello' });
    });
});
