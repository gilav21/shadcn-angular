import { describe, it, expect, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { TreeContextMenuDirective, type TreeContextMenuEvent } from './tree-context-menu.directive';
import { ContextMenuComponent } from './context-menu';
import { TreeComponent, TreeItemComponent, TreeLabelComponent } from './tree';

@Component({
  imports: [TreeContextMenuDirective, TreeComponent, TreeItemComponent, TreeLabelComponent],
  template: `
    <ui-tree selectable="single" [uiTreeContextMenu]="menu" (nodeContextMenu)="events.push($event)">
      <ui-tree-item value="src" [id]="'item-src'">
        <ui-tree-label>Source</ui-tree-label>
        <ui-tree-item value="main" [id]="'item-main'">
          <ui-tree-label>main.ts</ui-tree-label>
        </ui-tree-item>
      </ui-tree-item>
      <ui-tree-item value="assets" [id]="'item-assets'">
        <ui-tree-item value="logo" [id]="'item-logo'">
          <ui-tree-label>logo.svg</ui-tree-label>
        </ui-tree-item>
      </ui-tree-item>
    </ui-tree>
  `,
})
class Host {
  readonly menu = { show: vi.fn() } as unknown as ContextMenuComponent;
  readonly events: TreeContextMenuEvent<unknown>[] = [];
}

function setup() {
  const fixture = TestBed.createComponent(Host);
  fixture.detectChanges();
  const treeEl = fixture.debugElement.query(By.directive(TreeContextMenuDirective)).nativeElement as HTMLElement;
  const item = (id: string): HTMLElement => treeEl.querySelector<HTMLElement>(`#item-${id}`) as HTMLElement;
  return { fixture, comp: fixture.componentInstance, treeEl, item };
}

describe('TreeContextMenuDirective (real keyboard)', () => {
  it('opens for the active node, at its row, when the menu key is pressed on the tree', async () => {
    const { fixture, comp, treeEl, item } = setup();
    const tree = treeEl.querySelector<HTMLElement>('[role="tree"]') as HTMLElement;
    await userEvent.click(item('src').querySelector('button') as HTMLElement);
    // The last row, so the tree's own middle (where the browser aims the menu key) is not it.
    await userEvent.keyboard('{End}');
    fixture.detectChanges();
    expect(document.activeElement).toBe(tree);

    await userEvent.keyboard('{Shift>}{F10}{/Shift}');

    expect(comp.events.map((e) => (e.node as { key: string }).key)).toEqual(['assets']);
    const row = (item('assets').firstElementChild as HTMLElement).getBoundingClientRect();
    const [x, y] = vi.mocked(comp.menu.show).mock.calls[0];
    expect(x).toBeGreaterThanOrEqual(row.left);
    expect(x).toBeLessThanOrEqual(row.right);
    expect(y).toBeGreaterThanOrEqual(row.top);
    expect(y).toBeLessThanOrEqual(row.bottom);

    // A right click on the tree's own blank area is not the menu key: it names no node.
    tree.dispatchEvent(new MouseEvent('contextmenu', { button: 2, bubbles: true, cancelable: true }));
    expect(comp.events).toHaveLength(1);

    // Nor does the menu key once the active node is hidden by its collapsed parent.
    await userEvent.keyboard('{Home}{ArrowDown}');
    await userEvent.click(item('src').querySelector('button') as HTMLElement);
    fixture.detectChanges();
    await userEvent.keyboard('{Shift>}{F10}{/Shift}');
    expect(comp.events).toHaveLength(1);
  });
});
