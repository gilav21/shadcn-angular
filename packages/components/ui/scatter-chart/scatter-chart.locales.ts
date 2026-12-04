import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for `<ui-scatter-chart>`'s accessible name. The English default
 * matches the previously hardcoded label, so consumers who set no locale see no
 * change.
 */
export interface ScatterChartLocale extends LocaleMeta {
    /**
     * The chart's accessible name for `count` series; the consumer's
     * `title`, when set, goes before it. A function so each language can
     * pluralize.
     */
    summary: (count: number) => string;
}

export const SCATTER_CHART_LOCALES: Record<string, ScatterChartLocale> = {
    en: {
        code: 'en',
        summary: (n) => `Scatter chart with ${n} data point${n === 1 ? '' : 's'}.`,
    },
    he: {
        code: 'he',
        rtl: true,
        summary: (n) => `תרשים פיזור, מספר נקודות נתונים: ${n}.`,
    },
    ar: {
        code: 'ar',
        rtl: true,
        summary: (n) => `مخطط التشتت، عدد نقاط البيانات: ${n}.`,
    },
    de: {
        code: 'de',
        summary: (n) => `Streudiagramm mit ${n} Datenpunkt${n === 1 ? '' : 'en'}.`,
    },
    fr: {
        code: 'fr',
        summary: (n) => `Nuage de points avec ${n} point${n > 1 ? 's' : ''} de données.`,
    },
    es: {
        code: 'es',
        summary: (n) => `Gráfico de dispersión con ${n} punto${n === 1 ? '' : 's'} de datos.`,
    },
    ja: {
        code: 'ja',
        summary: (n) => `散布図、データポイント ${n} 件。`,
    },
    zh: {
        code: 'zh',
        summary: (n) => `散点图，共 ${n} 个数据点。`,
    },
    ru: {
        code: 'ru',
        summary: (n) => `Точечная диаграмма, точек данных: ${n}.`,
    },
    pt: {
        code: 'pt',
        summary: (n) => `Gráfico de dispersão com ${n} ponto${n === 1 ? '' : 's'} de dados.`,
    },
};
