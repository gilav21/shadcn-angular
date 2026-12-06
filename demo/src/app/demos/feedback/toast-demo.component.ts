import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { ButtonComponent, ToastService } from '../../../../../packages/components/ui';
import { UI_LOCALE_ID } from '../../../../../packages/components/lib/i18n';
import { TOAST_DEMO_LOCALES } from './toast-demo.locales';

type ToastType = 'default' | 'success' | 'error' | 'info' | 'warning';

@Component({
  selector: 'app-toast-demo',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonComponent],
  template: `
    <section class="space-y-4">
      <h2 id="toast" class="text-2xl font-semibold scroll-m-20">{{ t().heading }}</h2>
      <p class="text-muted-foreground">{{ t().description }}</p>

      <div class="flex flex-wrap gap-2">
        <ui-button (clicked)="showToast('default')">{{ t().buttonDefault }}</ui-button>
        <ui-button variant="outline" (clicked)="showToast('success')">{{ t().buttonSuccess }}</ui-button>
        <ui-button variant="destructive" (clicked)="showToast('error')">{{ t().buttonError }}</ui-button>
        <ui-button variant="outline" (clicked)="showToast('info')">{{ t().buttonInfo }}</ui-button>
        <ui-button variant="outline" (clicked)="showToast('warning')">{{ t().buttonWarning }}</ui-button>
        <ui-button variant="secondary" (clicked)="runPromise()">{{ t().buttonPromise }}</ui-button>
        <ui-button variant="outline" (clicked)="showPausable()">{{ t().buttonPause }}</ui-button>
        <ui-button variant="outline" (clicked)="showSticky()">{{ t().buttonSticky }}</ui-button>
        <ui-button [variant]="limit() ? 'default' : 'outline'" [aria-pressed]="!!limit()" (clicked)="toggleLimit()">{{ t().buttonLimit }}</ui-button>
      </div>
    </section>
  `,
})
export class ToastDemoComponent {
  private readonly localeId = inject(UI_LOCALE_ID);
  private readonly toastService = inject(ToastService);
  readonly t = computed(() => TOAST_DEMO_LOCALES[this.localeId()] ?? TOAST_DEMO_LOCALES['en']);
  /** Lifts the cap this page set, while one is on. */
  protected readonly limit = signal<(() => void) | null>(null);

  constructor() {
    // The limit lives on the app-wide service, so it must not outlast this page.
    inject(DestroyRef).onDestroy(() => this.limit()?.());
  }

  /** The same cap `<ui-toaster [maxVisible]="2">` applies: the rest queue until one leaves. */
  protected toggleLimit(): void {
    const lift = this.limit();
    lift?.();
    this.limit.set(lift ? null : this.toastService.limitVisible(2));
  }

  protected showSticky(): void {
    const locale = this.t();
    this.toastService.toast({ title: locale.toastTitle, description: locale.stickyDescription, duration: Infinity });
  }

  showToast(type: ToastType) {
    const locale = this.t();
    switch (type) {
      case 'success':
        this.toastService.success(locale.successTitle, locale.successDescription);
        break;
      case 'error':
        this.toastService.error(locale.errorTitle, locale.errorDescription);
        break;
      case 'info':
        this.toastService.info(locale.infoTitle, locale.infoDescription);
        break;
      case 'warning':
        this.toastService.warning(locale.warningTitle, locale.warningDescription);
        break;
      default:
        this.toastService.toast({ title: locale.toastTitle, description: locale.toastDescription });
    }
  }

  /**
   * A toast with an action button and a countdown. Hovering the stack, or tabbing
   * to the action, pauses every auto-dismiss clock (WCAG 2.2.1) and the countdown
   * freezes; leaving resumes with the time that was left.
   */
  showPausable(): void {
    const locale = this.t();
    this.toastService.toast({
      title: locale.toastTitle,
      description: locale.pauseDescription,
      duration: 8000,
      showCountdown: true,
      action: { label: locale.pauseAction, onClick: () => undefined },
    });
  }

  /**
   * Binds a toast to a promise: the loading toast MUTATES into its result
   * rather than being dismissed and replaced, so there is no flicker and it
   * keeps its slot in the stack.
   */
  runPromise(): void {
    const locale = this.t();
    void this.toastService.promise(
      new Promise<void>(resolve => setTimeout(resolve, 1800)),
      {
        loading: locale.promiseLoading,
        success: locale.promiseSuccess,
        error: locale.promiseError,
      },
    );
  }
}
