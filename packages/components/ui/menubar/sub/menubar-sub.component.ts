import {
  Component,
  ChangeDetectionStrategy,
  signal,
  InjectionToken,
  forwardRef,
  OnDestroy,
  computed,
  input,
  effect,
  inject,
} from '@angular/core';
import type { MenubarSubTriggerComponent } from './menubar-sub-trigger.component';
import type { MenubarSubContentComponent } from './menubar-sub-content.component';
import { cn } from '../../../lib/utils';
import { MENUBAR_MENU } from './menubar-menu.component';

export const MENUBAR_SUB = new InjectionToken<MenubarSubComponent>('MENUBAR_SUB');

@Component({
  selector: 'ui-menubar-sub',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [{ provide: MENUBAR_SUB, useExisting: forwardRef(() => MenubarSubComponent) }],
  template: `<ng-content />`,
  host: { '[class]': 'classes()', '[attr.data-slot]': '"menubar-sub"' },
})
export class MenubarSubComponent implements OnDestroy {
  /** Extra classes merged onto the element this component renders, after its built-in styling. */
  readonly class = input('');
  readonly classes = computed(() => cn('relative block w-full', this.class()));

  isOpen = signal(false);
  private timeoutId: ReturnType<typeof setTimeout> | undefined;

  /** Cancels a close still pending from {@link leave}, so a submenu destroyed inside the grace period leaves no timer behind. */
  ngOnDestroy(): void {
    clearTimeout(this.timeoutId);
  }

  private trigger: MenubarSubTriggerComponent | null = null;
  private content: MenubarSubContentComponent | null = null;
  private readonly menu = inject(MENUBAR_MENU, { optional: true });

  private readonly parent = inject<MenubarSubComponent>(MENUBAR_SUB, { optional: true, skipSelf: true });

  constructor() {
    // The sub outlives the panel it is shown in, so it has to close with the menu, or the submenu holding it,
    // or it reappears already open.
    effect(() => {
      if (this.menu?.isOpen() === false || this.parent?.isOpen() === false) {
        clearTimeout(this.timeoutId);
        this.isOpen.set(false);
      }
    });
  }

  /** Wires up the child `ui-menubar-sub-trigger` so {@link focusTrigger} can reach it. Called from that component's constructor. */
  registerTrigger(t: MenubarSubTriggerComponent): void { this.trigger = t; }
  /** Wires up the child `ui-menubar-sub-content` so {@link focusContent} can reach it. Called from that component's constructor. */
  registerContent(c: MenubarSubContentComponent): void { this.content = c; }

  /**
   * Opens the submenu immediately and cancels any pending close from
   * {@link leave} — this is what makes the grace period work when the pointer
   * crosses the gap from the trigger into the panel.
   */
  enter(): void {
    clearTimeout(this.timeoutId);
    this.isOpen.set(true);
  }

  /**
   * Schedules the submenu to close after a 100ms grace period, so moving the
   * pointer off the trigger and onto the panel does not dismiss it. Calling
   * {@link enter} within that window cancels the close, as does destroying the
   * component.
   */
  leave(): void {
    this.timeoutId = setTimeout(() => {
      this.isOpen.set(false);
    }, 100);
  }

  /**
   * Returns focus to the sub-trigger on the next macrotask — used when the
   * submenu is dismissed with the closing arrow key, after {@link leave} has
   * been called.
   */
  focusTrigger(): void {
    setTimeout(() => {
      this.trigger?.focus();
    }, 0);
  }

  /**
   * Moves focus into the submenu's first enabled item, deferred by a macrotask
   * so the panel has been rendered by the `@if (isOpen())` block first. Call
   * {@link enter} before this.
   */
  focusContent(): void {
    setTimeout(() => {
      this.content?.focusFirst();
    }, 0);
  }
}
