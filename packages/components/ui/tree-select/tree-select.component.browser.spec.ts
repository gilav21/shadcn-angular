import { Component, effect, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { TreeSelectComponent } from './tree-select.component';
import { TreeNode } from '../tree';

const SAMPLE_NODES: TreeNode[] = [
    {
        key: 'documents',
        label: 'Documents',
        icon: '📁',
        children: [
            {
                key: 'work', label: 'Work', icon: '📂', children: [
                    { key: 'report', label: 'Report.docx', icon: '📄' },
                    { key: 'expenses', label: 'Expenses.xlsx', icon: '📊' }
                ]
            },
            {
                key: 'personal', label: 'Personal', icon: '📂', children: [
                    { key: 'resume', label: 'Resume.pdf', icon: '📄' }
                ]
            }
        ]
    },
    {
        key: 'images',
        label: 'Images',
        icon: '🖼️',
        children: [
            {
                key: 'vacation', label: 'Vacation', children: [
                    { key: 'beach', label: 'Beach.jpg', icon: '📷' },
                    { key: 'mountains', label: 'Mountains.jpg', icon: '📷' }
                ]
            }
        ]
    }
];

@Component({
    template: `
    <div style="overflow: hidden; width: 220px; height: 40px">
        <ui-tree-select [nodes]="nodes" />
    </div>
  `,
    imports: [TreeSelectComponent]
})
class ClippedTreeSelectHostComponent {
    nodes = SAMPLE_NODES;
}

function waitFrames(count: number): Promise<void> {
    return new Promise<void>(resolve => {
        const step = (left: number) => {
            if (left === 0) {
                resolve();
                return;
            }
            requestAnimationFrame(() => step(left - 1));
        };
        step(count);
    });
}

describe('TreeSelect top-layer escape', () => {
    let fixture: ComponentFixture<ClippedTreeSelectHostComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [ClippedTreeSelectHostComponent]
        }).compileComponents();

        fixture = TestBed.createComponent(ClippedTreeSelectHostComponent);
        fixture.detectChanges();
    });

    async function openPanel(): Promise<HTMLElement> {
        const trigger = fixture.debugElement.query(By.css('button[role="combobox"]'));
        trigger.nativeElement.click();
        fixture.detectChanges();
        await waitFrames(6);
        fixture.detectChanges();
        return fixture.nativeElement.querySelector('[data-slot="popover-content"]')
            ?? document.querySelector('[data-slot="popover-content"]');
    }

    it('promotes the tree panel out of an overflow-hidden ancestor', async () => {
        const panel = await openPanel();
        expect(panel).toBeTruthy();
        expect(panel.matches(':popover-open')).toBe(true);
    });

    it('releases the tree panel from the top layer on close', async () => {
        const panel = await openPanel();
        expect(panel.hasAttribute('popover')).toBe(true);

        const treeSelect = fixture.debugElement.query(By.directive(TreeSelectComponent)).componentInstance as TreeSelectComponent;
        treeSelect.isOpen.set(false);
        fixture.detectChanges();
        await waitFrames(2);

        expect(panel.hasAttribute('popover')).toBe(false);
    });
});

@Component({
    template: `
    <ui-tree-select [nodes]="nodes()" [formControl]="first" />
    <ui-tree-select [nodes]="nodes()" />
  `,
    imports: [TreeSelectComponent, ReactiveFormsModule]
})
class FormTreeSelectHostComponent {
    nodes = signal(SAMPLE_NODES);
    first = new FormControl<string | null>(null);
}

@Component({
    template: `<ui-tree-select [nodes]="nodes" [value]="value()" (selectionChange)="value.set($event.at(0) ?? null)" />`,
    imports: [TreeSelectComponent]
})
class ValueTreeSelectHostComponent {
    nodes: TreeNode[] = [{ key: '', label: 'All' }, ...SAMPLE_NODES];
    value = signal<string | null>(null);
}

describe('TreeSelect — a parent that binds [value] and echoes each choice', () => {
    it('clears on choosing its own choice again, and confirms a value the parent set', async () => {
        await TestBed.configureTestingModule({ imports: [ValueTreeSelectHostComponent] }).compileComponents();
        const fixture = TestBed.createComponent(ValueTreeSelectHostComponent);
        document.body.appendChild(fixture.nativeElement);
        fixture.detectChanges();
        const host = fixture.componentInstance;

        async function choose(label: string): Promise<string | null> {
            fixture.nativeElement.querySelector('button[role="combobox"]').click();
            fixture.detectChanges();
            await waitFrames(6);
            const labels = document.querySelectorAll<HTMLElement>('[data-slot="popover-content"] [data-slot="tree-label"]');
            Array.from(labels).find(el => el.textContent?.trim().endsWith(label))!.click();
            fixture.detectChanges();
            await fixture.whenStable();
            return host.value();
        }

        expect(await choose('All')).toBe('');
        expect(await choose('Documents')).toBe('documents');
        expect(await choose('Documents')).toBeNull();
        host.value.set('images');
        fixture.detectChanges();
        expect(await choose('Images')).toBe('images');

        fixture.destroy();
        fixture.nativeElement.remove();
    });
});

