import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for `<ui-chart-brush>`. The English defaults match the
 * previously hardcoded strings, so consumers who set no locale see no change.
 */
export interface ChartBrushLocale extends LocaleMeta {
    /** Visible text of the reset button shown while a range is selected. */
    reset: string;
    /** `aria-label` of the reset button. */
    resetZoom: string;
    /** `aria-label` of the brush `<svg>` group. */
    zoomBrush: string;
}

export const CHART_BRUSH_LOCALES: Record<string, ChartBrushLocale> = {
    en: { code: 'en', reset: 'Reset', resetZoom: 'Reset zoom', zoomBrush: 'Zoom brush' },
    he: { code: 'he', rtl: true, reset: 'איפוס', resetZoom: 'איפוס זום', zoomBrush: 'בורר טווח זום' },
    ar: { code: 'ar', rtl: true, reset: 'إعادة تعيين', resetZoom: 'إعادة تعيين التكبير', zoomBrush: 'محدد نطاق التكبير' },
    de: { code: 'de', reset: 'Zurücksetzen', resetZoom: 'Zoom zurücksetzen', zoomBrush: 'Zoom-Bereichsauswahl' },
    fr: { code: 'fr', reset: 'Réinitialiser', resetZoom: 'Réinitialiser le zoom', zoomBrush: 'Sélecteur de plage de zoom' },
    es: { code: 'es', reset: 'Restablecer', resetZoom: 'Restablecer zoom', zoomBrush: 'Selector de rango de zoom' },
    ja: { code: 'ja', reset: 'リセット', resetZoom: 'ズームをリセット', zoomBrush: 'ズーム範囲の選択' },
    zh: { code: 'zh', reset: '重置', resetZoom: '重置缩放', zoomBrush: '缩放范围选择器' },
    ru: { code: 'ru', reset: 'Сбросить', resetZoom: 'Сбросить масштаб', zoomBrush: 'Выбор области масштаба' },
    pt: { code: 'pt', reset: 'Redefinir', resetZoom: 'Redefinir zoom', zoomBrush: 'Seletor de intervalo de zoom' },
};
