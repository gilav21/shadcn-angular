import { NgTemplateOutlet } from '@angular/common';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    ContextMenuComponent,
    ContextMenuContentComponent,
    ContextMenuItemComponent,
    ContextMenuSubComponent,
    ContextMenuSubTriggerComponent,
    ContextMenuSubContentComponent,
    type ContextMenuItem,
} from './';

/** Browser-only: where the panels are put, asserted as rendered geometry. */
@Component({
    template: `
        <ui-context-menu>
            <ui-context-menu-content [class]="panelClass()">
                @for (label of entries(); track $index) {
                    <ui-context-menu-item>{{ label }}</ui-context-menu-item>
                }
                <ui-context-menu-sub>
                    <ui-context-menu-sub-trigger>Move to</ui-context-menu-sub-trigger>
                    <ui-context-menu-sub-content [class]="panelClass()">
                        <ui-context-menu-sub>
                            <ui-context-menu-sub-trigger>Recent</ui-context-menu-sub-trigger>
                            <ui-context-menu-sub-content>
                                <ui-context-menu-item>One</ui-context-menu-item>
                            </ui-context-menu-sub-content>
                        </ui-context-menu-sub>
                        @for (label of subEntries(); track $index) {
                            <ui-context-menu-item>{{ label }}</ui-context-menu-item>
                        }
                    </ui-context-menu-sub-content>
                </ui-context-menu-sub>
                @for (label of laterEntries(); track $index) {
                    <ui-context-menu-item>{{ label }}</ui-context-menu-item>
                }
            </ui-context-menu-content>
        </ui-context-menu>
    `,
    imports: [
        ContextMenuComponent,
        ContextMenuContentComponent,
        ContextMenuItemComponent,
        ContextMenuSubComponent,
        ContextMenuSubTriggerComponent,
        ContextMenuSubContentComponent,
    ],
})
class PlacementHost {
    readonly panelClass = signal('');
    readonly entries = signal(['Open', 'Duplicate and keep the same permissions']);
    readonly subEntries = signal(['Archive of last quarter', 'Shared drive']);
    readonly laterEntries = signal<string[]>([]);
}

/** A sub stamped from a template declared outside the flyout it is shown in: nothing tells it that it is nested. */
@Component({
    template: `
        <ui-context-menu>
            <ui-context-menu-content>
                <ui-context-menu-sub>
                    <ui-context-menu-sub-trigger>Move to</ui-context-menu-sub-trigger>
                    <ui-context-menu-sub-content>
                        <ng-container *ngTemplateOutlet="deeper" />
                    </ui-context-menu-sub-content>
                </ui-context-menu-sub>
            </ui-context-menu-content>
        </ui-context-menu>
        <ng-template #deeper>
            <ui-context-menu-sub>
                <ui-context-menu-sub-trigger>Recent</ui-context-menu-sub-trigger>
                <ui-context-menu-sub-content>
                    <ui-context-menu-item>One</ui-context-menu-item>
                </ui-context-menu-sub-content>
            </ui-context-menu-sub>
        </ng-template>
    `,
    imports: [
        NgTemplateOutlet,
        ContextMenuComponent,
        ContextMenuContentComponent,
        ContextMenuItemComponent,
        ContextMenuSubComponent,
        ContextMenuSubTriggerComponent,
        ContextMenuSubContentComponent,
    ],
})
class DetachedNestingHost {}

const numbered = (prefix: string, count: number): string[] =>
    Array.from({ length: count }, (...[, index]) => `${prefix} ${index + 1}`);

const find = (slot: string): HTMLElement => document.querySelector<HTMLElement>(`[data-slot="${slot}"]`)!;
const rootPanel = (): HTMLElement => find('context-menu-content');
const flyoutPanel = (): HTMLElement => find('context-menu-sub-content');
const subTrigger = (): HTMLElement => find('context-menu-sub-trigger');
const flyoutIsOpen = (): boolean => document.querySelector('[data-slot="context-menu-sub-content"]') !== null;

