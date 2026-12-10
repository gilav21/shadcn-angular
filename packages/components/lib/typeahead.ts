import { isImeKey } from './ime';

/** Idle time after which the next character starts a new search instead of extending the last one. */
const RESET_MS = 700;
/** How far PageUp / PageDown move, as in the ARIA listbox pattern. */
const PAGE = 10;

/**
 * Type-to-find for a list of labelled rows, the way a native `<select>` does it.
 *
 * Characters typed in quick succession build one prefix (`n`, `ne`, `new `)
 * that is matched against the start of each label, case-insensitively.
 * Pressing the same character repeatedly (`n`, `nn`) is not a prefix: it steps
 * through the rows that start with it. Space is part of the prefix while a
 * search is under way and is left to the caller otherwise, so "New Zealand"
 * can be typed in full on a list where Space also commits.
 */
export class Typeahead {
    private text = '';
    private lastAt = 0;

    /** `true` while a search is in progress, i.e. a Space continues it instead of acting. */
    get active(): boolean {
        return this.text !== '' && Date.now() - this.lastAt <= RESET_MS;
    }

    /**
     * Feeds one keydown to the search.
     *
     * @param labels Visible text of every row, in order.
     * @param current Index of the row the highlight or focus is on, `-1` for none.
     * @param isEnabled Whether the row at an index may be landed on.
     * @returns `null` when the key is not a typeahead key (the caller handles it
     * as usual); otherwise the index of the row to move to, or `-1` when no
     * enabled row starts with what was typed.
     */
    handle(
        event: KeyboardEvent,
        labels: readonly string[],
        current: number,
        isEnabled: (index: number) => boolean,
    ): number | null {
        const key = event.key;
        if (event.ctrlKey || event.metaKey || event.altKey || isImeKey(event)) return null;
        if (!key || [...key].length !== 1) return null;
        if (key === ' ' && !this.active) return null;

        const now = Date.now();
        if (now - this.lastAt > RESET_MS) this.text = '';
        this.lastAt = now;
        this.text += key.toLocaleLowerCase();

        const first = [...this.text][0];
        const repeated = new Set(this.text).size === 1;
        const prefix = repeated ? first : this.text;
        // One repeated character moves on from the current row; a longer prefix may keep it.
        const start = repeated ? current + 1 : Math.max(current, 0);

        const indices = [...labels.keys()];
        const offset = indices.length > 0 ? start % indices.length : 0;
        const walk = [...indices.slice(offset), ...indices.slice(0, offset)];
        return walk.find(i => isEnabled(i) && labels[i].trim().toLocaleLowerCase().startsWith(prefix)) ?? -1;
    }
}

/**
 * The row Home, End, PageUp or PageDown moves to: the first or last enabled
 * row, or the farthest enabled one within a page of `current`.
 *
 * @returns `null` for any other key; `current` when there is nowhere to go.
 */
export function jumpIndex(
    key: string,
    current: number,
    count: number,
    isEnabled: (index: number) => boolean,
): number | null {
    const enabled = Array.from({ length: count }, (...[, i]) => i).filter(isEnabled);
    switch (key) {
        case 'Home': return enabled[0] ?? current;
        case 'End': return enabled.at(-1) ?? current;
        case 'PageDown': return Math.max(current, ...enabled.filter(i => i > current && i <= current + PAGE));
        case 'PageUp': return Math.min(current, ...enabled.filter(i => i < current && i >= current - PAGE));
        default: return null;
    }
}
