import { test, expect } from '@playwright/test';

test('date-picker opens calendar and picks a day', async ({ page }) => {
    await page.goto('/');

    await expect(page.getByTestId('iso')).toHaveText('');

    // The picker's host has class="contents"; the real trigger is the
    // inner button with aria-haspopup="dialog". Target it directly.
    await page.locator('button[aria-haspopup="dialog"]').click();

    // A day's accessible name is its full date, so match the number it shows.
    await page.locator('[data-slot="calendar-day"]', { hasText: /^\s*15\s*$/ }).click();

    await expect(page.getByTestId('iso')).toHaveText(/^\d{4}-\d{2}-15$/);
});

test('date-picker day is picked from the keyboard alone', async ({ page }) => {
    await page.goto('/');
    await page.locator('button[aria-haspopup="dialog"]').press('Enter');

    // The grid is one tab stop; the arrows move inside it.
    const tabStop = page.locator('[data-slot="calendar-day"][tabindex="0"]');
    await expect(tabStop).toHaveCount(1);
    await tabStop.focus();
    await page.keyboard.press('PageDown');
    await page.keyboard.press('Home');
    await page.keyboard.press('ArrowDown');
    const name = await page.locator(':focus').getAttribute('aria-label');
    await page.keyboard.press('Enter');

    const picked = new Date(name!);
    const iso = [picked.getFullYear(), picked.getMonth() + 1, picked.getDate()]
        .map(part => String(part).padStart(2, '0'))
        .join('-');
    await expect(page.getByTestId('iso')).toHaveText(iso);
});
