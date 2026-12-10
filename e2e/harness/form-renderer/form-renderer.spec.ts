import { test, expect } from '@playwright/test';

test('a consumer fills the job application, answers the revealed visa question and submits the value', async ({ page }) => {
    await page.goto('/');
    const root = page.getByTestId('root');
    await expect(root).toContainText('Apply: Senior Frontend Engineer');

    await root.getByRole('button', { name: 'Submit' }).click();
    await expect(page.getByTestId('submitted')).toHaveText('');
    await expect(root.getByText('This field is required').first()).toBeVisible();

    await root.getByLabel('First name').fill('Ada');
    await root.getByLabel('Email').fill('ada@example.com');
    await root.getByLabel('TypeScript').check();

    await expect(root.getByText('Visa type')).toHaveCount(0);
    await root.getByRole('switch', { name: 'Do you need a visa to work here?' }).click();
    await root.getByRole('button', { name: 'Submit' }).click();
    await expect(page.getByTestId('submitted')).toHaveText('');

    await root.getByRole('combobox', { name: 'Visa type' }).click();
    await page.getByRole('option', { name: 'Graduate' }).click();
    await root.getByRole('button', { name: 'Submit' }).click();

    await expect(page.getByTestId('submitted')).not.toBeEmpty();
    const submitted = JSON.parse(await page.getByTestId('submitted').textContent() ?? '{}');
    expect(submitted).toEqual({
        firstName: 'Ada',
        email: 'ada@example.com',
        skills: ['angular', 'typescript'],
        needsVisa: true,
        visaType: 'graduate',
    });
});
