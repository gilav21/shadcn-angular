import { describe, expect, it } from 'vitest';
import { interpolate } from '../../lib/i18n';
import { FORM_RENDERER_LOCALES, pluralForm } from './form-renderer.locales';

const summary = (code: string, count: number): string =>
    interpolate(pluralForm(FORM_RENDERER_LOCALES[code].errorSummary, count, code), { count });

describe('error summary plural forms', () => {
    it("picks each language's plural category for the count", () => {
        expect(summary('en', 1)).toBe('1 field needs attention');
        expect(summary('en', 4)).toBe('4 fields need attention');
        // Russian: one (1, 21), few (2–4, 22), many (5–20).
        expect(summary('ru', 1)).toBe('Нужно исправить 1 поле');
        expect(summary('ru', 3)).toBe('Нужно исправить 3 поля');
        expect(summary('ru', 5)).toBe('Нужно исправить 5 полей');
        expect(summary('ru', 21)).toBe('Нужно исправить 21 поле');
        // Arabic: one, two, few (3–10), many (11–99), other (100+).
        expect(summary('ar', 1)).toBe('حقل واحد يحتاج إلى تصحيح');
        expect(summary('ar', 2)).toBe('حقلان يحتاجان إلى تصحيح');
        expect(summary('ar', 7)).toBe('7 حقول تحتاج إلى تصحيح');
        expect(summary('ar', 11)).toBe('11 حقلًا يحتاج إلى تصحيح');
        expect(summary('ar', 100)).toBe('100 حقل يحتاج إلى تصحيح');
        // A language without a "one" form reads "other".
        expect(summary('ja', 1)).toBe('1 件の項目を修正してください');
    });
});
