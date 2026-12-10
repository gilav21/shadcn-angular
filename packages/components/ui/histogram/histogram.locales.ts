import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for `<ui-histogram>`'s text and accessible names. The English default
 * matches the previously hardcoded label, so consumers who set no locale see no
 * change.
 */
export interface HistogramLocale extends LocaleMeta {
    /**
     * The chart's accessible name for `count` bins; the consumer's
     * `title`, when set, goes before it. A function so each language can
     * pluralize.
     */
    summary: (count: number) => string;
    /** Shown in place of the chart when there is nothing to draw. */
    noData: string;
    /** Tooltip row of a bin's count. */
    count: string;
}

export const HISTOGRAM_LOCALES: Record<string, HistogramLocale> = {
    en: {
        code: 'en',
        summary: (n) => `Histogram with ${n} data point${n === 1 ? '' : 's'}.`,
        noData: 'No data to display',
        count: 'Count',
    },
    he: {
        code: 'he',
        rtl: true,
        summary: (n) => `היסטוגרמה, מספר נקודות נתונים: ${n}.`,
        noData: 'אין נתונים להצגה',
        count: 'כמות',
    },
    ar: {
        code: 'ar',
        rtl: true,
        summary: (n) => `مدرج تكراري، عدد نقاط البيانات: ${n}.`,
        noData: 'لا توجد بيانات للعرض',
        count: 'العدد',
    },
    de: {
        code: 'de',
        summary: (n) => `Histogramm mit ${n} Datenpunkt${n === 1 ? '' : 'en'}.`,
        noData: 'Keine Daten vorhanden',
        count: 'Anzahl',
    },
    fr: {
        code: 'fr',
        summary: (n) => `Histogramme avec ${n} point${n > 1 ? 's' : ''} de données.`,
        noData: 'Aucune donnée à afficher',
        count: 'Nombre',
    },
    es: {
        code: 'es',
        summary: (n) => `Histograma con ${n} punto${n === 1 ? '' : 's'} de datos.`,
        noData: 'No hay datos para mostrar',
        count: 'Cantidad',
    },
    ja: {
        code: 'ja',
        summary: (n) => `ヒストグラム、データポイント ${n} 件。`,
        noData: '表示するデータがありません',
        count: '件数',
    },
    zh: {
        code: 'zh',
        summary: (n) => `直方图，共 ${n} 个数据点。`,
        noData: '暂无数据',
        count: '数量',
    },
    ru: {
        code: 'ru',
        summary: (n) => `Гистограмма, точек данных: ${n}.`,
        noData: 'Нет данных для отображения',
        count: 'Количество',
    },
    pt: {
        code: 'pt',
        summary: (n) => `Histograma com ${n} ponto${n === 1 ? '' : 's'} de dados.`,
        noData: 'Sem dados para exibir',
        count: 'Contagem',
    },
};
