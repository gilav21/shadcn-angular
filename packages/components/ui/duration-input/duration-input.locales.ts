import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for `<ui-duration-input>`, picked by the language of its
 * `locale` tag (`he-IL` reads `he`). The English default matches the previously
 * hardcoded label, so consumers who set no locale see no change.
 */
export interface DurationInputLocale extends LocaleMeta {
    /** Accessible name of the field when the consumer sets no `ariaLabel`. */
    duration: string;
}

export const DURATION_INPUT_LOCALES: Record<string, DurationInputLocale> = {
    en: { code: 'en', duration: 'Duration' },
    he: { code: 'he', rtl: true, duration: 'משך' },
    ar: { code: 'ar', rtl: true, duration: 'المدة' },
    de: { code: 'de', duration: 'Dauer' },
    fr: { code: 'fr', duration: 'Durée' },
    es: { code: 'es', duration: 'Duración' },
    ja: { code: 'ja', duration: '期間' },
    zh: { code: 'zh', duration: '时长' },
    ru: { code: 'ru', duration: 'Длительность' },
    pt: { code: 'pt', duration: 'Duração' },
};
