import { Component, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, onTestFinished } from 'vitest';
import { cdp, page, userEvent } from 'vitest/browser';
import type { DiffAuthor, DiffThread } from '../../lib/diff-review';
import { computeTextDiff, type TextDiff } from '../../lib/text-diff';
import { DiffViewerComponent } from './diff-viewer.component';
import { selectedCode } from './diff-viewer.copy';
import type { DiffThreadCreateEvent, DiffThreadLayout, DiffViewerMode } from './diff-viewer.types';
import { DiffViewerHeaderComponent } from './sub/diff-viewer-header.component';

const nextFrame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    await nextFrame();
    await nextFrame();
    fixture.detectChanges();
}

/**
 * Switches Chromium's touch emulation, which is what flips `(pointer: coarse)`
 * — `Emulation.setEmulatedMedia` silently ignores the `pointer` feature.
 */
async function emulateTouch(enabled: boolean): Promise<void> {
    await cdp().send('Emulation.setTouchEmulationEnabled', { enabled, maxTouchPoints: 1 });
}

/** An 80-line module with an edit at each end: the second change sits far below the fold. */
const LONG_OLD = Array.from({ length: 80 }, (...[, i]) => `export const setting${i} = ${i};`);
const LONG_NEW = LONG_OLD.map((line, i) => (i === 1 || i === 78 ? line.replace(';', ' * 2;') : line));

/** Real Hebrew release notes: prose, so each line takes its own direction. */
const NOTES_OLD = 'גרסה 2.4 כוללת שיפורי ביצועים.\nהתמיכה בדפדפנים ישנים הוסרה.\nתודה לכל התורמים!\n';
const NOTES_NEW = 'גרסה 2.5 כוללת שיפורי ביצועים ותיקוני באגים.\nהתמיכה בדפדפנים ישנים הוסרה.\nתודה לכל התורמים!\n';

@Component({
    imports: [DiffViewerComponent],
    template: `
        <div [attr.dir]="dir()" [style.width.px]="width()">
            <ui-diff-viewer
                [oldText]="oldText()"
                [newText]="newText()"
                [diff]="diff()"
                [language]="language()"
                [collapseUnchanged]="collapseUnchanged()"
                [lineNumbers]="lineNumbers()"
                [commentable]="commentable()"
                [currentUser]="reader"
                [(mode)]="mode"
                (changeFocus)="focusEvents.push($event)"
            />
        </div>
    `,
})
class Host {
    readonly dir = signal<'ltr' | 'rtl'>('ltr');
    readonly lineNumbers = signal(true);
    readonly commentable = signal(false);
    readonly reader: DiffAuthor = { id: 'dana', name: 'Dana Levi', kind: 'person' };
    readonly width = signal<number | null>(null);
    readonly oldText = signal(LONG_OLD.join('\n'));
    readonly newText = signal(LONG_NEW.join('\n'));
    readonly diff = signal<TextDiff | undefined>(undefined);
    readonly language = signal<string | undefined>('typescript');
    readonly collapseUnchanged = signal(false);
    readonly mode = signal<DiffViewerMode>('split');
    readonly focusEvents: { index: number; total: number }[] = [];
}

/**
 * The body scrolls sideways and carries every row with it: all rows are one width, at least as
 * wide as their text, and no line is a scroller of its own.
 */
function expectOneSidewaysScroll(viewer: HTMLElement): void {
    // A virtualized body scrolls inside its virtual-scroll, which sits within the body section.
    const body = viewer.querySelector<HTMLElement>('[data-slot="virtual-scroll"]') ?? viewer.querySelector<HTMLElement>('[data-slot="diff-viewer-body"]')!;
    // scrollWidth counts clipped overflow too: the reader can only reach it if the body scrolls.
    expect(body.scrollWidth).toBeGreaterThan(body.clientWidth);
    expect(getComputedStyle(body).overflowX).toBe('auto');
    const lines = Array.from(viewer.querySelectorAll<HTMLElement>('[data-slot="diff-viewer-line"]'));
    expect(lines.filter((line) => line.scrollWidth > line.clientWidth + 1 || getComputedStyle(line).overflowX !== 'visible')).toEqual([]);
    const widths = Array.from(viewer.querySelectorAll('[data-slot="diff-viewer-row"]'), (row) => Math.round(row.getBoundingClientRect().width));
    expect(new Set(widths).size).toBe(1);
}

async function render(setup: (host: Host) => void = () => undefined) {
    const fixture = TestBed.createComponent(Host);
    setup(fixture.componentInstance);
    await settle(fixture);
    const root = fixture.nativeElement as HTMLElement;
    return { fixture, host: fixture.componentInstance, root, viewer: root.querySelector<HTMLElement>('[data-slot="diff-viewer"]')! };
}

