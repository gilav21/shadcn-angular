// The scroller also holds the floating-filter row and the open cell editor, so its keydown handler sees keys typed
// into text controls. Those keys belong to the control: caret movement, Enter, Ctrl+Z/C/V must reach the browser.
// Every other control keeps the behaviour the grid had before: shortcuts and arrows still work from it.
import { TestBed } from '@angular/core/testing';
import { Component, viewChild } from '@angular/core';
import { afterEach, describe, it, expect, vi } from 'vitest';
import { DataTableComponent } from './data-table.component';
import type { ColumnDef } from './data-table.types';

interface Row { id: number; name: string }

const columns: ColumnDef<Row>[] = [
    { accessorKey: 'id', header: 'ID' },
    { accessorKey: 'name', header: 'Name', editable: true, enableFiltering: true, valueSetter: (row, value) => ({ ...row, name: String(value) }) },
];

@Component({
    standalone: true,
    imports: [DataTableComponent],
    template: `<ui-data-table [data]="data" [columns]="columns" [enableFloatingFilters]="true" [enableEditHistory]="true" [enableRowSelection]="true"
        [paginationState]="{ pageIndex: 0, pageSize: 100 }" />`,
})
class Host {
    readonly table = viewChild.required(DataTableComponent<Row>);
    readonly columns = columns;
    readonly data: Row[] = [{ id: 1, name: 'Ann' }, { id: 2, name: 'Bob' }];
}

const KEYS: Array<{ key: string; ctrlKey?: boolean }> = [
    { key: 'ArrowLeft' }, { key: 'Home' }, { key: 'Enter' }, { key: 'F2' }, { key: 'Escape' },
    { key: 'z', ctrlKey: true }, { key: 'y', ctrlKey: true }, { key: 'c', ctrlKey: true }, { key: 'v', ctrlKey: true },
];

async function mount() {
    await TestBed.configureTestingModule({ imports: [Host] }).compileComponents();
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;
    const table = fixture.componentInstance.table();
    table.focusedCell.set({ rowIndex: 0, columnKey: 'name' });
    const press = (target: Element, init: KeyboardEventInit) => {
        const event = new KeyboardEvent('keydown', { ...init, bubbles: true, cancelable: true });
        target.dispatchEvent(event);
        return event;
    };
    const pressedKeysPrevented = (target: Element, keys = KEYS) =>
        keys.filter((init) => press(target, init).defaultPrevented).map((init) => init.key);
    const cell = (row: number, column: string) => root.querySelector(`[data-row-index="${row}"] [data-column="${column}"]`)!;
    return { fixture, root, table, press, pressedKeysPrevented, cell };
}

