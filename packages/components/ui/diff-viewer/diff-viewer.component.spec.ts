import { Component, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { computeHunks, computeTextDiff } from '../../lib/text-diff';
import { DiffViewerComponent } from './diff-viewer.component';
import { formatPatch } from './diff-viewer.copy';
import { DiffViewerHeaderComponent } from './sub/diff-viewer-header.component';
import type { DiffViewerMode } from './diff-viewer.types';

/** A real deployment config: a version bump, a removed key and an added key, far apart. */
const CONFIG_V1 = `{
  "name": "storefront-api",
  "version": "2.3.1",
  "port": 8080,
  "logLevel": "info",
  "database": {
    "host": "db.internal",
    "port": 5432,
    "pool": 10,
    "ssl": true
  },
  "cache": {
    "driver": "redis",
    "ttlSeconds": 300
  },
  "features": {
    "checkoutV2": false,
    "giftCards": true,
    "wishlist": true,
    "reviews": true,
    "recommendations": false
  },
  "cors": ["https://shop.example.com"],
  "rateLimit": {
    "windowMs": 60000,
    "max": 120
  },
  "telemetry": {
    "enabled": true,
    "sampleRate": 0.1
  }
}
`;

const CONFIG_V2 = `{
  "name": "storefront-api",
  "version": "2.4.0",
  "port": 8080,
  "logLevel": "info",
  "database": {
    "host": "db.internal",
    "port": 5432,
    "pool": 10,
    "ssl": true
  },
  "cache": {
    "driver": "redis",
    "ttlSeconds": 300
  },
  "features": {
    "checkoutV2": false,
    "giftCards": true,
    "wishlist": true,
    "reviews": true,
    "recommendations": false
  },
  "cors": ["https://shop.example.com"],
  "rateLimit": {
    "windowMs": 60000,
    "max": 120
  },
  "telemetry": {
    "enabled": true,
    "exporter": "otlp",
    "sampleRate": 0.1
  }
}
`;

/** A small TypeScript edit: one modified line between unchanged ones. */
const TS_OLD = `export function total(items: Item[]): number {
    let sum = 0;
    for (const item of items) sum += item.price;
    return sum;
}
`;
const TS_NEW = `export function total(items: Item[]): number {
    let sum = 0;
    for (const item of items) sum += item.price * item.quantity;
    return sum;
}
`;

/**
 * Render the viewer with `inputs`. The test iframe is narrower than the default 640 px
 * breakpoint, so the breakpoint is off unless a test sets it: these tests are about
 * the layout asked for, and the fallback has its own real-viewport test (T-20).
 */
function create(inputs: Record<string, unknown>): ComponentFixture<DiffViewerComponent> {
    const fixture = TestBed.createComponent(DiffViewerComponent);
    fixture.componentRef.setInput('autoUnifiedBelow', 0);
    for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
    fixture.detectChanges();
    return fixture;
}

/** Render, wait for pending work (an afterNextRender landing), and render what it changed. */
async function settled(fixture: ComponentFixture<DiffViewerComponent>): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
}

const rowsIn = (root: HTMLElement): HTMLElement[] =>
    Array.from(root.querySelectorAll<HTMLElement>('[data-slot="diff-viewer-row"]'));

/** The visible text of one side of a row (the sr-only prefix excluded), or `null` when the side is empty. */
function lineText(row: HTMLElement, side: 'old' | 'new' | 'both'): string | null {
    const cell = row.querySelector(`[data-side="${side}"] [data-slot="diff-viewer-line"]`);
    return cell ? cell.textContent : null;
}

function lineNumber(row: HTMLElement, side: 'old' | 'new'): string {
    return row.querySelector(`[data-slot="diff-viewer-line-number"][data-side="${side}"]`)?.textContent?.trim() ?? '';
}

/** The lines of a unified view: sign, then text. */
const unifiedLines = (root: HTMLElement): string[] =>
    rowsIn(root).map((row) => {
            const side = row.dataset['side'] as 'old' | 'new' | 'both';
            const sign = { old: '-', new: '+', both: ' ' }[side];
            return `${sign}${lineText(row, side)}`;
        });

