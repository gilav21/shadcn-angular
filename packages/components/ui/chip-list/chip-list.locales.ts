import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for `<ui-chip-list>`. The English default matches the
 * previously hardcoded label, so consumers who set no locale see no change.
 */
export interface ChipListLocale extends LocaleMeta {
    /** `aria-label` of a chip's remove button. Interpolates `{item}` with the chip text. */
    removeItem: string;
}

export const CHIP_LIST_LOCALES: Record<string, ChipListLocale> = {
    en: { code: 'en', removeItem: 'Remove {item}' },
    he: { code: 'he', rtl: true, removeItem: 'הסר את {item}' },
    ar: { code: 'ar', rtl: true, removeItem: 'إزالة {item}' },
    de: { code: 'de', removeItem: '{item} entfernen' },
    fr: { code: 'fr', removeItem: 'Supprimer {item}' },
    es: { code: 'es', removeItem: 'Quitar {item}' },
    ja: { code: 'ja', removeItem: '{item} を削除' },
    zh: { code: 'zh', removeItem: '移除 {item}' },
    ru: { code: 'ru', removeItem: 'Удалить {item}' },
    pt: { code: 'pt', removeItem: 'Remover {item}' },
};
