/**
 * Accessibility helpers shared by the trigger/close wrapper components.
 *
 * The wrappers (`ui-popover-trigger`, `ui-dialog-trigger`, `ui-sheet-close`, …)
 * project arbitrary content and must stay keyboard-operable. Historically they
 * always rendered `role="button" tabindex="0"` on their own `<span>`, which is
 * correct when the consumer projects inert content (plain text, an icon) but
 * produces a nested interactive control — a real WCAG 4.1.2 failure, flagged by
 * axe's `nested-interactive` — as soon as the consumer projects a `<ui-button>`
 * or any other focusable element, which is by far the common case.
 *
 * `hasInteractiveContent()` lets a wrapper decide at runtime which of the two it
 * is: if the projected content already carries the button semantics and focus,
 * the wrapper stays a transparent, non-focusable event delegate; if it does not,
 * the wrapper supplies them itself. Same public API, correct semantics in both
 * modes.
 */

import { DestroyRef, afterNextRender, inject, type WritableSignal } from '@angular/core';
import { createMutationObserver } from './observers';

/** An editing host; `contenteditable="false"` is an island inside one, not a field. */
const EDITABLE_SELECTOR = '[contenteditable]:not([contenteditable="false"])';

/**
 * Elements that are focusable / expose a widget role, and therefore already
 * provide the interaction semantics a trigger wrapper would otherwise add.
 */
const INTERACTIVE_SELECTOR = [
    'a[href]',
    'button',
    'input',
    'select',
    'textarea',
    'summary',
    '[tabindex]',
    '[role="button"]',
    '[role="link"]',
    '[role="checkbox"]',
    '[role="combobox"]',
    '[role="menuitem"]',
    '[role="switch"]',
    '[role="tab"]',
].join(',');

/** Input types that are pressed, picked or dragged, not typed into. */
const UNTYPED_INPUTS = ['button', 'submit', 'reset', 'image', 'checkbox', 'radio', 'file', 'color', 'range']
    .map(type => `[type="${type}"]`)
    .join(',');

/** Fields where a click places a caret or opens a list, and keys are input. */
export const TEXT_ENTRY_SELECTOR = [
    `input:not(${UNTYPED_INPUTS})`,
    'textarea',
    'select',
    EDITABLE_SELECTOR,
].join(',');

/**
 * Fields and widgets that use the arrow, paging and zoom keys themselves: the
 * text fields of {@link TEXT_ENTRY_SELECTOR}, plus the pickers and widgets whose
 * value or selection those keys move. A host that binds those keys for itself
 * (a carousel paging, a canvas panning) leaves them alone while the event comes
 * from one of these. A button, link or checkbox does nothing with them.
 */
export const ARROW_KEY_USERS_SELECTOR = [
    TEXT_ENTRY_SELECTOR,
    'input[type="radio"]',
    'input[type="range"]',
    'audio[controls]',
    'video[controls]',
    ...[
        'textbox', 'searchbox', 'combobox', 'listbox', 'slider', 'spinbutton', 'menu', 'menubar',
        'tablist', 'radiogroup', 'radio', 'grid', 'tree',
    ].map(role => `[role="${role}"]`),
].join(',');

/**
 * Controls that act on a click by themselves. `tabindex="-1"` does not make a
 * control: wrappers carry it only to be focused from code.
 */
const CONTROL_SELECTOR = [
    'a[href]',
    'area[href]',
    'button',
    'input',
    'select',
    'textarea',
    'summary',
    'label',
    'audio[controls]',
    'video[controls]',
    EDITABLE_SELECTOR,
    '[tabindex]:not([tabindex="-1"])',
    '[role="button"]',
    '[role="link"]',
    '[role="checkbox"]',
    '[role="switch"]',
    '[role="radio"]',
    '[role="combobox"]',
    '[role="menuitem"]',
    '[role="option"]',
    '[role="slider"]',
    '[role="tab"]',
].join(',');

/**
 * Whether anything from the element where `event` started up to, but not
 * including, the element listening for it matches `selector`. It walks the
 * composed path, so a field in a shadow root counts although `event.target`
 * names only its host. Call it while the event is still being dispatched.
 */
export function startedWithin(event: Event, selector: string): boolean {
    for (const node of event.composedPath()) {
        if (node === event.currentTarget) return false;
        if (node instanceof Element && node.matches(selector)) return true;
    }
    return false;
}

