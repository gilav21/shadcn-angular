import {
  Component,
  ChangeDetectionStrategy,
  input,
  signal,
  computed,
  forwardRef,
  output,
  viewChild,
  afterEveryRender,
  ElementRef,
  effect,
  contentChild,
  InjectionToken,
  inject,
  isSignal,
  untracked,
} from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import { cn } from '../../lib/utils';
import { createLocaleBindings, type LocaleInput } from '../../lib/i18n';
import { COMMON_LOCALES, type CommonLocale } from '../../lib/i18n/common.locales';
import { TreeComponent, TreeNode } from '../tree';
import { POPOVER, PopoverComponent, PopoverContentComponent, PopoverTriggerComponent } from '../popover';
import { TreeSelectTriggerComponent } from './sub/tree-select-trigger.component';
import { TreeSelectContentComponent } from './sub/tree-select-content.component';

export const TREE_SELECT = new InjectionToken<TreeSelectComponent>('TREE_SELECT');

let nextPopupId = 0;

/**
 * A POPOVER that forwards every access to the popover `resolve` returns at the
 * moment of use. Content projected into `ui-tree-select` is created — and
 * injects POPOVER — before tree-select's own view, so the inner `<ui-popover>`
 * does not exist yet when it asks.
 */
function lazyPopover(resolve: () => PopoverComponent | undefined): PopoverComponent {
  const shell: PopoverComponent = Object.create(PopoverComponent.prototype);
  return new Proxy(shell, {
    get(target, prop) {
      const popover = resolve();
      // Before the view exists only introspection (dev-mode injector profiling) reads it.
      if (!popover) return Reflect.get(target, prop);
      const value: unknown = Reflect.get(popover, prop);
      // Methods need their receiver; a signal must pass through untouched, since a bound copy loses `.set`.
      return typeof value === 'function' && !isSignal(value) ? value.bind(popover) : value;
    },
  });
}

@Component({
  selector: 'ui-tree-select',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => TreeSelectComponent),
      multi: true,
    },
    {
      provide: TREE_SELECT,
      useExisting: forwardRef(() => TreeSelectComponent),
    },
    {
      provide: POPOVER,
      useFactory: (): PopoverComponent => {
        const treeSelect = inject(TreeSelectComponent);
        return lazyPopover(() => treeSelect.popover());
      },
    },
  ],
  host: { '(focusout)': 'onFocusOut()' },
  imports: [
    PopoverComponent,
    PopoverTriggerComponent,
    PopoverContentComponent,
    TreeComponent,
  ],
  templateUrl: './tree-select.component.html',
  styleUrl: './tree-select.component.css',
})
export class TreeSelectComponent implements ControlValueAccessor {
  /**
   * Tree data for the built-in popover. The component is data-driven (its own
   * combobox trigger and a single-select `ui-tree` in the popover) unless a
   * `<ui-popover-trigger>` or `<ui-popover-content>` (optionally wrapped in
   * {@link TreeSelectTriggerComponent} / {@link TreeSelectContentComponent}) is
   * projected. The mode follows the projection, never the data, so an empty
   * array (options still loading, a filter that matched nothing) renders a
   * closed combobox with its placeholder. With projected content you drive the
   * selection yourself via {@link select}.
   */
  nodes = input<TreeNode[]>([]);
  /** Override for the placeholder. Falls back to the locale's `selectPlaceholder`. */
  placeholder = input<string>();
  /**
   * Disables the built-in trigger. OR-ed with the forms-driven disabled flag
   * from {@link setDisabledState}, so a reactive-forms `disable()` still wins
   * when this is `false` — see {@link isDisabled}.
   */
  disabled = input(false);
  /** Extra classes merged onto the built-in combobox trigger button (data-driven mode only). */
  class = input('');
  /**
   * Selected node key for uncontrolled/standalone use. Any value other than
   * `undefined` (including `null`, which clears the selection) is pushed into
   * the internal state whenever it changes. It does not re-assert itself after
   * a user pick, so a static value will not block selection. Prefer
   * `ngModel`/`formControl` over this input — do not use both.
   */
  value = input<string | null | undefined>(undefined);
  /** Accessible name of the built-in trigger. Falls back to a `<label>` that points at it, else to the placeholder; ignored when {@link ariaLabelledby} is set. */
  readonly ariaLabel = input<string | undefined>(undefined);
  /** Id of the element that names the built-in trigger, such as a visible "Category" label. Wins over {@link ariaLabel}. */
  readonly ariaLabelledby = input<string | undefined>(undefined);
  /**
   * Id of the built-in trigger button, so a `<label for>` outside the component reaches it; an `id` on the host
   * does not. A label that points at the trigger names it in place of the placeholder.
   */
  readonly elementId = input<string | undefined>(undefined);