const frames = (count = 4): Promise<void> => new Promise(resolve => {
    const next = (left: number): void => {
        if (left === 0) resolve();
        else requestAnimationFrame(() => next(left - 1));
    };
    next(count);
});

/** The layout box, which a transform on the panel (an enter animation) does not change. */
function box(panel: HTMLElement) {
    const { offsetLeft: left, offsetTop: top, offsetWidth: width, offsetHeight: height } = panel;
    return { left, top, width, height, right: left + width, bottom: top + height };
}

function expectBesideTrigger(): void {
    const trigger = subTrigger().getBoundingClientRect();
    const flyout = box(flyoutPanel());
    const gap = flyout.left >= trigger.right ? flyout.left - trigger.right : trigger.left - flyout.right;
    expect(Math.abs(gap - 4)).toBeLessThanOrEqual(1);
}

async function render(prepare?: (host: PlacementHost) => void) {
    await TestBed.configureTestingModule({ imports: [PlacementHost] }).compileComponents();
    const fixture = TestBed.createComponent(PlacementHost);
    prepare?.(fixture.componentInstance);
    fixture.detectChanges();
    await fixture.whenStable();
    const menu: ContextMenuComponent = fixture.debugElement.query(By.directive(ContextMenuComponent)).componentInstance;
    const show = (x: number, y: number): void => {
        menu.show(x, y);
        fixture.detectChanges();
    };
    const sub = (): ContextMenuSubComponent => fixture.debugElement.query(By.directive(ContextMenuSubComponent)).componentInstance;
    const openFlyout = (): void => {
        sub().enter();
        fixture.detectChanges();
    };
    return { fixture, menu, show, openFlyout, sub };
}

afterEach(() => {
    document.querySelectorAll('[data-context-menu-portal], [data-context-menu-sub-portal]').forEach(el => el.remove());
});

