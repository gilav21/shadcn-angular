import {
  Component,
  ChangeDetectionStrategy,
  input,
  computed,
  inject,
} from '@angular/core';
import { cn } from '../../../lib/utils';
import { createLocaleSelector, inheritLocale, type LocaleInput } from '../../../lib/i18n';
import { PaginationComponent } from '../pagination.component';
import { PAGINATION_LOCALES, type PaginationLocale } from '../pagination.locales';

@Component({
  selector: 'ui-pagination-ellipsis',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span [class]="classes()" [attr.data-slot]="'pagination-ellipsis'">
      <svg aria-hidden="true" class="h-4 w-4" fill="currentColor" viewBox="0 0 24 24">
        <circle cx="12" cy="12" r="1.5" />
        <circle cx="19" cy="12" r="1.5" />
        <circle cx="5" cy="12" r="1.5" />
      </svg>
      <span class="sr-only">{{ t().morePages }}</span>
    </span>
  `,
  host: { class: 'contents' },
})
export class PaginationEllipsisComponent {
  /** Extra classes merged onto the gap marker. It matches a page link's 36×36 box so the row stays evenly spaced, hides its dots from assistive technology, and carries a localized "more pages" label for screen readers. */
  readonly class = input('');

  /** Locale dictionary or registry key. Falls back to the parent `<ui-pagination>`'s `locale` (a custom dictionary object included), then `UI_LOCALE_ID`. */
  readonly locale = input<LocaleInput<PaginationLocale>>();

  private readonly pagination = inject(PaginationComponent, { optional: true });
  protected readonly t = createLocaleSelector(
    inheritLocale(this.locale, () => this.pagination?.locale()),
    PAGINATION_LOCALES,
  );

  readonly classes = computed(() => cn(
    'flex h-9 w-9 items-center justify-center',
    this.class()
  ));
}
