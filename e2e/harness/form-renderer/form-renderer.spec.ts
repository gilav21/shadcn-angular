import { test, expect } from '@playwright/test';

test('a consumer fills the job application, answers the revealed visa question and submits the value', async ({ page }) => {
    await page.goto('/');
    const root = page.getByTestId('root');
    const submissions = page.getByTestId('submissions');
    await expect(root).toContainText('Apply: Senior Frontend Engineer');

    await root.getByRole('button', { name: 'Submit' }).click();
    await expect(root.locator('[data-key="firstName"]')).toContainText('This field is required');
    await expect(submissions).toHaveText('0');

    await root.getByLabel('First name').fill('Ada');
    await root.getByLabel('Email').fill('ada@example.com');
    await root.getByLabel('TypeScript').check();

    await expect(root.locator('[data-key="visaType"]')).toHaveCount(0);
    await root.getByRole('switch', { name: 'Do you need a visa to work here?' }).click();
    await root.getByRole('button', { name: 'Submit' }).click();
    // The field the switch revealed is now required, so this submit is refused too.
    await expect(root.locator('[data-key="visaType"]')).toContainText('This field is required');
    await expect(submissions).toHaveText('0');

    await root.getByRole('combobox', { name: 'Visa type' }).click();
    await page.getByRole('option', { name: 'Graduate' }).click();
    await root.getByRole('button', { name: 'Submit' }).click();

    await expect(submissions).toHaveText('1');
    const submitted = JSON.parse(await page.getByTestId('submitted').textContent() ?? '{}');
    expect(submitted).toEqual({
        firstName: 'Ada',
        email: 'ada@example.com',
        skills: ['angular', 'typescript'],
        needsVisa: true,
        visaType: 'graduate',
    });
});
