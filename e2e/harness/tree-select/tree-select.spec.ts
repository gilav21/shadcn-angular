import { test, expect } from '@playwright/test';

test('tree-select renders', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('root')).toBeVisible();
});

test('a data-driven tree-select is named by its label and picks a node', async ({ page }) => {
    await page.goto('/');
    const trigger = page.getByRole('combobox', { name: 'Category', exact: true });
    await trigger.click();
    await page.getByRole('treeitem', { name: 'Images' }).click();

    await expect(trigger).toHaveText('Images');
});

test('an empty list is still a closed combobox, and opens a line saying so', async ({ page }) => {
    await page.goto('/');
    const trigger = page.getByRole('combobox', { name: 'Region', exact: true });
    await expect(trigger).toHaveText('Nothing yet');

    await trigger.click();
    await expect(page.getByText('No results found.')).toBeVisible();
});