describe('DiffViewerComponent (browser)', () => {
    let initialViewport: readonly [number, number] = [0, 0];

    // A desktop viewport by default: the runner's iframe is narrower than the 640px split breakpoint.
    beforeEach(async () => {
        initialViewport = [innerWidth, innerHeight];
        await page.viewport(1024, 768);
    });

    afterEach(async () => {
        await emulateTouch(false);
        document.documentElement.classList.remove('dark');
        await page.viewport(initialViewport[0], initialViewport[1]);
    });

    /** T-15 */
    it('next/previous change moves focus, scrolls into view, and updates the live region', async () => {
        const { fixture, host, root, viewer } = await render();
        const status = () => root.querySelector('[data-slot="diff-viewer-status"]')!;
        const focusedChange = () => (document.activeElement as HTMLElement | null)?.dataset['change'];

        expect(status().getAttribute('aria-live')).toBe('polite');
        root.querySelector<HTMLButtonElement>('[data-slot="diff-viewer-next"] button')!.click();
        await settle(fixture);
        expect(focusedChange()).toBe('0');
        expect(status().textContent!.trim()).toBe('Change 1 of 2');
        // Where it landed stays marked without focus: a tap on a touch screen draws no focus ring.
        const outline = (change: string) => getComputedStyle(root.querySelector(`[data-change="${change}"]`)!).outlineStyle;
        (document.activeElement as HTMLElement).blur();
        expect([outline('0'), outline('1')]).toEqual(['solid', 'none']);

        // Without Alt, or with another arrow, the keys stay the page's.
        viewer.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
        viewer.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', altKey: true, bubbles: true }));
        await settle(fixture);
        expect(status().textContent!.trim()).toBe('Change 1 of 2');

        viewer.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, bubbles: true }));
        await settle(fixture);
        expect(focusedChange()).toBe('1');
        expect(status().textContent!.trim()).toBe('Change 2 of 2');
        expect([outline('0'), outline('1')]).toEqual(['none', 'solid']);
        const rect =(document.activeElement as HTMLElement).getBoundingClientRect();
        expect(rect.top).toBeGreaterThanOrEqual(0);
        expect(rect.bottom).toBeLessThanOrEqual(innerHeight);

        // At the last change "next" stays put.
        viewer.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, bubbles: true }));
        await settle(fixture);
        expect(focusedChange()).toBe('1');

        viewer.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', altKey: true, bubbles: true }));
        await settle(fixture);
        expect(focusedChange()).toBe('0');

        root.querySelector<HTMLButtonElement>('[data-slot="diff-viewer-previous"] button')!.click();
        await settle(fixture);
        expect(focusedChange()).toBe('0');
        expect(host.focusEvents).toEqual([
            { index: 0, total: 2 },
            { index: 1, total: 2 },
            { index: 1, total: 2 },
            { index: 0, total: 2 },
            { index: 0, total: 2 },
        ]);

        // The body is a tab stop, so the keys work even when the header has no control to focus.
        const body = root.querySelector<HTMLElement>('[data-slot="diff-viewer-body"]')!;
        body.focus();
        expect(document.activeElement).toBe(body);
        body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, bubbles: true }));
        await settle(fixture);
        expect(focusedChange()).toBe('1');
    });

    /** T-17 */
    it('20k-line diff: computes < 150 ms p95 (3 passes, best p95) and renders ≤ 300 row elements', async () => {
        const before = Array.from({ length: 20_000 }, (...[, i]) => `    const value${i} = compute(${i}, options.scale * ${i % 97});`);
        const after = before.map((line, i) => (i % 100 === 37 ? line.replace('compute', 'computeFast') : line));
        const oldText = before.join('\n');
        const newText = after.join('\n');

        const passes: number[] = [];
        let diff = computeTextDiff(oldText, newText);
        for (let pass = 0; pass < 3; pass++) {
            const times: number[] = [];
            for (let run = 0; run < 10; run++) {
                const started = performance.now();
                diff = computeTextDiff(oldText, newText);
                times.push(performance.now() - started);
            }
            times.sort((a, b) => a - b);
            passes.push(times[Math.ceil(times.length * 0.95) - 1]);
        }
        expect(diff.summary).toEqual({ added: 200, removed: 200, changes: 200 });
        expect(Math.min(...passes), `p95 per pass: ${passes.join(', ')}`).toBeLessThan(150);

        const { fixture, host, root } = await render((h) => {
            h.oldText.set('');
            h.newText.set('');
            h.diff.set(diff);
            h.collapseUnchanged.set(false);
        });
        const rowCount = () => root.querySelectorAll('[data-slot="diff-viewer-row"]').length;
        expect(root.querySelector('[data-slot="diff-viewer-body"]')!.hasAttribute('data-virtual')).toBe(true);
        expect(rowCount()).toBeGreaterThan(0);
        expect(rowCount()).toBeLessThanOrEqual(300);

        const body = root.querySelector<HTMLElement>('[data-slot="virtual-scroll"]')!;
        body.scrollTop = body.scrollHeight / 2;
        body.dispatchEvent(new Event('scroll'));
        await settle(fixture);
        const numbers = Array.from(
            root.querySelectorAll('[data-slot="diff-viewer-line-number"][data-side="old"]'),
            (cell) => Number(cell.textContent),
        );
        expect(rowCount()).toBeLessThanOrEqual(300);
        expect(Math.max(...numbers)).toBeGreaterThan(5_000);

        // The first change is far above the rendered window: navigation scrolls it in, then focuses it.
        root.querySelector<HTMLButtonElement>('[data-slot="diff-viewer-next"] button')!.click();
        await settle(fixture);
        expect((document.activeElement as HTMLElement).dataset['change']).toBe('0');

        // A change thousands of rows below anything rendered (only estimated heights in between)
        // is still reached, focused and shown.
        const deep = computeTextDiff(oldText, before.map((line, i) => (i === 15_000 || i === 19_990 ? `${line} // moved` : line)).join('\n'));
        host.diff.set(deep);
        await settle(fixture);
        root.querySelector<HTMLElement>('[data-slot="virtual-scroll"]')!.scrollTop = 0;
        await settle(fixture);
        for (const change of ['0', '1']) {
            root.querySelector<HTMLButtonElement>('[data-slot="diff-viewer-next"] button')!.click();
            await settle(fixture);
            await settle(fixture);
            const focused = document.activeElement as HTMLElement;
            expect(focused.dataset['change']).toBe(change);
            expect(focused.textContent).toContain('// moved');
            const scroller = root.querySelector<HTMLElement>('[data-slot="virtual-scroll"]')!.getBoundingClientRect();
            const rect = focused.getBoundingClientRect();
            expect(rect.top).toBeGreaterThanOrEqual(scroller.top - 1);
            expect(rect.bottom).toBeLessThanOrEqual(scroller.bottom + 1);
            // Centred, not just brought to an edge, so the change lands where the eye is. The
            // second change sits 10 lines from the end, where no scroll can centre it.
            if (change === '0') {
                expect(Math.abs(rect.top + rect.height / 2 - (scroller.top + scroller.height / 2))).toBeLessThanOrEqual(rect.height);
            }
        }

        // Two quick presses from the top: the first navigation's pending retry must not take
        // scroll and focus back from the second one.
        host.diff.set(computeTextDiff(oldText, before.map((line, i) => (i === 15_000 || i === 19_990 ? `${line} // moved` : line)).join('\n')));
        await settle(fixture);
        root.querySelector<HTMLElement>('[data-slot="virtual-scroll"]')!.scrollTop = 0;
        await settle(fixture);
        const next = root.querySelector<HTMLButtonElement>('[data-slot="diff-viewer-next"] button')!;
        next.click();
        next.click();
        for (let frame = 0; frame < 4; frame++) await settle(fixture);
        expect((document.activeElement as HTMLElement).dataset['change']).toBe('1');
        expect(root.querySelector('[data-slot="diff-viewer-status"]')!.textContent!.trim()).toBe('Change 2 of 2');
    });

    /** T-F6 */
    it('a selection copies code without signs, numbers or prefixes, and a split selection keeps to one column', async () => {
        const { fixture, host, root } = await render();
        const body = root.querySelector<HTMLElement>('[data-slot="diff-viewer-body"]')!;
        const row = (i: number) => root.querySelectorAll<HTMLElement>('[data-slot="diff-viewer-row"]')[i];
        const line = (i: number, side: string) => row(i).querySelector<HTMLElement>(`[data-side="${side}"] [data-slot="diff-viewer-line"]`)!;
        /** The text node and offset `offset` characters into a line painted as several token spans. */
        const textPoint = (element: HTMLElement, offset: number): [Node, number] => {
            const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
            let left = offset;
            for (let node = walker.nextNode(); node; node = walker.nextNode()) {
                const length = node.textContent!.length;
                if (left <= length) return [node, left];
                left -= length;
            }
            throw new Error(`offset ${offset} is past the line`);
        };
        /** Select from `offset` into line `from` to `endOffset` into line `to`, then copy as Ctrl+C would. */
        const copySelection = (from: HTMLElement, offset: number, to: HTMLElement, endOffset: number): string => {
            const [start, startOffset] = textPoint(from, offset);
            const [end, endAt] = textPoint(to, endOffset);
            document.getSelection()!.setBaseAndExtent(start, startOffset, end, endAt);
            const event = new ClipboardEvent('copy', { clipboardData: new DataTransfer(), bubbles: true, cancelable: true });
            from.dispatchEvent(event);
            return event.clipboardData!.getData('text/plain');
        };

        // Split: pressed in the old column, the new one can no longer be selected, and a drag that
        // ends over the new column still copies only old lines.
        // No change detection in between: without zone.js it runs after the mousedown that starts
        // the selection, so the column must be pinned by the press itself.
        line(0, 'old').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
        const userSelect = (side: string) => getComputedStyle(row(1).querySelector(`[data-slot="diff-viewer-cell"][data-side="${side}"]`)!).userSelect;
        expect([userSelect('old'), userSelect('new')]).toEqual(['auto', 'none']);
        expect(copySelection(line(0, 'old'), 7, line(2, 'new'), 5)).toBe([LONG_OLD[0].slice(7), LONG_OLD[1], LONG_OLD[2]].join('\n'));

        // A press on the new side's line number pins the new column, and a selection anchored there copies it.
        const gutter = row(1).querySelector<HTMLElement>('[data-slot="diff-viewer-line-number"][data-side="new"]')!;
        gutter.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
        expect([userSelect('old'), userSelect('new')]).toEqual(['none', 'auto']);
        expect(copySelection(gutter, 0, line(2, 'new'), 12)).toBe(`${LONG_NEW[1]}\n${LONG_NEW[2].slice(0, 12)}`);

        // A press on the copy bar above a change (it spans both columns) pins the column under the pointer.
        const bar = root.querySelector<HTMLElement>('[data-slot="diff-viewer-change-actions"]')!;
        const oldCell = row(1).querySelector('[data-slot="diff-viewer-cell"][data-side="old"]')!.getBoundingClientRect();
        bar.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: oldCell.left + 10, clientY: bar.getBoundingClientRect().top + 2 }));
        expect([userSelect('old'), userSelect('new')]).toEqual(['auto', 'none']);
        // Right to left, without line numbers and with each line's "+" (hidden, with no box, once
        // navigation took the tab stop away from the first line): still the column under the pointer.
        host.dir.set('rtl');
        host.lineNumbers.set(false);
        host.commentable.set(true);
        await settle(fixture);
        root.querySelector<HTMLButtonElement>('[data-slot="diff-viewer-next"] button')!.click();
        await settle(fixture);
        const rtlBar = root.querySelector<HTMLElement>('[data-slot="diff-viewer-change-actions"]')!;
        const newCell = row(1).querySelector('[data-slot="diff-viewer-cell"][data-side="new"]')!.getBoundingClientRect();
        rtlBar.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: newCell.left + 10, clientY: rtlBar.getBoundingClientRect().top + 2 }));
        expect([userSelect('old'), userSelect('new')]).toEqual(['none', 'auto']);
        host.dir.set('ltr');
        host.lineNumbers.set(true);
        host.commentable.set(false);
        await settle(fixture);

        // Firefox hands over one range per row where a selection crosses the unselectable column:
        // each line is clipped against the range that covers it.
        const rangeOver = (element: HTMLElement, from: number, to: number) => {
            const range = document.createRange();
            range.setStart(...textPoint(element, from));
            range.setEnd(...textPoint(element, to));
            return range;
        };
        const perRow = [rangeOver(line(0, 'old'), 7, LONG_OLD[0].length), rangeOver(line(1, 'old'), 0, LONG_OLD[1].length), rangeOver(line(2, 'old'), 0, 5)];
        expect(selectedCode(perRow, body, 'old')).toBe([LONG_OLD[0].slice(7), LONG_OLD[1], LONG_OLD[2].slice(0, 5)].join('\n'));

        // Unified: removed and added lines alike, with no −/+ signs and no "Removed line 2:" prefix.
        host.mode.set('unified');
        await settle(fixture);
        expect(body.dataset['selectSide']).toBeUndefined();
        const copied = copySelection(line(0, 'both'), 0, line(3, 'both'), LONG_OLD[2].length);
        expect(copied).toBe([LONG_OLD[0], LONG_OLD[1], LONG_NEW[1], LONG_OLD[2]].join('\n'));

        // A selection reaching outside the viewer is the page's to copy.
        const outside = document.createElement('p');
        outside.textContent = 'Release notes';
        root.prepend(outside);
        document.getSelection()!.setBaseAndExtent(outside.firstChild!, 0, ...textPoint(line(1, 'old'), 3));
        const event = new ClipboardEvent('copy', { clipboardData: new DataTransfer(), bubbles: true, cancelable: true });
        line(1, 'old').dispatchEvent(event);
        expect(event.defaultPrevented).toBe(false);
    });

    /** T-F1 */
    it('find opens a folded run and scrolls the virtual body to a match it had not rendered', async () => {
        const before = Array.from({ length: 20_000 }, (...[, i]) => `    const value${i} = compute(${i});`);
        const after = before.map((line, i) => (i === 100 || i === 19_990 ? line.replace('compute', 'computeFast') : line));
        const { fixture, root } = await render((h) => {
            h.oldText.set(before.join('\n'));
            h.newText.set(after.join('\n'));
            h.collapseUnchanged.set(true);
        });
        const body = () => root.querySelector('[data-slot="diff-viewer-body"]')!;
        expect(body().hasAttribute('data-virtual')).toBe(false);

        root.querySelector<HTMLButtonElement>('[data-slot="diff-viewer-find-toggle"] button')!.click();
        await settle(fixture);
        const field = root.querySelector<HTMLInputElement>('[data-slot="diff-viewer-find"] input')!;
        expect(document.activeElement).toBe(field);
        field.value = 'value15000 ';
        field.dispatchEvent(new Event('input'));
        for (let frame = 0; frame < 4; frame++) await settle(fixture);

        // Both sides of the unchanged row match; the run around it is open and the body virtual.
        expect(root.querySelector('[data-slot="diff-viewer-find-status"]')!.textContent!.trim()).toBe('1 of 2');
        expect(body().hasAttribute('data-virtual')).toBe(true);
        const mark = root.querySelector<HTMLElement>('[data-match="current"]')!;
        expect(mark.textContent).toBe('value15000 ');
        const scroller = root.querySelector('[data-slot="virtual-scroll"]')!.getBoundingClientRect();
        const rect = mark.getBoundingClientRect();
        expect(rect.top).toBeGreaterThanOrEqual(scroller.top - 1);
        expect(rect.bottom).toBeLessThanOrEqual(scroller.bottom + 1);
        expect(document.activeElement).toBe(field);

        // A one-word search over the whole file stops counting at the cap, and says so.
        field.value = 'value';
        field.dispatchEvent(new Event('input'));
        await settle(fixture);
        expect(root.querySelector('[data-slot="diff-viewer-find-status"]')!.textContent!.trim()).toBe('1 of 5000+');
    });

    /** T-17, the threshold: up to 1,000 rendered lines are a plain list, past it the body is virtualized. */
    it('virtualizes only above 1,000 rendered lines', async () => {
        const module = (count: number) => Array.from({ length: count }, (...[, i]) => `export const flag${i} = ${i % 2 === 0};`);
        const edit = (lines: string[]) => lines.map((line, i) => (i === 500 ? line.replace('flag', 'option') : line)).join('\n');
        const { fixture, host, root } = await render((h) => {
            h.oldText.set(module(1000).join('\n'));
            h.newText.set(edit(module(1000)));
        });
        const virtualized = () => root.querySelector('[data-slot="virtual-scroll"]') !== null;
        expect(root.querySelectorAll('[data-slot="diff-viewer-row"]')).toHaveLength(1000);
        expect(virtualized()).toBe(false);

        // The last line is wider than the viewer and far outside the rendered window: the rows
        // that are rendered still take its width, so the shared sideways scroll reaches it.
        const table = `export const TABLE = [${Array.from({ length: 200 }, (...[, i]) => i * 7).join(', ')}];`;
        host.oldText.set(`${module(1001).join('\n')}\n${table}`);
        host.newText.set(`${edit(module(1001))}\n${table}`);
        await settle(fixture);
        expect(virtualized()).toBe(true);
        expect(root.querySelectorAll('[data-slot="diff-viewer-row"]').length).toBeLessThanOrEqual(300);
        expect(root.textContent).not.toContain('export const TABLE');
        expectOneSidewaysScroll(root.querySelector<HTMLElement>('[data-slot="diff-viewer"]')!);

        // A wide (CJK) line in the window is wider than its character count: every row still takes it.
        const note = `// ${'漢字かな'.repeat(150)}`;
        host.oldText.set(`${note}\n${module(1001).join('\n')}`);
        host.newText.set(`${note}\n${edit(module(1001))}`);
        await settle(fixture);
        expect(root.textContent).toContain('漢字かな');
        expectOneSidewaysScroll(root.querySelector<HTMLElement>('[data-slot="diff-viewer"]')!);
    });

    /** T-19 */
    it('RTL: prose lines get dir=auto, code rows dir=ltr, gutter on the inline-start side', async () => {
        const { fixture, host, root } = await render((h) => {
            h.dir.set('rtl');
            h.oldText.set(NOTES_OLD);
            h.newText.set(NOTES_NEW);
            h.language.set(undefined);
        });
        const lines = () => Array.from(root.querySelectorAll('[data-slot="diff-viewer-line"]'));
        expect(lines().length).toBeGreaterThan(0);
        expect(lines().every((line) => line.getAttribute('dir') === 'auto')).toBe(true);

        // Under rtl the old side's number sits to the right of its text.
        const row = root.querySelector('[data-slot="diff-viewer-row"]')!;
        const gutter = row.querySelector('[data-slot="diff-viewer-line-number"][data-side="old"]')!.getBoundingClientRect();
        const code = row.querySelector('[data-side="old"] [data-slot="diff-viewer-line"]')!.getBoundingClientRect();
        expect(gutter.left).toBeGreaterThanOrEqual(code.right - 1);
        // …and the old side itself is the inline-start (right) half.
        const newCode = row.querySelector('[data-side="new"] [data-slot="diff-viewer-line"]')!.getBoundingClientRect();
        expect(code.left).toBeGreaterThan(newCode.left);

        host.oldText.set(LONG_OLD.join('\n'));
        host.newText.set(LONG_NEW.join('\n'));
        host.language.set('typescript');
        await settle(fixture);
        expect(lines().length).toBeGreaterThan(0);
        expect(lines().every((line) => line.getAttribute('dir') === 'ltr')).toBe(true);
    });

    /** T-20 */
    it('below 640px split renders as unified and the host does not overflow the viewport', async () => {
        await page.viewport(320, 700);
        // The first synchronous render already knows the width: a phone never paints a split frame.
        const first = TestBed.createComponent(Host);
        first.detectChanges();
        expect((first.nativeElement as HTMLElement).querySelector<HTMLElement>('[data-slot="diff-viewer"]')!.dataset['mode']).toBe('unified');
        first.destroy();

        // A minified line far wider than the phone: the body scrolls every row sideways as one;
        // no line scrolls on its own.
        const route = (i: number): string => `{path:"p${i}",load:()=>import("./p${i}")}`;
        const minified = 'export const routes=[' + Array.from({ length: 60 }, (...[, i]) => route(i)).join(',') + '];';
        const { fixture, host, viewer } = await render((h) => {
            h.oldText.set(`${LONG_OLD.join('\n')}\n${minified}`);
            h.newText.set(`${LONG_NEW.join('\n')}\n${minified.replace('p59', 'p60')}`);
        });
        expectOneSidewaysScroll(viewer);

        expect(host.mode()).toBe('split');
        expect(viewer.dataset['mode']).toBe('unified');
        // Only unified can render, so the toggle is hidden whatever the binding.
        expect(viewer.querySelector('[data-slot="diff-viewer-mode"]')).toBeNull();
        expect(viewer.getBoundingClientRect().right).toBeLessThanOrEqual(320);
        expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(320);

        // Bound to unified on a phone, the toggle stays hidden too: there is no other layout to pick.
        host.mode.set('unified');
        await settle(fixture);
        expect(viewer.querySelector('[data-slot="diff-viewer-mode"]')).toBeNull();
        host.mode.set('split');

        await page.viewport(1024, 768);
        await settle(fixture);
        expect(viewer.dataset['mode']).toBe('split');
        // Side by side, the minified line is still wider than its half, and the halves meet at
        // the same x on every row.
        expectOneSidewaysScroll(viewer);
        const dividers = Array.from(viewer.querySelectorAll('[data-slot="diff-viewer-cell"][data-side="new"]'), (cell) =>
            Math.round(cell.getBoundingClientRect().left),
        );
        expect(new Set(dividers).size).toBe(1);
    });

    /** T-21 */
    it('interactive controls are ≥ 44×44 px under pointer: coarse', async () => {
        await emulateTouch(true);
        const { root } = await render((host) => host.collapseUnchanged.set(true));
        const controls = Array.from(
            root.querySelectorAll<HTMLElement>(
                '[data-slot="diff-viewer"] button',
            ),
        );
        expect(controls.length).toBeGreaterThanOrEqual(9);
        const small = controls
            .map((control) => ({ slot: control.closest('[data-slot]:not([data-slot="button"])')?.getAttribute('data-slot'), rect: control.getBoundingClientRect() }))
            .filter(({ rect }) => rect.width < 44 || rect.height < 44);
        expect(small).toEqual([]);
    });

    /** T-22 */
    it('added/removed backgrounds resolve from --diff-* variables in light and dark', async () => {
        // A replaced word on each side, so both word tints are painted.
        const { fixture, root } = await render((h) => {
            h.oldText.set('const retries = 3;\nconst timeoutMs = 1000;');
            h.newText.set('const retries = 3;\nconst timeoutMs = 2500;');
        });
        const painted = {
            add: () => root.querySelector<HTMLElement>('[data-slot="diff-viewer-cell"][data-kind="add"]')!,
            remove: () => root.querySelector<HTMLElement>('[data-slot="diff-viewer-cell"][data-kind="remove"]')!,
            'add-word': () => root.querySelector<HTMLElement>('[data-slot="diff-viewer-cell"][data-kind="add"] [data-changed]')!,
            'remove-word': () => root.querySelector<HTMLElement>('[data-slot="diff-viewer-cell"][data-kind="remove"] [data-changed]')!,
        };
        const kinds = Object.keys(painted) as (keyof typeof painted)[];
        const background = (kind: keyof typeof painted) => getComputedStyle(painted[kind]()).backgroundColor;

        const defaults: Record<string, string[]> = {};
        for (const theme of ['light', 'dark']) {
            document.documentElement.classList.toggle('dark', theme === 'dark');
            await settle(fixture);
            defaults[theme] = kinds.map(background);
            expect(defaults[theme], theme).not.toContain('rgba(0, 0, 0, 0)');
            // An override set on an ancestor, as a theme would, reaches every tint in both themes:
            // a theme-only palette class would win over it here.
            kinds.forEach((kind, i) => root.style.setProperty(`--diff-${kind}-bg`, `rgb(${i + 1}, 2, 3)`));
            expect(kinds.map(background), theme).toEqual(kinds.map((...[, i]) => `rgb(${i + 1}, 2, 3)`));
            kinds.forEach((kind) => root.style.removeProperty(`--diff-${kind}-bg`));
        }
        // The defaults follow the theme tokens: --destructive differs per theme, so the removed tints do.
        // (This theme defines no --success, so the added tints use the same fallback in both.)
        expect(defaults['dark'][1]).not.toBe(defaults['light'][1]);
        expect(defaults['dark'][3]).not.toBe(defaults['light'][3]);
    });
});

