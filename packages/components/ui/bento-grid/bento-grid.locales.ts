import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for `<ui-bento-grid>`. The English defaults match the
 * previously hardcoded labels, so consumers who set no locale see no change.
 */
export interface BentoGridLocale extends LocaleMeta {
    /** `aria-label` of the per-item options button shown in edit mode. */
    itemOptions: string;
    /** `aria-label` of each item's drag handle when the consumer sets no `dragHandleLabel`. */
    dragToReorder: string;
}

export const BENTO_GRID_LOCALES: Record<string, BentoGridLocale> = {
    en: { code: 'en', itemOptions: 'Item options', dragToReorder: 'Drag to reorder' },
    he: { code: 'he', rtl: true, itemOptions: 'אפשרויות פריט', dragToReorder: 'גרור כדי לשנות סדר' },
    ar: { code: 'ar', rtl: true, itemOptions: 'خيارات العنصر', dragToReorder: 'اسحب لإعادة الترتيب' },
    de: { code: 'de', itemOptions: 'Elementoptionen', dragToReorder: 'Zum Neuordnen ziehen' },
    fr: { code: 'fr', itemOptions: 'Options de l’élément', dragToReorder: 'Faire glisser pour réorganiser' },
    es: { code: 'es', itemOptions: 'Opciones del elemento', dragToReorder: 'Arrastra para reordenar' },
    ja: { code: 'ja', itemOptions: '項目のオプション', dragToReorder: 'ドラッグして並べ替え' },
    zh: { code: 'zh', itemOptions: '项目选项', dragToReorder: '拖动以重新排序' },
    ru: { code: 'ru', itemOptions: 'Параметры элемента', dragToReorder: 'Перетащите, чтобы изменить порядок' },
    pt: { code: 'pt', itemOptions: 'Opções do item', dragToReorder: 'Arraste para reordenar' },
};
