import { Component, inject, type Type } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getPointAriaLabel } from '../lib/chart.utils';
import { interpolate, provideUiLocale, UI_LOCALE_ID } from '../lib/i18n';
import { CALENDAR_LOCALES } from '../lib/i18n/calendar.locales';
import { COMMON_LOCALES } from '../lib/i18n/common.locales';
import { AREA_CHART_LOCALES, AreaChartComponent } from './area-chart';
import { BAR_CHART_LOCALES, BarChartComponent } from './bar-chart';
import { BAR_CHART_DRILLDOWN_LOCALES, BarChartDrilldownComponent } from './bar-chart-drilldown';
import { BAR_RACE_CHART_LOCALES, BarRaceChartComponent } from './bar-race-chart';
import { BENTO_GRID_LOCALES, BentoGridComponent } from './bento-grid';
import { BOXPLOT_LOCALES, BoxplotComponent } from './boxplot';
import { BreadcrumbComponent } from './breadcrumb';
import { BUBBLE_CHART_LOCALES, BubbleChartComponent } from './bubble-chart';
import { BULLET_CHART_LOCALES, BulletChartComponent } from './bullet-chart';
import { CalendarComponent } from './calendar';
import { CALENDAR_HEATMAP_LOCALES, CalendarHeatmapComponent } from './calendar-heatmap';
import { CANDLESTICK_LOCALES, CandlestickComponent } from './candlestick';
import { CAROUSEL_LOCALES, CarouselComponent, CarouselContentComponent, CarouselItemComponent } from './carousel';
import { CHART_BRUSH_LOCALES, ChartBrushComponent } from './chart-brush';
import { CHAT_LOCALES, ChatInputComponent } from './chat';
import { COLOR_PICKER_LOCALES, ColorPickerComponent } from './color-picker';
import { COLUMN_RANGE_CHART_LOCALES, ColumnRangeChartComponent } from './column-range-chart';
import { COMBO_CHART_LOCALES, ComboChartComponent } from './combo-chart';
import { CURRENCY_INPUT_LOCALES, CurrencyInputComponent } from './currency-input';
import { DATA_TABLE_LOCALES, DataTableColumnHeaderComponent, DataTablePaginationComponent } from './data-table';
import { DATA_TABLE_RANGE_CHART_LOCALES, DataTableRangeChartComponent } from './data-table-range-chart';
import { DURATION_INPUT_LOCALES, DurationInputComponent } from './duration-input';
import { FUNNEL_CHART_LOCALES, FunnelChartComponent } from './funnel-chart';
import { GAUGE_CHART_LOCALES, GaugeChartComponent } from './gauge-chart';
import { HEATMAP_LOCALES, HeatmapComponent } from './heatmap';
import { HISTOGRAM_LOCALES, HistogramComponent } from './histogram';
import { INFINITE_CANVAS_LOCALES, InfiniteCanvasComponent } from './infinite-canvas';
import { NODE_EDITOR_MINIMAP_LOCALES, NodeEditorMinimapComponent } from './infinite-canvas/addons/node-editor-minimap';
import { INPUT_LOCALES, InputComponent } from './input';
import { KANBAN_LOCALES, KanbanColumnComponent, KanbanColumnHeaderComponent, KanbanComponent } from './kanban';
import { LINE_CHART_LOCALES, LineChartComponent } from './line-chart';
import { ORG_CHART_LOCALES, OrgChartComponent } from './org-chart';
import { PaginationComponent } from './pagination';
import { EYEDROPPER_LOCALES } from './eyedropper';
import { FileViewerComponent } from './file-viewer';
import { PageBuilderComponent } from './page-builder';
import { PROPERTY_EDITOR_LOCALES } from './page-builder/sub/property-editor.locales';
import { ShortcutBindingsDialogComponent } from './shortcut-bindings-dialog';
import type { ComponentMeta } from '../lib/page-builder.types';
import { PIE_CHART_LOCALES, PieChartComponent } from './pie-chart';
import { PIE_CHART_DRILLDOWN_LOCALES, PieChartDrilldownComponent } from './pie-chart-drilldown';
import { RADAR_CHART_LOCALES, RadarChartComponent } from './radar-chart';
import {
    RESIZABLE_LOCALES,
    ResizableHandleComponent,
    ResizablePanelComponent,
    ResizablePanelGroupComponent,
} from './resizable';
import { SCATTER_CHART_LOCALES, ScatterChartComponent } from './scatter-chart';
import { SelectComponent, SelectTriggerComponent } from './select';
import { SIDEBAR_LOCALES, SidebarComponent, SidebarRailComponent, SidebarService, SidebarTriggerComponent } from './sidebar';
import { SIGNATURE_PAD_LOCALES, SignaturePadComponent } from './signature-pad';
import { SORTABLE_LOCALES, SortableItemComponent } from './sortable';
import { SPEED_DIAL_LOCALES, SpeedDialComponent, SpeedDialTriggerComponent } from './speed-dial';
import { SPINNER_LOCALES, SpinnerComponent } from './spinner';
import { SPLIT_BUTTON_LOCALES, SplitButtonComponent } from './split-button';
import { STACKED_BAR_CHART_LOCALES, StackedBarChartComponent } from './stacked-bar-chart';
import { TIME_PICKER_LOCALES, TimePickerComponent } from './time-picker';
import { TREEMAP_LOCALES, TreemapComponent } from './treemap';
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

