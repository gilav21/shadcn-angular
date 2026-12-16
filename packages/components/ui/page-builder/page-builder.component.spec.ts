import { ComponentFixture, TestBed } from '@angular/core/testing';
import { PageBuilderComponent } from './page-builder.component';
import { ComponentMeta, PageBuilderViewMode, PageData } from '../../lib/page-builder.types';
import { By } from '@angular/platform-browser';
import { BentoGridComponent } from '../bento-grid';
import { PAGE_BUILDER_LOCALES } from './page-builder.locales';
import { PROPERTY_EDITOR_LOCALES } from './sub/property-editor.locales';
import { Component, input } from '@angular/core';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// jest's jsdom lacks the object-URL APIs the blob-download path spies on —
// polyfill only when absent so vi.spyOn has a method to replace (both runners).
const urlApi = URL as unknown as {
    createObjectURL?: (blob: unknown) => string;
    revokeObjectURL?: (url: string) => void;
};
urlApi.createObjectURL ??= () => 'blob:mock';
urlApi.revokeObjectURL ??= () => undefined;

@Component({
    template: '<div class="mock-widget">Mock Widget</div>',
    standalone: true
})
class MockWidgetComponent { }

@Component({
    selector: 'mock-progress',
    template: '<div>{{ value() }}</div>',
    standalone: true,
})
class MockProgressComponent {
    readonly value = input<number>(0);
    readonly label = input<string>('');
    readonly disabled = input<boolean>(false);
}

@Component({ selector: 'mock-aliased', template: '', standalone: true })
class MockAliasedComponent {
    readonly sizeInput = input(3, { alias: 'size' });
}

/**
 * jsdom's `File`/`Blob` does not implement `.text()`, so build a minimal
 * file-like object whose `.text()` resolves the given string. This keeps the
 * import/deserialize paths deterministic under both jsdom and ts-jest.
 */
function textFile(content: string): File {
    return { text: (): Promise<string> => Promise.resolve(content) } as unknown as File;
}

