import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for `<ui-carousel>` and its previous/next sub-components.
 * Strings are explicitly "Previous slide" / "Next slide" (vs generic
 * "Previous"/"Next") so screen-readers announce the context, not a bare
 * direction.
 */
export interface CarouselLocale extends LocaleMeta {
    previousSlide: string;
    nextSlide: string;
    /** `aria-roledescription` of the carousel region: what a screen reader calls the widget. */
    carousel: string;
    /** `aria-roledescription` of each slide. */
    slide: string;
}

export const CAROUSEL_LOCALES: Record<string, CarouselLocale> = {
    en: { code: 'en', previousSlide: 'Previous slide', nextSlide: 'Next slide', carousel: 'carousel', slide: 'slide' },
    he: { code: 'he', rtl: true, previousSlide: 'השקופית הקודמת', nextSlide: 'השקופית הבאה', carousel: 'קרוסלה', slide: 'שקופית' },
    ar: { code: 'ar', rtl: true, previousSlide: 'الشريحة السابقة', nextSlide: 'الشريحة التالية', carousel: 'عرض دوّار', slide: 'شريحة' },
    de: { code: 'de', previousSlide: 'Vorherige Folie', nextSlide: 'Nächste Folie', carousel: 'Karussell', slide: 'Folie' },
    fr: { code: 'fr', previousSlide: 'Diapositive précédente', nextSlide: 'Diapositive suivante', carousel: 'carrousel', slide: 'diapositive' },
    es: { code: 'es', previousSlide: 'Diapositiva anterior', nextSlide: 'Diapositiva siguiente', carousel: 'carrusel', slide: 'diapositiva' },
    ja: { code: 'ja', previousSlide: '前のスライド', nextSlide: '次のスライド', carousel: 'カルーセル', slide: 'スライド' },
    zh: { code: 'zh', previousSlide: '上一张幻灯片', nextSlide: '下一张幻灯片', carousel: '轮播', slide: '幻灯片' },
    ru: { code: 'ru', previousSlide: 'Предыдущий слайд', nextSlide: 'Следующий слайд', carousel: 'карусель', slide: 'слайд' },
    pt: { code: 'pt', previousSlide: 'Slide anterior', nextSlide: 'Próximo slide', carousel: 'carrossel', slide: 'slide' },
};
