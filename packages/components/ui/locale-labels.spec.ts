import { Component, type Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { interpolate, provideUiLocale } from '../lib/i18n';
import { CALENDAR_LOCALES } from '../lib/i18n/calendar.locales';
import { COMMON_LOCALES } from '../lib/i18n/common.locales';
import { BAR_RACE_CHART_LOCALES, BarRaceChartComponent } from './bar-race-chart';
import { BENTO_GRID_LOCALES, BentoGridComponent } from './bento-grid';
import { CalendarComponent } from './calendar';
import { CAROUSEL_LOCALES, CarouselComponent, CarouselContentComponent, CarouselItemComponent } from './carousel';
import { CHART_BRUSH_LOCALES, ChartBrushComponent } from './chart-brush';
import { CHAT_LOCALES, ChatInputComponent } from './chat';
import { COLOR_PICKER_LOCALES, ColorPickerComponent } from './color-picker';
import { COMBO_CHART_LOCALES, ComboChartComponent } from './combo-chart';
import { CURRENCY_INPUT_LOCALES, CurrencyInputComponent } from './currency-input';
import { DATA_TABLE_LOCALES, DataTablePaginationComponent } from './data-table';
import { DURATION_INPUT_LOCALES, DurationInputComponent } from './duration-input';
import { INFINITE_CANVAS_LOCALES, InfiniteCanvasComponent } from './infinite-canvas';
import { NODE_EDITOR_MINIMAP_LOCALES, NodeEditorMinimapComponent } from './infinite-canvas/addons/node-editor-minimap';
import { INPUT_LOCALES, InputComponent } from './input';
import { KANBAN_LOCALES, KanbanColumnComponent } from './kanban';
import {
    RESIZABLE_LOCALES,
    ResizableHandleComponent,
    ResizablePanelComponent,
    ResizablePanelGroupComponent,
} from './resizable';
import { SelectTriggerComponent } from './select';
import { SIDEBAR_LOCALES, SidebarRailComponent, SidebarService } from './sidebar';
import { SIGNATURE_PAD_LOCALES, SignaturePadComponent } from './signature-pad';
import { SORTABLE_LOCALES, SortableItemComponent } from './sortable';
import { SPEED_DIAL_LOCALES, SpeedDialComponent, SpeedDialTriggerComponent } from './speed-dial';
import { SPINNER_LOCALES, SpinnerComponent } from './spinner';
import { SPLIT_BUTTON_LOCALES, SplitButtonComponent } from './split-button';
import { TIME_PICKER_LOCALES, TimePickerComponent } from './time-picker';
import { WATERFALL_CHART_LOCALES, WaterfallChartComponent } from './waterfall-chart';

/**
 * Every accessible name a component renders by default comes from its locale
 * dictionary. One row per component, each rendered in an app on `he-IL` (a
 * region tag, as apps set it, so the dictionary is found by its language) with
 * no per-instance `locale`, reading the names it labels and comparing each with
 * the Hebrew entry for its own key — so a key wired to the wrong control (the
 * expand label on the collapse button) fails as surely as an English literal.
 * The fields that format with their own `locale` are given a German one: the
 * value is written the German way, but the name is still in the app's language.
 */
interface Row {
    readonly name: string;
    readonly template: string;
    readonly imports: Type<unknown>[];
    readonly props?: Record<string, unknown>;
    readonly needsSidebar?: boolean;
    /** The rendered names, in the order of {@link expected}. */
    readonly read: (root: HTMLElement) => (string | null | undefined)[];
    readonly expected: string[];
}

const attr = (root: HTMLElement, selector: string, name: string): string | null | undefined =>
    root.querySelector(selector)?.getAttribute(name);
const text = (root: HTMLElement, selector: string): string | undefined =>
    root.querySelector(selector)?.textContent?.trim();

const ROWS: Row[] = [
    {
        name: 'chart-brush',
        template: '<ui-chart-brush [selection]="{ start: 0.2, end: 0.6 }" />',
        imports: [ChartBrushComponent],
        read: (r) => [attr(r, '[data-slot="chart-brush"]', 'aria-label'), attr(r, '[data-slot="chart-brush-reset"]', 'aria-label')],
        expected: [CHART_BRUSH_LOCALES['he'].zoomBrush, CHART_BRUSH_LOCALES['he'].resetZoom],
    },
    {
        name: 'kanban-column placed by hand',
        template: '<ui-kanban-column columnId="todo" title="To do" />',
        imports: [KanbanColumnComponent],
        read: (r) => [
            attr(r, '[data-slot="kanban-add-card-button"]', 'aria-label'),
            attr(r, 'button[aria-expanded]', 'aria-label'),
            text(r, '[data-slot="kanban-column"] p'),
        ],
        expected: [KANBAN_LOCALES['he'].addCard, KANBAN_LOCALES['he'].collapseColumn, KANBAN_LOCALES['he'].noCardsYet],
    },
    {
        name: 'carousel',
        template: `<ui-carousel><ui-carousel-content>
            <ui-carousel-item>Slide one</ui-carousel-item>
        </ui-carousel-content></ui-carousel>`,
        imports: [CarouselComponent, CarouselContentComponent, CarouselItemComponent],
        read: (r) => [
            attr(r, '[data-slot="carousel"]', 'aria-roledescription'),
            attr(r, '[data-slot="carousel-item"]', 'aria-roledescription'),
        ],
        expected: [CAROUSEL_LOCALES['he'].carousel, CAROUSEL_LOCALES['he'].slide],
    },
    {
        name: 'infinite-canvas',
        template: '<ui-infinite-canvas class="block h-64 w-96" />',
        imports: [InfiniteCanvasComponent],
        read: (r) => [
            attr(r, '[data-slot="infinite-canvas"]', 'aria-label'),
            attr(r, '[data-slot="infinite-canvas"]', 'aria-roledescription'),
        ],
        expected: [INFINITE_CANVAS_LOCALES['he'].canvas, INFINITE_CANVAS_LOCALES['he'].roleDescription],
    },
    {
        name: 'spinner',
        template: '<ui-spinner />',
        imports: [SpinnerComponent],
        read: (r) => [attr(r, '[data-slot="spinner"]', 'aria-label')],
        expected: [SPINNER_LOCALES['he'].loading],
    },
    {
        name: 'split-button',
        template: '<ui-split-button label="Save" />',
        imports: [SplitButtonComponent],
        read: (r) => [attr(r, '[aria-haspopup="menu"] [aria-label], [aria-haspopup="menu"][aria-label]', 'aria-label')],
        expected: [SPLIT_BUTTON_LOCALES['he'].moreOptions],
    },
    {
        name: 'resizable-handle',
        template: `<ui-resizable-panel-group direction="horizontal">
            <ui-resizable-panel [defaultSize]="50">Files</ui-resizable-panel>
            <ui-resizable-handle />
            <ui-resizable-panel [defaultSize]="50">Preview</ui-resizable-panel>
        </ui-resizable-panel-group>`,
        imports: [ResizablePanelGroupComponent, ResizablePanelComponent, ResizableHandleComponent],
        read: (r) => [attr(r, '[role="separator"]', 'aria-label')],
        expected: [RESIZABLE_LOCALES['he'].resizeHandle],
    },
    {
        name: 'speed-dial-trigger',
        template: '<ui-speed-dial><ui-speed-dial-trigger>+</ui-speed-dial-trigger></ui-speed-dial>',
        imports: [SpeedDialComponent, SpeedDialTriggerComponent],
        read: (r) => [attr(r, '[data-slot="speed-dial-trigger"]', 'aria-label')],
        expected: [SPEED_DIAL_LOCALES['he'].toggleSpeedDial],
    },
    {
        name: 'signature-pad',
        template: '<ui-signature-pad />',
        imports: [SignaturePadComponent],
        read: (r) => [
            attr(r, 'canvas', 'aria-label'),
            text(r, '[data-slot="signature-pad-undo"]'),
            text(r, '[data-slot="signature-pad-clear"]'),
        ],
        expected: [SIGNATURE_PAD_LOCALES['he'].signature, SIGNATURE_PAD_LOCALES['he'].undo, SIGNATURE_PAD_LOCALES['he'].clear],
    },
    {
        name: 'currency-input',
        template: '<ui-currency-input currency="EUR" locale="de-DE" />',
        imports: [CurrencyInputComponent],
        read: (r) => [attr(r, 'input', 'aria-label')],
        expected: [CURRENCY_INPUT_LOCALES['he'].amount],
    },
    {
        name: 'duration-input',
        template: '<ui-duration-input locale="de-DE" />',
        imports: [DurationInputComponent],
        read: (r) => [attr(r, '[data-slot="duration-input"]', 'aria-label')],
        expected: [DURATION_INPUT_LOCALES['he'].duration],
    },
    {
        name: 'time-picker',
        template: '<ui-time-picker locale="de-DE" />',
        imports: [TimePickerComponent],
        read: (r) => [attr(r, '[data-slot="time-picker"]', 'aria-label')],
        expected: [TIME_PICKER_LOCALES['he'].time],
    },
    {
        name: 'color-picker',
        template: '<ui-color-picker [inline]="true" />',
        imports: [ColorPickerComponent],
        read: (r) => [attr(r, '[role="slider"][aria-valuetext]', 'aria-valuetext')],
        expected: [interpolate(COLOR_PICKER_LOCALES['he'].areaValueText, { saturation: 0, value: 0 })],
    },
    {
        name: 'bento-grid',
        template: '<ui-bento-grid [items]="items" />',
        imports: [BentoGridComponent],
        props: { items: [{ id: 'revenue', x: 0, y: 0, cols: 2, rows: 1, content: 'Revenue' }] },
        read: (r) => [attr(r, '[data-slot="bento-drag-handle"]', 'aria-label')],
        expected: [BENTO_GRID_LOCALES['he'].dragToReorder],
    },
    {
        name: 'sidebar-rail',
        template: '<ui-sidebar-rail />',
        imports: [SidebarRailComponent],
        needsSidebar: true,
        read: (r) => [attr(r, 'button', 'aria-label')],
        expected: [SIDEBAR_LOCALES['he'].collapseSidebar],
    },
    {
        name: 'data-table-pagination',
        template: '<ui-data-table-pagination [total]="42" [state]="{ pageIndex: 0, pageSize: 10 }" />',
        imports: [DataTablePaginationComponent],
        read: (r) => [text(r, 'p'), text(r, '.sr-only')],
        expected: [DATA_TABLE_LOCALES['he'].rowsPerPageLabel, DATA_TABLE_LOCALES['he'].goToFirstPage],
    },
    {
        name: 'sortable-item',
        template: '<ui-sortable-item [index]="0">Write the release notes</ui-sortable-item>',
        imports: [SortableItemComponent],
        read: (r) => [attr(r, '[data-slot="sortable-item"]', 'aria-roledescription')],
        expected: [SORTABLE_LOCALES['he'].itemRoleDescription],
    },
    {
        name: 'calendar month and year selects',
        template: '<ui-calendar [showMonthSelect]="true" [showYearSelect]="true" />',
        imports: [CalendarComponent],
        read: (r) => [...r.querySelectorAll('[data-slot="select-trigger"]')].map((el) => el.getAttribute('aria-label')),
        expected: [CALENDAR_LOCALES['he'].monthLabel ?? '', CALENDAR_LOCALES['he'].yearLabel ?? ''],
    },
    {
        name: 'select-trigger outside a select',
        template: '<ui-select-trigger />',
        imports: [SelectTriggerComponent],
        read: (r) => [attr(r, '[data-slot="select-trigger"]', 'aria-label')],
        expected: [COMMON_LOCALES['he'].selectPlaceholder],
    },
    {
        name: 'chat-input',
        template: '<ui-chat-input />',
        imports: [ChatInputComponent],
        read: (r) => [attr(r, 'button[aria-label]', 'aria-label'), attr(r, 'textarea', 'placeholder')],
        expected: [CHAT_LOCALES['he'].sendMessage, CHAT_LOCALES['he'].typeMessage],
    },
    {
        name: 'waterfall-chart',
        template: '<ui-waterfall-chart title="Revenue bridge" [data]="data" />',
        imports: [WaterfallChartComponent],
        props: { data: [{ name: 'Q1', value: 500 }, { name: 'Q2', value: -200 }, { name: 'Total', value: 300, type: 'total' }] },
        read: (r) => [attr(r, '[role="group"]', 'aria-label')],
        expected: [`Revenue bridge. ${WATERFALL_CHART_LOCALES['he'].summary(3)}`],
    },
    {
        name: 'combo-chart',
        template: '<ui-combo-chart [barSeries]="bars" />',
        imports: [ComboChartComponent],
        props: { bars: [{ name: 'Defects', data: [{ name: 'Scratches', value: 50 }, { name: 'Dents', value: 30 }] }] },
        read: (r) => [attr(r, '[role="group"]', 'aria-label')],
        expected: [COMBO_CHART_LOCALES['he'].summary(2)],
    },
    {
        name: 'bar-race-chart',
        template: '<ui-bar-race-chart [frames]="frames" />',
        imports: [BarRaceChartComponent],
        props: { frames: [[{ name: 'Lisbon', value: 12 }, { name: 'Porto', value: 9 }]] },
        read: (r) => [attr(r, '[role="img"]', 'aria-label')],
        expected: [BAR_RACE_CHART_LOCALES['he'].summary(2)],
    },
    {
        name: 'node-editor-minimap',
        template: '<ui-node-editor-minimap [nodes]="nodes" [connections]="connections" />',
        imports: [NodeEditorMinimapComponent],
        props: {
            nodes: [
                { id: 'source', x: 0, y: 0, width: 180, height: 80 },
                { id: 'sink', x: 400, y: 0, width: 180, height: 80 },
            ],
            connections: [{ id: 'c1', source: 'source', sourcePort: 'out', target: 'sink', targetPort: 'in' }],
        },
        read: (r) => [attr(r, '[data-slot="node-editor-minimap"]', 'aria-label')],
        expected: [`${NODE_EDITOR_MINIMAP_LOCALES['he'].overview}: ${NODE_EDITOR_MINIMAP_LOCALES['he'].summary(2, 1)}`],
    },
    {
        name: 'input clear button',
        template: '<ui-input [clearable]="true" value="draft" />',
        imports: [InputComponent],
        read: (r) => [attr(r, 'button[aria-label]', 'aria-label')],
        expected: [INPUT_LOCALES['he'].clear],
    },
];

describe('default accessible names follow the app locale', () => {
    afterEach(() => TestBed.resetTestingModule());

    it.each(ROWS)('$name', (row) => {
        class Host {}
        Component({ template: row.template, imports: row.imports })(Host);
        TestBed.configureTestingModule({
            providers: [provideUiLocale('he-IL'), ...(row.needsSidebar ? [SidebarService] : [])],
        });
        const fixture = TestBed.createComponent(Host);
        Object.assign(fixture.componentInstance as object, row.props ?? {});
        fixture.detectChanges();
        expect(row.read(fixture.nativeElement as HTMLElement)).toEqual(row.expected);
    });
});
