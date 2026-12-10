import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for `<ui-pie-chart>`'s text and accessible names. The English default
 * matches the previously hardcoded label, so consumers who set no locale see no
 * change.
 */
export interface PieChartLocale extends LocaleMeta {
    /**
     * The chart's accessible name for `count` data points; the consumer's
     * `title`, when set, goes before it. A function so each language can
     * pluralize.
     */
    summary: (count: number) => string;
    /** `aria-label` of a slice. Interpolates `{label}` (name, value and share) and `{total}`. */
    sliceLabel: string;
}

export const PIE_CHART_LOCALES: Record<string, PieChartLocale> = {
    en: {
        code: 'en',
        summary: (n) => `Pie chart with ${n} data point${n === 1 ? '' : 's'}.`,
        sliceLabel: '{label} of {total} total',
    },
    he: {
        code: 'he',
        rtl: true,
        summary: (n) => `תרשים עוגה, מספר נקודות נתונים: ${n}.`,
        sliceLabel: '{label} מתוך {total} בסך הכול',
    },
    ar: {
        code: 'ar',
        rtl: true,
        summary: (n) => `مخطط دائري، عدد نقاط البيانات: ${n}.`,
        sliceLabel: '{label} من إجمالي {total}',
    },
    de: {
        code: 'de',
        summary: (n) => `Kreisdiagramm mit ${n} Datenpunkt${n === 1 ? '' : 'en'}.`,
        sliceLabel: '{label} von insgesamt {total}',
    },
    fr: {
        code: 'fr',
        summary: (n) => `Graphique circulaire avec ${n} point${n > 1 ? 's' : ''} de données.`,
        sliceLabel: '{label} sur un total de {total}',
    },
    es: {
        code: 'es',
        summary: (n) => `Gráfico circular con ${n} punto${n === 1 ? '' : 's'} de datos.`,
        sliceLabel: '{label} de un total de {total}',
    },
    ja: {
        code: 'ja',
        summary: (n) => `円グラフ、データポイント ${n} 件。`,
        sliceLabel: '{label}（合計 {total} 中）',
    },
    zh: {
        code: 'zh',
        summary: (n) => `饼图，共 ${n} 个数据点。`,
        sliceLabel: '{label}，总计 {total}',
    },
    ru: {
        code: 'ru',
        summary: (n) => `Круговая диаграмма, точек данных: ${n}.`,
        sliceLabel: '{label} из {total} всего',
    },
    pt: {
        code: 'pt',
        summary: (n) => `Gráfico de pizza com ${n} ponto${n === 1 ? '' : 's'} de dados.`,
        sliceLabel: '{label} de um total de {total}',
    },
};