/** Whether `event` started on a control inside the listening element, so the control owns it. */
export function startedOnControl(event: Event): boolean {
    return startedWithin(event, CONTROL_SELECTOR);
}

/**
 * True when the *projected* content contains at least one interactive element —
 * i.e. it is already operable and the wrapper must not add a competing
 * `role="button"` / `tabindex` of its own.
 *
 * Pass the wrapper component's HOST element. The search starts from the host's
 * first element child — the wrapper's own `<span>` — and therefore looks only at
 * what the consumer projected inside it.
 *
 * Searching from the host itself would match the wrapper's own `<span>`, which
 * carries `role="button"` and `tabindex="0"` on the first render: every wrapper
 * would detect itself as "wrapping interactive content" and strip the very
 * semantics it had just applied, leaving a text-only trigger unfocusable
 * (WCAG 2.1.1). `querySelector` never matches the element it is called on, so
 * descending one level first is what makes the check see only projected content.
 */
export function hasInteractiveContent(host: Element | null | undefined): boolean {
    const projectionRoot = host?.firstElementChild ?? host;
    return !!projectionRoot?.querySelector(INTERACTIVE_SELECTOR);
}

/**
 * Whether focus arrived in a way the browser marks as the keyboard's (`:focus-visible`): a pointer
 * click on a button is not, so a hint that opens on focus does not stick to what was just clicked.
 */
export function isKeyboardFocus(event: Event): boolean {
    try {
        return (event.target as Element).matches(':focus-visible');
    } catch {
        // An engine without the selector (an older jsdom) cannot tell: take focus to be the keyboard's.
        return true;
    }
}

/**
 * Names the element with id `id` as a description of the control inside `host` (or of `host` itself,
 * when it is the control), keeping any description it already has.
 *
 * @returns removes it again
 */
export function describeBy(host: HTMLElement, id: string): () => void {
    const target = host.tabIndex >= 0 ? host : tabbableElements(host)[0] ?? (host.firstElementChild as HTMLElement | null) ?? host;
    const others = (): string[] =>
        (target.getAttribute('aria-describedby') ?? '').split(/\s+/).filter((token) => token && token !== id);
    target.setAttribute('aria-describedby', [...others(), id].join(' '));
    return () => {
        const rest = others();
        if (rest.length > 0) target.setAttribute('aria-describedby', rest.join(' '));
        else target.removeAttribute('aria-describedby');
    };
}

/**
 * Keeps `wrapsInteractive` equal to {@link hasInteractiveContent} of `host` from the first render on:
 * an `@if` or a late `@for` can put a button where a spinner was, and a wrapper that decided once
 * would leave that button nested inside its own `role="button"`. Call from a constructor.
 */
export function followInteractiveContent(host: Element, wrapsInteractive: WritableSignal<boolean>): void {
    followContent(host, () => wrapsInteractive.set(hasInteractiveContent(host)));
}

/**
 * Runs `check` after the first render and again whenever what `host` holds changes in a way that can
 * make an element interactive or stop being so. Call from a constructor.
 */
export function followContent(host: Element, check: () => void): void {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
        check();
        const observer = createMutationObserver(check);
        observer?.observe(host, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['href', 'tabindex', 'role', 'contenteditable'],
        });
        destroyRef.onDestroy(() => observer?.disconnect());
    });
}

/**
 * Elements Tab can land on, before filtering. `[tabindex]` is here for the
 * explicit stops; the negative ones are dropped by {@link tabbableElements}.
 */
const TABBABLE_CANDIDATES = [
    'a[href]',
    'button',
    'input:not([type="hidden"])',
    'select',
    'textarea',
    'summary',
    '[tabindex]',
    EDITABLE_SELECTOR,
    'audio[controls]',
    'video[controls]',
].join(',');

function isTabStop(el: HTMLElement): boolean {
    if (el.matches(':disabled') || el.closest('[inert]')) return false;
    const explicit = el.getAttribute('tabindex');
    if (explicit !== null && Number.parseInt(explicit, 10) < 0) return false;
    // jsdom has no layout and no `checkVisibility`: with nothing able to measure, everything counts as visible.
    return typeof el.checkVisibility !== 'function' || el.checkVisibility({ visibilityProperty: true });
}

/** A radio group is one tab stop: its checked button, or the first when none is checked. */
function radioGroupKey(el: HTMLInputElement): string {
    return `${el.form ? 'form' : ''}:${el.name}`;
}

