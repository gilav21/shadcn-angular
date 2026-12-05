import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for `<ui-duration-input>`, picked by the app's UI language
 * (`UI_LOCALE_ID`), not the `locale` input, which only formats. The English
 * entry matches the previously hardcoded names.
 */
export interface DurationInputLocale extends LocaleMeta {
    /** Accessible name of the field when the consumer sets no `ariaLabel`. */
    duration: string;
    /** Accessible name of the hours segment. */
    hours: string;
    /** Accessible name of the minutes segment. */
    minutes: string;
    /** Accessible name of the seconds segment. */
    seconds: string;
}

export const DURATION_INPUT_LOCALES: Record<string, DurationInputLocale> = {
    en: { code: 'en', duration: 'Duration', hours: 'hours', minutes: 'minutes', seconds: 'seconds' },
    he: { code: 'he', rtl: true, duration: 'משך', hours: 'שעות', minutes: 'דקות', seconds: 'שניות' },
    ar: { code: 'ar', rtl: true, duration: 'المدة', hours: 'ساعات', minutes: 'دقائق', seconds: 'ثوانٍ' },
    de: { code: 'de', duration: 'Dauer', hours: 'Stunden', minutes: 'Minuten', seconds: 'Sekunden' },
    fr: { code: 'fr', duration: 'Durée', hours: 'heures', minutes: 'minutes', seconds: 'secondes' },
    es: { code: 'es', duration: 'Duración', hours: 'horas', minutes: 'minutos', seconds: 'segundos' },
    ja: { code: 'ja', duration: '期間', hours: '時間', minutes: '分', seconds: '秒' },
    zh: { code: 'zh', duration: '时长', hours: '小时', minutes: '分钟', seconds: '秒' },
    ru: { code: 'ru', duration: 'Длительность', hours: 'часы', minutes: 'минуты', seconds: 'секунды' },
    pt: { code: 'pt', duration: 'Duração', hours: 'horas', minutes: 'minutos', seconds: 'segundos' },
};
