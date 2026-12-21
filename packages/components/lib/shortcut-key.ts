/** What {@link shortcutKey} reads off a `KeyboardEvent`. */
export type ShortcutKeyEvent = Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey'>;

/**
 * The key a press stands for in a shortcut, lower-cased.
 *
 * On a Hebrew, Arabic, Cyrillic or Greek layout `event.key` is that script's letter, so Ctrl+K never
 * reads as `k`. A Ctrl/Cmd chord there means the Latin letter printed on the pressed key, which is how
 * the browser's own shortcuts behave. A layout that types ASCII keeps its own letters (AZERTY, Dvorak),
 * and AltGr (Ctrl+Alt) is typing, not a chord.
 */
export function shortcutKey(event: ShortcutKeyEvent): string {
    // Chrome's autofill dispatches a `keydown` with no `key`.
    const key = (event.key || '').toLowerCase();
    const isChord = (event.ctrlKey || event.metaKey) && !event.altKey;
    if (!isChord || !/[^ -~]/.test(key)) return key;
    const letter = /^Key([A-Z])$/.exec(event.code ?? '');
    return letter ? letter[1].toLowerCase() : key;
}
