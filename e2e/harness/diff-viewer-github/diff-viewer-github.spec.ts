import { test, expect } from '@playwright/test';

// The diff-viewer/github addon in a real consumer install: its converter and
// the shared format code it brings compile and run next to the viewer.

test.use({ viewport: { width: 1280, height: 800 } });

test('GitHub review JSON becomes the viewer threads, and writes back', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('skipped')).toHaveText('0 skipped');
    await expect(page.getByTestId('written')).toHaveText('3 comments written back');

    const threads = page.locator('[data-slot="diff-viewer-thread-frame"]');
    await expect(threads).toHaveCount(2);

    // The bot is an agent, its suggestion block a suggestion, the reply follows it.
    const bot = threads.first();
    await expect(bot.locator('[data-slot="diff-viewer-avatar"][data-kind="agent"]')).toHaveCount(1);
    await expect(bot.locator('[data-slot="diff-viewer-suggestion"]')).toContainText('Math.min(4 * 2, 6)');
    await expect(bot.locator('[data-slot="diff-viewer-message-body"]')).toHaveText([/Doubling breaks the cap/, /the cap is gone/]);

    // The GraphQL state resolves the range thread on lines 8 to 9.
    await expect(threads.nth(1).locator('[data-slot="diff-viewer-resolved"]')).toBeVisible();
    await expect(page.locator('[data-slot="diff-viewer-cell"][data-new-line="9"]')).toHaveAttribute('data-thread', /.+/);
});
