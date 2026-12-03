import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for `<ui-combo-chart>`. The English default matches the
 * previously hardcoded label, so consumers who set no locale see no change.
 */
export interface ComboChartLocale extends LocaleMeta {
    /** Legend and tooltip name of the cumulative line when the consumer sets no `cumulativeLabel`. */
    cumulative: string;
    /**
     * The chart's accessible name for `count` categories; the consumer's
     * `title`, when set, goes before it. A function so each language can
     * pluralize.
     */
    summary: (count: number) => string;
}

export const COMBO_CHART_LOCALES: Record<string, ComboChartLocale> = {
    en: {
        code: 'en',
        cumulative: 'Cumulative',
        summary: (n) => `Combo chart with ${n} data point${n === 1 ? '' : 's'}.`,
    },
    he: {
        code: 'he',
        rtl: true,
        cumulative: 'מצטבר',
        summary: (n) => `תרשים משולב, מספר נקודות נתונים: ${n}.`,
    },
    ar: {
        code: 'ar',
        rtl: true,
        cumulative: 'تراكمي',
        summary: (n) => `مخطط مركّب، عدد نقاط البيانات: ${n}.`,
    },
    de: {
        code: 'de',
        cumulative: 'Kumuliert',
        summary: (n) => `Kombinationsdiagramm mit ${n} Datenpunkt${n === 1 ? '' : 'en'}.`,
    },
    fr: {
        code: 'fr',
        cumulative: 'Cumulé',
        summary: (n) => `Graphique combiné avec ${n} point${n > 1 ? 's' : ''} de données.`,
    },
    es: {
        code: 'es',
        cumulative: 'Acumulado',
        summary: (n) => `Gráfico combinado con ${n} punto${n === 1 ? '' : 's'} de datos.`,
    },
    ja: {
        code: 'ja',
        cumulative: '累計',
        summary: (n) => `複合グラフ、データポイント ${n} 件。`,
    },
    zh: {
        code: 'zh',
        cumulative: '累计',
        summary: (n) => `组合图，共 ${n} 个数据点。`,
    },
    ru: {
        code: 'ru',
        cumulative: 'Нарастающий итог',
        summary: (n) => `Комбинированная диаграмма, точек данных: ${n}.`,
    },
    pt: {
        code: 'pt',
        cumulative: 'Acumulado',
        summary: (n) => `Gráfico combinado com ${n} ponto${n === 1 ? '' : 's'} de dados.`,
    },
};
