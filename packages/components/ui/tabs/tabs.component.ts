import {
  Component,
  ChangeDetectionStrategy,
  input,
  output,
  computed,
  signal,
  linkedSignal,
  InjectionToken,
  forwardRef,
  TemplateRef,
  Type,
  OnInit,
} from '@angular/core';
import { NgTemplateOutlet, NgComponentOutlet } from '@angular/common';
import { cn } from '../../lib/utils';

export interface TabConfig {
  value: string;
  label: string;
  content?: string | TemplateRef<unknown> | Type<unknown>;
  contentContext?: Record<string, unknown>;
  disabled?: boolean;
}

/** What the parent reads from a projected trigger. */
export interface TabValue {
  value: () => string;
}

export const TABS = new InjectionToken<TabsComponent>('TABS');

let tabsIdCounter = 0;

/** ARIA id references are space-separated, so a tab value cannot go into an id as it is. */
function idPart(value: string): string {
  // Untyped data can hand over a number.
  return String(value).replaceAll(/[%\s]/g, char => encodeURIComponent(char));
}

@Component({
  selector: 'ui-tabs',
  standalone: true,
  imports: [NgTemplateOutlet, NgComponentOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [{ provide: TABS, useExisting: forwardRef(() => TabsComponent) }],
  template: `
    <div [class]="classes()" [attr.data-slot]="'tabs'">
      @if (tabs().length > 0) {
        <!-- Simple mode: auto-generate tabs -->
        <div class="inline-flex h-9 items-center justify-center rounded-lg bg-muted p-1 text-muted-foreground" role="tablist">
          @for (tab of tabs(); track tab.value) {
            <button
              type="button"
              role="tab"
              [attr.id]="getTriggerId(tab.value)"
              [attr.aria-selected]="activeTab() === tab.value"
              [attr.aria-controls]="activeTab() === tab.value && tab.content ? getPanelId(tab.value) : null"
              [attr.data-state]="activeTab() === tab.value ? 'active' : 'inactive'"
              [attr.tabindex]="tabbableValue() === tab.value ? 0 : -1"
              [attr.data-slot]="'tabs-trigger'"
              [attr.data-value]="tab.value"
              [disabled]="tab.disabled"
              [class]="triggerClasses(tab.value)"
              (click)="selectTab(tab.value)"
              (keydown)="onTabKeydown($event)"
            >
              {{ tab.label }}
            </button>
          }
        </div>
        @for (tab of tabs(); track tab.value) {
          @if (activeTab() === tab.value && tab.content) {
            <div
              role="tabpanel"
              tabindex="0"
              [attr.id]="getPanelId(tab.value)"
              [attr.aria-labelledby]="getTriggerId(tab.value)"
              class="mt-2 ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              @if (isString(tab.content)) {
                {{ tab.content }}
              } @else if (isTemplateRef(tab.content)) {
                <ng-container *ngTemplateOutlet="$any(tab.content); context: tab.contentContext" />
              } @else {
               <ng-container *ngComponentOutlet="$any(tab.content); inputs: tab.contentContext" />
              }
            </div>
          }
        }
      } @else {
        <!-- Template mode: project content -->
        <ng-content />
      }
    </div>
  `,
  styleUrl: './tabs.component.css',
  host: { '[class]': '"contents"' },
})
export class TabsComponent implements OnInit {
  /**
   * Value of the tab selected on init. Read once in `ngOnInit` — changing it later has no
   * effect; call {@link selectTab} instead. Left empty, simple mode falls back to the first
   * enabled entry of {@link tabs}, also when they arrive after init, while template mode starts
   * with no tab active and every `<ui-tabs-content>` hidden.
   */
  defaultValue = input<string>('');
  /** Extra classes merged onto the tabs wrapper, after the base `w-full` — not onto the tab list, which `<ui-tabs-list>` styles. */
  class = input('');
  /**
   * Simple mode — supplying tabs makes the component render its own tab list and panels, and
   * any projected `<ui-tabs-list>` / `<ui-tabs-content>` is ignored entirely. Each entry's
   * `content` may be a plain string, a `TemplateRef`, or a component `Type`; the latter two
   * receive `contentContext` as template context / component inputs. Leave it `[]` (the default)
   * to compose the sub-components yourself.
   */
  tabs = input<TabConfig[]>([]);

  readonly tabsId = `tabs-${++tabsIdCounter}`;
  /** What `defaultValue`, a click, a key or {@link selectTab} chose; `undefined` until one did (`''` is a tab value). */
  private readonly picked = signal<string | undefined>(undefined);
  /** Simple mode with nothing chosen: the first enabled tab, kept for as long as it is listed. */
  private readonly fallback = linkedSignal<TabConfig[], string | undefined>({
    source: () => this.tabs(),
    computation: (tabs, previous) => {
      const kept = previous?.value;
      if (kept !== undefined && tabs.some(tab => tab.value === kept)) return kept;
      return tabs.find(tab => !tab.disabled)?.value;
    },
  });
  /** Value of the selected tab, or `undefined` while there is none. */
  readonly activeTab = computed<string | undefined>(() => this.picked() ?? this.fallback());
  /** The projected triggers, template mode's list of the values a selection can match. */
  private readonly triggers = signal<readonly TabValue[]>([]);
  /**
   * Emits the newly selected tab's value on every {@link selectTab} call — from a click in
   * either mode, or programmatically — including when the same tab is re-selected. Not emitted
   * for the initial {@link defaultValue} selection.
   */
  tabChange = output<string>();

  classes = computed(() => cn('w-full', this.class()));

  /**
   * Simple mode's tab stop: the selected tab, or the first enabled one when the selection matches
   * none, so the tab list can always be reached by keyboard.
   */
  protected readonly tabbableValue = computed(() => {
    const active = this.activeTab();
    const enabled = this.tabs().filter(tab => !tab.disabled).map(tab => tab.value);
    return active !== undefined && enabled.includes(active) ? active : enabled[0];
  });

  /**
   * Classes for a simple-mode trigger button, switching between the raised active look and the
   * hover-only inactive one. Template-internal helper for the {@link tabs}-driven list; the
   * projected `<ui-tabs-trigger>` computes its own and honours a `class` input, which this does not.
   */
  triggerClasses(value: string): string {
    return cn(
      'inline-flex items-center justify-center whitespace-nowrap rounded-md text-sm font-medium ring-offset-background transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50',
      this.activeTab() === value
        ? 'bg-background text-foreground shadow'
        : 'hover:bg-background/50'
    );
  }

  /** Template-internal narrowing helper: whether a {@link TabConfig} `content` is plain text, to be interpolated rather than outlet-rendered. */
  isString(content: unknown): boolean {
    return typeof content === 'string';
  }

  /**
   * Template-internal narrowing helper: whether a {@link TabConfig} `content` should go through
   * `ngTemplateOutlet`. Anything that is neither this nor {@link isString} is treated as a
   * component `Type` and rendered with `ngComponentOutlet`.
   */
  isTemplateRef(content: unknown): boolean {
    return content instanceof TemplateRef;
  }

  ngOnInit(): void {
    if (this.defaultValue()) this.picked.set(this.defaultValue());
  }

  /** Called by a projected `<ui-tabs-trigger>`; the returned function takes it off again. */
  registerTrigger(trigger: TabValue): () => void {
    this.triggers.update(all => [...all, trigger]);
    return () => this.triggers.update(all => all.filter(other => other !== trigger));
  }

  /** Whether a projected trigger stands for the current selection. */
  hasActiveTrigger(): boolean {
    const active = this.activeTab();
    return this.triggers().some(trigger => trigger.value() === active);
  }

  /**
   * Activates the tab with this value and emits {@link tabChange}. The single entry point for
   * both modes' triggers, and safe to call directly to switch tabs from outside. The value is
   * not validated and `disabled` is not re-checked here (the simple-mode button is natively
   * disabled instead), so an unknown value deactivates every panel.
   */
  selectTab(value: string): void {
    this.picked.set(value);
    this.tabChange.emit(value);
  }

  /**
   * WAI-ARIA tabs keyboard support, shared by both modes' trigger buttons. Left/Right move to the
   * neighbouring enabled tab (wrapping, and swapped in RTL) and Home/End jump to the first/last
   * enabled one; the target is focused and activated via {@link selectTab} (automatic activation),
   * so {@link tabChange} fires without a synthetic click. Other keys, and any key with a
   * modifier (Alt+Left is browser Back, Ctrl+Arrow is word navigation), are left alone.
   */
  onTabKeydown(event: KeyboardEvent): void {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const current = event.currentTarget as HTMLElement;
    const tablist = current.closest('[role="tablist"]');
    if (!tablist) return;
    const enabled = Array.from(tablist.querySelectorAll<HTMLButtonElement>('[role="tab"]:not(:disabled)'));
    const from = enabled.indexOf(current as HTMLButtonElement);
    const target = this.keyTarget(event.key, from, enabled.length, getComputedStyle(tablist).direction === 'rtl');
    if (from < 0 || target === null) return;
    event.preventDefault();
    enabled[target].focus();
    const attribute = enabled[target].dataset['value'];
    if (attribute !== undefined) this.selectTab(this.valueWrittenAs(attribute));
  }

  /** The tab value a `data-value` attribute stands for: untyped data hands over numbers, which read back as text. */
  private valueWrittenAs(attribute: string): string {
    const values = [...this.tabs().map(tab => tab.value), ...this.triggers().map(trigger => trigger.value())];
    return values.find(value => String(value) === attribute) ?? attribute;
  }

  private keyTarget(key: string, from: number, count: number, rtl: boolean): number | null {
    const forward = rtl ? 'ArrowLeft' : 'ArrowRight';
    const backward = rtl ? 'ArrowRight' : 'ArrowLeft';
    if (key === 'Home') return 0;
    if (key === 'End') return count - 1;
    if (key === forward) return (from + 1) % count;
    if (key === backward) return (from - 1 + count) % count;
    return null;
  }

  /**
   * The `id` given to that tab's trigger button, which its panel points `aria-labelledby` at.
   * Namespaced per `<ui-tabs>` instance so several tab sets can reuse the same values.
   */
  getTriggerId(value: string): string {
    return `${this.tabsId}-trigger-${idPart(value)}`;
  }

  /** Counterpart to {@link getTriggerId} for the panel — the id a `<ui-tabs-trigger>` references via `aria-controls`. */
  getPanelId(value: string): string {
    return `${this.tabsId}-panel-${idPart(value)}`;
  }
}
