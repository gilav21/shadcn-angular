import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for `<ui-boxplot>`'s text and accessible names. The English default
 * matches the previously hardcoded label, so consumers who set no locale see no
 * change.
 */
export interface BoxplotLocale extends LocaleMeta {
    /**
     * The chart's accessible name for `count` drawn boxes; the consumer's
     * `title`, when set, goes before it. A function so each language can
     * pluralize.
     */
    summary: (count: number) => string;
    /** Shown in place of the chart when there is nothing to draw. */
    noData: string;
    /** Tooltip row of the upper whisker. Q1 and Q3 are notation and stay as they are. */
    max: string;
    /** Tooltip row of the median. */
    median: string;
    /** Tooltip row of the lower whisker. */
    min: string;
    /** `aria-label` of a box. Interpolates `{group}`, `{median}`, `{q1}`, `{q3}`, `{min}` and `{max}`. */
    boxLabel: string;
    /** `aria-label` of an outlier dot. Interpolates `{group}` and `{value}`. */
    outlierLabel: string;
}

export const BOXPLOT_LOCALES: Record<string, BoxplotLocale> = {
    en: {
        code: 'en',
        summary: (n) => `Box plot with ${n} data point${n === 1 ? '' : 's'}.`,
        noData: 'No data to display',
        max: 'Max',
        median: 'Median',
        min: 'Min',
        boxLabel: '{group}: median {median}, Q1 {q1}, Q3 {q3}, min {min}, max {max}',
        outlierLabel: '{group}: outlier {value}',
    },
    he: {
        code: 'he',
        rtl: true,
        summary: (n) => `תרשים קופסה, מספר נקודות נתונים: ${n}.`,
        noData: 'אין נתונים להצגה',
        max: 'מקסימום',
        median: 'חציון',
        min: 'מינימום',
        boxLabel: '{group}: חציון {median}, Q1 {q1}, Q3 {q3}, מינימום {min}, מקסימום {max}',
        outlierLabel: '{group}: ערך חריג {value}',
    },
    ar: {
        code: 'ar',
        rtl: true,
        summary: (n) => `مخطط الصندوق، عدد نقاط البيانات: ${n}.`,
        noData: 'لا توجد بيانات للعرض',
        max: 'الحد الأقصى',
        median: 'الوسيط',
        min: 'الحد الأدنى',
        boxLabel: '{group}: الوسيط {median}، Q1 {q1}، Q3 {q3}، الأدنى {min}، الأقصى {max}',
        outlierLabel: '{group}: قيمة شاذة {value}',
    },
    de: {
        code: 'de',
        summary: (n) => `Boxplot mit ${n} Datenpunkt${n === 1 ? '' : 'en'}.`,
        noData: 'Keine Daten vorhanden',
        max: 'Max.',
        median: 'Median',
        min: 'Min.',
        boxLabel: '{group}: Median {median}, Q1 {q1}, Q3 {q3}, Min. {min}, Max. {max}',
        outlierLabel: '{group}: Ausreißer {value}',
    },
    fr: {
        code: 'fr',
        summary: (n) => `Diagramme en boîte avec ${n} point${n > 1 ? 's' : ''} de données.`,
        noData: 'Aucune donnée à afficher',
        max: 'Max.',
        median: 'Médiane',
        min: 'Min.',
        boxLabel: '{group} : médiane {median}, Q1 {q1}, Q3 {q3}, min. {min}, max. {max}',
        outlierLabel: '{group} : valeur aberrante {value}',
    },
    es: {
        code: 'es',
        summary: (n) => `Diagrama de caja con ${n} punto${n === 1 ? '' : 's'} de datos.`,
        noData: 'No hay datos para mostrar',
        max: 'Máx.',
        median: 'Mediana',
        min: 'Mín.',
        boxLabel: '{group}: mediana {median}, Q1 {q1}, Q3 {q3}, mín. {min}, máx. {max}',
        outlierLabel: '{group}: valor atípico {value}',
    },
    ja: {
        code: 'ja',
        summary: (n) => `箱ひげ図、データポイント ${n} 件。`,
        noData: '表示するデータがありません',
        max: '最大',
        median: '中央値',
        min: '最小',
        boxLabel: '{group}: 中央値 {median}、Q1 {q1}、Q3 {q3}、最小 {min}、最大 {max}',
        outlierLabel: '{group}: 外れ値 {value}',
    },
    zh: {
        code: 'zh',
        summary: (n) => `箱线图，共 ${n} 个数据点。`,
        noData: '暂无数据',
        max: '最大值',
        median: '中位数',
        min: '最小值',
        boxLabel: '{group}：中位数 {median}，Q1 {q1}，Q3 {q3}，最小值 {min}，最大值 {max}',
        outlierLabel: '{group}：异常值 {value}',
    },
    ru: {
        code: 'ru',
        summary: (n) => `Диаграмма размаха, точек данных: ${n}.`,
        noData: 'Нет данных для отображения',
        max: 'Макс.',
        median: 'Медиана',
        min: 'Мин.',
        boxLabel: '{group}: медиана {median}, Q1 {q1}, Q3 {q3}, мин. {min}, макс. {max}',
        outlierLabel: '{group}: выброс {value}',
    },
    pt: {
        code: 'pt',
        summary: (n) => `Diagrama de caixa com ${n} ponto${n === 1 ? '' : 's'} de dados.`,
        noData: 'Sem dados para exibir',
        max: 'Máx.',
        median: 'Mediana',
        min: 'Mín.',
        boxLabel: '{group}: mediana {median}, Q1 {q1}, Q3 {q3}, mín. {min}, máx. {max}',
        outlierLabel: '{group}: valor atípico {value}',
    },
};
