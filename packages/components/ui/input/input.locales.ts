import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for `<ui-input>`. The English default matches the
 * previously hardcoded label, so consumers who set no locale see no change.
 */
export interface InputLocale extends LocaleMeta {
    /** `aria-label` of the clear button shown when `clearable` is set and the field has a value. */
    clear: string;
}

export const INPUT_LOCALES: Record<string, InputLocale> = {
    en: { code: 'en', clear: 'Clear' },
    he: { code: 'he', rtl: true, clear: 'נקה' },
    ar: { code: 'ar', rtl: true, clear: 'مسح' },
    de: { code: 'de', clear: 'Leeren' },
    fr: { code: 'fr', clear: 'Effacer' },
    es: { code: 'es', clear: 'Borrar' },
    ja: { code: 'ja', clear: 'クリア' },
    zh: { code: 'zh', clear: '清除' },
    ru: { code: 'ru', clear: 'Очистить' },
    pt: { code: 'pt', clear: 'Limpar' },
};
