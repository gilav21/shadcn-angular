import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for `<ui-radar-chart>`'s accessible name. The English default
 * matches the previously hardcoded label, so consumers who set no locale see no
 * change.
 */
export interface RadarChartLocale extends LocaleMeta {
    /**
     * The chart's accessible name for `count` axes; the consumer's
     * `title`, when set, goes before it. A function so each language can
     * pluralize.
     */
    summary: (count: number) => string;
}

export const RADAR_CHART_LOCALES: Record<string, RadarChartLocale> = {
    en: {
        code: 'en',
        summary: (n) => `Radar chart with ${n} data point${n === 1 ? '' : 's'}.`,
    },
    he: {
        code: 'he',
        rtl: true,
        summary: (n) => `תרשים מכ״ם, מספר נקודות נתונים: ${n}.`,
    },
    ar: {
        code: 'ar',
        rtl: true,
        summary: (n) => `مخطط راداري، عدد نقاط البيانات: ${n}.`,
    },
    de: {
        code: 'de',
        summary: (n) => `Netzdiagramm mit ${n} Datenpunkt${n === 1 ? '' : 'en'}.`,
    },
    fr: {
        code: 'fr',
        summary: (n) => `Graphique radar avec ${n} point${n > 1 ? 's' : ''} de données.`,
    },
    es: {
        code: 'es',
        summary: (n) => `Gráfico de radar con ${n} punto${n === 1 ? '' : 's'} de datos.`,
    },
    ja: {
        code: 'ja',
        summary: (n) => `レーダーチャート、データポイント ${n} 件。`,
    },
    zh: {
        code: 'zh',
        summary: (n) => `雷达图，共 ${n} 个数据点。`,
    },
    ru: {
        code: 'ru',
        summary: (n) => `Лепестковая диаграмма, точек данных: ${n}.`,
    },
    pt: {
        code: 'pt',
        summary: (n) => `Gráfico de radar com ${n} ponto${n === 1 ? '' : 's'} de dados.`,
    },
};
