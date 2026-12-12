import type { LocaleMeta } from '../../lib/i18n';
import type { QueryBuilderLocale } from '../query-builder';

/**
 * Locale dictionary for `<ui-data-table>` and its filter / pagination
 * sub-components.
 *
 * `toggleColumnAriaLabel` carries a `{column}` placeholder that the
 * component interpolates with the column header text.
 */
export interface DataTableLocale extends LocaleMeta {
    filterPlaceholder: string;
    columnsLabel: string;
    noResultsLabel: string;
    rowsPerPageLabel: string;
    pageLabel: string;
    ofLabel: string;
    sortAscending: string;
    sortDescending: string;
    clearSort: string;
    /** Accessible name of an ascending column's sort button. Interpolates `{column}` and `{priority}`. */
    sortedAscendingAriaLabel: string;
    /** Accessible name of a descending column's sort button. Interpolates `{column}` and `{priority}`. */
    sortedDescendingAriaLabel: string;
    /** Accessible name of an unsorted column's sort button. Interpolates `{column}`. */
    unsortedAriaLabel: string;
    /** The `{priority}` part of a sorted column's name in a multi-sort. Interpolates `{priority}`. */
    sortPriorityAriaPart: string;
    pinLeft: string;
    pinRight: string;
    unpin: string;
    hideColumn: string;
    showAllColumns: string;
    /** `aria-label` on the per-column visibility checkbox. Interpolates `{column}`. */
    toggleColumnAriaLabel: string;
    /** `aria-label` on the column-visibility popover trigger. */
    toggleColumns: string;
    searchPlaceholder: string;
    /** Multiselect-filter "Select all" button label. */
    selectAllRows: string;
    /** Multiselect-filter "Clear" button label (clears the multiselect selection — distinct from `clearSort`). */
    clearAll: string;
    /** `aria-label` of a row's selection checkbox. */
    selectRowAriaLabel: string;
    /** `aria-label` of the header's select-all checkbox. */
    selectAllAriaLabel: string;
    /** `aria-label` of a collapsed row's detail toggle. */
    expandRow: string;
    /** `aria-label` of an expanded row's detail toggle. */
    collapseRow: string;
    /** `aria-label` of a row action button whose slot sets no `ariaLabel`. */
    rowActions: string;
    /** `sr-only` header text of the row-actions column. */
    actionsColumn: string;
    /** `aria-label` of a column's filter button. Interpolates `{column}`. */
    filterColumnAriaLabel: string;
    /** `aria-label` of a column header's action-slot button. Interpolates `{column}`. */
    columnMenuAriaLabel: string;
    /** `aria-label` of a column's resize handle. Interpolates `{column}`. */
    resizeColumnAriaLabel: string;
    /** `sr-only` text of the pagination's first-page button. */
    goToFirstPage: string;
    /** `sr-only` text of the pagination's previous-page button. */
    goToPreviousPage: string;
    /** `sr-only` text of the pagination's next-page button. */
    goToNextPage: string;
    /** `sr-only` text of the pagination's last-page button. */
    goToLastPage: string;
    /** `aria-label` of a tree row's toggle while its sub-rows are hidden. */
    expandSubRows: string;
    /** `aria-label` of a tree row's toggle while its sub-rows are shown. */
    collapseSubRows: string;
    /** `aria-label` of the tree header's toggle while some sub-rows are hidden. */
    expandAllSubRows: string;
    /** `aria-label` of the tree header's toggle while every sub-row is shown. */
    collapseAllSubRows: string;
    /** `aria-label` of the detail-row header toggle while some row details are hidden. */
    expandAllRows: string;
    /** `aria-label` of the detail-row header toggle while every row detail is shown. */
    collapseAllRows: string;
    /** `aria-label` of a collapsed group header's toggle. */
    expandGroup: string;
    /** `aria-label` of an expanded group header's toggle. */
    collapseGroup: string;
    /** Range-selection readout labels. Optional — fall back to English when a locale omits them. */
    rangeCount?: string;
    rangeSum?: string;
    rangeAvg?: string;
    rangeMin?: string;
    rangeMax?: string;
    /** Label/aria for the "Chart" action in the range readout. */
    rangeChart?: string;
    /** Placeholder for the AI natural-language filter box (optional — falls back to English). */
    nlFilterPlaceholder?: string;
    /** The toolbar button that opens the advanced filter's query builder. */
    advancedFilterButton?: string;
    /** Below the query builder: drops the whole advanced filter. */
    clearAdvancedFilter?: string;
    /**
     * Words for the advanced filter's query builder, laid over the builder's
     * own dictionary for this locale's code. Needed only for a language the
     * builder does not ship (it falls back to English); a shipped one is found by code.
     */
    queryBuilder?: QueryBuilderWords;
}

