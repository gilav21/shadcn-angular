import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for `<ui-gauge-chart>`'s accessible name. The English default
 * matches the previously hardcoded label, so consumers who set no locale see no
 * change.
 */
export interface GaugeChartLocale extends LocaleMeta {
    /**
     * The gauge's accessible name from `reading` (its label and value) and `max`, the
     * end of its scale; the consumer's `title`, when set, goes before it.
     */
    summary: (reading: string, max: string) => string;
}

export const GAUGE_CHART_LOCALES: Record<string, GaugeChartLocale> = {
    en: {
        code: 'en',
        summary: (reading, max) => `Gauge. ${reading} of ${max}.`,
    },
    he: {
        code: 'he',
        rtl: true,
        summary: (reading, max) => `מד. ${reading} מתוך ${max}.`,
    },
    ar: {
        code: 'ar',
        rtl: true,
        summary: (reading, max) => `مقياس. ${reading} من ${max}.`,
    },
    de: {
        code: 'de',
        summary: (reading, max) => `Messanzeige. ${reading} von ${max}.`,
    },
    fr: {
        code: 'fr',
        summary: (reading, max) => `Jauge. ${reading} sur ${max}.`,
    },
    es: {
        code: 'es',
        summary: (reading, max) => `Indicador. ${reading} de ${max}.`,
    },
    ja: {
        code: 'ja',
        summary: (reading, max) => `ゲージ。最大 ${max} のうち ${reading}。`,
    },
    zh: {
        code: 'zh',
        summary: (reading, max) => `仪表盘。${reading}，满值 ${max}。`,
    },
    ru: {
        code: 'ru',
        summary: (reading, max) => `Индикатор. ${reading} из ${max}.`,
    },
    pt: {
        code: 'pt',
        summary: (reading, max) => `Medidor. ${reading} de ${max}.`,
    },
};
