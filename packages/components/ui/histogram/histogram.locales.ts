import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for `<ui-histogram>`'s accessible name. The English default
 * matches the previously hardcoded label, so consumers who set no locale see no
 * change.
 */
export interface HistogramLocale extends LocaleMeta {
    /**
     * The chart's accessible name for `count` bins; the consumer's
     * `title`, when set, goes before it. A function so each language can
     * pluralize.
     */
    summary: (count: number) => string;
}

export const HISTOGRAM_LOCALES: Record<string, HistogramLocale> = {
    en: {
        code: 'en',
        summary: (n) => `Histogram with ${n} data point${n === 1 ? '' : 's'}.`,
    },
    he: {
        code: 'he',
        rtl: true,
        summary: (n) => `היסטוגרמה, מספר נקודות נתונים: ${n}.`,
    },
    ar: {
        code: 'ar',
        rtl: true,
        summary: (n) => `مدرج تكراري، عدد نقاط البيانات: ${n}.`,
    },
    de: {
        code: 'de',
        summary: (n) => `Histogramm mit ${n} Datenpunkt${n === 1 ? '' : 'en'}.`,
    },
    fr: {
        code: 'fr',
        summary: (n) => `Histogramme avec ${n} point${n > 1 ? 's' : ''} de données.`,
    },
    es: {
        code: 'es',
        summary: (n) => `Histograma con ${n} punto${n === 1 ? '' : 's'} de datos.`,
    },
    ja: {
        code: 'ja',
        summary: (n) => `ヒストグラム、データポイント ${n} 件。`,
    },
    zh: {
        code: 'zh',
        summary: (n) => `直方图，共 ${n} 个数据点。`,
    },
    ru: {
        code: 'ru',
        summary: (n) => `Гистограмма, точек данных: ${n}.`,
    },
    pt: {
        code: 'pt',
        summary: (n) => `Histograma com ${n} ponto${n === 1 ? '' : 's'} de dados.`,
    },
};