/** A reader who may comment on a highlighted module or on prose, and the threads they post. */
@Component({
    imports: [DiffViewerComponent],
    template: `
        <div [attr.dir]="dir()" [style.width.px]="width()">
            <ui-diff-viewer
                [oldText]="oldText()"
                [newText]="newText()"
                [diff]="diff()"
                [language]="language()"
                [collapseUnchanged]="false"
                [mode]="mode()"
                [commentable]="commentable()"
                [ignoreWhitespace]="ignoreWhitespace()"
                [lineNumbers]="lineNumbers()"
                [currentUser]="reader"
                [agents]="agents"
                (threadCreate)="created.push($event)"
            />
        </div>
    `,
})
class CommentHost {
    readonly dir = signal<'ltr' | 'rtl'>('ltr');
    readonly width = signal<number | null>(null);
    readonly oldText = signal(LONG_OLD.slice(0, 6).join('\n'));
    readonly newText = signal(LONG_NEW.slice(0, 6).join('\n'));
    readonly diff = signal<TextDiff | undefined>(undefined);
    readonly language = signal<string | undefined>('typescript');
    readonly mode = signal<DiffViewerMode>('unified');
    readonly commentable = signal(true);
    readonly ignoreWhitespace = signal(false);
    readonly lineNumbers = signal(true);
    readonly reader: DiffAuthor = { id: 'gil', name: 'Gil Avraham', kind: 'person' };
    readonly agents: readonly DiffAuthor[] = [{ id: 'review-bot', name: 'Review bot with a long name for a phone', kind: 'agent', agent: { product: 'Claude Code' } }];
    readonly created: DiffThreadCreateEvent[] = [];
}

