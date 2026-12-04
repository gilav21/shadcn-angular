import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for `<ui-boxplot>`'s accessible name. The English default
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
}

export const BOXPLOT_LOCALES: Record<string, BoxplotLocale> = {
    en: {
        code: 'en',
        summary: (n) => `Box plot with ${n} data point${n === 1 ? '' : 's'}.`,
    },
    he: {
        code: 'he',
        rtl: true,
        summary: (n) => `תרשים קופסה, מספר נקודות נתונים: ${n}.`,
    },
    ar: {
        code: 'ar',
        rtl: true,
        summary: (n) => `مخطط الصندوق، عدد نقاط البيانات: ${n}.`,
    },
    de: {
        code: 'de',
        summary: (n) => `Boxplot mit ${n} Datenpunkt${n === 1 ? '' : 'en'}.`,
    },
    fr: {
        code: 'fr',
        summary: (n) => `Diagramme en boîte avec ${n} point${n > 1 ? 's' : ''} de données.`,
    },
    es: {
        code: 'es',
        summary: (n) => `Diagrama de caja con ${n} punto${n === 1 ? '' : 's'} de datos.`,
    },
    ja: {
        code: 'ja',
        summary: (n) => `箱ひげ図、データポイント ${n} 件。`,
    },
    zh: {
        code: 'zh',
        summary: (n) => `箱线图，共 ${n} 个数据点。`,
    },
    ru: {
        code: 'ru',
        summary: (n) => `Диаграмма размаха, точек данных: ${n}.`,
    },
    pt: {
        code: 'pt',
        summary: (n) => `Diagrama de caixa com ${n} ponto${n === 1 ? '' : 's'} de dados.`,
    },
};
