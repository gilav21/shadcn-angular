import {
  Component,
  ChangeDetectionStrategy,
  computed,
  input,
  model,
  type Signal,
} from '@angular/core';
import { cn } from '../../lib/utils';
import { ChartDataPoint, ChartSeries } from '../../lib/chart.types';
import { createLocaleSelector, resolveLocale, type LocaleInput, type LocaleMeta } from '../../lib/i18n';
import { COMMON_LOCALES } from '../../lib/i18n/common.locales';
import { DATA_TABLE_RANGE_CHART_LOCALES, type DataTableRangeChartLocale } from './data-table-range-chart.locales';
import { BarChartComponent, BAR_CHART_LOCALES } from '../bar-chart';
import { PieChartComponent, PIE_CHART_LOCALES } from '../pie-chart';
import { StackedBarChartComponent, STACKED_BAR_CHART_LOCALES } from '../stacked-bar-chart';
import { ButtonComponent } from '../button';
import {
  DialogComponent,
  DialogContentComponent,
  DialogHeaderComponent,
  DialogTitleComponent,
} from '../dialog';

/**
 * The shape emitted by the data table's `rangeChartOpen` output. Declared
 * locally (not imported from the data table) so this dialog depends only on the
 * chart + dialog components — never on the data table. The two types are
 * structurally compatible, so a `RangeChartPayload` passes straight in.
 */
export interface RangeChartData {
  categories: string[];
  series: { name: string; values: number[] }[];
}

export type RangeChartType = 'bar' | 'pie' | 'stacked';

/**
 * Optional, opt-in dialog that charts a data-table range selection. Wire it to
 * the table's `(rangeChartOpen)` output:
 *
 * ```html
 * <ui-data-table (rangeChartOpen)="payload.set($event); chartOpen.set(true)" />
 * <ui-data-table-range-chart [payload]="payload()" [(open)]="chartOpen" />
 * ```
 */
@Component({
  selector: 'ui-data-table-range-chart',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    BarChartComponent,
    PieChartComponent,
    StackedBarChartComponent,
    ButtonComponent,
    DialogComponent,
    DialogContentComponent,
    DialogHeaderComponent,
    DialogTitleComponent,
  ],
  templateUrl: './data-table-range-chart.component.html',
  host: { class: 'contents' },
})
export class DataTableRangeChartComponent {
  /** Extra classes merged onto the chart body wrapper inside the dialog (not the dialog surface itself). */
  readonly class = input('');
  /** The range payload to chart; the dialog shows nothing useful when null. */
  readonly payload = input<RangeChartData | null>(null);
  /** Two-way dialog visibility. */
  readonly open = model(false);
  /** Dialog title. Unset, it comes from {@link locale}. */
  readonly title = input<string>();
  /** Locale for the dialog's own strings and the charts in it. Falls back to `UI_LOCALE_ID`. */
  readonly locale = input<LocaleInput<DataTableRangeChartLocale>>();
  protected readonly t = createLocaleSelector(this.locale, DATA_TABLE_RANGE_CHART_LOCALES);
  /** What the dialog content (close button, direction) and each chart get as their locale. */
  protected readonly contentLocale = this.inThisLanguage(COMMON_LOCALES);
  protected readonly barLocale = this.inThisLanguage(BAR_CHART_LOCALES);
  protected readonly pieLocale = this.inThisLanguage(PIE_CHART_LOCALES);
  protected readonly stackedLocale = this.inThisLanguage(STACKED_BAR_CHART_LOCALES);
  /** Active chart type; two-way so consumers can preset/observe it. */
  readonly chartType = model<RangeChartType>('bar');

  readonly classes = computed(() => cn('flex flex-col gap-3', this.class()));

  /** Bar/pie data — the first numeric series mapped onto the row categories. */
  readonly barData = computed<ChartDataPoint[]>(() => {
    const payload = this.payload();
    const series = payload?.series[0];
    if (!payload || !series) return [];
    return payload.categories.map((name, i) => ({ name, value: series.values[i] ?? 0 }));
  });

  /** Stacked data — every numeric series across the row categories. */
  readonly stackedSeries = computed<ChartSeries[]>(() => {
    const payload = this.payload();
    if (!payload) return [];
    return payload.series.map((series) => ({
      name: series.name,
      data: payload.categories.map((name, i) => ({ name, value: series.values[i] ?? 0 })),
    }));
  });

  readonly categories = computed<string[]>(() => this.payload()?.categories ?? []);

  /** True when the payload carries more than one series (stacked is meaningful). */
  readonly hasMultipleSeries = computed(() => (this.payload()?.series.length ?? 0) > 1);

  readonly chartTypes: readonly RangeChartType[] = ['bar', 'pie', 'stacked'];

  /**
   * `registry`'s words for this dialog's code: a region reads its language, an
   * unknown code English. An object, so a child never falls back to the app's
   * language, with this dialog's own code and direction.
   */
  private inThisLanguage<T extends LocaleMeta>(registry: Record<string, T>): Signal<T> {
    return computed(() => {
      const { code, rtl } = this.t();
      return { ...resolveLocale(code, registry, 'en'), code, rtl };
    });
  }

  /**
   * Switches the visualisation by writing {@link chartType}, which propagates
   * out through the two-way binding. Bound to the type-picker buttons; `'stacked'`
   * only renders meaningfully when {@link hasMultipleSeries} is true.
   */
  selectChartType(type: RangeChartType): void {
    this.chartType.set(type);
  }
}