describe('PageBuilderComponent', () => {
    let component: PageBuilderComponent;
    let fixture: ComponentFixture<PageBuilderComponent>;

    const mockComponents: ComponentMeta[] = [
        {
            id: 'mock-widget',
            name: 'Mock Widget',
            category: 'Test',
            icon: 'box',
            component: MockWidgetComponent,
            defaultCols: 2,
            defaultRows: 2
        }
    ];

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [PageBuilderComponent]
        }).compileComponents();

        fixture = TestBed.createComponent(PageBuilderComponent);
        component = fixture.componentInstance;
        fixture.componentRef.setInput('components', mockComponents);
        fixture.detectChanges();
    });

    it('should render sidebar with components', () => {
        const sidebar = fixture.debugElement.query(By.css('aside'));
        expect(sidebar).toBeTruthy();

        const category = sidebar.query(By.css('h3'));
        expect(category.nativeElement.textContent).toContain('Test');

        const widget = sidebar.query(By.css('[draggable="true"]'));
        expect(widget).toBeTruthy();
        expect(widget.nativeElement.textContent).toContain('Mock Widget');
    });

    it('speaks the chosen locale in the palette, toolbar, canvas and inspector, interpolating the add label', () => {
        fixture.componentRef.setInput('locale', 'de');
        fixture.detectChanges();
        const el = fixture.nativeElement as HTMLElement;
        expect(el.querySelector('aside')!.getAttribute('aria-label')).toBe('Komponenten');
        expect(el.querySelector('[data-slot="page-builder-palette-add"]')!.getAttribute('aria-label')).toBe('Mock Widget hinzufügen');
        expect(el.textContent).toContain('0 Elemente');
        expect(el.textContent).toContain('Komponenten hierher ziehen');
        expect(el.textContent).toContain('Rastereinstellungen');
        expect(el.textContent).toContain('Zeilenhöhe');
        expect(el.textContent).not.toContain('Row Height');

        // A dictionary object (not a registry key) must localise the inspector too: the property editor
        // has its own dictionary type, so it is handed the resolved language, not this component's dictionary.
        fixture.componentRef.setInput('locale', PAGE_BUILDER_LOCALES['de']);
        component.addItem(mockComponents[0]);
        fixture.detectChanges();
        const inspector = el.querySelector('ui-property-editor')!.textContent!;
        expect(inspector).toContain(PROPERTY_EDITOR_LOCALES['de'].deleteComponent);
        expect(inspector).not.toContain(PROPERTY_EDITOR_LOCALES['en'].deleteComponent);

        fixture.componentRef.setInput('locale', 'he');
        fixture.detectChanges();
        expect(el.querySelector('aside')!.getAttribute('dir')).toBe('rtl');
    });

    it('should update grid settings', () => {
        component.gridRowHeight.set('150px');
        fixture.detectChanges();

        expect(component.gridRowHeight()).toBe('150px');
        const bentoGrid = fixture.debugElement.query(By.directive(BentoGridComponent));
        expect(bentoGrid.componentInstance.rowHeight()).toBe('150px');
    });

    it('adds a palette widget with its add button, for devices that cannot drag', () => {
        const buttons = fixture.nativeElement.querySelectorAll('[data-slot="page-builder-palette-add"]');
        expect(buttons).toHaveLength(mockComponents.length);

        (buttons[0] as HTMLButtonElement).click();

        expect(component.items()).toHaveLength(1);
        expect(component.items()[0].content).toBe(mockComponents[0].component);
    });

    it('selecting an item exposes it as the selection, and deleting it clears the selection', () => {
        component.addItem(mockComponents[0]);
        fixture.detectChanges();

        const item = component.items()[0];
        component.onSelectionChange([item.id]);
        fixture.detectChanges();
        expect(component.selectedItemId()).toBe(item.id);

        component.onDeleteItem();
        fixture.detectChanges();

        expect(component.items()).toHaveLength(0);
        expect(component.selectedItemId()).toBeNull();
    });

    it('shows Save by default with Export hidden, shows Export with enableExport, and hides Save with enableSave off', () => {
        const saveBtn = (): unknown => fixture.debugElement.query(By.css('button[title="Save Layout"]'));
        const exportBtn = (): unknown => fixture.debugElement.query(By.css('button[title="Export Layout as File"]'));
        expect(saveBtn()).toBeTruthy();
        expect(exportBtn()).toBeNull();

        fixture.componentRef.setInput('enableExport', true);
        fixture.detectChanges();
        expect(exportBtn()).toBeTruthy();

        fixture.componentRef.setInput('enableSave', false);
        fixture.detectChanges();
        expect(saveBtn()).toBeNull();
    });

    it('should emit (save) with the current layout when Save is clicked', () => {
        component.addItem(mockComponents[0]);
        fixture.detectChanges();

        let emitted: PageData | undefined;
        component.save.subscribe((payload: PageData) => { emitted = payload; });

        const saveBtn = fixture.debugElement.query(By.css('button[title="Save Layout"]'));
        saveBtn.nativeElement.click();

        expect(emitted).toBeDefined();
        expect(emitted!.items).toHaveLength(1);
        expect(emitted!.items[0].componentId).toBe('mock-widget');
        expect(emitted!.grid.rowHeight).toBe('20px');
        expect(emitted!.grid.squareCells).toBe(true);
        expect(typeof emitted!.timestamp).toBe('string');
    });

    it('should load initial state from [data] input', () => {
        const initial: PageData = {
            grid: {
                cols: 8,
                rowHeight: '40px',
                columnWidth: '40px',
                gap: '2rem',
                showBorders: false,
                borderRadius: '1rem',
                itemPadding: '0.5rem',
                squareCells: true,
            },
            items: [
                { id: 'seed-1', x: 1, y: 2, cols: 3, rows: 3, componentId: 'mock-widget', inputs: { label: 'hello' } },
            ],
        };

        fixture.componentRef.setInput('data', initial);
        fixture.detectChanges();

        expect(component.gridCols()).toBe(8);
        expect(component.gridRowHeight()).toBe('40px');
        expect(component.gridGap()).toBe('2rem');
        expect(component.items()).toHaveLength(1);
        const loaded = component.items()[0];
        expect(loaded.id).toBe('seed-1');
        expect(loaded.content).toBe(MockWidgetComponent);
        expect(loaded.inputs?.['label']).toBe('hello');
    });

    it('should re-apply layout when [data] input reference changes', () => {
        const first: PageData = {
            grid: { cols: 12, rowHeight: '20px', columnWidth: '20px', gap: '1rem', showBorders: true, borderRadius: '0.5rem', itemPadding: '1rem', squareCells: true },
            items: [{ id: 'a', x: 0, y: 0, cols: 2, rows: 2, componentId: 'mock-widget' }],
        };
        fixture.componentRef.setInput('data', first);
        fixture.detectChanges();
        expect(component.items().map(i => i.id)).toEqual(['a']);

        const second: PageData = {
            ...first,
            items: [
                { id: 'b', x: 0, y: 0, cols: 2, rows: 2, componentId: 'mock-widget' },
                { id: 'c', x: 2, y: 0, cols: 2, rows: 2, componentId: 'mock-widget' },
            ],
        };
        fixture.componentRef.setInput('data', second);
        fixture.detectChanges();
        expect(component.items().map(i => i.id)).toEqual(['b', 'c']);
    });

    it('should emit (viewModeChange) when toggling view mode', () => {
        const emitted: PageBuilderViewMode[] = [];
        component.viewModeChange.subscribe((mode: PageBuilderViewMode) => emitted.push(mode));

        component.toggleViewMode();
        expect(component.viewMode()).toBe('preview');
        expect(emitted).toEqual(['preview']);

        component.toggleViewMode();
        expect(component.viewMode()).toBe('edit');
        expect(emitted).toEqual(['preview', 'edit']);
    });
});

