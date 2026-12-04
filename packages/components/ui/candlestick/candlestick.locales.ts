import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for `<ui-candlestick>`'s accessible name. The English default
 * matches the previously hardcoded label, so consumers who set no locale see no
 * change.
 * Picked by the app's UI language (`UI_LOCALE_ID`), not the `locale` input,
 * which only formats period labels.
 */
export interface CandlestickLocale extends LocaleMeta {
    /**
     * The chart's accessible name for `count` drawn candles; the consumer's
     * `title`, when set, goes before it. A function so each language can
     * pluralize.
     */
    summary: (count: number) => string;
}

export const CANDLESTICK_LOCALES: Record<string, CandlestickLocale> = {
    en: {
        code: 'en',
        summary: (n) => `Candlestick chart with ${n} data point${n === 1 ? '' : 's'}.`,
    },
    he: {
        code: 'he',
        rtl: true,
        summary: (n) => `תרשים נרות, מספר נקודות נתונים: ${n}.`,
    },
    ar: {
        code: 'ar',
        rtl: true,
        summary: (n) => `مخطط الشموع، عدد نقاط البيانات: ${n}.`,
    },
    de: {
        code: 'de',
        summary: (n) => `Kerzendiagramm mit ${n} Datenpunkt${n === 1 ? '' : 'en'}.`,
    },
    fr: {
        code: 'fr',
        summary: (n) => `Graphique en chandeliers avec ${n} point${n > 1 ? 's' : ''} de données.`,
    },
    es: {
        code: 'es',
        summary: (n) => `Gráfico de velas con ${n} punto${n === 1 ? '' : 's'} de datos.`,
    },
    ja: {
        code: 'ja',
        summary: (n) => `ローソク足チャート、データポイント ${n} 件。`,
    },
    zh: {
        code: 'zh',
        summary: (n) => `K线图，共 ${n} 个数据点。`,
    },
    ru: {
        code: 'ru',
        summary: (n) => `Свечной график, точек данных: ${n}.`,
    },
    pt: {
        code: 'pt',
        summary: (n) => `Gráfico de velas com ${n} ponto${n === 1 ? '' : 's'} de dados.`,
    },
};
