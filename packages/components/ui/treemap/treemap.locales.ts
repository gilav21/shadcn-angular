import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for `<ui-treemap>`'s accessible name. The English default
 * matches the previously hardcoded label, so consumers who set no locale see no
 * change.
 */
export interface TreemapLocale extends LocaleMeta {
    /**
     * The chart's accessible name for `count` top-level nodes; the consumer's
     * `title`, when set, goes before it. A function so each language can
     * pluralize.
     */
    summary: (count: number) => string;
}

export const TREEMAP_LOCALES: Record<string, TreemapLocale> = {
    en: {
        code: 'en',
        summary: (n) => `Treemap with ${n} data point${n === 1 ? '' : 's'}.`,
    },
    he: {
        code: 'he',
        rtl: true,
        summary: (n) => `מפת עץ, מספר נקודות נתונים: ${n}.`,
    },
    ar: {
        code: 'ar',
        rtl: true,
        summary: (n) => `خريطة شجرية، عدد نقاط البيانات: ${n}.`,
    },
    de: {
        code: 'de',
        summary: (n) => `Treemap mit ${n} Datenpunkt${n === 1 ? '' : 'en'}.`,
    },
    fr: {
        code: 'fr',
        summary: (n) => `Treemap avec ${n} point${n > 1 ? 's' : ''} de données.`,
    },
    es: {
        code: 'es',
        summary: (n) => `Mapa de árbol con ${n} punto${n === 1 ? '' : 's'} de datos.`,
    },
    ja: {
        code: 'ja',
        summary: (n) => `ツリーマップ、データポイント ${n} 件。`,
    },
    zh: {
        code: 'zh',
        summary: (n) => `矩形树图，共 ${n} 个数据点。`,
    },
    ru: {
        code: 'ru',
        summary: (n) => `Древовидная карта, точек данных: ${n}.`,
    },
    pt: {
        code: 'pt',
        summary: (n) => `Mapa de árvore com ${n} ponto${n === 1 ? '' : 's'} de dados.`,
    },
};
