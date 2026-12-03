import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for `<ui-combo-chart>`. The English default matches the
 * previously hardcoded label, so consumers who set no locale see no change.
 */
export interface ComboChartLocale extends LocaleMeta {
    /** Legend and tooltip name of the cumulative line when the consumer sets no `cumulativeLabel`. */
    cumulative: string;
}

export const COMBO_CHART_LOCALES: Record<string, ComboChartLocale> = {
    en: { code: 'en', cumulative: 'Cumulative' },
    he: { code: 'he', rtl: true, cumulative: 'מצטבר' },
    ar: { code: 'ar', rtl: true, cumulative: 'تراكمي' },
    de: { code: 'de', cumulative: 'Kumuliert' },
    fr: { code: 'fr', cumulative: 'Cumulé' },
    es: { code: 'es', cumulative: 'Acumulado' },
    ja: { code: 'ja', cumulative: '累計' },
    zh: { code: 'zh', cumulative: '累计' },
    ru: { code: 'ru', cumulative: 'Нарастающий итог' },
    pt: { code: 'pt', cumulative: 'Acumulado' },
};
