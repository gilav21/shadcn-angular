import { test, expect } from '@playwright/test';

test('number-ticker renders its value and re-renders when it changes', async ({ page }) => {
    await page.goto('/');

    const root = page.getByTestId('root');
    await expect(root).toBeVisible();
    // The visible digits, not the visually hidden text that names the target from the first frame.
    const currentDigits = root.locator('[data-slot="number-ticker-digit-column"] > span:last-child');
    await expect(currentDigits).toHaveText(['7']);
    await expect(root.locator('.sr-only')).toHaveText('7');

    await page.getByTestId('bump').click();
    await expect(currentDigits).toHaveText(['4', '2']);
    await expect(root.locator('.sr-only')).toHaveText('42');
});
