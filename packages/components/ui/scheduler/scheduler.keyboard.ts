import { afterNextRender } from '@angular/core';
import type { Injector } from '@angular/core';
import type { SchedulerView } from './scheduler.types';

export type SchedulerShortcut = SchedulerView | 'today' | 'previousPeriod' | 'nextPeriod';

const LETTERS: Partial<Record<string, SchedulerShortcut>> = { t: 'today', d: 'day', w: 'week', m: 'month', y: 'year', a: 'agenda' };
const DIGITS: Partial<Record<string, SchedulerShortcut>> = { '1': 'day', '2': 'week', '3': 'workWeek', '4': 'days', '5': 'month', '6': 'year', '7': 'agenda' };
const PAGES: Partial<Record<string, SchedulerShortcut>> = { PageUp: 'previousPeriod', PageDown: 'nextPeriod' };

/** Controls that take letters and Page keys for themselves. */
const TYPING = 'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="combobox"], [role="listbox"], [role="option"]';

export function hasModifier(event: KeyboardEvent): boolean {
    return event.ctrlKey || event.metaKey || event.altKey;
}

/**
 * The Latin letter of a key. A layout that types another alphabet (Hebrew,
 * Russian) is read by the key's position; punctuation is not, since Latin
 * layouts put it where QWERTY has letters.
 */
function letterOf(event: KeyboardEvent): string {
    const { key, code } = event;
    if (/^[a-z]$/i.test(key)) return key.toLowerCase();
    // Hebrew has no letter on the W key, only an apostrophe.
    const otherAlphabet = /^\p{L}$/u.test(key) || (key === "'" && code === 'KeyW');
    return otherAlphabet && code.startsWith('Key') ? code.slice(3).toLowerCase() : '';
}

/** What a key pressed somewhere in the scheduler asks for. */
export function shortcutOf(event: KeyboardEvent): SchedulerShortcut | undefined {
    if (event.defaultPrevented || hasModifier(event) || (event.target as Element).closest(TYPING)) return undefined;
    return PAGES[event.key] ?? DIGITS[event.key] ?? LETTERS[letterOf(event)];
}

/** Days a sideways arrow moves: right-to-left mirrors it. */
export function sideStep(key: string, rtl: boolean): number {
    if (key !== 'ArrowLeft' && key !== 'ArrowRight') return 0;
    return (key === 'ArrowRight') === rtl ? -1 : 1;
}

/** Focuses the element once the change that draws it has rendered. */
export function focusAfterRender(root: HTMLElement, selector: string, injector: Injector): void {
    afterNextRender(() => root.querySelector<HTMLElement>(selector)?.focus(), { injector });
}
