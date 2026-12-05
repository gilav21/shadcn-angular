import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for `<ui-area-chart>`'s accessible name. The English default
 * matches the previously hardcoded label, so consumers who set no locale see no
 * change.
 */
export interface AreaChartLocale extends LocaleMeta {
    /**
     * The chart's accessible name for `count` categories; the consumer's
     * `title`, when set, goes before it. A function so each language can
     * pluralize.
     */
    summary: (count: number) => string;
}

export const AREA_CHART_LOCALES: Record<string, AreaChartLocale> = {
    en: {
        code: 'en',
        summary: (n) => `Area chart with ${n} data point${n === 1 ? '' : 's'}.`,
    },
    he: {
        code: 'he',
        rtl: true,
        summary: (n) => `תרשים שטח, מספר נקודות נתונים: ${n}.`,
    },
    ar: {
        code: 'ar',
        rtl: true,
        summary: (n) => `مخطط مساحي، عدد نقاط البيانات: ${n}.`,
    },
    de: {
        code: 'de',
        summary: (n) => `Flächendiagramm mit ${n} Datenpunkt${n === 1 ? '' : 'en'}.`,
    },
    fr: {
        code: 'fr',
        summary: (n) => `Graphique en aires avec ${n} point${n > 1 ? 's' : ''} de données.`,
    },
    es: {
        code: 'es',
        summary: (n) => `Gráfico de áreas con ${n} punto${n === 1 ? '' : 's'} de datos.`,
    },
    ja: {
        code: 'ja',
        summary: (n) => `面グラフ、データポイント ${n} 件。`,
    },
    zh: {
        code: 'zh',
        summary: (n) => `面积图，共 ${n} 个数据点。`,
    },
    ru: {
        code: 'ru',
        summary: (n) => `Диаграмма с областями, точек данных: ${n}.`,
    },
    pt: {
        code: 'pt',
        summary: (n) => `Gráfico de área com ${n} ponto${n === 1 ? '' : 's'} de dados.`,
    },
};
