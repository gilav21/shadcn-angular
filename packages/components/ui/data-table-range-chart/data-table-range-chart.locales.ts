import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for `<ui-data-table-range-chart>`: the dialog title and the
 * chart type buttons.
 */
export interface DataTableRangeChartLocale extends LocaleMeta {
    /** Dialog title, unless the `title` input is set. */
    title: string;
    /** Button for the column chart. */
    bar: string;
    /** Button for the pie chart. */
    pie: string;
    /** Button for the stacked chart. */
    stacked: string;
}

export const DATA_TABLE_RANGE_CHART_LOCALES: Record<string, DataTableRangeChartLocale> = {
    en: {
        code: 'en',
        title: 'Chart',
        bar: 'bar',
        pie: 'pie',
        stacked: 'stacked',
    },
    he: {
        code: 'he',
        rtl: true,
        title: 'תרשים',
        bar: 'עמודות',
        pie: 'עוגה',
        stacked: 'נערם',
    },
    ar: {
        code: 'ar',
        rtl: true,
        title: 'مخطط',
        bar: 'أعمدة',
        pie: 'دائري',
        stacked: 'مكدّس',
    },
    de: {
        code: 'de',
        title: 'Diagramm',
        bar: 'Säulen',
        pie: 'Kreis',
        stacked: 'gestapelt',
    },
    fr: {
        code: 'fr',
        title: 'Graphique',
        bar: 'barres',
        pie: 'secteurs',
        stacked: 'empilé',
    },
    es: {
        code: 'es',
        title: 'Gráfico',
        bar: 'barras',
        pie: 'circular',
        stacked: 'apilado',
    },
    ja: {
        code: 'ja',
        title: 'グラフ',
        bar: '棒',
        pie: '円',
        stacked: '積み上げ',
    },
    zh: {
        code: 'zh',
        title: '图表',
        bar: '柱状',
        pie: '饼图',
        stacked: '堆叠',
    },
    ru: {
        code: 'ru',
        title: 'Диаграмма',
        bar: 'столбцы',
        pie: 'круговая',
        stacked: 'с накоплением',
    },
    pt: {
        code: 'pt',
        title: 'Gráfico',
        bar: 'barras',
        pie: 'pizza',
        stacked: 'empilhado',
    },
};
