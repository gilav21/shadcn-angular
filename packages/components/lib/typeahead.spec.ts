import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { jumpIndex, Typeahead } from './typeahead';

const COUNTRIES = ['Argentina', 'Nepal', 'Netherlands', 'New Zealand', 'Nigeria', 'Norway', 'Peru'];

function key(value: string, init: KeyboardEventInit = {}): KeyboardEvent {
    return new KeyboardEvent('keydown', { key: value, ...init });
}

/** A keydown as the list sees it when it bubbles up from `source`, so `event.target` is set. */
function keyFrom(source: HTMLElement, value: string): KeyboardEvent {
    const event = key(value, { bubbles: true });
    source.dispatchEvent(event);
    return event;
}

describe('Typeahead', () => {
    let typeahead: Typeahead;
    const all = (): boolean => true;

    /** Types the keys one after another, moving `current` to each match as a list would. */
    function type(
        keys: string,
        start = -1,
        isEnabled: (index: number) => boolean = all,
        labels: readonly string[] = COUNTRIES,
    ): (number | null)[] {
        let current = start;
        return [...keys].map(ch => {
            const target = typeahead.handle(key(ch), labels, current, isEnabled);
            if (target !== null && target >= 0) current = target;
            return target;
        });
    }

    beforeEach(() => {
        vi.useFakeTimers();
        typeahead = new Typeahead();
    });
    afterEach(() => { vi.useRealTimers(); });

    it('narrows to the longest prefix typed, spaces included, without leaving the row that still matches', () => {
        expect(type('new z')).toEqual([1, 1, 3, 3, 3]);
    });

    it('steps through the rows sharing a letter when it is repeated, and wraps', () => {
        expect(type('nnnnnn')).toEqual([1, 2, 3, 4, 5, 1]);
    });

    it('starts over after a pause, and finds nothing for a prefix no row has', () => {
        expect(type('no')).toEqual([1, 5]);

        vi.advanceTimersByTime(800);
        type('n');
        vi.advanceTimersByTime(800);
        // Without the pause this would extend "n" to "no" and land on Norway.
        expect(type('o', 1)).toEqual([-1]);
        expect(type('xq', 1)).toEqual([-1, -1]);
    });

    it('lets a prefix the rows really start with beat the repeated-letter cycle', () => {
        const times = ['00:00', '00:15', '01:00'];

        expect(type('00', -1, all, times)).toEqual([0, 0]);
        expect(type('0', 0, all, times)).toEqual([1]);
    });

    it('types a letter that needs AltGr, which Windows reports as Ctrl+Alt', () => {
        const labels = ['Austria', 'Łotwa', 'Polska'];
        const altGr = key('ł', { ctrlKey: true, altKey: true, modifierAltGraph: true });

        expect(typeahead.handle(altGr, labels, -1, all)).toBe(1);
    });

    it('types a character Option produces on a Mac, but treats Alt on a plain letter as a shortcut', () => {
        const labels = ['Alicante', 'Åland'];

        expect(typeahead.handle(key('å', { altKey: true }), labels, -1, all)).toBe(1);
        expect(typeahead.handle(key('a', { altKey: true }), labels, -1, all)).toBeNull();
    });

    it('steps on from the current row for a character outside the BMP, like any single character', () => {
        const labels = ['𝒜lpha', '𝒜eta'];

        expect(typeahead.handle(key('𝒜'), labels, 0, all)).toBe(1);
    });

    it('skips a disabled row, matching is case-insensitive', () => {
        expect(type('NE', -1, i => i !== 1)).toEqual([2, 2]);
    });

    it('leaves Space to the caller until a search is under way', () => {
        expect(typeahead.handle(key(' '), COUNTRIES, -1, all)).toBeNull();
        expect(typeahead.active).toBe(false);

        type('n');
        expect(typeahead.active).toBe(true);
        expect(typeahead.handle(key(' '), COUNTRIES, 1, all)).toBe(-1);

        vi.advanceTimersByTime(800);
        expect(typeahead.active).toBe(false);
        expect(typeahead.handle(key(' '), COUNTRIES, 1, all)).toBeNull();
    });

    it.each<[string, KeyboardEventInit]>([
        ['ArrowDown', {}],
        ['Enter', {}],
        ['Tab', {}],
        ['n', { ctrlKey: true }],
        ['n', { metaKey: true }],
        ['n', { altKey: true }],
        ['n', { isComposing: true }],
        ['n', { keyCode: 229 }],
    ])('does not treat %s %o as typing', (value, init) => {
        expect(typeahead.handle(key(value, init), COUNTRIES, -1, all)).toBeNull();
    });

    it('finds nothing in an empty list', () => {
        expect(typeahead.handle(key('a'), [], -1, all)).toBe(-1);
    });

    it('ends the search on a navigation key, so a Space after it is not more text, but not on Shift', () => {
        expect(type('n')).toEqual([1]);
        expect(typeahead.handle(key('Shift'), COUNTRIES, 1, all)).toBeNull();
        // Still searching: Space is more text ("n " matches no row), not left to the caller.
        expect(typeahead.handle(key(' '), COUNTRIES, 1, all)).toBe(-1);

        vi.advanceTimersByTime(1000);
        expect(type('n')).toEqual([1]);
        expect(typeahead.handle(key('ArrowDown'), COUNTRIES, 1, all)).toBeNull();
        expect(typeahead.handle(key(' '), COUNTRIES, 2, all)).toBeNull();
    });

    it.each(['input', 'textarea', 'select'])('leaves keys typed into a %s inside the list to that field', (tag) => {
        const field = document.createElement(tag);

        expect(typeahead.handle(keyFrom(field, 'a'), COUNTRIES, -1, all)).toBeNull();
        expect(typeahead.active).toBe(false);
    });
});

describe('jumpIndex', () => {
    const count = 30;
    const except = (...disabled: number[]) => (index: number): boolean => !disabled.includes(index);

    it.each<[string, number, (index: number) => boolean, number | null]>([
        ['Home', 12, except(0, 1), 2],
        ['End', 12, except(29), 28],
        ['PageDown', 12, except(), 22],
        ['PageDown', 12, except(22, 21), 20],
        ['PageDown', 25, except(), 29],
        ['PageDown', 29, except(), 29],
        ['PageUp', 12, except(), 2],
        ['PageUp', 12, except(2, 3), 4],
        ['PageUp', 4, except(), 0],
        ['PageUp', 0, except(), 0],
        ['ArrowDown', 12, except(), null],
        ['a', 12, except(), null],
    ])('%s from %i', (pressed, current, isEnabled, expected) => {
        expect(jumpIndex(key(pressed), current, count, isEnabled)).toBe(expected);
    });

    it.each<KeyboardEventInit>([{ ctrlKey: true }, { altKey: true }, { metaKey: true }])(
        'leaves Home held with %o to the browser',
        (init) => {
            expect(jumpIndex(key('Home', init), 12, count, except())).toBeNull();
        },
    );

    it('leaves Home typed into a field to its caret', () => {
        expect(jumpIndex(keyFrom(document.createElement('input'), 'Home'), 12, count, except())).toBeNull();
    });

    it('stays where it is when every row is disabled', () => {
        expect(jumpIndex(key('Home'), 3, 5, () => false)).toBe(3);
    });
});
