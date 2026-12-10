import { test, expect } from '@playwright/test';

test('data-table renders rows and sorts on column header click', async ({ page }) => {
    await page.goto('/');

    // The table doesn't use native <table>/<tr>; it uses ui-table-* with
    // flex layout and role="rowgroup"/role="row" on the host elements.
    // Scope to the body and read row text in DOM order.
    // data-table renders an extra utility row inside the body (the no-results
    // placeholder, hidden when there are rows). Filter to rows that actually
    // contain a known data-row name to ignore it.
    const table = page.getByTestId('table');
    const dataRows = table.locator('ui-table-body ui-table-row')
        .filter({ hasText: /Alice|Bob|Charlie/ });
    await expect(dataRows).toHaveCount(3);
    await expect(dataRows.first()).toContainText('Charlie');

    // Sort by Name (ascending).
    // The sortable header renders a ui-button inside the columnheader.
    // Targeting the button directly is reliable; its accessible name is
    // "Name, not sorted. Activate to sort ascending." etc.
    await table.getByRole('columnheader').filter({ hasText: 'Name' })
        .getByRole('button').first().click();
    await expect(dataRows.first()).toContainText('Alice');

    // Sort by Name again (descending).
    // The sortable header renders a ui-button inside the columnheader.
    // Targeting the button directly is reliable; its accessible name is
    // "Name, not sorted. Activate to sort ascending." etc.
    await table.getByRole('columnheader').filter({ hasText: 'Name' })
        .getByRole('button').first().click();
    await expect(dataRows.first()).toContainText('Charlie');
});

test('the advanced filter: a condition built in the toolbar popover filters the rows', async ({ page }) => {
    await page.goto('/');
    const table = page.getByTestId('filter-table');
    const names = table.locator('ui-table-body ui-table-row').filter({ hasText: /Alice|Bob|Charlie/ });
    await expect(names).toHaveCount(3);

    const trigger = table.locator('[data-slot="advanced-filter-trigger"]');
    await trigger.click();
    await page.getByRole('button', { name: 'Add condition' }).click();
    // A new condition starts on Score (a number) with no value yet: it hides nothing.
    await expect(page.getByRole('combobox', { name: 'Field for condition 1' })).toContainText('Score');
    await expect(names).toHaveCount(3);
    // The badge counts what filters the rows, so it does not count this one yet.
    await expect(trigger).toHaveText(/^\s*Filter\s*$/);

    await page.getByRole('combobox', { name: 'Operator for condition 1' }).click();
    await page.getByRole('option', { name: 'greater than', exact: true }).click();
    await page.getByRole('spinbutton', { name: 'Value for condition 1' }).fill('15');

    // Compared as numbers, Bob's 9 is not above 15 (as text, "9" > "15" would keep him).
    await expect(names).toHaveCount(2);
    await expect(names).toContainText(['Charlie', 'Alice']);
    await expect(trigger).toContainText('1');

    await page.getByRole('button', { name: 'Clear all filters' }).click();
    await expect(names).toHaveCount(3);
});