/** Where `element` is on screen; it must be rendered. */
function rectOf(element: Element | null | undefined): DOMRect {
    if (!element) throw new Error('not rendered');
    return element.getBoundingClientRect();
}

/** The text node and offset `offset` characters into a line painted as several token spans. */
function textPoint(element: Element, offset: number): [Node, number] {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    let left = offset;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const length = node.textContent?.length ?? 0;
        if (left <= length) return [node, left];
        left -= length;
    }
    // An empty line has no text node: its only point is its start.
    if (offset === 0) return [element, 0];
    throw new Error(`offset ${offset} is past the line`);
}

describe('DiffViewerComponent new threads (browser)', () => {
    let initialViewport: readonly [number, number] = [0, 0];

    beforeEach(async () => {
        initialViewport = [innerWidth, innerHeight];
        await page.viewport(1024, 768);
    });

    afterEach(async () => {
        await emulateTouch(false);
        document.getSelection()?.removeAllRanges();
        await page.viewport(initialViewport[0], initialViewport[1]);
    });

    async function renderComments(setup: (host: CommentHost) => void = () => undefined) {
        const fixture = TestBed.createComponent(CommentHost);
        setup(fixture.componentInstance);
        await settle(fixture);
        const root = fixture.nativeElement as HTMLElement;
        /** The code of line `n` on `side`, in the cell that shows it. */
        const line = (side: 'old' | 'new', n: number): Element => {
            const found = root.querySelector(`[data-slot="diff-viewer-cell"][data-${side}-line="${n}"] [data-slot="diff-viewer-line"]`);
            if (!found) throw new Error(`no ${side} line ${n}`);
            return found;
        };
        /** Select as a reader drags, then wait for the selection's "Comment" button. */
        const select = async (from: Element, offset: number, to: Element, endOffset: number): Promise<HTMLButtonElement | null> => {
            document.getSelection()?.setBaseAndExtent(...textPoint(from, offset), ...textPoint(to, endOffset));
            await new Promise((resolve) => setTimeout(resolve, 0));
            await settle(fixture);
            return root.querySelector<HTMLButtonElement>('[data-slot="diff-viewer-selection-comment"] button');
        };
        /** Press "Comment", write, and post with Ctrl+Enter; returns the anchor posted. */
        const post = async (button: HTMLButtonElement | null, text: string) => {
            if (!button) throw new Error('no Comment button');
            await userEvent.click(button);
            await settle(fixture);
            const field = root.querySelector<HTMLTextAreaElement>('[data-slot="diff-viewer-new-thread"] textarea');
            if (!field) throw new Error('no composer');
            expect(document.activeElement).toBe(field);
            field.value = text;
            field.dispatchEvent(new Event('input'));
            field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }));
            await settle(fixture);
            return fixture.componentInstance.created.at(-1)?.anchor;
        };
        return { fixture, host: fixture.componentInstance, root, line, select, post };
    }

    /** T-10, UC-3 */
    it('offers "Comment" on a selection once writing turns on, after a press made before it', async () => {
        const { fixture, host, root, line, select } = await renderComments((comments) => comments.commentable.set(false));
        const body = root.querySelector('[data-slot="diff-viewer-body"]');
        body?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
        document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
        host.commentable.set(true);
        await settle(fixture);
        expect(await select(line('new', 2), 0, line('new', 2), 5)).not.toBeNull();

        // An engine without the Popover API (Safari 16, Firefox before 125) knows no ':popover-open' either.
        document.getSelection()?.removeAllRanges();
        await settle(fixture);
        const { matches } = Element.prototype;
        const showPopover = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'showPopover');
        Object.defineProperty(HTMLElement.prototype, 'showPopover', { value: undefined, configurable: true });
        Element.prototype.matches = function (this: Element, selectors: string): boolean {
            if (selectors.includes(':popover-open')) throw new DOMException(`'${selectors}' is not a valid selector`, 'SyntaxError');
            return matches.call(this, selectors);
        };
        onTestFinished(() => {
            Element.prototype.matches = matches;
            if (showPopover) Object.defineProperty(HTMLElement.prototype, 'showPopover', showPopover);
        });
        expect(await select(line('new', 3), 0, line('new', 3), 5)).not.toBeNull();
    });

    /** A server's `collapsed` placeholder stands for lines the diff does not hold: no thread can take them in. */
    it('offers "Comment" only on a selection a thread can start on, never across a collapsed placeholder', async () => {
        const lines = Array.from({ length: 8 }, (...[, i]) => `export const step${i + 1} = ${i + 1};`);
        const sent = computeTextDiff(lines.join('\n'), lines.map((text, i) => (i === 1 ? text.replace(';', ' * 2;') : text)).join('\n'));
        const folded = sent.rows.findIndex((row) => row.newNo === 4);
        const placeholder = { kind: 'collapsed' as const, oldLine: '⋯ 3 lines', newLine: '⋯ 3 lines', oldNo: 4, newNo: 4, count: 3 };
        const { line, select } = await renderComments((setup) => {
            setup.diff.set({ ...sent, rows: [...sent.rows.slice(0, folded), placeholder, ...sent.rows.slice(folded + 3)] });
        });
        expect(await select(line('new', 3), 0, line('new', 3), 6)).not.toBeNull();
        expect(await select(line('new', 3), 0, line('new', 7), 6)).toBeNull();
    });

    it('anchors a thread to exactly the selected text: columns from the line\'s text, across lines, in one split column, and in RTL prose', async () => {
        const { fixture, host, root, line, select, post } = await renderComments();
        // Highlighted code, from inside the added line to inside the unchanged line below it.
        const spacer = document.createElement('div');
        spacer.style.height = '3000px';
        document.body.append(spacer);
        onTestFinished(() => spacer.remove());
        const button = await select(line('new', 2), 13, line('new', 3), 12);
        const end = (): number => document.getSelection()?.getRangeAt(0).getBoundingClientRect().bottom ?? 0;
        // Beside the selection's end, below its last line, and still there once the page scrolls.
        expect(rectOf(button).top - end()).toBeGreaterThanOrEqual(-1);
        expect(rectOf(button).top - end()).toBeLessThanOrEqual(12);
        const [buttonBefore, textBefore] = [rectOf(button).top, end()];
        scrollBy(0, 40);
        await new Promise((resolve) => setTimeout(resolve, 50));
        await settle(fixture);
        const moved = textBefore - end();
        expect(moved).toBeGreaterThan(0);
        const shown = (): HTMLButtonElement | null => root.querySelector<HTMLButtonElement>('[data-slot="diff-viewer-selection-comment"] button');
        expect(Math.abs(buttonBefore - rectOf(shown()).top - moved)).toBeLessThanOrEqual(1);
        // Scrolled off the screen while the diff still shows, the button goes; scrolled back, it comes back.
        scrollBy(0, end() + 8);
        await new Promise((resolve) => setTimeout(resolve, 50));
        await settle(fixture);
        expect([rectOf(root.querySelector('[data-slot="diff-viewer-body"]')).bottom > 0, shown()]).toEqual([true, null]);
        scrollTo(0, 0);
        await new Promise((resolve) => setTimeout(resolve, 50));
        await settle(fixture);
        expect(await post(shown(), 'Rename both?')).toEqual({ side: 'new', startLine: 2, endLine: 3, startColumn: 13, endColumn: 12, text: `${LONG_NEW[1]}\n${LONG_NEW[2]}` });
        expect(document.getSelection()?.isCollapsed).toBe(true);

        // Whole lines carry no columns.
        expect(await post(await select(line('new', 4), 0, line('new', 5), LONG_NEW[4].length), 'Both unused.')).toEqual({
            side: 'new',
            startLine: 4,
            endLine: 5,
            text: `${LONG_NEW[3]}\n${LONG_NEW[4]}`,
        });

        // A triple-click ends at the next block, here the bar above a change: still that line.
        const bar = root.querySelector('[data-slot="diff-viewer-change-actions"]');
        if (!bar) throw new Error('no change bar');
        expect(await post(await select(line('new', 1), 0, bar, 0), 'Why this import?')).toEqual({ side: 'new', startLine: 1, endLine: 1, text: LONG_NEW[0] });

        // From an unchanged line into a removed one: the side the selection ends on.
        expect(await post(await select(line('old', 1), 0, line('old', 2), 10), 'Why remove it?')).toEqual({
            side: 'old',
            startLine: 1,
            endLine: 2,
            endColumn: 10,
            text: `${LONG_OLD[0]}\n${LONG_OLD[1]}`,
        });

        // Split: the original column, even where the drag ends over the other one.
        host.mode.set('split');
        await settle(fixture);
        line('old', 2).dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
        // Mid-drag no button: it would land under the pointer. It shows once the press ends.
        expect(await select(line('old', 2), 7, line('new', 3), 5)).toBeNull();
        document.dispatchEvent(new PointerEvent('pointerup'));
        await settle(fixture);
        const released = root.querySelector<HTMLButtonElement>('[data-slot="diff-viewer-selection-comment"] button');
        // Pressing it keeps the selection it is about.
        const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
        released?.dispatchEvent(press);
        expect(press.defaultPrevented).toBe(true);
        expect(await post(released, 'Was it const before?')).toEqual({
            side: 'old',
            startLine: 2,
            endLine: 3,
            startColumn: 7,
            text: `${LONG_OLD[1]}\n${LONG_OLD[2]}`,
        });

        // RTL prose: offsets count the text as stored, whatever order it shows in.
        host.oldText.set(NOTES_OLD);
        host.newText.set(NOTES_NEW);
        host.language.set(undefined);
        host.mode.set('unified');
        host.dir.set('rtl');
        await settle(fixture);
        const first = NOTES_NEW.split('\n')[0];
        const from = first.indexOf('ותיקוני');
        const rtlButton = await select(line('new', 1), from, line('new', 1), first.length - 1);
        expect(rectOf(rtlButton).left).toBeGreaterThanOrEqual(0);
        expect(rectOf(rtlButton).right).toBeLessThanOrEqual(innerWidth);
        expect(await post(rtlButton, 'Which bugs?')).toEqual({ side: 'new', startLine: 1, endLine: 1, startColumn: from, endColumn: first.length - 1, text: first });

        // Ignoring whitespace, an unchanged line shows the new text: an offset into it says nothing
        // about the old line, so that end anchors the whole line.
        host.dir.set('ltr');
        host.language.set('typescript');
        host.ignoreWhitespace.set(true);
        host.oldText.set('function total() {\n\treturn sum();\n\tlog();\n}');
        host.newText.set('function total() {\n    return sum();\n}');
        await settle(fixture);
        expect(await post(await select(line('old', 2), 8, line('old', 3), 3), 'Was the log needed?')).toEqual({
            side: 'old',
            startLine: 2,
            endLine: 3,
            endColumn: 3,
            text: '\treturn sum();\n\tlog();',
        });
        // And at the other end: from a removed line into an unchanged one below it.
        host.oldText.set('function total() {\n\tlog();\n\treturn sum();\n}');
        await settle(fixture);
        expect(await post(await select(line('old', 2), 1, line('old', 3), 8), 'Why log first?')).toEqual({
            side: 'old',
            startLine: 2,
            endLine: 3,
            startColumn: 1,
            text: '\tlog();\n\treturn sum();',
        });

        // A triple-click ends where the next line starts: an empty line there is not part of it.
        host.ignoreWhitespace.set(false);
        host.oldText.set('alpha\n\nomega');
        host.newText.set('alpha\n\nomega!');
        await settle(fixture);
        expect(await post(await select(line('new', 1), 0, line('new', 2), 0), 'Rename?')).toEqual({ side: 'new', startLine: 1, endLine: 1, text: 'alpha' });

        // A selection ending at the bottom of the screen keeps its button on screen above that edge.
        const above = document.createElement('div');
        above.style.height = '2000px';
        root.prepend(above);
        await settle(fixture);
        scrollBy(0, rectOf(line('new', 1)).bottom - innerHeight + 2);
        expect(rectOf(await select(line('new', 1), 0, line('new', 1), 3)).bottom).toBeLessThanOrEqual(innerHeight);
        above.remove();
        scrollTo(0, 0);
        document.getSelection()?.removeAllRanges();
        await settle(fixture);

        // A browser that cannot measure a range (jsdom, in a consumer's tests) shows no button, and does not throw.
        const measure = Object.getOwnPropertyDescriptor(Range.prototype, 'getClientRects');
        Object.defineProperty(Range.prototype, 'getClientRects', { value: undefined, configurable: true });
        try {
            expect(await select(line('new', 1), 0, line('new', 1), 3)).toBeNull();
        } finally {
            if (measure) Object.defineProperty(Range.prototype, 'getClientRects', measure);
        }

        // Text outside the viewer is not code to comment on; nor is any without writing.
        const outside = document.createElement('p');
        outside.textContent = 'Release notes';
        root.prepend(outside);
        expect(await select(outside, 0, outside, 7)).toBeNull();
        host.commentable.set(false);
        expect(await select(line('new', 1), 0, line('new', 1), 5)).toBeNull();
    });

    /** T-10, T-11 */
    it('shows a line\'s "+" on hover for a mouse, on a tap for a finger at 44 px, and fits the composer in 320 px', async () => {
        const { fixture, host, root, line, select } = await renderComments((setup) => setup.width.set(320));
        const plusOf = (n: number): HTMLElement | null =>
            line('new', n).closest('[data-slot="diff-viewer-cell"]')?.querySelector<HTMLElement>('[data-slot="diff-viewer-add-comment"]') ?? null;
        const shows = (n: number): string | undefined => {
            const button = plusOf(n);
            return button ? getComputedStyle(button).visibility : undefined;
        };
        expect(shows(4)).toBe('hidden');
        await userEvent.hover(line('new', 4));
        expect(shows(4)).toBe('visible');
        expect([rectOf(plusOf(4)).width, rectOf(plusOf(4)).height]).toEqual([20, 20]);
        // Not text: a selection over the row copies no "+".
        expect(getComputedStyle(plusOf(4) as HTMLElement).userSelect).toBe('none');
        await userEvent.unhover(line('new', 4));
        // A mouse release chooses no row: the "+" is the pointer's to show.
        line('new', 3).dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'mouse' }));
        await settle(fixture);
        expect(shows(3)).toBe('hidden');
        // Without line numbers there is no gutter: a mouse comments by selecting.
        host.lineNumbers.set(false);
        await settle(fixture);
        await userEvent.hover(line('new', 4));
        expect(plusOf(4) && getComputedStyle(plusOf(4) as HTMLElement).display).toBe('none');
        await userEvent.unhover(line('new', 4));
        host.lineNumbers.set(true);
        await settle(fixture);

        await emulateTouch(true);
        await page.viewport(320, 640);
        await settle(fixture);
        line('new', 4).dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch' }));
        await settle(fixture);
        expect([shows(3), shows(4)]).toEqual(['hidden', 'visible']);
        expect(Math.min(rectOf(plusOf(4)).width, rectOf(plusOf(4)).height)).toBeGreaterThanOrEqual(44);
        // Over its own line, not the gutter or the column before it.
        expect(rectOf(plusOf(4)).left).toBeGreaterThanOrEqual(rectOf(plusOf(4)?.closest('[data-slot="diff-viewer-cell"]')).left - 0.5);
        // A long-press that selected text chose no row; nor does navigating to a change.
        await select(line('new', 3), 0, line('new', 3), 6);
        line('new', 3).dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch' }));
        await settle(fixture);
        expect(shows(3)).toBe('hidden');
        document.getSelection()?.removeAllRanges();
        root.querySelector<HTMLButtonElement>('[data-slot="diff-viewer-next"] button')?.click();
        await settle(fixture);
        const current = line('old', 2).closest('[data-slot="diff-viewer-cell"]')?.querySelector('[data-slot="diff-viewer-add-comment"]');
        if (!(current instanceof HTMLElement)) throw new Error('no current "+"');
        // A finger cannot hit it over the text, but the keyboard still reaches it, and then it shows.
        const middle = (): [number, number] => [rectOf(current).left + rectOf(current).width / 2, rectOf(current).top + rectOf(current).height / 2];
        expect(document.elementFromPoint(...middle())).not.toBe(current);
        current.focus();
        await settle(fixture);
        expect([current.matches(':focus-visible'), document.elementFromPoint(...middle())]).toEqual([true, current]);
        current.blur();
        // Long-press selects a word: the "Comment" beside it takes a finger too.
        const comment = rectOf(await select(line('new', 3), 7, line('new', 3), 12));
        expect(Math.min(comment.width, comment.height)).toBeGreaterThanOrEqual(44);
        // A selection ending past the screen's edge keeps its button on screen.
        expect(rectOf(await select(line('new', 2), 0, line('new', 2), LONG_NEW[1].length)).right).toBeLessThanOrEqual(innerWidth);
        document.getSelection()?.removeAllRanges();

        await userEvent.click(plusOf(4) as HTMLElement);
        await settle(fixture);
        // The tap's row is done with once its thread starts: its "+" is the tab stop now, but not
        // drawn over the line the tap left hovered.
        const tapped = rectOf(plusOf(4));
        expect(document.elementFromPoint(tapped.left + tapped.width / 2, tapped.top + tapped.height / 2)).not.toBe(plusOf(4));
        const viewer = rectOf(root.querySelector('[data-slot="diff-viewer"]'));
        const section = root.querySelector<HTMLElement>('[data-slot="diff-viewer-new-thread"]');
        if (!section) throw new Error('no composer');
        const box = rectOf(section);
        expect([box.left >= viewer.left - 0.5, box.right <= viewer.right + 0.5]).toEqual([true, true]);
        await expectComposerFits(fixture, section);
    });

    /** The composer fits its section, with its buttons and its `@` list of agents at a finger's size. */
    async function expectComposerFits(fixture: ComponentFixture<CommentHost>, section: HTMLElement): Promise<void> {
        expect(section.scrollWidth).toBeLessThanOrEqual(section.clientWidth);
        const field = section.querySelector('textarea');
        if (!field) throw new Error('no composer');
        await userEvent.type(field, '@');
        await settle(fixture);
        const option = section.querySelector<HTMLElement>('[data-slot="diff-viewer-mention"]');
        if (!option) throw new Error('no @ list');
        expect(section.scrollWidth).toBeLessThanOrEqual(section.clientWidth);
        const small = Array.from(section.querySelectorAll('button')).filter((button) => button.getBoundingClientRect().height < 44);
        expect(small).toEqual([]);
        // A tap picks the agent without taking focus from the text.
        await userEvent.click(option);
        await settle(fixture);
        expect([field.value, document.activeElement]).toEqual(['@Review bot with a long name for a phone ', field]);
    }

    it('hides the selection\'s "Comment" once a virtual body recycles the row the selection starts in', async () => {
        const long = Array.from({ length: 1200 }, (...[, i]) => `export const setting${i} = ${i};`);
        const { fixture, root, line, select } = await renderComments((setup) => {
            setup.oldText.set(long.join('\n'));
            setup.newText.set(long.map((text, i) => (i === 3 ? text.replace(';', ' * 2;') : text)).join('\n'));
        });
        const port = root.querySelector<HTMLElement>('[data-slot="virtual-scroll"]');
        // An end on a rendered item that is no row (the bar above a change) is no stranded end.
        const bar = root.querySelector('[data-slot="diff-viewer-change-actions"]');
        if (!bar) throw new Error('no change bar');
        expect(await select(line('new', 3), 0, bar, 0)).not.toBeNull();
        // Selected text scrolled out of the body's view, though still rendered, takes its button along.
        expect(await select(line('new', 3), 5, line('new', 4), 6)).not.toBeNull();
        port?.scrollTo({ top: rectOf(line('new', 3)).height * 8 });
        for (let frame = 0; frame < 3; frame++) await settle(fixture);
        expect(root.querySelector('[data-new-line="4"]')).not.toBeNull();
        expect(root.querySelector('[data-slot="diff-viewer-selection-comment"]')).toBeNull();
        port?.scrollTo({ top: 0 });
        for (let frame = 0; frame < 3; frame++) await settle(fixture);
        // Scrolled back into view, the same selection has its button again.
        expect(root.querySelector('[data-slot="diff-viewer-selection-comment"]')).not.toBeNull();

        expect(await select(line('new', 3), 5, line('new', 20), 6)).not.toBeNull();
        // Far enough that row 3 is recycled, near enough that the selection's end still shows.
        port?.scrollTo({ top: rectOf(line('new', 3)).height * 15 });
        for (let frame = 0; frame < 3; frame++) await settle(fixture);
        expect([root.querySelector('[data-new-line="3"]'), root.querySelector('[data-new-line="20"]') !== null]).toEqual([null, true]);
        // Its anchor would now be whatever rows the shrunk range still covers.
        expect(root.querySelector('[data-slot="diff-viewer-selection-comment"]')).toBeNull();
    });
});

