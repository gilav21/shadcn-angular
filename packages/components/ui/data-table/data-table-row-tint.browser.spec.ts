// Row selection tint, read from computed style: it needs the component CSS to
// resolve, which jsdom does not do.
import { TestBed } from '@angular/core/testing';
import { Component } from '@angular/core';
import { describe, it, expect } from 'vitest';
import { DataTableComponent } from './data-table.component';
import type { ColumnDef } from './data-table.types';

interface Row { id: number; name: string }

@Component({
    standalone: true,
    imports: [DataTableComponent],
    template: `<ui-data-table [data]="data" [columns]="columns" [enableRowSelection]="true" [rowSelection]="selection"
        [paginationState]="{ pageIndex: 0, pageSize: 100 }" />`,
})
class Host {
    readonly data: Row[] = [{ id: 1, name: 'Ann' }, { id: 2, name: 'Bob' }];
    readonly columns: ColumnDef<Row>[] = [{ accessorKey: 'id', header: 'ID' }, { accessorKey: 'name', header: 'Name' }];
    readonly selection: Record<string, boolean> = { '2': true };
}

describe('data-table row state is visible', () => {
    it('plain cells let the row tint show; pinned cells stay opaque and carry the tint over it', async () => {
        await TestBed.configureTestingModule({ imports: [Host] }).compileComponents();
        const fixture = TestBed.createComponent(Host);
        fixture.detectChanges();
        await fixture.whenStable();
        const [other, selected] = fixture.nativeElement.querySelectorAll('[data-slot="table-body"] [data-slot="table-row"]:not([aria-hidden="true"])');
        const bg = (el: Element) => getComputedStyle(el).backgroundColor;
        const image = (el: Element) => getComputedStyle(el).backgroundImage;
        // The selection column is pinned; the data columns are not.
        const pinned = (row: HTMLElement) => row.children[0];
        const plain = (row: HTMLElement) => row.children[1];

        expect(bg(plain(selected))).toBe('rgba(0, 0, 0, 0)');
        expect(bg(pinned(selected))).not.toBe('rgba(0, 0, 0, 0)');
        expect(image(pinned(selected))).toContain('gradient');
        expect(image(pinned(other))).toBe('none');
    });
});
