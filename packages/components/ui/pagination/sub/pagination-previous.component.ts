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
  selector: 'ui-pagination-previous',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button type="button" [class]="classes()" [attr.data-slot]="'pagination-previous'" [disabled]="disabled()">
      <svg class="h-4 w-4 rtl:rotate-180" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
        <path stroke-linecap="round" stroke-linejoin="round" d="M15 19l-7-7 7-7" />
      </svg>
      <span>{{ t().previous }}</span>
    </button>
  `,
  styleUrl: './pagination-previous.component.css',
  host: { class: 'contents' },
})
export class PaginationPreviousComponent {
  /** Extra classes merged onto the "previous" button. Its chevron is flipped automatically in RTL. */
  readonly class = input('');
  /** Disables the button — set it on page 1. Nothing computes this for you in template mode, and the component emits no event of its own; bind your own click handler. */
  readonly disabled = input(false);

  /** Locale dictionary or registry key. Falls back to the parent `<ui-pagination>`'s `locale` (a custom dictionary object included), then `UI_LOCALE_ID`. */
  readonly locale = input<LocaleInput<PaginationLocale>>();

  private readonly pagination = inject(PaginationComponent, { optional: true });
  protected readonly t = createLocaleSelector(
    inheritLocale(this.locale, () => this.pagination?.locale()),
    PAGINATION_LOCALES,
  );

  readonly classes = computed(() => cn(
    'inline-flex items-center justify-center gap-1 whitespace-nowrap rounded-md text-sm font-medium cursor-pointer',
    'hover:bg-accent hover:text-accent-foreground transition-colors',
    'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
    'disabled:pointer-events-none disabled:opacity-50',
    this.class()
  ));
}