const DANA: DiffAuthor = { id: 'dana', name: 'Dana Levi', kind: 'person' };

/** An open thread on new line `line` of `lines`, one message per body. */
function railThread(id: string, lines: readonly string[], line: number, bodies: readonly string[]): DiffThread {
    return {
        id,
        anchor: { side: 'new', startLine: line, endLine: line, text: lines[line - 1] },
        state: 'open',
        messages: bodies.map((body, i) => ({ id: `${id}-${i}`, author: DANA, body, createdAt: '2026-12-10T09:00:00Z' })),
    };
}

/** A review in the rail layout, at a width the test sets. */
@Component({
    imports: [DiffViewerComponent],
    template: `
        <div [attr.dir]="dir()" [style.width.px]="width()">
            <ui-diff-viewer
                [oldText]="oldText()"
                [newText]="newText()"
                language="typescript"
                mode="unified"
                [collapseUnchanged]="collapse()"
                [threads]="threads()"
                [threadLayout]="layout()"
                commentable
                [currentUser]="reader"
            />
        </div>
    `,
})
class RailHost {
    readonly dir = signal<'ltr' | 'rtl'>('ltr');
    readonly width = signal(1200);
    readonly layout = signal<DiffThreadLayout>('rail');
    readonly collapse = signal(false);
    readonly oldText = signal(LONG_OLD.slice(0, 14).join('\n'));
    readonly newText = signal(LONG_NEW.slice(0, 14).join('\n'));
    readonly threads = signal<readonly DiffThread[]>([
        railThread('rename', LONG_NEW, 2, ['Doubling here changes every caller.']),
        railThread('caller', LONG_NEW, 3, ['This one reads setting1.', 'It still does, after the change.']),
        railThread('later', LONG_NEW, 10, ['Unrelated: could this be a constant?']),
    ]);
    readonly reader: DiffAuthor = { id: 'gil', name: 'Gil Avraham', kind: 'person' };
}

