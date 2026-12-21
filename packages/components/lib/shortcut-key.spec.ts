import { describe, expect, it } from 'vitest';
import { shortcutKey, type ShortcutKeyEvent } from './shortcut-key';

const press = (key: string, code: string, modifiers: Partial<ShortcutKeyEvent> = {}): ShortcutKeyEvent => ({
    key,
    code,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    ...modifiers,
});

describe('shortcutKey', () => {
    it.each([
        ['a Ctrl chord on a Cyrillic layout', press('и', 'KeyB', { ctrlKey: true }), 'b'],
        ['a Cmd chord on an Arabic key that types two letters', press('لا', 'KeyB', { metaKey: true }), 'b'],
        ['Caps Lock', press('C', 'KeyC', { ctrlKey: true }), 'c'],
        ['AZERTY, which keeps its own letter', press('a', 'KeyQ', { ctrlKey: true }), 'a'],
        ['plain typing on a Hebrew layout', press('ל', 'KeyK'), 'ל'],
        ['AltGr, which types a letter', press('ą', 'KeyA', { ctrlKey: true, altKey: true }), 'ą'],
        ['a named key', press('ArrowDown', 'ArrowDown', { ctrlKey: true }), 'arrowdown'],
    ])('reads %s', (...[, event, expected]) => {
        expect(shortcutKey(event)).toBe(expected);
    });
});
