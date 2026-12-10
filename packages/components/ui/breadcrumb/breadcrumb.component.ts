import {
  Component,
  ChangeDetectionStrategy,
  input,
} from '@angular/core';
import { createLocaleBindings, type LocaleInput } from '../../lib/i18n';
import { BREADCRUMB_LOCALES, type BreadcrumbLocale } from './breadcrumb.locales';

/**
 * Interface for data-driven breadcrumb items
 */
export interface BreadcrumbItem {
  label: string;
  href?: string;
  isCurrentPage?: boolean;
}

@Component({
  selector: 'ui-breadcrumb',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <nav
      [class]="class()"
      [attr.aria-label]="t().breadcrumb"
      [attr.data-slot]="'breadcrumb'"
      [attr.dir]="dir()">
      <ng-content />
    </nav>
  `,
  host: { class: 'contents' },
})
export class BreadcrumbComponent {
  /** Extra classes for the `<nav>` landmark — e.g. `mb-4` for spacing below the trail. */
  readonly class = input('');
  /**
   * Locale dictionary or registry key for the breadcrumb and its own parts. Falls
   * back to `UI_LOCALE_ID` when not set. It does not reach other content projected
   * into the breadcrumb, which follows `UI_LOCALE_ID`.
   */
  readonly locale = input<LocaleInput<BreadcrumbLocale>>();
  private readonly i18n = createLocaleBindings(this.locale, BREADCRUMB_LOCALES);
  protected readonly t = this.i18n.t;
  protected readonly dir = this.i18n.dir;
}