describe('DiffViewerComponent rail (browser)', () => {
    let initialViewport: readonly [number, number] = [0, 0];

    beforeEach(async () => {
        initialViewport = [innerWidth, innerHeight];
        await page.viewport(1400, 900);
    });

    afterEach(async () => {
        await page.viewport(...initialViewport);
    });

    async function renderRail(setup: (host: RailHost) => void = () => undefined) {
        const fixture = TestBed.createComponent(RailHost);
        setup(fixture.componentInstance);
        await settle(fixture);
        await settle(fixture);
        const root = fixture.nativeElement as HTMLElement;
        const row = (n: number): Element | null => root.querySelector(`[data-slot="diff-viewer-cell"][data-new-line="${n}"]`)?.closest('[data-slot="diff-viewer-row"]') ?? null;
        const railed = (id: string): Element | null =>
            root.querySelector(`[data-slot="diff-viewer-thread"][data-thread="${id}"]`)?.closest('[data-slot="diff-viewer-rail-thread"]') ?? null;
        /** The numbers of the rail marker level with new line `n`, if it has one. */
        const marker = (n: number): string | undefined => {
            const line = row(n);
            const markers = Array.from(root.querySelectorAll('[data-slot="diff-viewer-rail-marker"]'));
            return line ? (markers.find((mark) => Math.abs(rectOf(mark).top - rectOf(line).top) <= 3)?.textContent ?? undefined) : undefined;
        };
        return { fixture, host: fixture.componentInstance, root, row, railed, marker };
    }

    /** T-14, UC-18 */
    it('puts threads beside their lines, numbered as their lines\' markers, stacked without overlap, and inline below autoInlineBelow', async () => {
        const { fixture, host, root, row, railed, marker } = await renderRail();
        const code = rectOf(root.querySelector('[data-slot="diff-viewer-lines"]'));
        expect(root.querySelector('[data-slot="diff-viewer-thread-line"]')).toBeNull();
        // Beside its line: level with it, in a column after the code.
        expect(Math.abs(rectOf(railed('rename')).top - rectOf(row(2)).top)).toBeLessThanOrEqual(1);
        expect(rectOf(railed('rename')).left).toBeGreaterThanOrEqual(code.right - 0.5);
        // The next line's thread would overlap it: it is pushed down below it.
        expect(rectOf(railed('caller')).top).toBeGreaterThan(rectOf(row(3)).top + 1);
        expect(rectOf(railed('caller')).top).toBeGreaterThanOrEqual(rectOf(railed('rename')).bottom + 7.5);
        expect(rectOf(railed('later')).top).toBeGreaterThanOrEqual(Math.max(rectOf(row(10)).top, rectOf(railed('caller')).bottom + 7.5) - 0.5);
        // Each line has a marker level with it, at the rail's edge, not over its code, with its thread's number.
        expect([marker(2), marker(3), marker(10), marker(4)]).toEqual(['1', '2', '3', undefined]);
        expect(rectOf(root.querySelector('[data-slot="diff-viewer-rail-marker"]')).left).toBeGreaterThanOrEqual(code.right - 0.5);
        expect(['rename', 'caller', 'later'].map((id) => railed(id)?.querySelector('[data-slot="diff-viewer-rail-number"]')?.textContent)).toEqual(['1', '2', '3']);
        expect(rectOf(root.querySelector('[data-slot="diff-viewer-body"]')).bottom).toBeGreaterThanOrEqual(rectOf(railed('later')).bottom - 0.5);
        const lineHeight = rectOf(row(1)).height;
        // Rows inside a thread (its markdown may hold a diff of its own) are not the code's.
        const stray = document.createElement('div');
        stray.dataset['slot'] = 'diff-viewer-row';
        stray.dataset['line'] = (row(2) as HTMLElement).dataset['line'];
        railed('caller')?.querySelector('[data-slot="diff-viewer-thread"]')?.append(stray);
        host.threads.set([...host.threads()]);
        await settle(fixture);
        await settle(fixture);
        expect(Math.abs(rectOf(railed('rename')).top - rectOf(row(2)).top)).toBeLessThanOrEqual(1);
        stray.remove();
        // A thread that grows with no render (an image loading in its markdown) still pushes the next one down.
        const image = document.createElement('div');
        image.style.height = '200px';
        railed('rename')?.querySelector('[data-slot="diff-viewer-thread"]')?.append(image);
        await expect.poll(() => rectOf(railed('caller')).top >= rectOf(railed('rename')).bottom + 7.5).toBe(true);
        image.remove();
        await settle(fixture);

        // A reply grows a thread: the ones below it move down with it.
        const before = rectOf(railed('later')).top;
        const [rename, caller, later] = host.threads();
        host.threads.set([{ ...rename, messages: [...rename.messages, ...caller.messages] }, caller, later]);
        await settle(fixture);
        await settle(fixture);
        expect(rectOf(railed('caller')).top).toBeGreaterThanOrEqual(rectOf(railed('rename')).bottom + 7.5);
        expect(rectOf(railed('later')).top).toBeGreaterThan(before);

        // A thread being started opens in the rail, beside its line, unnumbered, its field focused.
        row(6)?.querySelector<HTMLButtonElement>('[data-slot="diff-viewer-add-comment"]')?.click();
        await settle(fixture);
        await settle(fixture);
        const composer = root.querySelector('[data-slot="diff-viewer-new-thread"]');
        expect(composer?.closest('[data-slot="diff-viewer-rail"]')).not.toBeNull();
        expect(document.activeElement).toBe(composer?.querySelector('textarea'));
        expect(rectOf(composer).top).toBeGreaterThanOrEqual(rectOf(row(6)).top - 0.5);
        expect(composer?.closest('[data-slot="diff-viewer-rail-thread"]')?.querySelector('[data-slot="diff-viewer-rail-number"]')).toBeNull();
        expect(marker(6)).toBeUndefined();
        composer?.querySelector('textarea')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

        // A thread whose line is hidden in a folded run (an anchor past the file's end falls back to
        // the last line) follows the run's bar, in the rail too.
        host.oldText.set(LONG_OLD.slice(0, 40).join('\n'));
        host.newText.set(LONG_NEW.slice(0, 40).join('\n'));
        host.collapse.set(true);
        host.threads.set([...host.threads(), { ...railThread('gone', LONG_NEW, 1, ['Was this removed?']), anchor: { side: 'new', startLine: 60, endLine: 60, text: 'gone' }, outdated: true }]);
        await settle(fixture);
        await settle(fixture);
        const bars = Array.from(root.querySelectorAll('[data-slot="diff-viewer-collapsed"]'));
        expect(row(40)).toBeNull();
        const bar = rectOf(bars.at(-1));
        expect(rectOf(railed('gone')).top).toBeGreaterThanOrEqual(bar.top - 0.5);
        const markers = Array.from(root.querySelectorAll('[data-slot="diff-viewer-rail-marker"]'));
        expect(markers.find((mark) => Math.abs(rectOf(mark).top - bar.top) <= 3)?.textContent).toBe('4');
        host.collapse.set(false);

        // Right to left, the rail is on the left of the code.
        host.dir.set('rtl');
        await settle(fixture);
        await settle(fixture);
        expect(rectOf(railed('rename')).right).toBeLessThanOrEqual(rectOf(root.querySelector('[data-slot="diff-viewer-lines"]')).left + 0.5);
        expect(Math.abs(rectOf(railed('rename')).top - rectOf(row(2)).top)).toBeLessThanOrEqual(1);

        // Narrower than autoInlineBelow (900): the threads render inline, under their lines.
        host.width.set(800);
        await settle(fixture);
        await settle(fixture);
        expect(root.querySelector('[data-slot="diff-viewer-rail"]')).toBeNull();
        expect(root.querySelectorAll('[data-slot="diff-viewer-thread-line"] [data-slot="diff-viewer-thread"]')).toHaveLength(4);
        expect(root.querySelector('[data-slot="diff-viewer-rail-marker"]')).toBeNull();
        // The taller rail had not stretched the lines beside it: they are as tall as inline.
        expect(rectOf(row(1)).height).toBe(lineHeight);

        // A rail with no threads left holds the body to its lines again.
        host.width.set(1200);
        host.threads.set([]);
        await settle(fixture);
        await settle(fixture);
        expect(rectOf(root.querySelector('[data-slot="diff-viewer-body"]')).bottom).toBeLessThanOrEqual(rectOf(root.querySelector('[data-slot="diff-viewer-lines"]')).bottom + 1);
    });

    /** T-14 */
    it('scrolls long lines sideways beside the rail, from the keyboard too, and keeps focus when the rail falls back inline', async () => {
        const { fixture, host, root, row, railed } = await renderRail((setup) =>
            setup.newText.set([...LONG_NEW.slice(0, 11), `export const wide = '${'x'.repeat(300)}';`, ...LONG_NEW.slice(12, 14)].join('\n')),
        );
        const lines = root.querySelector<HTMLElement>('[data-slot="diff-viewer-lines"]');
        if (!lines) throw new Error('no lines');
        // The lines are the scroll region, not the body. Chrome focuses a scroller by itself; other browsers need the tab stop.
        expect([root.querySelector('[data-slot="diff-viewer-body"]')?.hasAttribute('tabindex'), lines.getAttribute('tabindex')]).toEqual([false, '0']);
        // One region named "Changes": the lines, not the body around them too.
        expect([lines.getAttribute('role'), lines.getAttribute('aria-label'), root.querySelector('[data-slot="diff-viewer-body"]')?.getAttribute('aria-label')]).toEqual(['region', 'Changes', null]);
        lines.focus();
        await userEvent.keyboard('{ArrowRight}');
        await expect.poll(() => lines.scrollLeft).toBeGreaterThan(0);
        expect(rectOf(railed('rename')).left).toBeGreaterThanOrEqual(rectOf(lines).right - 0.5);
        // Falling back inline while the lines hold focus: the body, the scroll region again, takes it.
        host.width.set(800);
        await settle(fixture);
        await settle(fixture);
        expect(document.activeElement).toBe(root.querySelector('[data-slot="diff-viewer-body"]'));

        // A thread or a composer moving between its line and the rail keeps focus.
        const frame = (): HTMLElement | null => root.querySelector('[data-thread="rename"] [data-slot="diff-viewer-thread-frame"]');
        frame()?.focus();
        host.width.set(1200);
        for (let pass = 0; pass < 3; pass++) await settle(fixture);
        expect([document.activeElement, document.activeElement?.closest('[data-slot="diff-viewer-rail"]') != null]).toEqual([frame(), true]);
        host.width.set(800);
        for (let pass = 0; pass < 3; pass++) await settle(fixture);
        expect([document.activeElement, document.activeElement?.closest('[data-slot="diff-viewer-rail"]')]).toEqual([frame(), null]);
        row(6)?.querySelector<HTMLButtonElement>('[data-slot="diff-viewer-add-comment"]')?.click();
        for (let pass = 0; pass < 2; pass++) await settle(fixture);
        host.width.set(1200);
        for (let pass = 0; pass < 3; pass++) await settle(fixture);
        expect(document.activeElement?.closest('[data-slot="diff-viewer-rail"] [data-slot="diff-viewer-new-thread"]')).not.toBeNull();
    });

    /** T-10 beside a rail */
    it('keeps a selection dragged from the code into the rail from taking in the code after it', async () => {
        const { fixture, root, row, railed } = await renderRail();
        const code = row(2)?.querySelector('[data-slot="diff-viewer-cell"][data-new-line="2"] [data-slot="diff-viewer-line"]');
        const prose = railed('rename')?.querySelector('[data-slot="diff-viewer-thread"] p');
        if (!code || !prose) throw new Error('not rendered');
        document.getSelection()?.setBaseAndExtent(...textPoint(code, 4), ...textPoint(prose, 3));
        await new Promise((resolve) => setTimeout(resolve, 0));
        await settle(fixture);
        expect(root.querySelector('[data-slot="diff-viewer-selection-comment"]')).toBeNull();
        // Copied as the browser shows it: the viewer does not turn it into code from line 2 to the end.
        const copied = new DataTransfer();
        const copy = new ClipboardEvent('copy', { clipboardData: copied, bubbles: true, cancelable: true });
        code.dispatchEvent(copy);
        expect(copy.defaultPrevented).toBe(false);
        document.getSelection()?.removeAllRanges();
    });

    /** Press "next thread" `times` times, then wait until thread `id` holds focus. */
    async function nextThreadTo(fixture: ComponentFixture<RailHost>, root: HTMLElement, times: number, id: string): Promise<void> {
        const button = root.querySelector<HTMLButtonElement>('[data-slot="diff-viewer-next-thread"] button');
        for (let press = 0; press < times; press++) button?.click();
        for (let frame = 0; frame < 8 && !document.activeElement?.closest(`[data-thread="${id}"]`); frame++) await settle(fixture);
    }

    /** T-14 */
    it('places only the threads of the rendered lines of a virtual body, moves them as it scrolls, and navigates to one far down', async () => {
        const long = Array.from({ length: 1200 }, (...[, i]) => `export const setting${i} = ${i};`);
        const changed = long.map((text, i) => (i === 2 || i === 1099 ? text.replace(';', ' * 2;') : text));
        const replies = ['Why double it?', 'Every caller doubles too.', 'Then the name should say so.', 'Renaming in the next commit.', 'Thanks.'];
        const { fixture, host, root, row, railed, marker } = await renderRail((setup) => {
            setup.oldText.set(long.join('\n'));
            setup.newText.set(changed.join('\n'));
            setup.threads.set([
                railThread('near', changed, 3, ['Why double it?']),
                railThread('tall', changed, 600, replies),
                railThread('below', changed, 601, ['Same here.']),
                railThread('far', changed, 1100, ['And here?']),
                ...[1198, 1199, 1200].map((n) => railThread(`end${n}`, changed, n, replies.slice(0, 3))),
            ]);
        });
        const port = root.querySelector<HTMLElement>('[data-slot="virtual-scroll"]');
        if (!port) throw new Error('not virtual');
        expect([railed('near') !== null, railed('far')]).toEqual([true, null]);
        expect(Math.abs(rectOf(railed('near')).top - rectOf(row(3)).top)).toBeLessThanOrEqual(1);
        // Scrolled, it stays beside its line, in the same frame: the rail moves with the scroll, not a render later.
        port.scrollTop = 30;
        port.dispatchEvent(new Event('scroll'));
        expect(Math.abs(rectOf(railed('near')).top - rectOf(row(3)).top)).toBeLessThanOrEqual(1);
        // And it never shows outside the body.
        const rail = rectOf(root.querySelector('[data-slot="diff-viewer-rail"]'));
        expect(rail.bottom).toBeLessThanOrEqual(rectOf(port).bottom + 0.5);

        const scrollBy = async (delta: number): Promise<void> => {
            port.scrollTop += delta;
            port.dispatchEvent(new Event('scroll'));
            for (let frame = 0; frame < 3; frame++) await settle(fixture);
        };
        // A tall thread whose line scrolls out of the rendered window stays while any of it is on
        // screen, and still pushes the thread below it down.
        await scrollBy(599 * rectOf(row(3)).height - 100 - port.scrollTop);
        expect(Math.abs(rectOf(railed('tall')).top - rectOf(row(600)).top)).toBeLessThanOrEqual(1);
        await scrollBy(rectOf(railed('tall')).bottom - rectOf(port).top - 40);
        expect(row(600)).toBeNull();
        // Its line is gone, and its marker with it.
        expect(Array.from(root.querySelectorAll('[data-slot="diff-viewer-rail-marker"]')).map((mark) => mark.textContent)).not.toContain('2');
        expect(Math.abs(rectOf(railed('tall')).bottom - rectOf(port).top - 40)).toBeLessThanOrEqual(2);
        expect(rectOf(railed('below')).top).toBeGreaterThanOrEqual(rectOf(railed('tall')).bottom + 7.5);

        await nextThreadTo(fixture, root, 4, 'far');
        expect(document.activeElement).toBe(railed('far')?.querySelector('[data-slot="diff-viewer-thread-frame"]'));
        expect(Math.abs(rectOf(railed('far')).top - rectOf(row(1100)).top)).toBeLessThanOrEqual(1);
        expect(railed('near')).toBeNull();
        expect(marker(1100)).toBe('4');

        // A thread stacked far below its line, past the last line: navigation scrolls the body to it.
        await nextThreadTo(fixture, root, 3, 'end1200');
        expect(document.activeElement).toBe(railed('end1200')?.querySelector('[data-slot="diff-viewer-thread-frame"]'));
        await settle(fixture);
        const end = rectOf(railed('end1200'));
        expect([end.top >= rectOf(port).top - 0.5, end.bottom <= rectOf(port).bottom + 0.5]).toEqual([true, true]);
        // And scrolling to the end shows it too: the body makes room below the last line.
        await scrollBy(-port.scrollTop);
        for (let pass = 0; pass < 3; pass++) await scrollBy(port.scrollHeight);
        expect(rectOf(railed('end1200')).bottom).toBeLessThanOrEqual(rectOf(port).bottom + 0.5);

        // Falling back inline moves the focused thread into the virtual body: it keeps focus there.
        railed('end1200')?.querySelector<HTMLElement>('[data-slot="diff-viewer-thread-frame"]')?.focus();
        host.width.set(800);
        for (let pass = 0; pass < 4; pass++) await settle(fixture);
        expect(document.activeElement?.closest('[data-slot="virtual-scroll"] [data-thread="end1200"]')).not.toBeNull();
    });
});

