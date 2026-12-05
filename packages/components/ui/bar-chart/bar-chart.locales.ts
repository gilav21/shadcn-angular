import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for `<ui-bar-chart>`'s accessible name. The English default
 * matches the previously hardcoded label, so consumers who set no locale see no
 * change.
 */
export interface BarChartLocale extends LocaleMeta {
    /**
     * Accessible name of a vertical chart of `count` bars; the consumer's `title`,
     * when set, goes before it. A function so each language can pluralize.
     */
    columnSummary: (count: number) => string;
    /** The same for a horizontal chart. */
    barSummary: (count: number) => string;
}

export const BAR_CHART_LOCALES: Record<string, BarChartLocale> = {
    en: {
        code: 'en',
        columnSummary: (n) => `Column chart with ${n} data point${n === 1 ? '' : 's'}.`,
        barSummary: (n) => `Bar chart with ${n} data point${n === 1 ? '' : 's'}.`,
    },
    he: {
        code: 'he',
        rtl: true,
        columnSummary: (n) => `תרשים טורים, מספר נקודות נתונים: ${n}.`,
        barSummary: (n) => `תרשים עמודות, מספר נקודות נתונים: ${n}.`,
    },
    ar: {
        code: 'ar',
        rtl: true,
        columnSummary: (n) => `مخطط أعمدة، عدد نقاط البيانات: ${n}.`,
        barSummary: (n) => `مخطط شريطي، عدد نقاط البيانات: ${n}.`,
    },
    de: {
        code: 'de',
        columnSummary: (n) => `Säulendiagramm mit ${n} Datenpunkt${n === 1 ? '' : 'en'}.`,
        barSummary: (n) => `Balkendiagramm mit ${n} Datenpunkt${n === 1 ? '' : 'en'}.`,
    },
    fr: {
        code: 'fr',
        columnSummary: (n) => `Graphique à colonnes avec ${n} point${n > 1 ? 's' : ''} de données.`,
        barSummary: (n) => `Graphique à barres avec ${n} point${n > 1 ? 's' : ''} de données.`,
    },
    es: {
        code: 'es',
        columnSummary: (n) => `Gráfico de columnas con ${n} punto${n === 1 ? '' : 's'} de datos.`,
        barSummary: (n) => `Gráfico de barras con ${n} punto${n === 1 ? '' : 's'} de datos.`,
    },
    ja: {
        code: 'ja',
        columnSummary: (n) => `縦棒グラフ、データポイント ${n} 件。`,
        barSummary: (n) => `横棒グラフ、データポイント ${n} 件。`,
    },
    zh: {
        code: 'zh',
        columnSummary: (n) => `柱状图，共 ${n} 个数据点。`,
        barSummary: (n) => `条形图，共 ${n} 个数据点。`,
    },
    ru: {
        code: 'ru',
        columnSummary: (n) => `Столбчатая диаграмма, точек данных: ${n}.`,
        barSummary: (n) => `Линейчатая диаграмма, точек данных: ${n}.`,
    },
    pt: {
        code: 'pt',
        columnSummary: (n) => `Gráfico de colunas com ${n} ponto${n === 1 ? '' : 's'} de dados.`,
        barSummary: (n) => `Gráfico de barras com ${n} ponto${n === 1 ? '' : 's'} de dados.`,
    },
};