/** Any of the builder's words; a section (`operators`, `issues`…) may name only the entries it changes. */
export type QueryBuilderWords = {
    [K in Exclude<keyof QueryBuilderLocale, keyof LocaleMeta>]?: QueryBuilderLocale[K] extends string ? string : Partial<QueryBuilderLocale[K]>;
};

/**
 * The English dictionary, typed with every key present: what the component
 * reads where TypeScript needs a `string` for a key the type leaves optional.
 */
export const DATA_TABLE_LOCALE_EN = {
    code: 'en',
    rtl: false,
    filterPlaceholder: 'Filter...',
    columnsLabel: 'Columns',
    noResultsLabel: 'No results found.',
    rowsPerPageLabel: 'Rows per page',
    pageLabel: 'Page',
    ofLabel: 'of',
    sortAscending: 'Sort Ascending',
    sortDescending: 'Sort Descending',
    clearSort: 'Clear Sort',
    sortedAscendingAriaLabel: '{column}, sorted ascending{priority}. Activate to sort descending.',
    sortedDescendingAriaLabel: '{column}, sorted descending{priority}. Activate to remove sort.',
    unsortedAriaLabel: '{column}, not sorted. Activate to sort ascending.',
    sortPriorityAriaPart: ', sort priority {priority}',
    pinLeft: 'Pin Left',
    pinRight: 'Pin Right',
    unpin: 'Unpin',
    hideColumn: 'Hide Column',
    showAllColumns: 'Show All Columns',
    toggleColumnAriaLabel: 'Toggle {column} column',
    toggleColumns: 'Toggle columns',
    searchPlaceholder: 'Search...',
    selectAllRows: 'Select all',
    clearAll: 'Clear',
    rangeCount: 'Count',
    rangeSum: 'Sum',
    rangeAvg: 'Avg',
    rangeMin: 'Min',
    rangeMax: 'Max',
    rangeChart: 'Chart',
    nlFilterPlaceholder: 'Ask in plain English…',
    selectRowAriaLabel: 'Select row',
    selectAllAriaLabel: 'Select all',
    expandRow: 'Expand row',
    collapseRow: 'Collapse row',
    rowActions: 'Row actions',
    actionsColumn: 'Actions',
    filterColumnAriaLabel: 'Filter {column}',
    columnMenuAriaLabel: 'Column menu for {column}',
    resizeColumnAriaLabel: 'Resize {column} column (double-click or double-tap to auto-fit)',
    goToFirstPage: 'Go to first page',
    goToPreviousPage: 'Go to previous page',
    goToNextPage: 'Go to next page',
    goToLastPage: 'Go to last page',
    expandSubRows: 'Expand sub-rows',
    collapseSubRows: 'Collapse sub-rows',
    expandAllSubRows: 'Expand all sub-rows',
    collapseAllSubRows: 'Collapse all sub-rows',
    expandAllRows: 'Expand all rows',
    collapseAllRows: 'Collapse all rows',
    expandGroup: 'Expand group',
    collapseGroup: 'Collapse group',
    advancedFilterButton: 'Filter',
    clearAdvancedFilter: 'Clear all filters',
    // `queryBuilder` is only for a language the builder does not ship; English is its own default.
} satisfies Required<Omit<DataTableLocale, 'queryBuilder'>>;

