import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for `<ui-stacked-bar-chart>`'s text and accessible names. The English default
 * matches the previously hardcoded label, so consumers who set no locale see no
 * change.
 */
export interface StackedBarChartLocale extends LocaleMeta {
    /**
     * The chart's accessible name for `count` categories; the consumer's
     * `title`, when set, goes before it. A function so each language can
     * pluralize.
     */
    summary: (count: number) => string;
    /** `aria-label` of a segment. Interpolates `{series}`, `{category}` and `{value}`. */
    segmentLabel: string;
}

export const STACKED_BAR_CHART_LOCALES: Record<string, StackedBarChartLocale> = {
    en: {
        code: 'en',
        summary: (n) => `Stacked column chart with ${n} data point${n === 1 ? '' : 's'}.`,
        segmentLabel: '{series} in {category}: {value}',
    },
    he: {
        code: 'he',
        rtl: true,
        summary: (n) => `תרשים טורים מוערמים, מספר נקודות נתונים: ${n}.`,
        segmentLabel: '{series} ב-{category}: {value}',
    },
    ar: {
        code: 'ar',
        rtl: true,
        summary: (n) => `مخطط أعمدة مكدسة، عدد نقاط البيانات: ${n}.`,
        segmentLabel: '{series} في {category}: {value}',
    },
    de: {
        code: 'de',
        summary: (n) => `Gestapeltes Säulendiagramm mit ${n} Datenpunkt${n === 1 ? '' : 'en'}.`,
        segmentLabel: '{series} in {category}: {value}',
    },
    fr: {
        code: 'fr',
        summary: (n) => `Graphique à colonnes empilées avec ${n} point${n > 1 ? 's' : ''} de données.`,
        segmentLabel: '{series}, {category} : {value}',
    },
    es: {
        code: 'es',
        summary: (n) => `Gráfico de columnas apiladas con ${n} punto${n === 1 ? '' : 's'} de datos.`,
        segmentLabel: '{series} en {category}: {value}',
    },
    ja: {
        code: 'ja',
        summary: (n) => `積み上げ縦棒グラフ、データポイント ${n} 件。`,
        segmentLabel: '{category}の{series}: {value}',
    },
    zh: {
        code: 'zh',
        summary: (n) => `堆积柱状图，共 ${n} 个数据点。`,
        segmentLabel: '{category}中的{series}：{value}',
    },
    ru: {
        code: 'ru',
        summary: (n) => `Столбчатая диаграмма с накоплением, точек данных: ${n}.`,
        segmentLabel: '{series}, {category}: {value}',
    },
    pt: {
        code: 'pt',
        summary: (n) => `Gráfico de colunas empilhadas com ${n} ponto${n === 1 ? '' : 's'} de dados.`,
        segmentLabel: '{series} em {category}: {value}',
    },
};
