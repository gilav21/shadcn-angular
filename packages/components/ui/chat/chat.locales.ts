import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for `<ui-chat-input>`. The English default matches the
 * previously hardcoded label, so consumers who set no locale see no change.
 */
export interface ChatLocale extends LocaleMeta {
    /** `aria-label` of the icon-only send button. */
    sendMessage: string;
}

export const CHAT_LOCALES: Record<string, ChatLocale> = {
    en: { code: 'en', sendMessage: 'Send message' },
    he: { code: 'he', rtl: true, sendMessage: 'שלח הודעה' },
    ar: { code: 'ar', rtl: true, sendMessage: 'إرسال الرسالة' },
    de: { code: 'de', sendMessage: 'Nachricht senden' },
    fr: { code: 'fr', sendMessage: 'Envoyer le message' },
    es: { code: 'es', sendMessage: 'Enviar mensaje' },
    ja: { code: 'ja', sendMessage: 'メッセージを送信' },
    zh: { code: 'zh', sendMessage: '发送消息' },
    ru: { code: 'ru', sendMessage: 'Отправить сообщение' },
    pt: { code: 'pt', sendMessage: 'Enviar mensagem' },
};
