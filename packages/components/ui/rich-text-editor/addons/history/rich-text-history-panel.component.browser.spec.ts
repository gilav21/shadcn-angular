import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { cdp, userEvent } from 'vitest/browser';
import { RichTextHistoryPanelComponent } from './rich-text-history-panel.component';
import { RICH_TEXT_HISTORY_LOCALES } from './rich-text-history.locales';
import { RichTextEditorAddonHost, type RichTextHistoryEntrySnapshot } from '../..';

const LOCALE_EN = RICH_TEXT_HISTORY_LOCALES['en'];

/**
 * Switches Chromium's touch emulation, which is what flips `(pointer: coarse)`
 * and `(hover: none)` — `Emulation.setEmulatedMedia` silently ignores the
 * `pointer` feature.
 */
async function emulateTouch(enabled: boolean): Promise<void> {
    await cdp().send('Emulation.setTouchEmulationEnabled', { enabled, maxTouchPoints: 1 });
}

function snapshot(index: number): RichTextHistoryEntrySnapshot {
    return {
        index,
        timestamp: 1_700_000_000_000 + index * 60_000,
        preview: `Draft ${index + 1}`,
        previewLines: [`Draft ${index + 1}`],
        lineCount: 1,
    };
}

/** Renders the panel over a stand-in host holding two revisions, with its popover open. */
async function openPanel(restoreHistoryEntry: (index: number) => void = () => undefined) {
    const disabled = signal(false);
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [RichTextHistoryPanelComponent],
        providers: [{
            provide: RichTextEditorAddonHost,
            useValue: {
                disabled,
                isDisabled: computed(() => disabled()),
                readonly: signal(false),
                currentHistoryIndex: signal(1),
                historyEntries: signal([snapshot(0), snapshot(1)]),
                historyVersion: signal(0),
                reconstructHistoryEntry: () => ({ html: '<p>Draft</p>', markdown: 'Draft' }),
                flushPendingHistoryPush: () => undefined,
                restoreHistoryEntry,
            },
        }],
    });
    const fixture = TestBed.createComponent(RichTextHistoryPanelComponent);
    fixture.componentRef.setInput('locale', LOCALE_EN);
    fixture.detectChanges();
    fixture.componentInstance.openFromShortcut();
    fixture.detectChanges();
    await fixture.whenStable();
    return fixture;
}

/** A row is itself keyboard-operable, so the Preview button inside it must keep its keys to itself. */
describe('RichTextHistoryPanelComponent — Preview button keyboard (browser)', () => {
    it.each(['{Enter}', ' ', '{Shift>}{Enter}{/Shift}'])('opens the preview on %j without applying the revision', async (key) => {
        const applied: number[] = [];
        const fixture = await openPanel((index) => applied.push(index));
        const preview = [...document.querySelectorAll<HTMLButtonElement>('[data-history-list="popover"] button')]
            .find((button) => button.textContent!.trim() === LOCALE_EN.preview)!;

        // Opening the panel moves focus to the first row a moment later; wait, or it takes the key.
        await expect.poll(() => (document.activeElement as HTMLElement).dataset['historyEntryAction']).toBe('true');
        preview.focus();
        await userEvent.keyboard(key);
        await fixture.whenStable();

        await expect.poll(() => document.querySelector('[data-slot="dialog-content"]')?.textContent ?? '')
            .toContain(LOCALE_EN.restore);
        expect(applied).toEqual([]);
        fixture.destroy();
    });
});

/**
 * Browser-only history-panel case: it measures the rendered close button,
 * which needs real CSS and layout. The portable (jsdom) leg and the shipped
 * `testFiles` exclude this file.
 */
describe('RichTextHistoryPanelComponent — close button (browser)', () => {
    afterEach(() => emulateTouch(false));

    async function closeButtonRect(): Promise<DOMRect> {
        const fixture = await openPanel();
        const close = document.querySelector<HTMLElement>(`button[aria-label="${LOCALE_EN.ariaClose}"]`)!;
        // The popover zooms in; a mid-animation rect is scaled down.
        await Promise.all(document.getAnimations().map((animation) => animation.finished));
        const rect = close.getBoundingClientRect();
        fixture.destroy();
        return rect;
    }

    /** WCAG 2.5.8: the popover's close button is a 44x44 target on a touch screen and stays 28x28 for a mouse. */
    it('grows the close button to a 44x44 touch target on a coarse pointer only', async () => {
        await emulateTouch(false);
        const fine = await closeButtonRect();
        await emulateTouch(true);
        const coarse = await closeButtonRect();

        expect([fine.width, fine.height]).toEqual([28, 28]);
        expect(coarse.width).toBeGreaterThanOrEqual(44);
        expect(coarse.height).toBeGreaterThanOrEqual(44);
    });
});
