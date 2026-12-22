import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { ShortcutBindingService } from './shortcut-binding.service';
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
        ['BÉPO, which keeps its own accented letter', press('à', 'KeyZ', { ctrlKey: true }), 'à'],
        ['the Turkish dotless i', press('ı', 'KeyI', { ctrlKey: true }), 'i'],
        ['plain typing on a Hebrew layout', press('ל', 'KeyK'), 'ל'],
        ['AltGr, which types a letter', press('ą', 'KeyA', { ctrlKey: true, altKey: true }), 'ą'],
        ['a named key', press('ArrowDown', 'ArrowDown', { ctrlKey: true }), 'arrowdown'],
    ])('reads %s, as the shortcut service does', (...[, event, expected]) => {
        expect(shortcutKey(event)).toBe(expected);
        // The service carries its own copy of the rule.
        const captured = TestBed.inject(ShortcutBindingService).shortcutFromEvent(event as KeyboardEvent);
        expect(captured?.split('+').at(-1)).toBe(expected);
    });

    it('reads a keydown with no key, as autofill sends, as no key', () => {
        const autofill = press(undefined as unknown as string, '', { ctrlKey: true });
        expect(shortcutKey(autofill)).toBe('');
    });
});
