import {
  Component,
  ChangeDetectionStrategy,
  input,
  computed,
  inject,
  DestroyRef,
  OnInit,
} from '@angular/core';
import { cn } from '../../../lib/utils';
import { TABS } from '../tabs.component';

@Component({
  selector: 'ui-tabs-trigger',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './tabs-trigger.component.css',
  template: `
    <button
      type="button"
      role="tab"
      [attr.id]="triggerId()"
      [attr.aria-selected]="isActive()"
      [attr.aria-controls]="panelId()"
      [attr.data-state]="isActive() ? 'active' : 'inactive'"
      [attr.tabindex]="isTabbable() ? 0 : -1"
      [class]="classes()"
      [attr.data-slot]="'tabs-trigger'"
      [attr.data-value]="value()"
      (click)="select()"
      (keydown)="onKeydown($event)"
    >
      <ng-content />
    </button>
  `,
  host: { '[class]': '"contents"' },
})
export class TabsTriggerComponent implements OnInit {
  /** Value activated when this trigger is clicked, and the key linking it to the `<ui-tabs-content>` with the same value. Required and must be unique within the `<ui-tabs>`. */
  value = input.required<string>();
  /**
   * Extra classes merged onto the trigger button, after the base styling and the
   * active/inactive pair (`bg-background text-foreground shadow` vs `hover:bg-background/50`).
   * The base set has no padding — add your own (e.g. `px-3 py-1`) to match the simple-mode
   * `[tabs]` buttons.
   */
  class = input('');

  private readonly tabs = inject(TABS, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly isActive = computed(() => this.tabs?.activeTab() === this.value());
  /**
   * With no trigger for the selection (none yet, or a value no trigger has) every one is a tab
   * stop, so the list stays reachable: which is first on screen is the browser's to know, not ours.
   */
  readonly isTabbable = computed(() => this.isActive() || this.tabs?.hasActiveTrigger() === false);
  readonly triggerId = computed(() => this.tabs?.getTriggerId(this.value()) ?? '');
  readonly panelId = computed(() => this.tabs?.getPanelId(this.value()) ?? '');

  readonly classes = computed(() =>
    cn(
      'inline-flex items-center justify-center whitespace-nowrap rounded-md text-sm font-medium ring-offset-background transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50',
      this.isActive()
        ? 'bg-background text-foreground shadow'
        : 'hover:bg-background/50',
      this.class()
    )
  );

  ngOnInit(): void {
    const unregister = this.tabs?.registerTrigger(this);
    if (unregister) this.destroyRef.onDestroy(unregister);
  }

  /**
   * Activates this trigger's tab through the parent `<ui-tabs>`, which emits `tabChange`.
   * Already bound to the button's click; no-op when the trigger is used outside a `<ui-tabs>`.
   */
  select(): void {
    if (this.tabs) {
      this.tabs.selectTab(this.value());
    }
  }

  /** Arrow/Home/End navigation between triggers; delegated to the parent `<ui-tabs>`. */
  protected onKeydown(event: KeyboardEvent): void {
    this.tabs?.onTabKeydown(event);
  }
}
