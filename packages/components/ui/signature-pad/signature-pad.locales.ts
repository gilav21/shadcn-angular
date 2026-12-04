import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for `<ui-signature-pad>`. The English defaults match the
 * previously hardcoded labels, so consumers who set no locale see no change.
 */
export interface SignaturePadLocale extends LocaleMeta {
    /** Accessible name of the drawing surface when the consumer sets no `ariaLabel`. */
    signature: string;
    /** Text of the clear button when the consumer sets no `clearLabel`. */
    clear: string;
    /** Text of the undo button when the consumer sets no `undoLabel`. */
    undo: string;
}

export const SIGNATURE_PAD_LOCALES: Record<string, SignaturePadLocale> = {
    en: { code: 'en', signature: 'Signature', clear: 'Clear', undo: 'Undo' },
    he: { code: 'he', rtl: true, signature: 'חתימה', clear: 'נקה', undo: 'בטל' },
    ar: { code: 'ar', rtl: true, signature: 'التوقيع', clear: 'مسح', undo: 'تراجع' },
    de: { code: 'de', signature: 'Unterschrift', clear: 'Löschen', undo: 'Rückgängig' },
    fr: { code: 'fr', signature: 'Signature', clear: 'Effacer', undo: 'Annuler' },
    es: { code: 'es', signature: 'Firma', clear: 'Borrar', undo: 'Deshacer' },
    ja: { code: 'ja', signature: '署名', clear: 'クリア', undo: '元に戻す' },
    zh: { code: 'zh', signature: '签名', clear: '清除', undo: '撤销' },
    ru: { code: 'ru', signature: 'Подпись', clear: 'Очистить', undo: 'Отменить' },
    pt: { code: 'pt', signature: 'Assinatura', clear: 'Limpar', undo: 'Desfazer' },
};
