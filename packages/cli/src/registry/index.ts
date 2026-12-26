// Component Registry - Defines available components and their file mappings
// Actual component files are stored in packages/components/ui/

export const CATEGORIES = [
  'form',          // inputs, selects, checkboxes, sliders, pickers
  'navigation',    // buttons, tabs, menus, breadcrumb, pagination, sidebar
  'layout',        // card, separator, scroll-area, resizable, bento-grid
  'overlay',       // dialog, sheet, drawer, popover, tooltip, command
  'data-display',  // table, data-table, tree, virtual-scroll, empty
  'feedback',      // alert, toast, progress, skeleton, spinner, badge
  'charts',        // bar/pie/stacked/range/race/org charts
  'animation',     // text effects, particles, marquee, blur-fade, etc.
  'media',         // avatar, carousel, file-viewer, comparison-slider
  'editor',        // rich-text-editor, code-block, kanban, page-builder
  'utility',       // icon, label, kbd, dock, collapsible, accordion, stepper, timeline
  // block families — used only by type:'block' entries
  'auth',          // login, signup, forgot-password
  'dashboard',     // analytics dashboards
  'settings',      // settings/profile forms
  'marketing',     // landing, pricing, feature sections
] as const;

export type Category = (typeof CATEGORIES)[number];

export interface OptionalDependency {
  readonly name: string;
  readonly description: string;
}

/**
 * What `apply` does with an addon once it is installed.
 *
 * - `'directive'` — the addon is an attribute directive on the parent's tag:
 *   `apply` adds `selector` to the chosen `<ui-{parent}>` usages and the symbol
 *   to that component's `imports`.
 * - `'import'` — the addon is code the consumer calls or places themselves (a
 *   constant, a function, a component used under another tag), so no template
 *   edit is correct: `apply` installs it and prints the import line, and edits
 *   no template and no `imports` array.
 */
export type AddonAttachKind = 'directive' | 'import';

/**
 * How `apply` wires an addon into a consumer's `<ui-{parent}>` usage. The CLI
 * never reads or edits app code on `add` — only `apply` consumes this.
 */
export interface AddonAttach {
  /**
   * The import to insert, as `<Symbol> from <module>` where module is relative
   * to the consumer's component (e.g. `DataTableExport from './ui/data-table/addons/export'`).
   * The actual path is resolved by the CLI against the install location.
   */
  readonly import: string;
  /**
   * The attribute added to the base usage tag to activate the addon
   * (e.g. `dtExport` → `<ui-data-table dtExport>`). Unused for `kind: 'import'`,
   * where it conventionally repeats the imported symbol.
   */
  readonly selector: string;
  /**
   * See {@link AddonAttachKind}; absent means `'directive'`. Additive on
   * purpose: an older CLI ignores the field, and its validator still needs
   * `import` and `selector` on every addon, so an import-only addon keeps
   * both. A CLI that meets a kind it does not know refuses to wire that
   * addon instead of rejecting the registry. A kind is always a string: a
   * non-string kind fails the manifest validator from this CLI on.
   */
  readonly kind?: AddonAttachKind;
  /**
   * For `kind: 'import'`: how to use the imported symbol, shown by `apply`
   * after the import line (e.g. which `imports[]` it joins and where its tag
   * goes). Plain text; control characters are escaped before printing.
   * Unused for directive addons.
   */
  readonly snippet?: string;
}

export interface ComponentDefinition {
  readonly name: string;
  readonly files: readonly string[];
  readonly peerFiles?: readonly string[];
  readonly dependencies?: readonly string[];
  readonly optionalDependencies?: readonly OptionalDependency[];
  readonly npmDependencies?: readonly string[];
  readonly libFiles?: readonly string[];
  readonly shortcutDefinitions?: readonly {
    readonly exportName: string;
    readonly componentName: string;
    readonly sourceFile: string;
  }[];
  /** One-line, human-readable summary used by discovery tools (<= ~140 chars). */
  readonly description?: string;
  /** Single taxonomy bucket for grouping in `list`/`help`/MCP. */
  readonly category?: Category;
  /** Free-text search keywords (synonyms, use-cases). 3-6 per component. */
  readonly tags?: readonly string[];
  /**
   * 'component' (default), 'block' (a composed page that reuses components), or
   * 'addon' (an opt-in feature attached to a parent component — see `parent`).
   */
  readonly type?: 'component' | 'block' | 'addon';
  /**
   * For `type: 'addon'` entries: the parent component this addon attaches to
   * (e.g. `data-table`). Addons are keyed `parent/addon` in the registry and are
   * never auto-pulled by resolving the parent — they are opt-in.
   */
  readonly parent?: string;
  /**
   * For `type: 'addon'` entries: how the `apply` command wires the addon into a
   * consumer usage. Unused by `add` (which only installs files).
   */
  readonly attach?: AddonAttach;
  /**
   * For `type: 'addon'` entries: base files (ui-relative) that embody the
   * contract this addon needs (e.g. `data-table/data-table.host.ts`). `apply`
   * refuses to wire if the installed base lacks them — a capability check that
   * is robust to the dev EDITING the base (only the contract's presence matters,
   * not byte-for-byte version equality).
   */
  readonly requiresBaseFiles?: readonly string[];
  /**
   * For addon-capable base components: the addon keys available for it
   * (e.g. `['data-table/export', 'data-table/context-menu']`). Surfaced by
   * `add`'s multiselect and by discovery tools; resolving the base does NOT
   * install these.
   */
  readonly addons?: readonly string[];
  /**
   * For addon-capable bases: named addon bundles `add --preset <name>`
   * pre-selects. Keys are preset names; values are `parent/addon` keys that
   * MUST also appear in `addons`. `core` (an empty list) means "no addons,
   * don't ask". Optional and additive — CLIs that predate it ignore the key.
   */
  readonly presets?: Readonly<Record<string, readonly string[]>>;
  /**
   * Machine-readable breaking-change log surfaced by `get_install_plan` /
   * `update`, so a public-API break (a renamed selector/output, a hardened
   * input type) is announced before files are written instead of only showing
   * up as a downstream `tsc` error or, worse, a silent empty render.
   * `codemod: 'selector'` entries also drive the post-update stale-selector scan.
   */
  readonly breaking?: readonly BreakingChange[];
  /**
   * Files from a previous layout that the current `files`/`libFiles` set no
   * longer ships and that must be pruned when the component is (re)installed —
   * e.g. a type file relocated to `lib/` or a sub-component moved into `sub/`.
   * Without this, a reinstall writes the new layout but leaves the old files as
   * orphans, and a stale duplicate type clashes with its relocated copy
   * (report B7). Pruned on reinstall unless the local copy is user-modified.
   */
  readonly obsoleteFiles?: readonly string[];
  /**
   * Portable spec files (ui-relative, folder-prefixed like `files`) installed by
   * `add --include-tests`. Populated by sync-registry only for components listed
   * in `packages/components/portable-tests.json` — i.e. verified to run green
   * under both a plain vitest (jsdom) and a jest (jest-preset-angular) consumer
   * setup. Components without this field ship no tests, never broken ones.
   */
  readonly testFiles?: readonly string[];
  /**
   * Components whose SOURCE the spec files import beyond the runtime
   * `dependencies` closure (e.g. calendar's spec importing `../select`).
   * `add --include-tests` installs their source (not their specs) so the
   * shipped specs compile.
   */
  readonly testDependencies?: readonly string[];
}

export type BreakingKind = 'selector' | 'input' | 'output' | 'type' | 'removal';

export type BreakingCodemod =
  | 'selector'
  | 'input-rename'
  | 'output-rename'
  | 'input-merge'
  | 'input-drop'
  | 'identifier-rename'
  | 'rte-counter'
  | 'none';

export interface BreakingChange {
  /** The kind of public-API surface that changed. */
  readonly kind: BreakingKind;
  /** The old form (e.g. an old selector `[virtualItem]` or output name `error`). */
  readonly from: string;
  /** The new form, when it is a rename (e.g. `[uiVirtualItem]`, `loadError`). */
  readonly to?: string;
  /** One-line migration note shown to the consumer. */
  readonly note: string;
  /**
   * Which automated assist applies, if any. `update --fix` performs the
   * `*-rename`, `input-merge`, `input-drop` and `rte-counter` rewrites on the
   * consumer's own templates; `update` alone reports them.
   */
  readonly codemod?: BreakingCodemod;
  /**
   * The element this change is confined to, as its canonical `ui-` selector (`ui-rich-text-editor`;
   * the consumer's prefix is applied). Both the rewrite and the report of the consumer's own uses
   * stay on it; without one they cover every start tag. A rename confined to one element may leave
   * out `rename` and name the old and new in `from`/`to`.
   */
  readonly on?: string;
  /** `input-rename` / `output-rename` / `identifier-rename`: old name → new name. */
  readonly rename?: Readonly<Record<string, string>>;
  /** `input-merge`: the old inputs (keys) that become fields of one object bound to `into`. */
  readonly merge?: { readonly into: string; readonly keys: Readonly<Record<string, string>> };
  /** `input-drop`: inputs removed outright; the binding is deleted and the note printed. */
  readonly drop?: readonly string[];
  /**
   * Old names a directive keeps working on the same element: name → the directive attributes that do,
   * space separated. A use beside one is already migrated, so it is not reported.
   */
  readonly keptWith?: Readonly<Record<string, string>>;
  /** Addon key (`apply <suggestedAddon>`) that resolves this breaking change, if any. */
  readonly suggestedAddon?: string;
}

/**
 * Keys come from inference on the bare `T`; values are checked through the
 * intersection. With the constraint on `T` instead, TypeScript checked the
 * whole inferred literal against `Record<string, ComponentDefinition>`, and
 * past a certain size that check gave up SILENTLY and fell back to the
 * constraint -- `ComponentName` became `string`, every `as ComponentName`
 * read as unnecessary, and nothing failed to compile. `registry-meta.spec.ts`
 * guards the key type at the type level.
 */
function defineRegistry<T>(reg: T & { readonly [K in keyof T]: ComponentDefinition }): { readonly [K in keyof T]: ComponentDefinition } {
    return reg;
}

