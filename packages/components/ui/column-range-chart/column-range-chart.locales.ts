import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for `<ui-column-range-chart>`'s text and accessible names. The English default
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
    /** `aria-label` of a column. Interpolates `{name}`, `{low}` and `{high}`. */
    rangeLabel: string;
}

export const COLUMN_RANGE_CHART_LOCALES: Record<string, ColumnRangeChartLocale> = {
    en: {
        code: 'en',
        summary: (n) => `Column range chart with ${n} data point${n === 1 ? '' : 's'}.`,
        rangeLabel: '{name}: {low} to {high}',
    },
    he: {
        code: 'he',
        rtl: true,
        summary: (n) => `תרשים טווחי טורים, מספר נקודות נתונים: ${n}.`,
        rangeLabel: '{name}: מ-{low} עד {high}',
    },
    ar: {
        code: 'ar',
        rtl: true,
        summary: (n) => `مخطط أعمدة النطاق، عدد نقاط البيانات: ${n}.`,
        rangeLabel: '{name}: من {low} إلى {high}',
    },
    de: {
        code: 'de',
        summary: (n) => `Säulenbereichsdiagramm mit ${n} Datenpunkt${n === 1 ? '' : 'en'}.`,
        rangeLabel: '{name}: {low} bis {high}',
    },
    fr: {
        code: 'fr',
        summary: (n) => `Graphique à colonnes en plages avec ${n} point${n > 1 ? 's' : ''} de données.`,
        rangeLabel: '{name} : de {low} à {high}',
    },
    es: {
        code: 'es',
        summary: (n) => `Gráfico de columnas de rango con ${n} punto${n === 1 ? '' : 's'} de datos.`,
        rangeLabel: '{name}: de {low} a {high}',
    },
    ja: {
        code: 'ja',
        summary: (n) => `範囲縦棒グラフ、データポイント ${n} 件。`,
        rangeLabel: '{name}: {low} ～ {high}',
    },
    zh: {
        code: 'zh',
        summary: (n) => `柱状范围图，共 ${n} 个数据点。`,
        rangeLabel: '{name}：{low} 至 {high}',
    },
    ru: {
        code: 'ru',
        summary: (n) => `Диаграмма диапазонов, точек данных: ${n}.`,
        rangeLabel: '{name}: от {low} до {high}',
    },
    pt: {
        code: 'pt',
        summary: (n) => `Gráfico de colunas de intervalo com ${n} ponto${n === 1 ? '' : 's'} de dados.`,
        rangeLabel: '{name}: de {low} a {high}',
    },
};
