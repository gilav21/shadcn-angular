import type { LocaleMeta } from '../../lib/i18n';

/**
 * Locale dictionary for `<ui-chat-input>` and `<ui-chat-list>`.
 */
export interface ChatLocale extends LocaleMeta {
    /** `aria-label` of the icon-only send button. */
    sendMessage: string;
    /** Default placeholder of the message textarea, which is also its accessible name. */
    typeMessage: string;
    /** `aria-label` of the list's button that returns to the newest message. */
    jumpToLatest: string;
}

export const CHAT_LOCALES: Record<string, ChatLocale> = {
    en: { code: 'en', sendMessage: 'Send message', typeMessage: 'Type a message...', jumpToLatest: 'Jump to latest message' },
    he: { code: 'he', rtl: true, sendMessage: 'שלח הודעה', typeMessage: 'הקלד הודעה...', jumpToLatest: 'מעבר להודעה האחרונה' },
    ar: { code: 'ar', rtl: true, sendMessage: 'إرسال الرسالة', typeMessage: 'اكتب رسالة...', jumpToLatest: 'الانتقال إلى أحدث رسالة' },
    de: { code: 'de', sendMessage: 'Nachricht senden', typeMessage: 'Nachricht eingeben...', jumpToLatest: 'Zur neuesten Nachricht' },
    fr: { code: 'fr', sendMessage: 'Envoyer le message', typeMessage: 'Saisissez un message...', jumpToLatest: 'Aller au dernier message' },
    es: { code: 'es', sendMessage: 'Enviar mensaje', typeMessage: 'Escribe un mensaje...', jumpToLatest: 'Ir al último mensaje' },
    ja: { code: 'ja', sendMessage: 'メッセージを送信', typeMessage: 'メッセージを入力...', jumpToLatest: '最新のメッセージへ移動' },
    zh: { code: 'zh', sendMessage: '发送消息', typeMessage: '输入消息...', jumpToLatest: '跳到最新消息' },
    ru: { code: 'ru', sendMessage: 'Отправить сообщение', typeMessage: 'Введите сообщение...', jumpToLatest: 'К последнему сообщению' },
    pt: { code: 'pt', sendMessage: 'Enviar mensagem', typeMessage: 'Digite uma mensagem...', jumpToLatest: 'Ir para a mensagem mais recente' },
};
