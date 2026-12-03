import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for `<ui-sidebar>` and `<ui-sidebar-trigger>`. The English
 * defaults match the previously hardcoded labels, so consumers who set no
 * locale see no change.
 */
export interface SidebarLocale extends LocaleMeta {
    /** `aria-label` of the mobile backdrop that closes the open sidebar. */
    closeSidebar: string;
    /** Accessible name of `<ui-sidebar-trigger>`. */
    toggleSidebar: string;
}

export const SIDEBAR_LOCALES: Record<string, SidebarLocale> = {
    en: { code: 'en', closeSidebar: 'Close sidebar', toggleSidebar: 'Toggle sidebar' },
    he: { code: 'he', rtl: true, closeSidebar: 'סגור סרגל צד', toggleSidebar: 'הצג או הסתר סרגל צד' },
    ar: { code: 'ar', rtl: true, closeSidebar: 'إغلاق الشريط الجانبي', toggleSidebar: 'إظهار الشريط الجانبي أو إخفاؤه' },
    de: { code: 'de', closeSidebar: 'Seitenleiste schließen', toggleSidebar: 'Seitenleiste ein-/ausblenden' },
    fr: { code: 'fr', closeSidebar: 'Fermer la barre latérale', toggleSidebar: 'Afficher ou masquer la barre latérale' },
    es: { code: 'es', closeSidebar: 'Cerrar barra lateral', toggleSidebar: 'Mostrar u ocultar barra lateral' },
    ja: { code: 'ja', closeSidebar: 'サイドバーを閉じる', toggleSidebar: 'サイドバーの表示を切り替え' },
    zh: { code: 'zh', closeSidebar: '关闭侧边栏', toggleSidebar: '显示或隐藏侧边栏' },
    ru: { code: 'ru', closeSidebar: 'Закрыть боковую панель', toggleSidebar: 'Показать или скрыть боковую панель' },
    pt: { code: 'pt', closeSidebar: 'Fechar barra lateral', toggleSidebar: 'Mostrar ou ocultar barra lateral' },
};
