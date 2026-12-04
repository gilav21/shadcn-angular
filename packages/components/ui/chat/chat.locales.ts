import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for `<ui-chat-input>`. The English default matches the
 * previously hardcoded label, so consumers who set no locale see no change.
 */
export interface ChatLocale extends LocaleMeta {
    /** `aria-label` of the icon-only send button. */
    sendMessage: string;
    /** Default placeholder of the message textarea, which is also its accessible name. */
    typeMessage: string;
}

export const CHAT_LOCALES: Record<string, ChatLocale> = {
    en: { code: 'en', sendMessage: 'Send message', typeMessage: 'Type a message...' },
    he: { code: 'he', rtl: true, sendMessage: 'שלח הודעה', typeMessage: 'הקלד הודעה...' },
    ar: { code: 'ar', rtl: true, sendMessage: 'إرسال الرسالة', typeMessage: 'اكتب رسالة...' },
    de: { code: 'de', sendMessage: 'Nachricht senden', typeMessage: 'Nachricht eingeben...' },
    fr: { code: 'fr', sendMessage: 'Envoyer le message', typeMessage: 'Saisissez un message...' },
    es: { code: 'es', sendMessage: 'Enviar mensaje', typeMessage: 'Escribe un mensaje...' },
    ja: { code: 'ja', sendMessage: 'メッセージを送信', typeMessage: 'メッセージを入力...' },
    zh: { code: 'zh', sendMessage: '发送消息', typeMessage: '输入消息...' },
    ru: { code: 'ru', sendMessage: 'Отправить сообщение', typeMessage: 'Введите сообщение...' },
    pt: { code: 'pt', sendMessage: 'Enviar mensagem', typeMessage: 'Digite uma mensagem...' },
};