  /** Locale dictionary or registry key. Falls back to `UI_LOCALE_ID` when not set. */
  readonly locale = input<LocaleInput<CommonLocale>>();
  private readonly i18n = createLocaleBindings(this.locale, COMMON_LOCALES);
  protected readonly t = this.i18n.t;
  protected readonly dir = this.i18n.dir;

  /**
   * Emits the selected node keys after every pick. Selection is single, so the
   * array holds at most one key and is empty when the selection is cleared —
   * it is an array only to mirror `ui-tree`'s output. Emitted by both
   * {@link onSelectionChange} and {@link select}, each of which also closes the
   * popover. Not emitted for values arriving via {@link value} or
   * {@link writeValue}.
   */
  selectionChange = output<string[]>();

  customTrigger = contentChild(TreeSelectTriggerComponent);
  customContent = contentChild(TreeSelectContentComponent);
  private readonly projectedTrigger = contentChild(PopoverTriggerComponent);
  private readonly projectedContent = contentChild(PopoverContentComponent);

  internalValue = signal<string | null>(null);
  isOpen = signal(false);

  tree = viewChild(TreeComponent);
  /** Id of the built-in popup, unique per instance, for the trigger's `aria-controls`. */
  protected readonly popupId = `ui-tree-select-popup-${++nextPopupId}`;

  /** The popover in this component's view. Both modes open it; projected triggers and content reach it through POPOVER. */
  readonly popover = viewChild(PopoverComponent);

  readonly isDataDriven = computed(
    () => !this.projectedTrigger() && !this.projectedContent() && !this.customTrigger() && !this.customContent(),
  );

  private readonly triggerButton = viewChild<ElementRef<HTMLButtonElement>>('trigger');
  /** Whether a `<label>` outside this view points at the trigger, which a `combobox` takes its name from and its content cannot stand in for. */
  private readonly hasLabel = signal(false);

  protected readonly triggerLabel = computed(() => {
    if (this.ariaLabelledby()) return null;
    // An aria-label outranks a `<label for>`, so the placeholder names the trigger only while nothing else does.
    return this.ariaLabel() ?? (this.hasLabel() ? null : (this.placeholder() ?? this.t().selectPlaceholder));
  });

  selectedNode = computed(() => {
    const val = this.internalValue();
    if (typeof val !== 'string') return null;
    return this.findPath(this.nodes(), val)?.at(-1) ?? null;
  });

  /** Keys above the selected node. Equal while they are, however often {@link nodes} is rebuilt. */
  private readonly ancestorKeys = computed(
    () => {
      const val = this.internalValue();
      const path = typeof val === 'string' ? this.findPath(this.nodes(), val) : null;
      return path?.slice(0, -1).map((node) => node.key) ?? [];
    },
    { equal: (a, b) => a.length === b.length && a.every((key, i) => key === b[i]) },
  );

  triggerClasses = computed(() => cn(
    'flex w-full items-center justify-between rounded-md border border-input bg-background text-sm ring-offset-background placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50',
    this.class()
  ));

  isDisabled = computed(() => this.disabled() || this.formDisabled());

  private readonly formDisabled = signal(false);
  /** Whether the current value was chosen here; choosing that one again clears it. */
  private chosenHere = false;
  private onChange: (value: string | null) => void = () => {};
  private onTouched: () => void = () => {};

