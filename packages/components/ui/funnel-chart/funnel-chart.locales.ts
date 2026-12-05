import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for `<ui-funnel-chart>`'s text and accessible names. The English default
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
    /** Tooltip row of a stage's value. */
    value: string;
    /** Tooltip row of a stage's percentage. */
    share: string;
}

export const FUNNEL_CHART_LOCALES: Record<string, FunnelChartLocale> = {
    en: {
        code: 'en',
        summary: (n) => `Funnel chart with ${n} data point${n === 1 ? '' : 's'}.`,
        value: 'Value',
        share: 'Share',
    },
    he: {
        code: 'he',
        rtl: true,
        summary: (n) => `תרשים משפך, מספר נקודות נתונים: ${n}.`,
        value: 'ערך',
        share: 'נתח',
    },
    ar: {
        code: 'ar',
        rtl: true,
        summary: (n) => `مخطط قمعي، عدد نقاط البيانات: ${n}.`,
        value: 'القيمة',
        share: 'الحصة',
    },
    de: {
        code: 'de',
        summary: (n) => `Trichterdiagramm mit ${n} Datenpunkt${n === 1 ? '' : 'en'}.`,
        value: 'Wert',
        share: 'Anteil',
    },
    fr: {
        code: 'fr',
        summary: (n) => `Graphique en entonnoir avec ${n} point${n > 1 ? 's' : ''} de données.`,
        value: 'Valeur',
        share: 'Part',
    },
    es: {
        code: 'es',
        summary: (n) => `Gráfico de embudo con ${n} punto${n === 1 ? '' : 's'} de datos.`,
        value: 'Valor',
        share: 'Proporción',
    },
    ja: {
        code: 'ja',
        summary: (n) => `ファネルチャート、データポイント ${n} 件。`,
        value: '値',
        share: '割合',
    },
    zh: {
        code: 'zh',
        summary: (n) => `漏斗图，共 ${n} 个数据点。`,
        value: '数值',
        share: '占比',
    },
    ru: {
        code: 'ru',
        summary: (n) => `Воронкообразная диаграмма, точек данных: ${n}.`,
        value: 'Значение',
        share: 'Доля',
    },
    pt: {
        code: 'pt',
        summary: (n) => `Gráfico de funil com ${n} ponto${n === 1 ? '' : 's'} de dados.`,
        value: 'Valor',
        share: 'Participação',
    },
};
