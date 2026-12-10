import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { jumpIndex, Typeahead } from './typeahead';

const COUNTRIES = ['Argentina', 'Nepal', 'Netherlands', 'New Zealand', 'Nigeria', 'Norway', 'Peru'];

function key(value: string, init: KeyboardEventInit = {}): KeyboardEvent {
    return new KeyboardEvent('keydown', { key: value, ...init });
}

describe('Typeahead', () => {
    let typeahead: Typeahead;
    const all = (): boolean => true;

    /** Types the keys one after another, moving `current` to each match as a list would. */
    function type(keys: string, start = -1, isEnabled: (index: number) => boolean = all): (number | null)[] {
        let current = start;
        return [...keys].map(ch => {
            const target = typeahead.handle(key(ch), COUNTRIES, current, isEnabled);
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
        expect(jumpIndex(pressed, current, count, isEnabled)).toBe(expected);
    });

    it('stays where it is when every row is disabled', () => {
        expect(jumpIndex('Home', 3, 5, () => false)).toBe(3);
    });
});