/** A chart's accessible name: on its `data-slot` element, or on the first named role inside it. */
const chartName = (root: HTMLElement, slot: string): string | null | undefined => {
    const host = root.querySelector(`[data-slot="${slot}"]`);
    return (host?.matches('[aria-label]') ? host : host?.querySelector('[role="group"][aria-label]'))?.getAttribute('aria-label');
};
const monthly = [
    { name: 'Jan', value: 120 },
    { name: 'Feb', value: 90 },
    { name: 'Mar', value: 150 },
];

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
        read: (r) => [attr(r, '[role="slider"][aria-valuetext]', 'aria-valuetext'), attr(r, 'input[placeholder="#000000"]', 'aria-label')],
        expected: [interpolate(COLOR_PICKER_LOCALES['he'].areaValueText, { saturation: 0, value: 0 }), COLOR_PICKER_LOCALES['he'].hexValue],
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
    {
        name: 'area-chart',
        template: '<ui-area-chart title="Signups" [series]="series" />',
        imports: [AreaChartComponent],
        props: { series: [{ name: 'Revenue', data: monthly }] },
        read: (r) => [chartName(r, 'area-chart')],
        expected: [`Signups. ${AREA_CHART_LOCALES['he'].summary(3)}`],
    },
    {
        name: 'bar-chart vertical',
        template: '<ui-bar-chart [data]="data" />',
        imports: [BarChartComponent],
        props: { data: monthly },
        read: (r) => [chartName(r, 'bar-chart')],
        expected: [BAR_CHART_LOCALES['he'].columnSummary(3)],
    },
    {
        name: 'bar-chart horizontal',
        template: '<ui-bar-chart orientation="horizontal" [data]="data" />',
        imports: [BarChartComponent],
        props: { data: monthly },
        read: (r) => [chartName(r, 'bar-chart')],
        expected: [BAR_CHART_LOCALES['he'].barSummary(3)],
    },
    {
        name: 'bar-chart-drilldown',
        template: '<ui-bar-chart-drilldown [data]="data" />',
        imports: [BarChartDrilldownComponent],
        props: { data: [{ name: 'Fruit', value: 60, drilldown: 'fruit' }, { name: 'Dairy', value: 40 }] },
        read: (r) => [chartName(r, 'bar-chart-drilldown')],
        expected: [`${BAR_CHART_DRILLDOWN_LOCALES['he'].overview}. ${BAR_CHART_DRILLDOWN_LOCALES['he'].summary(2)}`],
    },
    {
        name: 'boxplot',
        template: '<ui-boxplot [groups]="groups" />',
        imports: [BoxplotComponent],
        props: { groups: [{ label: 'EU', values: [3, 5, 8, 13] }, { label: 'US', values: [2, 4, 9] }] },
        read: (r) => [chartName(r, 'boxplot')],
        expected: [BOXPLOT_LOCALES['he'].summary(2)],
    },
    {
        name: 'bubble-chart',
        template: '<ui-bubble-chart [series]="series" />',
        imports: [BubbleChartComponent],
        props: { series: [{ name: 'Trial', points: [{ x: 1, y: 2, z: 3 }, { x: 2, y: 4, z: 5 }] }, { name: 'Paid', points: [{ x: 3, y: 5, z: 8 }] }] },
        read: (r) => [chartName(r, 'bubble-chart')],
        expected: [BUBBLE_CHART_LOCALES['he'].summary(3)],
    },
    {
        name: 'bullet-chart',
        template: '<ui-bullet-chart label="Revenue" unit="%" [value]="80" [target]="90" />',
        imports: [BulletChartComponent],
        read: (r) => [chartName(r, 'bullet-chart')],
        expected: [BULLET_CHART_LOCALES['he'].summary(`Revenue: 80%${interpolate(BULLET_CHART_LOCALES['he'].target, { target: '90%' })}`)],
    },
    {
        name: 'calendar-heatmap',
        template: '<ui-calendar-heatmap [data]="data" />',
        imports: [CalendarHeatmapComponent],
        props: { data: [{ date: '2026-03-02', value: 4 }, { date: '2026-03-03', value: 7 }] },
        read: (r) => [chartName(r, 'calendar-heatmap')],
        expected: [CALENDAR_HEATMAP_LOCALES['he'].summary(2)],
    },
    {
        name: 'candlestick, named in the app language whatever its date locale',
        template: '<ui-candlestick locale="de-DE" [points]="points" />',
        imports: [CandlestickComponent],
        props: { points: [{ date: 'Mon', open: 10, high: 14, low: 9, close: 12 }] },
        read: (r) => [chartName(r, 'candlestick')],
        expected: [CANDLESTICK_LOCALES['he'].summary(1)],
    },
    {
        name: 'column-range-chart',
        template: '<ui-column-range-chart [data]="data" />',
        imports: [ColumnRangeChartComponent],
        props: { data: [{ name: 'Jan', low: -3, high: 6 }, { name: 'Feb', low: -1, high: 9 }] },
        read: (r) => [chartName(r, 'column-range-chart')],
        expected: [COLUMN_RANGE_CHART_LOCALES['he'].summary(2)],
    },
    {
        name: 'funnel-chart',
        template: '<ui-funnel-chart [data]="data" />',
        imports: [FunnelChartComponent],
        props: { data: monthly },
        read: (r) => [chartName(r, 'funnel-chart')],
        expected: [FUNNEL_CHART_LOCALES['he'].summary(3)],
    },
    {
        name: 'gauge-chart',
        template: '<ui-gauge-chart label="Disk" unit="%" [value]="64" />',
        imports: [GaugeChartComponent],
        read: (r) => [chartName(r, 'gauge-chart')],
        expected: [GAUGE_CHART_LOCALES['he'].summary('Disk: 64%', '100%')],
    },
    {
        name: 'heatmap',
        template: '<ui-heatmap [data]="data" />',
        imports: [HeatmapComponent],
        props: { data: [{ row: 'Mon', col: '09:00', value: 3 }, { row: 'Mon', col: '10:00', value: 5 }, { row: 'Mon', col: '11:00', value: 2 }] },
        read: (r) => [chartName(r, 'heatmap')],
        expected: [HEATMAP_LOCALES['he'].summary(1, 3)],
    },
    {
        name: 'histogram',
        template: '<ui-histogram [values]="values" [bins]="4" />',
        imports: [HistogramComponent],
        props: { values: [1, 2, 2, 3, 5, 8, 13] },
        read: (r) => [chartName(r, 'histogram')],
        expected: [HISTOGRAM_LOCALES['he'].summary(4)],
    },
    {
        name: 'line-chart',
        template: '<ui-line-chart [series]="series" />',
        imports: [LineChartComponent],
        props: { series: [{ name: 'Revenue', data: monthly }] },
        read: (r) => [chartName(r, 'line-chart')],
        expected: [LINE_CHART_LOCALES['he'].summary(3)],
    },
    {
        name: 'org-chart',
        template: '<ui-org-chart title="Leadership" [data]="data" />',
        imports: [OrgChartComponent],
        props: { data: [{ id: 'ceo', name: 'Dana' }, { id: 'cto', name: 'Noa', parentId: 'ceo' }] },
        read: (r) => [chartName(r, 'org-chart')],
        expected: [`Leadership. ${ORG_CHART_LOCALES['he'].summary(2)}`],
    },
    {
        name: 'pie-chart',
        template: '<ui-pie-chart [data]="data" />',
        imports: [PieChartComponent],
        props: { data: monthly },
        read: (r) => [chartName(r, 'pie-chart')],
        expected: [PIE_CHART_LOCALES['he'].summary(3)],
    },
    {
        name: 'pie-chart-drilldown',
        template: '<ui-pie-chart-drilldown [data]="data" />',
        imports: [PieChartDrilldownComponent],
        props: { data: [{ name: 'Fruit', value: 60, drilldown: 'fruit' }, { name: 'Dairy', value: 40 }] },
        read: (r) => [chartName(r, 'pie-chart-drilldown')],
        expected: [`${PIE_CHART_DRILLDOWN_LOCALES['he'].overview}. ${PIE_CHART_DRILLDOWN_LOCALES['he'].summary(2)}`],
    },
    {
        name: 'radar-chart',
        template: '<ui-radar-chart [series]="series" />',
        imports: [RadarChartComponent],
        props: { series: [{ name: 'Revenue', data: monthly }] },
        read: (r) => [chartName(r, 'radar-chart')],
        expected: [RADAR_CHART_LOCALES['he'].summary(3)],
    },
    {
        name: 'scatter-chart',
        template: '<ui-scatter-chart [series]="series" />',
        imports: [ScatterChartComponent],
        props: { series: [{ name: 'Trial', points: [{ x: 1, y: 2 }, { x: 2, y: 4 }] }, { name: 'Paid', points: [{ x: 3, y: 5 }] }] },
        read: (r) => [chartName(r, 'scatter-chart')],
        expected: [SCATTER_CHART_LOCALES['he'].summary(3)],
    },
    {
        name: 'stacked-bar-chart',
        template: '<ui-stacked-bar-chart [categories]="categories" [series]="series" />',
        imports: [StackedBarChartComponent],
        props: { categories: ['Jan', 'Feb', 'Mar'], series: [{ name: 'Revenue', data: monthly }] },
        read: (r) => [chartName(r, 'stacked-bar-chart')],
        expected: [STACKED_BAR_CHART_LOCALES['he'].summary(3)],
    },
    {
        name: 'treemap',
        template: '<ui-treemap [nodes]="nodes" />',
        imports: [TreemapComponent],
        props: { nodes: [{ label: 'src', value: 40 }, { label: 'docs', value: 12 }] },
        read: (r) => [chartName(r, 'treemap')],
        expected: [TREEMAP_LOCALES['he'].summary(2)],
    },
    {
        name: 'data-table-column-header in a multi-sort',
        template: '<ui-data-table-column-header title="Name" direction="asc" [sortIndex]="1" />',
        imports: [DataTableColumnHeaderComponent],
        read: (r) => [attr(r, 'button', 'aria-label')],
        expected: [
            interpolate(DATA_TABLE_LOCALES['he'].sortedAscendingAriaLabel, {
                column: 'Name',
                priority: interpolate(DATA_TABLE_LOCALES['he'].sortPriorityAriaPart, { priority: 2 }),
            }),
        ],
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

describe('English chart summaries', () => {
    it('name a count of one in the singular', () => {
        const counted = [
            AREA_CHART_LOCALES,
            BAR_CHART_DRILLDOWN_LOCALES,
            BOXPLOT_LOCALES,
            BUBBLE_CHART_LOCALES,
            CALENDAR_HEATMAP_LOCALES,
            CANDLESTICK_LOCALES,
            COLUMN_RANGE_CHART_LOCALES,
            FUNNEL_CHART_LOCALES,
            HISTOGRAM_LOCALES,
            LINE_CHART_LOCALES,
            ORG_CHART_LOCALES,
            PIE_CHART_LOCALES,
            PIE_CHART_DRILLDOWN_LOCALES,
            RADAR_CHART_LOCALES,
            SCATTER_CHART_LOCALES,
            STACKED_BAR_CHART_LOCALES,
            TREEMAP_LOCALES,
        ].map((locales) => locales['en'].summary(1));
        const summaries = [
            ...counted,
            BAR_CHART_LOCALES['en'].columnSummary(1),
            BAR_CHART_LOCALES['en'].barSummary(1),
            HEATMAP_LOCALES['en'].summary(1, 1),
        ];
        expect(summaries.filter((s) => !/ 1 (data point|day|member|row and 1 column)(\.|$)/.test(s))).toEqual([]);
    });
});

/**
 * The same rule for what a chart shows on screen (legend ends, tooltip rows,
 * hints, empty states) and for the name of each mark a reader walks.
 */
interface ChartTextRow {
    readonly name: string;
    readonly template: string;
    readonly imports: Type<unknown>[];
    readonly props: Record<string, unknown>;
    /** The rendered strings, in the order of {@link expected}; `flush` renders after an interaction. */
    readonly read: (root: HTMLElement, flush: () => void) => (string | null | undefined)[];
    readonly expected: string[];
}

const MARK = ':is([role="button"], [role="img"][tabindex])[aria-label]';
const texts = (root: ParentNode, selector: string): string[] =>
    [...root.querySelectorAll(selector)].map((node) => node.textContent?.trim() ?? '').filter(Boolean);
const markName = (root: HTMLElement, index = 0): string | null | undefined =>
    root.querySelectorAll(MARK)[index]?.getAttribute('aria-label');
/** Focus a mark, which opens its tooltip as hovering would. */
const focusMark = (root: HTMLElement, flush: () => void, index = 0): void => {
    root.querySelectorAll(MARK)[index].dispatchEvent(new FocusEvent('focus'));
    flush();
};
const tooltipLabels = (root: HTMLElement): string[] => texts(root, '[data-slot="chart-tooltip"] span.text-muted-foreground');

const drillable = [{ name: 'Fruit', value: 60, drilldown: 'fruit' }, { name: 'Dairy', value: 40 }];
const children = [{ id: 'fruit', name: 'Fruit', data: [{ name: 'Apple', value: 60 }] }];

/** Reads a drillable chart's first mark, its tooltip hint, then the back button after drilling in. */
const readDrilldown = (root: HTMLElement, flush: () => void): (string | null | undefined)[] => {
    const name = markName(root);
    focusMark(root, flush);
    const hint = text(root, 'div.mt-1');
    root.querySelector(MARK)!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    flush();
    return [name, hint, text(root, 'button')];
};

const BOX = BOXPLOT_LOCALES['he'];
const CANDLE = CANDLESTICK_LOCALES['he'];
const PIE_DRILL = PIE_CHART_DRILLDOWN_LOCALES['he'];

const CHART_TEXT_ROWS: ChartTextRow[] = [
    {
        name: 'boxplot boxes, outliers and tooltip',
        template: '<ui-boxplot [groups]="groups" />',
        imports: [BoxplotComponent],
        props: { groups: [{ label: 'EU', values: [1, 2, 3, 4, 5] }, { label: 'US', values: [10, 10, 10, 10, 30] }] },
        read: (r, flush) => {
            const outlier = [...r.querySelectorAll(MARK)].map((n) => n.getAttribute('aria-label')).find((n) => n?.includes('30'));
            focusMark(r, flush);
            return [markName(r), outlier, ...tooltipLabels(r)];
        },
        expected: [
            interpolate(BOX.boxLabel, { group: 'EU', median: '3', q1: '2', q3: '4', min: '1', max: '5' }),
            interpolate(BOX.outlierLabel, { group: 'US', value: '30' }),
            BOX.max, 'Q3', BOX.median, 'Q1', BOX.min,
        ],
    },
    {
        name: 'candlestick candles and tooltip',
        template: '<ui-candlestick [points]="points" />',
        imports: [CandlestickComponent],
        props: { points: [{ date: 'Mon', open: 10, high: 14, low: 9, close: 12 }] },
        read: (r, flush) => {
            focusMark(r, flush);
            return [markName(r), ...tooltipLabels(r)];
        },
        expected: [
            interpolate(CANDLE.candleLabel, { period: 'Mon', open: '10', high: '14', low: '9', close: '12' }),
            CANDLE.open, CANDLE.high, CANDLE.low, CANDLE.close,
        ],
    },
    {
        name: 'column-range-chart columns',
        template: '<ui-column-range-chart [data]="data" unit="°" />',
        imports: [ColumnRangeChartComponent],
        props: { data: [{ name: 'Jan', low: -3, high: 6 }] },
        read: (r) => [markName(r)],
        expected: [interpolate(COLUMN_RANGE_CHART_LOCALES['he'].rangeLabel, { name: 'Jan', low: '-3°', high: '6°' })],
    },
    {
        name: 'stacked-bar-chart segments',
        template: '<ui-stacked-bar-chart [categories]="categories" [series]="series" />',
        imports: [StackedBarChartComponent],
        props: { categories: ['Jan'], series: [{ name: 'Revenue', data: [{ name: 'Jan', value: 120 }] }] },
        read: (r) => [markName(r)],
        expected: [
            interpolate(STACKED_BAR_CHART_LOCALES['he'].segmentLabel, { series: 'Revenue', category: 'Jan', value: '120' }),
        ],
    },
    {
        name: 'pie-chart slices',
        template: '<ui-pie-chart [data]="data" />',
        imports: [PieChartComponent],
        props: { data: monthly },
        read: (r) => [markName(r)],
        expected: [
            interpolate(PIE_CHART_LOCALES['he'].sliceLabel, { label: getPointAriaLabel('Jan', 120, 100 / 3), total: '360' }),
        ],
    },
    {
        name: 'pie-chart-drilldown slices, hint and back button',
        template: '<ui-pie-chart-drilldown [data]="data" [drilldownSeries]="series" />',
        imports: [PieChartDrilldownComponent],
        props: { data: drillable, series: children },
        read: readDrilldown,
        expected: [
            interpolate(PIE_DRILL.drillableLabel, {
                label: interpolate(PIE_DRILL.sliceLabel, { label: getPointAriaLabel('Fruit', 60, 60), total: '100' }),
            }),
            PIE_DRILL.clickToDrillDown,
            PIE_DRILL.back,
        ],
    },
    {
        name: 'bar-chart-drilldown columns, hint and back button',
        template: '<ui-bar-chart-drilldown [data]="data" [drilldownSeries]="series" />',
        imports: [BarChartDrilldownComponent],
        props: { data: drillable, series: children },
        read: readDrilldown,
        expected: [
            interpolate(BAR_CHART_DRILLDOWN_LOCALES['he'].drillableLabel, { label: getPointAriaLabel('Fruit', 60) }),
            BAR_CHART_DRILLDOWN_LOCALES['he'].clickToDrillDown,
            BAR_CHART_DRILLDOWN_LOCALES['he'].back,
        ],
    },
    {
        name: 'calendar-heatmap weekdays, legend and tooltip',
        template: '<ui-calendar-heatmap [data]="data" />',
        imports: [CalendarHeatmapComponent],
        props: { data: [{ date: '2026-03-02', value: 4 }, { date: '2026-03-03', value: 7 }] },
        read: (r, flush) => {
            focusMark(r, flush);
            return [...texts(r, 'svg text'), ...texts(r, '[data-slot="calendar-heatmap"] > div > span'), ...tooltipLabels(r)];
        },
        expected: (['monday', 'wednesday', 'friday', 'less', 'more', 'count'] as const).map((key) => CALENDAR_HEATMAP_LOCALES['he'][key]),
    },
    {
        name: 'heatmap legend',
        template: '<ui-heatmap [data]="data" />',
        imports: [HeatmapComponent],
        props: { data: [{ row: 'Mon', col: '09:00', value: 3 }] },
        read: (r) => texts(r, '[data-slot="heatmap"] > div > span'),
        expected: [HEATMAP_LOCALES['he'].low, HEATMAP_LOCALES['he'].high],
    },
    {
        name: 'funnel-chart tooltip',
        template: '<ui-funnel-chart [data]="data" />',
        imports: [FunnelChartComponent],
        props: { data: monthly },
        read: (r, flush) => {
            focusMark(r, flush);
            return tooltipLabels(r);
        },
        expected: [FUNNEL_CHART_LOCALES['he'].value, FUNNEL_CHART_LOCALES['he'].share],
    },
    {
        name: 'treemap tooltip',
        template: '<ui-treemap [nodes]="nodes" />',
        imports: [TreemapComponent],
        props: { nodes: [{ label: 'src', value: 40 }, { label: 'docs', value: 12 }] },
        read: (r, flush) => {
            focusMark(r, flush);
            return tooltipLabels(r);
        },
        expected: [TREEMAP_LOCALES['he'].value, TREEMAP_LOCALES['he'].share],
    },
    {
        name: 'histogram tooltip',
        template: '<ui-histogram [values]="values" [bins]="4" />',
        imports: [HistogramComponent],
        props: { values: [1, 2, 2, 3, 5, 8, 13] },
        read: (r, flush) => {
            focusMark(r, flush);
            return tooltipLabels(r);
        },
        expected: [HISTOGRAM_LOCALES['he'].count],
    },
    {
        name: 'waterfall-chart tooltip',
        template: '<ui-waterfall-chart [data]="data" />',
        imports: [WaterfallChartComponent],
        props: { data: [{ name: 'Q1', value: 500 }] },
        read: (r, flush) => {
            // The waterfall's tooltip follows the pointer rather than focus.
            r.querySelector('svg')!.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
            flush();
            return tooltipLabels(r);
        },
        expected: [WATERFALL_CHART_LOCALES['he'].change, WATERFALL_CHART_LOCALES['he'].total],
    },
    {
        name: 'charts with no data',
        template: '<ui-boxplot [groups]="[]" /><ui-candlestick [points]="[]" /><ui-histogram [values]="[]" /><ui-treemap [nodes]="[]" />',
        imports: [BoxplotComponent, CandlestickComponent, HistogramComponent, TreemapComponent],
        props: {},
        read: (r) => ['boxplot', 'candlestick', 'histogram', 'treemap'].map((chart) => text(r, `[data-slot="${chart}-empty"]`)),
        expected: [BOX.noData, CANDLE.noData, HISTOGRAM_LOCALES['he'].noData, TREEMAP_LOCALES['he'].noData],
    },
    {
        name: 'data-table-range-chart dialog',
        template: '<ui-data-table-range-chart [open]="true" [payload]="payload" />',
        imports: [DataTableRangeChartComponent],
        props: { payload: { categories: ['Jan'], series: [{ name: 'A', values: [1] }, { name: 'B', values: [2] }] } },
        read: () => [text(document.body, 'ui-dialog-title'), ...texts(document.body, '[data-slot="range-chart-switcher"] button')],
        expected: (['title', 'bar', 'pie', 'stacked'] as const).map((key) => DATA_TABLE_RANGE_CHART_LOCALES['he'][key]),
    },
];

describe('chart text and mark names follow the app locale', () => {
    afterEach(() => TestBed.resetTestingModule());

    it.each(CHART_TEXT_ROWS)('$name', (row) => {
        class Host {}
        Component({ template: row.template, imports: row.imports })(Host);
        TestBed.configureTestingModule({ providers: [provideUiLocale('he-IL')] });
        const fixture = TestBed.createComponent(Host);
        Object.assign(fixture.componentInstance as object, row.props);
        const flush = (): void => fixture.detectChanges();
        flush();
        const rendered = row.read(fixture.nativeElement as HTMLElement, flush);
        expect(row.expected.filter(Boolean)).toHaveLength(row.expected.length);
        expect(rendered).toEqual(row.expected);
    });
});

describe('color-picker panel text follows the app locale', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('names every legend, button, harmony and contrast grade from the dictionary', () => {
        class Host {}
        Component({
            template: `<ui-color-picker [inline]="true" [alpha]="true" [presets]="['#ff0000']" [showHarmonies]="true"
                [showContrast]="true" contrastBackground="#000000" />`,
            imports: [ColorPickerComponent],
        })(Host);
        TestBed.configureTestingModule({ providers: [provideUiLocale('he-IL')] });
        const fixture = TestBed.createComponent(Host);
        const picker = fixture.debugElement.query(By.directive(ColorPickerComponent)).componentInstance as ColorPickerComponent;
        picker.extractedPalette.set(['#00ff00']);
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        const he = COLOR_PICKER_LOCALES['he'];

        expect(texts(root, 'label')).toEqual([he.hue, he.alpha]);
        expect(texts(root, 'legend')).toEqual([he.fromImage, he.presets, he.harmonies]);
        expect(texts(root, 'fieldset > div > button')).toContain(he.clear);
        expect(texts(root, 'span.cursor-help')).toEqual(
            [he.harmonyReadable, he.harmonyOpposite, he.harmonyNeighbors, he.harmonyTrio, he.harmonyQuartet],
        );
        // Black on black fails; the grade and the word between the two swatches are words too.
        expect(texts(root, 'span.font-semibold, span.shrink-0.text-xs')).toEqual([he.versus, he.contrastFail]);
        expect(picker.harmonyGroups().map((group) => group.hint)).toEqual([
            he.harmonyReadableHint, he.harmonyOppositeHint, he.harmonyNeighborsHint, he.harmonyTrioHint, he.harmonyQuartetHint,
        ]);
    });
});