describe('ContextMenu panel placement (real browser)', () => {
    // Asserted before any frame passes: a panel that appears at the pointer and then moves can be tapped where it
    // no longer is. A consumer's enter animation scales the panel, which must not enter into its size.
    it.each(['', 'scale-50'])('opens in the bottom-right corner already 8px inside the viewport (class "%s")', async panelClass => {
        const { show, openFlyout } = await render(host => host.panelClass.set(panelClass));

        show(innerWidth, innerHeight);

        expect(Math.abs(box(rootPanel()).right - (innerWidth - 8))).toBeLessThanOrEqual(1);
        expect(Math.abs(box(rootPanel()).bottom - (innerHeight - 8))).toBeLessThanOrEqual(1);

        openFlyout();

        expect(box(flyoutPanel()).right).toBeLessThanOrEqual(innerWidth - 8);
        expect(Math.abs(box(flyoutPanel()).bottom - (innerHeight - 8))).toBeLessThanOrEqual(1);
    });

    // Shrink-to-fit would size a panel by the room beside where it happens to be when measured.
    it('is as wide against the right edge as it is with room to spare', async () => {
        const { menu, show, fixture } = await render();
        show(8, 100);
        const roomy = rootPanel().offsetWidth;
        menu.close();
        fixture.detectChanges();

        show(innerWidth - 20, 100);

        expect(rootPanel().offsetWidth).toBe(roomy);
        expect(box(rootPanel()).right).toBeLessThanOrEqual(innerWidth - 8);
    });

    // A reopened flyout is first rendered where it was last time: its size must not be taken from the room there.
    // Asserted as it opens, before the size observer has had a frame to put a mistake right.
    it('does not squeeze a reopened flyout into the room where it was last', async () => {
        const { show, openFlyout, fixture } = await render(host => {
            host.entries.set(['Open']);
            host.subEntries.set(['A']);
        });
        const firstItem = (): number => flyoutPanel().querySelector<HTMLElement>('[data-slot="context-menu-item"]')!.offsetHeight;
        show(8, 100);
        // Room beside the root for the narrowest flyout (8rem) and not much more.
        const x = innerWidth - 8 - 128 - 4 - rootPanel().offsetWidth;
        show(x, 100);
        openFlyout();
        await frames();
        const oneLine = firstItem();

        show(x - 30, 100);
        fixture.componentInstance.subEntries.set(['Archive of the last quarter']);
        fixture.detectChanges();
        await frames();
        openFlyout();

        expect(firstItem()).toBe(oneLine);
        expect(box(flyoutPanel()).right).toBeLessThanOrEqual(innerWidth - 8);
    });

    it('is placed again when entries arrive after it opened, and the open flyout follows', async () => {
        const { show, openFlyout, fixture } = await render();
        show(8, innerHeight);
        openFlyout();
        await frames();
        const [rootBefore, flyoutBefore] = [rootPanel().offsetHeight, flyoutPanel().offsetHeight];

        fixture.componentInstance.laterEntries.set(numbered('Recent file', 8));
        await vi.waitFor(() => {
            expect(rootPanel().offsetHeight).toBeGreaterThan(rootBefore);
            expect(Math.abs(box(rootPanel()).bottom - (innerHeight - 8))).toBeLessThanOrEqual(1);
            expect(Math.abs(box(flyoutPanel()).top - Math.min(subTrigger().getBoundingClientRect().top, innerHeight - 8 - flyoutBefore))).toBeLessThanOrEqual(1);
        });

        // A flyout of the flyout follows it too.
        const nested = fixture.debugElement.queryAll(By.directive(ContextMenuSubComponent))[1].componentInstance as ContextMenuSubComponent;
        nested.enter();
        fixture.detectChanges();
        await frames();

        fixture.componentInstance.subEntries.set(numbered('Folder', 8));
        await vi.waitFor(() => {
            expect(flyoutPanel().offsetHeight).toBeGreaterThan(flyoutBefore);
            expect(Math.abs(box(flyoutPanel()).bottom - (innerHeight - 8))).toBeLessThanOrEqual(1);
            const [, nestedTrigger] = document.querySelectorAll('[data-slot="context-menu-sub-trigger"]');
            const [, nestedFlyout] = document.querySelectorAll<HTMLElement>('[data-slot="context-menu-sub-content"]');
            expect(Math.abs(nestedFlyout.offsetTop - Math.min(nestedTrigger.getBoundingClientRect().top, innerHeight - 8 - nestedFlyout.offsetHeight))).toBeLessThanOrEqual(1);
        });
    });

    // How a shared menu is driven from code: the entries for the row are set in the same call that shows it.
    it('places [items] that were set in the same call as show()', async () => {
        await TestBed.configureTestingModule({ imports: [ContextMenuComponent] }).compileComponents();
        const fixture = TestBed.createComponent(ContextMenuComponent);
        const items = (count: number): ContextMenuItem[] => numbered('Action', count).map(label => ({ label }));
        const showWith = (count: number): void => {
            fixture.componentRef.setInput('items', items(count));
            fixture.componentInstance.show(100, innerHeight);
        };
        showWith(1);
        fixture.detectChanges();
        await frames();

        showWith(10);

        await vi.waitFor(() => {
            expect(document.querySelectorAll('[data-slot="context-menu-item"]')).toHaveLength(10);
            expect(Math.abs(box(rootPanel()).bottom - (innerHeight - 8))).toBeLessThanOrEqual(1);
        });
        fixture.destroy();
    });

    // The flyout is portalled apart from the root panel, so it does not move with it.
    it('closes an open flyout when show() moves the menu, but not one opened right after show()', async () => {
        // Short labels: with a narrow root there is room beside it for the flyout.
        const { show, openFlyout, menu, sub, fixture } = await render(host => {
            host.entries.set(['Open']);
            host.subEntries.set(['Drive']);
        });
        show(8, 8);
        openFlyout();
        await frames();

        show(150, 200);
        await frames();

        expect(flyoutIsOpen()).toBe(false);

        menu.show(8, 100);
        sub().enter();
        fixture.detectChanges();
        await frames();

        expect(flyoutIsOpen()).toBe(true);
        expectBesideTrigger();
    });
});

