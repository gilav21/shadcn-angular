import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for `<ui-pie-chart-drilldown>`'s accessible name. The English default
 * matches the previously hardcoded label, so consumers who set no locale see no
 * change.
 */
export interface PieChartDrilldownLocale extends LocaleMeta {
    /**
     * Name of the top level, in the breadcrumb and before the summary, when the
     * consumer sets no `title`.
     */
    overview: string;
    /**
     * The chart's accessible name for `count` data points, after the name of the
     * level shown. A function so each language can pluralize.
     */
    summary: (count: number) => string;
}

export const PIE_CHART_DRILLDOWN_LOCALES: Record<string, PieChartDrilldownLocale> = {
    en: {
        code: 'en',
        overview: 'Overview',
        summary: (n) => `Pie chart with drilldown with ${n} data point${n === 1 ? '' : 's'}.`,
    },
    he: {
        code: 'he',
        rtl: true,
        overview: 'סקירה כללית',
        summary: (n) => `תרשים עוגה עם ירידה לפרטים, מספר נקודות נתונים: ${n}.`,
    },
    ar: {
        code: 'ar',
        rtl: true,
        overview: 'نظرة عامة',
        summary: (n) => `مخطط دائري قابل للتعمق، عدد نقاط البيانات: ${n}.`,
    },
    de: {
        code: 'de',
        overview: 'Übersicht',
        summary: (n) => `Drilldown-Kreisdiagramm mit ${n} Datenpunkt${n === 1 ? '' : 'en'}.`,
    },
    fr: {
        code: 'fr',
        overview: 'Vue d’ensemble',
        summary: (n) => `Graphique circulaire détaillable avec ${n} point${n > 1 ? 's' : ''} de données.`,
    },
    es: {
        code: 'es',
        overview: 'Resumen',
        summary: (n) => `Gráfico circular desglosable con ${n} punto${n === 1 ? '' : 's'} de datos.`,
    },
    ja: {
        code: 'ja',
        overview: '概要',
        summary: (n) => `ドリルダウン円グラフ、データポイント ${n} 件。`,
    },
    zh: {
        code: 'zh',
        overview: '概览',
        summary: (n) => `可下钻饼图，共 ${n} 个数据点。`,
    },
    ru: {
        code: 'ru',
        overview: 'Обзор',
        summary: (n) => `Круговая диаграмма с детализацией, точек данных: ${n}.`,
    },
    pt: {
        code: 'pt',
        overview: 'Visão geral',
        summary: (n) => `Gráfico de pizza detalhável com ${n} ponto${n === 1 ? '' : 's'} de dados.`,
    },
};
