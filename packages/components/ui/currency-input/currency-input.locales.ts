import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for `<ui-currency-input>`, picked by the language of its
 * `locale` tag (`he-IL` reads `he`). The English default matches the previously
 * hardcoded label, so consumers who set no locale see no change.
 */
export interface CurrencyInputLocale extends LocaleMeta {
    /** Accessible name of the field when the consumer sets no `ariaLabel`. */
    amount: string;
}

export const CURRENCY_INPUT_LOCALES: Record<string, CurrencyInputLocale> = {
    en: { code: 'en', amount: 'Amount' },
    he: { code: 'he', rtl: true, amount: 'סכום' },
    ar: { code: 'ar', rtl: true, amount: 'المبلغ' },
    de: { code: 'de', amount: 'Betrag' },
    fr: { code: 'fr', amount: 'Montant' },
    es: { code: 'es', amount: 'Importe' },
    ja: { code: 'ja', amount: '金額' },
    zh: { code: 'zh', amount: '金额' },
    ru: { code: 'ru', amount: 'Сумма' },
    pt: { code: 'pt', amount: 'Valor' },
};