/** A bare viewer with `inputs`, split kept at any width (these tests are not about the fallback). */
function viewer(inputs: Record<string, unknown>): ComponentFixture<DiffViewerComponent> {
    const fixture = TestBed.createComponent(DiffViewerComponent);
    fixture.componentRef.setInput('autoUnifiedBelow', 0);
    for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
    fixture.detectChanges();
    return fixture;
}

const TS_OLD = 'export function total(items: Item[]): number {\n    let sum = 0;\n    for (const item of items) sum += item.price;\n    return sum;\n}\n';
const TS_NEW = 'export function total(items: Item[]): number {\n    let sum = 0;\n    for (const item of items) sum += item.price * item.quantity;\n    return sum;\n}\n';

@Component({
    imports: [DiffViewerComponent, DiffViewerHeaderComponent],
    template: `
        <ui-diff-viewer [oldText]="oldText" [newText]="newText" [autoUnifiedBelow]="0">
            <ui-diff-viewer-header>
                <ng-template let-wrap="wrap" let-toggleWrap="toggleWrap">
                    <button type="button" data-testid="wrap" (click)="toggleWrap()">{{ wrap ? 'wrapped' : 'scrolling' }}</button>
                </ng-template>
            </ui-diff-viewer-header>
        </ui-diff-viewer>
    `,
})
class CustomHeaderWrapHost {
    readonly oldText = TS_OLD;
    readonly newText = TS_NEW;
}

