import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for `<ui-waterfall-chart>`. The English default matches
 * the previously hardcoded label, so consumers who set no locale see no change.
 */
export interface WaterfallChartLocale extends LocaleMeta {
    /**
     * `aria-label` of each bar. Interpolates `{name}` (the step), `{value}`
     * (its change) and `{total}` (the running total after it).
     */
    barLabel: string;
}

export const WATERFALL_CHART_LOCALES: Record<string, WaterfallChartLocale> = {
    en: { code: 'en', barLabel: '{name}: {value} (total {total})' },
    he: { code: 'he', rtl: true, barLabel: '{name}: {value} (סה״כ {total})' },
    ar: { code: 'ar', rtl: true, barLabel: '{name}: {value} (الإجمالي {total})' },
    de: { code: 'de', barLabel: '{name}: {value} (gesamt {total})' },
    fr: { code: 'fr', barLabel: '{name} : {value} (total {total})' },
    es: { code: 'es', barLabel: '{name}: {value} (total {total})' },
    ja: { code: 'ja', barLabel: '{name}: {value}（合計 {total}）' },
    zh: { code: 'zh', barLabel: '{name}：{value}（总计 {total}）' },
    ru: { code: 'ru', barLabel: '{name}: {value} (итого {total})' },
    pt: { code: 'pt', barLabel: '{name}: {value} (total {total})' },
};
