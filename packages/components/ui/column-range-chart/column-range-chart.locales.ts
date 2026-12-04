import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for `<ui-column-range-chart>`'s accessible name. The English default
 * matches the previously hardcoded label, so consumers who set no locale see no
 * change.
 */
export interface ColumnRangeChartLocale extends LocaleMeta {
    /**
     * The chart's accessible name for `count` ranges; the consumer's
     * `title`, when set, goes before it. A function so each language can
     * pluralize.
     */
    summary: (count: number) => string;
}

export const COLUMN_RANGE_CHART_LOCALES: Record<string, ColumnRangeChartLocale> = {
    en: {
        code: 'en',
        summary: (n) => `Column range chart with ${n} data point${n === 1 ? '' : 's'}.`,
    },
    he: {
        code: 'he',
        rtl: true,
        summary: (n) => `תרשים טווחי טורים, מספר נקודות נתונים: ${n}.`,
    },
    ar: {
        code: 'ar',
        rtl: true,
        summary: (n) => `مخطط أعمدة النطاق، عدد نقاط البيانات: ${n}.`,
    },
    de: {
        code: 'de',
        summary: (n) => `Säulenbereichsdiagramm mit ${n} Datenpunkt${n === 1 ? '' : 'en'}.`,
    },
    fr: {
        code: 'fr',
        summary: (n) => `Graphique à colonnes en plages avec ${n} point${n > 1 ? 's' : ''} de données.`,
    },
    es: {
        code: 'es',
        summary: (n) => `Gráfico de columnas de rango con ${n} punto${n === 1 ? '' : 's'} de datos.`,
    },
    ja: {
        code: 'ja',
        summary: (n) => `範囲縦棒グラフ、データポイント ${n} 件。`,
    },
    zh: {
        code: 'zh',
        summary: (n) => `柱状范围图，共 ${n} 个数据点。`,
    },
    ru: {
        code: 'ru',
        summary: (n) => `Диаграмма диапазонов, точек данных: ${n}.`,
    },
    pt: {
        code: 'pt',
        summary: (n) => `Gráfico de colunas de intervalo com ${n} ponto${n === 1 ? '' : 's'} de dados.`,
    },
};