describe('DiffViewerComponent', () => {
    afterEach(() => vi.restoreAllMocks());

    /** T-9 */
    it('renders a precomputed [diff] exactly as it renders the two texts', () => {
        const fromTexts = create({ oldText: CONFIG_V1, newText: CONFIG_V2, language: 'json', context: 2 });
        const fromDiff = create({ diff: computeTextDiff(CONFIG_V1, CONFIG_V2, { context: 2 }), language: 'json', context: 2 });

        const body = (fixture: ComponentFixture<DiffViewerComponent>): string =>
            (fixture.nativeElement as HTMLElement).querySelector('[data-slot="diff-viewer-body"]')!.innerHTML;
        expect(rowsIn(fromDiff.nativeElement).length).toBeGreaterThan(0);
        expect(body(fromDiff)).toBe(body(fromTexts));
    });

    it('renders and walks its changes without ResizeObserver or scrollIntoView, as in a consumer\'s jsdom tests', () => {
        vi.stubGlobal('ResizeObserver', undefined);
        const scrollIntoView = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView')!;
        Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
        const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        try {
            const fixture = create({ oldText: CONFIG_V1, newText: CONFIG_V2 });
            fixture.componentInstance.nextChange();
            fixture.detectChanges();
            const status = (fixture.nativeElement as HTMLElement).querySelector('[data-slot="diff-viewer-status"]')!.textContent!.trim();
            expect([rowsIn(fixture.nativeElement).length > 0, status.startsWith('Change 1 of'), errors.mock.calls]).toEqual([true, true, []]);
        } finally {
            Object.defineProperty(Element.prototype, 'scrollIntoView', scrollIntoView);
            vi.unstubAllGlobals();
        }
    });

    /** UC-12 DX: both inputs set → one dev-mode warning; the diff wins. */
    it('warns once when both [diff] and the texts are given, and renders the diff', () => {
        const warn = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const fixture = create({ oldText: 'a\n', newText: 'b\n', diff: computeTextDiff(TS_OLD, TS_NEW) });
        fixture.componentRef.setInput('newText', 'c\n');
        fixture.detectChanges();

        expect(warn.mock.calls.filter(([message]) => String(message).includes('`diff` was given'))).toHaveLength(1);
        expect(lineText(rowsIn(fixture.nativeElement)[0], 'old')).toBe('export function total(items: Item[]): number {');
    });

    /** T-10 */
    it('split mode aligns rows; unified mode orders − before +', () => {
        const old = 'alpha\nbravo\ncharlie\ndelta\n';
        const edited = 'alpha\nBRAVO\nCHARLIE 2\n\ndelta\necho\n';
        const fixture = create({ oldText: old, newText: edited, collapseUnchanged: false });
        const root = fixture.nativeElement as HTMLElement;

        const split = rowsIn(root).map((row) => [
            row.dataset['kind'],
            lineNumber(row, 'old'),
            lineText(row, 'old'),
            lineNumber(row, 'new'),
            lineText(row, 'new'),
        ]);
        expect(split).toEqual([
            ['equal', '1', 'alpha', '1', 'alpha'],
            ['modify', '2', 'bravo', '2', 'BRAVO'],
            ['modify', '3', 'charlie', '3', 'CHARLIE 2'],
            ['add', '', null, '4', ''],
            ['equal', '4', 'delta', '5', 'delta'],
            ['add', '', null, '6', 'echo'],
        ]);

        fixture.componentRef.setInput('mode', 'unified');
        fixture.detectChanges();
        expect(root.querySelector('[data-slot="diff-viewer"]')!.getAttribute('data-mode')).toBe('unified');
        expect(unifiedLines(root)).toEqual([' alpha', '-bravo', '-charlie', '+BRAVO', '+CHARLIE 2', '+', ' delta', '+echo']);

        // Without gutters the line sits flush; with wrap it breaks instead of scrolling.
        fixture.componentRef.setInput('lineNumbers', false);
        fixture.componentRef.setInput('wrap', true);
        fixture.detectChanges();
        expect(root.querySelector('[data-slot="diff-viewer-line-number"]')).toBeNull();
        expect(getComputedStyle(root.querySelector('[data-slot="diff-viewer-line"]')!).whiteSpace).toBe('pre-wrap');
    });

    /** T-11 */
    it('header toggle switches mode and emits modeChange', () => {
        const fixture = create({ oldText: TS_OLD, newText: TS_NEW });
        const emitted: DiffViewerMode[] = [];
        fixture.componentInstance.mode.subscribe((mode) => emitted.push(mode));
        const root = fixture.nativeElement as HTMLElement;
        const toggle = (value: string) =>
            root.querySelector<HTMLButtonElement>(`[data-slot="diff-viewer-mode"] [data-value="${value}"] button`)!;

        toggle('unified').click();
        fixture.detectChanges();
        expect(emitted).toEqual(['unified']);
        expect(root.querySelector('[data-slot="diff-viewer"]')!.getAttribute('data-mode')).toBe('unified');

        // Pressing the selected item again keeps the mode: a single-select toggle cannot leave the view modeless.
        toggle('unified').click();
        fixture.detectChanges();
        expect(fixture.componentInstance.mode()).toBe('unified');
        expect(toggle('unified').getAttribute('aria-pressed')).toBe('true');

        toggle('split').click();
        fixture.detectChanges();
        expect(emitted).toEqual(['unified', 'split']);
    });

    it('the wrap toggle flips wrapping, says so with aria-pressed, emits wrapChange, and yields to a new [wrap]', () => {
        const fixture = create({ oldText: TS_OLD, newText: TS_NEW });
        const emitted: boolean[] = [];
        fixture.componentInstance.wrapChange.subscribe((wrap) => emitted.push(wrap));
        const root = fixture.nativeElement as HTMLElement;
        const toggle = () => root.querySelector<HTMLButtonElement>('[data-slot="diff-viewer-wrap"] button')!;
        const lineWraps = () => getComputedStyle(root.querySelector('[data-slot="diff-viewer-line"]')!).whiteSpace === 'pre-wrap';

        expect([toggle().getAttribute('aria-pressed'), lineWraps()]).toEqual(['false', false]);
        toggle().click();
        fixture.detectChanges();
        expect([toggle().getAttribute('aria-pressed'), lineWraps()]).toEqual(['true', true]);
        toggle().click();
        fixture.detectChanges();
        expect(emitted).toEqual([true, false]);

        // The consumer's binding stays the source of truth: as [(wrap)] does, it echoes the press,
        // and a later value it sets wins over the last press.
        toggle().click();
        fixture.componentRef.setInput('wrap', true);
        fixture.detectChanges();
        fixture.componentRef.setInput('wrap', false);
        fixture.detectChanges();
        expect([toggle().getAttribute('aria-pressed'), lineWraps()]).toEqual(['false', false]);
    });

    it('a reviewable file has a Viewed checkbox that folds the body, writes [(reviewed)] and pauses navigation', () => {
        const plain = create({ oldText: TS_OLD, newText: TS_NEW });
        expect((plain.nativeElement as HTMLElement).querySelector('[data-slot="diff-viewer-reviewed"]')).toBeNull();

        const fixture = create({ oldText: TS_OLD, newText: TS_NEW, reviewable: true });
        const root = fixture.nativeElement as HTMLElement;
        const viewed = () => root.querySelector<HTMLInputElement>('[data-slot="diff-viewer-reviewed"] input[type="checkbox"]')!;
        const next = () => root.querySelector<HTMLButtonElement>('[data-slot="diff-viewer-next"] button')!;
        expect(root.querySelector('[data-slot="diff-viewer-reviewed"]')!.textContent).toContain('Viewed');

        viewed().click();
        fixture.detectChanges();
        expect(fixture.componentInstance.reviewed()).toBe(true);
        expect(viewed().checked).toBe(true);
        expect(root.querySelector('[data-slot="diff-viewer-body"]')).toBeNull();
        expect(next().disabled).toBe(true);
        fixture.componentInstance.nextChange();
        fixture.detectChanges();
        expect(root.querySelector('[data-slot="diff-viewer-status"]')!.textContent!.trim()).toBe('');

        // Bound from outside too: a page that restores its review state reopens the file.
        fixture.componentRef.setInput('reviewed', false);
        fixture.detectChanges();
        expect(viewed().checked).toBe(false);
        expect(rowsIn(root).length).toBeGreaterThan(0);
        expect(next().disabled).toBe(false);
    });

    it('the chevron folds and unfolds the file on its own, opens a viewed file, and yields to Viewed and [collapsed]', () => {
        const fixture = create({ oldText: TS_OLD, newText: TS_NEW, reviewable: true });
        const emitted: boolean[] = [];
        fixture.componentInstance.collapsedChange.subscribe((collapsed) => emitted.push(collapsed));
        const root = fixture.nativeElement as HTMLElement;
        const chevron = () => root.querySelector<HTMLButtonElement>('[data-slot="diff-viewer-collapse"] button')!;
        const viewed = () => root.querySelector<HTMLInputElement>('[data-slot="diff-viewer-reviewed"] input[type="checkbox"]')!;
        const press = (control: HTMLElement) => {
            control.click();
            fixture.detectChanges();
        };
        /** Is the body shown, does the chevron say so, and is the file marked viewed? */
        const state = () => [root.querySelector('[data-slot="diff-viewer-body"]') !== null, chevron().getAttribute('aria-expanded'), viewed().checked];

        expect(state()).toEqual([true, 'true', false]);
        press(chevron());
        expect(state()).toEqual([false, 'false', false]);
        // Folded, there is no change on screen to go to.
        expect(root.querySelector<HTMLButtonElement>('[data-slot="diff-viewer-next"] button')!.disabled).toBe(true);
        press(chevron());
        expect(state()).toEqual([true, 'true', false]);
        expect(emitted).toEqual([true, false]);

        // Viewed folds; the chevron opens the viewed file again without unchecking it.
        press(viewed());
        expect(state()).toEqual([false, 'false', true]);
        press(chevron());
        expect(state()).toEqual([true, 'true', true]);
        // Unchecking unfolds, checking folds again, whatever the chevron did in between.
        press(chevron());
        press(viewed());
        expect(state()).toEqual([true, 'true', false]);
        press(viewed());
        expect(state()).toEqual([false, 'false', true]);

        // The app folds a file it has not marked, e.g. "collapse all".
        press(viewed());
        fixture.componentRef.setInput('collapsed', true);
        fixture.detectChanges();
        expect(state()).toEqual([false, 'false', false]);

        // Bound two-way, and still collapsed by "collapse all": the latest action decides. Viewed
        // folds and unchecking unfolds, without writing [(collapsed)] (shared by every file), and
        // the chevron opens a viewed file and it stays open.
        fixture.componentInstance.collapsedChange.subscribe((collapsed) => fixture.componentRef.setInput('collapsed', collapsed));
        const chevronPresses = emitted.length;
        press(viewed());
        expect(state()).toEqual([false, 'false', true]);
        press(viewed());
        expect(state()).toEqual([true, 'true', false]);
        expect(emitted).toHaveLength(chevronPresses);
        press(viewed());
        press(chevron());
        expect(state()).toEqual([true, 'true', true]);
    });

    /** T-12 */
    it('collapse bar shows the localized count; expand-all and expand-20 reveal the right lines', () => {
        const before = Array.from({ length: 80 }, (...[, i]) => `line ${i + 1}`);
        const after = before.map((line, i) => (i === 0 || i === 79 ? `${line} edited` : line));
        const fixture = create({ oldText: before.join('\n'), newText: after.join('\n'), context: 3, locale: 'he' });
        const root = fixture.nativeElement as HTMLElement;
        const bar = () => root.querySelector<HTMLElement>('[data-slot="diff-viewer-collapsed"]');
        const shownOld = () => rowsIn(root).map((row) => lineNumber(row, 'old'));

        // Rows 5…76 (72 lines) sit between the two hunks.
        expect(bar()!.querySelector('[data-slot="diff-viewer-expand"]')!.textContent!.trim()).toBe('72 שורות ללא שינוי');
        expect(shownOld()).toEqual(['1', '2', '3', '4', '77', '78', '79', '80']);

        root.querySelector<HTMLButtonElement>('[data-slot="diff-viewer-expand-down"] button')!.click();
        fixture.detectChanges();
        expect(shownOld().slice(0, 25)).toEqual([...Array.from({ length: 24 }, (...[, i]) => String(i + 1)), '77']);
        expect(bar()!.querySelector('[data-slot="diff-viewer-expand"]')!.textContent!.trim()).toBe('52 שורות ללא שינוי');

        root.querySelector<HTMLButtonElement>('[data-slot="diff-viewer-expand-up"] button')!.click();
        fixture.detectChanges();
        expect(shownOld().slice(24, 26)).toEqual(['57', '58']);
        expect(bar()!.querySelector('[data-slot="diff-viewer-expand"]')!.textContent!.trim()).toBe('32 שורות ללא שינוי');

        // Expanding all removes the pressed bar: keyboard focus lands on the diff body, not the page.
        const expand = root.querySelector<HTMLButtonElement>('[data-slot="diff-viewer-expand"] button')!;
        expect(expand.getAttribute('aria-expanded')).toBe('false');
        expand.focus();
        expand.click();
        fixture.detectChanges();
        expect(bar()).toBeNull();
        expect(shownOld()).toEqual(before.map((...[, i]) => String(i + 1)));
        expect(document.activeElement).toBe(root.querySelector('[data-slot="diff-viewer-body"]'));
    });

    /** UC-4: a run at a file edge has no change on its outer side, so it only expands toward its change. */
    it('offers expand-up only before the first change and expand-down only after the last', () => {
        const before = Array.from({ length: 80 }, (...[, i]) => `line ${i + 1}`);
        const after = before.map((line, i) => (i === 39 ? `${line} edited` : line));
        const fixture = create({ oldText: before.join('\n'), newText: after.join('\n'), context: 3 });
        const root = fixture.nativeElement as HTMLElement;
        const controls = () =>
            Array.from(root.querySelectorAll('[data-slot="diff-viewer-collapsed"]'), (bar) =>
                Array.from(bar.querySelectorAll('[data-slot^="diff-viewer-expand"]'), (control) => control.getAttribute('data-slot')),
            );

        expect(controls()).toEqual([
            ['diff-viewer-expand', 'diff-viewer-expand-up'],
            ['diff-viewer-expand-down', 'diff-viewer-expand'],
        ]);

        // A step that empties the step control's room keeps focus on the bar that is left.
        const up = root.querySelector<HTMLButtonElement>('[data-slot="diff-viewer-expand-up"] button')!;
        up.focus();
        up.click();
        fixture.detectChanges();
        expect(controls()[0]).toEqual(['diff-viewer-expand']);
        expect(document.activeElement).toBe(root.querySelector('[data-slot="diff-viewer-collapsed"] [data-slot="diff-viewer-expand"] button'));
    });

    /** UC-4: only runs longer than 2·context collapse (an unchanged file whole), one hidden line reads in the singular, expandAll() opens every bar. */
    it('collapses only long unchanged runs, words one hidden line in the singular, and expandAll() opens every bar', () => {
        const before = Array.from({ length: 36 }, (...[, i]) => `row ${i}`);
        const after = before.map((line, i) => ([6, 14, 30].includes(i) ? `${line}!` : line));
        const fixture = create({ oldText: before.join('\n'), newText: after.join('\n'), context: 3 });
        const root = fixture.nativeElement as HTMLElement;
        const labels = () =>
            Array.from(root.querySelectorAll('[data-slot="diff-viewer-expand"]'), (button) => button.textContent!.trim());

        // Rows 0–5 lead the file and are exactly 2·context long: they stay visible whole.
        expect(lineNumber(rowsIn(root)[0], 'old')).toBe('1');
        expect(labels()).toEqual(['1 unchanged line', '9 unchanged lines']);
        fixture.componentInstance.expandAll();
        fixture.detectChanges();
        expect(labels()).toEqual([]);
        expect(rowsIn(root)).toHaveLength(36);

        // New runs close what was opened, even for a precomputed diff whose result a context change keeps.
        // Both contexts collapse the 12-row leading run from row 0, so a stale key would reopen it.
        const items = Array.from({ length: 30 }, (...[, i]) => `item ${i}`);
        const edited = items.map((line, i) => ([12, 20].includes(i) ? `${line}!` : line));
        const precomputed = create({ diff: computeTextDiff(items.join('\n'), edited.join('\n')), context: 3 });
        const precomputedRoot = precomputed.nativeElement as HTMLElement;
        precomputed.componentInstance.expandAll();
        precomputed.componentRef.setInput('context', 2);
        precomputed.detectChanges();
        expect(Array.from(precomputedRoot.querySelectorAll('[data-slot="diff-viewer-expand"]'), (button) => button.textContent!.trim())).toEqual([
            '10 unchanged lines',
            '3 unchanged lines',
            '7 unchanged lines',
        ]);

        // A new context reshapes the hunks without re-running the diff of the texts.
        const rows = fixture.componentInstance.result().rows;
        fixture.componentRef.setInput('context', 1);
        fixture.detectChanges();
        expect(fixture.componentInstance.result().rows).toBe(rows);
        expect(fixture.componentInstance.result().hunks).toEqual(computeHunks(rows, 1));

        // An unchanged file is one run touching both edges: it collapses whole.
        fixture.componentRef.setInput('newText', before.join('\n'));
        fixture.detectChanges();
        expect(labels()).toEqual(['36 unchanged lines']);
        expect(rowsIn(root)).toHaveLength(0);
    });

    /** T-13 */
    it('syntax tokens and diff tint coexist on the same line', () => {
        const old = 'const retries = 3;\nexport const LIMIT = 10;\n';
        const edited = 'const retries = 3;\nexport const LIMIT = 25;\n';
        const fixture = create({ oldText: old, newText: edited, language: 'ts' });
        const root = fixture.nativeElement as HTMLElement;
        const newSide = () => root.querySelector('[data-slot="diff-viewer-row"][data-kind="modify"] [data-side="new"] [data-slot="diff-viewer-line"]')!;
        const piece = (selector: string) => Array.from(newSide().querySelectorAll(selector), (span) => span.textContent);

        expect(newSide().closest('[data-slot="diff-viewer-cell"]')!.getAttribute('data-kind')).toBe('add');
        expect(piece('[data-token="keyword"]:not([data-changed])')).toEqual(['export', 'const']);
        // The changed word keeps its colour: emphasis splits token runs, never replaces them.
        expect(piece('[data-changed][data-token="number"]')).toEqual(['25']);
        expect(newSide().textContent).toBe('export const LIMIT = 25;');
        // Both sides are highlighted: the removed side keeps its tokens under its own emphasis.
        const oldSide = root.querySelector('[data-slot="diff-viewer-row"][data-kind="modify"] [data-side="old"] [data-slot="diff-viewer-line"]')!;
        expect(Array.from(oldSide.querySelectorAll('[data-token="keyword"]'), (span) => span.textContent)).toEqual(['export', 'const']);
        expect(Array.from(oldSide.querySelectorAll('[data-changed][data-token="number"]'), (span) => span.textContent)).toEqual(['10']);

        // As painted: the row tint is the cell background, a token sets only its colour, and a
        // changed word adds the word tint over its token colour.
        const host = fixture.nativeElement as HTMLElement;
        host.style.setProperty('--diff-add-bg', 'rgb(1, 2, 3)');
        host.style.setProperty('--diff-add-word-bg', 'rgb(4, 5, 6)');
        host.style.setProperty('--diff-token-keyword', 'rgb(7, 8, 9)');
        host.style.setProperty('--diff-token-number', 'rgb(10, 11, 12)');
        const style = (selector: string) => getComputedStyle(newSide().querySelector(selector)!);
        expect(getComputedStyle(newSide().closest('[data-slot="diff-viewer-cell"]')!).backgroundColor).toBe('rgb(1, 2, 3)');
        expect([style('[data-token="keyword"]').color, style('[data-token="keyword"]').backgroundColor]).toEqual(['rgb(7, 8, 9)', 'rgba(0, 0, 0, 0)']);
        expect([style('[data-changed]').color, style('[data-changed]').backgroundColor]).toEqual(['rgb(10, 11, 12)', 'rgb(4, 5, 6)']);

        fixture.componentRef.setInput('wordDiff', false);
        fixture.detectChanges();
        expect(piece('[data-changed]')).toEqual([]);
        expect(piece('[data-token="number"]')).toEqual(['25']);
    });

    /** UC-5 DX: an unknown language renders plain and says which languages exist. */
    it('renders an unknown language unhighlighted and warns with the known languages', () => {
        const warn = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const fixture = create({ oldText: TS_OLD, newText: TS_NEW, language: 'cobol' });

        expect((fixture.nativeElement as HTMLElement).querySelector('[data-token]')).toBeNull();
        expect(warn).toHaveBeenCalledWith(expect.stringMatching(/unknown language "cobol".*typescript/));
    });

    /** T-14 */
    it('summary counts match added/removed line totals', () => {
        const fixture = create({ oldText: CONFIG_V1, newText: CONFIG_V2, oldLabel: 'config.v1.json', newLabel: 'config.v2.json' });
        const root = fixture.nativeElement as HTMLElement;

        expect(fixture.componentInstance.summary()).toEqual({ added: 2, removed: 1, changes: 2 });
        expect(root.querySelector('[data-slot="diff-viewer-added"]')!.textContent!.trim()).toBe('+2');
        expect(root.querySelector('[data-slot="diff-viewer-removed"]')!.textContent!.trim()).toBe('−1');
        const labels = Array.from(root.querySelectorAll('[data-slot="diff-viewer-label"]'), (label) => label.textContent!.trim());
        expect(labels).toEqual(['config.v1.json', 'config.v2.json']);
        const spoken = () => root.querySelector('[data-slot="diff-viewer-summary"] .sr-only')!.textContent;
        expect(spoken()).toBe('2 lines added, 1 line removed');

        // A count of one reads in the singular in every locale; the he locale also turns the chrome right-to-left.
        fixture.componentRef.setInput('newText', TS_NEW);
        fixture.componentRef.setInput('oldText', TS_OLD);
        fixture.componentRef.setInput('locale', 'he');
        fixture.detectChanges();
        expect(spoken()).toBe('שורה אחת נוספה, שורה אחת הוסרה');
        expect(root.querySelector('[data-slot="diff-viewer"]')!.getAttribute('dir')).toBe('rtl');
    });

    /** T-16 */
    it('changed rows carry localized sr-only "Added line N" / "Removed line N" prefixes', () => {
        const fixture = create({ oldText: 'keep\nold value\ngone\n', newText: 'keep\nnew value\n', collapseUnchanged: false });
        const root = fixture.nativeElement as HTMLElement;
        const prefixes = () =>
            Array.from(root.querySelectorAll('[data-slot="diff-viewer-row"] .sr-only'), (span) => span.textContent);

        expect(prefixes()).toEqual(['Removed line 2: ', 'Added line 2: ', 'Removed line 3: ']);

        fixture.componentRef.setInput('locale', 'he');
        fixture.componentRef.setInput('mode', 'unified');
        fixture.detectChanges();
        expect(prefixes()).toEqual(['שורה 2 הוסרה: ', 'שורה 3 הוסרה: ', 'שורה 2 נוספה: ']);

        // A consumer's `collapsed` placeholder row in a precomputed diff is unchanged text: no prefix, no tint.
        const placeholder = { kind: 'collapsed' as const, oldLine: '…', newLine: '…', oldNo: 1, newNo: 1 };
        const precomputed = create({ diff: { rows: [placeholder], hunks: [], summary: { added: 0, removed: 0, changes: 0 }, degraded: false } });
        const cells = (precomputed.nativeElement as HTMLElement).querySelectorAll('[data-slot="diff-viewer-cell"]');
        expect(Array.from(cells, (cell) => [cell.getAttribute('data-kind'), cell.querySelector('.sr-only')])).toEqual([
            ['equal', null],
            ['equal', null],
        ]);
    });

    /** UC-9 through the component: equal under the option, rendered as typed; unified shows the new spelling. */
    it('forwards ignoreWhitespace and keeps each side’s original text', () => {
        const fixture = create({ oldText: 'if (a) {\n\treturn b;\n}\n', newText: 'if (a) {\n    return b;   \n}\n', ignoreWhitespace: true });
        const root = fixture.nativeElement as HTMLElement;

        const row = rowsIn(root)[1];
        expect(row.dataset['kind']).toBe('equal');
        expect(lineText(row, 'old')).toBe('\treturn b;');
        expect(lineText(row, 'new')).toBe('    return b;   ');

        fixture.componentRef.setInput('mode', 'unified');
        fixture.detectChanges();
        expect(lineText(rowsIn(root)[1], 'both')).toBe('    return b;   ');
    });

    /** UC-11: the degraded flag reaches the consumer and the reader. */
    it('exposes degraded() and says so in the header', () => {
        const fixture = create({ oldText: 'a\nb\nc\n', newText: 'x\ny\nz\n', maxCost: 1 });
        expect(fixture.componentInstance.degraded()).toBe(true);
        expect((fixture.nativeElement as HTMLElement).querySelector('[data-slot="diff-viewer-degraded"]')).not.toBeNull();
    });

    const copyLabel = (root: HTMLElement, side: 'old' | 'new') =>
        root.querySelector(`[data-slot="diff-viewer-copy-${side}"] button`)!.getAttribute('aria-label');

    /** UC-1 header: copy buttons put each side's text on the clipboard, and only a copy that succeeded says so. */
    it('copies the original and the modified text, and a denied copy claims nothing', async () => {
        const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
        // A Windows-saved original: the copy must hand back the same bytes, not normalised lines.
        const windowsOld = CONFIG_V1.replaceAll('\n', '\r\n');
        const fixture = create({ oldText: windowsOld, newText: CONFIG_V2 });
        const root = fixture.nativeElement as HTMLElement;

        root.querySelector<HTMLButtonElement>('[data-slot="diff-viewer-copy-old"] button')!.click();
        root.querySelector<HTMLButtonElement>('[data-slot="diff-viewer-copy-new"] button')!.click();
        await fixture.whenStable();

        expect(writeText.mock.calls).toEqual([[windowsOld], [CONFIG_V2]]);

        // A precomputed diff carries only its lines, so that is what it copies.
        const fromDiff = create({ diff: computeTextDiff(windowsOld, CONFIG_V2) });
        (fromDiff.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('[data-slot="diff-viewer-copy-old"] button')!.click();
        (fromDiff.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('[data-slot="diff-viewer-copy-new"] button')!.click();
        await fromDiff.whenStable();
        expect(writeText.mock.calls.slice(-2)).toEqual([[CONFIG_V1.trimEnd()], [CONFIG_V2.trimEnd()]]);
        fixture.detectChanges();
        expect(copyLabel(root, 'new')).toBe('Copied');

        // A denied clipboard copied nothing: no button may still say it did.
        writeText.mockRejectedValue(new DOMException('denied', 'NotAllowedError'));
        root.querySelector<HTMLButtonElement>('[data-slot="diff-viewer-copy-old"] button')!.click();
        await fixture.whenStable();
        fixture.detectChanges();
        expect([copyLabel(root, 'old'), copyLabel(root, 'new')]).not.toContain('Copied');
    });

    /** UC-7 in unified mode: each change starts at its first removed line, and collapsed runs are skipped. */
    it('Alt+↓/↑ walks the changes of a unified, collapsed diff and leaves form controls their own keys', () => {
        const before = Array.from({ length: 80 }, (...[, i]) => `line ${i + 1}`);
        const after = before.map((line, i) => ([10, 60].includes(i) ? `${line} edited` : line));
        const fixture = create({ oldText: before.join('\n'), newText: after.join('\n'), mode: 'unified', context: 3 });
        const root = fixture.nativeElement as HTMLElement;
        const body = root.querySelector<HTMLElement>('[data-slot="diff-viewer-body"]')!;
        const status = () => root.querySelector('[data-slot="diff-viewer-status"]')!.textContent!.trim();
        const press = (target: HTMLElement, key: string, chord: KeyboardEventInit = {}): KeyboardEvent => {
            const event = new KeyboardEvent('keydown', { key, altKey: true, bubbles: true, cancelable: true, ...chord });
            target.dispatchEvent(event);
            fixture.detectChanges();
            return event;
        };
        const focused = () => {
            const row = document.activeElement as HTMLElement;
            return [row.dataset['change'], row.dataset['side'], lineText(row, row.dataset['side'] as 'old')];
        };

        expect(press(body, 'ArrowDown').defaultPrevented).toBe(true);
        expect(focused()).toEqual(['0', 'old', 'line 11']);
        press(body, 'ArrowDown');
        expect(focused()).toEqual(['1', 'old', 'line 61']);
        expect(status()).toBe('Change 2 of 2');
        press(body, 'ArrowUp');
        expect(focused()).toEqual(['0', 'old', 'line 11']);

        // Other chords with Alt are the OS's and assistive tech's: untouched.
        for (const chord of [{ ctrlKey: true }, { shiftKey: true }, { metaKey: true }]) {
            expect(press(body, 'ArrowDown', chord).defaultPrevented, JSON.stringify(chord)).toBe(false);
        }
        expect(status()).toBe('Change 1 of 2');

        // A text field or a combobox (a ui-select trigger) in the header keeps Alt+arrows: no navigation, nothing prevented.
        const combobox = document.createElement('button');
        combobox.setAttribute('role', 'combobox');
        for (const control of [document.createElement('input'), combobox]) {
            root.querySelector('[data-slot="diff-viewer-header"]')!.append(control);
            expect(press(control, 'ArrowDown').defaultPrevented, control.outerHTML).toBe(false);
            expect(status()).toBe('Change 1 of 2');
        }

        // More context reshapes the hunks, not the changes: the reader keeps their place.
        fixture.componentRef.setInput('context', 5);
        fixture.detectChanges();
        expect(status()).toBe('Change 1 of 2');
        press(body, 'ArrowDown');
        expect(focused()).toEqual(['1', 'old', 'line 61']);
    });

    /** UC-7, the degenerate class: nothing to navigate. */
    it('navigating a diff without changes moves nothing and announces nothing', () => {
        const fixture = create({ oldText: TS_OLD, newText: TS_OLD });
        const events: unknown[] = [];
        fixture.componentInstance.changeFocus.subscribe((event) => events.push(event));

        fixture.componentInstance.nextChange();
        fixture.componentInstance.previousChange();
        fixture.detectChanges();

        expect(events).toEqual([]);
        expect((fixture.nativeElement as HTMLElement).querySelector('[data-slot="diff-viewer-status"]')!.textContent!.trim()).toBe('');
    });

    /** T-F6: each change copies its own lines of either side; Copy as patch gives the exact unified patch. */
    it('copies one side of a change, and the whole diff as a patch the ignore options do not thin', async () => {
        const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
        // An inserted key (no original lines) and a re-indented line the view ignores.
        const reindented = CONFIG_V2.replace('  "port": 8080,', '    "port": 8080,');
        const fixture = create({ oldText: CONFIG_V1, newText: reindented, ignoreWhitespace: true, oldLabel: 'a/config.json', newLabel: 'b/config.json' });
        const root = fixture.nativeElement as HTMLElement;
        const bars = () => Array.from(root.querySelectorAll<HTMLElement>('[data-slot="diff-viewer-change-actions"]'));
        const names = (bar: HTMLElement) => Array.from(bar.querySelectorAll('button'), (b) => b.getAttribute('aria-label'));

        expect(bars().map(names)).toEqual([
            ['Copy original, change 1', 'Copy modified, change 1'],
            ['Copy modified, change 2'],
        ]);
        bars()[0].querySelector<HTMLButtonElement>('[data-slot="diff-viewer-change-copy-old"] button')!.click();
        bars()[1].querySelector<HTMLButtonElement>('[data-slot="diff-viewer-change-copy-new"] button')!.click();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(names(bars()[1])).toEqual(['Copied']);
        root.querySelector<HTMLButtonElement>('[data-slot="diff-viewer-copy-patch"] button')!.click();
        await fixture.whenStable();

        const exact = computeTextDiff(CONFIG_V1, reindented, { wordDiff: false });
        expect(writeText.mock.calls).toEqual([
            ['  "version": "2.3.1",'],
            ['    "exporter": "otlp",'],
            [formatPatch(exact.rows, exact.hunks, { oldName: 'a/config.json', newName: 'b/config.json' })],
        ]);
        expect(writeText.mock.calls[2][0]).toContain('+    "port": 8080,');

        // Identical texts have no patch: the clipboard keeps what it held, and the viewer says why.
        fixture.componentRef.setInput('newText', CONFIG_V1);
        fixture.detectChanges();
        root.querySelector<HTMLButtonElement>('[data-slot="diff-viewer-copy-patch"] button')!.click();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(writeText).toHaveBeenCalledTimes(3);
        expect(root.querySelector('[data-slot="diff-viewer-status"]')!.textContent!.trim()).toBe('No changes');
        expect(root.querySelector('[data-slot="diff-viewer-copy-patch"] button')!.getAttribute('aria-label')).toBe('Copy as patch');
    });

    /** T-F1: Ctrl+F inside the viewer opens find; matches in folded runs are counted, opened and marked. */
    it('finds text in folded unchanged runs, opens the run at the match, and walks the matches', async () => {
        const before = Array.from({ length: 80 }, (...[, i]) => `const retries${i} = ${i};`);
        const after = before.map((line, i) => (i === 40 ? line.replace(';', ' * 2;') : line));
        const fixture = create({ oldText: before.join('\n'), newText: after.join('\n'), mode: 'unified', context: 3 });
        const root = fixture.nativeElement as HTMLElement;
        const body = root.querySelector<HTMLElement>('[data-slot="diff-viewer-body"]')!;
        const bars = () => root.querySelectorAll('[data-slot="diff-viewer-collapsed"]').length;
        const field = () => root.querySelector<HTMLInputElement>('[data-slot="diff-viewer-find"] input');
        const status = () => root.querySelector('[data-slot="diff-viewer-find-status"]')!.textContent!.trim();
        const current = () => {
            const mark = root.querySelector<HTMLElement>('[data-match="current"]');
            return mark && [mark.closest<HTMLElement>('[data-slot="diff-viewer-row"]')!.dataset['line'], mark.textContent];
        };
        const settle = () => settled(fixture);
        const type = async (text: string) => {
            field()!.value = text;
            field()!.dispatchEvent(new Event('input'));
            await settle();
        };
        const press = async (key: string, init: KeyboardEventInit = {}) => {
            const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
            (document.activeElement ?? body).dispatchEvent(event);
            await settle();
            return event;
        };

        // Outside the viewer Ctrl+F stays the browser's.
        const outside = new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true, cancelable: true });
        document.body.dispatchEvent(outside);
        expect(outside.defaultPrevented).toBe(false);
        // …and so does a text field of the consumer's inside it.
        const headerField = document.createElement('input');
        root.querySelector('[data-slot="diff-viewer-header"]')!.append(headerField);
        const inField = new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true, cancelable: true });
        headerField.dispatchEvent(inField);
        expect([inField.defaultPrevented, field()]).toEqual([false, null]);

        body.focus();
        expect((await press('f', { ctrlKey: true })).defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(field());

        // retries1 and retries10..19 sit in the folded run above the change; the whole word finds one.
        await type('retries1');
        expect(status()).toBe('1 of 11');
        await press('Enter', { shiftKey: true });
        expect(status()).toBe('11 of 11');
        await press('Enter');
        expect(status()).toBe('1 of 11');
        root.querySelector<HTMLButtonElement>('[data-slot="diff-viewer-find-word"] button')!.click();
        await settle();
        expect(status()).toBe('1 of 1');
        expect(current()).toEqual(['b1', 'retries1']);
        expect(bars()).toBe(1);

        // A match on the change: the removed line, then the added one, then round to the first.
        // Leaving the run find opened folds it back, so typing never unfolds run after run.
        await type('retries40');
        expect(status()).toBe('1 of 2');
        expect(current()).toEqual(['o40', 'retries40']);
        expect(bars()).toBe(2);
        await press('Enter');
        expect([status(), current()]).toEqual(['2 of 2', ['n40', 'retries40']]);
        await press('Enter');
        expect(status()).toBe('1 of 2');
        await press('Enter', { shiftKey: true });
        expect(status()).toBe('2 of 2');
        // Enter that picks an IME candidate is the IME's.
        await press('Enter', { isComposing: true });
        expect(status()).toBe('2 of 2');

        // A mode switch (the toggle, or a resize across the breakpoint) reorders the list, not the reader's place.
        fixture.componentRef.setInput('mode', 'split');
        await settle();
        expect([status(), current()]).toEqual(['2 of 2', ['r40', 'retries40']]);
        fixture.componentRef.setInput('mode', 'unified');
        await settle();
        expect([status(), current()]).toEqual(['2 of 2', ['n40', 'retries40']]);

        // A run the reader opened themselves after find opened it stays open when find moves on.
        await type('retries1');
        expect(bars()).toBe(1);
        fixture.componentInstance.expandAll();
        await type('retries40');
        expect(bars()).toBe(0);

        await type('retries99');
        expect(status()).toBe('No results');

        // Escape closes the bar, clears the marks, and gives focus back to where find was opened.
        await type('retries1');
        await press('Escape');
        expect(field()).toBeNull();
        expect(root.querySelector('[data-match]')).toBeNull();
        expect(document.activeElement).toBe(body);

        // New texts fold every run again; reopening (Ctrl+F on a Hebrew layout reads as כ) goes back to
        // the match and opens its run, rather than counting "1 of 1" with nothing shown.
        fixture.componentRef.setInput('newText', after.map((line, i) => (i === 70 ? `${line} // tuned` : line)).join('\n'));
        await settle();
        expect(current()).toBeNull();
        expect((await press('כ', { code: 'KeyF', ctrlKey: true })).defaultPrevented).toBe(true);
        expect([status(), current()]).toEqual(['1 of 1', ['b1', 'retries1']]);

        // A header control that holds no text (a Viewed checkbox) does not keep Ctrl+F from the viewer.
        await press('Escape');
        const viewed = document.createElement('input');
        viewed.type = 'checkbox';
        root.querySelector('[data-slot="diff-viewer-header"]')!.append(viewed);
        viewed.focus();
        expect((await press('f', { ctrlKey: true })).defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(field());
    });

    /** Under ignoreCase, unified searches an unchanged row's new spelling only: a match on its old side has no twin there. */
    it('keeps the place on a mode switch when the current match has no twin in the new mode', async () => {
        const oldText = ['Retry(a);', 'x1', 'await Retry(job);', 'Retry end'].join('\n');
        const newText = ['Retry(a);', 'x2', 'await retry(job);', 'Retry end'].join('\n');
        const fixture = create({ oldText, newText, mode: 'split', ignoreCase: true });
        const root = fixture.nativeElement as HTMLElement;
        const settle = () => settled(fixture);
        const status = () => root.querySelector('[data-slot="diff-viewer-find-status"]')!.textContent!.trim();
        fixture.componentInstance.openFind();
        await settle();
        const field = root.querySelector<HTMLInputElement>('[data-slot="diff-viewer-find"] input')!;
        field.value = 'Retry';
        field.dispatchEvent(new Event('input'));
        root.querySelector<HTMLButtonElement>('[data-slot="diff-viewer-find-case"] button')!.click();
        await settle();
        fixture.componentInstance.nextMatch();
        fixture.componentInstance.nextMatch();
        await settle();
        // Split: Retry(a) old and new, then the old "await Retry", then Retry end old and new.
        expect(status()).toBe('3 of 5');
        fixture.componentRef.setInput('mode', 'unified');
        await settle();
        expect(status()).toBe('2 of 2');
    });
});