export const registry = defineRegistry({
  accordion: {
    name: 'accordion',
    category: 'utility',
    description: 'Vertically stacked, collapsible sections that expand one or more panels to reveal content.',
    tags: ['accordion', 'collapse', 'expand', 'disclosure', 'faq'],
    files: ['accordion/accordion.component.html', 'accordion/accordion.component.ts', 'accordion/index.ts', 'accordion/sub/accordion-content.component.html', 'accordion/sub/accordion-content.component.ts', 'accordion/sub/accordion-item.component.css', 'accordion/sub/accordion-item.component.html', 'accordion/sub/accordion-item.component.ts', 'accordion/sub/accordion-trigger.component.css', 'accordion/sub/accordion-trigger.component.html', 'accordion/sub/accordion-trigger.component.ts'],
    dependencies: ['skeleton'],
    testFiles: ['accordion/accordion.component.spec.ts'],
  },
  autocomplete: {
    name: 'autocomplete',
    category: 'form',
    description: 'Text input with a filtered suggestion dropdown and highlighted matches as you type.',
    tags: ['autocomplete', 'typeahead', 'suggestions', 'combobox', 'search'],
    files: ['autocomplete/autocomplete.component.css', 'autocomplete/autocomplete.component.html', 'autocomplete/autocomplete.component.ts', 'autocomplete/highlight.pipe.ts', 'autocomplete/index.ts'],
    libFiles: ['i18n/common.locales.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'ime.ts', 'pick-publisher.ts', 'top-layer.ts'],
    dependencies: ['badge', 'command', 'popover'],
    testFiles: ['autocomplete/autocomplete.component.spec.ts', 'autocomplete/autocomplete.coverage.spec.ts'],
  },
  alert: {
    name: 'alert',
    category: 'feedback',
    description: 'Inline callout banner for important messages with title, description, and variants.',
    tags: ['alert', 'banner', 'notice', 'callout', 'message'],
    files: ['alert/alert.component.html', 'alert/alert.component.ts', 'alert/index.ts', 'alert/sub/alert-description.component.html', 'alert/sub/alert-description.component.ts', 'alert/sub/alert-title.component.html', 'alert/sub/alert-title.component.ts'],
    testFiles: ['alert/alert.component.spec.ts'],
  },
  'alert-dialog': {
    name: 'alert-dialog',
    category: 'overlay',
    description: 'Modal dialog that interrupts the user to confirm or cancel a destructive action.',
    tags: ['alert-dialog', 'confirm', 'modal', 'confirmation', 'prompt'],
    files: ['alert-dialog/alert-dialog.component.ts', 'alert-dialog/index.ts', 'alert-dialog/sub/alert-dialog-action.component.css', 'alert-dialog/sub/alert-dialog-action.component.ts', 'alert-dialog/sub/alert-dialog-cancel.component.css', 'alert-dialog/sub/alert-dialog-cancel.component.ts', 'alert-dialog/sub/alert-dialog-content.component.css', 'alert-dialog/sub/alert-dialog-content.component.ts', 'alert-dialog/sub/alert-dialog-description.component.ts', 'alert-dialog/sub/alert-dialog-footer.component.ts', 'alert-dialog/sub/alert-dialog-header.component.ts', 'alert-dialog/sub/alert-dialog-title.component.ts', 'alert-dialog/sub/alert-dialog-trigger.component.ts'],
    libFiles: ['a11y.ts', 'i18n/common.locales.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'ime.ts', 'observers.ts', 'overlay-stack.service.ts'],
    testFiles: ['alert-dialog/alert-dialog.component.spec.ts'],
  },
  'aspect-ratio': {
    name: 'aspect-ratio',
    category: 'layout',
    description: 'Wrapper that constrains its content to a fixed width-to-height ratio (e.g. 16:9).',
    tags: ['aspect-ratio', 'ratio', 'responsive', 'media', 'layout'],
    files: ['aspect-ratio/aspect-ratio.component.html', 'aspect-ratio/aspect-ratio.component.ts', 'aspect-ratio/index.ts'],
    testFiles: ['aspect-ratio/aspect-ratio.component.spec.ts'],
  },
  avatar: {
    name: 'avatar',
    category: 'media',
    description: 'User profile image with automatic fallback to initials or a placeholder.',
    tags: ['avatar', 'profile', 'user', 'image', 'fallback'],
    files: ['avatar/avatar.component.css', 'avatar/avatar.component.html', 'avatar/avatar.component.ts', 'avatar/index.ts', 'avatar/sub/avatar-fallback.component.html', 'avatar/sub/avatar-fallback.component.ts', 'avatar/sub/avatar-image.component.html', 'avatar/sub/avatar-image.component.ts'],
    dependencies: ['skeleton', 'spinner'],
    testFiles: ['avatar/avatar.component.spec.ts'],
  },
  badge: {
    name: 'badge',
    category: 'feedback',
    description: 'Small label for statuses, counts, or tags with color variants.',
    tags: ['badge', 'tag', 'label', 'status', 'pill', 'chip'],
    files: ['badge/badge.component.css', 'badge/badge.component.html', 'badge/badge.component.ts', 'badge/index.ts'],
    dependencies: ['skeleton'],
    testFiles: ['badge/badge.component.spec.ts'],
  },
  breadcrumb: {
    name: 'breadcrumb',
    category: 'navigation',
    description: 'Hierarchy trail showing the current page location with links to ancestor pages.',
    tags: ['breadcrumb', 'navigation', 'trail', 'path', 'hierarchy'],
    files: ['breadcrumb/breadcrumb.component.ts', 'breadcrumb/breadcrumb.locales.ts', 'breadcrumb/index.ts', 'breadcrumb/sub/breadcrumb-ellipsis.component.css', 'breadcrumb/sub/breadcrumb-ellipsis.component.ts', 'breadcrumb/sub/breadcrumb-item.component.ts', 'breadcrumb/sub/breadcrumb-link.component.ts', 'breadcrumb/sub/breadcrumb-list.component.ts', 'breadcrumb/sub/breadcrumb-page.component.ts', 'breadcrumb/sub/breadcrumb-separator.component.ts'],
    libFiles: ['i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'observers.ts'],
    dependencies: ['skeleton'],
    testFiles: ['breadcrumb/breadcrumb.component.spec.ts'],
  },
  button: {
    name: 'button',
    category: 'navigation',
    description: 'Clickable button with variants (default, destructive, outline, ghost, link) and sizes.',
    tags: ['button', 'action', 'cta', 'submit', 'click'],
    files: ['button/button.component.css', 'button/button.component.html', 'button/button.component.ts', 'button/confirm-dialog.component.ts', 'button/confirm-dialog.locales.ts', 'button/confirm.directive.ts', 'button/index.ts'],
    libFiles: ['i18n/common.locales.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'theme-presets.ts'],
    dependencies: ['alert-dialog', 'ripple', 'skeleton', 'spinner'],
    testFiles: ['button/button.component.spec.ts', 'button/confirm.directive.spec.ts'],
  },
  'button-group': {
    name: 'button-group',
    category: 'navigation',
    description: 'Joins related buttons into a single segmented control with shared borders.',
    tags: ['button-group', 'buttons', 'segmented', 'toolbar', 'group'],
    files: ['button-group/button-group.component.html', 'button-group/button-group.component.ts', 'button-group/index.ts', 'button-group/sub/button-group-separator.component.ts', 'button-group/sub/button-group-text.component.ts'],
    testFiles: ['button-group/button-group.component.spec.ts']
  },
  calendar: {
    name: 'calendar',
    category: 'data-display',
    description: 'Month-grid date calendar for selecting single dates with localized weekdays.',
    tags: ['calendar', 'date', 'datepicker', 'schedule', 'month'],
    files: ['calendar/calendar.component.css', 'calendar/calendar.component.html', 'calendar/calendar.component.ts', 'calendar/calendar.utils.ts', 'calendar/index.ts'],
    libFiles: ['i18n/calendar.locales.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts'],
    dependencies: ['button', 'select'],
    testFiles: ['calendar/calendar.component.spec.ts', 'calendar/calendar.utils.spec.ts'],
  },
  card: {
    name: 'card',
    category: 'layout',
    description: 'Container with header, content, and footer slots for grouping related information.',
    tags: ['card', 'panel', 'container', 'surface', 'box'],
    files: ['card/card.component.css', 'card/card.component.ts', 'card/index.ts', 'card/sub/card-content.component.css', 'card/sub/card-content.component.ts', 'card/sub/card-description.component.ts', 'card/sub/card-footer.component.css', 'card/sub/card-footer.component.ts', 'card/sub/card-header.component.css', 'card/sub/card-header.component.ts', 'card/sub/card-title.component.ts'],
    dependencies: ['skeleton', 'spinner'],
    testFiles: ['card/card.component.spec.ts'],
  },
  carousel: {
    name: 'carousel',
    category: 'media',
    description: 'Sliding content slider with previous/next controls for cycling through items.',
    tags: ['carousel', 'slider', 'slideshow', 'gallery', 'swiper'],
    files: ['carousel/carousel.component.ts', 'carousel/carousel.locales.ts', 'carousel/index.ts', 'carousel/sub/carousel-content.component.ts', 'carousel/sub/carousel-item.component.ts', 'carousel/sub/carousel-next.component.ts', 'carousel/sub/carousel-previous.component.ts'],
    libFiles: ['a11y.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'observers.ts'],
    testFiles: ['carousel/carousel.component.spec.ts'],
  },
  checkbox: {
    name: 'checkbox',
    category: 'form',
    description: 'Toggleable checkbox input with checked, unchecked, and indeterminate states.',
    tags: ['checkbox', 'check', 'toggle', 'form', 'boolean'],
    files: ['checkbox/checkbox.component.css', 'checkbox/checkbox.component.html', 'checkbox/checkbox.component.ts', 'checkbox/index.ts'],
    dependencies: ['skeleton'],
    testFiles: ['checkbox/checkbox.component.spec.ts'],
  },
  collapsible: {
    name: 'collapsible',
    category: 'layout',
    description: 'Single region that toggles its content open and closed via a trigger.',
    tags: ['collapsible', 'collapse', 'expand', 'toggle', 'disclosure'],
    files: ['collapsible/collapsible.component.ts', 'collapsible/index.ts', 'collapsible/sub/collapsible-content.component.ts', 'collapsible/sub/collapsible-trigger.component.ts'],
    libFiles: ['a11y.ts', 'observers.ts'],
    testFiles: ['collapsible/collapsible.component.spec.ts'],
  },
  'color-picker': {
    name: 'color-picker',
    category: 'form',
    description: 'Interactive picker for choosing colors via swatches, sliders, and hex/rgb inputs.',
    tags: ['color-picker', 'color', 'swatch', 'hex', 'rgb', 'palette'],
    files: ['color-picker/color-picker.component.css', 'color-picker/color-picker.component.html', 'color-picker/color-picker.component.ts', 'color-picker/color-picker.locales.ts', 'color-picker/color-picker.utils.ts', 'color-picker/index.ts'],
    dependencies: ['eyedropper', 'icon', 'input', 'popover', 'tabs', 'tooltip'],
    testFiles: ['color-picker/color-picker.component.spec.ts'],
    libFiles: ['color-extract.ts', 'color.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'touch.ts'],
  },
  confetti: {
    name: 'confetti',
    category: 'animation',
    description: 'Directive that bursts celebratory confetti particles on a triggered event.',
    tags: ['confetti', 'celebration', 'particles', 'animation', 'effect'],
    files: ['confetti.directive.ts'],
    libFiles: ['media.ts', 'observers.ts'],
    testFiles: ['confetti.directive.spec.ts'],
  },
  command: {
    name: 'command',
    category: 'navigation',
    description: 'Searchable command palette with grouped, keyboard-navigable actions and a dialog mode.',
    tags: ['command', 'palette', 'cmdk', 'search', 'menu', 'spotlight'],
    files: ['command/command.component.ts', 'command/command.types.ts', 'command/command.utils.ts', 'command/index.ts', 'command/sub/command-dialog.component.ts', 'command/sub/command-empty.component.ts', 'command/sub/command-group.component.ts', 'command/sub/command-input.component.ts', 'command/sub/command-item.component.css', 'command/sub/command-item.component.ts', 'command/sub/command-list.component.ts', 'command/sub/command-separator.component.ts', 'command/sub/command-shortcut.component.ts'],
    dependencies: ['dialog'],
    testFiles: ['command/command.component.spec.ts', 'command/command.features.spec.ts'],
    libFiles: ['i18n/common.locales.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'ime.ts', 'shortcut-binding.service.ts'],
    shortcutDefinitions: [
      {
        exportName: 'COMMAND_DIALOG_SHORTCUT_DEFINITIONS',
        componentName: 'command-dialog',
        sourceFile: 'command/command.component.ts',
      },
    ],
  },
  'context-menu': {
    name: 'context-menu',
    category: 'navigation',
    description: 'Right-click (or long-press) menu with items, submenus, and keyboard shortcuts.',
    tags: ['context-menu', 'right-click', 'menu', 'dropdown', 'actions'],
    files: ['context-menu/context-menu-panel.utils.ts', 'context-menu/context-menu.component.ts', 'context-menu/index.ts', 'context-menu/sub/context-menu-content.component.ts', 'context-menu/sub/context-menu-item.component.ts', 'context-menu/sub/context-menu-label.component.ts', 'context-menu/sub/context-menu-separator.component.ts', 'context-menu/sub/context-menu-shortcut.component.ts', 'context-menu/sub/context-menu-sub-content.component.ts', 'context-menu/sub/context-menu-sub-trigger.component.ts', 'context-menu/sub/context-menu-sub.component.ts', 'context-menu/sub/context-menu-trigger.component.ts', 'context-menu/sub/context-menu-trigger.directive.ts'],
    libFiles: ['ime.ts', 'menu-activation.ts', 'menu-keys.ts', 'observers.ts', 'overlay-stack.service.ts', 'theme-presets.ts', 'touch.ts', 'typeahead.ts'],
    testFiles: ['context-menu/context-menu.component.spec.ts', 'context-menu/context-menu.coverage.spec.ts', 'context-menu/sub/context-menu-sub-content.component.spec.ts'],
    breaking: [
      { kind: 'type', from: 'data: signal<StoredSuggestion>', to: 'data: signal<unknown>', note: 'The context-menu `data` signal is now typed `unknown`; cast or narrow it at the read site (e.g. `$any(contextMenu.data())` or a type guard).', codemod: 'none' },
    ],
  },
  'date-picker': {
    name: 'date-picker',
    category: 'form',
    description: 'Popover date and date-range picker combining an input trigger with a calendar.',
    tags: ['date-picker', 'date', 'calendar', 'range', 'datepicker'],
    files: ['date-picker/date-picker.component.css', 'date-picker/date-picker.component.html', 'date-picker/date-picker.component.ts', 'date-picker/index.ts', 'date-picker/sub/date-range-picker.component.css', 'date-picker/sub/date-range-picker.component.html', 'date-picker/sub/date-range-picker.component.ts'],
    libFiles: ['i18n/calendar.locales.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'ime.ts', 'outside-click.ts', 'overlay-stack.service.ts', 'top-layer.ts'],
    dependencies: ['calendar'],
    testFiles: ['date-picker/date-picker.component.spec.ts', 'date-picker/date-picker.coverage.spec.ts'],
  },
  chat: {
    name: 'chat',
    category: 'editor',
    description: 'Chat interface with scrollable message list, avatars, and a composer input.',
    tags: ['chat', 'messages', 'conversation', 'messaging', 'thread'],
    files: ['chat/chat.component.html', 'chat/chat.component.ts', 'chat/chat.locales.ts', 'chat/index.ts', 'chat/sub/chat-input.component.ts', 'chat/sub/chat-list.component.ts'],
    libFiles: ['i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'ime.ts', 'observers.ts'],
    dependencies: ['avatar', 'button', 'scroll-area', 'textarea'],
    testFiles: ['chat/chat.component.spec.ts'],
    breaking: [
      { kind: 'type', from: 'ChatLocale', to: 'ChatLocale with jumpToLatest', note: 'ChatLocale has a new required field, jumpToLatest, the label of the button that returns a scrolled-up list to the newest message. Add it to a dictionary of your own.', codemod: 'none' },
    ],
  },
  'field-mapper': {
    name: 'field-mapper',
    category: 'form',
    description: 'Two lists side by side joined by lines: map import fields, schemas, or columns across two tables. Drag, tap-tap or keyboard.',
    tags: ['mapping', 'link', 'schema', 'columns', 'import', 'match'],
    files: ['field-mapper/field-mapper.component.css', 'field-mapper/field-mapper.component.html', 'field-mapper/field-mapper.component.ts', 'field-mapper/field-mapper.locales.ts', 'field-mapper/field-mapper.types.ts', 'field-mapper/field-mapper.utils.ts', 'field-mapper/index.ts', 'field-mapper/sub/field-mapper-item.directive.ts', 'field-mapper/sub/field-mapper-link-label.directive.ts'],
    obsoleteFiles: ['field-mapper/field-mapper-locales.ts'],
    libFiles: ['auto-scroll.ts', 'flip.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'media.ts', 'observers.ts'],
    dependencies: ['button', 'icon', 'input', 'native-select'],
    testFiles: ['field-mapper/field-mapper.component.spec.ts', 'field-mapper/field-mapper.utils.spec.ts'],
  },
  'streaming-text': {
    name: 'streaming-text',
    category: 'animation',
    description: 'Renders text that appears progressively, mimicking AI token streaming.',
    tags: ['streaming-text', 'stream', 'typewriter', 'ai', 'animation'],
    files: ['streaming-text/index.ts', 'streaming-text/streaming-text.component.html', 'streaming-text/streaming-text.component.ts'],
    libFiles: ['media.ts'],
    testFiles: ['streaming-text/streaming-text.component.spec.ts'],
  },
  sparkles: {
    name: 'sparkles',
    category: 'animation',
    description: 'Adds animated sparkle particles around content or a button for emphasis.',
    tags: ['sparkles', 'glitter', 'shine', 'particles', 'animation'],
    files: ['sparkles/index.ts', 'sparkles/sparkles.component.css', 'sparkles/sparkles.component.html', 'sparkles/sparkles.component.ts', 'sparkles/sub/sparkles-button.component.html', 'sparkles/sub/sparkles-button.component.ts'],
    dependencies: ['button'],
    testFiles: ['sparkles/sparkles.component.spec.ts'],
  },
  'code-block': {
    name: 'code-block',
    category: 'editor',
    description: 'Syntax-highlighted code display with a copy-to-clipboard button.',
    tags: ['code-block', 'code', 'syntax', 'highlight', 'snippet'],
    files: ['code-block/code-block.component.html', 'code-block/code-block.component.ts', 'code-block/code-block.locales.ts', 'code-block/index.ts'],
    libFiles: ['code-highlight.ts', 'code-scopes.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts'],
    dependencies: ['button'],
    testFiles: ['code-block/code-block.component.spec.ts'],
  },
  'text-reveal': {
    name: 'text-reveal',
    category: 'animation',
    description: 'Reveals text word by word as the user scrolls it into view.',
    tags: ['text-reveal', 'scroll', 'reveal', 'fade', 'animation'],
    files: ['text-reveal/index.ts', 'text-reveal/text-reveal.component.css', 'text-reveal/text-reveal.component.html', 'text-reveal/text-reveal.component.ts'],
    testFiles: ['text-reveal/text-reveal.component.spec.ts'],
  },
  'duration-input': {
    name: 'duration-input',
    category: 'form',
    description: 'A length of time edited one unit at a time; the value is seconds.',
    tags: ['duration-input', 'duration', 'time', 'segments', 'timer'],
    files: ['duration-input/duration-input.component.css', 'duration-input/duration-input.component.html', 'duration-input/duration-input.component.ts', 'duration-input/duration-input.format.ts', 'duration-input/duration-input.locales.ts', 'duration-input/index.ts'],
    libFiles: ['i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts'],
    testFiles: ['duration-input/duration-input.component.spec.ts', 'duration-input/duration-input.format.spec.ts'],
  },
  'currency-input': {
    name: 'currency-input',
    category: 'form',
    description: 'Money input that formats and parses for any locale and currency, including non-ASCII digits.',
    tags: ['currency-input', 'money', 'amount', 'price', 'intl'],
    files: ['currency-input/currency-input.component.css', 'currency-input/currency-input.component.html', 'currency-input/currency-input.component.ts', 'currency-input/currency-input.format.ts', 'currency-input/currency-input.locales.ts', 'currency-input/index.ts'],
    libFiles: ['i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'ime.ts', 'input-group.token.ts'],
    dependencies: ['input'],
    testFiles: ['currency-input/currency-input.component.spec.ts', 'currency-input/currency-input.format.spec.ts'],
  },
  'data-table': {
    name: 'data-table',
    category: 'data-display',
    description: 'Feature-rich table with sorting, filtering, pagination, and column tools.',
    tags: ['data-table', 'table', 'grid', 'datagrid', 'sorting', 'filter'],
    files: ['data-table/data-table-column-builder.ts', 'data-table/data-table.cell-content.ts', 'data-table/data-table.cell-flash.css', 'data-table/data-table.component.css', 'data-table/data-table.component.html', 'data-table/data-table.component.ts', 'data-table/data-table.host.ts', 'data-table/data-table.locales.ts', 'data-table/data-table.spreadsheet.ts', 'data-table/data-table.types.ts', 'data-table/data-table.utils.ts', 'data-table/index.ts', 'data-table/sub/data-table-cell-flash.directive.ts', 'data-table/sub/data-table-column-header.component.html', 'data-table/sub/data-table-column-header.component.ts', 'data-table/sub/data-table-date-filter.component.html', 'data-table/sub/data-table-date-filter.component.ts', 'data-table/sub/data-table-date-range-filter.component.html', 'data-table/sub/data-table-date-range-filter.component.ts', 'data-table/sub/data-table-date-utils.ts', 'data-table/sub/data-table-multiselect-filter.component.html', 'data-table/sub/data-table-multiselect-filter.component.ts', 'data-table/sub/data-table-pagination.component.html', 'data-table/sub/data-table-pagination.component.ts'],
    dependencies: ['badge', 'button', 'calendar', 'checkbox', 'command', 'component-outlet', 'date-picker', 'icon', 'input', 'pagination', 'popover', 'query-builder', 'select', 'skeleton', 'table'],
    testFiles: ['data-table/data-table-advanced-filter.spec.ts', 'data-table/data-table-ai.spec.ts', 'data-table/data-table-autofit.spec.ts', 'data-table/data-table-column-builder.spec.ts', 'data-table/data-table-editor-types.spec.ts', 'data-table/data-table-fill.spec.ts', 'data-table/data-table-grid-semantics.spec.ts', 'data-table/data-table-key-scope.spec.ts', 'data-table/data-table-paste.spec.ts', 'data-table/data-table-query.spec.ts', 'data-table/data-table-roving-focus.spec.ts', 'data-table/data-table-view-state.spec.ts', 'data-table/data-table-virtual-scroll.spec.ts', 'data-table/data-table.component.spec.ts', 'data-table/data-table.coverage.spec.ts', 'data-table/data-table.host.spec.ts', 'data-table/sub/data-table-column-header.component.spec.ts', 'data-table/sub/data-table-date-filter.component.spec.ts', 'data-table/sub/data-table-multiselect-filter.component.spec.ts', 'data-table/sub/data-table-pagination.component.spec.ts'],
    libFiles: ['addon-slots.ts', 'ai.ts', 'component-pool.service.ts', 'i18n/calendar.locales.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'ime.ts', 'media.ts', 'query.ts', 'shortcut-key.ts', 'theme-presets.ts', 'touch.ts'],
    addons: ['data-table/context-menu', 'data-table/export', 'data-table/pivot'],
    presets: {
      core: [],
      menus: ['data-table/context-menu'],
      reporting: ['data-table/export', 'data-table/pivot'],
      everything: ['data-table/context-menu', 'data-table/export', 'data-table/pivot'],
    },
    obsoleteFiles: ['data-table/sub/data-table-filter-builder.component.ts'],
    breaking: [
      { kind: 'input', from: '[rowActions] / [showRowActionsColumn] / [showRowActionsContextMenu] on <ui-data-table>', to: 'the uiDtContextMenu directive', note: 'Right-click / row-action menus moved to the opt-in context-menu addon. Run `npx @gilav21/shadcn-angular apply data-table/context-menu`, add `uiDtContextMenu` to the <ui-data-table> tag, and move [rowActions] onto it. [showRowActionsColumn] has no replacement — the dedicated actions column is gone, remove that binding.', on: 'ui-data-table', keptWith: { rowActions: 'uiDtContextMenu' }, codemod: 'none', suggestedAddon: 'data-table/context-menu' },
      { kind: 'selector', from: 'uiDataTableContextMenu', to: 'uiDtContextMenu [contextMenu]', note: 'The standalone data-table-context-menu directive was merged into the context-menu addon. Run `npx @gilav21/shadcn-angular apply data-table/context-menu`, then change `[uiDataTableContextMenu]="menu"` to `uiDtContextMenu [contextMenu]="menu"`; (rowContextMenu) and (headerContextMenu) keep their names. Import DataTableContextMenuDirective from the addon and delete data-table-context-menu.directive.ts.', on: 'ui-data-table', codemod: 'none', suggestedAddon: 'data-table/context-menu' },
      { kind: 'input', from: '[enableColumnMenu] on <ui-data-table>', to: 'the uiDtContextMenu directive', note: 'The per-column sort/pin/hide header menu moved to the context-menu addon. Add `uiDtContextMenu` and move [enableColumnMenu] onto it.', on: 'ui-data-table', keptWith: { enableColumnMenu: 'uiDtContextMenu' }, codemod: 'none', suggestedAddon: 'data-table/context-menu' },
      { kind: 'input', from: '[exportDataProvider] on <ui-data-table> + the exportToCsv()/exportToExcel() methods', to: 'the uiDtExport directive', note: 'CSV/Excel export moved to the opt-in export addon (isolating the xlsx dependency). Run `npx @gilav21/shadcn-angular apply data-table/export`, add `uiDtExport #exp="uiDtExport"` to the <ui-data-table> tag, move [exportDataProvider] onto it, and call exp.exportToCsv()/exp.exportToExcel() instead of the grid.', on: 'ui-data-table', keptWith: { exportDataProvider: 'uiDtExport' }, codemod: 'none', suggestedAddon: 'data-table/export' },
      { kind: 'removal', from: 'the getPivot() method + computePivot / PivotConfig / PivotResult exports on <ui-data-table>', to: 'the uiDtPivot directive', note: 'Pivot moved to the opt-in pivot addon. Run `npx @gilav21/shadcn-angular apply data-table/pivot`, add `uiDtPivot #pv="uiDtPivot"`, and call pv.getPivot(); import computePivot / Pivot* from the addon barrel instead of the data-table one.', codemod: 'none', suggestedAddon: 'data-table/pivot' },
      { kind: 'selector', from: 'ui-data-table-filter-builder', to: 'ui-query-builder', note: 'The advanced-filter builder is now the standalone query-builder component (installed with data-table): bind [fields] and [(query)] in place of [group], [columns] and (groupChange). <ui-data-table [enableAdvancedFilter]> needs no change.', codemod: 'none' },
      { kind: 'type', from: 'FilterGroup / FilterCondition / FilterRule / FilterOperator', to: 'QueryGroup / QueryCondition / QueryRule / QueryOperator from lib/query', note: 'A condition names a `field`, not a `column`. [(advancedFilter)], DataTableQuery, DataTableExportQuery and DataTableViewState hold a QueryGroup; applyViewState still applies a version-1 token, migrated. Server code that reads the query must also handle what the old shape never carried: a group may be negated (`not: true` inverts its result), and a condition may use between, in, notIn, isTrue, isFalse, containsAny or containsAll; ignoring either returns the wrong rows silently.', codemod: 'none' },
      { kind: 'removal', from: 'DataTableFilterBuilderComponent, FilterBuilderLabels, DEFAULT_FILTER_BUILDER_LABELS, matchesCondition, evaluateAdvancedFilter, filterBuilderColumns(), filterBuilderLabels()', to: 'QueryBuilderComponent, evaluateQuery / compileQuery and queryFields() (lib/query, ui/query-builder)', note: 'Evaluate a query with evaluateQuery(query, record, fields) or compileQuery; the table derives its fields from each column\'s filterType, else editType, else text.', codemod: 'none' },
      { kind: 'type', from: 'advanced-filter comparisons on a column with an editType', to: 'comparisons by the column\'s type', note: 'A column with editType number / date / checkbox / select (or a filterType) is now filtered by that type: numbers and days compare as numbers and days, a select compares option values exactly, a checkbox is isTrue / isFalse. A column with neither is a text column and no longer offers gt / lt / between: set filterType to number on a numeric column. A saved rule the builder marks invalid (an operator its column no longer offers, such as contains on a select or gt on an untyped column; a reversed range; a column that is gone) no longer filters and is not sent to a server until the user fixes it, and neither is a condition with no value (equals "").', codemod: 'none' },
      { kind: 'type', from: 'DataTableLocale.advancedFilter', to: 'DataTableLocale.advancedFilterButton / clearAdvancedFilter, and QUERY_BUILDER_LOCALES', note: 'The builder\'s words live in the query-builder locales; a custom data-table dictionary keeps only the two toolbar labels.', codemod: 'none' },
    ],
  },
  'data-table/context-menu': {
    name: 'data-table/context-menu',
    type: 'addon',
    parent: 'data-table',
    files: ['data-table/addons/context-menu/context-menu.directive.ts', 'data-table/addons/context-menu/context-menu.types.ts', 'data-table/addons/context-menu/index.ts'],
    libFiles: ['theme-presets.ts', 'touch.ts'],
    dependencies: ['context-menu', 'data-table'],
    testFiles: ['data-table/addons/context-menu/context-menu.directive.spec.ts', 'data-table/addons/context-menu/context-menu.table.spec.ts'],
    requiresBaseFiles: ['data-table/data-table.host.ts'],
    category: 'data-display',
    description: 'Opt-in context menus for the data-table: open your own menu on right-click or long-press, or use row actions and a column menu.',
    tags: ['context-menu', 'right-click', 'row-actions', 'column-menu', 'addon'],
    obsoleteFiles: ['data-table-context-menu.directive.ts', 'data-table-context-menu.directive.spec.ts'],
    attach: {
      import: "DataTableContextMenuDirective from './ui/data-table/addons/context-menu'",
      selector: 'uiDtContextMenu',
    },
  },
  'data-table/export': {
    name: 'data-table/export',
    type: 'addon',
    parent: 'data-table',
    files: ['data-table/addons/export/export.directive.ts', 'data-table/addons/export/export.locales.ts', 'data-table/addons/export/index.ts'],
    libFiles: ['i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'parsers/xlsx.ts'],
    dependencies: ['data-table'],
    testFiles: ['data-table/addons/export/export.directive.spec.ts'],
    requiresBaseFiles: ['data-table/data-table.host.ts'],
    category: 'data-display',
    description: 'Opt-in CSV/Excel export for the data-table (isolates the xlsx dependency from the base).',
    tags: ['export', 'csv', 'excel', 'xlsx', 'addon'],
    attach: {
      import: "DataTableExportDirective from './ui/data-table/addons/export'",
      selector: 'uiDtExport',
    },
  },
  'data-table/pivot': {
    name: 'data-table/pivot',
    type: 'addon',
    parent: 'data-table',
    files: ['data-table/addons/pivot/index.ts', 'data-table/addons/pivot/pivot.directive.ts', 'data-table/addons/pivot/pivot.utils.ts'],
    dependencies: ['data-table'],
    testFiles: ['data-table/addons/pivot/pivot.directive.spec.ts'],
    requiresBaseFiles: ['data-table/data-table.host.ts'],
    category: 'data-display',
    description: 'Opt-in pivot transform (rows x columns x values) for the data-table; exposes getPivot + the pure computePivot.',
    tags: ['pivot', 'aggregate', 'crosstab', 'addon'],
    attach: {
      import: "DataTablePivotDirective from './ui/data-table/addons/pivot'",
      selector: 'uiDtPivot',
    },
  },
  dialog: {
    name: 'dialog',
    category: 'overlay',
    description: 'Modal dialog overlay with header, content, and footer for focused tasks.',
    tags: ['dialog', 'modal', 'popup', 'overlay', 'window'],
    files: ['dialog/dialog.component.ts', 'dialog/index.ts', 'dialog/sub/dialog-content.component.css', 'dialog/sub/dialog-content.component.html', 'dialog/sub/dialog-content.component.ts', 'dialog/sub/dialog-description.component.ts', 'dialog/sub/dialog-footer.component.css', 'dialog/sub/dialog-footer.component.ts', 'dialog/sub/dialog-header.component.css', 'dialog/sub/dialog-header.component.ts', 'dialog/sub/dialog-title.component.ts', 'dialog/sub/dialog-trigger.component.ts'],
    libFiles: ['a11y.ts', 'i18n/common.locales.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'ime.ts', 'observers.ts', 'overlay-stack.service.ts'],
    testFiles: ['dialog/dialog.component.spec.ts'],
  },
  dock: {
    name: 'dock',
    category: 'navigation',
    description: 'macOS-style dock of icons that magnify on hover for quick app navigation.',
    tags: ['dock', 'launcher', 'taskbar', 'icons', 'navigation'],
    files: ['dock/dock.component.html', 'dock/dock.component.ts', 'dock/index.ts', 'dock/sub/dock-icon.component.html', 'dock/sub/dock-icon.component.ts', 'dock/sub/dock-item.component.html', 'dock/sub/dock-item.component.ts', 'dock/sub/dock-label.component.html', 'dock/sub/dock-label.component.ts'],
    libFiles: ['custom-mode.ts', 'media.ts', 'observers.ts'],
    testFiles: ['dock/dock.component.spec.ts', 'dock/sub/dock-icon.component.spec.ts', 'dock/sub/dock-item.component.spec.ts', 'dock/sub/dock-label.component.spec.ts'],
  },
  'tree-select': {
    name: 'tree-select',
    category: 'form',
    description: 'Dropdown select backed by a hierarchical tree for picking nested options.',
    tags: ['tree-select', 'tree', 'select', 'dropdown', 'hierarchy'],
    files: ['tree-select/index.ts', 'tree-select/sub/tree-select-content.component.ts', 'tree-select/sub/tree-select-trigger.component.ts', 'tree-select/tree-select.component.css', 'tree-select/tree-select.component.html', 'tree-select/tree-select.component.ts'],
    libFiles: ['i18n/common.locales.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts'],
    dependencies: ['popover', 'tree'],
    testFiles: ['tree-select/tree-select.component.spec.ts'],
  },
  'virtual-scroll': {
    name: 'virtual-scroll',
    category: 'data-display',
    description: 'Renders only visible rows of large lists for high-performance scrolling.',
    tags: ['virtual-scroll', 'virtualization', 'list', 'performance', 'windowing'],
    files: ['virtual-scroll/index.ts', 'virtual-scroll/virtual-scroll.axis.ts', 'virtual-scroll/virtual-scroll.component.css', 'virtual-scroll/virtual-scroll.component.html', 'virtual-scroll/virtual-scroll.component.ts'],
    testFiles: ['virtual-scroll/virtual-scroll.axes.spec.ts', 'virtual-scroll/virtual-scroll.component.spec.ts', 'virtual-scroll/virtual-scroll.runway.spec.ts'],
    breaking: [
      { kind: 'selector', from: 'virtualItem', to: 'uiVirtualItem', note: 'The item-template directive selector was renamed `[virtualItem]` -> `[uiVirtualItem]`. The old selector still works as a deprecated alias; rename `<ng-template virtualItem>` to `<ng-template uiVirtualItem>` in your templates.', codemod: 'selector' },
      { kind: 'type', from: 'items: T[]', to: 'items: T[] where T extends object', note: 'The `items` input is now generic over `T extends object`; any object row type binds unchanged. An `id: string | number` is optional and used for stable tracking when present.', codemod: 'none' },
    ],
  },
  'infinite-canvas': {
    name: 'infinite-canvas',
    category: 'layout',
    description: 'Infinite pannable, zoomable plane that renders only the items in view.',
    tags: ['infinite-canvas', 'canvas', 'pan', 'zoom', 'virtualization', 'diagram'],
    files: ['infinite-canvas/index.ts', 'infinite-canvas/infinite-canvas-item.directive.ts', 'infinite-canvas/infinite-canvas.component.css', 'infinite-canvas/infinite-canvas.component.html', 'infinite-canvas/infinite-canvas.component.ts', 'infinite-canvas/infinite-canvas.edge-renderer.ts', 'infinite-canvas/infinite-canvas.item-layer.ts', 'infinite-canvas/infinite-canvas.item-pool.ts', 'infinite-canvas/infinite-canvas.locales.ts', 'infinite-canvas/infinite-canvas.pointer.ts', 'infinite-canvas/infinite-canvas.spatial-hash.ts', 'infinite-canvas/infinite-canvas.transform.ts', 'infinite-canvas/infinite-canvas.types.ts'],
    libFiles: ['a11y.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'observers.ts'],
    addons: ['infinite-canvas/node-editor'],
  },
  'input-mask': {
    name: 'input-mask',
    category: 'form',
    description: 'Directive that formats input text against a pattern (phone, date, card numbers).',
    tags: ['input-mask', 'mask', 'format', 'pattern', 'input'],
    files: ['input-mask.directive.ts'],
    dependencies: ['input'],
  },
  drawer: {
    name: 'drawer',
    category: 'overlay',
    description: 'Bottom-anchored sliding panel with drag-to-dismiss, ideal for mobile.',
    tags: ['drawer', 'sheet', 'bottom-sheet', 'panel', 'slide'],
    files: ['drawer/drawer.component.ts', 'drawer/index.ts', 'drawer/sub/drawer-close.component.ts', 'drawer/sub/drawer-content.component.html', 'drawer/sub/drawer-content.component.ts', 'drawer/sub/drawer-description.component.ts', 'drawer/sub/drawer-footer.component.ts', 'drawer/sub/drawer-header.component.ts', 'drawer/sub/drawer-title.component.ts', 'drawer/sub/drawer-trigger.component.ts'],
    libFiles: ['a11y.ts', 'i18n/common.locales.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'ime.ts', 'observers.ts', 'overlay-stack.service.ts'],
    testFiles: ['drawer/drawer.component.spec.ts', 'drawer/drawer.coverage.spec.ts'],
  },
  'dropdown-menu': {
    name: 'dropdown-menu',
    category: 'navigation',
    description: 'Button-triggered menu of actions with labels, separators, and submenus.',
    tags: ['dropdown-menu', 'dropdown', 'menu', 'actions', 'overflow'],
    files: ['dropdown-menu/dropdown-menu.component.ts', 'dropdown-menu/index.ts', 'dropdown-menu/sub/dropdown-menu-content.component.ts', 'dropdown-menu/sub/dropdown-menu-item.component.css', 'dropdown-menu/sub/dropdown-menu-item.component.ts', 'dropdown-menu/sub/dropdown-menu-label.component.ts', 'dropdown-menu/sub/dropdown-menu-separator.component.ts', 'dropdown-menu/sub/dropdown-menu-sub-content.component.ts', 'dropdown-menu/sub/dropdown-menu-sub-trigger.component.ts', 'dropdown-menu/sub/dropdown-menu-sub.component.ts', 'dropdown-menu/sub/dropdown-menu-trigger.component.ts'],
    libFiles: ['a11y.ts', 'ime.ts', 'menu-activation.ts', 'menu-keys.ts', 'observers.ts', 'outside-click.ts', 'overlay-stack.service.ts', 'touch.ts', 'typeahead.ts'],
    testFiles: ['dropdown-menu/dropdown-menu.component.spec.ts'],
  },
  empty: {
    name: 'empty',
    category: 'data-display',
    description: 'Empty-state placeholder with media, title, description, and call-to-action.',
    tags: ['empty', 'empty-state', 'placeholder', 'no-data', 'blank'],
    files: ['empty/empty.component.ts', 'empty/index.ts', 'empty/sub/empty-content.component.ts', 'empty/sub/empty-description.component.ts', 'empty/sub/empty-header.component.ts', 'empty/sub/empty-media.component.ts', 'empty/sub/empty-title.component.ts'],
    testFiles: ['empty/empty.component.spec.ts'],
  },
  field: {
    name: 'field',
    category: 'form',
    description: 'Form field wrapper grouping label, control, description, and error messages.',
    tags: ['field', 'form-field', 'label', 'validation', 'fieldset'],
    files: ['field/field.component.ts', 'field/field.locales.ts', 'field/field.utils.ts', 'field/index.ts', 'field/sub/field-auto-errors.component.ts', 'field/sub/field-description.component.ts', 'field/sub/field-error.component.ts', 'field/sub/field-group.component.ts', 'field/sub/field-label.component.ts', 'field/sub/field-legend.component.ts', 'field/sub/field-separator.component.ts', 'field/sub/field-set.component.ts'],
    libFiles: ['i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts'],
    testFiles: ['field/field.component.spec.ts'],
    testDependencies: ['rich-text-editor'],
  },
  icon: {
    name: 'icon',
    category: 'utility',
    description: 'Renders named SVG icons from a configurable icon registry.',
    tags: ['icon', 'svg', 'glyph', 'symbol', 'pictogram'],
    files: ['icon/icon.component.css', 'icon/icon.component.html', 'icon/icon.component.ts', 'icon/icon.token.ts', 'icon/index.ts'],
    testFiles: ['icon/icon.component.spec.ts'],
  },

  'file-upload': {
    name: 'file-upload',
    category: 'form',
    description: 'Drag-and-drop file upload zone with previews and per-file progress.',
    tags: ['file-upload', 'upload', 'dropzone', 'files', 'attachment'],
    files: ['file-upload/file-upload.component.html', 'file-upload/file-upload.component.ts', 'file-upload/file-upload.locales.ts', 'file-upload/file-upload.types.ts', 'file-upload/file-upload.utils.ts', 'file-upload/index.ts'],
    libFiles: ['i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'touch.ts'],
    dependencies: ['button', 'progress'],
    testFiles: ['file-upload/file-upload.component.spec.ts', 'file-upload/file-upload.dom.spec.ts', 'file-upload/file-upload.features.spec.ts'],
  },
  'file-viewer': {
    name: 'file-viewer',
    category: 'media',
    description: 'In-browser viewer rendering PDF, DOCX, XLSX, images, and other documents.',
    tags: ['file-viewer', 'preview', 'pdf', 'document', 'docx', 'viewer'],
    files: ['file-viewer/file-viewer.component.css', 'file-viewer/file-viewer.component.html', 'file-viewer/file-viewer.component.ts', 'file-viewer/file-viewer.locales.ts', 'file-viewer/index.ts'],
    dependencies: ['spinner', 'toggle-group'],
    optionalDependencies: [
      { name: 'rich-text-view', description: 'Renders markdown files (pass it as markdownRenderer) with a Rendered / Text toggle' },
    ],
    testFiles: ['file-viewer/file-viewer.component.spec.ts', 'file-viewer/file-viewer.locales.spec.ts'],
    libFiles: ['custom-mode.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'parsers/byte-sink.ts', 'parsers/doc-enhanced-parser.ts', 'parsers/docx-parser.ts', 'parsers/file-type-detector.ts', 'parsers/image-validator.ts', 'parsers/inflate.ts', 'parsers/limits.ts', 'parsers/markup-safety.ts', 'parsers/ole2-reader.ts', 'parsers/pdf-parser.ts', 'parsers/pdf-pixel-perfect.ts', 'parsers/ppt-parser.ts', 'parsers/pptx-parser.ts', 'parsers/svg-sanitizer.ts', 'parsers/ttf-builder.ts', 'parsers/ttf-parser.ts', 'parsers/xlsx-reader.ts', 'parsers/zip-reader.ts'],
    breaking: [
      { kind: 'output', from: 'error', to: 'loadError', note: 'The `error` output was renamed `loadError`. Update `(error)=...` bindings to `(loadError)=...`.', on: 'ui-file-viewer', codemod: 'output-rename' },
    ],
  },
  'hover-card': {
    name: 'hover-card',
    category: 'overlay',
    description: 'Floating card that reveals rich preview content on hover or tap.',
    tags: ['hover-card', 'hover', 'preview', 'popover', 'tooltip'],
    files: ['hover-card/hover-card.component.ts', 'hover-card/index.ts', 'hover-card/sub/hover-card-content.component.css', 'hover-card/sub/hover-card-content.component.ts', 'hover-card/sub/hover-card-trigger.component.ts'],
    libFiles: ['a11y.ts', 'ime.ts', 'observers.ts', 'outside-click.ts', 'overlay-stack.service.ts', 'touch.ts'],
    testFiles: ['hover-card/hover-card.component.spec.ts'],
  },
  input: {
    name: 'input',
    category: 'form',
    description: 'Single-line text input with variants and add-on support for forms.',
    tags: ['input', 'text', 'field', 'textbox', 'form'],
    files: ['input/index.ts', 'input/input.component.css', 'input/input.component.html', 'input/input.component.ts', 'input/input.locales.ts'],
    libFiles: ['i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'input-group.token.ts'],
    dependencies: ['icon', 'skeleton', 'spinner'],
    testFiles: ['input/input.component.spec.ts'],
  },
  'input-group': {
    name: 'input-group',
    category: 'form',
    description: 'Combines an input with leading/trailing add-ons like icons, text, or buttons.',
    tags: ['input-group', 'input', 'addon', 'prefix', 'suffix'],
    files: ['input-group/index.ts', 'input-group/input-group.component.css', 'input-group/input-group.component.html', 'input-group/input-group.component.ts', 'input-group/sub/input-group-addon.component.css', 'input-group/sub/input-group-addon.component.html', 'input-group/sub/input-group-addon.component.ts', 'input-group/sub/input-group-input.component.css', 'input-group/sub/input-group-input.component.html', 'input-group/sub/input-group-input.component.ts', 'input-group/sub/input-group-text.component.html', 'input-group/sub/input-group-text.component.ts'],
    libFiles: ['input-group.token.ts'],
    testFiles: ['input-group/input-group.component.spec.ts'],
  },
  'input-otp': {
    name: 'input-otp',
    category: 'form',
    description: 'Segmented one-time-password input with individual slots and auto-advance.',
    tags: ['input-otp', 'otp', 'pin', 'code', '2fa', 'verification'],
    files: ['input-otp/index.ts', 'input-otp/input-otp.component.css', 'input-otp/input-otp.component.ts', 'input-otp/input-otp.locales.ts', 'input-otp/sub/input-otp-group.component.ts', 'input-otp/sub/input-otp-separator.component.ts', 'input-otp/sub/input-otp-slot.component.ts'],
    libFiles: ['i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts'],
    testFiles: ['input-otp/input-otp.component.spec.ts'],
  },
  kbd: {
    name: 'kbd',
    category: 'utility',
    description: 'Styled element for displaying keyboard keys and shortcut combinations.',
    tags: ['kbd', 'keyboard', 'shortcut', 'key', 'hotkey'],
    files: ['kbd/index.ts', 'kbd/kbd.component.html', 'kbd/kbd.component.ts'],
    testFiles: ['kbd/kbd.component.spec.ts'],
  },
  label: {
    name: 'label',
    category: 'utility',
    description: 'Accessible form label that associates with and activates its control.',
    tags: ['label', 'form', 'caption', 'text', 'accessibility'],
    files: ['label/index.ts', 'label/label.component.html', 'label/label.component.ts'],
    testFiles: ['label/label.component.spec.ts'],
  },
  menubar: {
    name: 'menubar',
    category: 'navigation',
    description: 'Desktop-style horizontal menu bar with dropdown menus and submenus.',
    tags: ['menubar', 'menu', 'toolbar', 'app-menu', 'navigation'],
    files: ['menubar/index.ts', 'menubar/menubar.component.css', 'menubar/menubar.component.ts', 'menubar/sub/menubar-content.component.ts', 'menubar/sub/menubar-item.component.css', 'menubar/sub/menubar-item.component.ts', 'menubar/sub/menubar-menu.component.ts', 'menubar/sub/menubar-separator.component.ts', 'menubar/sub/menubar-shortcut.component.ts', 'menubar/sub/menubar-sub-content.component.ts', 'menubar/sub/menubar-sub-trigger.component.css', 'menubar/sub/menubar-sub-trigger.component.ts', 'menubar/sub/menubar-sub.component.ts', 'menubar/sub/menubar-trigger.component.css', 'menubar/sub/menubar-trigger.component.ts'],
    libFiles: ['ime.ts', 'menu-activation.ts', 'menu-keys.ts', 'outside-click.ts', 'overlay-stack.service.ts', 'touch.ts', 'typeahead.ts'],
    testFiles: ['menubar/menubar.component.spec.ts'],
  },
  'native-select': {
    name: 'native-select',
    category: 'form',
    description: 'Styled wrapper around the native HTML select element for dropdown choices.',
    tags: ['native-select', 'select', 'dropdown', 'options', 'form'],
    files: ['native-select/index.ts', 'native-select/native-select.component.css', 'native-select/native-select.component.html', 'native-select/native-select.component.ts'],
    testFiles: ['native-select/native-select.component.spec.ts'],
  },
  'navigation-menu': {
    name: 'navigation-menu',
    category: 'navigation',
    description: 'Site navigation with dropdown panels of links and a sliding indicator.',
    tags: ['navigation-menu', 'navbar', 'menu', 'links', 'navigation'],
    files: ['navigation-menu/index.ts', 'navigation-menu/navigation-menu.component.html', 'navigation-menu/navigation-menu.component.ts', 'navigation-menu/navigation-menu.service.ts', 'navigation-menu/sub/navigation-menu-content.component.css', 'navigation-menu/sub/navigation-menu-content.component.ts', 'navigation-menu/sub/navigation-menu-indicator.component.ts', 'navigation-menu/sub/navigation-menu-item.component.ts', 'navigation-menu/sub/navigation-menu-link.component.css', 'navigation-menu/sub/navigation-menu-link.component.ts', 'navigation-menu/sub/navigation-menu-list.component.ts', 'navigation-menu/sub/navigation-menu-trigger.component.css', 'navigation-menu/sub/navigation-menu-trigger.component.ts'],
    libFiles: ['custom-mode.ts', 'ime.ts', 'outside-click.ts', 'overlay-stack.service.ts', 'touch.ts'],
    testFiles: ['navigation-menu/navigation-menu.component.spec.ts'],
  },
  'number-input': {
    name: 'number-input',
    category: 'form',
    description: 'Numeric input with stepper buttons, min/max, and locale-aware formatting.',
    tags: ['number-input', 'number', 'stepper', 'spinner', 'quantity'],
    files: ['number-input/index.ts', 'number-input/number-input.component.css', 'number-input/number-input.component.html', 'number-input/number-input.component.ts'],
    libFiles: ['i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'ime.ts', 'input-group.token.ts', 'numeric-step.ts'],
    dependencies: ['input'],
    testFiles: ['number-input/number-input.component.spec.ts'],
  },
  'number-ticker': {
    name: 'number-ticker',
    category: 'feedback',
    description: 'Animates a number counting up or down to its target value.',
    tags: ['number-ticker', 'counter', 'count-up', 'animation', 'stats'],
    files: ['number-ticker/index.ts', 'number-ticker/number-ticker.component.html', 'number-ticker/number-ticker.component.ts', 'number-ticker/sub/number-ticker-digit.component.html', 'number-ticker/sub/number-ticker-digit.component.ts'],
    libFiles: ['i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'media.ts'],
    testFiles: ['number-ticker/number-ticker.component.spec.ts'],
  },
  pagination: {
    name: 'pagination',
    category: 'navigation',
    description: 'Page navigation control with prev/next, numbered links, and ellipsis.',
    tags: ['pagination', 'pager', 'pages', 'navigation', 'paging'],
    files: ['pagination/index.ts', 'pagination/pagination.component.css', 'pagination/pagination.component.ts', 'pagination/pagination.locales.ts', 'pagination/sub/pagination-content.component.ts', 'pagination/sub/pagination-ellipsis.component.ts', 'pagination/sub/pagination-item.component.ts', 'pagination/sub/pagination-link.component.css', 'pagination/sub/pagination-link.component.ts', 'pagination/sub/pagination-next.component.css', 'pagination/sub/pagination-next.component.ts', 'pagination/sub/pagination-previous.component.css', 'pagination/sub/pagination-previous.component.ts'],
    libFiles: ['i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts'],
    testFiles: ['pagination/pagination.component.spec.ts'],
  },
  'phone-input': {
    name: 'phone-input',
    category: 'form',
    description: 'International phone number input with country selector and format masking.',
    tags: ['phone-input', 'phone', 'tel', 'country', 'mobile'],
    files: ['phone-input/index.ts', 'phone-input/phone-input-data.ts', 'phone-input/phone-input.component.html', 'phone-input/phone-input.component.ts', 'phone-input/phone-input.locales.ts'],
    libFiles: ['i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'input-group.token.ts'],
    dependencies: ['input', 'input-group', 'input-mask', 'popover'],
    testFiles: ['phone-input/phone-input.component.number.spec.ts', 'phone-input/phone-input.component.spec.ts', 'phone-input/phone-input.coverage.spec.ts'],
  },
  popover: {
    name: 'popover',
    category: 'overlay',
    description: 'Floating panel anchored to a trigger for showing rich, non-modal content.',
    tags: ['popover', 'popup', 'floating', 'overlay', 'flyout'],
    files: ['popover/index.ts', 'popover/popover.component.ts', 'popover/sub/popover-close.component.ts', 'popover/sub/popover-content.component.css', 'popover/sub/popover-content.component.ts', 'popover/sub/popover-trigger.component.ts'],
    libFiles: ['a11y.ts', 'ime.ts', 'observers.ts', 'outside-click.ts', 'overlay-stack.service.ts', 'theme-presets.ts'],
    testFiles: ['popover/popover.component.spec.ts', 'popover/popover.coverage.spec.ts'],
    testDependencies: ['dialog'],
  },
  progress: {
    name: 'progress',
    category: 'feedback',
    description: 'Horizontal progress bar that visualizes completion from 0 to 100 percent.',
    tags: ['progress', 'progressbar', 'loading', 'percentage', 'meter'],
    files: ['progress/index.ts', 'progress/progress.component.html', 'progress/progress.component.ts'],
    libFiles: ['i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts'],
    testFiles: ['progress/progress.component.spec.ts'],
  },
  'radio-group': {
    name: 'radio-group',
    category: 'form',
    description: 'Set of radio buttons for selecting exactly one option from a list.',
    tags: ['radio-group', 'radio', 'options', 'choice', 'form'],
    files: ['radio-group/index.ts', 'radio-group/radio-group.component.html', 'radio-group/radio-group.component.ts', 'radio-group/sub/radio-group-item.component.css', 'radio-group/sub/radio-group-item.component.html', 'radio-group/sub/radio-group-item.component.ts'],
    libFiles: ['pick-publisher.ts'],
    testFiles: ['radio-group/radio-group.component.spec.ts', 'radio-group/radio-group.coverage.spec.ts'],
  },
  rating: {
    name: 'rating',
    category: 'form',
    description: 'Star rating input for capturing or displaying a score with half-step support.',
    tags: ['rating', 'stars', 'review', 'score', 'feedback'],
    files: ['rating/index.ts', 'rating/rating.component.html', 'rating/rating.component.ts', 'rating/rating.locales.ts'],
    libFiles: ['i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'numeric-step.ts', 'touch.ts'],
    testFiles: ['rating/rating.component.spec.ts'],
  },
  resizable: {
    name: 'resizable',
    category: 'layout',
    description: 'Split panes the user can resize by dragging handles, with touch support.',
    tags: ['resizable', 'split', 'panes', 'panels', 'drag'],
    files: ['resizable/index.ts', 'resizable/resizable.component.html', 'resizable/resizable.component.ts', 'resizable/resizable.locales.ts', 'resizable/sub/resizable-handle.component.ts', 'resizable/sub/resizable-panel.component.ts'],
    libFiles: ['i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'observers.ts', 'touch.ts'],
    testFiles: ['resizable/resizable.component.spec.ts'],
  },
  'scroll-area': {
    name: 'scroll-area',
    category: 'layout',
    description: 'Scrollable container with custom, cross-browser styled scrollbars.',
    tags: ['scroll-area', 'scroll', 'scrollbar', 'overflow', 'container'],
    files: ['scroll-area/index.ts', 'scroll-area/scroll-area.component.html', 'scroll-area/scroll-area.component.ts'],
    libFiles: ['touch.ts'],
    testFiles: ['scroll-area/scroll-area.component.spec.ts'],
  },
  select: {
    name: 'select',
    category: 'form',
    description: 'Custom dropdown select with grouped, searchable, keyboard-navigable options.',
    tags: ['select', 'dropdown', 'combobox', 'picker', 'options'],
    files: ['select/index.ts', 'select/select.component.css', 'select/select.component.ts', 'select/sub/select-content.component.ts', 'select/sub/select-group.component.ts', 'select/sub/select-item.component.css', 'select/sub/select-item.component.ts', 'select/sub/select-label.component.ts', 'select/sub/select-separator.component.ts', 'select/sub/select-trigger.component.css', 'select/sub/select-trigger.component.ts', 'select/sub/select-value.component.ts'],
    libFiles: ['i18n/common.locales.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'ime.ts', 'outside-click.ts', 'overlay-stack.service.ts', 'pick-publisher.ts', 'typeahead.ts'],
    dependencies: ['skeleton', 'spinner'],
    testFiles: ['select/select.component.spec.ts', 'select/select.coverage.spec.ts'],
  },
  separator: {
    name: 'separator',
    category: 'layout',
    description: 'Thin horizontal or vertical divider line for visually separating content.',
    tags: ['separator', 'divider', 'rule', 'hr', 'line'],
    files: ['separator/index.ts', 'separator/separator.component.ts'],
    testFiles: ['separator/separator.component.spec.ts'],
  },
  sheet: {
    name: 'sheet',
    category: 'overlay',
    description: 'Panel that slides in from a screen edge for secondary content or forms.',
    tags: ['sheet', 'panel', 'slide-over', 'drawer', 'side-panel'],
    files: ['sheet/index.ts', 'sheet/sheet.component.ts', 'sheet/sub/sheet-close.component.ts', 'sheet/sub/sheet-content.component.css', 'sheet/sub/sheet-content.component.ts', 'sheet/sub/sheet-description.component.ts', 'sheet/sub/sheet-footer.component.ts', 'sheet/sub/sheet-header.component.ts', 'sheet/sub/sheet-title.component.ts', 'sheet/sub/sheet-trigger.component.ts'],
    libFiles: ['a11y.ts', 'i18n/common.locales.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'ime.ts', 'observers.ts', 'overlay-stack.service.ts'],
    testFiles: ['sheet/sheet.component.spec.ts'],
    breaking: [
      { kind: 'type', from: 'SheetComponent.openChange output', to: 'the change event of the open model', note: 'open is now a model, so [(open)] works. openChange fires whenever the sheet changes open itself, and no longer for hide() on a sheet that is already closed.', codemod: 'none' },
    ],
  },
  sidebar: {
    name: 'sidebar',
    category: 'navigation',
    description: 'Collapsible app sidebar with grouped menu items, header, and footer.',
    tags: ['sidebar', 'navigation', 'drawer', 'side-nav', 'menu'],
    files: ['sidebar/index.ts', 'sidebar/sidebar.component.ts', 'sidebar/sidebar.locales.ts', 'sidebar/sidebar.service.ts', 'sidebar/sub/sidebar-content.component.ts', 'sidebar/sub/sidebar-footer.component.ts', 'sidebar/sub/sidebar-group-content.component.ts', 'sidebar/sub/sidebar-group-label.component.ts', 'sidebar/sub/sidebar-group.component.ts', 'sidebar/sub/sidebar-header.component.ts', 'sidebar/sub/sidebar-inset.component.ts', 'sidebar/sub/sidebar-menu-action.component.css', 'sidebar/sub/sidebar-menu-action.component.ts', 'sidebar/sub/sidebar-menu-badge.component.ts', 'sidebar/sub/sidebar-menu-button.component.ts', 'sidebar/sub/sidebar-menu-item.component.ts', 'sidebar/sub/sidebar-menu-link.component.ts', 'sidebar/sub/sidebar-menu-skeleton.component.ts', 'sidebar/sub/sidebar-menu-sub-button.component.ts', 'sidebar/sub/sidebar-menu-sub-item.component.ts', 'sidebar/sub/sidebar-menu-sub-trigger.component.ts', 'sidebar/sub/sidebar-menu-sub.component.ts', 'sidebar/sub/sidebar-menu.component.ts', 'sidebar/sub/sidebar-provider.component.ts', 'sidebar/sub/sidebar-rail.component.ts', 'sidebar/sub/sidebar-separator.component.ts', 'sidebar/sub/sidebar-trigger.component.ts'],
    libFiles: ['i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts'],
    dependencies: ['scroll-area', 'skeleton', 'tooltip'],
    testFiles: ['sidebar/sidebar.component.spec.ts'],
  },
  skeleton: {
    name: 'skeleton',
    category: 'feedback',
    description: 'Animated placeholder block shown while content is loading.',
    tags: ['skeleton', 'loading', 'placeholder', 'shimmer', 'loader'],
    files: ['skeleton/index.ts', 'skeleton/skeleton.component.css', 'skeleton/skeleton.component.ts'],
    testFiles: ['skeleton/skeleton.component.spec.ts'],
  },
  slider: {
    name: 'slider',
    category: 'form',
    description: 'Draggable slider for selecting a value or range from a numeric scale.',
    tags: ['slider', 'range', 'track', 'thumb', 'input'],
    files: ['slider/index.ts', 'slider/slider.component.css', 'slider/slider.component.html', 'slider/slider.component.ts'],
    libFiles: ['i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'numeric-step.ts', 'touch.ts'],
    testFiles: ['slider/slider.component.spec.ts'],
  },
  spinner: {
    name: 'spinner',
    category: 'feedback',
    description: 'Animated loading spinner, available inline or as a full-page overlay.',
    tags: ['spinner', 'loader', 'loading', 'busy', 'progress'],
    files: ['spinner/index.ts', 'spinner/spinner.component.html', 'spinner/spinner.component.ts', 'spinner/spinner.locales.ts', 'spinner/sub/page-spinner.component.html', 'spinner/sub/page-spinner.component.ts'],
    libFiles: ['i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'observers.ts'],
    testFiles: ['spinner/spinner.component.spec.ts'],
  },
  stepper: {
    name: 'stepper',
    category: 'navigation',
    description: 'Multi-step progress indicator for wizards and sequential flows.',
    tags: ['stepper', 'steps', 'wizard', 'progress', 'multi-step'],
    files: ['stepper/index.ts', 'stepper/stepper.component.html', 'stepper/stepper.component.ts', 'stepper/stepper.utils.ts', 'stepper/sub/stepper-content.component.ts', 'stepper/sub/stepper-description.component.ts', 'stepper/sub/stepper-item.component.ts', 'stepper/sub/stepper-separator.component.ts', 'stepper/sub/stepper-title.component.ts', 'stepper/sub/stepper-trigger.component.ts'],
    testFiles: ['stepper/stepper.component.spec.ts', 'stepper/stepper.coverage.spec.ts', 'stepper/stepper.guard.spec.ts'],
  },
  switch: {
    name: 'switch',
    category: 'form',
    description: 'On/off toggle switch for binary settings, an alternative to a checkbox.',
    tags: ['switch', 'toggle', 'on-off', 'boolean', 'setting'],
    files: ['switch/index.ts', 'switch/switch.component.css', 'switch/switch.component.html', 'switch/switch.component.ts'],
    dependencies: ['skeleton'],
    testFiles: ['switch/switch.component.spec.ts'],
  },
  table: {
    name: 'table',
    category: 'data-display',
    description: 'Composable styled table primitives: header, body, row, cell, and caption.',
    tags: ['table', 'grid', 'rows', 'columns', 'data'],
    files: ['table/index.ts', 'table/sub/table-body.component.ts', 'table/sub/table-caption.component.ts', 'table/sub/table-cell.component.css', 'table/sub/table-cell.component.ts', 'table/sub/table-footer.component.ts', 'table/sub/table-head.component.css', 'table/sub/table-head.component.ts', 'table/sub/table-header-directive.ts', 'table/sub/table-header.component.ts', 'table/sub/table-row.component.ts', 'table/table.component.ts'],
    dependencies: ['skeleton'],
    testFiles: ['table/table.component.spec.ts'],
  },
  tabs: {
    name: 'tabs',
    category: 'navigation',
    description: 'Tabbed interface that switches between panels via a list of triggers.',
    tags: ['tabs', 'tab', 'panels', 'navigation', 'segmented'],
    files: ['tabs/index.ts', 'tabs/sub/tabs-content.component.ts', 'tabs/sub/tabs-list.component.ts', 'tabs/sub/tabs-trigger.component.css', 'tabs/sub/tabs-trigger.component.ts', 'tabs/tabs.component.css', 'tabs/tabs.component.ts'],
    dependencies: ['skeleton'],
    testFiles: ['tabs/tabs-simple.component.spec.ts', 'tabs/tabs.component.spec.ts'],
    breaking: [
      { kind: 'type', from: 'TabsComponent.activeTab (a writable signal of string)', to: 'a read-only signal of string | undefined', note: 'activeTab can no longer be set; call selectTab(value). It is undefined while no tab is selected.', codemod: 'none' },
    ],
  },
  textarea: {
    name: 'textarea',
    category: 'form',
    description: 'Multi-line text input for longer free-form content, with add-on support.',
    tags: ['textarea', 'text', 'multiline', 'input', 'form'],
    files: ['textarea/index.ts', 'textarea/textarea.component.css', 'textarea/textarea.component.html', 'textarea/textarea.component.ts'],
    libFiles: ['input-group.token.ts'],
    dependencies: ['skeleton'],
    testFiles: ['textarea/textarea.component.spec.ts'],
  },
  timeline: {
    name: 'timeline',
    category: 'data-display',
    description: 'Vertical timeline of events with dots, connectors, titles, and timestamps.',
    tags: ['timeline', 'history', 'events', 'activity', 'feed'],
    files: ['timeline/index.ts', 'timeline/sub/timeline-connector.component.css', 'timeline/sub/timeline-connector.component.ts', 'timeline/sub/timeline-content.component.ts', 'timeline/sub/timeline-description.component.ts', 'timeline/sub/timeline-dot.component.ts', 'timeline/sub/timeline-header.component.ts', 'timeline/sub/timeline-item.component.css', 'timeline/sub/timeline-item.component.ts', 'timeline/sub/timeline-time.component.ts', 'timeline/sub/timeline-title.component.ts', 'timeline/timeline.component.css', 'timeline/timeline.component.ts'],
    libFiles: ['custom-mode.ts'],
    testFiles: ['timeline/timeline.component.spec.ts'],
    breaking: [
      { kind: 'removal', from: 'TimelineItemComponent.dotClasses', to: 'ui-timeline-dot', note: 'Simple mode renders ui-timeline-dot, so dotClasses is gone. Style the dot through the parts in custom mode.', codemod: 'none' },
    ],
  },
  toast: {
    name: 'toast',
    category: 'feedback',
    description: 'Transient notification messages that stack and auto-dismiss from a corner.',
    tags: ['toast', 'notification', 'snackbar', 'alert', 'message'],
    files: ['toast/index.ts', 'toast/sub/toaster.component.html', 'toast/sub/toaster.component.ts', 'toast/toast.component.html', 'toast/toast.component.ts'],
    libFiles: ['i18n/common.locales.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts'],
    testFiles: ['toast/toast.component.spec.ts', 'toast/toast.features.spec.ts'],
  },
  toggle: {
    name: 'toggle',
    category: 'form',
    description: 'Two-state toggle button that can be pressed on or off.',
    tags: ['toggle', 'button', 'press', 'on-off', 'switch'],
    files: ['toggle/index.ts', 'toggle/toggle.component.css', 'toggle/toggle.component.html', 'toggle/toggle.component.ts'],
    testFiles: ['toggle/toggle.component.spec.ts'],
  },
  'toggle-group': {
    name: 'toggle-group',
    category: 'form',
    description: 'Group of toggle buttons supporting single or multiple selection.',
    tags: ['toggle-group', 'toggle', 'segmented', 'buttons', 'selection'],
    files: ['toggle-group/index.ts', 'toggle-group/sub/toggle-group-item.component.css', 'toggle-group/sub/toggle-group-item.component.html', 'toggle-group/sub/toggle-group-item.component.ts', 'toggle-group/toggle-group.component.html', 'toggle-group/toggle-group.component.ts'],
    libFiles: ['pick-publisher.ts'],
    testFiles: ['toggle-group/toggle-group.component.spec.ts']
  },
  tooltip: {
    name: 'tooltip',
    category: 'overlay',
    description: 'Small floating label that explains an element on hover or focus.',
    tags: ['tooltip', 'hint', 'popup', 'hover', 'label'],
    files: ['tooltip/index.ts', 'tooltip/sub/tooltip-content.component.html', 'tooltip/sub/tooltip-content.component.ts', 'tooltip/sub/tooltip-trigger.component.ts', 'tooltip/sub/tooltip.directive.ts', 'tooltip/tooltip.component.ts'],
    libFiles: ['a11y.ts', 'ime.ts', 'observers.ts', 'overlay-stack.service.ts', 'theme-presets.ts', 'touch.ts'],
    testFiles: ['tooltip/sub/tooltip-trigger.component.spec.ts', 'tooltip/sub/tooltip.directive.spec.ts', 'tooltip/tooltip.component.spec.ts'],
  },
  tree: {
    name: 'tree',
    category: 'data-display',
    description: 'Hierarchical tree view with expandable nodes, icons, and labels.',
    tags: ['tree', 'treeview', 'hierarchy', 'nested', 'explorer'],
    files: ['tree/index.ts', 'tree/sub/tree-icon.component.html', 'tree/sub/tree-icon.component.ts', 'tree/sub/tree-item.component.html', 'tree/sub/tree-item.component.ts', 'tree/sub/tree-label.component.html', 'tree/sub/tree-label.component.ts', 'tree/sub/tree-node-content.directive.ts', 'tree/tree.component.html', 'tree/tree.component.ts'],
    testFiles: ['tree/tree.component.spec.ts'],
    optionalDependencies: [
      { name: 'context-menu', description: 'Enables right-click context menus on tree nodes' },
    ],
  },
  'speed-dial': {
    name: 'speed-dial',
    category: 'navigation',
    description: 'Floating action button that fans out into a menu of quick actions.',
    tags: ['speed-dial', 'fab', 'floating-action', 'menu', 'actions'],
    files: ['speed-dial/index.ts', 'speed-dial/speed-dial.component.ts', 'speed-dial/speed-dial.locales.ts', 'speed-dial/sub/speed-dial-context-trigger.component.ts', 'speed-dial/sub/speed-dial-context-trigger.directive.ts', 'speed-dial/sub/speed-dial-item.component.ts', 'speed-dial/sub/speed-dial-mask.component.ts', 'speed-dial/sub/speed-dial-menu.component.ts', 'speed-dial/sub/speed-dial-trigger.component.ts'],
    libFiles: ['a11y.ts', 'i18n/common.locales.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'observers.ts', 'outside-click.ts'],
    testFiles: ['speed-dial/speed-dial.component.spec.ts', 'speed-dial/speed-dial.coverage.spec.ts']
  },
  'chip-list': {
    name: 'chip-list',
    category: 'form',
    description: 'Input that collects multiple values as removable chips or tags.',
    tags: ['chip-list', 'chips', 'tags', 'tokens', 'multi-input'],
    files: ['chip-list/chip-list.component.css', 'chip-list/chip-list.component.html', 'chip-list/chip-list.component.ts', 'chip-list/chip-list.locales.ts', 'chip-list/index.ts'],
    libFiles: ['color.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'ime.ts', 'input-group.token.ts'],
    dependencies: ['badge', 'input'],
    testFiles: ['chip-list/chip-list.component.spec.ts'],
  },
  'emoji-picker': {
    name: 'emoji-picker',
    category: 'utility',
    description: 'Searchable emoji selector with categories and a popover trigger.',
    tags: ['emoji-picker', 'emoji', 'picker', 'reactions', 'smileys'],
    files: ['emoji-picker/emoji-data.ts', 'emoji-picker/emoji-picker.component.ts', 'emoji-picker/index.ts', 'emoji-picker/sub/emoji-picker-content.component.ts', 'emoji-picker/sub/emoji-picker-trigger.component.ts'],
    libFiles: ['a11y.ts', 'ime.ts', 'observers.ts', 'outside-click.ts', 'overlay-stack.service.ts', 'top-layer.ts'],
    dependencies: ['input', 'input-group', 'scroll-area', 'tooltip'],
    testFiles: ['emoji-picker/emoji-picker.component.spec.ts'],
  },
  'rich-text-editor': {
    name: 'rich-text-editor',
    category: 'editor',
    description: 'WYSIWYG editor with toolbar, formatting, mentions, images, and markdown.',
    tags: ['rich-text-editor', 'wysiwyg', 'editor', 'text', 'formatting'],
    addons: ['rich-text-editor/actions', 'rich-text-editor/emoji', 'rich-text-editor/slash-commands', 'rich-text-editor/history', 'rich-text-editor/colors', 'rich-text-editor/typography', 'rich-text-editor/links', 'rich-text-editor/tables', 'rich-text-editor/images', 'rich-text-editor/mentions', 'rich-text-editor/file-import', 'rich-text-editor/ai', 'rich-text-editor/outline', 'rich-text-editor/full'],
    presets: {
      core: [],
      writing: ['rich-text-editor/slash-commands', 'rich-text-editor/links', 'rich-text-editor/history', 'rich-text-editor/outline'],
      media: ['rich-text-editor/images', 'rich-text-editor/tables', 'rich-text-editor/file-import'],
      styling: ['rich-text-editor/colors', 'rich-text-editor/typography', 'rich-text-editor/emoji'],
      everything: [
        'rich-text-editor/actions', 'rich-text-editor/ai', 'rich-text-editor/colors', 'rich-text-editor/emoji',
        'rich-text-editor/file-import', 'rich-text-editor/history', 'rich-text-editor/images', 'rich-text-editor/links',
        'rich-text-editor/mentions', 'rich-text-editor/outline', 'rich-text-editor/slash-commands',
        'rich-text-editor/tables', 'rich-text-editor/typography', 'rich-text-editor/full',
      ],
    },
    files: ['rich-text-editor/index.ts', 'rich-text-editor/rich-text-allow.directive.ts', 'rich-text-editor/rich-text-command-registry.service.ts', 'rich-text-editor/rich-text-editor.api.ts', 'rich-text-editor/rich-text-editor.component.css', 'rich-text-editor/rich-text-editor.component.html', 'rich-text-editor/rich-text-editor.component.ts', 'rich-text-editor/rich-text-editor.fixtures.ts', 'rich-text-editor/rich-text-editor.host.ts', 'rich-text-editor/rich-text-editor.validators.ts', 'rich-text-editor/rich-text-find.utils.ts', 'rich-text-editor/rich-text-input-rules.ts', 'rich-text-editor/rich-text-lines.ts', 'rich-text-editor/rich-text-markdown.service.ts', 'rich-text-editor/rich-text-paste-normalizer.service.ts', 'rich-text-editor/rich-text-prose.ts', 'rich-text-editor/rich-text-resource-policy.ts', 'rich-text-editor/rich-text-sanitizer.service.ts', 'rich-text-editor/rich-text.locales.ts', 'rich-text-editor/sub/rich-text-toolbar.component.css', 'rich-text-editor/sub/rich-text-toolbar.component.html', 'rich-text-editor/sub/rich-text-toolbar.component.ts'],
    obsoleteFiles: ['rich-text-editor/rich-text-locales.ts'],
    dependencies: ['separator'],
    testFiles: ['rich-text-editor/barrel.spec.ts', 'rich-text-editor/rich-text-command-registry.service.spec.ts', 'rich-text-editor/rich-text-editor.component.spec.ts', 'rich-text-editor/rich-text-editor.validators.spec.ts', 'rich-text-editor/rich-text-find.utils.spec.ts', 'rich-text-editor/rich-text-input-rules.spec.ts', 'rich-text-editor/rich-text-lines.spec.ts', 'rich-text-editor/rich-text-markdown.roundtrip.spec.ts', 'rich-text-editor/rich-text-markdown.service.spec.ts', 'rich-text-editor/rich-text-paste-normalizer.service.spec.ts', 'rich-text-editor/rich-text-resource-policy.spec.ts', 'rich-text-editor/rich-text-sanitizer.service.spec.ts', 'rich-text-editor/sub/rich-text-toolbar.component.spec.ts'],
    libFiles: ['addon-slots.ts', 'code-highlight.ts', 'grapheme.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'outside-click.ts', 'parsers/image-validator.ts', 'parsers/svg-sanitizer.ts', 'shortcut-binding.service.ts', 'theme-presets.ts', 'touch.ts'],
    breaking: [
      { kind: 'removal', from: "the 'emoji' toolbar item + [emojiPicker] input on <ui-rich-text-editor>", to: 'the uiRteEmoji directive', note: "The emoji picker moved to the opt-in emoji addon. Run `npx @gilav21/shadcn-angular apply rich-text-editor/emoji`, add `uiRteEmoji` to the editor element, and remove 'emoji' from any custom [toolbarItems] arrays (the button now renders after the built-in items).", on: 'ui-rich-text-editor', codemod: 'none', suggestedAddon: 'rich-text-editor/emoji' },
      { kind: 'removal', from: "the 'fontColor' + 'backgroundColor' toolbar items on <ui-rich-text-editor>", to: 'the uiRteColors directive', note: "The text-colour and highlight-colour pickers moved to the opt-in colours addon, dropping the 'color-picker' dependency from the base. Run `npx @gilav21/shadcn-angular apply rich-text-editor/colors`, add `uiRteColors` to the editor element, and remove 'fontColor'/'backgroundColor' from any custom [toolbarItems] arrays (the buttons now render after the built-in items). Existing coloured content keeps rendering with the base alone; only the picker UI is opt-in. Colour strings resolve from [uiRteColorsLocale] (or the global UI_LOCALE_ID), and otherwise inherit the editor's [locale].", codemod: 'none', suggestedAddon: 'rich-text-editor/colors' },
      { kind: 'removal', from: "[enableSlashCommands] + [slashCommands] inputs and the buildDefaultSlashCommands export on <ui-rich-text-editor>", to: 'the uiRteSlashCommands directive', note: "The slash-command ('/') menu moved to the opt-in slash-commands addon. Run `npx @gilav21/shadcn-angular apply rich-text-editor/slash-commands`, add `uiRteSlashCommands` to the editor element, and move any custom commands from [slashCommands]=\"cmds\" to [uiRteSlashCommands]=\"cmds\". The base still owns the /outline (and, with an aiProvider, /ai) commands.", on: 'ui-rich-text-editor', codemod: 'none', suggestedAddon: 'rich-text-editor/slash-commands' },
      { kind: 'removal', from: "[showHistoryPanel] + [showHistoryButton] inputs and the revision history UI on <ui-rich-text-editor>", to: 'the uiRteHistory directive', note: "The revision-history UI (Revisions button + panel, preview dialog, browser dialog) moved to the opt-in history addon, dropping the 'dialog' dependency from the base. Run `npx @gilav21/shadcn-angular apply rich-text-editor/history`, add `uiRteHistory` to the editor element, and map [showHistoryButton]=\"x\" to [uiRteHistoryButton]=\"x\" ([showHistoryPanel] is replaced by simply adding the directive). The base keeps the undo/redo stack and the Ctrl/Cmd+Shift+H shortcut definition; the addon supplies its action. History strings now resolve from [uiRteHistoryLocale] (or the global UI_LOCALE_ID), and otherwise inherit the editor's [locale].", on: 'ui-rich-text-editor', codemod: 'none', suggestedAddon: 'rich-text-editor/history' },
      { kind: 'removal', from: "the 'fontSize' + 'fontFamily' toolbar items, the [fontFamilies]/[fontFamiliesStrategy] inputs, and the DEFAULT_FONT_FAMILIES/FontFamilyStrategy exports on <ui-rich-text-editor>", to: 'the uiRteTypography directive', note: "The font-size and font-family dropdowns moved to the opt-in typography addon, dropping the 'autocomplete' dependency from the base. Run `npx @gilav21/shadcn-angular apply rich-text-editor/typography`, add `uiRteTypography` to the editor element, and remove 'fontSize'/'fontFamily' from any custom [toolbarItems] arrays (the buttons now render after the built-in items). Map [fontFamilies]=\"fonts\" to [uiRteTypographyFamilies]=\"fonts\" and [fontFamiliesStrategy]=\"x\" to [uiRteTypographyFamiliesStrategy]=\"x\"; DEFAULT_FONT_FAMILIES and FontFamilyStrategy now export from the typography addon barrel. Font strings resolve from [uiRteTypographyLocale] (or the global UI_LOCALE_ID), and otherwise inherit the editor's [locale].", on: 'ui-rich-text-editor', codemod: 'none', suggestedAddon: 'rich-text-editor/typography' },
      { kind: 'removal', from: "the 'link' toolbar item, its insert popover, the click-to-edit link popover, the Ctrl/Cmd+K shortcut action, and the /link slash command on <ui-rich-text-editor>", to: 'the uiRteLinks directive', note: "The link insert/edit UI moved to the opt-in links addon. Run `npx @gilav21/shadcn-angular apply rich-text-editor/links`, add `uiRteLinks` to the editor element, and remove 'link' from any custom [toolbarItems] arrays (the button now renders after the built-in items). The base keeps the showLinkDialog host method and the Ctrl/Cmd+K shortcut definition as a delegation seam; both are inert without the addon. Existing link content keeps rendering with the base alone; only the editing UI is opt-in. The base RichTextLocale no longer carries a `link` section or `toolbar.insertLink`; link strings resolve from [uiRteLinksLocale] (or the global UI_LOCALE_ID), and otherwise inherit the editor's [locale]. The /link slash command now appears only when both the slash-commands and links addons are present.", codemod: 'none', suggestedAddon: 'rich-text-editor/links' },
      { kind: 'removal', from: "the 'table' toolbar item + its 8x8 grid-picker popover on <ui-rich-text-editor>", to: 'the uiRteTables directive', note: "The table-insert UI (toolbar button + grid picker) moved to the opt-in tables addon. Run `npx @gilav21/shadcn-angular apply rich-text-editor/tables`, add `uiRteTables` to the editor element, and remove 'table' from any custom [toolbarItems] arrays (the button now renders after the built-in items). Only the INSERT UI is opt-in — editing an existing table (add/delete rows and columns, merge cells, borders, cell colour) stays in the base, so table content keeps rendering and editing with the base alone. Table-insert strings resolve from [uiRteTablesLocale] (or the global UI_LOCALE_ID), and otherwise inherit the editor's [locale].", codemod: 'none', suggestedAddon: 'rich-text-editor/tables' },
      { kind: 'removal', from: "the 'image' toolbar item + its insert popover, image paste/drag-drop, the [images]/[imageUploader]/[autoImageUpload]/[imageSources]/[imageResize]/[imageAlignment]/[defaultImageWidth]/[defaultImageHeight]/[defaultImageAlignment]/[minImageWidth]/[maxImageWidth]/[lockImageAspectRatio] inputs, the (imageUploadStart)/(imageUploadComplete)/(imageUploadError)/(autoImageUploadComplete)/(autoImageUploadError) outputs, and the resize/align overlay on <ui-rich-text-editor>", to: 'the uiRteImages directive', note: "The whole image feature moved to the opt-in images addon, dropping the image UI (toolbar button, insert popover, paste/drop insertion, upload + auto-upload pipeline, and the resize/align overlay) from the base. Run `npx @gilav21/shadcn-angular apply rich-text-editor/images`, add `uiRteImages` to the editor element, and remap the inputs: [images]->[uiRteImages]; [imageUploader]/[autoImageUpload]/[imageSources] onto [uiRteImagesUpload]='{ uploader, auto, sources }'; [imageResize]/[imageAlignment]/[defaultImageWidth]/[defaultImageHeight]/[defaultImageAlignment]/[minImageWidth]/[maxImageWidth]/[lockImageAspectRatio] onto [uiRteImagesLayout]='{ resize, alignment, defaultWidth, defaultHeight, defaultAlignment, minWidth, maxWidth, lockAspectRatio }'. The upload outputs (imageUploadStart/Complete/Error, autoImageUploadComplete/Error) move onto the directive with the same names. Remove 'image' from any custom [toolbarItems] arrays (the button now renders after the built-in items). Content-level image support stays in the base — the sanitizer keeps allowing <img> and markdown still serializes images — so existing image content keeps rendering with the base alone; only the editing UI is opt-in. The base RichTextLocale no longer carries the `image` or `imageResizer` sections, `toolbar.insertImage`, or the `editor.uploadingImage`/`autoUpload*` keys; image strings resolve from [uiRteImagesLocale] (or the global UI_LOCALE_ID), and otherwise inherit the editor's [locale]. This extraction also removes `popover` from the base's dependencies (the image button was its last consumer).", on: 'ui-rich-text-editor', keptWith: { imageUploadStart: 'uiRteImages uiRteFull', imageUploadComplete: 'uiRteImages uiRteFull', imageUploadError: 'uiRteImages uiRteFull', autoImageUploadComplete: 'uiRteImages uiRteFull', autoImageUploadError: 'uiRteImages uiRteFull' }, codemod: 'none', suggestedAddon: 'rich-text-editor/images' },
      { kind: 'input', from: '[allowedResourceHosts] on <ui-rich-text-editor>', to: '[allowedImageHosts]', note: 'Renamed so the pair says what it governs: allowedImageHosts for images and CSS backgrounds, allowedLinkSchemes for links. Same values, same matching.', on: 'ui-rich-text-editor', codemod: 'input-rename', rename: { allowedResourceHosts: 'allowedImageHosts' } },
      { kind: 'input', from: '[inheritResourcePolicy] on <ui-rich-text-editor>', note: 'Removed. An editor or view under a [uiRichTextAllow] wrapper takes the wrapper policy by default now, and its own [allowedImageHosts] wins whole when set. Review any element that had it set to false: it inherits now unless you give it a list of its own.', on: 'ui-rich-text-editor', codemod: 'input-drop', drop: ['inheritResourcePolicy'] },
      { kind: 'input', from: '[uiRichTextResourcePolicy]="hosts" on a wrapper element', to: '[uiRichTextAllow]="{ imageHosts: hosts, linkSchemes: [...] }"', note: 'The wrapper carries image hosts AND link schemes as one RichTextAllow object, and every editor and view beneath it inherits without opting in.', codemod: 'input-merge', merge: { into: 'uiRichTextAllow', keys: { uiRichTextResourcePolicy: 'imageHosts' } } },
      { kind: 'type', from: 'RichTextResourcePolicyDirective / RichTextResourcePolicyHost', to: 'RichTextAllowDirective / RichTextAllowHost', note: 'Import names follow the wrapper rename; the file is rich-text-allow.directive.ts.', codemod: 'identifier-rename', rename: { RichTextResourcePolicyDirective: 'RichTextAllowDirective', RichTextResourcePolicyHost: 'RichTextAllowHost' } },
      { kind: 'output', from: '(remoteResource) on <ui-rich-text-editor>', to: '(imageBlocked)', note: 'Emits only for a remote image or background the policy BLOCKED; allowed and no-policy decisions no longer fire. A handler that filtered on `allowed` can drop the filter.', on: 'ui-rich-text-editor', codemod: 'output-rename', rename: { remoteResource: 'imageBlocked' } },
      { kind: 'input', from: '[showCount] + [showWordCount] on <ui-rich-text-editor>', to: 'counter="characters" | "words" | "both"', note: 'One input for the counter row (CounterMode). Two literal booleans become the matching value; bound expressions become a ternary you may want to simplify.', on: 'ui-rich-text-editor', codemod: 'rte-counter' },
      { kind: 'input', from: '[historyLimit] + [historyDebounceMs] + [recordExternalWrites] on <ui-rich-text-editor>', to: '[history]="{ limit, debounceMs, recordExternalWrites }"', note: 'One RichTextHistoryOptions object; unset fields keep the defaults (100, 450, false).', on: 'ui-rich-text-editor', codemod: 'input-merge', merge: { into: 'history', keys: { historyLimit: 'limit', historyDebounceMs: 'debounceMs', recordExternalWrites: 'recordExternalWrites' } } },
      { kind: 'removal', from: "the [mentions]/[mentionSearch]/[mentionRender]/[tags]/[tagSearch]/[tagRender] inputs, the (mentionInsert)/(tagInsert) outputs, the @/# trigger popover, and the MentionItem/TagItem/RichTextEntity* type exports on <ui-rich-text-editor>", to: 'the uiRteMentions directive', note: "The whole @mention / #tag authoring feature (trigger detection, async search popover, keyboard nav, and entity insertion) moved to the opt-in mentions addon. Run `npx @gilav21/shadcn-angular apply rich-text-editor/mentions`, add `uiRteMentions` to the editor element, and remap the inputs/outputs to the uiRteMentions*/uiRteTags* prefix: [mentions] is replaced by adding the directive; [mentionSearch]->[uiRteMentionsSearch], [mentionRender]->[uiRteMentionsRender], [tags]->[uiRteTags], [tagSearch]->[uiRteTagsSearch], [tagRender]->[uiRteTagsRender]. The (mentionInsert)/(tagInsert) outputs move onto the directive with the same names. Import MentionItem, TagItem, RichTextEntityRenderOptions, RichTextEntityInsertEvent (and the other RichTextEntity* types) from the addon barrel (`.../addons/mentions`) instead of the base package. Content-level rendering stays in the base — the sanitizer keeps allowing `data-mention`/`data-tag` chips and the colour/typography addons still style them — so existing mention/tag content keeps rendering with the base alone; only the authoring UI is opt-in. The base RichTextLocale no longer carries the `mentions` section; popover strings resolve from [uiRteMentionsLocale] (or the global UI_LOCALE_ID), and otherwise inherit the editor's [locale].", on: 'ui-rich-text-editor', keptWith: { mentionInsert: 'uiRteMentions uiRteFull', tagInsert: 'uiRteMentions uiRteFull' }, codemod: 'none', suggestedAddon: 'rich-text-editor/mentions' },
      { kind: 'removal', from: "the 'importFile' toolbar item, its hidden .pdf/.docx picker, document drag-and-drop import, and the (fileImportStart)/(fileImportComplete)/(fileImportError) outputs on <ui-rich-text-editor>", to: 'the uiRteFileImport directive', note: "The DOCX/PDF import feature (toolbar import button, document drag-and-drop, the lazy-loaded docx/pdf parsers, and the busy/error overlay) moved to the opt-in file-import addon, removing the `docx-parser`, `docx-to-editor-html`, `zip-reader`, `inflate`, and `pdf-parser` lib files from the base install. Run `npx @gilav21/shadcn-angular apply rich-text-editor/file-import`, add `uiRteFileImport` to the editor element, and remove 'importFile' from any custom [toolbarItems] arrays (the button now renders after the built-in items). The (fileImportStart)/(fileImportComplete)/(fileImportError) outputs move onto the directive with the same names. No component dependency changes. Import strings resolve from [uiRteFileImportLocale] (or the global UI_LOCALE_ID), and otherwise inherit the editor's [locale]; the base RichTextLocale no longer carries `toolbar.importFile` or the `editor.importingFile`/`importFailed`/`importInvalidFile` keys.", on: 'ui-rich-text-editor', keptWith: { fileImportStart: 'uiRteFileImport uiRteFull', fileImportComplete: 'uiRteFileImport uiRteFull', fileImportError: 'uiRteFileImport uiRteFull' }, codemod: 'none', suggestedAddon: 'rich-text-editor/file-import' },
      { kind: 'removal', from: "the [aiProvider] input, the (aiRequest)/(aiResult)/(aiError) outputs, the ✨ Ask-AI selection chip + task panel, and the /ai slash command on <ui-rich-text-editor>", to: 'the uiRteAi directive', note: "The AI-assist feature (selection chip, task menu + custom-prompt panel, streaming draft with Accept/Discard/Try-again, and the /ai slash command) moved to the opt-in ai addon, removing the `ai.ts` lib file from the base install. Run `npx @gilav21/shadcn-angular apply rich-text-editor/ai`, then bind the provider with `[uiRteAi]=\"provider\"` in place of `[aiProvider]=\"provider\"` — the presence of a provider is what turns the feature on. The (aiRequest)/(aiResult)/(aiError) outputs move onto the directive with the same names. No component dependency changes. The provider contract is unchanged (a callback returning string/Promise/Observable that emits the full text so far). AI strings resolve from [uiRteAiLocale] (or the global UI_LOCALE_ID), and otherwise inherit the editor's [locale]; the base RichTextLocale no longer carries the `ai` section. The /ai slash command now appears only when both the slash-commands and ai addons are present.", on: 'ui-rich-text-editor', keptWith: { aiRequest: 'uiRteAi uiRteFull', aiResult: 'uiRteAi uiRteFull', aiError: 'uiRteAi uiRteFull' }, codemod: 'none', suggestedAddon: 'rich-text-editor/ai' },
      { kind: 'removal', from: "the 'outline' toolbar item and the /outline slash command on <ui-rich-text-editor> (the docked document-outline panel)", to: 'the uiRteOutline directive', note: "The document-outline feature (toolbar button, /outline slash command, and the docked live table-of-contents panel with click/keyboard scroll-to-heading) moved to the opt-in outline addon, removing the `scroll-area` dependency — and the last `button` usage — from the base install. Run `npx @gilav21/shadcn-angular apply rich-text-editor/outline`, add `uiRteOutline` to the editor element, and remove 'outline' from any custom [toolbarItems] arrays (the button now renders after the built-in items; pass `[uiRteOutlineButton]=\"false\"` to hide it). The panel is read-only and refreshes from a MutationObserver while open. Outline strings resolve from [uiRteOutlineLocale] (or the global UI_LOCALE_ID), and otherwise inherit the editor's [locale]; the base RichTextLocale no longer carries the `outline` or `slashCommands` sections or `toolbar.outline`. The /outline command appears only when both the slash-commands and outline addons are present.", codemod: 'none', suggestedAddon: 'rich-text-editor/outline' },
    ],
    shortcutDefinitions: [
      {
        exportName: 'RICH_TEXT_SHORTCUT_DEFINITIONS',
        componentName: 'rich-text-editor',
        sourceFile: 'rich-text-editor/rich-text-editor.component.ts',
      },
    ],
  },
  'rich-text-view': {
    name: 'rich-text-view',
    category: 'editor',
    description: 'Read-only renderer for rich-text-editor output (HTML or markdown) with the editor typography and sanitizer.',
    tags: ['rich-text-view', 'rich-text', 'markdown', 'render', 'read-only'],
    files: ['rich-text-view/index.ts', 'rich-text-view/rich-text-view.component.css', 'rich-text-view/rich-text-view.component.html', 'rich-text-view/rich-text-view.component.ts'],
    libFiles: ['code-highlight.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts'],
    dependencies: ['rich-text-editor'],
    testFiles: ['rich-text-view/rich-text-view.component.spec.ts'],
    testDependencies: ['rich-text-editor/actions'],
    breaking: [
      { kind: 'input', from: '[allowedResourceHosts] on <ui-rich-text-view>', to: '[allowedImageHosts]', note: 'Renamed so the pair says what it governs: allowedImageHosts for images and CSS backgrounds, allowedLinkSchemes for links.', on: 'ui-rich-text-view', codemod: 'input-rename', rename: { allowedResourceHosts: 'allowedImageHosts' } },
      { kind: 'input', from: '[inheritResourcePolicy] on <ui-rich-text-view>', note: 'Removed. A view under a [uiRichTextAllow] wrapper takes the wrapper policy by default now, and its own [allowedImageHosts] wins whole when set. Review any view that had it set to false: it inherits now unless you give it a list of its own.', on: 'ui-rich-text-view', codemod: 'input-drop', drop: ['inheritResourcePolicy'] },
      { kind: 'output', from: '(remoteResource) on <ui-rich-text-view>', to: '(imageBlocked)', note: 'Emits only for a remote image or background the policy BLOCKED.', on: 'ui-rich-text-view', codemod: 'output-rename', rename: { remoteResource: 'imageBlocked' } },
    ],
  },
  // Chart Components
  'pie-chart': {
    name: 'pie-chart',
    category: 'charts',
    description: 'Pie/donut chart for showing parts of a whole as proportional slices.',
    tags: ['pie-chart', 'pie', 'donut', 'chart', 'proportion'],
    files: ['pie-chart/index.ts', 'pie-chart/pie-chart.component.html', 'pie-chart/pie-chart.component.ts', 'pie-chart/pie-chart.locales.ts'],
    libFiles: ['chart-interaction.ts', 'chart.types.ts', 'chart.utils.ts', 'color.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts'],
    testFiles: ['pie-chart/pie-chart.component.spec.ts'],
    breaking: [
      { kind: 'removal', from: 'PieChartComponent.isLightColor', to: 'readableForeground in lib/color', note: 'Percentage labels are black or white by the slice luminance. A reference to isLightColor can use readableForeground.', codemod: 'none' },
    ],
  },
  'pie-chart-drilldown': {
    name: 'pie-chart-drilldown',
    category: 'charts',
    description: 'Interactive pie chart whose slices drill down into nested sub-charts.',
    tags: ['pie-chart-drilldown', 'pie', 'drilldown', 'chart', 'interactive'],
    files: ['pie-chart-drilldown/index.ts', 'pie-chart-drilldown/pie-chart-drilldown.component.html', 'pie-chart-drilldown/pie-chart-drilldown.component.ts', 'pie-chart-drilldown/pie-chart-drilldown.locales.ts'],
    libFiles: ['chart-interaction.ts', 'chart.types.ts', 'chart.utils.ts', 'color.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts'],
    testFiles: ['pie-chart-drilldown/pie-chart-drilldown.component.spec.ts'],
  },
  'bar-chart': {
    name: 'bar-chart',
    category: 'charts',
    description: 'Bar chart comparing categorical values with horizontal or vertical bars.',
    tags: ['bar-chart', 'bar', 'column', 'chart', 'comparison'],
    files: ['bar-chart/bar-chart.component.html', 'bar-chart/bar-chart.component.ts', 'bar-chart/bar-chart.locales.ts', 'bar-chart/index.ts'],
    libFiles: ['chart-interaction.ts', 'chart-responsive.ts', 'chart-scale.ts', 'chart.types.ts', 'chart.utils.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'observers.ts'],
    testFiles: ['bar-chart/bar-chart.component.spec.ts'],
  },
  'bar-chart-drilldown': {
    name: 'bar-chart-drilldown',
    category: 'charts',
    description: 'Interactive bar chart whose bars drill down into nested detail charts.',
    tags: ['bar-chart-drilldown', 'bar', 'drilldown', 'chart', 'interactive'],
    files: ['bar-chart-drilldown/bar-chart-drilldown.component.html', 'bar-chart-drilldown/bar-chart-drilldown.component.ts', 'bar-chart-drilldown/bar-chart-drilldown.locales.ts', 'bar-chart-drilldown/index.ts'],
    libFiles: ['chart-interaction.ts', 'chart-responsive.ts', 'chart-scale.ts', 'chart.types.ts', 'chart.utils.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'observers.ts'],
    testFiles: ['bar-chart-drilldown/bar-chart-drilldown.component.spec.ts'],
  },
  'stacked-bar-chart': {
    name: 'stacked-bar-chart',
    category: 'charts',
    description: 'Bar chart that stacks multiple series within each bar to show composition.',
    tags: ['stacked-bar-chart', 'stacked', 'bar', 'chart', 'series'],
    files: ['stacked-bar-chart/index.ts', 'stacked-bar-chart/stacked-bar-chart.component.html', 'stacked-bar-chart/stacked-bar-chart.component.ts', 'stacked-bar-chart/stacked-bar-chart.locales.ts'],
    libFiles: ['chart-interaction.ts', 'chart-responsive.ts', 'chart-scale.ts', 'chart.types.ts', 'chart.utils.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'observers.ts'],
    testFiles: ['stacked-bar-chart/stacked-bar-chart.component.spec.ts'],
  },
  'column-range-chart': {
    name: 'column-range-chart',
    category: 'charts',
    description: 'Column chart plotting a low-to-high range per category as floating bars.',
    tags: ['column-range-chart', 'range', 'column', 'chart', 'min-max'],
    files: ['column-range-chart/column-range-chart.component.html', 'column-range-chart/column-range-chart.component.ts', 'column-range-chart/column-range-chart.locales.ts', 'column-range-chart/index.ts'],
    libFiles: ['chart-interaction.ts', 'chart-responsive.ts', 'chart-scale.ts', 'chart.types.ts', 'chart.utils.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'observers.ts'],
    testFiles: ['column-range-chart/column-range-chart.component.spec.ts'],
  },
  'bar-race-chart': {
    name: 'bar-race-chart',
    category: 'charts',
    description: 'Animated racing bar chart showing ranked values changing over time.',
    tags: ['bar-race-chart', 'race', 'animated', 'chart', 'ranking'],
    files: ['bar-race-chart/bar-race-chart.component.html', 'bar-race-chart/bar-race-chart.component.ts', 'bar-race-chart/bar-race-chart.locales.ts', 'bar-race-chart/index.ts'],
    libFiles: ['chart-responsive.ts', 'chart-scale.ts', 'chart.types.ts', 'chart.utils.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'observers.ts'],
    testFiles: ['bar-race-chart/bar-race-chart.component.spec.ts'],
  },
  'org-chart': {
    name: 'org-chart',
    category: 'charts',
    description: 'Organizational chart rendering hierarchical node relationships as a tree.',
    tags: ['org-chart', 'organization', 'hierarchy', 'chart', 'tree'],
    files: ['org-chart/index.ts', 'org-chart/org-chart.component.html', 'org-chart/org-chart.component.ts', 'org-chart/org-chart.locales.ts'],
    libFiles: ['chart.types.ts', 'chart.utils.ts', 'color.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts'],
    testFiles: ['org-chart/org-chart.component.spec.ts'],
  },
  'bento-grid': {
    name: 'bento-grid',
    category: 'layout',
    description: 'Responsive bento-style grid of variable-size cells for feature showcases.',
    tags: ['bento-grid', 'bento', 'grid', 'layout', 'masonry'],
    dependencies: ['component-outlet', 'context-menu'],
    testFiles: ['bento-grid/bento-grid.component.spec.ts'],
    files: ['bento-grid/bento-grid.component.css', 'bento-grid/bento-grid.component.html', 'bento-grid/bento-grid.component.ts', 'bento-grid/bento-grid.locales.ts', 'bento-grid/index.ts', 'bento-grid/sub/bento-grid-item.component.html', 'bento-grid/sub/bento-grid-item.component.ts'],
    libFiles: ['a11y.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'observers.ts', 'touch.ts'],
  },
  'page-builder': {
    name: 'page-builder',
    category: 'editor',
    description: 'Drag-and-drop visual builder for composing pages from configurable blocks.',
    tags: ['page-builder', 'builder', 'editor', 'drag-drop', 'cms'],
    dependencies: ['bento-grid', 'icon', 'select', 'switch'],
    testFiles: ['page-builder/page-builder.component.spec.ts', 'page-builder/page-builder.locales.spec.ts', 'page-builder/sub/property-editor.component.spec.ts'],
    files: ['page-builder/index.ts', 'page-builder/page-builder.component.html', 'page-builder/page-builder.component.ts', 'page-builder/page-builder.locales.ts', 'page-builder/page-builder.types.ts', 'page-builder/sub/property-editor.component.html', 'page-builder/sub/property-editor.component.ts', 'page-builder/sub/property-editor.locales.ts'],
    libFiles: ['i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'page-builder.types.ts'],
    obsoleteFiles: ['page-builder/property-editor.component.ts'],
    breaking: [
      { kind: 'removal', from: 'page-builder/page-renderer.component (PageRendererComponent)', to: 'page-renderer', note: 'PageRendererComponent was extracted into its own `page-renderer` component. If you render <ui-page-renderer>, run `add page-renderer` and import it from "@/components/ui/page-renderer" (the old in-folder copy still compiles via the page-builder.types shim but is no longer maintained).', codemod: 'none' },
    ],
  },
  'page-renderer': {
    name: 'page-renderer',
    category: 'editor',
    description: 'Renders a page-builder layout definition into a live page at runtime.',
    tags: ['page-renderer', 'renderer', 'page-builder', 'layout', 'cms'],
    dependencies: ['bento-grid'],
    testFiles: ['page-renderer/page-renderer.component.spec.ts'],
    files: ['page-renderer/index.ts', 'page-renderer/page-renderer.component.html', 'page-renderer/page-renderer.component.ts'],
    libFiles: ['page-builder.types.ts'],
  },
  'component-outlet': {
    name: 'component-outlet',
    category: 'utility',
    description: 'Directive that dynamically renders a component by reference into the DOM.',
    tags: ['component-outlet', 'dynamic', 'outlet', 'render', 'directive'],
    files: ['component-outlet.directive.ts'],
    libFiles: ['component-pool.service.ts'],
  },
  'split-button': {
    name: 'split-button',
    category: 'navigation',
    description: 'Primary action button paired with a dropdown of secondary actions.',
    tags: ['split-button', 'button', 'dropdown', 'actions', 'menu'],
    files: ['split-button/index.ts', 'split-button/split-button.component.ts', 'split-button/split-button.locales.ts', 'split-button/sub/split-button-item.component.ts', 'split-button/sub/split-button-menu.component.ts', 'split-button/sub/split-button-primary.component.ts'],
    libFiles: ['i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'ime.ts', 'outside-click.ts', 'overlay-stack.service.ts'],
    dependencies: ['button'],
    testFiles: ['split-button/split-button.component.spec.ts', 'split-button/split-button.coverage.spec.ts'],
  },
  // Animations
  'gradient-text': {
    name: 'gradient-text',
    category: 'animation',
    description: 'Text styled with an animated multi-color gradient fill.',
    tags: ['gradient-text', 'gradient', 'text', 'animation', 'color'],
    files: ['gradient-text/gradient-text.component.html', 'gradient-text/gradient-text.component.ts', 'gradient-text/index.ts'],
    libFiles: ['media.ts'],
    testFiles: ['gradient-text/gradient-text.component.spec.ts'],
  },
  'flip-text': {
    name: 'flip-text',
    category: 'animation',
    description: 'Animates characters flipping into place as the text reveals.',
    tags: ['flip-text', 'flip', 'text', 'animation', 'reveal'],
    files: ['flip-text/flip-text.component.css', 'flip-text/flip-text.component.html', 'flip-text/flip-text.component.ts', 'flip-text/index.ts'],
    libFiles: ['media.ts'],
    testFiles: ['flip-text/flip-text.component.spec.ts'],
  },
  meteors: {
    name: 'meteors',
    category: 'animation',
    description: 'Animated meteor-shower background effect of streaking light trails.',
    tags: ['meteors', 'meteor', 'background', 'animation', 'effect'],
    files: ['meteors/index.ts', 'meteors/meteors.component.ts'],
    libFiles: ['media.ts', 'observers.ts'],
    testFiles: ['meteors/meteors.component.spec.ts'],
  },
  'shine-border': {
    name: 'shine-border',
    category: 'animation',
    description: 'Wrapper that draws an animated shimmering gradient border around content.',
    tags: ['shine-border', 'border', 'shine', 'glow', 'animation'],
    files: ['shine-border/index.ts', 'shine-border/shine-border.component.html', 'shine-border/shine-border.component.ts'],
    libFiles: ['media.ts'],
    testFiles: ['shine-border/shine-border.component.spec.ts'],
  },
  'scroll-progress': {
    name: 'scroll-progress',
    category: 'animation',
    description: 'Top-of-page bar that fills to reflect how far the user has scrolled.',
    tags: ['scroll-progress', 'scroll', 'progress', 'indicator', 'reading'],
    files: ['scroll-progress/index.ts', 'scroll-progress/scroll-progress.component.html', 'scroll-progress/scroll-progress.component.ts'],
    testFiles: ['scroll-progress/scroll-progress.component.spec.ts'],
  },
  'blur-fade': {
    name: 'blur-fade',
    category: 'animation',
    description: 'Reveals content with a combined blur and fade-in entrance animation.',
    tags: ['blur-fade', 'blur', 'fade', 'animation', 'reveal'],
    files: ['blur-fade/blur-fade.component.html', 'blur-fade/blur-fade.component.ts', 'blur-fade/index.ts'],
    libFiles: ['media.ts', 'observers.ts'],
    testFiles: ['blur-fade/blur-fade.component.spec.ts'],
  },
  ripple: {
    name: 'ripple',
    category: 'animation',
    description: 'Directive adding a Material-style click ripple effect to any element.',
    tags: ['ripple', 'click', 'ink', 'animation', 'directive'],
    files: ['ripple.directive.ts'],
    libFiles: ['media.ts'],
    testFiles: ['ripple.directive.spec.ts'],
  },
  marquee: {
    name: 'marquee',
    category: 'animation',
    description: 'Continuously scrolling row of content, ideal for logo or testimonial strips.',
    tags: ['marquee', 'scroll', 'ticker', 'carousel', 'animation'],
    files: ['marquee/index.ts', 'marquee/marquee.component.html', 'marquee/marquee.component.ts'],
    libFiles: ['media.ts'],
    testFiles: ['marquee/marquee.component.spec.ts'],
  },
  'word-rotate': {
    name: 'word-rotate',
    category: 'animation',
    description: 'Cycles through a list of words in place with an animated transition.',
    tags: ['word-rotate', 'rotate', 'words', 'text', 'animation'],
    files: ['word-rotate/index.ts', 'word-rotate/word-rotate.component.css', 'word-rotate/word-rotate.component.html', 'word-rotate/word-rotate.component.ts'],
    libFiles: ['media.ts'],
    testFiles: ['word-rotate/word-rotate.component.spec.ts'],
  },
  'morphing-text': {
    name: 'morphing-text',
    category: 'animation',
    description: 'Smoothly morphs one phrase into the next with a fluid blend effect.',
    tags: ['morphing-text', 'morph', 'text', 'transition', 'animation'],
    files: ['morphing-text/index.ts', 'morphing-text/morphing-text.component.css', 'morphing-text/morphing-text.component.html', 'morphing-text/morphing-text.component.ts'],
    libFiles: ['media.ts'],
    testFiles: ['morphing-text/morphing-text.component.spec.ts'],
  },
  'typing-animation': {
    name: 'typing-animation',
    category: 'animation',
    description: 'Reveals text character by character with a blinking typewriter cursor.',
    tags: ['typing-animation', 'typewriter', 'typing', 'text', 'animation'],
    files: ['typing-animation/index.ts', 'typing-animation/typing-animation.component.css', 'typing-animation/typing-animation.component.html', 'typing-animation/typing-animation.component.ts'],
    libFiles: ['media.ts'],
    testFiles: ['typing-animation/typing-animation.component.spec.ts'],
  },
  'wobble-card': {
    name: 'wobble-card',
    category: 'animation',
    description: 'Card that wobbles and tilts in response to the pointer for a 3D feel.',
    tags: ['wobble-card', 'wobble', 'tilt', 'card', 'animation'],
    files: ['wobble-card/index.ts', 'wobble-card/wobble-card.component.html', 'wobble-card/wobble-card.component.ts'],
    libFiles: ['media.ts'],
    testFiles: ['wobble-card/wobble-card.component.spec.ts'],
  },
  magnetic: {
    name: 'magnetic',
    category: 'animation',
    description: 'Directive that makes an element drift toward the cursor like a magnet.',
    tags: ['magnetic', 'magnet', 'cursor', 'hover', 'directive'],
    files: ['magnetic.directive.ts'],
    libFiles: ['media.ts'],
    testFiles: ['magnetic.directive.spec.ts'],
  },
  orbit: {
    name: 'orbit',
    category: 'animation',
    description: 'Animates child elements orbiting in circular paths around a center.',
    tags: ['orbit', 'circular', 'rotate', 'animation', 'satellite'],
    files: ['orbit/index.ts', 'orbit/orbit.component.html', 'orbit/orbit.component.ts'],
    libFiles: ['media.ts'],
    testFiles: ['orbit/orbit.component.spec.ts'],
  },
  'stagger-children': {
    name: 'stagger-children',
    category: 'animation',
    description: 'Animates child elements into view one after another with a staggered delay.',
    tags: ['stagger-children', 'stagger', 'sequence', 'animation', 'list'],
    files: ['stagger-children/index.ts', 'stagger-children/stagger-children.component.html', 'stagger-children/stagger-children.component.ts'],
    libFiles: ['media.ts', 'observers.ts'],
    testFiles: ['stagger-children/stagger-children.component.spec.ts'],
  },
  particles: {
    name: 'particles',
    category: 'animation',
    description: 'Interactive particle-field background that reacts to pointer movement.',
    tags: ['particles', 'background', 'canvas', 'animation', 'interactive'],
    files: ['particles/index.ts', 'particles/particles.component.ts'],
    libFiles: ['media.ts', 'observers.ts'],
    testFiles: ['particles/particles.component.spec.ts'],
  },
  kanban: {
    name: 'kanban',
    category: 'editor',
    description: 'Drag-and-drop kanban board with columns, cards, and edit dialogs.',
    tags: ['kanban', 'board', 'tasks', 'drag-drop', 'trello'],
    files: ['kanban/index.ts', 'kanban/kanban.component.ts', 'kanban/kanban.locales.ts', 'kanban/sub/kanban-card-content.component.ts', 'kanban/sub/kanban-card-dialog.component.ts', 'kanban/sub/kanban-card.component.ts', 'kanban/sub/kanban-column-dialog.component.ts', 'kanban/sub/kanban-column-header.component.ts', 'kanban/sub/kanban-column.component.ts', 'kanban/sub/kanban-delete-column-dialog.component.ts'],
    obsoleteFiles: ['kanban/kanban-locales.ts'],
    libFiles: ['color.ts', 'custom-mode.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'shortcut-binding.service.ts', 'touch.ts'],
    dependencies: ['alert-dialog', 'autocomplete', 'avatar', 'badge', 'button', 'chip-list', 'context-menu', 'dialog', 'input', 'label', 'scroll-area', 'separator', 'textarea'],
    testFiles: ['kanban/kanban.component.spec.ts', 'kanban/kanban.swimlanes.spec.ts'],
    breaking: [
      { kind: 'type', from: 'the third argument of KanbanComponent.moveCard, an order value', to: 'an index among the cards shown', note: 'moveCard now inserts the card before the one at that index, counting the card itself when it is already in the column, and renumbers the column from 0. Pass an index, not a card order.', codemod: 'none' },
    ],
  },
  scheduler: {
    name: 'scheduler',
    category: 'data-display',
    description: 'Calendar over your own objects: day, week, month, year and agenda views, with time zones, recurrence and conflict rules.',
    tags: ['scheduler', 'calendar', 'agenda', 'events', 'booking', 'roster'],
    files: ['scheduler/index.ts', 'scheduler/scheduler.component.css', 'scheduler/scheduler.component.html', 'scheduler/scheduler.component.ts', 'scheduler/scheduler.conflicts.ts', 'scheduler/scheduler.keyboard.ts', 'scheduler/scheduler.locales.ts', 'scheduler/scheduler.store.ts', 'scheduler/scheduler.types.ts', 'scheduler/scheduler.utils.ts', 'scheduler/sub/scheduler-agenda.component.ts', 'scheduler/sub/scheduler-conflicts.component.css', 'scheduler/sub/scheduler-conflicts.component.html', 'scheduler/sub/scheduler-conflicts.component.ts', 'scheduler/sub/scheduler-day-header.directive.ts', 'scheduler/sub/scheduler-event-block.component.css', 'scheduler/sub/scheduler-event-block.component.html', 'scheduler/sub/scheduler-event-block.component.ts', 'scheduler/sub/scheduler-event.directive.ts', 'scheduler/sub/scheduler-item.directive.ts', 'scheduler/sub/scheduler-mini-month.component.css', 'scheduler/sub/scheduler-mini-month.component.html', 'scheduler/sub/scheduler-mini-month.component.ts', 'scheduler/sub/scheduler-month.component.css', 'scheduler/sub/scheduler-month.component.html', 'scheduler/sub/scheduler-month.component.ts', 'scheduler/sub/scheduler-nav.component.ts', 'scheduler/sub/scheduler-side-panel.component.css', 'scheduler/sub/scheduler-side-panel.component.html', 'scheduler/sub/scheduler-side-panel.component.ts', 'scheduler/sub/scheduler-time-grid.component.css', 'scheduler/sub/scheduler-time-grid.component.html', 'scheduler/sub/scheduler-time-grid.component.ts', 'scheduler/sub/scheduler-toolbar.component.ts', 'scheduler/sub/scheduler-view-switcher.component.ts', 'scheduler/sub/scheduler-year.component.ts'],
    libFiles: ['i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'query.ts', 'scheduler/adapter.ts', 'scheduler/changes.ts', 'scheduler/civil.ts', 'scheduler/dev.ts', 'scheduler/free-slots.ts', 'scheduler/ics.ts', 'scheduler/index.ts', 'scheduler/item-types.ts', 'scheduler/layout.ts', 'scheduler/markings.ts', 'scheduler/occurrences.ts', 'scheduler/recurrence.ts', 'scheduler/rrule-describe.ts', 'scheduler/rrule.ts', 'scheduler/rule-actions.ts', 'scheduler/rule-changes.ts', 'scheduler/rule-config.ts', 'scheduler/rule-kit.ts', 'scheduler/rule-measures.ts', 'scheduler/rule-pairs.ts', 'scheduler/rule-suggest.ts', 'scheduler/rules-builtin.ts', 'scheduler/rules.locales.ts', 'scheduler/rules.ts', 'scheduler/types.ts', 'scheduler/week-start.ts', 'scheduler/windows-zones.ts', 'scheduler/zoned.ts', 'touch.ts'],
    dependencies: ['button', 'checkbox', 'popover', 'select', 'sheet', 'virtual-scroll'],
  },
  'shortcut-bindings-dialog': {
    name: 'shortcut-bindings-dialog',
    category: 'overlay',
    description: 'Dialog listing keyboard shortcuts grouped by category for reference.',
    tags: ['shortcut-bindings-dialog', 'shortcuts', 'keyboard', 'hotkeys', 'dialog'],
    files: ['shortcut-bindings-dialog/index.ts', 'shortcut-bindings-dialog/shortcut-bindings-dialog.component.html', 'shortcut-bindings-dialog/shortcut-bindings-dialog.component.ts', 'shortcut-bindings-dialog/shortcut-bindings-dialog.locales.ts'],
    libFiles: ['i18n/common.locales.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'shortcut-binding.service.ts'],
    dependencies: ['accordion', 'badge', 'button', 'dialog', 'scroll-area'],
    testFiles: ['shortcut-bindings-dialog/shortcut-bindings-dialog.component.spec.ts'],
  },
  tour: {
    name: 'tour',
    category: 'editor',
    description: 'Guided product tour highlighting elements with step-by-step popovers.',
    tags: ['tour', 'onboarding', 'walkthrough', 'guide', 'coachmark'],
    files: ['tour/index.ts', 'tour/tour.component.html', 'tour/tour.component.ts', 'tour/tour.utils.ts'],
    libFiles: ['i18n/common.locales.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'observers.ts'],
    dependencies: ['button'],
    testFiles: ['tour/tour.component.spec.ts', 'tour/tour.features.spec.ts'],
  },
  'comparison-slider': {
    name: 'comparison-slider',
    category: 'animation',
    description: 'Before/after slider that wipes between two overlaid images via a handle.',
    tags: ['comparison-slider', 'before-after', 'compare', 'slider', 'image'],
    files: ['comparison-slider/comparison-slider.component.html', 'comparison-slider/comparison-slider.component.ts', 'comparison-slider/comparison-slider.locales.ts', 'comparison-slider/index.ts'],
    libFiles: ['i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'observers.ts', 'touch.ts'],
    testFiles: ['comparison-slider/comparison-slider.component.spec.ts', 'comparison-slider/comparison-slider.interaction.spec.ts'],
  },
  sortable: {
    name: 'sortable',
    category: 'editor',
    description: 'Drag-and-drop sortable list with reordering, auto-scroll, and FLIP animation.',
    tags: ['sortable', 'drag-drop', 'reorder', 'list', 'dnd'],
    files: ['sortable/index.ts', 'sortable/sortable.component.html', 'sortable/sortable.component.ts', 'sortable/sortable.locales.ts', 'sortable/sortable.types.ts', 'sortable/sub/sortable-ghost.directive.ts', 'sortable/sub/sortable-item.component.html', 'sortable/sub/sortable-item.component.ts', 'sortable/sub/sortable-placeholder.directive.ts'],
    obsoleteFiles: ['sortable/sortable-locales.ts'],
    libFiles: ['auto-scroll.ts', 'flip.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'media.ts', 'sortable-aria-live.ts', 'sortable-registry.ts', 'touch.ts'],
    testFiles: ['sortable/sortable.component.spec.ts', 'sortable/sortable.nested.spec.ts'],
  },
  'context-menu-attach': {
    name: 'context-menu-attach',
    category: 'utility',
    description: 'Directive that attaches a context menu to any element via right-click or long-press.',
    tags: ['context-menu-attach', 'context-menu', 'right-click', 'directive', 'attach'],
    files: ['context-menu-attach.directive.ts'],
    libFiles: ['touch.ts'],
    dependencies: ['context-menu'],
    testFiles: ['context-menu-attach.directive.spec.ts'],
  },
  'tree-context-menu': {
    name: 'tree-context-menu',
    category: 'utility',
    description: 'Directive wiring a context menu to tree nodes for per-node right-click actions.',
    tags: ['tree-context-menu', 'tree', 'context-menu', 'right-click', 'directive'],
    files: ['tree-context-menu.directive.ts'],
    libFiles: ['touch.ts'],
    dependencies: ['context-menu'],
    testFiles: ['tree-context-menu.directive.spec.ts'],
    testDependencies: ['tree'],
  },
  'table-context-menu': {
    name: 'table-context-menu',
    category: 'utility',
    description: 'Directive wiring a context menu to table rows and headers for right-click actions.',
    tags: ['table-context-menu', 'table', 'context-menu', 'right-click', 'directive'],
    files: ['table-context-menu.directive.ts'],
    libFiles: ['touch.ts'],
    dependencies: ['context-menu'],
    testFiles: ['table-context-menu.directive.spec.ts'],
  },
  eyedropper: {
    name: 'eyedropper',
    category: 'form',
    description: 'Tool for sampling a color from anywhere on screen via the EyeDropper API.',
    tags: ['eyedropper', 'color', 'picker', 'sample', 'pipette'],
    files: ['eyedropper/eyedropper.component.html', 'eyedropper/eyedropper.component.ts', 'eyedropper/eyedropper.locales.ts', 'eyedropper/index.ts'],
    libFiles: ['color.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'ime.ts', 'overlay-stack.service.ts', 'touch.ts'],
    dependencies: ['icon'],
    testFiles: ['eyedropper/eyedropper.component.spec.ts'],
  },

  // ── Blocks (type:'block') ───────────────────────────────────────────────
  login: {
    name: 'login',
    type: 'block',
    files: ['login/index.ts', 'login/login.component.html', 'login/login.component.ts'],
    dependencies: ['button', 'card', 'checkbox', 'input', 'label'],
    category: 'auth',
    description: 'Email/password login page with a card layout, remember-me, Google sign-in, and a sign-up link.',
    tags: ['login', 'auth', 'sign-in', 'form'],
  },
  dashboard: {
    name: 'dashboard',
    type: 'block',
    files: ['dashboard/dashboard.component.html', 'dashboard/dashboard.component.ts', 'dashboard/index.ts'],
    dependencies: ['avatar', 'bar-chart', 'card', 'stat-card', 'table'],
    category: 'dashboard',
    description: 'Analytics dashboard with stat cards, a revenue bar chart, and a recent-activity table.',
    tags: ['dashboard', 'analytics', 'admin', 'stats', 'chart'],
  },
  'settings-profile': {
    name: 'settings-profile',
    type: 'block',
    files: ['settings-profile/index.ts', 'settings-profile/settings-profile.component.html', 'settings-profile/settings-profile.component.ts'],
    dependencies: ['avatar', 'button', 'card', 'input', 'label', 'separator', 'textarea'],
    category: 'settings',
    description: 'Profile settings form with an avatar, identity and contact fields, a bio, and save/cancel actions.',
    tags: ['settings', 'profile', 'form', 'account'],
  },
  pricing: {
    name: 'pricing',
    type: 'block',
    files: ['pricing/index.ts', 'pricing/pricing.component.html', 'pricing/pricing.component.ts'],
    dependencies: ['badge', 'button', 'card', 'icon', 'separator'],
    category: 'marketing',
    description: 'Responsive three-tier pricing section with feature lists, a highlighted plan, and CTAs.',
    tags: ['pricing', 'marketing', 'plans', 'landing'],
  },
  signup: {
    name: 'signup',
    type: 'block',
    files: ['signup/index.ts', 'signup/signup.component.html', 'signup/signup.component.ts'],
    dependencies: ['button', 'card', 'checkbox', 'input', 'label'],
    category: 'auth',
    description: 'Account registration page with name, email, password, a terms checkbox, and Google sign-up.',
    tags: ['signup', 'auth', 'register', 'form'],
  },
  'forgot-password': {
    name: 'forgot-password',
    type: 'block',
    files: ['forgot-password/forgot-password.component.html', 'forgot-password/forgot-password.component.ts', 'forgot-password/index.ts'],
    dependencies: ['button', 'card', 'input', 'label'],
    category: 'auth',
    description: 'Password-reset request page with an email field and a back-to-sign-in link.',
    tags: ['forgot-password', 'auth', 'reset', 'form'],
  },
  'settings-account': {
    name: 'settings-account',
    type: 'block',
    files: ['settings-account/index.ts', 'settings-account/settings-account.component.html', 'settings-account/settings-account.component.ts'],
    dependencies: ['alert', 'button', 'card', 'collapsible', 'icon', 'input', 'label', 'separator'],
    category: 'settings',
    description: 'Account settings page with email, a change-password section, and a danger-zone delete action.',
    tags: ['settings', 'account', 'security', 'form'],
  },
  hero: {
    name: 'hero',
    type: 'block',
    files: ['hero/hero.component.html', 'hero/hero.component.ts', 'hero/index.ts'],
    dependencies: ['badge', 'button'],
    category: 'marketing',
    description: 'Centered landing hero with an eyebrow badge, headline, subheading, and dual call-to-action buttons.',
    tags: ['hero', 'marketing', 'landing', 'cta'],
  },
  features: {
    name: 'features',
    type: 'block',
    files: ['features/features.component.html', 'features/features.component.ts', 'features/index.ts'],
    dependencies: ['card', 'icon'],
    category: 'marketing',
    description: 'Responsive feature grid of icon cards with titles and descriptions.',
    tags: ['features', 'marketing', 'landing', 'grid'],
  },
  faq: {
    name: 'faq',
    type: 'block',
    files: ['faq/faq.component.html', 'faq/faq.component.ts', 'faq/index.ts'],
    dependencies: ['accordion'],
    category: 'marketing',
    description: 'Frequently-asked-questions section built on an accordion with expandable answers.',
    tags: ['faq', 'marketing', 'accordion', 'support'],
  },
  'copy-to': {
    name: 'copy-to',
    category: 'utility',
    description: 'Directive that copies a string to the clipboard on click and shows a localized "Copied!" indicator.',
    tags: ['copy', 'clipboard', 'directive', 'copy-to-clipboard'],
    files: ['copy-to.directive.ts'],
    libFiles: ['i18n/common.locales.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'media.ts'],
    testFiles: ['copy-to.directive.spec.ts'],
    obsoleteFiles: ['directives/copy-to.directive.ts', 'directives/copy-to.directive.spec.ts'],
  },
  'card-accordion': {
    name: 'card-accordion',
    category: 'utility',
    description: 'Collapsible sections styled as elevated cards, with a header, optional actions, and a smooth height animation.',
    tags: ['accordion', 'card', 'collapse', 'expand', 'disclosure'],
    files: ['card-accordion/card-accordion.component.css', 'card-accordion/card-accordion.component.html', 'card-accordion/card-accordion.component.ts', 'card-accordion/index.ts', 'card-accordion/sub/card-accordion-actions.component.ts', 'card-accordion/sub/card-accordion-content.component.css', 'card-accordion/sub/card-accordion-content.component.html', 'card-accordion/sub/card-accordion-content.component.ts', 'card-accordion/sub/card-accordion-item.component.css', 'card-accordion/sub/card-accordion-item.component.html', 'card-accordion/sub/card-accordion-item.component.ts', 'card-accordion/sub/card-accordion-trigger.component.css', 'card-accordion/sub/card-accordion-trigger.component.html', 'card-accordion/sub/card-accordion-trigger.component.ts'],
    dependencies: ['accordion', 'skeleton'],
    testFiles: ['card-accordion/card-accordion.component.spec.ts'],
  },
  'data-table-range-chart': {
    name: 'data-table-range-chart',
    category: 'charts',
    description: 'Dialog that visualizes a data table\'s selected range as a bar, pie, or stacked bar chart.',
    tags: ['data-table-range-chart', 'chart', 'range', 'dialog', 'visualization'],
    files: ['data-table-range-chart/data-table-range-chart.component.html', 'data-table-range-chart/data-table-range-chart.component.ts', 'data-table-range-chart/data-table-range-chart.locales.ts'],
    libFiles: ['chart.types.ts', 'i18n/common.locales.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts'],
    dependencies: ['bar-chart', 'button', 'dialog', 'pie-chart', 'stacked-bar-chart'],
    testFiles: ['data-table-range-chart/data-table-range-chart.component.spec.ts'],
  },
  'chart-tooltip': {
    name: 'chart-tooltip',
    category: 'charts',
    description: 'Reusable positioned tooltip for chart hover details.',
    tags: ['chart', 'tooltip', 'overlay'],
    files: ['chart-tooltip/chart-tooltip.component.html', 'chart-tooltip/chart-tooltip.component.ts', 'chart-tooltip/index.ts'],
    testFiles: ['chart-tooltip/chart-tooltip.component.spec.ts'],
  },
  'chart-legend': {
    name: 'chart-legend',
    category: 'charts',
    description: 'Interactive chart legend with series show/hide toggling.',
    tags: ['chart', 'legend', 'interactive'],
    files: ['chart-legend/chart-legend.component.html', 'chart-legend/chart-legend.component.ts', 'chart-legend/index.ts'],
    libFiles: ['chart.types.ts'],
    testFiles: ['chart-legend/chart-legend.component.spec.ts'],
  },
  'chart-brush': {
    name: 'chart-brush',
    category: 'charts',
    description: 'Zoom, pan, and brush selection overlay for dense cartesian charts.',
    tags: ['chart', 'brush', 'zoom', 'pan'],
    files: ['chart-brush/chart-brush.component.html', 'chart-brush/chart-brush.component.ts', 'chart-brush/chart-brush.locales.ts', 'chart-brush/index.ts'],
    libFiles: ['chart-interaction.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'touch.ts'],
    testFiles: ['chart-brush/chart-brush.component.spec.ts', 'chart-brush/chart-brush.dom.spec.ts'],
  },
  'line-chart': {
    name: 'line-chart',
    category: 'charts',
    description: 'Multi-series line chart with crosshair, hover tooltip, smoothing curves, and a clickable legend that toggles series.',
    tags: ['line-chart', 'line', 'chart', 'time-series', 'trend'],
    files: ['line-chart/index.ts', 'line-chart/line-chart.component.html', 'line-chart/line-chart.component.ts', 'line-chart/line-chart.locales.ts'],
    libFiles: ['chart-interaction.ts', 'chart-path.ts', 'chart-responsive.ts', 'chart-scale.ts', 'chart.types.ts', 'chart.utils.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'observers.ts'],
    dependencies: ['chart-legend', 'chart-tooltip'],
    testFiles: ['line-chart/line-chart.component.spec.ts'],
  },
  'area-chart': {
    name: 'area-chart',
    category: 'charts',
    description: 'Area chart with optional stacking (absolute or percent), smoothing curves, crosshair, and an interactive legend.',
    tags: ['area-chart', 'area', 'stacked-area', 'chart', 'trend'],
    files: ['area-chart/area-chart.component.html', 'area-chart/area-chart.component.ts', 'area-chart/area-chart.locales.ts', 'area-chart/index.ts'],
    libFiles: ['chart-interaction.ts', 'chart-path.ts', 'chart-responsive.ts', 'chart-scale.ts', 'chart.types.ts', 'chart.utils.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'observers.ts'],
    dependencies: ['chart-legend', 'chart-tooltip'],
    testFiles: ['area-chart/area-chart.component.spec.ts'],
  },
  'combo-chart': {
    name: 'combo-chart',
    category: 'charts',
    description: 'Combined bar + line chart with a dual axis and optional cumulative Pareto line.',
    tags: ['combo-chart', 'pareto', 'bar', 'line', 'dual-axis', 'chart'],
    files: ['combo-chart/combo-chart.component.html', 'combo-chart/combo-chart.component.ts', 'combo-chart/combo-chart.locales.ts', 'combo-chart/index.ts'],
    libFiles: ['chart-interaction.ts', 'chart-path.ts', 'chart-responsive.ts', 'chart-scale.ts', 'chart.types.ts', 'chart.utils.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'observers.ts'],
    dependencies: ['chart-legend', 'chart-tooltip'],
    testFiles: ['combo-chart/combo-chart.component.spec.ts'],
  },
  'scatter-chart': {
    name: 'scatter-chart',
    category: 'charts',
    description: 'Scatter plot over continuous x/y axes with nearest-point hover tooltip and an interactive legend.',
    tags: ['scatter-chart', 'scatter', 'xy', 'correlation', 'chart'],
    files: ['scatter-chart/index.ts', 'scatter-chart/scatter-chart.component.html', 'scatter-chart/scatter-chart.component.ts', 'scatter-chart/scatter-chart.locales.ts'],
    libFiles: ['chart-interaction.ts', 'chart-responsive.ts', 'chart-scale.ts', 'chart.types.ts', 'chart.utils.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'observers.ts'],
    dependencies: ['chart-legend', 'chart-tooltip'],
    testFiles: ['scatter-chart/scatter-chart.component.spec.ts'],
  },
  'bubble-chart': {
    name: 'bubble-chart',
    category: 'charts',
    description: 'Scatter plot with a third dimension encoded as area-proportional bubble size.',
    tags: ['bubble-chart', 'bubble', 'xy', 'scatter', 'chart'],
    files: ['bubble-chart/bubble-chart.component.html', 'bubble-chart/bubble-chart.component.ts', 'bubble-chart/bubble-chart.locales.ts', 'bubble-chart/index.ts'],
    libFiles: ['chart-interaction.ts', 'chart-responsive.ts', 'chart-scale.ts', 'chart.types.ts', 'chart.utils.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'observers.ts'],
    dependencies: ['chart-legend', 'chart-tooltip'],
    testFiles: ['bubble-chart/bubble-chart.component.spec.ts'],
  },
  'gauge-chart': {
    name: 'gauge-chart',
    category: 'charts',
    description: 'Radial gauge for a single KPI with colored threshold zones and a semicircular value arc.',
    tags: ['gauge-chart', 'gauge', 'kpi', 'radial', 'chart'],
    files: ['gauge-chart/gauge-chart.component.html', 'gauge-chart/gauge-chart.component.ts', 'gauge-chart/gauge-chart.locales.ts', 'gauge-chart/index.ts'],
    libFiles: ['chart.types.ts', 'chart.utils.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts'],
    testFiles: ['gauge-chart/gauge-chart.component.spec.ts'],
  },
  'bullet-chart': {
    name: 'bullet-chart',
    category: 'charts',
    description: 'Compact linear KPI bar with qualitative range bands and a target marker.',
    tags: ['bullet-chart', 'bullet', 'kpi', 'target', 'chart'],
    files: ['bullet-chart/bullet-chart.component.html', 'bullet-chart/bullet-chart.component.ts', 'bullet-chart/bullet-chart.locales.ts', 'bullet-chart/index.ts'],
    libFiles: ['chart-responsive.ts', 'chart-scale.ts', 'chart.types.ts', 'chart.utils.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'observers.ts'],
    testFiles: ['bullet-chart/bullet-chart.component.spec.ts'],
  },
  histogram: {
    name: 'histogram',
    category: 'charts',
    description: 'Distribution of a raw numeric sample, auto-binned with the Sturges rule, or with an explicit bin count or bin edges.',
    tags: ['histogram', 'distribution', 'bins', 'statistics', 'chart'],
    files: ['histogram/histogram.component.html', 'histogram/histogram.component.ts', 'histogram/histogram.locales.ts', 'histogram/histogram.types.ts', 'histogram/histogram.utils.ts', 'histogram/index.ts'],
    libFiles: ['chart-responsive.ts', 'chart-scale.ts', 'chart.types.ts', 'chart.utils.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'observers.ts'],
    dependencies: ['chart-tooltip'],
  },
  boxplot: {
    name: 'boxplot',
    category: 'charts',
    description: 'Quartile summary per group: box, median, 1.5xIQR whiskers and outlier points, from raw values or pre-computed stats.',
    tags: ['boxplot', 'box-plot', 'quartiles', 'distribution', 'statistics', 'chart'],
    files: ['boxplot/boxplot.component.html', 'boxplot/boxplot.component.ts', 'boxplot/boxplot.locales.ts', 'boxplot/boxplot.types.ts', 'boxplot/boxplot.utils.ts', 'boxplot/index.ts'],
    libFiles: ['chart-responsive.ts', 'chart-scale.ts', 'chart.types.ts', 'chart.utils.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'observers.ts'],
    dependencies: ['chart-tooltip'],
  },
  candlestick: {
    name: 'candlestick',
    category: 'charts',
    description: 'OHLC price chart with bodies and high/low wicks, on an ordinal axis that closes weekend gaps or a continuous time axis.',
    tags: ['candlestick', 'ohlc', 'finance', 'stock', 'chart'],
    files: ['candlestick/candlestick.component.html', 'candlestick/candlestick.component.ts', 'candlestick/candlestick.locales.ts', 'candlestick/candlestick.types.ts', 'candlestick/candlestick.utils.ts', 'candlestick/index.ts'],
    libFiles: ['chart-responsive.ts', 'chart-scale.ts', 'chart.types.ts', 'chart.utils.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'observers.ts'],
    dependencies: ['chart-tooltip'],
  },
  treemap: {
    name: 'treemap',
    category: 'charts',
    description: 'Hierarchical part-to-whole as nested area, squarified so rectangles stay near square and labels fit.',
    tags: ['treemap', 'hierarchy', 'part-to-whole', 'squarified', 'chart'],
    files: ['treemap/index.ts', 'treemap/treemap.component.html', 'treemap/treemap.component.ts', 'treemap/treemap.locales.ts', 'treemap/treemap.types.ts', 'treemap/treemap.utils.ts'],
    libFiles: ['chart-responsive.ts', 'chart.types.ts', 'chart.utils.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'observers.ts'],
    dependencies: ['chart-tooltip'],
  },
  'radar-chart': {
    name: 'radar-chart',
    category: 'charts',
    description: 'Radar (spider) chart comparing multiple series across shared axes, with an interactive legend.',
    tags: ['radar-chart', 'radar', 'spider', 'chart', 'comparison'],
    files: ['radar-chart/index.ts', 'radar-chart/radar-chart.component.html', 'radar-chart/radar-chart.component.ts', 'radar-chart/radar-chart.locales.ts'],
    libFiles: ['chart-polar.ts', 'chart.types.ts', 'chart.utils.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts'],
    dependencies: ['chart-legend', 'chart-tooltip'],
    testFiles: ['radar-chart/radar-chart.component.spec.ts'],
  },
  heatmap: {
    name: 'heatmap',
    category: 'charts',
    description: 'Grid heatmap with a sequential color scale, cell tooltips, and a gradient legend.',
    tags: ['heatmap', 'matrix', 'grid', 'chart', 'density'],
    files: ['heatmap/heatmap.component.html', 'heatmap/heatmap.component.ts', 'heatmap/heatmap.locales.ts', 'heatmap/index.ts'],
    libFiles: ['chart-color-scale.ts', 'chart-responsive.ts', 'chart-scale.ts', 'chart.types.ts', 'chart.utils.ts', 'color.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'observers.ts'],
    dependencies: ['chart-tooltip'],
    testFiles: ['heatmap/heatmap.component.spec.ts'],
  },
  'calendar-heatmap': {
    name: 'calendar-heatmap',
    category: 'charts',
    description: 'GitHub-style contribution calendar: days as cells colored by value, with tooltips.',
    tags: ['calendar-heatmap', 'calendar', 'contributions', 'heatmap', 'chart'],
    files: ['calendar-heatmap/calendar-heatmap.component.html', 'calendar-heatmap/calendar-heatmap.component.ts', 'calendar-heatmap/calendar-heatmap.locales.ts', 'calendar-heatmap/index.ts'],
    libFiles: ['chart-color-scale.ts', 'chart-responsive.ts', 'chart-scale.ts', 'chart.types.ts', 'chart.utils.ts', 'color.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'observers.ts'],
    dependencies: ['chart-tooltip'],
    testFiles: ['calendar-heatmap/calendar-heatmap.component.spec.ts'],
  },
  'funnel-chart': {
    name: 'funnel-chart',
    category: 'charts',
    description: 'Conversion funnel of narrowing stages with per-stage percentages and tooltips.',
    tags: ['funnel-chart', 'funnel', 'conversion', 'chart', 'stages'],
    files: ['funnel-chart/funnel-chart.component.html', 'funnel-chart/funnel-chart.component.ts', 'funnel-chart/funnel-chart.locales.ts', 'funnel-chart/index.ts'],
    libFiles: ['chart-responsive.ts', 'chart.types.ts', 'chart.utils.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'observers.ts'],
    dependencies: ['chart-tooltip'],
    testFiles: ['funnel-chart/funnel-chart.component.spec.ts'],
  },
  'waterfall-chart': {
    name: 'waterfall-chart',
    category: 'charts',
    description: 'Waterfall chart of running totals with floating bars, connectors, and total columns.',
    tags: ['waterfall-chart', 'waterfall', 'bridge', 'chart', 'running-total'],
    files: ['waterfall-chart/index.ts', 'waterfall-chart/waterfall-chart.component.html', 'waterfall-chart/waterfall-chart.component.ts', 'waterfall-chart/waterfall-chart.locales.ts'],
    libFiles: ['chart-interaction.ts', 'chart-responsive.ts', 'chart-scale.ts', 'chart.types.ts', 'chart.utils.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'observers.ts'],
    dependencies: ['chart-tooltip'],
    testFiles: ['waterfall-chart/waterfall-chart.component.spec.ts'],
  },
  'rich-text-editor/actions': {
    name: 'rich-text-editor/actions',
    type: 'addon',
    parent: 'rich-text-editor',
    category: 'editor',
    description: 'Attach premade click/hover actions to text and images; dev-defined callbacks fire on the rendered HTML.',
    tags: ['rich-text', 'actions', 'hover-card', 'dialog', 'interactive', 'addon'],
    files: ['rich-text-editor/addons/actions/actions-runtime.ts', 'rich-text-editor/addons/actions/index.ts', 'rich-text-editor/addons/actions/presets/hover-card.preset.ts', 'rich-text-editor/addons/actions/presets/index.ts', 'rich-text-editor/addons/actions/presets/linked-preview-dialog.preset.ts', 'rich-text-editor/addons/actions/presets/open-dialog.preset.ts', 'rich-text-editor/addons/actions/presets/preset-overlay.utils.ts', 'rich-text-editor/addons/actions/rich-text-actions-bind.directive.ts', 'rich-text-editor/addons/actions/rich-text-actions-dialog.component.html', 'rich-text-editor/addons/actions/rich-text-actions-dialog.component.ts', 'rich-text-editor/addons/actions/rich-text-actions-form.component.html', 'rich-text-editor/addons/actions/rich-text-actions-form.component.ts', 'rich-text-editor/addons/actions/rich-text-actions-popover.component.html', 'rich-text-editor/addons/actions/rich-text-actions-popover.component.ts', 'rich-text-editor/addons/actions/rich-text-actions.directive.ts', 'rich-text-editor/addons/actions/rich-text-actions.locales.ts', 'rich-text-editor/addons/actions/rich-text-actions.serializer.ts', 'rich-text-editor/addons/actions/rich-text-actions.types.ts'],
    libFiles: ['addon-slots.ts', 'i18n/common.locales.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'parsers/image-validator.ts', 'parsers/svg-sanitizer.ts', 'theme-presets.ts'],
    dependencies: ['button', 'dialog', 'rich-text-editor'],
    testFiles: ['rich-text-editor/addons/actions/actions-runtime.spec.ts', 'rich-text-editor/addons/actions/presets/hover-card.preset.spec.ts', 'rich-text-editor/addons/actions/presets/linked-preview-dialog.preset.spec.ts', 'rich-text-editor/addons/actions/presets/open-dialog.preset.spec.ts', 'rich-text-editor/addons/actions/presets/preset-overlay.utils.spec.ts', 'rich-text-editor/addons/actions/rich-text-actions-bind.directive.spec.ts', 'rich-text-editor/addons/actions/rich-text-actions-dialog.component.spec.ts', 'rich-text-editor/addons/actions/rich-text-actions-form.component.spec.ts', 'rich-text-editor/addons/actions/rich-text-actions-popover.component.spec.ts', 'rich-text-editor/addons/actions/rich-text-actions.directive.spec.ts', 'rich-text-editor/addons/actions/rich-text-actions.serializer.spec.ts'],
    requiresBaseFiles: ['rich-text-editor/rich-text-editor.host.ts', 'rich-text-editor/rich-text-sanitizer.service.ts', 'rich-text-editor/rich-text-markdown.service.ts', 'rich-text-editor/rich-text-command-registry.service.ts'],
    attach: {
      import: "RichTextActionsDirective from './ui/rich-text-editor/addons/actions'",
      selector: 'uiRteActions',
    },
  },
  'rich-text-editor/emoji': {
    name: 'rich-text-editor/emoji',
    type: 'addon',
    parent: 'rich-text-editor',
    category: 'editor',
    description: 'Emoji picker toolbar button for the rich text editor; inserts the picked emoji at the caret.',
    tags: ['rich-text', 'emoji', 'picker', 'toolbar', 'addon'],
    files: ['rich-text-editor/addons/emoji/index.ts', 'rich-text-editor/addons/emoji/rich-text-emoji-button.component.html', 'rich-text-editor/addons/emoji/rich-text-emoji-button.component.ts', 'rich-text-editor/addons/emoji/rich-text-emoji.context.ts', 'rich-text-editor/addons/emoji/rich-text-emoji.directive.ts', 'rich-text-editor/addons/emoji/rich-text-emoji.locales.ts'],
    libFiles: ['addon-slots.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts'],
    dependencies: ['emoji-picker', 'rich-text-editor'],
    testFiles: ['rich-text-editor/addons/emoji/rich-text-emoji-button.component.spec.ts', 'rich-text-editor/addons/emoji/rich-text-emoji.directive.spec.ts'],
    requiresBaseFiles: ['rich-text-editor/rich-text-editor.host.ts'],
    breaking: [
      { kind: 'input', from: '[uiRteEmojiOrder] on <ui-rich-text-editor uiRteEmoji>', to: '[uiRteEmoji]="{ order }"', note: 'The enable attribute now also tunes the addon (RichTextAddonOptions): a bare `uiRteEmoji` keeps the defaults, `[uiRteEmoji]="false"` turns it off, `[uiRteEmoji]="{ order }"` overrides the fields you name.', on: 'ui-rich-text-editor', codemod: 'input-merge', merge: { into: 'uiRteEmoji', keys: { uiRteEmojiOrder: 'order' } } },
    ],
    attach: {
      import: "RichTextEmojiDirective from './ui/rich-text-editor/addons/emoji'",
      selector: 'uiRteEmoji',
    },
  },
  'rich-text-editor/slash-commands': {
    name: 'rich-text-editor/slash-commands',
    type: 'addon',
    parent: 'rich-text-editor',
    category: 'editor',
    description: 'Slash-command ("/") menu for the rich text editor; type / to open a filterable command palette at the caret.',
    tags: ['rich-text', 'slash', 'commands', 'menu', 'addon'],
    files: ['rich-text-editor/addons/slash-commands/index.ts', 'rich-text-editor/addons/slash-commands/rich-text-slash-commands-menu.component.html', 'rich-text-editor/addons/slash-commands/rich-text-slash-commands-menu.component.ts', 'rich-text-editor/addons/slash-commands/rich-text-slash-commands.defaults.ts', 'rich-text-editor/addons/slash-commands/rich-text-slash-commands.directive.ts', 'rich-text-editor/addons/slash-commands/rich-text-slash-commands.locales.ts', 'rich-text-editor/addons/slash-commands/rich-text-slash-commands.utils.ts', 'rich-text-editor/rich-text-lines.ts'],
    libFiles: ['addon-slots.ts', 'caret-context.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'theme-presets.ts'],
    dependencies: ['rich-text-editor'],
    testFiles: ['rich-text-editor/addons/slash-commands/rich-text-slash-commands-menu.component.spec.ts', 'rich-text-editor/addons/slash-commands/rich-text-slash-commands.defaults.spec.ts', 'rich-text-editor/addons/slash-commands/rich-text-slash-commands.directive.spec.ts', 'rich-text-editor/addons/slash-commands/rich-text-slash-commands.utils.spec.ts', 'rich-text-editor/barrel.spec.ts', 'rich-text-editor/rich-text-command-registry.service.spec.ts', 'rich-text-editor/rich-text-editor.component.spec.ts', 'rich-text-editor/rich-text-editor.validators.spec.ts', 'rich-text-editor/rich-text-find.utils.spec.ts', 'rich-text-editor/rich-text-input-rules.spec.ts', 'rich-text-editor/rich-text-lines.spec.ts', 'rich-text-editor/rich-text-markdown.roundtrip.spec.ts', 'rich-text-editor/rich-text-markdown.service.spec.ts', 'rich-text-editor/rich-text-paste-normalizer.service.spec.ts', 'rich-text-editor/rich-text-resource-policy.spec.ts', 'rich-text-editor/rich-text-sanitizer.service.spec.ts'],
    requiresBaseFiles: ['rich-text-editor/rich-text-editor.host.ts', 'rich-text-editor/rich-text-command-registry.service.ts'],
    attach: {
      import: "RichTextSlashCommandsDirective from './ui/rich-text-editor/addons/slash-commands'",
      selector: 'uiRteSlashCommands',
    },
  },
  'rich-text-editor/history': {
    name: 'rich-text-editor/history',
    type: 'addon',
    parent: 'rich-text-editor',
    category: 'editor',
    description: 'Revision-history UI for the rich text editor: a Revisions button, panel, preview dialog, and browser dialog to jump between snapshots.',
    tags: ['rich-text', 'history', 'revisions', 'undo', 'addon'],
    files: ['rich-text-editor/addons/history/index.ts', 'rich-text-editor/addons/history/rich-text-history-panel.component.html', 'rich-text-editor/addons/history/rich-text-history-panel.component.ts', 'rich-text-editor/addons/history/rich-text-history.directive.ts', 'rich-text-editor/addons/history/rich-text-history.locales.ts', 'rich-text-editor/rich-text-lines.ts', 'rich-text-editor/rich-text-resource-policy.ts', 'rich-text-editor/rich-text-sanitizer.service.ts'],
    libFiles: ['i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'parsers/image-validator.ts', 'parsers/svg-sanitizer.ts'],
    dependencies: ['button', 'dialog', 'popover', 'rich-text-editor', 'scroll-area'],
    testFiles: ['rich-text-editor/addons/history/rich-text-history-panel.component.spec.ts', 'rich-text-editor/addons/history/rich-text-history.directive.spec.ts', 'rich-text-editor/barrel.spec.ts', 'rich-text-editor/rich-text-command-registry.service.spec.ts', 'rich-text-editor/rich-text-editor.component.spec.ts', 'rich-text-editor/rich-text-editor.validators.spec.ts', 'rich-text-editor/rich-text-find.utils.spec.ts', 'rich-text-editor/rich-text-input-rules.spec.ts', 'rich-text-editor/rich-text-lines.spec.ts', 'rich-text-editor/rich-text-markdown.roundtrip.spec.ts', 'rich-text-editor/rich-text-markdown.service.spec.ts', 'rich-text-editor/rich-text-paste-normalizer.service.spec.ts', 'rich-text-editor/rich-text-resource-policy.spec.ts', 'rich-text-editor/rich-text-sanitizer.service.spec.ts'],
    requiresBaseFiles: ['rich-text-editor/rich-text-editor.host.ts'],
    breaking: [
      { kind: 'input', from: '[uiRteHistoryButton] on <ui-rich-text-editor uiRteHistory>', to: '[uiRteHistory]="{ toolbar }"', note: 'The enable attribute now also tunes the addon (RichTextAddonOptions): a bare `uiRteHistory` keeps the defaults, `[uiRteHistory]="false"` turns it off, `[uiRteHistory]="{ toolbar }"` overrides the fields you name.', on: 'ui-rich-text-editor', codemod: 'input-merge', merge: { into: 'uiRteHistory', keys: { uiRteHistoryButton: 'toolbar' } } },
    ],
    attach: {
      import: "RichTextHistoryDirective from './ui/rich-text-editor/addons/history'",
      selector: 'uiRteHistory',
    },
  },
  'rich-text-editor/colors': {
    name: 'rich-text-editor/colors',
    type: 'addon',
    parent: 'rich-text-editor',
    category: 'editor',
    description: 'Text-colour and highlight-colour toolbar buttons for the rich text editor; applies inline colour styles to the selection.',
    tags: ['rich-text', 'color', 'highlight', 'toolbar', 'addon'],
    files: ['rich-text-editor/addons/colors/index.ts', 'rich-text-editor/addons/colors/rich-text-colors-button.component.html', 'rich-text-editor/addons/colors/rich-text-colors-button.component.ts', 'rich-text-editor/addons/colors/rich-text-colors.context.ts', 'rich-text-editor/addons/colors/rich-text-colors.directive.ts', 'rich-text-editor/addons/colors/rich-text-colors.locales.ts'],
    libFiles: ['addon-slots.ts', 'color.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts'],
    dependencies: ['color-picker', 'popover', 'rich-text-editor'],
    testFiles: ['rich-text-editor/addons/colors/rich-text-colors-button.component.spec.ts', 'rich-text-editor/addons/colors/rich-text-colors.directive.spec.ts'],
    requiresBaseFiles: ['rich-text-editor/rich-text-editor.host.ts'],
    breaking: [
      { kind: 'input', from: '[uiRteColorsOrder] on <ui-rich-text-editor uiRteColors>', to: '[uiRteColors]="{ order }"', note: 'The enable attribute now also tunes the addon (RichTextAddonOptions): a bare `uiRteColors` keeps the defaults, `[uiRteColors]="false"` turns it off, `[uiRteColors]="{ order }"` overrides the fields you name.', on: 'ui-rich-text-editor', codemod: 'input-merge', merge: { into: 'uiRteColors', keys: { uiRteColorsOrder: 'order' } } },
    ],
    attach: {
      import: "RichTextColorsDirective from './ui/rich-text-editor/addons/colors'",
      selector: 'uiRteColors',
    },
  },
  'rich-text-editor/typography': {
    name: 'rich-text-editor/typography',
    type: 'addon',
    parent: 'rich-text-editor',
    category: 'editor',
    description: 'Font-size and font-family toolbar dropdowns for the rich text editor; applies inline font styles to the selection.',
    tags: ['rich-text', 'font', 'typography', 'toolbar', 'addon'],
    files: ['rich-text-editor/addons/typography/index.ts', 'rich-text-editor/addons/typography/rich-text-typography-button.component.html', 'rich-text-editor/addons/typography/rich-text-typography-button.component.ts', 'rich-text-editor/addons/typography/rich-text-typography.context.ts', 'rich-text-editor/addons/typography/rich-text-typography.directive.ts', 'rich-text-editor/addons/typography/rich-text-typography.locales.ts'],
    libFiles: ['addon-slots.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts'],
    dependencies: ['autocomplete', 'popover', 'rich-text-editor'],
    testFiles: ['rich-text-editor/addons/typography/rich-text-typography.directive.spec.ts'],
    requiresBaseFiles: ['rich-text-editor/rich-text-editor.host.ts'],
    breaking: [
      { kind: 'input', from: '[uiRteTypographyOrder] on <ui-rich-text-editor uiRteTypography>', to: '[uiRteTypography]="{ order }"', note: 'The enable attribute now also tunes the addon (RichTextAddonOptions): a bare `uiRteTypography` keeps the defaults, `[uiRteTypography]="false"` turns it off, `[uiRteTypography]="{ order }"` overrides the fields you name.', on: 'ui-rich-text-editor', codemod: 'input-merge', merge: { into: 'uiRteTypography', keys: { uiRteTypographyOrder: 'order' } } },
    ],
    attach: {
      import: "RichTextTypographyDirective from './ui/rich-text-editor/addons/typography'",
      selector: 'uiRteTypography',
    },
  },
  'rich-text-editor/links': {
    name: 'rich-text-editor/links',
    type: 'addon',
    parent: 'rich-text-editor',
    category: 'editor',
    description: 'Link insert/edit for the rich text editor: toolbar popover, Ctrl+K, /link command, and click-to-edit with remove on existing links.',
    tags: ['rich-text', 'link', 'anchor', 'toolbar', 'addon'],
    files: ['rich-text-editor/addons/links/index.ts', 'rich-text-editor/addons/links/rich-text-links-button.component.html', 'rich-text-editor/addons/links/rich-text-links-button.component.ts', 'rich-text-editor/addons/links/rich-text-links-form.component.html', 'rich-text-editor/addons/links/rich-text-links-form.component.ts', 'rich-text-editor/addons/links/rich-text-links.context.ts', 'rich-text-editor/addons/links/rich-text-links.directive.ts', 'rich-text-editor/addons/links/rich-text-links.locales.ts'],
    libFiles: ['addon-slots.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'theme-presets.ts'],
    dependencies: ['button', 'popover', 'rich-text-editor'],
    testFiles: ['rich-text-editor/addons/links/rich-text-links-button.component.spec.ts', 'rich-text-editor/addons/links/rich-text-links-form.component.spec.ts', 'rich-text-editor/addons/links/rich-text-links.directive.spec.ts'],
    requiresBaseFiles: ['rich-text-editor/rich-text-editor.host.ts', 'rich-text-editor/rich-text-sanitizer.service.ts'],
    breaking: [
      { kind: 'input', from: '[uiRteLinksOrder] + [uiRteLinksToolbar] + [uiRteLinksSlashCommand] on <ui-rich-text-editor uiRteLinks>', to: '[uiRteLinks]="{ order, slashCommand, toolbar }"', note: 'The enable attribute now also tunes the addon (RichTextAddonOptions): a bare `uiRteLinks` keeps the defaults, `[uiRteLinks]="false"` turns it off, `[uiRteLinks]="{ order, slashCommand, toolbar }"` overrides the fields you name.', on: 'ui-rich-text-editor', codemod: 'input-merge', merge: { into: 'uiRteLinks', keys: { uiRteLinksOrder: 'order', uiRteLinksToolbar: 'toolbar', uiRteLinksSlashCommand: 'slashCommand' } } },
    ],
    attach: {
      import: "RichTextLinksDirective from './ui/rich-text-editor/addons/links'",
      selector: 'uiRteLinks',
    },
  },
  'rich-text-editor/tables': {
    name: 'rich-text-editor/tables',
    type: 'addon',
    parent: 'rich-text-editor',
    category: 'editor',
    description: 'Table insert for the rich text editor: a toolbar button and 8x8 grid picker that inserts an empty table at the caret.',
    tags: ['rich-text', 'table', 'grid', 'toolbar', 'addon'],
    files: ['rich-text-editor/addons/tables/index.ts', 'rich-text-editor/addons/tables/rich-text-tables-button.component.html', 'rich-text-editor/addons/tables/rich-text-tables-button.component.ts', 'rich-text-editor/addons/tables/rich-text-tables.context.ts', 'rich-text-editor/addons/tables/rich-text-tables.directive.ts', 'rich-text-editor/addons/tables/rich-text-tables.locales.ts'],
    libFiles: ['addon-slots.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts'],
    dependencies: ['popover', 'rich-text-editor'],
    testFiles: ['rich-text-editor/addons/tables/rich-text-tables-button.component.spec.ts', 'rich-text-editor/addons/tables/rich-text-tables.directive.spec.ts'],
    requiresBaseFiles: ['rich-text-editor/rich-text-editor.host.ts'],
    breaking: [
      { kind: 'input', from: '[uiRteTablesOrder] on <ui-rich-text-editor uiRteTables>', to: '[uiRteTables]="{ order }"', note: 'The enable attribute now also tunes the addon (RichTextAddonOptions): a bare `uiRteTables` keeps the defaults, `[uiRteTables]="false"` turns it off, `[uiRteTables]="{ order }"` overrides the fields you name.', on: 'ui-rich-text-editor', codemod: 'input-merge', merge: { into: 'uiRteTables', keys: { uiRteTablesOrder: 'order' } } },
    ],
    attach: {
      import: "RichTextTablesDirective from './ui/rich-text-editor/addons/tables'",
      selector: 'uiRteTables',
    },
  },
  'rich-text-editor/images': {
    name: 'rich-text-editor/images',
    type: 'addon',
    parent: 'rich-text-editor',
    category: 'editor',
    description: 'Image support for the rich text editor: toolbar insert popover, paste/drag-drop, upload + auto-upload pipeline, and a resize/align overlay.',
    tags: ['rich-text', 'image', 'upload', 'resize', 'toolbar', 'addon'],
    files: ['rich-text-editor/addons/images/index.ts', 'rich-text-editor/addons/images/rich-text-images-button.component.html', 'rich-text-editor/addons/images/rich-text-images-button.component.ts', 'rich-text-editor/addons/images/rich-text-images-overlay.component.html', 'rich-text-editor/addons/images/rich-text-images-overlay.component.ts', 'rich-text-editor/addons/images/rich-text-images-resizer.component.html', 'rich-text-editor/addons/images/rich-text-images-resizer.component.ts', 'rich-text-editor/addons/images/rich-text-images.context.ts', 'rich-text-editor/addons/images/rich-text-images.directive.ts', 'rich-text-editor/addons/images/rich-text-images.locales.ts', 'rich-text-editor/addons/images/rich-text-images.utils.ts'],
    libFiles: ['addon-slots.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'parsers/image-validator.ts', 'touch.ts'],
    dependencies: ['button', 'popover', 'rich-text-editor'],
    testFiles: ['rich-text-editor/addons/images/rich-text-images-button.component.spec.ts', 'rich-text-editor/addons/images/rich-text-images-overlay.component.spec.ts', 'rich-text-editor/addons/images/rich-text-images-resizer.component.spec.ts', 'rich-text-editor/addons/images/rich-text-images.directive.spec.ts', 'rich-text-editor/addons/images/rich-text-images.utils.spec.ts'],
    requiresBaseFiles: ['rich-text-editor/rich-text-editor.host.ts', 'rich-text-editor/rich-text-sanitizer.service.ts', 'rich-text-editor/rich-text-paste-normalizer.service.ts'],
    breaking: [
      { kind: 'input', from: '[uiRteImagesUploader] + [uiRteImagesAutoUpload] + [uiRteImagesSources] on <ui-rich-text-editor uiRteImages>', to: '[uiRteImagesUpload]="{ uploader, auto, sources }"', note: 'One RichTextImagesUploadOptions object; unset fields keep the defaults (no uploader, auto false, sources all).', on: 'ui-rich-text-editor', codemod: 'input-merge', merge: { into: 'uiRteImagesUpload', keys: { uiRteImagesUploader: 'uploader', uiRteImagesAutoUpload: 'auto', uiRteImagesSources: 'sources' } } },
      { kind: 'input', from: '[uiRteImagesResize] + [uiRteImagesAlignment] + [uiRteImagesDefaultWidth] + [uiRteImagesDefaultHeight] + [uiRteImagesDefaultAlignment] + [uiRteImagesMinWidth] + [uiRteImagesMaxWidth] + [uiRteImagesLockAspectRatio] on <ui-rich-text-editor uiRteImages>', to: '[uiRteImagesLayout]="{ resize, alignment, defaultWidth, defaultHeight, defaultAlignment, minWidth, maxWidth, lockAspectRatio }"', note: 'One RichTextImagesLayoutOptions object; unset fields keep the defaults (resize and alignment on, inline, minWidth 20, aspect ratio locked).', on: 'ui-rich-text-editor', codemod: 'input-merge', merge: { into: 'uiRteImagesLayout', keys: { uiRteImagesResize: 'resize', uiRteImagesAlignment: 'alignment', uiRteImagesDefaultWidth: 'defaultWidth', uiRteImagesDefaultHeight: 'defaultHeight', uiRteImagesDefaultAlignment: 'defaultAlignment', uiRteImagesMinWidth: 'minWidth', uiRteImagesMaxWidth: 'maxWidth', uiRteImagesLockAspectRatio: 'lockAspectRatio' } } },
      { kind: 'input', from: '[uiRteImagesOrder] + [uiRteImagesToolbar] on <ui-rich-text-editor uiRteImages>', to: '[uiRteImages]="{ order, toolbar }"', note: 'The enable attribute now also tunes the addon (RichTextAddonOptions): a bare `uiRteImages` keeps the defaults, `[uiRteImages]="false"` turns it off, `[uiRteImages]="{ order, toolbar }"` overrides the fields you name.', on: 'ui-rich-text-editor', codemod: 'input-merge', merge: { into: 'uiRteImages', keys: { uiRteImagesOrder: 'order', uiRteImagesToolbar: 'toolbar' } } },
    ],
    attach: {
      import: "RichTextImagesDirective from './ui/rich-text-editor/addons/images'",
      selector: 'uiRteImages',
    },
  },
  'rich-text-editor/mentions': {
    name: 'rich-text-editor/mentions',
    type: 'addon',
    parent: 'rich-text-editor',
    category: 'editor',
    description: 'Mentions/tags for the rich text editor: @/# trigger, async search popover, keyboard nav, and inserting styled entity chips or links.',
    tags: ['rich-text', 'mention', 'tag', 'autocomplete', 'addon'],
    files: ['rich-text-editor/addons/mentions/index.ts', 'rich-text-editor/addons/mentions/rich-text-mention-popover.component.html', 'rich-text-editor/addons/mentions/rich-text-mention-popover.component.ts', 'rich-text-editor/addons/mentions/rich-text-mentions.directive.ts', 'rich-text-editor/addons/mentions/rich-text-mentions.locales.ts', 'rich-text-editor/addons/mentions/rich-text-mentions.types.ts', 'rich-text-editor/addons/mentions/rich-text-mentions.utils.ts'],
    libFiles: ['addon-slots.ts', 'caret-context.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'outside-click.ts'],
    dependencies: ['rich-text-editor', 'scroll-area'],
    testFiles: ['rich-text-editor/addons/mentions/rich-text-mention-popover.component.spec.ts', 'rich-text-editor/addons/mentions/rich-text-mentions.directive.spec.ts', 'rich-text-editor/addons/mentions/rich-text-mentions.utils.spec.ts'],
    requiresBaseFiles: ['rich-text-editor/rich-text-editor.host.ts', 'rich-text-editor/rich-text-sanitizer.service.ts'],
    attach: {
      import: "RichTextMentionsDirective from './ui/rich-text-editor/addons/mentions'",
      selector: 'uiRteMentions',
    },
  },
  'rich-text-editor/file-import': {
    name: 'rich-text-editor/file-import',
    type: 'addon',
    parent: 'rich-text-editor',
    category: 'editor',
    description: 'DOCX/PDF import for the rich text editor: toolbar picker (images route to the images addon), document drag-and-drop, and lazy parsers.',
    tags: ['rich-text', 'import', 'docx', 'pdf', 'image', 'toolbar', 'addon'],
    files: ['rich-text-editor/addons/file-import/index.ts', 'rich-text-editor/addons/file-import/rich-text-file-import-button.component.html', 'rich-text-editor/addons/file-import/rich-text-file-import-button.component.ts', 'rich-text-editor/addons/file-import/rich-text-file-import-overlay.component.html', 'rich-text-editor/addons/file-import/rich-text-file-import-overlay.component.ts', 'rich-text-editor/addons/file-import/rich-text-file-import.context.ts', 'rich-text-editor/addons/file-import/rich-text-file-import.directive.ts', 'rich-text-editor/addons/file-import/rich-text-file-import.locales.ts', 'rich-text-editor/addons/file-import/rich-text-file-import.utils.ts'],
    libFiles: ['addon-slots.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'parsers/byte-sink.ts', 'parsers/docx-parser.ts', 'parsers/docx-to-editor-html.ts', 'parsers/image-validator.ts', 'parsers/inflate.ts', 'parsers/limits.ts', 'parsers/markup-safety.ts', 'parsers/pdf-parser.ts', 'parsers/pdf-pixel-perfect.ts', 'parsers/pdf-readable/pdf-readable.ts', 'parsers/pdf-readable/readable-blocks.ts', 'parsers/pdf-readable/readable-classify.ts', 'parsers/pdf-readable/readable-emit.ts', 'parsers/pdf-readable/readable-extract.ts', 'parsers/pdf-readable/readable-lines.ts', 'parsers/pdf-readable/readable-repeats.ts', 'parsers/pdf-readable/readable-styles.ts', 'parsers/pdf-readable/readable-tables.ts', 'parsers/pdf-readable/readable-types.ts', 'parsers/pdf-readable/readable-words.ts', 'parsers/ttf-builder.ts', 'parsers/ttf-parser.ts', 'parsers/zip-reader.ts'],
    dependencies: ['rich-text-editor'],
    testFiles: ['rich-text-editor/addons/file-import/rich-text-file-import-button.component.spec.ts', 'rich-text-editor/addons/file-import/rich-text-file-import-overlay.component.spec.ts', 'rich-text-editor/addons/file-import/rich-text-file-import.directive.spec.ts', 'rich-text-editor/addons/file-import/rich-text-file-import.utils.spec.ts'],
    requiresBaseFiles: ['rich-text-editor/rich-text-editor.host.ts', 'rich-text-editor/rich-text-sanitizer.service.ts'],
    breaking: [
      { kind: 'input', from: '[uiRteFileImportOrder] + [uiRteFileImportToolbar] on <ui-rich-text-editor uiRteFileImport>', to: '[uiRteFileImport]="{ order, toolbar }"', note: 'The enable attribute now also tunes the addon (RichTextAddonOptions): a bare `uiRteFileImport` keeps the defaults, `[uiRteFileImport]="false"` turns it off, `[uiRteFileImport]="{ order, toolbar }"` overrides the fields you name.', on: 'ui-rich-text-editor', codemod: 'input-merge', merge: { into: 'uiRteFileImport', keys: { uiRteFileImportOrder: 'order', uiRteFileImportToolbar: 'toolbar' } } },
    ],
    attach: {
      import: "RichTextFileImportDirective from './ui/rich-text-editor/addons/file-import'",
      selector: 'uiRteFileImport',
    },
  },
  'rich-text-editor/ai': {
    name: 'rich-text-editor/ai',
    type: 'addon',
    parent: 'rich-text-editor',
    category: 'editor',
    description: 'AI assist for the rich text editor: an Ask-AI selection chip, a streaming task/custom-prompt panel, and the /ai slash command.',
    tags: ['rich-text', 'ai', 'assistant', 'streaming', 'addon'],
    files: ['rich-text-editor/addons/ai/index.ts', 'rich-text-editor/addons/ai/rich-text-ai-chip.component.html', 'rich-text-editor/addons/ai/rich-text-ai-chip.component.ts', 'rich-text-editor/addons/ai/rich-text-ai-panel.component.html', 'rich-text-editor/addons/ai/rich-text-ai-panel.component.ts', 'rich-text-editor/addons/ai/rich-text-ai.context.ts', 'rich-text-editor/addons/ai/rich-text-ai.directive.ts', 'rich-text-editor/addons/ai/rich-text-ai.locales.ts'],
    libFiles: ['addon-slots.ts', 'ai.ts', 'grapheme.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts'],
    dependencies: ['button', 'rich-text-editor'],
    testFiles: ['rich-text-editor/addons/ai/rich-text-ai-chip.component.spec.ts', 'rich-text-editor/addons/ai/rich-text-ai-panel.component.spec.ts', 'rich-text-editor/addons/ai/rich-text-ai.directive.spec.ts'],
    requiresBaseFiles: ['rich-text-editor/rich-text-editor.host.ts', 'rich-text-editor/rich-text-sanitizer.service.ts'],
    attach: {
      import: "RichTextAiDirective from './ui/rich-text-editor/addons/ai'",
      selector: 'uiRteAi',
    },
  },
  'rich-text-editor/outline': {
    name: 'rich-text-editor/outline',
    type: 'addon',
    parent: 'rich-text-editor',
    category: 'editor',
    description: 'Document outline for the rich text editor: a toolbar button + /outline command that open a docked, live table-of-contents panel.',
    tags: ['rich-text', 'outline', 'toc', 'navigation', 'addon'],
    files: ['rich-text-editor/addons/outline/index.ts', 'rich-text-editor/addons/outline/rich-text-outline-panel.component.html', 'rich-text-editor/addons/outline/rich-text-outline-panel.component.ts', 'rich-text-editor/addons/outline/rich-text-outline.context.ts', 'rich-text-editor/addons/outline/rich-text-outline.directive.ts', 'rich-text-editor/addons/outline/rich-text-outline.locales.ts'],
    libFiles: ['addon-slots.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts'],
    dependencies: ['button', 'rich-text-editor', 'scroll-area'],
    testFiles: ['rich-text-editor/addons/outline/rich-text-outline-panel.component.spec.ts', 'rich-text-editor/addons/outline/rich-text-outline.directive.spec.ts'],
    requiresBaseFiles: ['rich-text-editor/rich-text-editor.host.ts'],
    breaking: [
      { kind: 'input', from: '[uiRteOutlineButton] + [uiRteOutlineOrder] + [uiRteOutlineSlashCommand] on <ui-rich-text-editor uiRteOutline>', to: '[uiRteOutline]="{ order, slashCommand, toolbar }"', note: 'The enable attribute now also tunes the addon (RichTextAddonOptions): a bare `uiRteOutline` keeps the defaults, `[uiRteOutline]="false"` turns it off, `[uiRteOutline]="{ order, slashCommand, toolbar }"` overrides the fields you name.', on: 'ui-rich-text-editor', codemod: 'input-merge', merge: { into: 'uiRteOutline', keys: { uiRteOutlineButton: 'toolbar', uiRteOutlineOrder: 'order', uiRteOutlineSlashCommand: 'slashCommand' } } },
    ],
    attach: {
      import: "RichTextOutlineDirective from './ui/rich-text-editor/addons/outline'",
      selector: 'uiRteOutline',
    },
  },
  'rich-text-editor/full': {
    name: 'rich-text-editor/full',
    type: 'addon',
    parent: 'rich-text-editor',
    category: 'editor',
    description: 'One uiRteFull marker composes all thirteen rich-text-editor addons; import RTE_FULL, and every addon input/output stays bindable.',
    tags: ['rich-text', 'bundle', 'composition', 'everything', 'addon'],
    files: ['rich-text-editor/addons/full/index.ts'],
    dependencies: ['rich-text-editor/actions', 'rich-text-editor/ai', 'rich-text-editor/colors', 'rich-text-editor/emoji', 'rich-text-editor/file-import', 'rich-text-editor/history', 'rich-text-editor/images', 'rich-text-editor/links', 'rich-text-editor/mentions', 'rich-text-editor/outline', 'rich-text-editor/slash-commands', 'rich-text-editor/tables', 'rich-text-editor/typography'],
    testFiles: ['rich-text-editor/addons/full/full-barrel.spec.ts', 'rich-text-editor/addons/full/rich-text-full.spec.ts'],
    requiresBaseFiles: ['rich-text-editor/rich-text-editor.host.ts'],
    attach: {
      import: "RTE_FULL from './ui/rich-text-editor/addons/full'",
      selector: 'uiRteFull',
    },
  },
  banner: {
    name: 'banner',
    category: 'feedback',
    description: 'Persistent page-level announcement bar with severity variants and an optional dismiss control.',
    tags: ['banner', 'announcement', 'notice', 'system-status', 'dismissible'],
    files: ['banner/banner.component.html', 'banner/banner.component.ts', 'banner/index.ts'],
    libFiles: ['i18n/common.locales.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts'],
    dependencies: ['button'],
  },
  'page-header': {
    name: 'page-header',
    category: 'layout',
    description: 'Page title, description, breadcrumb and actions strip that stacks the actions below the title on narrow screens.',
    tags: ['page-header', 'heading', 'title', 'breadcrumb', 'actions'],
    files: ['page-header/index.ts', 'page-header/page-header.component.html', 'page-header/page-header.component.ts'],
  },
  'data-list': {
    name: 'data-list',
    category: 'data-display',
    description: 'Label-to-value description list rendered as real dl/dt/dd, with simple array and projected row modes.',
    tags: ['data-list', 'description-list', 'key-value', 'details', 'dl'],
    files: ['data-list/data-list.component.html', 'data-list/data-list.component.ts', 'data-list/index.ts', 'data-list/sub/data-list-item.component.html', 'data-list/sub/data-list-item.component.ts'],
  },
  'stat-card': {
    name: 'stat-card',
    category: 'data-display',
    description: 'KPI tile with label, value, trend-coloured delta badge and a projected chart slot.',
    tags: ['stat-card', 'kpi', 'metric', 'dashboard', 'sparkline'],
    files: ['stat-card/index.ts', 'stat-card/stat-card.component.html', 'stat-card/stat-card.component.ts'],
    dependencies: ['badge', 'card'],
  },
  masonry: {
    name: 'masonry',
    category: 'layout',
    description: 'Column-balanced layout for uneven-height items that keeps DOM order equal to visual reading order.',
    tags: ['masonry', 'columns', 'grid', 'layout', 'pinterest'],
    files: ['masonry/index.ts', 'masonry/masonry.component.ts'],
    libFiles: ['observers.ts'],
  },
  result: {
    name: 'result',
    category: 'feedback',
    description: 'Centred outcome panel for after an operation completes, with status icon, actions and a detail slot.',
    tags: ['result', 'outcome', 'success', 'error', 'status'],
    files: ['result/index.ts', 'result/result.component.html', 'result/result.component.ts', 'result/sub/result-detail.component.html', 'result/sub/result-detail.component.ts'],
  },
  'error-page': {
    name: 'error-page',
    category: 'feedback',
    description: 'Full-page 404/403/500 state with localised copy, illustration slot and recovery actions.',
    tags: ['error-page', '404', '500', 'not-found', 'full-page'],
    files: ['error-page/error-page.component.html', 'error-page/error-page.component.ts', 'error-page/error-page.locales.ts', 'error-page/index.ts', 'error-page/sub/error-page-actions.component.html', 'error-page/sub/error-page-actions.component.ts', 'error-page/sub/error-page-illustration.component.html', 'error-page/sub/error-page-illustration.component.ts'],
    libFiles: ['i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts'],
    dependencies: ['button'],
  },
  'infinite-canvas/node-editor-subgraph': {
    name: 'infinite-canvas/node-editor-subgraph',
    type: 'addon',
    parent: 'infinite-canvas',
    category: 'layout',
    description: 'Nested graphs: a node type whose compute runs a child graph, with breadcrumb navigation.',
    tags: ['node-editor', 'subgraph', 'nested', 'graph', 'composition'],
    files: ['infinite-canvas/addons/node-editor-subgraph/index.ts', 'infinite-canvas/addons/node-editor-subgraph/node-editor-subgraph-breadcrumb.component.html', 'infinite-canvas/addons/node-editor-subgraph/node-editor-subgraph-breadcrumb.component.ts', 'infinite-canvas/addons/node-editor-subgraph/node-editor-subgraph.locales.ts', 'infinite-canvas/addons/node-editor-subgraph/node-editor-subgraph.navigator.ts', 'infinite-canvas/addons/node-editor-subgraph/node-editor-subgraph.ts', 'infinite-canvas/addons/node-editor-subgraph/node-editor-subgraph.types.ts'],
    libFiles: ['i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts'],
    dependencies: ['infinite-canvas/node-editor'],
    attach: {
      import: "subgraphNodeType from './ui/infinite-canvas/addons/node-editor-subgraph'",
      selector: 'subgraphNodeType',
      kind: 'import',
    },
  },
  'infinite-canvas/node-editor-context-menu': {
    name: 'infinite-canvas/node-editor-context-menu',
    type: 'addon',
    parent: 'infinite-canvas',
    category: 'layout',
    description: 'Right-click menus whose contents depend on the node, port, wire or plane clicked.',
    tags: ['node-editor', 'context-menu', 'right-click', 'actions', 'graph'],
    files: ['infinite-canvas/addons/node-editor-context-menu/index.ts', 'infinite-canvas/addons/node-editor-context-menu/node-editor-context-menu.directive.ts', 'infinite-canvas/addons/node-editor-context-menu/node-editor-context-menu.resolve.ts', 'infinite-canvas/addons/node-editor-context-menu/node-editor-context-menu.types.ts'],
    libFiles: ['touch.ts'],
    dependencies: ['context-menu', 'infinite-canvas/node-editor'],
    attach: {
      import: "NodeEditorContextMenuDirective from './ui/infinite-canvas/addons/node-editor-context-menu'",
      selector: 'uiNodeEditorContextMenu',
      kind: 'import',
      snippet: 'add NodeEditorContextMenuDirective to @Component imports, then add a <ui-context-menu #menu> (ContextMenuComponent and its parts in imports too) and put [uiNodeEditorContextMenu]="menu" on <ui-node-editor>',
    },
  },
  'infinite-canvas/node-editor-groups': {
    name: 'infinite-canvas/node-editor-groups',
    type: 'addon',
    parent: 'infinite-canvas',
    category: 'layout',
    description: 'Titled frames behind the nodes and freestanding comments, both purely visual.',
    tags: ['node-editor', 'groups', 'comments', 'annotation', 'graph'],
    files: ['infinite-canvas/addons/node-editor-groups/index.ts', 'infinite-canvas/addons/node-editor-groups/node-editor-groups.component.css', 'infinite-canvas/addons/node-editor-groups/node-editor-groups.component.html', 'infinite-canvas/addons/node-editor-groups/node-editor-groups.component.ts', 'infinite-canvas/addons/node-editor-groups/node-editor-groups.locales.ts', 'infinite-canvas/addons/node-editor-groups/node-editor-groups.types.ts', 'infinite-canvas/addons/node-editor-groups/node-editor-groups.utils.ts'],
    libFiles: ['i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'touch.ts'],
    dependencies: ['infinite-canvas', 'infinite-canvas/node-editor'],
    attach: {
      import: "NodeEditorGroupsComponent from './ui/infinite-canvas/addons/node-editor-groups'",
      selector: 'ui-node-editor-groups',
      kind: 'import',
      snippet: 'add NodeEditorGroupsComponent to @Component imports, then place <ui-node-editor-groups> in a <div uiNodeEditorUnderlay class="contents"> inside <ui-node-editor>',
    },
  },
  'infinite-canvas/node-editor-history': {
    name: 'infinite-canvas/node-editor-history',
    type: 'addon',
    parent: 'infinite-canvas',
    category: 'layout',
    description: 'Records every run with its values and timings, and replays a past run in the editor.',
    tags: ['node-editor', 'history', 'replay', 'runs', 'debug'],
    files: ['infinite-canvas/addons/node-editor-history/index.ts', 'infinite-canvas/addons/node-editor-history/node-editor-history.component.html', 'infinite-canvas/addons/node-editor-history/node-editor-history.component.ts', 'infinite-canvas/addons/node-editor-history/node-editor-history.locales.ts', 'infinite-canvas/addons/node-editor-history/node-editor-history.store.ts', 'infinite-canvas/addons/node-editor-history/node-editor-history.types.ts', 'infinite-canvas/addons/node-editor-history/node-editor-history.utils.ts'],
    libFiles: ['i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts'],
    dependencies: ['infinite-canvas/node-editor'],
    attach: {
      import: "NodeEditorHistoryComponent from './ui/infinite-canvas/addons/node-editor-history'",
      selector: 'ui-node-editor-history',
      kind: 'import',
      snippet: 'add NodeEditorHistoryComponent to @Component imports, then place <ui-node-editor-history> in your template',
    },
  },
  'infinite-canvas/node-editor-layout': {
    name: 'infinite-canvas/node-editor-layout',
    type: 'addon',
    parent: 'infinite-canvas',
    category: 'layout',
    description: 'Deterministic layered auto-layout: a pure function from nodes and edges to positions.',
    tags: ['node-editor', 'layout', 'sugiyama', 'auto-arrange', 'graph'],
    files: ['infinite-canvas/addons/node-editor-layout/index.ts', 'infinite-canvas/addons/node-editor-layout/node-editor-layout.ts'],
    dependencies: ['infinite-canvas/node-editor'],
    attach: {
      import: "layoutGraph from './ui/infinite-canvas/addons/node-editor-layout'",
      selector: 'layoutGraph',
      kind: 'import',
    },
  },
  'infinite-canvas/node-editor-minimap': {
    name: 'infinite-canvas/node-editor-minimap',
    type: 'addon',
    parent: 'infinite-canvas',
    category: 'layout',
    description: 'Canvas overview of the whole graph, with a draggable viewport rectangle for navigation.',
    tags: ['node-editor', 'minimap', 'overview', 'navigation', 'canvas'],
    files: ['infinite-canvas/addons/node-editor-minimap/index.ts', 'infinite-canvas/addons/node-editor-minimap/node-editor-minimap.component.html', 'infinite-canvas/addons/node-editor-minimap/node-editor-minimap.component.ts', 'infinite-canvas/addons/node-editor-minimap/node-editor-minimap.locales.ts', 'infinite-canvas/addons/node-editor-minimap/node-editor-minimap.utils.ts'],
    libFiles: ['i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'touch.ts'],
    dependencies: ['infinite-canvas/node-editor'],
    attach: {
      import: "NodeEditorMinimapComponent from './ui/infinite-canvas/addons/node-editor-minimap'",
      selector: 'ui-node-editor-minimap',
      kind: 'import',
      snippet: 'add NodeEditorMinimapComponent to @Component imports, then place <ui-node-editor-minimap> in your template',
    },
  },
  'infinite-canvas/node-editor-palette': {
    name: 'infinite-canvas/node-editor-palette',
    type: 'addon',
    parent: 'infinite-canvas',
    category: 'layout',
    description: 'Searchable picker over the registered node types, filterable by what a port accepts.',
    tags: ['node-editor', 'palette', 'command', 'search', 'add-node'],
    files: ['infinite-canvas/addons/node-editor-palette/index.ts', 'infinite-canvas/addons/node-editor-palette/node-editor-palette.component.html', 'infinite-canvas/addons/node-editor-palette/node-editor-palette.component.ts', 'infinite-canvas/addons/node-editor-palette/node-editor-palette.locales.ts', 'infinite-canvas/addons/node-editor-palette/node-editor-palette.utils.ts'],
    libFiles: ['i18n/common.locales.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'shortcut-binding.service.ts'],
    dependencies: ['command', 'infinite-canvas/node-editor'],
    attach: {
      import: "NodeEditorPaletteComponent from './ui/infinite-canvas/addons/node-editor-palette'",
      selector: 'ui-node-editor-palette',
      kind: 'import',
      snippet: 'add NodeEditorPaletteComponent to @Component imports, then place <ui-node-editor-palette> in your template',
    },
  },
  'infinite-canvas/node-editor-problems': {
    name: 'infinite-canvas/node-editor-problems',
    type: 'addon',
    parent: 'infinite-canvas',
    category: 'layout',
    description: 'Lists what is wrong with a graph in plain language, and reveals the node it belongs to.',
    tags: ['node-editor', 'problems', 'validation', 'errors', 'graph'],
    files: ['infinite-canvas/addons/node-editor-problems/index.ts', 'infinite-canvas/addons/node-editor-problems/node-editor-problems.component.html', 'infinite-canvas/addons/node-editor-problems/node-editor-problems.component.ts', 'infinite-canvas/addons/node-editor-problems/node-editor-problems.locales.ts'],
    libFiles: ['i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts'],
    dependencies: ['infinite-canvas/node-editor'],
    attach: {
      import: "NodeEditorProblemsComponent from './ui/infinite-canvas/addons/node-editor-problems'",
      selector: 'ui-node-editor-problems',
      kind: 'import',
      snippet: 'add NodeEditorProblemsComponent to @Component imports, then place <ui-node-editor-problems> in your template',
    },
  },
  'infinite-canvas/node-editor': {
    name: 'infinite-canvas/node-editor',
    type: 'addon',
    parent: 'infinite-canvas',
    category: 'layout',
    description: "The infinite canvas's edit mode: a runnable graph of typed ports, with live dataflow, undo, keyboard and screen-reader support.",
    tags: ['node-editor', 'graph', 'flow', 'ports', 'diagram', 'canvas', 'workflow'],
    files: ['infinite-canvas/addons/node-editor/index.ts', 'infinite-canvas/addons/node-editor/node-editor-node.directive.ts', 'infinite-canvas/addons/node-editor/node-editor.component.css', 'infinite-canvas/addons/node-editor/node-editor.component.html', 'infinite-canvas/addons/node-editor/node-editor.component.ts', 'infinite-canvas/addons/node-editor/node-editor.graph.ts', 'infinite-canvas/addons/node-editor/node-editor.history.ts', 'infinite-canvas/addons/node-editor/node-editor.layout.ts', 'infinite-canvas/addons/node-editor/node-editor.locales.ts', 'infinite-canvas/addons/node-editor/node-editor.materialize.ts', 'infinite-canvas/addons/node-editor/node-editor.runtime.ts', 'infinite-canvas/addons/node-editor/node-editor.runtime.types.ts', 'infinite-canvas/addons/node-editor/node-editor.serialize.ts', 'infinite-canvas/addons/node-editor/node-editor.types.ts', 'infinite-canvas/addons/node-editor/node-editor.validate.ts', 'infinite-canvas/addons/node-editor/sub/node-editor-node.component.html', 'infinite-canvas/addons/node-editor/sub/node-editor-node.component.ts', 'infinite-canvas/addons/node-editor/sub/node-editor-port.component.html', 'infinite-canvas/addons/node-editor/sub/node-editor-port.component.ts'],
    libFiles: ['i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'media.ts', 'observers.ts', 'shortcut-key.ts', 'sortable-aria-live.ts', 'touch.ts'],
    dependencies: ['infinite-canvas'],
    attach: {
      import: "NodeEditorComponent from './ui/infinite-canvas/addons/node-editor'",
      selector: 'ui-node-editor',
      kind: 'import',
      snippet: 'add NodeEditorComponent to @Component imports, then place <ui-node-editor> in your template',
    },
    addons: ['infinite-canvas/node-editor-stdlib', 'infinite-canvas/node-editor-text-output', 'infinite-canvas/node-editor-context-menu', 'infinite-canvas/node-editor-groups', 'infinite-canvas/node-editor-subgraph', 'infinite-canvas/node-editor-history', 'infinite-canvas/node-editor-layout', 'infinite-canvas/node-editor-minimap', 'infinite-canvas/node-editor-palette', 'infinite-canvas/node-editor-problems'],
  },
  'time-picker': {
    name: 'time-picker',
    category: 'form',
    description:
        'Time-of-day field whose segment order, meridiem and digits all come from the locale. Stores 24-hour "HH:mm", never a Date.',
    tags: ['time-picker', 'time', 'clock', 'hour', 'intl'],
    files: ['time-picker/index.ts', 'time-picker/time-picker.component.css', 'time-picker/time-picker.component.html', 'time-picker/time-picker.component.ts', 'time-picker/time-picker.format.ts', 'time-picker/time-picker.locales.ts'],
    libFiles: ['i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts'],
    testFiles: ['time-picker/time-picker.component.spec.ts', 'time-picker/time-picker.format.spec.ts'],
  },
  'signature-pad': {
    name: 'signature-pad',
    category: 'form',
    description:
        'Hand-drawn signature on a canvas. Strokes are the source of truth; the value is a PNG data URL. Touch-first, undo and clear.',
    tags: ['signature-pad', 'signature', 'canvas', 'draw', 'consent'],
    files: ['signature-pad/index.ts', 'signature-pad/signature-pad.component.css', 'signature-pad/signature-pad.component.html', 'signature-pad/signature-pad.component.ts', 'signature-pad/signature-pad.locales.ts', 'signature-pad/signature-pad.strokes.ts'],
    libFiles: ['i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'touch.ts'],
    dependencies: ['button'],
    testFiles: ['signature-pad/signature-pad.component.spec.ts', 'signature-pad/signature-pad.strokes.spec.ts'],
  },
  'infinite-canvas/node-editor-stdlib': {
    name: 'infinite-canvas/node-editor-stdlib',
    type: 'addon',
    parent: 'infinite-canvas',
    category: 'layout',
    description: 'Pure node types for the editor: text, number, logic, object, list and convert - the pieces users compose transformers from.',
    tags: ['node-editor', 'stdlib', 'nodes', 'transform', 'graph', 'toolbox'],
    files: ['infinite-canvas/addons/node-editor-stdlib/index.ts', 'infinite-canvas/addons/node-editor-stdlib/node-editor-stdlib.coerce.ts', 'infinite-canvas/addons/node-editor-stdlib/node-editor-stdlib.convert.ts', 'infinite-canvas/addons/node-editor-stdlib/node-editor-stdlib.list.ts', 'infinite-canvas/addons/node-editor-stdlib/node-editor-stdlib.logic.ts', 'infinite-canvas/addons/node-editor-stdlib/node-editor-stdlib.number.ts', 'infinite-canvas/addons/node-editor-stdlib/node-editor-stdlib.object.ts', 'infinite-canvas/addons/node-editor-stdlib/node-editor-stdlib.text.ts'],
    dependencies: ['infinite-canvas/node-editor'],
    attach: {
      import: "STDLIB_NODE_TYPES from './ui/infinite-canvas/addons/node-editor-stdlib'",
      selector: 'STDLIB_NODE_TYPES',
      kind: 'import',
    },
  },
  'infinite-canvas/node-editor-text-output': {
    name: 'infinite-canvas/node-editor-text-output',
    type: 'addon',
    parent: 'infinite-canvas',
    category: 'layout',
    description: 'A display node that takes text and how to draw it, so a graph can style its own output without a node per style.',
    tags: ['node-editor', 'output', 'display', 'text', 'style', 'graph'],
    files: ['infinite-canvas/addons/node-editor-text-output/index.ts', 'infinite-canvas/addons/node-editor-text-output/node-editor-text-output.component.html', 'infinite-canvas/addons/node-editor-text-output/node-editor-text-output.component.ts', 'infinite-canvas/addons/node-editor-text-output/node-editor-text-output.types.ts'],
    dependencies: ['infinite-canvas/node-editor'],
    attach: {
      import: "TEXT_OUTPUT_NODE from './ui/infinite-canvas/addons/node-editor-text-output'",
      selector: 'TEXT_OUTPUT_NODE',
      kind: 'import',
    },
  },
  'diff-viewer': {
    name: 'diff-viewer',
    category: 'editor',
    description: 'Side-by-side or unified text diff with word emphasis, collapsed unchanged runs, syntax highlighting and change navigation.',
    tags: ['diff-viewer', 'diff', 'compare', 'changes', 'code'],
    files: ['diff-viewer/diff-viewer.anchors.ts', 'diff-viewer/diff-viewer.component.css', 'diff-viewer/diff-viewer.component.html', 'diff-viewer/diff-viewer.component.ts', 'diff-viewer/diff-viewer.copy.ts', 'diff-viewer/diff-viewer.find.ts', 'diff-viewer/diff-viewer.locales.ts', 'diff-viewer/diff-viewer.mentions.ts', 'diff-viewer/diff-viewer.selection.ts', 'diff-viewer/diff-viewer.types.ts', 'diff-viewer/diff-viewer.utils.ts', 'diff-viewer/index.ts', 'diff-viewer/sub/diff-viewer-avatar.component.css', 'diff-viewer/sub/diff-viewer-avatar.component.ts', 'diff-viewer/sub/diff-viewer-avatar.directive.ts', 'diff-viewer/sub/diff-viewer-change-actions.component.css', 'diff-viewer/sub/diff-viewer-change-actions.component.ts', 'diff-viewer/sub/diff-viewer-composer.component.ts', 'diff-viewer/sub/diff-viewer-find.component.css', 'diff-viewer/sub/diff-viewer-find.component.ts', 'diff-viewer/sub/diff-viewer-header.component.css', 'diff-viewer/sub/diff-viewer-header.component.ts', 'diff-viewer/sub/diff-viewer-message.component.css', 'diff-viewer/sub/diff-viewer-message.component.html', 'diff-viewer/sub/diff-viewer-message.component.ts', 'diff-viewer/sub/diff-viewer-row.component.css', 'diff-viewer/sub/diff-viewer-row.component.html', 'diff-viewer/sub/diff-viewer-row.component.ts', 'diff-viewer/sub/diff-viewer-thread.component.css', 'diff-viewer/sub/diff-viewer-thread.component.html', 'diff-viewer/sub/diff-viewer-thread.component.ts', 'diff-viewer/sub/diff-viewer-thread.directive.ts'],
    libFiles: ['code-highlight.ts', 'diff-review.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'text-diff.ts'],
    dependencies: ['avatar', 'badge', 'button', 'checkbox', 'icon', 'input', 'native-select', 'textarea', 'toggle-group', 'tooltip', 'virtual-scroll'],
    optionalDependencies: [
      { name: 'rich-text-view', description: 'Renders review message bodies as markdown (pass it as markdownRenderer)' },
    ],
    addons: ['diff-viewer/github', 'diff-viewer/gitlab', 'diff-viewer/gitea', 'diff-viewer/bitbucket-cloud', 'diff-viewer/bitbucket-dc', 'diff-viewer/azure-devops', 'diff-viewer/gerrit', 'diff-viewer/sarif', 'diff-viewer/rdjson'],
  },
  'diff-viewer/github': {
    name: 'diff-viewer/github',
    type: 'addon',
    parent: 'diff-viewer',
    category: 'editor',
    description: "GitHub's pull request review comments as diff-viewer threads and back: ranges, replies, resolved, outdated, suggestions, @mentions.",
    tags: ['diff-viewer', 'github', 'code-review', 'review-comments', 'addon'],
    files: ['diff-viewer/addons/github/index.ts'],
    libFiles: ['diff-review-format.ts', 'diff-review-github.ts', 'diff-review.ts', 'text-diff.ts'],
    attach: {
      import: "GITHUB_REVIEW_FORMAT from './ui/diff-viewer/addons/github'",
      selector: 'GITHUB_REVIEW_FORMAT',
      kind: 'import',
    },
  },
  'diff-viewer/gitlab': {
    name: 'diff-viewer/gitlab',
    type: 'addon',
    parent: 'diff-viewer',
    category: 'editor',
    description: "GitLab merge request discussions as diff-viewer threads and back: line ranges, resolved state, suggestion:-N+M, @mentions.",
    tags: ['diff-viewer', 'gitlab', 'code-review', 'merge-request', 'addon'],
    files: ['diff-viewer/addons/gitlab/index.ts'],
    libFiles: ['diff-review-format.ts', 'diff-review-gitlab.ts', 'diff-review.ts', 'text-diff.ts'],
    attach: {
      import: "GITLAB_REVIEW_FORMAT from './ui/diff-viewer/addons/gitlab'",
      selector: 'GITLAB_REVIEW_FORMAT',
      kind: 'import',
    },
  },
  'diff-viewer/gitea': {
    name: 'diff-viewer/gitea',
    type: 'addon',
    parent: 'diff-viewer',
    category: 'editor',
    description: "Gitea and Forgejo pull request review comments as diff-viewer threads and back: conversations, ranges (Forgejo), resolved, @mentions.",
    tags: ['diff-viewer', 'gitea', 'forgejo', 'code-review', 'addon'],
    files: ['diff-viewer/addons/gitea/index.ts'],
    libFiles: ['diff-review-format.ts', 'diff-review-gitea.ts', 'diff-review.ts', 'text-diff.ts'],
    attach: {
      import: "GITEA_REVIEW_FORMAT from './ui/diff-viewer/addons/gitea'",
      selector: 'GITEA_REVIEW_FORMAT',
      kind: 'import',
    },
  },
  'diff-viewer/bitbucket-cloud': {
    name: 'diff-viewer/bitbucket-cloud',
    type: 'addon',
    parent: 'diff-viewer',
    category: 'editor',
    description: "Bitbucket Cloud pull request comments as diff-viewer threads and back: line ranges, nested replies, resolved state, drafts, @mentions.",
    tags: ['diff-viewer', 'bitbucket', 'code-review', 'pull-request', 'addon'],
    files: ['diff-viewer/addons/bitbucket-cloud/index.ts'],
    libFiles: ['diff-review-bitbucket-cloud.ts', 'diff-review-format.ts', 'diff-review.ts', 'text-diff.ts'],
    attach: {
      import: "BITBUCKET_CLOUD_REVIEW_FORMAT from './ui/diff-viewer/addons/bitbucket-cloud'",
      selector: 'BITBUCKET_CLOUD_REVIEW_FORMAT',
      kind: 'import',
    },
  },
  'diff-viewer/bitbucket-dc': {
    name: 'diff-viewer/bitbucket-dc',
    type: 'addon',
    parent: 'diff-viewer',
    category: 'editor',
    description: "Bitbucket Data Center pull request comments as diff-viewer threads and back: ranges, nested replies, resolved, orphaned, suggestions.",
    tags: ['diff-viewer', 'bitbucket', 'bitbucket-server', 'code-review', 'addon'],
    files: ['diff-viewer/addons/bitbucket-dc/index.ts'],
    libFiles: ['diff-review-bitbucket-dc.ts', 'diff-review-format.ts', 'diff-review.ts', 'text-diff.ts'],
    attach: {
      import: "BITBUCKET_DC_REVIEW_FORMAT from './ui/diff-viewer/addons/bitbucket-dc'",
      selector: 'BITBUCKET_DC_REVIEW_FORMAT',
      kind: 'import',
    },
  },
  'diff-viewer/azure-devops': {
    name: 'diff-viewer/azure-devops',
    type: 'addon',
    parent: 'diff-viewer',
    category: 'editor',
    description: 'Azure DevOps (Repos) pull request threads to diff-viewer review threads and back: line and column ranges, replies, status, suggestions.',
    tags: ['azure-devops', 'review', 'pull-request', 'comments', 'converter', 'addon'],
    files: ['diff-viewer/addons/azure-devops/index.ts'],
    libFiles: ['diff-review-azure-devops.ts', 'diff-review-format.ts', 'diff-review.ts', 'text-diff.ts'],
    attach: {
      import: "azureDevOpsFormat from './ui/diff-viewer/addons/azure-devops'",
      selector: 'azureDevOpsFormat',
      kind: 'import',
    },
  },
  'diff-viewer/gerrit': {
    name: 'diff-viewer/gerrit',
    type: 'addon',
    parent: 'diff-viewer',
    category: 'editor',
    description: 'Gerrit change comments to diff-viewer review threads and back: lines and character ranges, replies, unresolved state, fix suggestions.',
    tags: ['gerrit', 'review', 'code-review', 'comments', 'converter', 'addon'],
    files: ['diff-viewer/addons/gerrit/index.ts'],
    libFiles: ['diff-review-format.ts', 'diff-review-gerrit.ts', 'diff-review.ts', 'text-diff.ts'],
    attach: {
      import: "gerritFormat from './ui/diff-viewer/addons/gerrit'",
      selector: 'gerritFormat',
      kind: 'import',
    },
  },
  'diff-viewer/sarif': {
    name: 'diff-viewer/sarif',
    type: 'addon',
    parent: 'diff-viewer',
    category: 'editor',
    description: 'Import SARIF 2.1.0 static-analysis results as diff-viewer review threads: the tool as an agent, severity, regions, fixes as suggestions.',
    tags: ['sarif', 'static-analysis', 'linter', 'review', 'converter', 'addon'],
    files: ['diff-viewer/addons/sarif/index.ts'],
    libFiles: ['diff-review-format.ts', 'diff-review-sarif.ts', 'diff-review.ts', 'text-diff.ts'],
    attach: {
      import: "sarifFormat from './ui/diff-viewer/addons/sarif'",
      selector: 'sarifFormat',
      kind: 'import',
    },
  },
  'diff-viewer/rdjson': {
    name: 'diff-viewer/rdjson',
    type: 'addon',
    parent: 'diff-viewer',
    category: 'editor',
    description: 'Import reviewdog rdjson / rdjsonl diagnostics as diff-viewer review threads: the tool as an agent, severity, UTF-8 ranges, suggestions.',
    tags: ['reviewdog', 'rdjson', 'linter', 'review', 'converter', 'addon'],
    files: ['diff-viewer/addons/rdjson/index.ts'],
    libFiles: ['diff-review-format.ts', 'diff-review-rdjson.ts', 'diff-review.ts', 'text-diff.ts'],
    attach: {
      import: "rdjsonFormat from './ui/diff-viewer/addons/rdjson'",
      selector: 'rdjsonFormat',
      kind: 'import',
    },
  },
  'query-builder': {
    name: 'query-builder',
    category: 'form',
    description: 'Nested AND/OR/NOT query editor over typed fields, with an evaluator and safe SQL, MongoDB and JSON Logic export.',
    tags: ['query-builder', 'filter', 'rules', 'conditions', 'sql', 'search'],
    files: ['query-builder/index.ts', 'query-builder/query-builder.component.css', 'query-builder/query-builder.component.html', 'query-builder/query-builder.component.ts', 'query-builder/query-builder.context.ts', 'query-builder/query-builder.locales.ts', 'query-builder/query-builder.tree.ts', 'query-builder/query-field-label.directive.ts', 'query-builder/query-value-editor.directive.ts', 'query-builder/sub/query-condition.component.html', 'query-builder/sub/query-condition.component.ts', 'query-builder/sub/query-control-issue.directive.ts', 'query-builder/sub/query-control-name.directive.ts', 'query-builder/sub/query-group.component.css', 'query-builder/sub/query-group.component.html', 'query-builder/sub/query-group.component.ts', 'query-builder/sub/query-value-editor.component.html', 'query-builder/sub/query-value-editor.component.ts'],
    libFiles: ['i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'query-export.ts', 'query.ts'],
    dependencies: ['autocomplete', 'button', 'chip-list', 'date-picker', 'icon', 'input', 'number-input', 'select'],
  },
  'form-renderer': {
    name: 'form-renderer',
    category: 'form',
    description: 'Renders a JSON form schema as a working form: library controls per field type, validation, conditional fields, sections and steps.',
    tags: ['form', 'schema', 'dynamic-form', 'form-builder', 'validation'],
    files: ['form-renderer/form-renderer.bindings.ts', 'form-renderer/form-renderer.component.css', 'form-renderer/form-renderer.component.html', 'form-renderer/form-renderer.component.ts', 'form-renderer/form-renderer.context.ts', 'form-renderer/form-renderer.directives.ts', 'form-renderer/form-renderer.locales.ts', 'form-renderer/index.ts', 'form-renderer/sub/form-renderer-actions.component.ts', 'form-renderer/sub/form-renderer-field.component.css', 'form-renderer/sub/form-renderer-field.component.html', 'form-renderer/sub/form-renderer-field.component.ts', 'form-renderer/sub/form-renderer-section.component.ts'],
    libFiles: ['form-schema-reactive.ts', 'form-schema.ts', 'i18n/i18n.token.ts', 'i18n/i18n.types.ts', 'i18n/i18n.utils.ts', 'i18n/index.ts', 'query.ts'],
    dependencies: ['button', 'checkbox', 'chip-list', 'color-picker', 'component-outlet', 'currency-input', 'date-picker', 'duration-input', 'field', 'file-upload', 'input', 'input-otp', 'number-input', 'phone-input', 'radio-group', 'rating', 'select', 'separator', 'signature-pad', 'slider', 'stepper', 'switch', 'textarea', 'time-picker', 'toggle-group'],
  },
});

export type ComponentName = keyof typeof registry;

export function isComponentName(name: string): name is ComponentName {
    return Object.hasOwn(registry, name);
}

export function getComponentNames(): ComponentName[] {
    return Object.keys(registry) as ComponentName[];
}

// ---------------------------------------------------------------------------
// Registry introspection helpers
//
// Used by the `why` CLI command, the e2e test impact analyzer, and the
// `e2e:scaffold` generator. Pure functions over the registry — no I/O,
// no caching beyond a memoized reverse-dep map.
// ---------------------------------------------------------------------------

/**
 * Maps a repo-rooted file path (e.g.
 * `packages/components/ui/button/button.component.ts` or
 * `packages/components/lib/chart.types.ts`) to the component that owns it
 * by scanning `files[]` / `libFiles[]` / `peerFiles[]`.
 *
 * Returns the first matching component name. For `libFiles` shared across
 * many components, prefer `getComponentsUsingLibFile` to enumerate them
 * all. Returns `null` for paths that aren't in the registry (docs, demo,
 * scripts, etc.) — callers should treat that as "no impact".
 */
export function getComponentForFile(filePath: string): ComponentName | null {
    const uiMatch = /^packages\/components\/ui\/(.+)$/.exec(filePath);
    if (uiMatch) {
        const tail = uiMatch[1];
        for (const name of Object.keys(registry) as ComponentName[]) {
            if (registry[name].files.includes(tail)) return name;
            if (registry[name].peerFiles?.includes(tail)) return name;
        }
    }
    const libMatch = /^packages\/components\/lib\/(.+)$/.exec(filePath);
    if (libMatch) {
        const tail = libMatch[1];
        for (const name of Object.keys(registry) as ComponentName[]) {
            if (registry[name].libFiles?.includes(tail)) return name;
        }
    }
    return null;
}

/**
 * Every component that lists `libFile` (e.g. `chart.types.ts`,
 * `calendar-locales.ts`) in its `libFiles[]`. Used by the impact analyzer
 * to schedule all chart components when a shared chart utility changes,
 * instead of treating the whole `packages/components/lib/` folder as a
 * coarse tripwire.
 */
export function getComponentsUsingLibFile(libFile: string): ComponentName[] {
    const out: ComponentName[] = [];
    for (const name of Object.keys(registry) as ComponentName[]) {
        if (registry[name].libFiles?.includes(libFile)) out.push(name);
    }
    return out;
}

/**
 * Closure of the reverse-dependency graph: every component that
 * transitively lists `name` in its `dependencies[]`. Returns a set so
 * callers can merge results from multiple seeds without deduping. The
 * seed `name` itself is NOT included.
 *
 * Example: `getReverseDependents('command')` → `{ autocomplete }` because
 * autocomplete.dependencies includes 'command'. Walks transitively, so a
 * primitive like `ripple` returns every component that uses it directly
 * or via a chain.
 */
export function getReverseDependents(name: ComponentName): Set<ComponentName> {
    const graph = reverseDepGraph();
    const out = new Set<ComponentName>();
    const queue: ComponentName[] = [name];
    while (queue.length > 0) {
        const current = queue.shift();
        if (current === undefined) break;
        for (const dependent of graph.get(current) ?? []) {
            if (!out.has(dependent)) {
                out.add(dependent);
                queue.push(dependent);
            }
        }
    }
    return out;
}

let reverseDepGraphCache: Map<ComponentName, ComponentName[]> | null = null;

/**
 * Clears memoized derived state. Called by `loadRegistry` after the live
 * `registry` object is repopulated so introspection helpers
 * (`getReverseDependents`, …) recompute against the fresh data.
 */
export function __resetRegistryCaches(): void {
    reverseDepGraphCache = null;
}

function reverseDepGraph(): Map<ComponentName, ComponentName[]> {
    if (reverseDepGraphCache) return reverseDepGraphCache;
    const graph = new Map<ComponentName, ComponentName[]>();
    for (const name of Object.keys(registry) as ComponentName[]) {
        for (const dep of registry[name].dependencies ?? []) {
            if (!isComponentName(dep)) continue;
            const list = graph.get(dep) ?? [];
            list.push(name);
            graph.set(dep, list);
        }
    }
    reverseDepGraphCache = graph;
    return graph;
}

/**
 * Levenshtein edit distance — used by `why <component>` and
 * `e2e:scaffold <name>` to suggest the closest registry key when the
 * caller mistypes a name. Plain DP; tiny inputs (component names are <
 * 30 chars), so the O(n·m) cost is negligible.
 */
export function levenshtein(a: string, b: string): number {
    if (a === b) return 0;
    if (a.length === 0) return b.length;
    if (b.length === 0) return a.length;

    const m = a.length, n = b.length;
    let prev = new Array<number>(n + 1);
    let curr = new Array<number>(n + 1);
    for (let j = 0; j <= n; j++) prev[j] = j;

    for (let i = 1; i <= m; i++) {
        curr[0] = i;
        for (let j = 1; j <= n; j++) {
            const cost = a.codePointAt(i - 1) === b.codePointAt(j - 1) ? 0 : 1;
            curr[j] = Math.min(
                curr[j - 1] + 1,           // insertion
                prev[j] + 1,               // deletion
                prev[j - 1] + cost,        // substitution
            );
        }
        [prev, curr] = [curr, prev];
    }
    return prev[n];
}

/**
 * Nearest registered component name to `query` by Levenshtein distance.
 * Returns `null` when the closest match is too far away to be useful
 * (more than `Math.max(2, Math.floor(query.length / 2))` edits) — so
 * `radoi-group` suggests `radio-group`, but `xyzqwert` suggests nothing.
 */
export function suggestComponentName(query: string): ComponentName | null {
    const names = getComponentNames();
    let bestName: ComponentName | null = null;
    let bestDist = Infinity;
    for (const name of names) {
        const d = levenshtein(query, name);
        if (d < bestDist) {
            bestDist = d;
            bestName = name;
        }
    }
    const limit = Math.max(2, Math.floor(query.length / 2));
    return bestName !== null && bestDist <= limit ? bestName : null;
}