describe('data-table keydown scope', () => {
    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it('keys typed into a floating-filter input or a select are left to the control', async () => {
        const { root, table, pressedKeysPrevented } = await mount();
        // With row selection on, the header's select-all checkbox is also an input outside the data rows.
        const scroller = root.querySelector('[data-row-index]')!.closest('[tabindex]')!;
        const filter = Array.from(scroller.querySelectorAll('input')).find((el) => el.type === 'text' && !el.closest('[data-row-index]'))!;
        expect(filter).toBeDefined(); // inside the scroller, so its keys really do reach the grid handler
        const range = document.createElement('input');
        range.type = 'range';
        const targets = [filter, document.createElement('select'), range, document.createElement('div'), document.createElement('div'), document.createElement('div')];
        targets[3].setAttribute('role', 'textbox');
        targets[4].contentEditable = 'true';
        targets[5].setAttribute('role', 'menuitem');
        // Directly in the scroller, not in a cell: a key from a control inside a cell is stopped at the cell and would not test the guard.
        scroller.append(...targets.slice(1));
        for (const target of targets) expect(pressedKeysPrevented(target), target.outerHTML.slice(0, 40)).toEqual([]);
        expect(table.editingCell()).toBeNull();
    });

    it('keys typed into the open cell editor are left to the editor', async () => {
        const { fixture, root, table, pressedKeysPrevented } = await mount();
        table.startEditing(0, 'name');
        fixture.detectChanges();
        await fixture.whenStable();
        const editor = root.querySelector<HTMLInputElement>('[data-row-index] input[data-edit-input]')!;
        // Enter commits and Escape cancels: the editor's own keys, which also detach the input mid-sequence.
        expect(pressedKeysPrevented(editor, KEYS.filter((init) => init.key !== 'Enter' && init.key !== 'Escape'))).toEqual([]);
    });

    it('a grid embedded in a textbox or contenteditable host of the page still handles its keys', async () => {
        const { root, table, cell, press } = await mount();
        const textbox = document.createElement('div');
        textbox.setAttribute('role', 'textbox');
        const editable = document.createElement('div');
        editable.contentEditable = 'true';
        document.body.append(textbox);
        textbox.append(editable);
        editable.append(root);
        table.focusedCell.set({ rowIndex: 0, columnKey: 'id' });
        press(cell(0, 'id'), { key: 'ArrowDown' });
        expect(table.focusedCell()).toEqual({ rowIndex: 1, columnKey: 'id' });
        textbox.remove();
    });

    it('a key something below the grid already handled is not handled again', async () => {
        const { table, cell, press } = await mount();
        cell(0, 'id').addEventListener('keydown', (event) => event.preventDefault()); // what a nested grid or a control does
        table.focusedCell.set({ rowIndex: 0, columnKey: 'id' });
        press(cell(0, 'id'), { key: 'ArrowDown' });
        expect(table.focusedCell()).toEqual({ rowIndex: 0, columnKey: 'id' });
    });

    it('Enter on the cell that holds focus opens the editor and stops there', async () => {
        const { fixture, root, table, press } = await mount();
        let reachedAncestor = false;
        root.addEventListener('keydown', () => {
            reachedAncestor = true;
        });
        const scroller = root.querySelector('[data-row-index]')!.closest<HTMLElement>('[tabindex]')!;
        table.focusedCell.set(null);
        scroller.focus();
        press(document.activeElement!, { key: 'ArrowDown' }); // focus moves onto the first cell, as a user's would
        press(document.activeElement!, { key: 'ArrowRight' });
        fixture.detectChanges();
        await fixture.whenStable();
        reachedAncestor = false;
        press(document.activeElement!, { key: 'Enter' });
        expect(table.editingCell()).toEqual({ rowIndex: 0, columnKey: 'name' });
        expect(reachedAncestor).toBe(false);
    });

    it('Enter on a cell that cannot be edited is left alone', async () => {
        const { root, table, cell, press } = await mount();
        let reachedAncestor = false;
        root.addEventListener('keydown', () => {
            reachedAncestor = true;
        });
        table.focusedCell.set({ rowIndex: 0, columnKey: 'id' });
        const event = press(cell(0, 'id'), { key: 'Enter' });
        expect(table.editingCell()).toBeNull();
        expect(reachedAncestor).toBe(true);
        expect(event.defaultPrevented).toBe(false);
    });

    it('Enter and F2 from a header or cell button do not open the editor', async () => {
        const { root, table, cell, press } = await mount();
        const headerButton = root.querySelector('[data-slot="table-header"] button')!;
        const cellButton = document.createElement('button');
        cell(0, 'name').append(cellButton);
        for (const target of [headerButton, cellButton]) {
            press(target, { key: 'Enter' });
            press(target, { key: 'F2' });
        }
        expect(table.editingCell()).toBeNull();
    });

    it('a key from a control inside a cell focuses that cell, as a click does, without opening its editor', async () => {
        const { table, cell, press } = await mount();
        const button = document.createElement('button');
        cell(1, 'name').append(button);
        table.focusedCell.set({ rowIndex: 0, columnKey: 'id' });
        press(button, { key: 'Enter' });
        expect(table.focusedCell()).toEqual({ rowIndex: 1, columnKey: 'name' });
        expect(table.editingCell()).toBeNull();
    });

    it('Space on a cell, or on a control inside it, stops there', async () => {
        const { root, cell, press } = await mount();
        const button = document.createElement('button');
        cell(0, 'name').append(button);
        const reached: string[] = [];
        root.addEventListener('keydown', (event) => {
            reached.push(event.target === button ? 'button' : 'cell');
        });
        press(cell(0, 'name'), { key: ' ' });
        press(button, { key: ' ' });
        expect(reached).toEqual([]);
    });

    it('copying the selected rows works from the checkboxes and buttons a click leaves focus on', async () => {
        const { root, table, cell, press } = await mount();
        const written: string[] = [];
        // Stubbed whole: jsdom has no navigator.clipboard to spy on.
        vi.stubGlobal('navigator', {
            clipboard: {
                writeText: (text: string) => {
                    written.push(text);
                    return Promise.resolve();
                },
            },
        });
        table.focusedCell.set(null);
        table.rowSelection.set({ '1': true });
        const actionButton = document.createElement('button');
        cell(0, 'name').append(actionButton);
        const holders = [
            root.querySelector('[data-row-index="0"] [data-column="_selection"] input[type="checkbox"]')!,
            root.querySelector('[data-slot="table-header"] input[type="checkbox"]')!,
            actionButton,
        ];
        for (const holder of holders) {
            // The second is the same key on a Hebrew layout.
            for (const init of [{ key: 'c', ctrlKey: true }, { key: 'ב', code: 'KeyC', ctrlKey: true }]) {
                written.length = 0;
                press(holder, init);
                expect(written.join(''), holder.outerHTML.slice(0, 40)).toContain('Ann');
            }
            // Ctrl+Shift+C is the browser's element inspector.
            expect(press(holder, { key: 'C', ctrlKey: true, shiftKey: true }).defaultPrevented).toBe(false);
        }
    });

    it('arrows still enter the grid from a header control, and Escape still clears the cell range from it', async () => {
        const { root, table, press } = await mount();
        const headerButton = root.querySelector('[data-slot="table-header"] button')!;
        table.focusedCell.set(null);
        expect(press(headerButton, { key: 'ArrowDown' }).defaultPrevented).toBe(true);
        expect(table.focusedCell()).toEqual({ rowIndex: 0, columnKey: 'id' });

        table.cellRange.set({ startRow: 0, startCol: 'id', endRow: 1, endCol: 'name' });
        press(headerButton, { key: 'Escape' });
        expect(table.cellRange()).toBeNull();
    });

    it('a held Enter does not commit the editor the first Enter just opened', async () => {
        const { fixture, root, table } = await mount();
        table.startEditing(0, 'name');
        fixture.detectChanges();
        await fixture.whenStable();
        const editor = root.querySelector<HTMLInputElement>('[data-row-index] input[data-edit-input]')!;
        editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', repeat: true, bubbles: true, cancelable: true }));
        expect(table.editingCell()).not.toBeNull();
        editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
        expect(table.editingCell()).toBeNull();
    });

    it('keys typed into a control inside a shadow root are left to it', async () => {
        const { root, table } = await mount();
        const host = document.createElement('div');
        const input = document.createElement('input');
        host.attachShadow({ mode: 'open' }).append(input);
        root.querySelector('[data-row-index]')!.closest('[tabindex]')!.append(host);
        const keys = KEYS.map((init) => ({ ...init, composed: true }));
        const prevented = keys.filter((init) => {
            const event = new KeyboardEvent('keydown', { ...init, bubbles: true, cancelable: true });
            input.dispatchEvent(event);
            return event.defaultPrevented;
        });
        expect(prevented).toEqual([]);
        expect(table.editingCell()).toBeNull();
    });

    it('a role inside a shadow root that owns its keys is left alone', async () => {
        const { root, table } = await mount();
        const host = document.createElement('div');
        const slider = document.createElement('div');
        slider.setAttribute('role', 'slider');
        const thumb = document.createElement('span'); // the key's origin: the role is on an ancestor, inside the shadow tree
        slider.append(thumb);
        host.attachShadow({ mode: 'open' }).append(slider);
        root.querySelector('[data-row-index]')!.closest('[tabindex]')!.append(host);
        table.focusedCell.set({ rowIndex: 0, columnKey: 'id' });
        const event = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true, composed: true });
        thumb.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(false);
        expect(table.focusedCell()).toEqual({ rowIndex: 0, columnKey: 'id' });
    });

    it('Enter from a selection cell does not edit the focused cell elsewhere', async () => {
        const { table, cell, press } = await mount();
        table.focusedCell.set({ rowIndex: 0, columnKey: 'name' });
        press(cell(0, '_selection'), { key: 'Enter' });
        expect(table.editingCell()).toBeNull();
    });

    it('Enter and F2 do not start an edit from a repeating key, and the repeat stops at the grid', async () => {
        const { root, table, cell, press } = await mount();
        let reachedAncestor = false;
        root.addEventListener('keydown', () => {
            reachedAncestor = true;
        });
        table.focusedCell.set({ rowIndex: 0, columnKey: 'name' });
        const target = cell(0, 'name');
        target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', repeat: true, bubbles: true, cancelable: true }));
        expect(table.editingCell()).toBeNull();
        expect(reachedAncestor).toBe(false);
        press(target, { key: 'Enter' });
        expect(table.editingCell()).toEqual({ rowIndex: 0, columnKey: 'name' });
    });

    it('the Enter that confirms an IME composition does not commit the editor', async () => {
        const { fixture, root, table } = await mount();
        table.startEditing(0, 'name');
        fixture.detectChanges();
        await fixture.whenStable();
        const editor = root.querySelector<HTMLInputElement>('[data-row-index] input[data-edit-input]')!;
        for (const ime of [{ isComposing: true }, { keyCode: 229 }]) {
            editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ...ime, bubbles: true, cancelable: true }));
            expect(table.editingCell()).not.toBeNull();
        }
    });
});