describe('TreeSelect — the tree shows the control value', () => {
    let fixture: ComponentFixture<FormTreeSelectHostComponent>;
    let host: FormTreeSelectHostComponent;

    beforeEach(async () => {
        await TestBed.configureTestingModule({ imports: [FormTreeSelectHostComponent] }).compileComponents();
        fixture = TestBed.createComponent(FormTreeSelectHostComponent);
        host = fixture.componentInstance;
        document.body.appendChild(fixture.nativeElement);
        fixture.detectChanges();
    });

    afterEach(() => {
        fixture.destroy();
        fixture.nativeElement.remove();
    });

    async function open(): Promise<void> {
        fixture.nativeElement.querySelector('button[role="combobox"]').click();
        fixture.detectChanges();
        await waitFrames(6);
        fixture.detectChanges();
    }

    /** The first tree-select's open panel, wherever the top layer moved it. */
    function item(label: string): HTMLElement | undefined {
        const panel = document.querySelector('[data-slot="popover-content"]')!;
        return Array.from(panel.querySelectorAll<HTMLElement>('[role="treeitem"]'))
            .find(el => el.querySelector('[data-slot="tree-label"]')?.textContent?.trim().endsWith(label));
    }

    function pick(label: string): void {
        item(label)!.querySelector<HTMLElement>('[data-slot="tree-label"]')!.click();
        fixture.detectChanges();
    }

    it('selects a node again after the form was reset, rather than clearing', async () => {
        await open();
        pick('Documents');
        host.first.reset();
        fixture.detectChanges();

        await open();
        expect(item('Documents')!.getAttribute('aria-selected')).toBe('false');
        pick('Documents');

        expect(host.first.value).toBe('documents');
    });

    it('reveals and marks a written value however deep it is, keeping what was already open', async () => {
        await open();
        item('Images')!.querySelector<HTMLButtonElement>('button')!.click();
        host.first.setValue('resume');
        fixture.detectChanges();
        await waitFrames(6);
        fixture.detectChanges();

        expect(item('Resume.pdf')?.getAttribute('aria-selected')).toBe('true');
        expect(item('Vacation')).toBeDefined();

        item('Documents')!.querySelector<HTMLButtonElement>('button')!.click();
        host.nodes.set([...SAMPLE_NODES]);
        fixture.detectChanges();
        await fixture.whenStable();

        expect(item('Documents')!.getAttribute('aria-expanded')).toBe('false');
    });

    it('confirms a written value chosen again, and clears it only on the choice after', async () => {
        host.first.setValue('documents');
        fixture.detectChanges();

        await open();
        pick('Documents');
        expect(host.first.value).toBe('documents');

        await open();
        pick('Documents');
        expect(host.first.value).toBeNull();
    });

    it('leaves the choice alone when an effect is what writes the form value', async () => {
        const folder = signal('images');
        TestBed.runInInjectionContext(() => effect(() => host.first.setValue(folder())));
        fixture.detectChanges();

        await open();
        pick('Documents');
        await fixture.whenStable();

        expect(host.first.value).toBe('documents');
    });

    it('places the panel at its revealed height, inside the viewport', async () => {
        const first: HTMLElement = fixture.nativeElement.querySelector('ui-tree-select');
        Object.assign(first.style, { position: 'fixed', display: 'block', width: '220px', bottom: '120px', left: '8px' });
        host.first.setValue('resume');
        fixture.detectChanges();

        await open();
        await waitFrames(4);

        const panel = document.querySelector('[data-slot="popover-content"]')!.getBoundingClientRect();
        expect(panel.bottom).toBeLessThanOrEqual(globalThis.innerHeight);
    });

    it('points each trigger at its own popup', () => {
        const controlled = Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('button[role="combobox"]'))
            .map(button => button.getAttribute('aria-controls')!);

        expect(new Set(controlled).size).toBe(2);
        expect(controlled.map(id => document.querySelectorAll(`[id="${id}"]`).length)).toEqual([1, 1]);
    });
});

@Component({
    template: `<ui-tree-select [nodes]="nodes" style="display: block; width: 220px" />`,
    imports: [TreeSelectComponent]
})
class TallTreeSelectHostComponent {
    nodes: TreeNode[] = Array.from({ length: 80 }, (_, i) => ({ key: `n${i}`, label: `Folder ${i}` }));
}

describe('TreeSelect — a tree taller than the viewport', () => {
    let fixture: ComponentFixture<TallTreeSelectHostComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({ imports: [TallTreeSelectHostComponent] }).compileComponents();
        fixture = TestBed.createComponent(TallTreeSelectHostComponent);
        document.body.appendChild(fixture.nativeElement);
        fixture.detectChanges();
    });

    afterEach(() => {
        fixture.destroy();
        fixture.nativeElement.remove();
    });

    it('stays inside the viewport and scrolls to its last node', async () => {
        fixture.nativeElement.querySelector('button[role="combobox"]').click();
        fixture.detectChanges();
        await waitFrames(6);
        fixture.detectChanges();

        const panel = document.querySelector('[data-slot="popover-content"]')!;
        const scroller = panel.querySelector<HTMLElement>('ui-tree')!.parentElement!;
        expect(panel.getBoundingClientRect().bottom).toBeLessThanOrEqual(globalThis.innerHeight);
        expect(scroller.scrollHeight).toBeGreaterThan(scroller.clientHeight);

        // The tree's focus ring (2px ring + 2px offset) must fit inside the scroller, which would clip it.
        const frame = scroller.getBoundingClientRect();
        const tree = scroller.querySelector('[role="tree"]')!.getBoundingClientRect();
        expect(tree.top - frame.top).toBeGreaterThanOrEqual(4);
        expect(tree.left - frame.left).toBeGreaterThanOrEqual(4);
        expect(frame.right - tree.right).toBeGreaterThanOrEqual(4);

        scroller.scrollTop = scroller.scrollHeight;
        const last = Array.from(panel.querySelectorAll<HTMLElement>('[role="treeitem"]')).at(-1)!;
        const box = scroller.getBoundingClientRect();
        expect(last.getBoundingClientRect().bottom).toBeLessThanOrEqual(box.bottom + 1);
        expect(last.getBoundingClientRect().top).toBeGreaterThanOrEqual(box.top);
    });
});
