import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for `<ui-split-button>`. The English default matches the
 * previously hardcoded label, so consumers who set no locale see no change.
 */
export interface SplitButtonLocale extends LocaleMeta {
    /** Accessible name of the dropdown half when the consumer sets no `dropdownAriaLabel`. */
    moreOptions: string;
}

export const SPLIT_BUTTON_LOCALES: Record<string, SplitButtonLocale> = {
    en: { code: 'en', moreOptions: 'More options' },
    he: { code: 'he', rtl: true, moreOptions: 'אפשרויות נוספות' },
    ar: { code: 'ar', rtl: true, moreOptions: 'خيارات إضافية' },
    de: { code: 'de', moreOptions: 'Weitere Optionen' },
    fr: { code: 'fr', moreOptions: 'Plus d\'options' },
    es: { code: 'es', moreOptions: 'Más opciones' },
    ja: { code: 'ja', moreOptions: 'その他のオプション' },
    zh: { code: 'zh', moreOptions: '更多选项' },
    ru: { code: 'ru', moreOptions: 'Другие параметры' },
    pt: { code: 'pt', moreOptions: 'Mais opções' },
};