describe("the range chart dialog follows its own locale, not the app's", () => {
    afterEach(() => TestBed.resetTestingModule());

    const hand = (code: string) => ({ code, title: 't', bar: 'b', pie: 'p', stacked: 's' });

    it.each([
        { name: 'he in an en app', app: 'en', locale: 'he', words: 'he', dir: 'rtl' },
        { name: 'en in a he app', app: 'he', locale: 'en', words: 'en', dir: null },
        { name: 'a regional dictionary, by its language', app: 'he', locale: hand('de-AT'), words: 'de', dir: null },
        { name: 'an unregistered dictionary, in English', app: 'he', locale: hand('nl'), words: 'en', dir: null },
    ])('$name', ({ app, locale, words, dir }) => {
        TestBed.configureTestingModule({ providers: [provideUiLocale(app)] });
        const fixture = TestBed.createComponent(DataTableRangeChartComponent);
        fixture.componentRef.setInput('locale', locale);
        fixture.componentRef.setInput('payload', { categories: ['Jan'], series: [{ name: 'A', values: [1] }] });
        fixture.componentRef.setInput('open', true);
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;

        const content = root.querySelector('[data-slot="dialog-content"]')!;
        expect(content.querySelector(':scope > button')!.getAttribute('aria-label')).toBe(COMMON_LOCALES[words].close);
        expect(content.closest('[dir]')?.getAttribute('dir') ?? null).toBe(dir);
        expect(chartName(root, 'bar-chart')).toBe(BAR_CHART_LOCALES[words].columnSummary(1));
        const nameAs = (chartType: string, slot: string) => {
            fixture.componentRef.setInput('chartType', chartType);
            fixture.detectChanges();
            return chartName(root, slot);
        };
        expect(nameAs('pie', 'pie-chart')).toBe(PIE_CHART_LOCALES[words].summary(1));
        expect(nameAs('stacked', 'stacked-bar-chart')).toBe(STACKED_BAR_CHART_LOCALES[words].summary(1));
    });
});

