import type { LocaleMeta } from '../../lib/i18n';

/**
 * Localized announcement strings emitted by `<ui-sortable>` via the
 * aria-live helper.
 *
 * Functions (not raw strings) because every message interpolates a
 * label, position, total, or reason. Plug into the shared `LocaleMeta`
 * base so the same `createLocaleSelector` / `provideUiLocale` plumbing
 * that the rest of the library uses also wires the sortable.
 */
export interface SortableLocale extends LocaleMeta {
    /** Lifted via keyboard or grab. */
    pickedUp: (label: string, position: number, total: number) => string;
    /** Moved within the same list. */
    moved: (position: number, total: number) => string;
    /** Moved across to a peer in the same group. */
    movedToList: (listLabel: string, position: number, total: number) => string;
    /** Drop committed (final landing). */
    dropped: (position: number) => string;
    /** Drop rejected by accepts(). */
    rejected: (reason: string | null) => string;
    /** Keyboard drag cancelled (Escape) or mid-drag interruption. */
    cancelled: string;
    /** `aria-roledescription` of each item: what a screen reader calls it. */
    itemRoleDescription: string;
    /** Spoken name of an item when `ariaItemLabel` is not set: `item 3`. */
    item: (position: number) => string;
}

export const SORTABLE_LOCALES: Record<string, SortableLocale> = {
    en: {
        code: 'en',
        pickedUp: (label, n, total) => `${label} picked up. Position ${n} of ${total}.`,
        moved: (n, total) => `Moved to position ${n} of ${total}.`,
        movedToList: (listLabel, n, total) => `Moved to ${listLabel}, position ${n} of ${total}.`,
        dropped: (n) => `Dropped at position ${n}.`,
        rejected: (reason) => (reason ? `Cannot drop here. ${reason}.` : 'Cannot drop here.'),
        cancelled: 'Reorder cancelled.',
        itemRoleDescription: 'sortable',
        item: (n) => `item ${n}`,
    },
    he: {
        code: 'he',
        rtl: true,
        pickedUp: (label, n, total) => `${label} הורם. מיקום ${n} מתוך ${total}.`,
        moved: (n, total) => `הועבר למיקום ${n} מתוך ${total}.`,
        movedToList: (listLabel, n, total) => `הועבר ל${listLabel}, מיקום ${n} מתוך ${total}.`,
        dropped: (n) => `שוחרר במיקום ${n}.`,
        rejected: (reason) => (reason ? `לא ניתן לשחרר כאן. ${reason}.` : 'לא ניתן לשחרר כאן.'),
        cancelled: 'הסידור בוטל.',
        itemRoleDescription: 'ניתן לסידור',
        item: (n) => `פריט ${n}`,
    },
    ar: {
        code: 'ar',
        rtl: true,
        pickedUp: (label, n, total) => `${label} تم رفعه. الموضع ${n} من ${total}.`,
        moved: (n, total) => `تم النقل إلى الموضع ${n} من ${total}.`,
        movedToList: (listLabel, n, total) => `تم النقل إلى ${listLabel}، الموضع ${n} من ${total}.`,
        dropped: (n) => `تم الإسقاط في الموضع ${n}.`,
        rejected: (reason) => (reason ? `لا يمكن الإسقاط هنا. ${reason}.` : 'لا يمكن الإسقاط هنا.'),
        cancelled: 'تم إلغاء إعادة الترتيب.',
        itemRoleDescription: 'قابل للترتيب',
        item: (n) => `العنصر ${n}`,
    },
    de: {
        code: 'de',
        pickedUp: (label, n, total) => `${label} aufgenommen. Position ${n} von ${total}.`,
        moved: (n, total) => `Auf Position ${n} von ${total} verschoben.`,
        movedToList: (listLabel, n, total) => `Nach ${listLabel}, Position ${n} von ${total} verschoben.`,
        dropped: (n) => `An Position ${n} abgelegt.`,
        rejected: (reason) => (reason ? `Hier kann nicht abgelegt werden. ${reason}.` : 'Hier kann nicht abgelegt werden.'),
        cancelled: 'Sortierung abgebrochen.',
        itemRoleDescription: 'sortierbar',
        item: (n) => `Element ${n}`,
    },
    fr: {
        code: 'fr',
        pickedUp: (label, n, total) => `${label} pris. Position ${n} sur ${total}.`,
        moved: (n, total) => `Déplacé à la position ${n} sur ${total}.`,
        movedToList: (listLabel, n, total) => `Déplacé vers ${listLabel}, position ${n} sur ${total}.`,
        dropped: (n) => `Déposé à la position ${n}.`,
        rejected: (reason) => (reason ? `Dépôt impossible ici. ${reason}.` : 'Dépôt impossible ici.'),
        cancelled: 'Réorganisation annulée.',
        itemRoleDescription: 'triable',
        item: (n) => `élément ${n}`,
    },
    es: {
        code: 'es',
        pickedUp: (label, n, total) => `${label} levantado. Posición ${n} de ${total}.`,
        moved: (n, total) => `Movido a la posición ${n} de ${total}.`,
        movedToList: (listLabel, n, total) => `Movido a ${listLabel}, posición ${n} de ${total}.`,
        dropped: (n) => `Soltado en la posición ${n}.`,
        rejected: (reason) => (reason ? `No se puede soltar aquí. ${reason}.` : 'No se puede soltar aquí.'),
        cancelled: 'Reordenamiento cancelado.',
        itemRoleDescription: 'ordenable',
        item: (n) => `elemento ${n}`,
    },
    ja: {
        code: 'ja',
        pickedUp: (label, n, total) => `${label} を持ち上げました。${total} 中 ${n} 番目の位置。`,
        moved: (n, total) => `${total} 中 ${n} 番目の位置に移動しました。`,
        movedToList: (listLabel, n, total) => `${listLabel} の ${total} 中 ${n} 番目の位置に移動しました。`,
        dropped: (n) => `${n} 番目の位置でドロップしました。`,
        rejected: (reason) => (reason ? `ここにはドロップできません。${reason}。` : 'ここにはドロップできません。'),
        cancelled: '並べ替えはキャンセルされました。',
        itemRoleDescription: '並べ替え可能',
        item: (n) => `項目 ${n}`,
    },
    zh: {
        code: 'zh',
        pickedUp: (label, n, total) => `已拿起 ${label}。位置 ${n}，共 ${total}。`,
        moved: (n, total) => `已移至位置 ${n}，共 ${total}。`,
        movedToList: (listLabel, n, total) => `已移至 ${listLabel}，位置 ${n}，共 ${total}。`,
        dropped: (n) => `已放置在位置 ${n}。`,
        rejected: (reason) => (reason ? `无法放置在此处。${reason}。` : '无法放置在此处。'),
        cancelled: '已取消重新排序。',
        itemRoleDescription: '可排序',
        item: (n) => `项目 ${n}`,
    },
    ru: {
        code: 'ru',
        pickedUp: (label, n, total) => `${label} поднят. Позиция ${n} из ${total}.`,
        moved: (n, total) => `Перемещено на позицию ${n} из ${total}.`,
        movedToList: (listLabel, n, total) => `Перемещено в ${listLabel}, позиция ${n} из ${total}.`,
        dropped: (n) => `Отпущено на позиции ${n}.`,
        rejected: (reason) => (reason ? `Сюда нельзя переместить. ${reason}.` : 'Сюда нельзя переместить.'),
        cancelled: 'Изменение порядка отменено.',
        itemRoleDescription: 'сортируемый',
        item: (n) => `элемент ${n}`,
    },
    pt: {
        code: 'pt',
        pickedUp: (label, n, total) => `${label} selecionado. Posição ${n} de ${total}.`,
        moved: (n, total) => `Movido para a posição ${n} de ${total}.`,
        movedToList: (listLabel, n, total) => `Movido para ${listLabel}, posição ${n} de ${total}.`,
        dropped: (n) => `Solto na posição ${n}.`,
        rejected: (reason) => (reason ? `Não é possível soltar aqui. ${reason}.` : 'Não é possível soltar aqui.'),
        cancelled: 'Reordenação cancelada.',
        itemRoleDescription: 'ordenável',
        item: (n) => `item ${n}`,
    },
};
