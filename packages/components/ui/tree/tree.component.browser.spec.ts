import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, it, expect } from 'vitest';
import { userEvent } from 'vitest/browser';
import { TreeComponent, TreeNode } from './tree.component';
import { TreeItemComponent } from './sub/tree-item.component';
import { TreeLabelComponent } from './sub/tree-label.component';

/** Real-browser check: the chevron's mirroring is computed style, which jsdom does not resolve. */
const data: TreeNode[] = [
    { key: 'docs', label: 'Docs', children: [{ key: 'intro', label: 'Intro' }] },
    { key: 'readme', label: 'README' },
];

@Component({
    template: `
        <div [dir]="dir()">
            <ui-tree [data]="data" />
        </div>
    `,
    imports: [TreeComponent],
})
class ChevronHost {
    readonly dir = signal<'ltr' | 'rtl'>('ltr');
    readonly data = data;
}

function collapsedChevronRotation(dir: 'ltr' | 'rtl', page: 'ltr' | 'rtl' = dir): string {
    TestBed.configureTestingModule({ imports: [ChevronHost] });
    const fixture = TestBed.createComponent(ChevronHost);
    const element = fixture.nativeElement as HTMLElement;
    // Built while detached, as the content of a closed popover is.
    element.remove();
    element.dir = page;
    fixture.componentInstance.dir.set(dir);
    fixture.detectChanges();
    document.body.appendChild(element);
    const chevron = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('[data-slot="tree-item"] button')!;
    // The chevron transitions its rotation; read the settled value.
    for (const animation of chevron.getAnimations()) animation.finish();
    return getComputedStyle(chevron).rotate;
}

describe('Tree RTL rendering (browser)', () => {
    it('points a collapsed chevron toward the inline end: unrotated in LTR, turned 180deg in RTL', () => {
        expect(collapsedChevronRotation('ltr')).toBe('none');
        TestBed.resetTestingModule();
        expect(collapsedChevronRotation('rtl')).toBe('180deg');
        TestBed.resetTestingModule();
        expect(collapsedChevronRotation('ltr', 'rtl')).toBe('none');
    });
});

const explorer: TreeNode[] = [
    {
        key: 'src',
        label: 'src',
        children: Array.from({ length: 12 }, (...[, i]) => ({ key: `src/file-${i + 1}.ts`, label: `file-${i + 1}.ts` })),
    },
    ...Array.from({ length: 16 }, (...[, i]) => ({ key: `doc-${i + 1}.md`, label: `doc-${i + 1}.md` })),
];

@Component({
    template: `
        <div data-testid="scroller" style="height: 160px; overflow: auto">
            <ui-tree [data]="data" [initialExpandDepth]="1" />
        </div>
    `,
    imports: [TreeComponent],
})
class ScrollingTreeHost {
    readonly data = explorer;
}

/** Real-layout case: the tree navigates by aria-activedescendant, so only real scrolling keeps the node visible. */
describe('Tree keyboard navigation in a scroll container (browser)', () => {
    it('keeps the active node inside the scroll viewport going down and back to the top', async () => {
        const fixture = TestBed.createComponent(ScrollingTreeHost);
        document.body.appendChild(fixture.nativeElement);
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();

        const root = fixture.nativeElement as HTMLElement;
        const tree = root.querySelector<HTMLElement>('[role="tree"]')!;
        const scroller = root.querySelector<HTMLElement>('[data-testid="scroller"]')!;
        const press = (key: string): void => {
            tree.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
            fixture.detectChanges();
        };
        const activeRow = (): HTMLElement => {
            const item = document.getElementById(tree.getAttribute('aria-activedescendant')!)!;
            return item.firstElementChild as HTMLElement;
        };
        const expectInView = (label: string): void => {
            const row = activeRow();
            expect(row.textContent?.trim()).toBe(label);
            const view = scroller.getBoundingClientRect();
            const rect = row.getBoundingClientRect();
            expect(rect.top).toBeGreaterThanOrEqual(view.top - 0.5);
            expect(rect.bottom).toBeLessThanOrEqual(view.bottom + 0.5);
        };

        for (let i = 0; i < 20; i++) press('ArrowDown');
        expect(scroller.scrollTop).toBeGreaterThan(0);
        expectInView('doc-7.md');

        press('Home');
        expectInView('src');

        fixture.destroy();
        fixture.nativeElement.remove();
    });
});

@Component({
    template: `
        <ui-tree selectable="single">
            <ui-tree-item value="src">
                <ui-tree-label>src</ui-tree-label>
                <ui-tree-item value="main"><ui-tree-label>main.ts</ui-tree-label></ui-tree-item>
            </ui-tree-item>
            <ui-tree-item value="notes">
                <ui-tree-label>
                    notes.md
                    <input aria-label="Rename" />
                    <button type="button" (click)="$event.stopPropagation(); shared = shared + 1">Share</button>
                </ui-tree-label>
            </ui-tree-item>
        </ui-tree>
    `,
    imports: [TreeComponent, TreeItemComponent, TreeLabelComponent],
})
class ControlTreeHost {
    shared = 0;
}

async function renderControlTree() {
    const fixture = TestBed.createComponent(ControlTreeHost);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    const item = (key: string): HTMLElement => root.querySelector<HTMLElement>(`[data-key="${key}"]`)!;
    return {
        fixture,
        item,
        tree: root.querySelector<HTMLElement>('[role="tree"]')!,
        row: (key: string): HTMLElement => item(key).firstElementChild as HTMLElement,
    };
}

/** Only a real browser moves focus on a click and turns keys into a control's own action. */
describe('Tree keyboard ownership (browser)', () => {
    it('takes focus itself when a row is clicked, so one press toggles that node once', async () => {
        const { fixture, item, row, tree } = await renderControlTree();

        await userEvent.click(row('src').querySelector('[data-slot="tree-label"]')!);
        expect(document.activeElement).toBe(tree);
        expect(getComputedStyle(tree).boxShadow).toBe('none');

        await userEvent.keyboard('{Enter}');
        await fixture.whenStable();
        expect(item('src').dataset['selected']).toBe('false');

        await userEvent.keyboard(' ');
        await fixture.whenStable();
        expect(item('src').dataset['selected']).toBe('true');
    });

    it('keeps the arrow keys after the chevron is clicked', async () => {
        const { fixture, item, row } = await renderControlTree();

        await userEvent.click(row('src').querySelector('button')!);
        await userEvent.keyboard('{ArrowDown}{ArrowDown}');
        await fixture.whenStable();

        expect(item('main').dataset['focused']).toBe('true');
    });

    it('leaves the keys of a control inside a node to that control', async () => {
        const { fixture, item, tree } = await renderControlTree();
        const field = fixture.nativeElement.querySelector('input') as HTMLInputElement;
        const share = item('notes').querySelector('button')!;

        field.focus();
        await userEvent.keyboard('a *b{Enter}');
        share.focus();
        await userEvent.keyboard('{Enter} ');
        await fixture.whenStable();

        expect(field.value).toBe('a *b');
        expect(fixture.componentInstance.shared).toBe(2);
        expect(tree.getAttribute('aria-activedescendant')).toBeNull();
        expect(item('src').dataset['expanded']).toBe('false');
    });
});
