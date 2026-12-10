import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for `<ui-calendar-heatmap>`'s text and accessible names. The English default
 * matches the previously hardcoded label, except that one day now reads "1 day".
 */
export interface CalendarHeatmapLocale extends LocaleMeta {
    /**
     * The chart's accessible name for `count` days; the consumer's
     * `title`, when set, goes before it. A function so each language can
     * pluralize.
     */
    summary: (count: number) => string;
    /** Low end of the legend. */
    less: string;
    /** High end of the legend. */
    more: string;
    /** Label of the Monday row. */
    monday: string;
    /** Label of the Wednesday row. */
    wednesday: string;
    /** Label of the Friday row. */
    friday: string;
    /** Tooltip row of a day's value. */
    count: string;
}

export const CALENDAR_HEATMAP_LOCALES: Record<string, CalendarHeatmapLocale> = {
    en: {
        code: 'en',
        summary: (n) => `Calendar heatmap with ${n} day${n === 1 ? '' : 's'}.`,
        less: 'Less',
        more: 'More',
        monday: 'Mon',
        wednesday: 'Wed',
        friday: 'Fri',
        count: 'Count',
    },
    he: {
        code: 'he',
        rtl: true,
        summary: (n) => `מפת חום של לוח שנה, מספר ימים: ${n}.`,
        less: 'פחות',
        more: 'יותר',
        monday: 'ב׳',
        wednesday: 'ד׳',
        friday: 'ו׳',
        count: 'כמות',
    },
    ar: {
        code: 'ar',
        rtl: true,
        summary: (n) => `خريطة حرارية تقويمية، عدد الأيام: ${n}.`,
        less: 'أقل',
        more: 'أكثر',
        monday: 'الاثنين',
        wednesday: 'الأربعاء',
        friday: 'الجمعة',
        count: 'العدد',
    },
    de: {
        code: 'de',
        summary: (n) => `Kalender-Heatmap mit ${n} Tag${n === 1 ? '' : 'en'}.`,
        less: 'Weniger',
        more: 'Mehr',
        monday: 'Mo',
        wednesday: 'Mi',
        friday: 'Fr',
        count: 'Anzahl',
    },
    fr: {
        code: 'fr',
        summary: (n) => `Carte thermique calendaire avec ${n} jour${n > 1 ? 's' : ''}.`,
        less: 'Moins',
        more: 'Plus',
        monday: 'lun.',
        wednesday: 'mer.',
        friday: 'ven.',
        count: 'Nombre',
    },
    es: {
        code: 'es',
        summary: (n) => `Mapa de calor de calendario con ${n} día${n === 1 ? '' : 's'}.`,
        less: 'Menos',
        more: 'Más',
        monday: 'lun',
        wednesday: 'mié',
        friday: 'vie',
        count: 'Cantidad',
    },
    ja: {
        code: 'ja',
        summary: (n) => `カレンダーヒートマップ、${n} 日分。`,
        less: '少',
        more: '多',
        monday: '月',
        wednesday: '水',
        friday: '金',
        count: '件数',
    },
    zh: {
        code: 'zh',
        summary: (n) => `日历热力图，共 ${n} 天。`,
        less: '少',
        more: '多',
        monday: '周一',
        wednesday: '周三',
        friday: '周五',
        count: '数量',
    },
    ru: {
        code: 'ru',
        summary: (n) => `Календарная тепловая карта, дней: ${n}.`,
        less: 'Меньше',
        more: 'Больше',
        monday: 'пн',
        wednesday: 'ср',
        friday: 'пт',
        count: 'Количество',
    },
    pt: {
        code: 'pt',
        summary: (n) => `Mapa de calor de calendário com ${n} dia${n === 1 ? '' : 's'}.`,
        less: 'Menos',
        more: 'Mais',
        monday: 'seg.',
        wednesday: 'qua.',
        friday: 'sex.',
        count: 'Contagem',
    },
};