describe('DiffViewerComponent wrapping and paint (browser)', () => {
    it('a custom header wraps the lines through its context, as the default toggle does', () => {
        const fixture = TestBed.createComponent(CustomHeaderWrapHost);
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        const button = root.querySelector<HTMLButtonElement>('[data-testid="wrap"]')!;
        const lineWraps = () => getComputedStyle(root.querySelector('[data-slot="diff-viewer-line"]')!).whiteSpace === 'pre-wrap';
        expect([button.textContent, lineWraps()]).toEqual(['scrolling', false]);
        button.click();
        fixture.detectChanges();
        expect([button.textContent, lineWraps()]).toEqual(['wrapped', true]);
    });

    it('the wrap toggle flips wrapping, says so with aria-pressed, emits wrapChange, and yields to a new [wrap]', () => {
        const fixture = viewer({ oldText: TS_OLD, newText: TS_NEW });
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
        expect(lineWraps()).toBe(true);
        fixture.componentRef.setInput('wrap', false);
        fixture.detectChanges();
        expect([toggle().getAttribute('aria-pressed'), lineWraps()]).toEqual(['false', false]);
    });

    /** T-13: syntax colour and diff tint as painted. */
    it('paints a token colour over the row tint, and a changed word tint over its token colour', () => {
        const fixture = viewer({ oldText: 'const retries = 3;\nexport const LIMIT = 10;\n', newText: 'const retries = 3;\nexport const LIMIT = 25;\n', language: 'ts' });
        const host = fixture.nativeElement as HTMLElement;
        const newSide = () => host.querySelector('[data-slot="diff-viewer-row"][data-kind="modify"] [data-side="new"] [data-slot="diff-viewer-line"]')!;
        host.style.setProperty('--diff-add-bg', 'rgb(1, 2, 3)');
        host.style.setProperty('--diff-add-word-bg', 'rgb(4, 5, 6)');
        host.style.setProperty('--diff-token-keyword', 'rgb(7, 8, 9)');
        host.style.setProperty('--diff-token-number', 'rgb(10, 11, 12)');
        const style = (selector: string) => getComputedStyle(newSide().querySelector(selector)!);
        expect(getComputedStyle(newSide().closest('[data-slot="diff-viewer-cell"]')!).backgroundColor).toBe('rgb(1, 2, 3)');
        expect([style('[data-token="keyword"]').color, style('[data-token="keyword"]').backgroundColor]).toEqual(['rgb(7, 8, 9)', 'rgba(0, 0, 0, 0)']);
        expect([style('[data-changed]').color, style('[data-changed]').backgroundColor]).toEqual(['rgb(10, 11, 12)', 'rgb(4, 5, 6)']);
    });
});
