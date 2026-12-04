import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for `<ui-funnel-chart>`'s accessible name. The English default
 * matches the previously hardcoded label, so consumers who set no locale see no
 * change.
 */
export interface FunnelChartLocale extends LocaleMeta {
    /**
     * The chart's accessible name for `count` stages; the consumer's
     * `title`, when set, goes before it. A function so each language can
     * pluralize.
     */
    summary: (count: number) => string;
}

export const FUNNEL_CHART_LOCALES: Record<string, FunnelChartLocale> = {
    en: {
        code: 'en',
        summary: (n) => `Funnel chart with ${n} data point${n === 1 ? '' : 's'}.`,
    },
    he: {
        code: 'he',
        rtl: true,
        summary: (n) => `תרשים משפך, מספר נקודות נתונים: ${n}.`,
    },
    ar: {
        code: 'ar',
        rtl: true,
        summary: (n) => `مخطط قمعي، عدد نقاط البيانات: ${n}.`,
    },
    de: {
        code: 'de',
        summary: (n) => `Trichterdiagramm mit ${n} Datenpunkt${n === 1 ? '' : 'en'}.`,
    },
    fr: {
        code: 'fr',
        summary: (n) => `Graphique en entonnoir avec ${n} point${n > 1 ? 's' : ''} de données.`,
    },
    es: {
        code: 'es',
        summary: (n) => `Gráfico de embudo con ${n} punto${n === 1 ? '' : 's'} de datos.`,
    },
    ja: {
        code: 'ja',
        summary: (n) => `ファネルチャート、データポイント ${n} 件。`,
    },
    zh: {
        code: 'zh',
        summary: (n) => `漏斗图，共 ${n} 个数据点。`,
    },
    ru: {
        code: 'ru',
        summary: (n) => `Воронкообразная диаграмма, точек данных: ${n}.`,
    },
    pt: {
        code: 'pt',
        summary: (n) => `Gráfico de funil com ${n} ponto${n === 1 ? '' : 's'} de dados.`,
    },
};
