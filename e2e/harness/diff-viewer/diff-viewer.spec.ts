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
    await bar.locator('button').click();
    await expect(bar).toHaveCount(0);
    await expect(page.locator('[data-slot="diff-viewer-row"][data-side="both"]')).toHaveCount(58);

    await page.locator('[data-slot="diff-viewer-next"] button').click();
    await expect(page.locator('[data-change="0"]')).toBeFocused();
    await page.keyboard.press('Alt+ArrowDown');
    await expect(page.locator('[data-change="1"]')).toBeFocused();
    await expect(page.locator('[data-change="1"]')).toBeInViewport();
    await expect(page.locator('[data-slot="diff-viewer-status"]')).toHaveText('Change 2 of 2');
});