@Component({
    imports: [DiffViewerComponent, DiffViewerHeaderComponent],
    template: `
        <ui-diff-viewer [oldText]="oldText()" [newText]="newText()" [autoUnifiedBelow]="0">
            <ui-diff-viewer-header class="custom-header">
                <ng-template
                    let-summary
                    let-mode="mode"
                    let-next="nextChange"
                    let-previous="previousChange"
                    let-wrap="wrap"
                    let-toggleWrap="toggleWrap"
                    let-reviewed="reviewed"
                    let-setReviewed="setReviewed"
                    let-collapsed="collapsed"
                    let-toggleCollapsed="toggleCollapsed"
                    let-openFind="openFind"
                    let-copy="copy"
                >
                    <span data-testid="file">orders.service.ts</span>
                    <span data-testid="counts">{{ summary.added }}/{{ summary.removed }}/{{ summary.changes }} {{ mode }}</span>
                    <button type="button" data-testid="accept" (click)="next()">Accept</button>
                    <button type="button" data-testid="back" (click)="previous()">Back</button>
                    <button type="button" data-testid="wrap" (click)="toggleWrap()">{{ wrap ? 'wrapped' : 'scrolling' }}</button>
                    <button type="button" data-testid="viewed" (click)="setReviewed(!reviewed)">{{ reviewed ? 'viewed' : 'to review' }}</button>
                    <button type="button" data-testid="fold" (click)="toggleCollapsed()">{{ collapsed ? 'folded' : 'open' }}</button>
                    <button type="button" data-testid="find" (click)="openFind()">Find</button>
                    <button type="button" data-testid="patch" (click)="copy('patch')">Patch</button>
                </ng-template>
            </ui-diff-viewer-header>
        </ui-diff-viewer>
    `,
})
class CustomHeaderHost {
    readonly oldText = signal(TS_OLD);
    readonly newText = signal(TS_NEW);
}

