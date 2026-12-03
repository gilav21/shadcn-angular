import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for `<ui-time-picker>`, picked by the language of its
 * `locale` tag (`he-IL` reads `he`). The English default matches the previously
 * hardcoded label, so consumers who set no locale see no change.
 */
export interface TimePickerLocale extends LocaleMeta {
    /** Accessible name of the field group when the consumer sets no `ariaLabel`. */
    time: string;
}

export const TIME_PICKER_LOCALES: Record<string, TimePickerLocale> = {
    en: { code: 'en', time: 'Time' },
    he: { code: 'he', rtl: true, time: 'שעה' },
    ar: { code: 'ar', rtl: true, time: 'الوقت' },
    de: { code: 'de', time: 'Uhrzeit' },
    fr: { code: 'fr', time: 'Heure' },
    es: { code: 'es', time: 'Hora' },
    ja: { code: 'ja', time: '時刻' },
    zh: { code: 'zh', time: '时间' },
    ru: { code: 'ru', time: 'Время' },
    pt: { code: 'pt', time: 'Hora' },
};
