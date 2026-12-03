import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for `<ui-bento-grid>`. The English default matches the
 * previously hardcoded label, so consumers who set no locale see no change.
 */
export interface BentoGridLocale extends LocaleMeta {
    /** `aria-label` of the per-item options button shown in edit mode. */
    itemOptions: string;
}

export const BENTO_GRID_LOCALES: Record<string, BentoGridLocale> = {
    en: { code: 'en', itemOptions: 'Item options' },
    he: { code: 'he', rtl: true, itemOptions: 'אפשרויות פריט' },
    ar: { code: 'ar', rtl: true, itemOptions: 'خيارات العنصر' },
    de: { code: 'de', itemOptions: 'Elementoptionen' },
    fr: { code: 'fr', itemOptions: 'Options de l’élément' },
    es: { code: 'es', itemOptions: 'Opciones del elemento' },
    ja: { code: 'ja', itemOptions: '項目のオプション' },
    zh: { code: 'zh', itemOptions: '项目选项' },
    ru: { code: 'ru', itemOptions: 'Параметры элемента' },
    pt: { code: 'pt', itemOptions: 'Opções do item' },
};
