import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for `<ui-time-picker>`, picked by the app's UI language
 * (`UI_LOCALE_ID`), not the `locale` input, which only formats. The English
 * default matches the previously hardcoded label.
 */
export interface TimePickerLocale extends LocaleMeta {
    /** Accessible name of the field group when the consumer sets no `ariaLabel`. */
    time: string;
    /** What a screen reader calls the hour segment. */
    hour: string;
    /** What a screen reader calls the minute segment. */
    minute: string;
    /** What a screen reader calls the seconds segment. */
    second: string;
    /** What a screen reader calls the AM/PM button; the current period follows it. */
    period: string;
}

export const TIME_PICKER_LOCALES: Record<string, TimePickerLocale> = {
    en: { code: 'en', time: 'Time', hour: 'hour', minute: 'minute', second: 'second', period: 'AM or PM' },
    he: { code: 'he', rtl: true, time: 'שעה', hour: 'שעה', minute: 'דקה', second: 'שנייה', period: 'לפנה״צ או אחה״צ' },
    ar: { code: 'ar', rtl: true, time: 'الوقت', hour: 'ساعة', minute: 'دقيقة', second: 'ثانية', period: 'صباحًا أو مساءً' },
    de: { code: 'de', time: 'Uhrzeit', hour: 'Stunde', minute: 'Minute', second: 'Sekunde', period: 'Vormittag oder Nachmittag' },
    fr: { code: 'fr', time: 'Heure', hour: 'heure', minute: 'minute', second: 'seconde', period: 'AM ou PM' },
    es: { code: 'es', time: 'Hora', hour: 'hora', minute: 'minuto', second: 'segundo', period: 'a. m. o p. m.' },
    ja: { code: 'ja', time: '時刻', hour: '時', minute: '分', second: '秒', period: '午前または午後' },
    zh: { code: 'zh', time: '时间', hour: '小时', minute: '分钟', second: '秒', period: '上午或下午' },
    ru: { code: 'ru', time: 'Время', hour: 'час', minute: 'минута', second: 'секунда', period: 'до или после полудня' },
    pt: { code: 'pt', time: 'Hora', hour: 'hora', minute: 'minuto', second: 'segundo', period: 'AM ou PM' },
};
