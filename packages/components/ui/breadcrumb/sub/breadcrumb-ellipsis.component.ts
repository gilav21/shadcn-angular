import {
  Component,
  ChangeDetectionStrategy,
  input,
  computed,
  inject,
} from '@angular/core';
import { cn } from '../../../lib/utils';
import { createLocaleSelector, inheritLocale, type LocaleInput } from '../../../lib/i18n';
import { BreadcrumbComponent } from '../breadcrumb.component';
import { BREADCRUMB_LOCALES, type BreadcrumbLocale } from '../breadcrumb.locales';

@Component({
  selector: 'ui-breadcrumb-ellipsis',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span role="presentation" aria-hidden="true" [class]="classes()">
      <svg class="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
        <circle cx="12" cy="12" r="1" />
        <circle cx="19" cy="12" r="1" />
        <circle cx="5" cy="12" r="1" />
      </svg>
      <span class="sr-only">{{ t().more }}</span>
    </span>
  `,
  styleUrl: './breadcrumb-ellipsis.component.css',
  host: {
    class: 'contents',
    '[attr.data-slot]': '"breadcrumb-ellipsis"',
  },
})
export class BreadcrumbEllipsisComponent {
  /** Extra classes merged onto the ellipsis marker. The dots are decorative (`aria-hidden`); a localized "more" label is exposed to screen readers behind them. */
  readonly class = input('');

  /** Locale dictionary or registry key. Falls back to the parent `<ui-breadcrumb>`'s `locale` (a custom dictionary object included), then `UI_LOCALE_ID`. */
  readonly locale = input<LocaleInput<BreadcrumbLocale>>();
  private readonly breadcrumb = inject(BreadcrumbComponent, { optional: true });
  protected readonly t = createLocaleSelector(
    inheritLocale(this.locale, () => this.breadcrumb?.locale()),
    BREADCRUMB_LOCALES,
  );

  readonly classes = computed(() => cn('flex items-center justify-center', this.class()));
}
