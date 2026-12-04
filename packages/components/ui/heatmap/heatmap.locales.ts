import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for `<ui-heatmap>`'s accessible name. The English default
 * matches the previously hardcoded label, except that a single row or column is
 * now named in the singular.
 */
export interface HeatmapLocale extends LocaleMeta {
    /**
     * The grid's accessible name; the consumer's `title`, when set, goes before it.
     * A function so each language can pluralize both counts.
     */
    summary: (rows: number, columns: number) => string;
}

export const HEATMAP_LOCALES: Record<string, HeatmapLocale> = {
    en: {
        code: 'en',
        summary: (rows, columns) => `Heatmap with ${rows} row${rows === 1 ? '' : 's'} and ${columns} column${columns === 1 ? '' : 's'}.`,
    },
    he: {
        code: 'he',
        rtl: true,
        summary: (rows, columns) => `מפת חום, מספר שורות: ${rows}, מספר עמודות: ${columns}.`,
    },
    ar: {
        code: 'ar',
        rtl: true,
        summary: (rows, columns) => `خريطة حرارية، عدد الصفوف: ${rows}، عدد الأعمدة: ${columns}.`,
    },
    de: {
        code: 'de',
        summary: (rows, columns) => `Heatmap mit ${rows} Zeile${rows === 1 ? '' : 'n'} und ${columns} Spalte${columns === 1 ? '' : 'n'}.`,
    },
    fr: {
        code: 'fr',
        summary: (rows, columns) => `Carte thermique avec ${rows} ligne${rows > 1 ? 's' : ''} et ${columns} colonne${columns > 1 ? 's' : ''}.`,
    },
    es: {
        code: 'es',
        summary: (rows, columns) => `Mapa de calor con ${rows} fila${rows === 1 ? '' : 's'} y ${columns} columna${columns === 1 ? '' : 's'}.`,
    },
    ja: {
        code: 'ja',
        summary: (rows, columns) => `ヒートマップ、${rows} 行 ${columns} 列。`,
    },
    zh: {
        code: 'zh',
        summary: (rows, columns) => `热力图，共 ${rows} 行 ${columns} 列。`,
    },
    ru: {
        code: 'ru',
        summary: (rows, columns) => `Тепловая карта, строк: ${rows}, столбцов: ${columns}.`,
    },
    pt: {
        code: 'pt',
        summary: (rows, columns) => `Mapa de calor com ${rows} linha${rows === 1 ? '' : 's'} e ${columns} coluna${columns === 1 ? '' : 's'}.`,
    },
};