export const DATA_TABLE_LOCALES: Record<string, DataTableLocale> = {
    en: DATA_TABLE_LOCALE_EN,
    he: {
        code: 'he',
        rtl: true,
        filterPlaceholder: '...סינון',
        columnsLabel: 'עמודות',
        noResultsLabel: 'לא נמצאו תוצאות.',
        rowsPerPageLabel: 'שורות בעמוד',
        pageLabel: 'עמוד',
        ofLabel: 'מתוך',
        sortAscending: 'מיון עולה',
        sortDescending: 'מיון יורד',
        clearSort: 'נקה מיון',
        sortedAscendingAriaLabel: '{column}, ממוין בסדר עולה{priority}. הפעילו למיון בסדר יורד.',
        sortedDescendingAriaLabel: '{column}, ממוין בסדר יורד{priority}. הפעילו להסרת המיון.',
        unsortedAriaLabel: '{column}, לא ממוין. הפעילו למיון בסדר עולה.',
        sortPriorityAriaPart: ', עדיפות מיון {priority}',
        pinLeft: 'הצמד לשמאל',
        pinRight: 'הצמד לימין',
        unpin: 'בטל הצמדה',
        hideColumn: 'הסתר עמודה',
        showAllColumns: 'הצג את כל העמודות',
        toggleColumnAriaLabel: 'החלף תצוגה של עמודת {column}',
        toggleColumns: 'החלף תצוגת עמודות',
        searchPlaceholder: '...חיפוש',
        selectAllRows: 'בחר הכל',
        clearAll: 'נקה',
        rangeCount: 'כמות',
        rangeSum: 'סכום',
        rangeAvg: 'ממוצע',
        rangeMin: 'מינימום',
        rangeMax: 'מקסימום',
        rangeChart: 'תרשים',
        nlFilterPlaceholder: '…שאל בשפה חופשית',
        selectRowAriaLabel: 'בחר שורה',
        selectAllAriaLabel: 'בחר הכל',
        expandRow: 'הרחב שורה',
        collapseRow: 'כווץ שורה',
        rowActions: 'פעולות שורה',
        actionsColumn: 'פעולות',
        filterColumnAriaLabel: 'סנן את {column}',
        columnMenuAriaLabel: 'תפריט עמודה עבור {column}',
        resizeColumnAriaLabel: 'שנה את רוחב העמודה {column} (לחיצה כפולה או הקשה כפולה להתאמה אוטומטית)',
        goToFirstPage: 'עבור לעמוד הראשון',
        goToPreviousPage: 'עבור לעמוד הקודם',
        goToNextPage: 'עבור לעמוד הבא',
        goToLastPage: 'עבור לעמוד האחרון',
        expandSubRows: 'הרחב שורות משנה',
        collapseSubRows: 'כווץ שורות משנה',
        expandAllSubRows: 'הרחב את כל שורות המשנה',
        collapseAllSubRows: 'כווץ את כל שורות המשנה',
        expandAllRows: 'הרחב את כל השורות',
        collapseAllRows: 'כווץ את כל השורות',
        expandGroup: 'הרחב קבוצה',
        collapseGroup: 'כווץ קבוצה',
        advancedFilterButton: 'סינון',
        clearAdvancedFilter: 'נקה את כל הסינונים',
    },
    ar: {
        code: 'ar',
        rtl: true,
        filterPlaceholder: '...تصفية',
        columnsLabel: 'الأعمدة',
        noResultsLabel: 'لم يتم العثور على نتائج.',
        rowsPerPageLabel: 'صفوف في الصفحة',
        pageLabel: 'صفحة',
        ofLabel: 'من',
        sortAscending: 'ترتيب تصاعدي',
        sortDescending: 'ترتيب تنازلي',
        clearSort: 'إلغاء الترتيب',
        sortedAscendingAriaLabel: '{column}، مرتّب تصاعديًا{priority}. فعِّل للترتيب تنازليًا.',
        sortedDescendingAriaLabel: '{column}، مرتّب تنازليًا{priority}. فعِّل لإزالة الترتيب.',
        unsortedAriaLabel: '{column}، غير مرتّب. فعِّل للترتيب تصاعديًا.',
        sortPriorityAriaPart: '، أولوية الترتيب {priority}',
        pinLeft: 'تثبيت لليسار',
        pinRight: 'تثبيت لليمين',
        unpin: 'إلغاء التثبيت',
        hideColumn: 'إخفاء العمود',
        showAllColumns: 'إظهار جميع الأعمدة',
        toggleColumnAriaLabel: 'تبديل عمود {column}',
        toggleColumns: 'تبديل الأعمدة',
        searchPlaceholder: '...بحث',
        selectAllRows: 'تحديد الكل',
        clearAll: 'مسح',
        selectRowAriaLabel: 'تحديد الصف',
        selectAllAriaLabel: 'تحديد الكل',
        expandRow: 'توسيع الصف',
        collapseRow: 'طي الصف',
        rowActions: 'إجراءات الصف',
        actionsColumn: 'الإجراءات',
        filterColumnAriaLabel: 'تصفية {column}',
        columnMenuAriaLabel: 'قائمة العمود {column}',
        resizeColumnAriaLabel: 'تغيير حجم العمود {column} (انقر نقرًا مزدوجًا أو اضغط مرتين للملاءمة التلقائية)',
        goToFirstPage: 'الانتقال إلى الصفحة الأولى',
        goToPreviousPage: 'الانتقال إلى الصفحة السابقة',
        goToNextPage: 'الانتقال إلى الصفحة التالية',
        goToLastPage: 'الانتقال إلى الصفحة الأخيرة',
        expandSubRows: 'توسيع الصفوف الفرعية',
        collapseSubRows: 'طي الصفوف الفرعية',
        expandAllSubRows: 'توسيع كل الصفوف الفرعية',
        collapseAllSubRows: 'طي كل الصفوف الفرعية',
        expandAllRows: 'توسيع كل الصفوف',
        collapseAllRows: 'طي كل الصفوف',
        expandGroup: 'توسيع المجموعة',
        collapseGroup: 'طي المجموعة',
        advancedFilterButton: 'تصفية',
        clearAdvancedFilter: 'مسح كل عوامل التصفية',
    },
    de: {
        code: 'de',
        filterPlaceholder: 'Filtern...',
        columnsLabel: 'Spalten',
        noResultsLabel: 'Keine Ergebnisse gefunden.',
        rowsPerPageLabel: 'Zeilen pro Seite',
        pageLabel: 'Seite',
        ofLabel: 'von',
        sortAscending: 'Aufsteigend sortieren',
        sortDescending: 'Absteigend sortieren',
        clearSort: 'Sortierung löschen',
        sortedAscendingAriaLabel: '{column}, aufsteigend sortiert{priority}. Aktivieren, um absteigend zu sortieren.',
        sortedDescendingAriaLabel: '{column}, absteigend sortiert{priority}. Aktivieren, um die Sortierung zu entfernen.',
        unsortedAriaLabel: '{column}, nicht sortiert. Aktivieren, um aufsteigend zu sortieren.',
        sortPriorityAriaPart: ', Sortierpriorität {priority}',
        pinLeft: 'Links anheften',
        pinRight: 'Rechts anheften',
        unpin: 'Lösen',
        hideColumn: 'Spalte ausblenden',
        showAllColumns: 'Alle Spalten anzeigen',
        toggleColumnAriaLabel: 'Spalte {column} umschalten',
        toggleColumns: 'Spalten umschalten',
        searchPlaceholder: 'Suchen...',
        selectAllRows: 'Alle auswählen',
        clearAll: 'Löschen',
        selectRowAriaLabel: 'Zeile auswählen',
        selectAllAriaLabel: 'Alle auswählen',
        expandRow: 'Zeile aufklappen',
        collapseRow: 'Zeile zuklappen',
        rowActions: 'Zeilenaktionen',
        actionsColumn: 'Aktionen',
        filterColumnAriaLabel: '{column} filtern',
        columnMenuAriaLabel: 'Spaltenmenü für {column}',
        resizeColumnAriaLabel: 'Breite der Spalte {column} ändern (Doppelklick oder doppeltes Tippen passt sie automatisch an)',
        goToFirstPage: 'Zur ersten Seite',
        goToPreviousPage: 'Zur vorherigen Seite',
        goToNextPage: 'Zur nächsten Seite',
        goToLastPage: 'Zur letzten Seite',
        expandSubRows: 'Unterzeilen aufklappen',
        collapseSubRows: 'Unterzeilen zuklappen',
        expandAllSubRows: 'Alle Unterzeilen aufklappen',
        collapseAllSubRows: 'Alle Unterzeilen zuklappen',
        expandAllRows: 'Alle Zeilen aufklappen',
        collapseAllRows: 'Alle Zeilen zuklappen',
        expandGroup: 'Gruppe aufklappen',
        collapseGroup: 'Gruppe zuklappen',
        advancedFilterButton: 'Filter',
        clearAdvancedFilter: 'Alle Filter löschen',
    },
    fr: {
        code: 'fr',
        filterPlaceholder: 'Filtrer...',
        columnsLabel: 'Colonnes',
        noResultsLabel: 'Aucun résultat trouvé.',
        rowsPerPageLabel: 'Lignes par page',
        pageLabel: 'Page',
        ofLabel: 'sur',
        sortAscending: 'Tri croissant',
        sortDescending: 'Tri décroissant',
        clearSort: 'Effacer le tri',
        sortedAscendingAriaLabel: '{column}, tri croissant{priority}. Activez pour trier par ordre décroissant.',
        sortedDescendingAriaLabel: '{column}, tri décroissant{priority}. Activez pour supprimer le tri.',
        unsortedAriaLabel: '{column}, non triée. Activez pour trier par ordre croissant.',
        sortPriorityAriaPart: ', priorité de tri {priority}',
        pinLeft: 'Épingler à gauche',
        pinRight: 'Épingler à droite',
        unpin: 'Détacher',
        hideColumn: 'Masquer la colonne',
        showAllColumns: 'Afficher toutes les colonnes',
        toggleColumnAriaLabel: 'Basculer la colonne {column}',
        toggleColumns: 'Basculer les colonnes',
        searchPlaceholder: 'Rechercher...',
        selectAllRows: 'Tout sélectionner',
        clearAll: 'Effacer',
        selectRowAriaLabel: 'Sélectionner la ligne',
        selectAllAriaLabel: 'Tout sélectionner',
        expandRow: 'Développer la ligne',
        collapseRow: 'Réduire la ligne',
        rowActions: 'Actions de la ligne',
        actionsColumn: 'Actions',
        filterColumnAriaLabel: 'Filtrer {column}',
        columnMenuAriaLabel: 'Menu de la colonne {column}',
        resizeColumnAriaLabel: 'Redimensionner la colonne {column} (double-clic ou double appui pour l’ajustement automatique)',
        goToFirstPage: 'Aller à la première page',
        goToPreviousPage: 'Aller à la page précédente',
        goToNextPage: 'Aller à la page suivante',
        goToLastPage: 'Aller à la dernière page',
        expandSubRows: 'Développer les sous-lignes',
        collapseSubRows: 'Réduire les sous-lignes',
        expandAllSubRows: 'Développer toutes les sous-lignes',
        collapseAllSubRows: 'Réduire toutes les sous-lignes',
        expandAllRows: 'Développer toutes les lignes',
        collapseAllRows: 'Réduire toutes les lignes',
        expandGroup: 'Développer le groupe',
        collapseGroup: 'Réduire le groupe',
        advancedFilterButton: 'Filtrer',
        clearAdvancedFilter: 'Effacer tous les filtres',
    },
    es: {
        code: 'es',
        filterPlaceholder: 'Filtrar...',
        columnsLabel: 'Columnas',
        noResultsLabel: 'No se encontraron resultados.',
        rowsPerPageLabel: 'Filas por página',
        pageLabel: 'Página',
        ofLabel: 'de',
        sortAscending: 'Orden ascendente',
        sortDescending: 'Orden descendente',
        clearSort: 'Borrar orden',
        sortedAscendingAriaLabel: '{column}, orden ascendente{priority}. Actívelo para ordenar de forma descendente.',
        sortedDescendingAriaLabel: '{column}, orden descendente{priority}. Actívelo para quitar el orden.',
        unsortedAriaLabel: '{column}, sin ordenar. Actívelo para ordenar de forma ascendente.',
        sortPriorityAriaPart: ', prioridad de ordenación {priority}',
        pinLeft: 'Anclar a la izquierda',
        pinRight: 'Anclar a la derecha',
        unpin: 'Desanclar',
        hideColumn: 'Ocultar columna',
        showAllColumns: 'Mostrar todas las columnas',
        toggleColumnAriaLabel: 'Alternar columna {column}',
        toggleColumns: 'Alternar columnas',
        searchPlaceholder: 'Buscar...',
        selectAllRows: 'Seleccionar todo',
        clearAll: 'Borrar',
        selectRowAriaLabel: 'Seleccionar fila',
        selectAllAriaLabel: 'Seleccionar todo',
        expandRow: 'Expandir fila',
        collapseRow: 'Contraer fila',
        rowActions: 'Acciones de la fila',
        actionsColumn: 'Acciones',
        filterColumnAriaLabel: 'Filtrar {column}',
        columnMenuAriaLabel: 'Menú de la columna {column}',
        resizeColumnAriaLabel: 'Cambiar el ancho de la columna {column} (doble clic o doble toque para ajustarlo automáticamente)',
        goToFirstPage: 'Ir a la primera página',
        goToPreviousPage: 'Ir a la página anterior',
        goToNextPage: 'Ir a la página siguiente',
        goToLastPage: 'Ir a la última página',
        expandSubRows: 'Expandir subfilas',
        collapseSubRows: 'Contraer subfilas',
        expandAllSubRows: 'Expandir todas las subfilas',
        collapseAllSubRows: 'Contraer todas las subfilas',
        expandAllRows: 'Expandir todas las filas',
        collapseAllRows: 'Contraer todas las filas',
        expandGroup: 'Expandir grupo',
        collapseGroup: 'Contraer grupo',
        advancedFilterButton: 'Filtrar',
        clearAdvancedFilter: 'Borrar todos los filtros',
    },
    ja: {
        code: 'ja',
        filterPlaceholder: 'フィルター...',
        columnsLabel: '列',
        noResultsLabel: '結果が見つかりません。',
        rowsPerPageLabel: 'ページあたりの行数',
        pageLabel: 'ページ',
        ofLabel: '/',
        sortAscending: '昇順で並べ替え',
        sortDescending: '降順で並べ替え',
        clearSort: '並べ替えを解除',
        sortedAscendingAriaLabel: '{column}、昇順で並べ替え中{priority}。有効にすると降順で並べ替えます。',
        sortedDescendingAriaLabel: '{column}、降順で並べ替え中{priority}。有効にすると並べ替えを解除します。',
        unsortedAriaLabel: '{column}、並べ替えなし。有効にすると昇順で並べ替えます。',
        sortPriorityAriaPart: '、並べ替えの優先順位 {priority}',
        pinLeft: '左に固定',
        pinRight: '右に固定',
        unpin: '固定を解除',
        hideColumn: '列を非表示',
        showAllColumns: 'すべての列を表示',
        toggleColumnAriaLabel: '{column} 列の表示切替',
        toggleColumns: '列の表示切替',
        searchPlaceholder: '検索...',
        selectAllRows: 'すべて選択',
        clearAll: 'クリア',
        selectRowAriaLabel: '行を選択',
        selectAllAriaLabel: 'すべて選択',
        expandRow: '行を展開',
        collapseRow: '行を折りたたむ',
        rowActions: '行の操作',
        actionsColumn: '操作',
        filterColumnAriaLabel: '{column} で絞り込む',
        columnMenuAriaLabel: '{column} の列メニュー',
        resizeColumnAriaLabel: '{column} 列の幅を変更（ダブルクリックまたはダブルタップで自動調整）',
        goToFirstPage: '最初のページへ',
        goToPreviousPage: '前のページへ',
        goToNextPage: '次のページへ',
        goToLastPage: '最後のページへ',
        expandSubRows: '子行を展開',
        collapseSubRows: '子行を折りたたむ',
        expandAllSubRows: 'すべての子行を展開',
        collapseAllSubRows: 'すべての子行を折りたたむ',
        expandAllRows: 'すべての行を展開',
        collapseAllRows: 'すべての行を折りたたむ',
        expandGroup: 'グループを展開',
        collapseGroup: 'グループを折りたたむ',
        advancedFilterButton: 'フィルター',
        clearAdvancedFilter: 'すべてのフィルターをクリア',
    },
    zh: {
        code: 'zh',
        filterPlaceholder: '筛选...',
        columnsLabel: '列',
        noResultsLabel: '未找到结果。',
        rowsPerPageLabel: '每页行数',
        pageLabel: '第',
        ofLabel: '/ 共',
        sortAscending: '升序排序',
        sortDescending: '降序排序',
        clearSort: '清除排序',
        sortedAscendingAriaLabel: '{column}，已升序排序{priority}。激活后按降序排序。',
        sortedDescendingAriaLabel: '{column}，已降序排序{priority}。激活后取消排序。',
        unsortedAriaLabel: '{column}，未排序。激活后按升序排序。',
        sortPriorityAriaPart: '，排序优先级 {priority}',
        pinLeft: '固定到左侧',
        pinRight: '固定到右侧',
        unpin: '取消固定',
        hideColumn: '隐藏列',
        showAllColumns: '显示所有列',
        toggleColumnAriaLabel: '切换 {column} 列',
        toggleColumns: '切换列',
        searchPlaceholder: '搜索...',
        selectAllRows: '全选',
        clearAll: '清除',
        selectRowAriaLabel: '选择行',
        selectAllAriaLabel: '全选',
        expandRow: '展开行',
        collapseRow: '折叠行',
        rowActions: '行操作',
        actionsColumn: '操作',
        filterColumnAriaLabel: '筛选 {column}',
        columnMenuAriaLabel: '{column} 的列菜单',
        resizeColumnAriaLabel: '调整 {column} 列宽（双击或双指轻点可自动适应）',
        goToFirstPage: '转到第一页',
        goToPreviousPage: '转到上一页',
        goToNextPage: '转到下一页',
        goToLastPage: '转到最后一页',
        expandSubRows: '展开子行',
        collapseSubRows: '折叠子行',
        expandAllSubRows: '展开所有子行',
        collapseAllSubRows: '折叠所有子行',
        expandAllRows: '展开所有行',
        collapseAllRows: '折叠所有行',
        expandGroup: '展开分组',
        collapseGroup: '折叠分组',
        advancedFilterButton: '筛选',
        clearAdvancedFilter: '清除所有筛选',
    },
    ru: {
        code: 'ru',
        filterPlaceholder: 'Фильтр...',
        columnsLabel: 'Столбцы',
        noResultsLabel: 'Результаты не найдены.',
        rowsPerPageLabel: 'Строк на странице',
        pageLabel: 'Страница',
        ofLabel: 'из',
        sortAscending: 'Сортировать по возрастанию',
        sortDescending: 'Сортировать по убыванию',
        clearSort: 'Сбросить сортировку',
        sortedAscendingAriaLabel: '{column}, отсортировано по возрастанию{priority}. Активируйте, чтобы отсортировать по убыванию.',
        sortedDescendingAriaLabel: '{column}, отсортировано по убыванию{priority}. Активируйте, чтобы убрать сортировку.',
        unsortedAriaLabel: '{column}, без сортировки. Активируйте, чтобы отсортировать по возрастанию.',
        sortPriorityAriaPart: ', приоритет сортировки {priority}',
        pinLeft: 'Закрепить слева',
        pinRight: 'Закрепить справа',
        unpin: 'Открепить',
        hideColumn: 'Скрыть столбец',
        showAllColumns: 'Показать все столбцы',
        toggleColumnAriaLabel: 'Переключить столбец {column}',
        toggleColumns: 'Переключить столбцы',
        searchPlaceholder: 'Поиск...',
        selectAllRows: 'Выбрать все',
        clearAll: 'Очистить',
        selectRowAriaLabel: 'Выбрать строку',
        selectAllAriaLabel: 'Выбрать все',
        expandRow: 'Развернуть строку',
        collapseRow: 'Свернуть строку',
        rowActions: 'Действия со строкой',
        actionsColumn: 'Действия',
        filterColumnAriaLabel: 'Фильтр по столбцу {column}',
        columnMenuAriaLabel: 'Меню столбца {column}',
        resizeColumnAriaLabel: 'Изменить ширину столбца {column} (двойной щелчок или двойное касание — автоподбор)',
        goToFirstPage: 'Перейти на первую страницу',
        goToPreviousPage: 'Перейти на предыдущую страницу',
        goToNextPage: 'Перейти на следующую страницу',
        goToLastPage: 'Перейти на последнюю страницу',
        expandSubRows: 'Развернуть вложенные строки',
        collapseSubRows: 'Свернуть вложенные строки',
        expandAllSubRows: 'Развернуть все вложенные строки',
        collapseAllSubRows: 'Свернуть все вложенные строки',
        expandAllRows: 'Развернуть все строки',
        collapseAllRows: 'Свернуть все строки',
        expandGroup: 'Развернуть группу',
        collapseGroup: 'Свернуть группу',
        advancedFilterButton: 'Фильтр',
        clearAdvancedFilter: 'Сбросить все фильтры',
    },
    pt: {
        code: 'pt',
        filterPlaceholder: 'Filtrar...',
        columnsLabel: 'Colunas',
        noResultsLabel: 'Nenhum resultado encontrado.',
        rowsPerPageLabel: 'Linhas por página',
        pageLabel: 'Página',
        ofLabel: 'de',
        sortAscending: 'Ordem crescente',
        sortDescending: 'Ordem decrescente',
        clearSort: 'Limpar ordenação',
        sortedAscendingAriaLabel: '{column}, em ordem crescente{priority}. Ative para ordenar em ordem decrescente.',
        sortedDescendingAriaLabel: '{column}, em ordem decrescente{priority}. Ative para remover a ordenação.',
        unsortedAriaLabel: '{column}, sem ordenação. Ative para ordenar em ordem crescente.',
        sortPriorityAriaPart: ', prioridade de ordenação {priority}',
        pinLeft: 'Fixar à esquerda',
        pinRight: 'Fixar à direita',
        unpin: 'Desfixar',
        hideColumn: 'Ocultar coluna',
        showAllColumns: 'Mostrar todas as colunas',
        toggleColumnAriaLabel: 'Alternar coluna {column}',
        toggleColumns: 'Alternar colunas',
        searchPlaceholder: 'Pesquisar...',
        selectAllRows: 'Selecionar tudo',
        clearAll: 'Limpar',
        selectRowAriaLabel: 'Selecionar linha',
        selectAllAriaLabel: 'Selecionar tudo',
        expandRow: 'Expandir linha',
        collapseRow: 'Recolher linha',
        rowActions: 'Ações da linha',
        actionsColumn: 'Ações',
        filterColumnAriaLabel: 'Filtrar {column}',
        columnMenuAriaLabel: 'Menu da coluna {column}',
        resizeColumnAriaLabel: 'Redimensionar a coluna {column} (clique duplo ou toque duplo para ajuste automático)',
        goToFirstPage: 'Ir para a primeira página',
        goToPreviousPage: 'Ir para a página anterior',
        goToNextPage: 'Ir para a próxima página',
        goToLastPage: 'Ir para a última página',
        expandSubRows: 'Expandir sublinhas',
        collapseSubRows: 'Recolher sublinhas',
        expandAllSubRows: 'Expandir todas as sublinhas',
        collapseAllSubRows: 'Recolher todas as sublinhas',
        expandAllRows: 'Expandir todas as linhas',
        collapseAllRows: 'Recolher todas as linhas',
        expandGroup: 'Expandir grupo',
        collapseGroup: 'Recolher grupo',
        advancedFilterButton: 'Filtrar',
        clearAdvancedFilter: 'Limpar todos os filtros',
    },
};