describe('PageBuilderComponent — editor behavior', () => {
    let component: PageBuilderComponent;
    let fixture: ComponentFixture<PageBuilderComponent>;

    const progressMeta: ComponentMeta = {
        id: 'progress',
        name: 'Progress Bar',
        category: 'Data',
        icon: 'activity',
        component: MockProgressComponent,
        defaultCols: 3,
        defaultRows: 1,
        defaultInputs: { value: 40, label: 'CPU' },
    };
    const widgetMeta: ComponentMeta = {
        id: 'mock-widget',
        name: 'Mock Widget',
        category: 'Basic',
        icon: 'box',
        component: MockWidgetComponent,
        defaultCols: 2,
        defaultRows: 2,
    };
    const components = [widgetMeta, progressMeta];

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [PageBuilderComponent],
        }).compileComponents();

        fixture = TestBed.createComponent(PageBuilderComponent);
        component = fixture.componentInstance;
        fixture.componentRef.setInput('components', components);
        fixture.detectChanges();
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    describe('sidebar derivation', () => {
        it('derives sorted categories and groups components by category', () => {
            fixture.componentRef.setInput('components', [progressMeta, widgetMeta]);
            fixture.detectChanges();
            expect(component.categories()).toEqual(['Basic', 'Data']);
            const grouped = component.componentsByCategory();
            expect(grouped['Basic'].map(c => c.id)).toEqual(['mock-widget']);
            expect(grouped['Data'].map(c => c.id)).toEqual(['progress']);
        });
    });

    describe('addItem placement', () => {
        it('auto-stacks items below existing ones when no coordinates given', () => {
            component.addItem(widgetMeta); // y=0, rows=2
            component.addItem(progressMeta); // should drop below -> y=2
            const [first, second] = component.items();
            expect(first.y).toBe(0);
            expect(second.y).toBe(2);
            expect(component.selectedItemId()).toBe(second.id);
        });

        it('places an item at explicit coordinates from an external drop', () => {
            component.onExternalDrop({ widgetId: 'progress', targetId: null, x: 4, y: 6 });
            const item = component.items()[0];
            expect(item.x).toBe(4);
            expect(item.y).toBe(6);
            expect(item.content).toBe(MockProgressComponent);
            expect(item.cols).toBe(3);
            expect(item.rows).toBe(1);
            expect(item.inputs).toEqual({ value: 40, label: 'CPU' });
        });

        it('ignores an external drop for an unknown widget id', () => {
            component.onExternalDrop({ widgetId: 'does-not-exist', targetId: null });
            expect(component.items()).toHaveLength(0);
        });
    });

    describe('onDragStart', () => {
        it('writes the widget payload onto the drag dataTransfer, and is a no-op without one', () => {
            const setData = vi.fn();
            const dataTransfer = { setData, effectAllowed: '' } as unknown as DataTransfer;
            const event = { dataTransfer } as unknown as DragEvent;

            component.onDragStart(event, progressMeta);

            expect(setData).toHaveBeenCalledWith('application/json', JSON.stringify({ type: 'widget', id: 'progress' }));
            expect(dataTransfer.effectAllowed).toBe('all');

            expect(() => component.onDragStart({} as DragEvent, progressMeta)).not.toThrow();
        });
    });

    describe('onItemChange', () => {
        it('updates a layout property (cols) directly on the item', () => {
            component.addItem(widgetMeta);
            const id = component.items()[0].id;

            component.onItemChange({ id, prop: 'cols', value: 5 });
            expect(component.items()[0].cols).toBe(5);
            expect(component.items()[0].inputs).toEqual({});
        });

        it('updates a non-layout property into the item inputs map', () => {
            component.addItem(progressMeta);
            const id = component.items()[0].id;

            component.onItemChange({ id, prop: 'label', value: 'Memory' });
            expect(component.items()[0].inputs?.['label']).toBe('Memory');
            expect(component.items()[0].inputs?.['value']).toBe(40);
        });

        it('ignores changes for an empty id', () => {
            component.addItem(widgetMeta);
            const before = component.items()[0];
            component.onItemChange({ id: '', prop: 'cols', value: 9 });
            expect(component.items()[0]).toBe(before);
        });
    });

    describe('instanceMap', () => {
        it('records a component instance on init and drops it on delete', () => {
            component.addItem(widgetMeta);
            const id = component.items()[0].id;
            const instance = { value: () => 10 };

            component.onComponentInit({ id, ref: { instance } as never });
            expect(component.instanceMap().get(id)).toBe(instance);

            component.selectedItemId.set(id);
            component.onDeleteItem();
            expect(component.instanceMap().has(id)).toBe(false);
        });
    });

    describe('grid settings', () => {
        it('appends px to numeric grid values and leaves unit values untouched', () => {
            component.updateGridSetting(component.gridGap, '24');
            expect(component.gridGap()).toBe('24px');

            component.updateGridSetting(component.gridGap, '2rem');
            expect(component.gridGap()).toBe('2rem');
        });

        it('keeps column width mirrored to row height while square cells is on', () => {
            expect(component.gridSquareCells()).toBe(true);
            component.gridRowHeight.set('30px');
            fixture.detectChanges();
            expect(component.gridColumnWidth()).toBe('30px');
        });

        it('toggles square cells off and restores 1fr column width', () => {
            component.gridRowHeight.set('30px');
            fixture.detectChanges();
            component.toggleSquareCells();
            expect(component.gridSquareCells()).toBe(false);
            expect(component.gridColumnWidth()).toBe('1fr');

            component.toggleSquareCells();
            expect(component.gridSquareCells()).toBe(true);
            expect(component.gridColumnWidth()).toBe(component.gridRowHeight());
        });
    });

    describe('simulated data', () => {
        it('advances progress values on an interval while simulating', () => {
            vi.useFakeTimers();
            try {
                component.addItem(progressMeta);
                const id = component.items()[0].id;
                component.onItemChange({ id, prop: 'value', value: 0 });

                component.toggleSimulatedData();
                expect(component.simulatingData()).toBe(true);

                vi.advanceTimersByTime(1000);
                expect(component.items()[0].inputs?.['value']).toBe(5);
                vi.advanceTimersByTime(1000);
                expect(component.items()[0].inputs?.['value']).toBe(10);

                component.toggleSimulatedData();
                expect(component.simulatingData()).toBe(false);
                vi.advanceTimersByTime(1000);
                expect(component.items()[0].inputs?.['value']).toBe(10);
            } finally {
                vi.useRealTimers();
            }
        });

        it('stops the feed when the builder is destroyed', () => {
            vi.useFakeTimers();
            try {
                component.addItem(progressMeta);
                const id = component.items()[0].id;
                component.onItemChange({ id, prop: 'value', value: 0 });

                component.toggleSimulatedData();
                vi.advanceTimersByTime(1000);
                expect(component.items()[0].inputs?.['value']).toBe(5);

                fixture.destroy();
                vi.advanceTimersByTime(3000);

                expect(component.items()[0].inputs?.['value']).toBe(5);
                expect(component.simulatingData()).toBe(false);
            } finally {
                vi.useRealTimers();
            }
        });
    });

    describe('getComponentMeta + input introspection', () => {
        it('synthesizes auto inputs from component metadata with resolved types', () => {
            component.addItem(progressMeta);
            const item = component.items()[0];

            const meta = component.getComponentMeta(item);
            expect(meta).toBeDefined();
            const byName = new Map(meta!.inputs!.map(i => [i.name, i]));
            expect(byName.get('value')?.type).toBe('number');
            expect(byName.get('label')?.type).toBe('string');
            expect(byName.get('disabled')?.type).toBe('boolean');
        });

        it('infers a boolean type from a live instance signal value', () => {
            component.addItem(progressMeta);
            const item = component.items()[0];
            component.onComponentInit({ id: item.id, ref: { instance: { value: () => true } } as never });

            const meta = component.getComponentMeta(item);
            const valueInput = meta!.inputs!.find(i => i.name === 'value');
            expect(valueInput?.type).toBe('boolean');
        });

        it('offers an aliased input by the name it is set by, typed from what the widget holds', () => {
            const aliased: ComponentMeta = { ...progressMeta, component: MockAliasedComponent, defaultInputs: {} };
            const f = TestBed.createComponent(PageBuilderComponent);
            f.componentRef.setInput('components', [aliased]);
            f.detectChanges();
            const cmp = f.componentInstance;
            cmp.addItem(aliased);
            const item = cmp.items()[0];
            cmp.onComponentInit({ id: item.id, ref: { instance: { sizeInput: () => 3 } } as never });

            expect(cmp.getComponentMeta(item)!.inputs).toEqual([{ name: 'size', type: 'number', defaultValue: undefined }]);
        });

        it('returns undefined for an item whose component is not registered', () => {
            const orphan = { id: 'x', x: 0, y: 0, cols: 1, rows: 1, content: MockWidgetComponent };
            const empty = TestBed.createComponent(PageBuilderComponent);
            empty.componentRef.setInput('components', []);
            empty.detectChanges();
            expect(empty.componentInstance.getComponentMeta(orphan)).toBeUndefined();
        });

        it('merges manual input definitions over the auto-derived ones', () => {
            const withManual: ComponentMeta = {
                ...progressMeta,
                inputs: [
                    { name: 'value', type: 'number', label: 'Percent' },
                    { name: 'mode', type: 'select', options: ['a', 'b'] },
                ],
            };
            const f = TestBed.createComponent(PageBuilderComponent);
            f.componentRef.setInput('components', [withManual]);
            f.detectChanges();
            const cmp = f.componentInstance;
            cmp.addItem(withManual);

            const meta = cmp.getComponentMeta(cmp.items()[0]);
            const byName = new Map(meta!.inputs!.map(i => [i.name, i]));
            expect(byName.get('value')?.label).toBe('Percent');
            expect(byName.get('mode')?.type).toBe('select');
        });
    });

    describe('selectedComponentMeta', () => {
        it('exposes meta for the selected item and undefined when nothing is selected', () => {
            expect(component.selectedComponentMeta()).toBeUndefined();
            component.addItem(progressMeta);
            component.selectedItemId.set(component.items()[0].id);
            expect(component.selectedComponentMeta()?.id).toBe('progress');
        });
    });

    describe('serialization round-trip', () => {
        it('imports a JSON layout via handleFileInput and rebuilds items', async () => {
            const layout: PageData = {
                grid: { cols: 6, rowHeight: '50px', columnWidth: '50px', gap: '1rem', showBorders: false, borderRadius: '1rem', itemPadding: '0.5rem', squareCells: true },
                items: [
                    { id: 'p1', x: 0, y: 0, cols: 3, rows: 1, componentId: 'progress', inputs: { value: 70 } },
                    { id: 'ghost', x: 0, y: 0, cols: 1, rows: 1, componentId: 'unknown-comp' },
                ],
            };
            const file = textFile(JSON.stringify(layout));
            const event = { target: { files: [file] } } as unknown as Event;

            await component.handleFileInput(event);

            expect(component.gridCols()).toBe(6);
            expect(component.gridRowHeight()).toBe('50px');
            expect(component.items().map(i => i.id)).toEqual(['p1']);
            expect(component.items()[0].inputs?.['value']).toBe(70);
            expect(component.selectedItemId()).toBeNull();
        });

        it('alerts and applies nothing for a malformed layout, unparseable JSON, or no selected file', async () => {
            const alertSpy = vi.spyOn(globalThis, 'alert').mockImplementation(() => undefined);
            component.addItem(widgetMeta);

            await component.handleFileInput({ target: { files: [textFile('{"not":"a layout"}')] } } as unknown as Event);
            expect(alertSpy).toHaveBeenCalledWith('Invalid layout file format');
            expect(component.items()).toHaveLength(1);

            await component.handleFileInput({ target: { files: [textFile('not json at all')] } } as unknown as Event);
            expect(alertSpy).toHaveBeenCalledWith('Failed to parse layout file');
            expect(component.items()).toHaveLength(1);

            alertSpy.mockClear();
            await component.handleFileInput({ target: { files: [] } } as unknown as Event);
            expect(alertSpy).not.toHaveBeenCalled();
            expect(component.items()).toHaveLength(1);
        });
    });

    describe('export / import via File System Access API', () => {
        it('exportJson writes the serialized layout through showSaveFilePicker', async () => {
            component.addItem(progressMeta);

            const write = vi.fn<(data: string) => Promise<void>>(() => Promise.resolve());
            const close = vi.fn(() => Promise.resolve(undefined));
            const createWritable = vi.fn(() => Promise.resolve({ write, close }));
            const showSaveFilePicker = vi.fn(() => Promise.resolve({ createWritable }));
            (globalThis as unknown as { showSaveFilePicker: unknown }).showSaveFilePicker = showSaveFilePicker;

            try {
                await component.exportJson();
                expect(showSaveFilePicker).toHaveBeenCalled();
                expect(write).toHaveBeenCalledTimes(1);
                const payload = JSON.parse(write.mock.calls[0][0] as string) as PageData;
                expect(payload.items[0].componentId).toBe('progress');
                expect(close).toHaveBeenCalledTimes(1);
            } finally {
                delete (globalThis as unknown as Record<string, unknown>)['showSaveFilePicker'];
            }
        });

        it('importJson reads a picked file and applies the layout', async () => {
            const layout: PageData = {
                grid: { cols: 4, rowHeight: '20px', columnWidth: '20px', gap: '1rem', showBorders: true, borderRadius: '0.5rem', itemPadding: '1rem', squareCells: true },
                items: [{ id: 'imp', x: 0, y: 0, cols: 2, rows: 2, componentId: 'mock-widget' }],
            };
            const file = textFile(JSON.stringify(layout));
            const getFile = vi.fn(() => Promise.resolve(file));
            const showOpenFilePicker = vi.fn(() => Promise.resolve([{ getFile }]));
            (globalThis as unknown as { showOpenFilePicker: unknown }).showOpenFilePicker = showOpenFilePicker;

            try {
                await component.importJson();
                expect(showOpenFilePicker).toHaveBeenCalled();
                expect(component.gridCols()).toBe(4);
                expect(component.items().map(i => i.id)).toEqual(['imp']);
            } finally {
                delete (globalThis as unknown as Record<string, unknown>)['showOpenFilePicker'];
            }
        });

        it('importJson falls back to the hidden file input when the picker is unavailable', async () => {
            delete (globalThis as unknown as Record<string, unknown>)['showOpenFilePicker'];
            const realInput = fixture.debugElement.query(By.css('#import-json-input')).nativeElement as HTMLInputElement;
            const clickSpy = vi.spyOn(realInput, 'click').mockImplementation(() => undefined);

            await component.importJson();

            expect(clickSpy).toHaveBeenCalled();
        });
    });

    describe('clearBoard', () => {
        it('removes all items, clears selection and instances', () => {
            component.addItem(widgetMeta);
            component.addItem(progressMeta);
            component.selectedItemId.set(component.items()[0].id);
            component.onComponentInit({ id: component.items()[0].id, ref: { instance: {} } as never });

            component.clearBoard();
            expect(component.items()).toEqual([]);
            expect(component.selectedItemId()).toBeNull();
            expect(component.instanceMap().size).toBe(0);
        });
    });

    describe('onItemsChange', () => {
        it('replaces the items signal (drag/resize persistence)', () => {
            const next = [{ id: 'm', x: 1, y: 1, cols: 4, rows: 4, content: MockWidgetComponent }];
            component.onItemsChange(next);
            expect(component.items()).toBe(next);
            expect(component.items()[0].cols).toBe(4);
        });
    });

    describe('simulation leaves non-progress items untouched', () => {
        it('returns non-progress items unchanged on each tick', () => {
            vi.useFakeTimers();
            try {
                component.addItem(widgetMeta);
                const widgetId = component.items()[0].id;
                component.addItem(progressMeta);
                component.onItemChange({ id: component.items()[1].id, prop: 'value', value: 0 });

                component.toggleSimulatedData();
                vi.advanceTimersByTime(1000);

                const widget = component.items().find(i => i.id === widgetId);
                expect(widget?.inputs).toEqual({});
                expect(component.items()[1].inputs?.['value']).toBe(5);
                component.toggleSimulatedData();
            } finally {
                vi.useRealTimers();
            }
        });
    });

    describe('onItemChange with multiple items', () => {
        it('leaves items whose id does not match the change untouched', () => {
            component.addItem(widgetMeta);
            component.addItem(progressMeta);
            const [first, second] = component.items();
            const secondBefore = second;

            component.onItemChange({ id: first.id, prop: 'cols', value: 7 });

            expect(component.items()[0].cols).toBe(7);
            expect(component.items()[1]).toBe(secondBefore);
        });
    });

    describe('selection edge cases', () => {
        it('clears selection when an empty id list arrives', () => {
            component.addItem(widgetMeta);
            component.selectedItemId.set(component.items()[0].id);
            component.onSelectionChange([]);
            expect(component.selectedItemId()).toBeNull();
        });

        it('is a no-op when deleting with nothing selected', () => {
            component.addItem(widgetMeta);
            component.selectedItemId.set(null);
            component.onDeleteItem();
            expect(component.items()).toHaveLength(1);
        });
    });

    describe('componentsByCategory grouping', () => {
        it('appends multiple components sharing one category into the same bucket', () => {
            const twins: ComponentMeta[] = [
                { id: 'a', name: 'A', category: 'Same', component: MockWidgetComponent },
                { id: 'b', name: 'B', category: 'Same', component: MockProgressComponent },
            ];
            const f = TestBed.createComponent(PageBuilderComponent);
            f.componentRef.setInput('components', twins);
            f.detectChanges();
            const grouped = f.componentInstance.componentsByCategory();
            expect(grouped['Same'].map(c => c.id)).toEqual(['a', 'b']);
        });
    });

    describe('addItem falls back to default cols/rows', () => {
        it('uses 2x2 when the component meta omits defaultCols/defaultRows', () => {
            const bare: ComponentMeta = { id: 'bare', name: 'Bare', category: 'X', component: MockWidgetComponent };
            const f = TestBed.createComponent(PageBuilderComponent);
            f.componentRef.setInput('components', [bare]);
            f.detectChanges();
            f.componentInstance.addItem(bare);
            const item = f.componentInstance.items()[0];
            expect(item.cols).toBe(2);
            expect(item.rows).toBe(2);
        });
    });

    describe('saveJson with an unregistered item', () => {
        it('serializes an empty componentId when the content has no registered meta', () => {
            component.onItemsChange([{ id: 'orphan', x: 0, y: 0, cols: 1, rows: 1, content: class Unknown { } }]);
            let emitted: PageData | undefined;
            component.save.subscribe((p: PageData) => { emitted = p; });
            component.saveJson();
            expect(emitted!.items[0].componentId).toBe('');
        });
    });

    describe('getComponentMeta without an Angular mirror', () => {
        it('returns the raw meta when reflectComponentType yields no mirror', () => {
            class PlainWidget { readonly plain = true; }
            const plainMeta: ComponentMeta = { id: 'plain', name: 'Plain', category: 'X', component: PlainWidget as never };
            const f = TestBed.createComponent(PageBuilderComponent);
            f.componentRef.setInput('components', [plainMeta]);
            f.detectChanges();
            const cmp = f.componentInstance;
            cmp.addItem(plainMeta);
            const meta = cmp.getComponentMeta(cmp.items()[0]);
            expect(meta?.id).toBe('plain');
            expect(meta?.inputs).toBeUndefined();
        });
    });

    describe('resolveInputType coverage', () => {
        it('reads a raw (non-function) numeric instance value as a number type', () => {
            component.addItem(progressMeta);
            const item = component.items()[0];
            component.onComponentInit({ id: item.id, ref: { instance: { value: 42 } } as never });
            const meta = component.getComponentMeta(item);
            expect(meta!.inputs!.find(i => i.name === 'value')?.type).toBe('number');
        });

        it('derives a boolean type from a boolean default input value', () => {
            const booledMeta: ComponentMeta = { ...progressMeta, defaultInputs: { value: 40, disabled: true } };
            const f = TestBed.createComponent(PageBuilderComponent);
            f.componentRef.setInput('components', [booledMeta]);
            f.detectChanges();
            const cmp = f.componentInstance;
            cmp.addItem(booledMeta);
            const meta = cmp.getComponentMeta(cmp.items()[0]);
            expect(meta!.inputs!.find(i => i.name === 'disabled')?.type).toBe('boolean');
        });
    });

    describe('effect skips mirroring while square cells is off', () => {
        it('does not mirror column width to row height once disabled', () => {
            component.toggleSquareCells();
            expect(component.gridColumnWidth()).toBe('1fr');
            component.gridRowHeight.set('99px');
            fixture.detectChanges();
            expect(component.gridColumnWidth()).toBe('1fr');
        });
    });

    describe('applyLayout with a sparse grid config', () => {
        it('leaves defaults intact for falsy/omitted grid fields', async () => {
            const layout = {
                grid: { cols: 0, rowHeight: '', columnWidth: '', gap: '', borderRadius: '', itemPadding: '' },
                items: [{ id: 'z', x: 0, y: 0, cols: 2, rows: 2, componentId: 'mock-widget' }],
            } as unknown as PageData;
            await component.handleFileInput({ target: { files: [textFile(JSON.stringify(layout))] } } as unknown as Event);
            expect(component.gridCols()).toBe(12);
            expect(component.gridRowHeight()).toBe('20px');
            expect(component.items().map(i => i.id)).toEqual(['z']);
        });
    });

    describe('exportJson browser-download fallback', () => {
        function stubDownloadEnv(): { revoke: ReturnType<typeof vi.fn>; click: ReturnType<typeof vi.spyOn> } {
            const revoke = vi.fn();
            vi.spyOn(globalThis.URL, 'createObjectURL').mockReturnValue('blob:mock');
            vi.spyOn(globalThis.URL, 'revokeObjectURL').mockImplementation(revoke);
            const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
            return { revoke, click };
        }

        afterEach(() => {
            delete (globalThis as unknown as Record<string, unknown>)['showSaveFilePicker'];
        });

        it('downloads a blob when the file picker is unavailable', () => {
            vi.useFakeTimers();
            try {
                delete (globalThis as unknown as Record<string, unknown>)['showSaveFilePicker'];
                const { revoke, click } = stubDownloadEnv();
                component.addItem(widgetMeta);
                void component.exportJson();
                expect(click).toHaveBeenCalledTimes(1);
                vi.advanceTimersByTime(2000);
                expect(revoke).toHaveBeenCalledWith('blob:mock');
            } finally {
                vi.useRealTimers();
            }
        });

        it('falls back to the blob download when the picker rejects with a non-abort error', async () => {
            const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
            const { click } = stubDownloadEnv();
            (globalThis as unknown as { showSaveFilePicker: unknown }).showSaveFilePicker =
                vi.fn().mockImplementation(() => Promise.reject(new Error('disk full')));
            await component.exportJson();
            expect(errorSpy).toHaveBeenCalled();
            expect(click).toHaveBeenCalledTimes(1);
        });

        it('aborts silently when the picker rejects with an AbortError', async () => {
            vi.spyOn(console, 'error').mockImplementation(() => undefined);
            const { click } = stubDownloadEnv();
            const abort = new Error('cancelled');
            abort.name = 'AbortError';
            (globalThis as unknown as { showSaveFilePicker: unknown }).showSaveFilePicker =
                vi.fn().mockImplementation(() => Promise.reject(abort));
            await component.exportJson();
            expect(click).not.toHaveBeenCalled();
        });
    });

    describe('importJson picker error handling', () => {
        afterEach(() => {
            delete (globalThis as unknown as Record<string, unknown>)['showOpenFilePicker'];
        });

        it('falls back to the hidden input when the picker rejects with a non-abort error', async () => {
            vi.spyOn(console, 'error').mockImplementation(() => undefined);
            (globalThis as unknown as { showOpenFilePicker: unknown }).showOpenFilePicker =
                vi.fn().mockImplementation(() => Promise.reject(new Error('read failed')));
            const realInput = fixture.debugElement.query(By.css('#import-json-input')).nativeElement as HTMLInputElement;
            const clickSpy = vi.spyOn(realInput, 'click').mockImplementation(() => undefined);
            await component.importJson();
            expect(clickSpy).toHaveBeenCalled();
        });

        it('aborts silently when the picker rejects with an AbortError', async () => {
            vi.spyOn(console, 'error').mockImplementation(() => undefined);
            const abort = new Error('cancelled');
            abort.name = 'AbortError';
            (globalThis as unknown as { showOpenFilePicker: unknown }).showOpenFilePicker =
                vi.fn().mockImplementation(() => Promise.reject(abort));
            const realInput = fixture.debugElement.query(By.css('#import-json-input')).nativeElement as HTMLInputElement;
            const clickSpy = vi.spyOn(realInput, 'click').mockImplementation(() => undefined);
            await component.importJson();
            expect(clickSpy).not.toHaveBeenCalled();
        });
    });
});