@Component({
    imports: [DiffViewerComponent, DiffViewerHeaderComponent],
    template: `
        <ui-diff-viewer [oldText]="old" [newText]="new" [autoUnifiedBelow]="0">
            <ui-diff-viewer-header><strong data-testid="plain">Release notes</strong></ui-diff-viewer-header>
        </ui-diff-viewer>
        <ui-diff-viewer data-testid="nested" [oldText]="old" [newText]="new" [autoUnifiedBelow]="0">
            <div><ui-diff-viewer-header>never projected</ui-diff-viewer-header></div>
        </ui-diff-viewer>
    `,
})
class PlainHeaderHost {
    readonly old = TS_OLD;
    readonly new = TS_NEW;
}

describe('DiffViewerComponent custom header', () => {
    /** UC-13, plain content: a header without a template replaces the default as it is. */
    it('renders plain projected header content, and keeps the default header when the custom one is not a direct child', () => {
        const fixture = TestBed.createComponent(PlainHeaderHost);
        fixture.detectChanges();
        const [plain, nested] = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('ui-diff-viewer'));

        expect(plain.querySelector('[data-slot="diff-viewer-header"] [data-testid="plain"]')!.textContent).toBe('Release notes');
        expect(plain.querySelector('[data-slot="diff-viewer-mode"]')).toBeNull();
        // <ng-content select> projects direct children only: a wrapped header would leave no header at all.
        expect(nested.querySelector('[data-slot="diff-viewer-mode"]')).not.toBeNull();
        expect(nested.textContent).not.toContain('never projected');
    });

    /** T-18 */
    it('projected ui-diff-viewer-header replaces the default header and receives the summary context', () => {
        const fixture = TestBed.createComponent(CustomHeaderHost);
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;

        // Nothing of the default header renders beside the custom one.
        const defaults = ['mode', 'label', 'summary', 'previous', 'next', 'copy-old', 'copy-new', 'wrap', 'reviewed', 'collapse'];
        expect(defaults.filter((slot) => root.querySelector(`[data-slot="diff-viewer-${slot}"]`))).toEqual([]);
        expect(root.querySelector('[data-testid="file"]')!.textContent).toBe('orders.service.ts');
        expect(root.querySelector('[data-testid="counts"]')!.textContent).toBe('1/1/1 split');
        expect(root.querySelector('ui-diff-viewer-header [data-slot="diff-viewer-header"]')!.className).toContain('custom-header');

        fixture.componentInstance.newText.set(`${TS_NEW}// trailing note\n`);
        fixture.detectChanges();
        expect(root.querySelector('[data-testid="counts"]')!.textContent).toBe('2/1/2 split');

        // The context's navigation drives the viewer it came from.
        const status = () => root.querySelector('[data-slot="diff-viewer-status"]')!.textContent!.trim();
        root.querySelector<HTMLButtonElement>('[data-testid="accept"]')!.click();
        root.querySelector<HTMLButtonElement>('[data-testid="accept"]')!.click();
        fixture.detectChanges();
        expect(status()).toBe('Change 2 of 2');
        root.querySelector<HTMLButtonElement>('[data-testid="back"]')!.click();
        fixture.detectChanges();
        expect(status()).toBe('Change 1 of 2');

        // A new diff starts over: no stale position is announced, and "next" goes to its first change.
        fixture.componentInstance.newText.set(TS_NEW);
        fixture.detectChanges();
        expect(status()).toBe('');
        root.querySelector<HTMLButtonElement>('[data-testid="accept"]')!.click();
        fixture.detectChanges();
        expect(status()).toBe('Change 1 of 1');

        // A custom header drives wrapping and the viewed state as the default one does.
        const press = (id: string) => {
            root.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`)!.click();
            fixture.detectChanges();
            return root.querySelector(`[data-testid="${id}"]`)!.textContent;
        };
        expect(press('wrap')).toBe('wrapped');
        expect(getComputedStyle(root.querySelector('[data-slot="diff-viewer-line"]')!).whiteSpace).toBe('pre-wrap');
        expect(press('viewed')).toBe('viewed');
        expect(root.querySelector('[data-slot="diff-viewer-body"]')).toBeNull();
        expect(press('viewed')).toBe('to review');
        expect(root.querySelector('[data-slot="diff-viewer-body"]')).not.toBeNull();
        expect(press('fold')).toBe('folded');
        expect(root.querySelector('[data-slot="diff-viewer-body"]')).toBeNull();
        expect(press('fold')).toBe('open');
        expect(root.querySelector('[data-slot="diff-viewer-body"]')).not.toBeNull();

        // …and opens find and copies the patch through the same context.
        const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
        press('find');
        expect(root.querySelector('[data-slot="diff-viewer-find"]')).not.toBeNull();
        press('patch');
        expect(writeText.mock.calls[0][0]).toContain('+    for (const item of items) sum += item.price * item.quantity;');
    });
});
