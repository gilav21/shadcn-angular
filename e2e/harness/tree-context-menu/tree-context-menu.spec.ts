import { test, expect } from '@playwright/test';

interface KeyProbe {
    f10: { reached: boolean; prevented: boolean } | null;
}

test('tree-context-menu opens the menu on a tree item right-click and reports the node', async ({ page }) => {
    await page.goto('/');

    const root = page.getByTestId('root');
    await expect(root).toBeVisible();
    await expect(root).toContainText('src');

    const content = page.locator('[data-slot="context-menu-content"]');
    await expect(content).toHaveCount(0);

    await page.getByTestId('root').getByText('app.ts').click({ button: 'right' });

    await expect(content).toBeVisible();
    await expect(content).toContainText('Rename');
    await expect(page.getByTestId('node')).not.toBeEmpty();
});

test.describe('on a touch screen', () => {
    test.use({ hasTouch: true });

    // UC-9, UC-11: a held finger opens the menu once. Chromium's touch emulation
    // may raise its own contextmenu after the hold - exactly the Android case - and
    // the emitted-event count says whether the second one was swallowed.
    test('a long-press on a tree item opens the menu once', async ({ page }) => {
        await page.goto('/');
        const box = (await page.getByTestId('root').getByText('app.ts').boundingBox())!;
        const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        const session = await page.context().newCDPSession(page);

        await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
        await page.waitForTimeout(650);
        await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await page.waitForTimeout(300);

        const content = page.locator('[data-slot="context-menu-content"]');
        await expect(content).toBeVisible();
        await expect(content).toContainText('Rename');
        await expect(page.getByTestId('opened')).toHaveText('1');
    });
});

// UC-5: the keyboard context-menu key on a focused tree item opens the menu, and
// focus moves into it. The browser turns the key into a contextmenu event on the
// focused element, but the headless Chromium of these e2e runs does not always do
// that for a synthesised key: no local Windows run did, some CI runs did. So the
// test covers the two halves it can rely on: the tree leaves the key to the browser,
// and the contextmenu event on the focused tree opens the menu (the menu focuses its
// first item whatever raised the event). The browser's own event is swallowed when it
// does come, so the menu is opened once either way. Chromium delivers that event as a
// PointerEvent with no pointer type, which is what is dispatched here.
test('leaves Shift+F10 to the browser, and the contextmenu event on the focused tree opens the menu', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('root').getByText('app.ts').click();
    await expect(page.locator('[role="tree"]')).toBeFocused();

    // The capture listener sees the key before the tree; the timeout reads it after the
    // whole dispatch, so cancelling it later in the path shows as prevented, and a
    // handler that stops it before the bubble listener below shows as not reached.
    // Shift's own keydown is not F10 and is ignored.
    await page.evaluate(() => {
        const probe = window as unknown as KeyProbe;
        probe.f10 = null;
        let reached = false;
        document.addEventListener('keydown', (event) => {
            if (event.key === 'F10') reached = true;
        });
        document.addEventListener(
            'keydown',
            (event) => {
                if (event.key !== 'F10') return;
                setTimeout(() => {
                    probe.f10 = { reached, prevented: event.defaultPrevented };
                });
            },
            { capture: true },
        );
        // Only the browser's own event is trusted; the one dispatched below is not.
        window.addEventListener(
            'contextmenu',
            (event) => {
                if (!event.isTrusted) return;
                event.preventDefault();
                event.stopImmediatePropagation();
            },
            { capture: true },
        );
    });
    await page.keyboard.press('Shift+F10');
    await expect.poll(() => page.evaluate(() => (window as unknown as KeyProbe).f10)).toEqual({ reached: true, prevented: false });

    await page.evaluate(() => {
        const focused = document.activeElement as HTMLElement;
        const box = focused.getBoundingClientRect();
        focused.dispatchEvent(new PointerEvent('contextmenu', {
            bubbles: true,
            cancelable: true,
            pointerType: '',
            clientX: box.left + box.width / 2,
            clientY: box.top + box.height / 2,
        }));
    });

    await expect(page.locator('[data-slot="context-menu-content"]')).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Rename' })).toBeFocused();
    // The node the tree had active when the key was pressed, not whichever item the pointer left behind.
    await expect(page.getByTestId('node')).toContainText('app');
    await expect(page.getByTestId('opened')).toHaveText('1');
});
