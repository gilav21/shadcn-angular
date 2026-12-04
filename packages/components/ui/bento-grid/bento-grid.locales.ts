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
    /** Context-menu entry that splits an item into a left and a right half. */
    splitVertical: string;
    /** Context-menu entry that splits an item into a top and a bottom half. */
    splitHorizontal: string;
    /** Context-menu entry that removes an item. */
    deleteItem: string;
    /** Context-menu entry on an empty cell. Interpolates `{cols}` and `{rows}`, the new item's size. */
    addItem: string;
    /** The merge bar shown while two or more items are selected. Interpolates `{count}` (always at least 2). */
    mergeItems: string;
}

export const BENTO_GRID_LOCALES: Record<string, BentoGridLocale> = {
    en: {
        code: 'en', itemOptions: 'Item options', dragToReorder: 'Drag to reorder',
        splitVertical: 'Split Vertical', splitHorizontal: 'Split Horizontal', deleteItem: 'Delete',
        addItem: 'Add {cols}x{rows} Item', mergeItems: 'Merge {count} Items',
    },
    he: {
        code: 'he', rtl: true, itemOptions: 'אפשרויות פריט', dragToReorder: 'גרור כדי לשנות סדר',
        splitVertical: 'פיצול אנכי', splitHorizontal: 'פיצול אופקי', deleteItem: 'מחיקה',
        addItem: 'הוספת פריט {cols}x{rows}', mergeItems: 'מיזוג {count} פריטים',
    },
    ar: {
        code: 'ar', rtl: true, itemOptions: 'خيارات العنصر', dragToReorder: 'اسحب لإعادة الترتيب',
        splitVertical: 'تقسيم عمودي', splitHorizontal: 'تقسيم أفقي', deleteItem: 'حذف',
        addItem: 'إضافة عنصر {cols}x{rows}', mergeItems: 'دمج العناصر ({count})',
    },
    de: {
        code: 'de', itemOptions: 'Elementoptionen', dragToReorder: 'Zum Neuordnen ziehen',
        splitVertical: 'Vertikal teilen', splitHorizontal: 'Horizontal teilen', deleteItem: 'Löschen',
        addItem: '{cols}x{rows}-Element hinzufügen', mergeItems: '{count} Elemente zusammenführen',
    },
    fr: {
        code: 'fr', itemOptions: 'Options de l’élément', dragToReorder: 'Faire glisser pour réorganiser',
        splitVertical: 'Diviser verticalement', splitHorizontal: 'Diviser horizontalement', deleteItem: 'Supprimer',
        addItem: 'Ajouter un élément {cols}x{rows}', mergeItems: 'Fusionner {count} éléments',
    },
    es: {
        code: 'es', itemOptions: 'Opciones del elemento', dragToReorder: 'Arrastra para reordenar',
        splitVertical: 'Dividir verticalmente', splitHorizontal: 'Dividir horizontalmente', deleteItem: 'Eliminar',
        addItem: 'Añadir elemento {cols}x{rows}', mergeItems: 'Combinar {count} elementos',
    },
    ja: {
        code: 'ja', itemOptions: '項目のオプション', dragToReorder: 'ドラッグして並べ替え',
        splitVertical: '縦に分割', splitHorizontal: '横に分割', deleteItem: '削除',
        addItem: '{cols}x{rows} の項目を追加', mergeItems: '{count} 個の項目を結合',
    },
    zh: {
        code: 'zh', itemOptions: '项目选项', dragToReorder: '拖动以重新排序',
        splitVertical: '垂直拆分', splitHorizontal: '水平拆分', deleteItem: '删除',
        addItem: '添加 {cols}x{rows} 项目', mergeItems: '合并 {count} 个项目',
    },
    ru: {
        code: 'ru', itemOptions: 'Параметры элемента', dragToReorder: 'Перетащите, чтобы изменить порядок',
        splitVertical: 'Разделить по вертикали', splitHorizontal: 'Разделить по горизонтали', deleteItem: 'Удалить',
        addItem: 'Добавить элемент {cols}x{rows}', mergeItems: 'Объединить элементы: {count}',
    },
    pt: {
        code: 'pt', itemOptions: 'Opções do item', dragToReorder: 'Arraste para reordenar',
        splitVertical: 'Dividir verticalmente', splitHorizontal: 'Dividir horizontalmente', deleteItem: 'Excluir',
        addItem: 'Adicionar item {cols}x{rows}', mergeItems: 'Mesclar {count} itens',
    },
};