describe('ContextMenu taller than the viewport (real browser)', () => {
    /** The panel stays 8px inside the viewport and scrolling it, not the page, brings its last entry into it. */
    async function expectScrollsToItsLastEntry(panel: HTMLElement): Promise<void> {
        await frames();
        expect(box(panel).top).toBeGreaterThanOrEqual(8);
        expect(box(panel).bottom).toBeLessThanOrEqual(innerHeight - 8);
        expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth);
        expect(getComputedStyle(panel).overscrollBehaviorY).toBe('contain');

        panel.scrollTop = panel.scrollHeight;
        await frames();

        const last = Array.from(panel.querySelectorAll('[data-slot="context-menu-item"]')).at(-1)!;
        expect(last.getBoundingClientRect().bottom).toBeLessThanOrEqual(panel.getBoundingClientRect().bottom);
    }

    it('keeps a tall flyout and a tall menu on screen and open while they are scrolled', async () => {
        const { show, openFlyout, menu, fixture } = await render(host => host.subEntries.set(numbered('Folder', 60)));
        show(8, 100);
        openFlyout();

        await expectScrollsToItsLastEntry(flyoutPanel());
        expect(menu.open()).toBe(true);
        expect(flyoutIsOpen()).toBe(true);

        menu.close();
        fixture.componentInstance.entries.set(numbered('File', 60));
        fixture.detectChanges();
        show(8, 100);

        await expectScrollsToItsLastEntry(rootPanel());
        expect(menu.open()).toBe(true);
    });

    it('stays where it was scrolled to as entries arrive, and starts at the top again when shown elsewhere', async () => {
        const { show, fixture } = await render(host => host.entries.set(numbered('File', 60)));
        show(8, 100);
        rootPanel().scrollTop = 200;
        await frames();
        // Fewer entries, still more than fit: the size observer has nothing to move.
        fixture.componentInstance.entries.set(numbered('File', 50));
        rootPanel().style.maxHeight = '300px';
        await frames();
        expect(rootPanel().scrollTop).toBe(200);
        const entries = rootPanel().querySelectorAll<HTMLElement>('[data-slot="context-menu-item"]');
        entries[40].focus({ preventScroll: true });

        show(150, 100);

        expect(rootPanel().scrollTop).toBe(0);
        // Left where it was, out of sight, Enter would run an entry the user cannot see.
        expect(document.activeElement).toBe(entries[0]);

        // The same with nothing to scroll back: the user had returned to the top, focus had not.
        entries[40].focus({ preventScroll: true });
        show(8, 100);

        expect(document.activeElement).toBe(entries[0]);
    });

    it('moves a flyout with its trigger as the menu scrolls, and closes it once the trigger is out of view', async () => {
        const { show, openFlyout, menu, fixture } = await render(host => {
            host.entries.set(numbered('File', 3));
            host.laterEntries.set(numbered('Other', 60));
            host.subEntries.set(['Drive']);
        });
        const nested = (): ContextMenuSubComponent =>
            fixture.debugElement.queryAll(By.directive(ContextMenuSubComponent))[1].componentInstance;
        show(8, 8);
        openFlyout();
        nested().enter();
        fixture.detectChanges();
        await frames();
        const before = box(flyoutPanel()).top;

        rootPanel().scrollTop = 30;

        await vi.waitFor(() => {
            expect(Math.abs(box(flyoutPanel()).top - (before - 30))).toBeLessThanOrEqual(1);
        });
        expectBesideTrigger();
        // Focus in the flyout of the flyout, as a keyboard user's is.
        document.querySelectorAll<HTMLElement>('[data-slot="context-menu-sub-content"]')[1]
            .querySelector<HTMLElement>('[data-slot="context-menu-item"]')!.focus({ preventScroll: true });

        rootPanel().scrollTop = 600;

        await vi.waitFor(() => {
            expect(document.querySelector('[data-slot="context-menu-sub-content"]')).toBeNull();
        });
        expect(menu.open()).toBe(true);
        // Not lost with the flyout: the arrow keys still reach the menu.
        expect(document.activeElement).toBe(subTrigger());
    });

    // At its maximum height the panel does not change size, and nothing scrolls: only its entries move.
    it('moves a flyout with its trigger as entries arrive above it in a full-height menu', async () => {
        const { show, openFlyout, fixture } = await render(host => {
            host.entries.set(numbered('File', 2));
            host.laterEntries.set(numbered('Other', 60));
            host.subEntries.set(['Drive']);
        });
        show(8, 8);
        openFlyout();
        await frames();
        const before = box(flyoutPanel()).top;

        fixture.componentInstance.entries.set(numbered('File', 5));

        await vi.waitFor(() => {
            expect(box(flyoutPanel()).top).toBeGreaterThan(before);
            expect(Math.abs(box(flyoutPanel()).top - subTrigger().getBoundingClientRect().top)).toBeLessThanOrEqual(1);
        });
    });

    // A consumer's own scroll area inside the panel hides rows that are still within the panel's box.
    it('closes a flyout once its trigger is scrolled out of a scroll area of its own', async () => {
        const { show, openFlyout, fixture } = await render(host => host.laterEntries.set(numbered('Other', 20)));
        show(8, 8);
        // A scroll area that clips from half way down the panel, the trigger above it once scrolled.
        const area = document.createElement('div');
        area.style.cssText = 'max-height: 100px; overflow-y: auto';
        const header = document.createElement('div');
        header.style.height = '60px';
        area.append(...Array.from(rootPanel().children));
        rootPanel().append(header, area);
        fixture.detectChanges();
        openFlyout();
        await frames();
        // Out of the scroll area, still inside the panel.
        area.scrollTop = subTrigger().getBoundingClientRect().bottom - area.getBoundingClientRect().top + 10;
        expect(subTrigger().getBoundingClientRect().top).toBeGreaterThan(rootPanel().getBoundingClientRect().top);

        await vi.waitFor(() => {
            expect(flyoutIsOpen()).toBe(false);
        });
    });

    describe('a tap that opens the flyout', () => {
        const hit = (): boolean => {
            const { left, top, width, height } = flyoutPanel().getBoundingClientRect();
            return flyoutPanel().contains(document.elementFromPoint(left + width / 2, top + height / 2));
        };
        const tapTrigger = (at: { x: number; y: number }): void => {
            subTrigger().dispatchEvent(new MouseEvent('mouseenter', { clientX: at.x, clientY: at.y }));
        };

        /**
         * Where the flyout lands, learned by opening it once, and the two ends of its trigger row to tap it from: on a
         * narrow screen the flyout is clamped over the left end of the row, and the right end is clear of it.
         */
        const placed = async () => {
            const { fixture, show, sub } = await render();
            show(8, 8);
            const row = subTrigger().getBoundingClientRect();
            const y = row.top + row.height / 2;
            const clear = { x: row.right - 10, y };
            tapTrigger(clear);
            fixture.detectChanges();
            const flyout = flyoutPanel().getBoundingClientRect();
            sub().dismiss();
            fixture.detectChanges();
            await frames();
            const under = { x: flyout.left + 10, y };
            const below = { x: flyout.left + 10, y: flyout.bottom + 40 };
            const beside = { x: flyout.right + 40, y: flyout.top + 10 };
            // The premise: the right end of the row is clear of the flyout, the left end under it.
            expect(clear.x).toBeGreaterThan(flyout.right);
            expect(under.x).toBeLessThan(row.right);
            return { fixture, sub, clear, under, below, beside };
        };

        // A tap aimed at the flyout the moment it appears, as a test driver does, must land on it when the finger is
        // elsewhere: on the page it would close the menu.
        // The finger is outside the flyout on both axes, or on one only: level with it, or above or below it.
        it('takes the pointer at once when the finger is not under it', async () => {
            const { fixture, sub, clear, below, beside } = await placed();
            const taken: boolean[] = [];
            for (const finger of [clear, below, beside]) {
                tapTrigger(finger);
                fixture.detectChanges();
                taken.push(hit());
                sub().dismiss();
                fixture.detectChanges();
                await frames();
            }

            expect(taken).toEqual([true, true, true]);
        });

        // The next open, which a key makes, has no finger: not one that crossed the open trigger, nor one whose flyout
        // was dismissed before it rendered.
        it('takes the pointer at once when a key opens it after taps that did not open it', async () => {
            const { fixture, sub, clear, under } = await placed();
            tapTrigger(clear);
            fixture.detectChanges();
            tapTrigger(under);
            sub().dismiss();
            tapTrigger(under);
            sub().dismiss();
            fixture.detectChanges();
            await frames();
            sub().enter();
            fixture.detectChanges();

            expect(hit()).toBe(true);
        });

        // The click that follows the tap's mouseenter is hit-tested right after it: a flyout placed over the finger
        // must not take it.
        it('takes no pointer in the task it opens in when the finger is under it, and does from the next frames', async () => {
            const { fixture, under } = await placed();
            tapTrigger(under);
            fixture.detectChanges();

            expect(hit()).toBe(false);
            await frames();
            expect(hit()).toBe(true);
        });
    });

    // The data-driven menu builds its sub-menus from one recursive template: they are nested all the same.
    it('closes the flyouts of an [items] menu together once the outer row is out of view', async () => {
        await TestBed.configureTestingModule({ imports: [ContextMenuComponent] }).compileComponents();
        const fixture = TestBed.createComponent(ContextMenuComponent);
        fixture.componentRef.setInput('items', [
            { type: 'sub', label: 'Move to', children: [{ type: 'sub', label: 'Recent', children: [{ label: 'One' }] }] },
            ...numbered('Other', 60).map(label => ({ label })),
        ] satisfies ContextMenuItem[]);
        fixture.componentInstance.show(8, 8);
        fixture.detectChanges();
        await frames();
        for (const depth of [0, 1]) {
            document.querySelectorAll('[data-slot="context-menu-sub-trigger"]')[depth].dispatchEvent(new MouseEvent('mouseenter'));
            fixture.detectChanges();
            await frames();
        }
        document.querySelectorAll<HTMLElement>('[data-slot="context-menu-sub-content"]')[1]
            .querySelector<HTMLElement>('[data-slot="context-menu-item"]')!.focus({ preventScroll: true });

        rootPanel().scrollTop = 600;

        await vi.waitFor(() => {
            expect(document.querySelectorAll('[data-slot="context-menu-sub-content"]')).toHaveLength(0);
        });
        expect(document.activeElement).toBe(subTrigger());
        fixture.destroy();
    });

    // Its parent can close without it. With no trigger left on the page to be beside, it stays put.
    it('does not move a flyout whose trigger has left the page', async () => {
        await TestBed.configureTestingModule({ imports: [DetachedNestingHost] }).compileComponents();
        const fixture = TestBed.createComponent(DetachedNestingHost);
        fixture.detectChanges();
        fixture.debugElement.query(By.directive(ContextMenuComponent)).componentInstance.show(8, 8);
        fixture.detectChanges();
        // The nested sub exists only once the flyout it is stamped into has been shown.
        for (const depth of [0, 1]) {
            document.querySelectorAll('[data-slot="context-menu-sub-trigger"]')[depth].dispatchEvent(new MouseEvent('mouseenter'));
            fixture.detectChanges();
            await frames();
        }
        const outer: ContextMenuSubComponent = fixture.debugElement.query(By.directive(ContextMenuSubComponent)).componentInstance;
        outer.dismiss();
        fixture.detectChanges();
        const left = flyoutPanel();
        expect(left.textContent?.trim()).toBe('One');
        const { left: x, top: y } = box(left);

        left.style.minWidth = '12rem';
        await frames();

        expect(box(left)).toMatchObject({ left: x, top: y });
        fixture.destroy();
    });

    it('opens the flyout beside its trigger from the keyboard after the trigger was scrolled out of view', async () => {
        const { show } = await render(host => {
            host.entries.set(['Open']);
            host.laterEntries.set(numbered('Other', 60));
            host.subEntries.set(['Drive']);
        });
        show(8, 8);
        await frames();
        subTrigger().focus({ preventScroll: true });
        rootPanel().scrollTop = 600;
        await frames();

        subTrigger().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));

        await vi.waitFor(() => {
            expect(document.activeElement?.textContent?.trim()).toBe('Recent');
            expectBesideTrigger();
        });
    });
});
