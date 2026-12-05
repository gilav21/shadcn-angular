import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for `<ui-bar-chart-drilldown>`'s text and accessible names. The English default
 * matches the previously hardcoded label, so consumers who set no locale see no
 * change.
 */
export interface BarChartDrilldownLocale extends LocaleMeta {
    /**
     * Name of the top level before the summary in the accessible name, when the
     * consumer sets no `title`. Not shown: the breadcrumb appears only while
     * drilled down.
     */
    overview: string;
    /**
     * The chart's accessible name for `count` data points, after the name of the
     * level shown. A function so each language can pluralize.
     */
    summary: (count: number) => string;
    /** `aria-label` of a mark that opens a child level. Interpolates `{label}`, the mark's own name. */
    drillableLabel: string;
    /** Tooltip hint on a mark that opens a child level. */
    clickToDrillDown: string;
    /** The breadcrumb's back button, unless `backButtonText` is set. */
    back: string;
}

export const BAR_CHART_DRILLDOWN_LOCALES: Record<string, BarChartDrilldownLocale> = {
    en: {
        code: 'en',
        overview: 'Overview',
        summary: (n) => `Column chart with drilldown with ${n} data point${n === 1 ? '' : 's'}.`,
        drillableLabel: '{label}. Press Enter to drill down.',
        clickToDrillDown: 'Click to drill down',
        back: 'Back',
    },
    he: {
        code: 'he',
        rtl: true,
        overview: 'סקירה כללית',
        summary: (n) => `תרשים טורים עם ירידה לפרטים, מספר נקודות נתונים: ${n}.`,
        drillableLabel: '{label}. לחצו על Enter להצגת פירוט.',
        clickToDrillDown: 'לחצו להצגת פירוט',
        back: 'חזרה',
    },
    ar: {
        code: 'ar',
        rtl: true,
        overview: 'نظرة عامة',
        summary: (n) => `مخطط أعمدة قابل للتعمق، عدد نقاط البيانات: ${n}.`,
        drillableLabel: '{label}. اضغط على Enter لعرض التفاصيل.',
        clickToDrillDown: 'انقر لعرض التفاصيل',
        back: 'رجوع',
    },
    de: {
        code: 'de',
        overview: 'Übersicht',
        summary: (n) => `Drilldown-Säulendiagramm mit ${n} Datenpunkt${n === 1 ? '' : 'en'}.`,
        drillableLabel: '{label}. Eingabetaste drücken für Details.',
        clickToDrillDown: 'Klicken für Details',
        back: 'Zurück',
    },
    fr: {
        code: 'fr',
        overview: 'Vue d’ensemble',
        summary: (n) => `Graphique à colonnes détaillable avec ${n} point${n > 1 ? 's' : ''} de données.`,
        drillableLabel: '{label}. Appuyez sur Entrée pour afficher le détail.',
        clickToDrillDown: 'Cliquer pour afficher le détail',
        back: 'Retour',
    },
    es: {
        code: 'es',
        overview: 'Resumen',
        summary: (n) => `Gráfico de columnas desglosable con ${n} punto${n === 1 ? '' : 's'} de datos.`,
        drillableLabel: '{label}. Pulsa Intro para ver el detalle.',
        clickToDrillDown: 'Haz clic para ver el detalle',
        back: 'Volver',
    },
    ja: {
        code: 'ja',
        overview: '概要',
        summary: (n) => `ドリルダウン縦棒グラフ、データポイント ${n} 件。`,
        drillableLabel: '{label}。Enter キーで詳細を表示します。',
        clickToDrillDown: 'クリックして詳細を表示',
        back: '戻る',
    },
    zh: {
        code: 'zh',
        overview: '概览',
        summary: (n) => `可下钻柱状图，共 ${n} 个数据点。`,
        drillableLabel: '{label}。按 Enter 查看明细。',
        clickToDrillDown: '点击查看明细',
        back: '返回',
    },
    ru: {
        code: 'ru',
        overview: 'Обзор',
        summary: (n) => `Столбчатая диаграмма с детализацией, точек данных: ${n}.`,
        drillableLabel: '{label}. Нажмите Enter, чтобы увидеть детали.',
        clickToDrillDown: 'Нажмите, чтобы увидеть детали',
        back: 'Назад',
    },
    pt: {
        code: 'pt',
        overview: 'Visão geral',
        summary: (n) => `Gráfico de colunas detalhável com ${n} ponto${n === 1 ? '' : 's'} de dados.`,
        drillableLabel: '{label}. Pressione Enter para detalhar.',
        clickToDrillDown: 'Clique para detalhar',
        back: 'Voltar',
    },
};
