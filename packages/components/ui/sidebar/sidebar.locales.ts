import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for `<ui-sidebar>`, `<ui-sidebar-trigger>` and
 * `<ui-sidebar-rail>`. The English defaults match the previously hardcoded
 * labels, so consumers who set no locale see no change.
 */
export interface SidebarLocale extends LocaleMeta {
    /** `aria-label` of the mobile backdrop that closes the open sidebar. */
    closeSidebar: string;
    /** Accessible name of `<ui-sidebar-trigger>`. */
    toggleSidebar: string;
    /** Accessible name and tooltip of `<ui-sidebar-rail>` while the sidebar is collapsed. */
    expandSidebar: string;
    /** Accessible name and tooltip of `<ui-sidebar-rail>` while the sidebar is expanded. */
    collapseSidebar: string;
}

export const SIDEBAR_LOCALES: Record<string, SidebarLocale> = {
    en: { code: 'en', closeSidebar: 'Close sidebar', toggleSidebar: 'Toggle sidebar', expandSidebar: 'Expand sidebar', collapseSidebar: 'Collapse sidebar' },
    he: { code: 'he', rtl: true, closeSidebar: 'סגור סרגל צד', toggleSidebar: 'הצג או הסתר סרגל צד', expandSidebar: 'הרחב סרגל צד', collapseSidebar: 'כווץ סרגל צד' },
    ar: { code: 'ar', rtl: true, closeSidebar: 'إغلاق الشريط الجانبي', toggleSidebar: 'إظهار الشريط الجانبي أو إخفاؤه', expandSidebar: 'توسيع الشريط الجانبي', collapseSidebar: 'طي الشريط الجانبي' },
    de: { code: 'de', closeSidebar: 'Seitenleiste schließen', toggleSidebar: 'Seitenleiste ein-/ausblenden', expandSidebar: 'Seitenleiste ausklappen', collapseSidebar: 'Seitenleiste einklappen' },
    fr: { code: 'fr', closeSidebar: 'Fermer la barre latérale', toggleSidebar: 'Afficher ou masquer la barre latérale', expandSidebar: 'Développer la barre latérale', collapseSidebar: 'Réduire la barre latérale' },
    es: { code: 'es', closeSidebar: 'Cerrar barra lateral', toggleSidebar: 'Mostrar u ocultar barra lateral', expandSidebar: 'Expandir barra lateral', collapseSidebar: 'Contraer barra lateral' },
    ja: { code: 'ja', closeSidebar: 'サイドバーを閉じる', toggleSidebar: 'サイドバーの表示を切り替え', expandSidebar: 'サイドバーを展開', collapseSidebar: 'サイドバーを折りたたむ' },
    zh: { code: 'zh', closeSidebar: '关闭侧边栏', toggleSidebar: '显示或隐藏侧边栏', expandSidebar: '展开侧边栏', collapseSidebar: '收起侧边栏' },
    ru: { code: 'ru', closeSidebar: 'Закрыть боковую панель', toggleSidebar: 'Показать или скрыть боковую панель', expandSidebar: 'Развернуть боковую панель', collapseSidebar: 'Свернуть боковую панель' },
    pt: { code: 'pt', closeSidebar: 'Fechar barra lateral', toggleSidebar: 'Mostrar ou ocultar barra lateral', expandSidebar: 'Expandir barra lateral', collapseSidebar: 'Recolher barra lateral' },
};
