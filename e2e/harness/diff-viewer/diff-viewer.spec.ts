import { test, expect } from '@playwright/test';

test.use({ viewport: { width: 1280, height: 800 } });

test('diff-viewer toggles mode, expands a collapsed run and navigates changes', async ({ page }) => {
    await page.goto('/');
    const viewer = page.locator('[data-slot="diff-viewer"]');
    await expect(viewer).toHaveAttribute('data-mode', 'split');
    await expect(page.locator('[data-slot="diff-viewer-added"]')).toHaveText('+2');

    await page.locator('[data-slot="diff-viewer-mode"] [data-value="unified"] button').click();
    await expect(viewer).toHaveAttribute('data-mode', 'unified');
    await expect(page.locator('[data-slot="diff-viewer-row"][data-side="old"]').first()).toContainText('setting2 = 2;');

    const bar = page.locator('[data-slot="diff-viewer-expand"]');
    await expect(bar).toHaveText('48 unchanged lines');
    // "Show 20 more lines" reads on from the first change: lines 7–26 appear and the bar shrinks.
    await page.locator('[data-slot="diff-viewer-expand-down"] button').click();
    await expect(bar).toHaveText('28 unchanged lines');
    await expect(page.locator('[data-slot="diff-viewer-row"][data-side="both"]').filter({ hasText: 'setting25 = 25;' })).toHaveCount(1);
    await bar.locator('button').click();
    await expect(bar).toHaveCount(0);
    await expect(page.locator('[data-slot="diff-viewer-row"][data-side="both"]')).toHaveCount(58);

    await page.locator('[data-slot="diff-viewer-next"] button').click();
    await expect(page.locator('[data-change="0"]')).toBeFocused();
    await page.keyboard.press('Alt+ArrowDown');
    await expect(page.locator('[data-change="1"]')).toBeFocused();
    await expect(page.locator('[data-change="1"]')).toBeInViewport();
    await expect(page.locator('[data-slot="diff-viewer-status"]')).toHaveText('Change 2 of 2');
    await page.keyboard.press('Alt+ArrowUp');
    await expect(page.locator('[data-change="0"]')).toBeFocused();
    await page.locator('[data-slot="diff-viewer-next"] button').click();
    await page.locator('[data-slot="diff-viewer-previous"] button').click();
    await expect(page.locator('[data-change="0"]')).toBeFocused();
    await expect(page.locator('[data-slot="diff-viewer-status"]')).toHaveText('Change 1 of 2');
});

test('diff-viewer find reaches a folded line with Ctrl+F and walks the matches', async ({ page }) => {
    await page.goto('/');
    await page.locator('[data-slot="diff-viewer-next"] button').click();
    await page.keyboard.press('Control+f');
    const field = page.locator('[data-slot="diff-viewer-find"] input');
    await expect(field).toBeFocused();

    // setting30 sits in the folded middle: find counts it on both sides, opens the run and marks it.
    await field.fill('setting30 ');
    await expect(page.locator('[data-slot="diff-viewer-find-status"]')).toHaveText('1 of 2');
    await expect(page.locator('[data-match="current"]')).toHaveText('setting30 ');
    await expect(page.locator('[data-match="current"]')).toBeInViewport();
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-slot="diff-viewer-find-status"]')).toHaveText('2 of 2');

    await page.keyboard.press('Escape');
    await expect(page.locator('[data-slot="diff-viewer-find"]')).toHaveCount(0);
    // Focus goes back to where Ctrl+F was pressed: the first change.
    await expect(page.locator('[data-change="0"]')).toBeFocused();
});
