import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for `<ui-waterfall-chart>`. The English default matches
 * the previously hardcoded label, so consumers who set no locale see no change.
 */
export interface WaterfallChartLocale extends LocaleMeta {
    /**
     * `aria-label` of each bar. Interpolates `{name}` (the step), `{value}`
     * (its change) and `{total}` (the running total after it).
     */
    barLabel: string;
    /**
     * The chart's accessible name for `count` steps; the consumer's `title`,
     * when set, goes before it. A function so each language can pluralize.
     */
    summary: (count: number) => string;
    /** Tooltip row of a step's change. */
    change: string;
    /** Tooltip row of the running total. */
    total: string;
}

export const WATERFALL_CHART_LOCALES: Record<string, WaterfallChartLocale> = {
    en: {
        code: 'en',
        barLabel: '{name}: {value} (total {total})',
        summary: (n) => `Waterfall chart with ${n} data point${n === 1 ? '' : 's'}.`,
        change: 'Change',
        total: 'Total',
    },
    he: {
        code: 'he',
        rtl: true,
        barLabel: '{name}: {value} (סה״כ {total})',
        summary: (n) => `תרשים מפל, מספר נקודות נתונים: ${n}.`,
        change: 'שינוי',
        total: 'סה״כ',
    },
    ar: {
        code: 'ar',
        rtl: true,
        barLabel: '{name}: {value} (الإجمالي {total})',
        summary: (n) => `مخطط شلالي، عدد نقاط البيانات: ${n}.`,
        change: 'التغير',
        total: 'الإجمالي',
    },
    de: {
        code: 'de',
        barLabel: '{name}: {value} (gesamt {total})',
        summary: (n) => `Wasserfalldiagramm mit ${n} Datenpunkt${n === 1 ? '' : 'en'}.`,
        change: 'Änderung',
        total: 'Gesamt',
    },
    fr: {
        code: 'fr',
        barLabel: '{name} : {value} (total {total})',
        summary: (n) => `Graphique en cascade avec ${n} point${n > 1 ? 's' : ''} de données.`,
        change: 'Variation',
        total: 'Total',
    },
    es: {
        code: 'es',
        barLabel: '{name}: {value} (total {total})',
        summary: (n) => `Gráfico de cascada con ${n} punto${n === 1 ? '' : 's'} de datos.`,
        change: 'Cambio',
        total: 'Total',
    },
    ja: {
        code: 'ja',
        barLabel: '{name}: {value}（合計 {total}）',
        summary: (n) => `ウォーターフォールチャート、データポイント ${n} 件。`,
        change: '増減',
        total: '合計',
    },
    zh: {
        code: 'zh',
        barLabel: '{name}：{value}（总计 {total}）',
        summary: (n) => `瀑布图，共 ${n} 个数据点。`,
        change: '变化',
        total: '总计',
    },
    ru: {
        code: 'ru',
        barLabel: '{name}: {value} (итого {total})',
        summary: (n) => `Каскадная диаграмма, точек данных: ${n}.`,
        change: 'Изменение',
        total: 'Итого',
    },
    pt: {
        code: 'pt',
        barLabel: '{name}: {value} (total {total})',
        summary: (n) => `Gráfico de cascata com ${n} ponto${n === 1 ? '' : 's'} de dados.`,
        change: 'Variação',
        total: 'Total',
    },
};