@Component({ selector: 'ui-locale-probe', template: '{{ locale() }}' })
class LocaleProbeComponent {
    readonly locale = inject(UI_LOCALE_ID);
}

describe("a compound component's locale stays out of the content projected into it", () => {
    afterEach(() => TestBed.resetTestingModule());

    const render = (template: string, imports: Type<unknown>[]) => {
        class Host {}
        Component({ template, imports: [...imports, LocaleProbeComponent] })(Host);
        const fixture = TestBed.createComponent(Host);
        fixture.detectChanges();
        return fixture;
    };

    it.each([
        { name: 'breadcrumb', imports: [BreadcrumbComponent], template: '<ui-breadcrumb locale="he"><ui-locale-probe /></ui-breadcrumb>' },
        { name: 'pagination', imports: [PaginationComponent], template: '<ui-pagination locale="he"><ui-locale-probe /></ui-pagination>' },
        {
            name: 'kanban',
            imports: [KanbanComponent, KanbanColumnComponent, KanbanColumnHeaderComponent],
            template: `<ui-kanban locale="he"><ui-kanban-column columnId="a">
                <ui-kanban-column-header><ui-locale-probe /></ui-kanban-column-header>
            </ui-kanban-column></ui-kanban>`,
        },
    ])('$name', ({ template, imports }) => {
        const root = render(template, imports).nativeElement as HTMLElement;
        expect(text(root, 'ui-locale-probe')).toBe('en');
    });

    it("while the kanban's own dialogs still follow it", () => {
        const fixture = render('<ui-kanban locale="he" />', [KanbanComponent]);
        const kanban = fixture.debugElement.query(By.directive(KanbanComponent)).componentInstance as KanbanComponent;
        kanban.onAddColumn();
        fixture.detectChanges();
        expect(attr(document.body, '[data-slot="dialog-content"] > button', 'aria-label')).toBe(COMMON_LOCALES['he'].close);
    });
});