function keepRadioStops(stops: HTMLElement[]): HTMLElement[] {
    const checked = new Set<string>();
    for (const el of stops) {
        if (el instanceof HTMLInputElement && el.type === 'radio' && el.name && el.checked) checked.add(radioGroupKey(el));
    }
    const seen = new Set<string>();
    return stops.filter(el => {
        if (!(el instanceof HTMLInputElement) || el.type !== 'radio' || !el.name) return true;
        const key = radioGroupKey(el);
        if (seen.has(key)) return false;
        if (checked.has(key) && !el.checked) return false;
        seen.add(key);
        return true;
    });
}

/**
 * The elements inside `container` that Tab reaches, in DOM order: enabled,
 * visible, not inert, not `tabindex="-1"`, and one stop per radio group.
 * The panel-level focus trap wraps at the edges of this list, so a disabled or
 * hidden control at an edge cannot let focus slip out.
 */
export function tabbableElements(container: HTMLElement): HTMLElement[] {
    const stops = Array.from(container.querySelectorAll<HTMLElement>(TABBABLE_CANDIDATES)).filter(isTabStop);
    return keepRadioStops(stops);
}

/**
 * Keeps Tab and Shift+Tab inside `container`: wraps at the first and last
 * tabbable element, and pulls focus back in when it is outside. A container with
 * nothing tabbable keeps focus on itself.
 */
export function trapTabKey(event: KeyboardEvent, container: HTMLElement): void {
    if (event.key !== 'Tab') return;
    const stops = tabbableElements(container);
    if (stops.length === 0) {
        event.preventDefault();
        container.focus();
        return;
    }
    const first = stops[0];
    const last = stops.at(-1) ?? first;
    const active = container.ownerDocument.activeElement;
    const outside = !active || !container.contains(active);
    // Outside the panel, or past its last stop: back to the first.
    if (outside || (!event.shiftKey && active === last)) {
        event.preventDefault();
        first.focus();
    } else if (event.shiftKey && (active === first || active === container)) {
        event.preventDefault();
        last.focus();
    }
}

/** Moves focus to the first tabbable element in `container`, or to `container` itself when there is none. */
export function focusFirstTabbable(container: HTMLElement): void {
    (tabbableElements(container)[0] ?? container).focus();
}

let slotIdSeq = 0;
const slotIds = new WeakMap<HTMLElement, Map<string, string>>();

/** One id per panel and slot: a title rebuilt on a later pass takes its predecessor's, so the panel sees no change. */
function slotIdFor(panel: HTMLElement, slot: string): string {
    const ids = slotIds.get(panel) ?? new Map<string, string>();
    slotIds.set(panel, ids);
    const last = ids.get(slot);
    // Taken while another element of the panel still has it: a second title added ahead of the first.
    if (last && !panel.querySelector(`#${last}`)) return last;
    const id = `${slot}-${++slotIdSeq}`;
    ids.set(slot, id);
    return id;
}

/**
 * The id of the `data-slot="{slot}"` element that belongs to `panel` itself, giving it one if it has none;
 * null while there is none. For `aria-labelledby` / `aria-describedby`: a panel nested inside this one has a
 * title of its own that this one must never take, so only an element whose nearest panel is this one counts.
 */
export function ownSlotId(panel: HTMLElement, slot: string): string | null {
    const panels = `[data-slot="${panel.dataset['slot']}"]`;
    // Array.from, not a spread: a consumer's `lib` may omit dom.iterable, and a NodeList needs it to iterate.
    const own = Array.from(panel.querySelectorAll<HTMLElement>(`[data-slot="${slot}"]`))
        .find(el => el.closest(panels) === panel);
    if (!own) return null;
    own.id ||= slotIdFor(panel, slot);
    return own.id;
}

/**
 * Keeps `report` told of the ids of `panel`'s own `{prefix}-title` and `{prefix}-description`, now and whenever
 * the panel's content changes: a title can appear late inside the consumer's own component, where no content
 * query sees it. Returns the function that stops watching.
 */
export function watchPanelNames(
    panel: HTMLElement,
    prefix: string,
    report: (titleId: string | null, descriptionId: string | null) => void,
): () => void {
    const read = (): void => report(ownSlotId(panel, `${prefix}-title`), ownSlotId(panel, `${prefix}-description`));
    read();
    const observer = typeof globalThis.MutationObserver === 'function' ? new MutationObserver(read) : null;
    observer?.observe(panel, { childList: true, subtree: true });
    return () => observer?.disconnect();
}
