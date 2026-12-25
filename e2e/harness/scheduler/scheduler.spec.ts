import { test, expect, type Page } from '@playwright/test';

const root = (page: Page) => page.getByTestId('root');
const title = (page: Page) => root(page).locator('[data-slot="scheduler-title"]');
const events = (page: Page) => root(page).locator('[data-slot="scheduler-view"] [data-occurrence]');

test.beforeEach(async ({ page }) => {
    await page.goto('/');
});

test('switches views and moves between periods', async ({ page }) => {
    await expect(events(page).filter({ hasText: 'Budget call' })).toBeVisible();
    const week = await title(page).innerText();

    await root(page).getByRole('button', { name: 'Next', exact: true }).first().click();
    await expect(title(page)).not.toHaveText(week);
    await expect(events(page)).toHaveCount(0);

    await root(page).getByRole('button', { name: 'Previous', exact: true }).first().click();
    await expect(title(page)).toHaveText(week);

    await root(page).locator('[data-view="month"]').click();
    await expect(root(page).locator('[data-slot="scheduler-month"]')).toBeVisible();
    await expect(title(page)).toContainText('March 2027');
});

test('opens the events a month day has no room for', async ({ page }) => {
    await root(page).locator('[data-view="month"]').click();
    const day = root(page).locator('[data-slot="scheduler-month-cell"][data-date="2027-03-10"]');

    await day.locator('[data-slot="scheduler-more-button"]').click();

    await expect(page.locator('[data-slot="scheduler-day-events"]').getByText('Retro')).toBeVisible();
});

test('hides the events of a switched-off calendar', async ({ page }) => {
    const budget = events(page).filter({ hasText: 'Budget call' });
    await expect(budget).toBeVisible();

    await root(page).locator('[data-calendar-id="leads"]').getByRole('checkbox').click();

    await expect(budget).toHaveCount(0);
    await expect(events(page).filter({ hasText: 'Standup' })).toBeVisible();
});