/**
 * A hand-written dictionary for a language no registry has: what its parts say
 * must not come from the app's language. Parts with another dictionary type
 * read English; parts with the same type read the dictionary itself.
 */
interface ChildRow extends Row {
    /** Brings the part on screen when markup alone cannot. */
    readonly arrange?: (fixture: ComponentFixture<unknown>) => void;
}

const nl = { code: 'nl' };
const widget: ComponentMeta = { id: 'w', name: 'Widget', category: 'c', component: LocaleProbeComponent };

const CHILD_ROWS: ChildRow[] = [
    {
        name: "color-picker's eyedropper",
        template: '<ui-color-picker [locale]="nl" [inline]="true" />',
        props: { nl },
        imports: [ColorPickerComponent],
        read: (r) => [attr(r, 'ui-eyedropper button', 'aria-label')],
        expected: [EYEDROPPER_LOCALES['en'].pickColor],
    },
    {
        name: "page-builder's grid and property editor",
        template: '<ui-page-builder [locale]="nl" [components]="components" />',
        props: { nl, components: [widget] },
        imports: [PageBuilderComponent],
        arrange: (fixture) => {
            const builder = fixture.debugElement.query(By.directive(PageBuilderComponent)).componentInstance as PageBuilderComponent;
            builder.items.set([{ id: 'a', x: 1, y: 1, cols: 2, rows: 2, content: LocaleProbeComponent }]);
            builder.selectedItemId.set('a');
        },
        read: (r) => [
            attr(r, '[data-slot="bento-drag-handle"]', 'aria-label'),
            text(r, '[data-slot="property-editor"] h4'),
        ],
        expected: [BENTO_GRID_LOCALES['en'].dragToReorder, PROPERTY_EDITOR_LOCALES['en'].layout],
    },
    {
        name: "shortcut dialog's close button",
        template: '<ui-shortcut-bindings-dialog [locale]="nl" [open]="true" />',
        props: { nl },
        imports: [ShortcutBindingsDialogComponent],
        read: (r) => [attr(r, '[data-slot="dialog-content"] > button', 'aria-label')],
        expected: [COMMON_LOCALES['en'].close],
    },
    {
        name: "file-viewer's spinner",
        template: '<ui-file-viewer [locale]="nl" src="/report.pdf" />',
        props: { nl },
        imports: [FileViewerComponent],
        read: (r) => [attr(r, 'ui-spinner [aria-label]', 'aria-label')],
        expected: [SPINNER_LOCALES['en'].loading],
    },
    {
        name: "input's spinner",
        template: '<ui-input [locale]="nl" [loading]="true" />',
        props: { nl },
        imports: [InputComponent],
        read: (r) => [attr(r, 'ui-spinner [aria-label]', 'aria-label')],
        expected: [SPINNER_LOCALES['en'].loading],
    },
    {
        name: "select trigger's spinner",
        template: '<ui-select [locale]="nl"><ui-select-trigger [loading]="true" /></ui-select>',
        props: { nl },
        imports: [SelectComponent, SelectTriggerComponent],
        read: (r) => [attr(r, 'ui-spinner [aria-label]', 'aria-label')],
        expected: [SPINNER_LOCALES['en'].loading],
    },
    {
        name: "sidebar's rail and trigger",
        template: '<ui-sidebar [locale]="dutch"><ui-sidebar-trigger /><ui-sidebar-rail /></ui-sidebar>',
        props: { dutch: { code: 'nl', toggleSidebar: 'Zijbalk wisselen', collapseSidebar: 'Zijbalk inklappen' } },
        needsSidebar: true,
        imports: [SidebarComponent, SidebarTriggerComponent, SidebarRailComponent],
        read: (r) => [
            attr(r, '[data-slot="sidebar-trigger"]', 'aria-label'),
            attr(r, '[data-slot="sidebar-rail"]', 'aria-label'),
        ],
        expected: ['Zijbalk wisselen', 'Zijbalk inklappen'],
    },
];

describe("a component's parts do not fall back to the app's language", () => {
    beforeEach(() => {
        // Keeps the file viewer loading.
        vi.stubGlobal('fetch', () => new Promise<Response>(() => undefined));
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        TestBed.resetTestingModule();
    });

    it.each(CHILD_ROWS)('$name', (row) => {
        class Host {}
        Component({ template: row.template, imports: row.imports })(Host);
        TestBed.configureTestingModule({
            providers: [provideUiLocale('he-IL'), ...(row.needsSidebar ? [SidebarService] : [])],
        });
        const fixture = TestBed.createComponent(Host);
        Object.assign(fixture.componentInstance as object, row.props ?? {});
        fixture.detectChanges();
        row.arrange?.(fixture);
        fixture.detectChanges();
        expect(row.read(fixture.nativeElement as HTMLElement)).toEqual(row.expected);
    });
});
