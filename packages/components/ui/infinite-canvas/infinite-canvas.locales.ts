import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for `<ui-infinite-canvas>`. The English default matches
 * the previously hardcoded strings, so consumers who set no locale see no
 * change.
 */
export interface InfiniteCanvasLocale extends LocaleMeta {
    /** Accessible name of the canvas region when the consumer sets no `ariaLabel`. */
    canvas: string;
    /** `aria-roledescription` of the canvas region: what a screen reader calls the widget. */
    roleDescription: string;
}

export const INFINITE_CANVAS_LOCALES: Record<string, InfiniteCanvasLocale> = {
    en: { code: 'en', canvas: 'Canvas', roleDescription: 'pannable and zoomable canvas' },
    he: { code: 'he', rtl: true, canvas: 'קנבס', roleDescription: 'קנבס עם הזזה וזום' },
    ar: { code: 'ar', rtl: true, canvas: 'لوحة الرسم', roleDescription: 'لوحة رسم قابلة للتحريك والتكبير' },
    de: { code: 'de', canvas: 'Arbeitsfläche', roleDescription: 'verschieb- und zoombare Arbeitsfläche' },
    fr: { code: 'fr', canvas: 'Canevas', roleDescription: 'canevas déplaçable et zoomable' },
    es: { code: 'es', canvas: 'Lienzo', roleDescription: 'lienzo desplazable y ampliable' },
    ja: { code: 'ja', canvas: 'キャンバス', roleDescription: 'パンとズームができるキャンバス' },
    zh: { code: 'zh', canvas: '画布', roleDescription: '可平移和缩放的画布' },
    ru: { code: 'ru', canvas: 'Холст', roleDescription: 'холст с прокруткой и масштабированием' },
    pt: { code: 'pt', canvas: 'Tela', roleDescription: 'tela com deslocamento e zoom' },
};
