import {
  Component,
  ChangeDetectionStrategy,
  input,
  computed,
  ElementRef,
  signal,
  inject,
  NgZone,
  ViewChild,
  AfterContentInit,
  OnDestroy,
} from '@angular/core';
import { cn } from '../../../lib/utils';
import { watchContent } from '../../../lib/observers';

@Component({
  selector: 'ui-breadcrumb-separator',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span #contentWrapper class="contents"><ng-content /></span>
    @if (!hasContent()) {
      <svg class="size-3.5 rtl:rotate-180" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
        <path stroke-linecap="round" stroke-linejoin="round" d="M9 5l7 7-7 7" />
      </svg>
    }
  `,
  host: {
    role: 'presentation',
    '[attr.aria-hidden]': 'true',
    '[class]': 'classes()',
    '[attr.data-slot]': '"breadcrumb-separator"',
  },
})
export class BreadcrumbSeparatorComponent implements AfterContentInit, OnDestroy {
  @ViewChild('contentWrapper', { static: true }) private readonly contentWrapper?: ElementRef<HTMLElement>;

  /** Extra classes merged onto the separator host. Any projected content replaces the default chevron; the built-in `[&>svg]:size-3.5` rule sizes a custom icon to match. */
  class = input('');
  private readonly _hasContent = signal(false);
  readonly hasContent = this._hasContent.asReadonly();

  // Observed outside Angular: a zone.js app answers every callback with another pass, which never
  // ends when the watched template rebuilds its nodes on every pass.
  private readonly zone = inject(NgZone);
  private stopWatching?: () => void;

  ngAfterContentInit(): void {
    const el = this.contentWrapper?.nativeElement;
    if (!el) return;
    this.stopWatching = this.zone.runOutsideAngular(() => watchContent(el, has => this._hasContent.set(has)));
  }

  ngOnDestroy(): void {
    this.stopWatching?.();
  }

  classes = computed(() => cn('[&>svg]:size-3.5', this.class()));
}
