import { isImeKey } from './ime';

/** Idle time after which the next character starts a new search instead of extending the last one. */
const RESET_MS = 700;
/** How far PageUp / PageDown move, as in the ARIA listbox pattern. */
const PAGE = 10;
/** Keys that only modify the next one: pressing them neither extends nor ends a search. */
const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'AltGraph', 'Meta', 'CapsLock']);

/** A row's text as it is read out: `aria-hidden` decoration (an icon glyph, a shortcut hint) is not part of it. */
export function spokenText(row: Element): string {
    return textOf(row).replaceAll(/\s+/g, ' ').trim();
}

function textOf(node: Node): string {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? '';
    if (node instanceof Element && node.getAttribute('aria-hidden') === 'true') return '';
    return Array.from(node.childNodes, textOf).join('');
}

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
        if (event.metaKey || isShortcut(event) || isImeKey(event) || isEditable(event.target)) return null;
        if (!key || [...key].length !== 1) {
            // An arrow, Enter or Home ends the search: a Space right after is the caller's, not more text.
            if (!MODIFIER_KEYS.has(key)) this.text = '';
            return null;
        }
        if (key === ' ' && !this.active) return null;

        const now = Date.now();
        if (now - this.lastAt > RESET_MS) this.text = '';
        this.lastAt = now;
        this.text += key.toLocaleLowerCase();

        const [first] = this.text;
        const startsWith = (prefix: string, from: number): number =>
            rotated(labels.length, from).find(i => isEnabled(i) && labels[i].trim().toLocaleLowerCase().startsWith(prefix)) ?? -1;
        // One character, or the same one again and again, steps on from the current row.
        if ([...this.text].length === 1) return startsWith(first, current + 1);
        // A longer prefix may keep the current row, and a row that really starts with it beats cycling: "00" in a list of times.
        const found = startsWith(this.text, Math.max(current, 0));
        const repeated = new Set(this.text).size === 1;
        return found === -1 && repeated ? startsWith(first, current + 1) : found;
    }
}

/**
 * A Ctrl or Alt chord meant as a shortcut. Not AltGr (Windows reports it as
 * Ctrl+Alt, and it types real letters), and not an Alt that produced another
 * character (macOS Option+N is `ñ`): only Alt on a plain letter or digit is a chord.
 */
function isShortcut(event: KeyboardEvent): boolean {
    if (!event.ctrlKey && !event.altKey) return false;
    if (event.getModifierState('AltGraph')) return false;
    return event.ctrlKey || (event.altKey && /^[a-z\d]$/i.test(event.key));
}

/** A field the user types into: its keys belong to it, not to the list around it. */
function isEditable(target: EventTarget | null): boolean {
    return target instanceof HTMLElement && (target.isContentEditable || target.matches('input, textarea, select'));
}

/** Every index of a list of `count` rows, starting at `from` and wrapping round. */
function rotated(count: number, from: number): number[] {
    const indices = Array.from({ length: count }, (...[, i]) => i);
    const offset = count > 0 ? from % count : 0;
    return [...indices.slice(offset), ...indices.slice(0, offset)];
}

/**
 * The row Home, End, PageUp or PageDown moves to: the first or last enabled
 * row, or the farthest enabled one within a page of `current`.
 *
 * @returns `null` for any other key, one held with Ctrl, Alt or Meta (a
 * browser or assistive-technology chord), or one typed into a field; `current` when there is nowhere to go.
 */
export function jumpIndex(
    event: KeyboardEvent,
    current: number,
    count: number,
    isEnabled: (index: number) => boolean,
): number | null {
    if (event.ctrlKey || event.altKey || event.metaKey || isEditable(event.target)) return null;
    const enabled = Array.from({ length: count }, (...[, i]) => i).filter(isEnabled);
    switch (event.key) {
        case 'Home': return enabled[0] ?? current;
        case 'End': return enabled.at(-1) ?? current;
        case 'PageDown': return Math.max(current, ...enabled.filter(i => i > current && i <= current + PAGE));
        case 'PageUp': return Math.min(current, ...enabled.filter(i => i < current && i >= current - PAGE));
        default: return null;
    }
}
