import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for `<ui-candlestick>`'s text and accessible names. The English default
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
    /** Shown in place of the chart when there is nothing to draw. */
    noData: string;
    /** Tooltip row of the opening price. */
    open: string;
    /** Tooltip row of the highest price. */
    high: string;
    /** Tooltip row of the lowest price. */
    low: string;
    /** Tooltip row of the closing price. */
    close: string;
    /** `aria-label` of a candle. Interpolates `{period}`, `{open}`, `{high}`, `{low}` and `{close}`. */
    candleLabel: string;
}

export const CANDLESTICK_LOCALES: Record<string, CandlestickLocale> = {
    en: {
        code: 'en',
        summary: (n) => `Candlestick chart with ${n} data point${n === 1 ? '' : 's'}.`,
        noData: 'No data to display',
        open: 'Open',
        high: 'High',
        low: 'Low',
        close: 'Close',
        candleLabel: '{period}: open {open}, high {high}, low {low}, close {close}',
    },
    he: {
        code: 'he',
        rtl: true,
        summary: (n) => `תרשים נרות, מספר נקודות נתונים: ${n}.`,
        noData: 'אין נתונים להצגה',
        open: 'פתיחה',
        high: 'גבוה',
        low: 'נמוך',
        close: 'סגירה',
        candleLabel: '{period}: פתיחה {open}, גבוה {high}, נמוך {low}, סגירה {close}',
    },
    ar: {
        code: 'ar',
        rtl: true,
        summary: (n) => `مخطط الشموع، عدد نقاط البيانات: ${n}.`,
        noData: 'لا توجد بيانات للعرض',
        open: 'الافتتاح',
        high: 'الأعلى',
        low: 'الأدنى',
        close: 'الإغلاق',
        candleLabel: '{period}: الافتتاح {open}، الأعلى {high}، الأدنى {low}، الإغلاق {close}',
    },
    de: {
        code: 'de',
        summary: (n) => `Kerzendiagramm mit ${n} Datenpunkt${n === 1 ? '' : 'en'}.`,
        noData: 'Keine Daten vorhanden',
        open: 'Eröffnung',
        high: 'Hoch',
        low: 'Tief',
        close: 'Schluss',
        candleLabel: '{period}: Eröffnung {open}, Hoch {high}, Tief {low}, Schluss {close}',
    },
    fr: {
        code: 'fr',
        summary: (n) => `Graphique en chandeliers avec ${n} point${n > 1 ? 's' : ''} de données.`,
        noData: 'Aucune donnée à afficher',
        open: 'Ouverture',
        high: 'Plus haut',
        low: 'Plus bas',
        close: 'Clôture',
        candleLabel: '{period} : ouverture {open}, plus haut {high}, plus bas {low}, clôture {close}',
    },
    es: {
        code: 'es',
        summary: (n) => `Gráfico de velas con ${n} punto${n === 1 ? '' : 's'} de datos.`,
        noData: 'No hay datos para mostrar',
        open: 'Apertura',
        high: 'Máximo',
        low: 'Mínimo',
        close: 'Cierre',
        candleLabel: '{period}: apertura {open}, máximo {high}, mínimo {low}, cierre {close}',
    },
    ja: {
        code: 'ja',
        summary: (n) => `ローソク足チャート、データポイント ${n} 件。`,
        noData: '表示するデータがありません',
        open: '始値',
        high: '高値',
        low: '安値',
        close: '終値',
        candleLabel: '{period}: 始値 {open}、高値 {high}、安値 {low}、終値 {close}',
    },
    zh: {
        code: 'zh',
        summary: (n) => `K线图，共 ${n} 个数据点。`,
        noData: '暂无数据',
        open: '开盘',
        high: '最高',
        low: '最低',
        close: '收盘',
        candleLabel: '{period}：开盘 {open}，最高 {high}，最低 {low}，收盘 {close}',
    },
    ru: {
        code: 'ru',
        summary: (n) => `Свечной график, точек данных: ${n}.`,
        noData: 'Нет данных для отображения',
        open: 'Открытие',
        high: 'Максимум',
        low: 'Минимум',
        close: 'Закрытие',
        candleLabel: '{period}: открытие {open}, максимум {high}, минимум {low}, закрытие {close}',
    },
    pt: {
        code: 'pt',
        summary: (n) => `Gráfico de velas com ${n} ponto${n === 1 ? '' : 's'} de dados.`,
        noData: 'Sem dados para exibir',
        open: 'Abertura',
        high: 'Máxima',
        low: 'Mínima',
        close: 'Fechamento',
        candleLabel: '{period}: abertura {open}, máxima {high}, mínima {low}, fechamento {close}',
    },
};
