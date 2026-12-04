import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for `<ui-spinner>`. The English default matches the
 * previously hardcoded label, so consumers who set no locale see no change.
 */
export interface SpinnerLocale extends LocaleMeta {
    /** Accessible name of the spinner when the consumer sets no `label`. */
    loading: string;
}

export const SPINNER_LOCALES: Record<string, SpinnerLocale> = {
    en: { code: 'en', loading: 'Loading' },
    he: { code: 'he', rtl: true, loading: 'טוען' },
    ar: { code: 'ar', rtl: true, loading: 'جارٍ التحميل' },
    de: { code: 'de', loading: 'Wird geladen' },
    fr: { code: 'fr', loading: 'Chargement' },
    es: { code: 'es', loading: 'Cargando' },
    ja: { code: 'ja', loading: '読み込み中' },
    zh: { code: 'zh', loading: '加载中' },
    ru: { code: 'ru', loading: 'Загрузка' },
    pt: { code: 'pt', loading: 'Carregando' },
};
