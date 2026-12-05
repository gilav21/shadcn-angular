import { Component, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { computeTextDiff } from '../../lib/text-diff';
import { DiffViewerComponent } from './diff-viewer.component';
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

        root.querySelector<HTMLButtonElement>('[data-slot="diff-viewer-expand"]')!.click();
        fixture.detectChanges();
        expect(bar()).toBeNull();
        expect(shownOld()).toEqual(before.map((...[, i]) => String(i + 1)));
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
        await fromDiff.whenStable();
        expect(writeText.mock.lastCall).toEqual([CONFIG_V1.trimEnd()]);
        fixture.detectChanges();
        expect(copyLabel(root, 'new')).toBe('Copied');

        // A denied clipboard copied nothing: no button may still say it did.
        writeText.mockRejectedValue(new DOMException('denied', 'NotAllowedError'));
        root.querySelector<HTMLButtonElement>('[data-slot="diff-viewer-copy-old"] button')!.click();
        await fixture.whenStable();
        fixture.detectChanges();
        expect([copyLabel(root, 'old'), copyLabel(root, 'new')]).not.toContain('Copied');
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
});

@Component({
    imports: [DiffViewerComponent, DiffViewerHeaderComponent],
    template: `
        <ui-diff-viewer [oldText]="oldText()" [newText]="newText()" [autoUnifiedBelow]="0">
            <ui-diff-viewer-header class="custom-header">
                <ng-template let-summary let-mode="mode" let-next="nextChange" let-previous="previousChange">
                    <span data-testid="file">orders.service.ts</span>
                    <span data-testid="counts">{{ summary.added }}/{{ summary.removed }}/{{ summary.changes }} {{ mode }}</span>
                    <button type="button" data-testid="accept" (click)="next()">Accept</button>
                    <button type="button" data-testid="back" (click)="previous()">Back</button>
                </ng-template>
            </ui-diff-viewer-header>
        </ui-diff-viewer>
    `,
})
class CustomHeaderHost {
    readonly oldText = signal(TS_OLD);
    readonly newText = signal(TS_NEW);
}

describe('DiffViewerComponent custom header', () => {
    /** T-18 */
    it('projected ui-diff-viewer-header replaces the default header and receives the summary context', () => {
        const fixture = TestBed.createComponent(CustomHeaderHost);
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;

        expect(root.querySelector('[data-slot="diff-viewer-mode"]')).toBeNull();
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
    });
});
