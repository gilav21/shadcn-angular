import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for `<ui-calendar-heatmap>`'s accessible name. The English default
 * matches the previously hardcoded label, so consumers who set no locale see no
 * change.
 */
export interface CalendarHeatmapLocale extends LocaleMeta {
    /**
     * The chart's accessible name for `count` days; the consumer's
     * `title`, when set, goes before it. A function so each language can
     * pluralize.
     */
    summary: (count: number) => string;
}

export const CALENDAR_HEATMAP_LOCALES: Record<string, CalendarHeatmapLocale> = {
    en: {
        code: 'en',
        summary: (n) => `Calendar heatmap with ${n} day${n === 1 ? '' : 's'}.`,
    },
    he: {
        code: 'he',
        rtl: true,
        summary: (n) => `מפת חום של לוח שנה, מספר ימים: ${n}.`,
    },
    ar: {
        code: 'ar',
        rtl: true,
        summary: (n) => `خريطة حرارية تقويمية، عدد الأيام: ${n}.`,
    },
    de: {
        code: 'de',
        summary: (n) => `Kalender-Heatmap mit ${n} Tag${n === 1 ? '' : 'en'}.`,
    },
    fr: {
        code: 'fr',
        summary: (n) => `Carte thermique calendaire avec ${n} jour${n > 1 ? 's' : ''}.`,
    },
    es: {
        code: 'es',
        summary: (n) => `Mapa de calor de calendario con ${n} día${n === 1 ? '' : 's'}.`,
    },
    ja: {
        code: 'ja',
        summary: (n) => `カレンダーヒートマップ、${n} 日分。`,
    },
    zh: {
        code: 'zh',
        summary: (n) => `日历热力图，共 ${n} 天。`,
    },
    ru: {
        code: 'ru',
        summary: (n) => `Календарная тепловая карта, дней: ${n}.`,
    },
    pt: {
        code: 'pt',
        summary: (n) => `Mapa de calor de calendário com ${n} dia${n === 1 ? '' : 's'}.`,
    },
};
