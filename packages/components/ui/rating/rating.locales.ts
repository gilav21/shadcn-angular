import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for `<ui-rating>`.
 *
 * - `rating` is the default `aria-label` on the rating group when the
 *   consumer doesn't pass an explicit `ariaLabel` input.
 * - `rateAriaLabel` is the per-star `aria-label`, interpolated with the
 *   star's 1-based position and the max. Default English template:
 *   `'Rate {n} out of {total}'`.
 * - `valueLabel` is the accessible name of a display-only (`readonly`) rating,
 *   interpolated with the value and the max. Default English template:
 *   `'{value} out of {total}'`.
 */
export interface RatingLocale extends LocaleMeta {
    rating: string;
    rateAriaLabel: string;
    valueLabel: string;
}

export const RATING_LOCALES: Record<string, RatingLocale> = {
    en: { code: 'en', rating: 'Rating', rateAriaLabel: 'Rate {n} out of {total}', valueLabel: '{value} out of {total}' },
    he: { code: 'he', rtl: true, rating: 'דירוג', rateAriaLabel: 'דרג {n} מתוך {total}', valueLabel: '{value} מתוך {total}' },
    ar: { code: 'ar', rtl: true, rating: 'التقييم', rateAriaLabel: 'قيّم {n} من {total}', valueLabel: '{value} من {total}' },
    de: { code: 'de', rating: 'Bewertung', rateAriaLabel: 'Bewerten mit {n} von {total}', valueLabel: '{value} von {total}' },
    fr: { code: 'fr', rating: 'Évaluation', rateAriaLabel: 'Évaluer {n} sur {total}', valueLabel: '{value} sur {total}' },
    es: { code: 'es', rating: 'Calificación', rateAriaLabel: 'Calificar {n} de {total}', valueLabel: '{value} de {total}' },
    ja: { code: 'ja', rating: '評価', rateAriaLabel: '{total} 段階中 {n} で評価', valueLabel: '{total} 段階中 {value}' },
    zh: { code: 'zh', rating: '评分', rateAriaLabel: '{total} 中评 {n} 分', valueLabel: '{total} 分中的 {value} 分' },
    ru: { code: 'ru', rating: 'Рейтинг', rateAriaLabel: 'Оценить {n} из {total}', valueLabel: '{value} из {total}' },
    pt: { code: 'pt', rating: 'Avaliação', rateAriaLabel: 'Avaliar {n} de {total}', valueLabel: '{value} de {total}' },
};
