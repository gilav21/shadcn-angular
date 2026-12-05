import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for `<ui-treemap>`'s text and accessible names. The English default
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
    /** Shown in place of the chart when there is nothing to draw. */
    noData: string;
    /** Tooltip row of a node's value. */
    value: string;
    /** Tooltip row of a node's percentage. */
    share: string;
}

export const TREEMAP_LOCALES: Record<string, TreemapLocale> = {
    en: {
        code: 'en',
        summary: (n) => `Treemap with ${n} data point${n === 1 ? '' : 's'}.`,
        noData: 'No data to display',
        value: 'Value',
        share: 'Share',
    },
    he: {
        code: 'he',
        rtl: true,
        summary: (n) => `מפת עץ, מספר נקודות נתונים: ${n}.`,
        noData: 'אין נתונים להצגה',
        value: 'ערך',
        share: 'נתח',
    },
    ar: {
        code: 'ar',
        rtl: true,
        summary: (n) => `خريطة شجرية، عدد نقاط البيانات: ${n}.`,
        noData: 'لا توجد بيانات للعرض',
        value: 'القيمة',
        share: 'الحصة',
    },
    de: {
        code: 'de',
        summary: (n) => `Treemap mit ${n} Datenpunkt${n === 1 ? '' : 'en'}.`,
        noData: 'Keine Daten vorhanden',
        value: 'Wert',
        share: 'Anteil',
    },
    fr: {
        code: 'fr',
        summary: (n) => `Treemap avec ${n} point${n > 1 ? 's' : ''} de données.`,
        noData: 'Aucune donnée à afficher',
        value: 'Valeur',
        share: 'Part',
    },
    es: {
        code: 'es',
        summary: (n) => `Mapa de árbol con ${n} punto${n === 1 ? '' : 's'} de datos.`,
        noData: 'No hay datos para mostrar',
        value: 'Valor',
        share: 'Proporción',
    },
    ja: {
        code: 'ja',
        summary: (n) => `ツリーマップ、データポイント ${n} 件。`,
        noData: '表示するデータがありません',
        value: '値',
        share: '割合',
    },
    zh: {
        code: 'zh',
        summary: (n) => `矩形树图，共 ${n} 个数据点。`,
        noData: '暂无数据',
        value: '数值',
        share: '占比',
    },
    ru: {
        code: 'ru',
        summary: (n) => `Древовидная карта, точек данных: ${n}.`,
        noData: 'Нет данных для отображения',
        value: 'Значение',
        share: 'Доля',
    },
    pt: {
        code: 'pt',
        summary: (n) => `Mapa de árvore com ${n} ponto${n === 1 ? '' : 's'} de dados.`,
        noData: 'Sem dados para exibir',
        value: 'Valor',
        share: 'Participação',
    },
};
