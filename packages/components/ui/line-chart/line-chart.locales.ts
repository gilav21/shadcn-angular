import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for `<ui-line-chart>`'s accessible name. The English default
 * matches the previously hardcoded label, so consumers who set no locale see no
 * change.
 */
export interface LineChartLocale extends LocaleMeta {
    /**
     * The chart's accessible name for `count` categories; the consumer's
     * `title`, when set, goes before it. A function so each language can
     * pluralize.
     */
    summary: (count: number) => string;
}

export const LINE_CHART_LOCALES: Record<string, LineChartLocale> = {
    en: {
        code: 'en',
        summary: (n) => `Line chart with ${n} data point${n === 1 ? '' : 's'}.`,
    },
    he: {
        code: 'he',
        rtl: true,
        summary: (n) => `תרשים קו, מספר נקודות נתונים: ${n}.`,
    },
    ar: {
        code: 'ar',
        rtl: true,
        summary: (n) => `مخطط خطي، عدد نقاط البيانات: ${n}.`,
    },
    de: {
        code: 'de',
        summary: (n) => `Liniendiagramm mit ${n} Datenpunkt${n === 1 ? '' : 'en'}.`,
    },
    fr: {
        code: 'fr',
        summary: (n) => `Graphique en courbes avec ${n} point${n > 1 ? 's' : ''} de données.`,
    },
    es: {
        code: 'es',
        summary: (n) => `Gráfico de líneas con ${n} punto${n === 1 ? '' : 's'} de datos.`,
    },
    ja: {
        code: 'ja',
        summary: (n) => `折れ線グラフ、データポイント ${n} 件。`,
    },
    zh: {
        code: 'zh',
        summary: (n) => `折线图，共 ${n} 个数据点。`,
    },
    ru: {
        code: 'ru',
        summary: (n) => `Линейный график, точек данных: ${n}.`,
    },
    pt: {
        code: 'pt',
        summary: (n) => `Gráfico de linhas com ${n} ponto${n === 1 ? '' : 's'} de dados.`,
    },
};