  constructor() {
    // A label is outside this component's view, so it is read after each render rather than tracked.
    afterEveryRender(() => this.hasLabel.set((this.triggerButton()?.nativeElement.labels?.length ?? 0) > 0));

    effect(() => {
      const isOpen = this.isOpen();
      const tree = this.tree();
      const val = this.internalValue();

      if (isOpen && tree) {
        setTimeout(() => {
          tree.focus(val);
        }, 50);
      }
    });

    // The tree keeps its own selection: left alone, a form write or reset keeps
    // the old node marked, and clicking that node would then clear the value.
    effect(() => {
      const val = this.internalValue();
      this.tree()?.selectedKeys.set(new Set(typeof val === 'string' ? [val] : []));
    });

    // Opens the selected node's ancestors while the panel is still closed, so the
    // popover places it at its real height; reading isOpen repeats it on every open.
    effect(() => {
      this.isOpen();
      this.internalValue();
      const ancestors = this.ancestorKeys();
      const tree = this.tree();
      if (!tree || ancestors.length === 0) return;
      // Untracked, or collapsing a branch by hand would re-run this and reopen it.
      untracked(() => tree.expandAll([...new Set([...tree.expandedKeys(), ...ancestors])]));
    });

    effect(() => {
      const val = this.value();
      if (val !== undefined) this.adopt(val);
    });
  }

  /**
   * Called by Angular forms, not by consumers. The control value is a node
   * `key` (a `string`), never the {@link TreeNode} object — the node is looked
   * up in {@link nodes} by key to render the trigger label, so a key with no
   * matching node shows the placeholder. Does not emit
   * {@link selectionChange}.
   */
  writeValue(value: string | null): void {
    this.adopt(value);
  }

  /** Called by Angular forms, not by consumers. The registered callback receives the node key, or `null` when cleared. */
  registerOnChange(fn: (value: string | null) => void): void {
    this.onChange = fn;
  }

  /**
   * Called by Angular forms, not by consumers. The control is marked touched
   * when the user leaves it: when the popover closes (dismissed or after a
   * pick), or when focus leaves the control while the popover is closed.
   */
  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }

  /**
   * Called by Angular forms, not by consumers. Only disables the built-in
   * trigger button (OR-ed with the {@link disabled} input); it does not close
   * an already-open popover, and it does not disable a projected custom
   * trigger.
   */
  setDisabledState(isDisabled: boolean): void {
    this.formDisabled.set(isDisabled);
  }

  /**
   * Template handler for the inner `ui-tree`'s selection output: passes the
   * first key to {@link select}. Choosing the current node again clears the
   * value if it was chosen here, and confirms it if it came from {@link value}
   * or a form. Call {@link select} instead from custom-content mode.
   */
  onSelectionChange(selection: string[]): void {
    // The tree toggles off a node it already marks, which it does for an outside value too.
    const confirmed = this.chosenHere ? null : this.internalValue();
    const next = selection[0] ?? confirmed;
    this.tree()?.selectedKeys.set(new Set(typeof next === 'string' ? [next] : []));
    this.select(next);
  }

  /**
   * Selects a node by key from projected custom content — inject
   * {@link TREE_SELECT} in your own trigger/content to reach it. Updates the
   * form control, emits {@link selectionChange} (`[value]`, or `[]` when
   * `null`), and closes the popover. Bypasses {@link disabled}: guard the call
   * yourself if the control may be disabled.
   */
  select(value: string | null): void {
    this.chosenHere = true;
    this.internalValue.set(value);
    this.onChange(value);
    this.selectionChange.emit(typeof value === 'string' ? [value] : []);
    this.closePopover();
  }

  /** Template handler for the popover's own open/close (trigger, outside click, Escape). */
  onOpenChange(open: boolean): void {
    if (open) {
      this.isOpen.set(true);
      return;
    }
    this.closePopover();
  }

  /**
   * Host `focusout` handler: blurring the closed control marks it touched.
   * While the popover is open focus moves into the panel, which is not
   * leaving — closing the popover marks the control touched instead.
   */
  onFocusOut(): void {
    if (this.isOpen()) return;
    this.onTouched();
  }

  /**
   * Takes a value from {@link value} or a form. The chosen value echoed back is
   * not a new one. The read is untracked: a consumer's effect calling
   * `setValue` must not come to depend on, and re-run on, the user's choice.
   */
  private adopt(value: string | null): void {
    if (value !== untracked(this.internalValue)) this.chosenHere = false;
    this.internalValue.set(value);
  }

  private closePopover(): void {
    this.isOpen.set(false);
    this.onTouched();
  }

  /** The nodes from a root down to the one with `key`, or `null` when there is none. */
  private findPath(nodes: TreeNode[], key: string): TreeNode[] | null {
    for (const node of nodes) {
      if (node.key === key) return [node];
      const below = node.children ? this.findPath(node.children, key) : null;
      if (below) return [node, ...below];
    }
    return null;
  }
}
