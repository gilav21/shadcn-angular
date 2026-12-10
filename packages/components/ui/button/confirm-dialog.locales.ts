import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for the default strings of `<ui-confirm-dialog>`.
 */
export interface ConfirmDialogLocale extends LocaleMeta {
    /** Dialog heading. */
    title: string;
    /** Text under the heading. */
    description: string;
    /** The accept button. */
    confirm: string;
    /** The reject button. */
    cancel: string;
}

export const CONFIRM_DIALOG_LOCALES: Record<string, ConfirmDialogLocale> = {
    en: {
        code: 'en',
        title: 'Confirm',
        description: 'Are you sure?',
        confirm: 'Confirm',
        cancel: 'Cancel',
    },
    he: {
        code: 'he',
        rtl: true,
        title: 'אישור',
        description: 'להמשיך?',
        confirm: 'אישור',
        cancel: 'ביטול',
    },
    ar: {
        code: 'ar',
        rtl: true,
        title: 'تأكيد',
        description: 'هل أنت متأكد؟',
        confirm: 'تأكيد',
        cancel: 'إلغاء',
    },
    de: {
        code: 'de',
        title: 'Bestätigen',
        description: 'Sind Sie sicher?',
        confirm: 'Bestätigen',
        cancel: 'Abbrechen',
    },
    fr: {
        code: 'fr',
        title: 'Confirmer',
        description: 'Voulez-vous vraiment continuer ?',
        confirm: 'Confirmer',
        cancel: 'Annuler',
    },
    es: {
        code: 'es',
        title: 'Confirmar',
        description: '¿Seguro que quieres continuar?',
        confirm: 'Confirmar',
        cancel: 'Cancelar',
    },
    ja: {
        code: 'ja',
        title: '確認',
        description: 'よろしいですか？',
        confirm: '確認',
        cancel: 'キャンセル',
    },
    zh: {
        code: 'zh',
        title: '确认',
        description: '确定要继续吗？',
        confirm: '确认',
        cancel: '取消',
    },
    ru: {
        code: 'ru',
        title: 'Подтверждение',
        description: 'Вы уверены?',
        confirm: 'Подтвердить',
        cancel: 'Отмена',
    },
    pt: {
        code: 'pt',
        title: 'Confirmar',
        description: 'Tem certeza?',
        confirm: 'Confirmar',
        cancel: 'Cancelar',
    },
};
