import { test, expect, type Page } from '@playwright/test';

/**
 * The emitted query, without the ids the builder assigns (they are random) and
 * with `not: false` read as no `not`, which the query model treats the same.
 */
async function emitted(page: Page): Promise<unknown> {
    const text = await page.getByTestId('json').textContent();
    return JSON.parse(text ?? 'null', (key, value: unknown) => (key === 'id' || (key === 'not' && value === false) ? undefined : value));
}

async function choose(page: Page, combobox: string, option: string): Promise<void> {
    const trigger = page.getByRole('combobox', { name: combobox });
    await trigger.click();
    await page.getByRole('option', { name: option, exact: true }).click();
    await expect(trigger).toContainText(option);
}

test('a consumer builds a nested, negated query and receives it as JSON', async ({ page }) => {
    await page.goto('/');
    const builder = page.getByTestId('root');

    await builder.getByRole('button', { name: 'Add condition' }).click();
    await builder.getByRole('textbox', { name: 'Value for condition 1' }).fill('ann');

    await builder.getByRole('button', { name: 'Add group' }).click();
    // The root group holds the nested one, so every control below is scoped to the nested group.
    const nested = builder.getByRole('group', { name: /^Group 2 / });
    await nested.getByRole('button', { name: 'Add condition' }).click();
    await choose(page, 'Field for condition 2', 'Age');
    await choose(page, 'Operator for condition 2', 'greater than');
    await nested.getByRole('spinbutton', { name: 'Value for condition 2' }).fill('40');
    await nested.getByRole('button', { name: 'Add condition' }).click();
    await choose(page, 'Field for condition 3', 'Country');
    await choose(page, 'Value for condition 3', 'Israel');
    await nested.getByRole('button', { name: 'OR', exact: true }).click();
    await nested.getByRole('button', { name: 'NOT', exact: true }).click();

    await expect.poll(() => emitted(page)).toEqual({
        type: 'group',
        combinator: 'and',
        rules: [
            { type: 'condition', field: 'name', operator: 'contains', value: 'ann' },
            {
                type: 'group',
                combinator: 'or',
                not: true,
                rules: [
                    { type: 'condition', field: 'age', operator: 'gt', value: 40 },
                    { type: 'condition', field: 'country', operator: 'equals', value: 'IL' },
                ],
            },
        ],
    });
});
