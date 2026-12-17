# @gilav21/shadcn-angular

An Angular port of [shadcn/ui](https://ui.shadcn.com/) -
beautifully designed components that you can copy and paste into your apps.

This CLI tool helps you easily add components to your Angular project.

## Prerequisites

- Angular 20 or 21 (what the end-to-end suite installs every component into)
- Tailwind CSS installed and configured

## Installation

Run the `init` command to set up your project:

```bash
npx @gilav21/shadcn-angular init
```

This will:

1. Configure your `tailwind.config.ts`.
2. Add CSS variables to your global styles.
3. Add a `cn` utility for class merging.
4. Create a `components.json` configuration file.

### `init` Options

| Flag | Description |
| ------ | ------------- |
| `-y, --yes` | Skip confirmation prompt |
| `-d, --defaults` | Use default configuration |
| `-b, --branch <branch>` | GitHub branch to fetch from (default: `master`) |
| `--prefix <prefix>` | Component selector prefix (default: `ui`) |

### Custom component prefix

By default components are installed with the `ui-` selector prefix
(`<ui-button>`, `<ui-accordion>`, …). If your project already uses
`ui-*` for another package, pass `--prefix` during init to rewrite every
installed component to your prefix:

```bash
npx @gilav21/shadcn-angular init --prefix acme
npx @gilav21/shadcn-angular add button accordion
```

The copied files will use `<acme-button>`, `<acme-accordion-item>`, etc.
The prefix is persisted to `components.json` as `"prefix": "acme"` and
applied automatically by subsequent `add` commands. The prefix must be a
lowercase kebab-case token (e.g. `ui`, `myapp`, `acme-ui`). `data-slot`
attribute values are intentionally not rewritten — they remain stable
styling/testing hooks regardless of the prefix.

`--prefix` rewrites the selector in exactly four positions:

- `selector:` metadata in component and directive sources;
- element tags in templates (`<ui-x>` / `</ui-x>`, inline or `.html`);
- element tokens in `<ng-content select="…">` slots, so `<acme-result-detail>`
  still lands in its named slot (attribute and class tokens in the slot are
  left alone);
- CSS element selectors in component `.css` stylesheets (not inline `styles:`
  strings in `.ts` files).

Nothing else is rewritten: string literals, `localStorage` keys, log labels
and class names keep their `ui-` text. Components never depend on their
selector text at runtime, so this is safe.

Spec files installed by `add --include-tests` are **not** prefix-rewritten
yet. Under a custom prefix, specs that query elements by their `ui-` tag
will fail in your project.

### Motion and reduced motion

`--motion` multiplies every animation and transition duration the
components declare: Tailwind's `transition*` / `duration-*` / `delay-*` /
`animate-{ping,pulse,bounce}` utilities, the components' own CSS and
inline styles, and the durations and delays of the Web Animations the
components start in script. Animations driven frame by frame or by timers
(typing, counting, rotating words, canvas effects) stop at a `--motion` of
`0` but keep their own speed at other levels. Set it with
`init --motion <0|1|2>` or `set-motion <0|1|2>` (`0` none, `1` default,
`2` expressive = 1.5x). Set it on `:root` only: the stylesheet multiplies
by the value each element inherits, but script reads the root's.

Loading indicators are the exception: `animate-spin`, the `ui-spinner`
component and the rich text editor's upload shimmer keep their normal speed at every level, including `0`, because a
spinner that stops no longer tells the user that work is pending (WCAG 2.3.3
treats progress indicators as essential motion).
Skeleton placeholders (`ui-skeleton`, `animate-pulse`) are not: they stop
pulsing at `0`, and the grey placeholder alone still marks where content will
appear. The bar race chart's bars follow `--motion` up to `1` but never slow
past it: each transition must finish before the next frame arrives.

When the operating system asks for reduced motion, `--motion` drops to `0`
regardless of the level you set. Setting `--motion` in a later rule or an
inline style re-enables CSS motion only: the components' script-driven
animations still read the OS setting and stay off.

Projects initialised before this mapping existed must add it to the
stylesheet `init` wrote (`tailwind.css`) by hand: re-running `init` replaces
that whole file, custom tokens included. Add:

```css
/* after the :root { … } block, outside any @layer */
@media (prefers-reduced-motion: reduce) {
  :root {
    --motion: 0;
  }
}

/* inside the existing @theme inline { … } block */
@theme inline {
  --default-transition-duration: calc(150ms * var(--motion, 1));
  --transition-duration-75: calc(75ms * var(--motion, 1));
  --transition-duration-100: calc(100ms * var(--motion, 1));
  --transition-duration-150: calc(150ms * var(--motion, 1));
  --transition-duration-200: calc(200ms * var(--motion, 1));
  --transition-duration-300: calc(300ms * var(--motion, 1));
  --transition-duration-500: calc(500ms * var(--motion, 1));
  --transition-duration-700: calc(700ms * var(--motion, 1));
  --transition-duration-1000: calc(1000ms * var(--motion, 1));
  --transition-delay-75: calc(75ms * var(--motion, 1));
  --transition-delay-100: calc(100ms * var(--motion, 1));
  --transition-delay-150: calc(150ms * var(--motion, 1));
  --transition-delay-200: calc(200ms * var(--motion, 1));
  --transition-delay-300: calc(300ms * var(--motion, 1));
  --transition-delay-500: calc(500ms * var(--motion, 1));
  --transition-delay-700: calc(700ms * var(--motion, 1));
  --transition-delay-1000: calc(1000ms * var(--motion, 1));
  --animate-ping: ping calc(1s * var(--motion, 1)) cubic-bezier(0, 0, 0.2, 1) infinite;
  --animate-pulse: pulse calc(2s * var(--motion, 1)) cubic-bezier(0.4, 0, 0.6, 1) infinite;
  --animate-bounce: bounce calc(1s * var(--motion, 1)) infinite;
}
```

## Usage

Use the `add` command to add components to your project:

```bash
npx @gilav21/shadcn-angular add [component...]
```

Example:

```bash
npx @gilav21/shadcn-angular add button
```

You can add multiple components at once:

```bash
npx @gilav21/shadcn-angular add button card dialog
```

Or run without arguments to select from a list:

```bash
npx @gilav21/shadcn-angular add
```

### `add` Options

| Flag | Description |
| ------ | ------------- |
| `-y, --yes` | Skip all prompts (skips the addon prompt, overwrites conflicts) |
| `-o, --overwrite` | Overwrite existing files whole-file (`add` never 3-way merges) |
| `-a, --all` | Install every available component |
| `--with <addons>` | Install addon(s) too — `parent/addon` keys, comma-separated, or `all` |
| `--preset <name>` | Pre-select a named addon bundle (see `why <component>` → Presets) |
| `--no-addons` | Skip optional addons without prompting |
| `-p, --path <path>` | Custom install directory (overrides `components.json`) |
| `--remote` | Force fetch from GitHub (skip local registry) |
| `--dry-run` | Show what would be installed without making changes |
| `--include-tests` | Also install each component's unit tests (persists `tests.include`) |
| `--no-tests` | Skip test files for this invocation (overrides `tests.include`) |
| `-b, --branch <branch>` | GitHub branch to fetch from (default: `master`) |

## Addons

Some components ship a **lean base** plus **opt-in addons** — extra features that
resolving the base does *not* pull in automatically. For example, `data-table`
exposes a `data-table/context-menu` addon for right-click row, header, and column
menus.

After you `add` a component, the CLI lists the addons available for it:

```bash
npx @gilav21/shadcn-angular add data-table
# Optional addons available (not installed):
#   data-table/context-menu — ...
#   Add one with: npx @gilav21/shadcn-angular apply data-table/context-menu
```

Use `apply` to install an addon (if it isn't already present) **and** wire it into
your existing usage:

```bash
npx @gilav21/shadcn-angular apply data-table/context-menu
```

This adds the addon's directive to your `<ui-data-table>` tags (the
`uiDtContextMenu` attribute) and its import to the component, so the feature is
live without hand-editing templates. Pass component class name(s) to target
specific instances, or `--scan` to search the whole app and choose interactively.
`apply` reads your components with the TypeScript your app has installed, so a
component is found whatever its file is called (`app.ts` included). Where it
cannot wire one safely, it prints the three lines to add by hand.

Some addons are code you call or place yourself rather than an attribute on the
base tag, such as the `infinite-canvas` node-editor addons. For those, `apply`
installs the files and prints the import line to add (and, for a component or
directive, where it goes), and edits no template or `imports` array. `why <addon>` shows which kind an addon is. (CLI versions up to
0.0.57 predate this and wire these addons like directives, which breaks the
build; update the CLI first.)

Some addons are code you call or place yourself rather than an attribute on the
base tag — the `diff-viewer` review-format converters (`diff-viewer/github`, …)
and the `infinite-canvas` node-editor addons. For those, `apply` installs the
files and prints the import line to add, and edits no template or `imports`
array. `why <addon>` shows which kind an addon is. (CLI versions up to
0.0.57 predate this and wire these addons like directives, which breaks the
build; update the CLI first.)

Related `add` flags:

- **`add --with <parent/addon>`** — install the addon's files alongside the base
  (comma-separated keys, or `all`) **without** wiring them in.
- **`add --preset <name>`** — install a named bundle of addons. Bases that
  declare presets list them in `why <base>`; `--preset core` means "base only,
  don't ask". With `--yes` the bundle installs non-interactively; without it the
  addon prompt opens with the preset's addons pre-selected so you can adjust.
- **`add --no-addons`** — skip the addon prompt entirely (useful in CI).

### Presets

```bash
npx @gilav21/shadcn-angular why rich-text-editor
#   Presets: core (0 addons), writing (4), media (3), styling (3), everything (14)

npx @gilav21/shadcn-angular add rich-text-editor --preset writing --yes
npx @gilav21/shadcn-angular add data-table --preset reporting
```

`--preset` composes with `--with` (the union installs) and is overridden by
`--all`. It contradicts `--no-addons`, which exits 1.

## Installing component tests

By default components ship as source only — which can *drop* your project's test
coverage the moment you add them, failing a CI coverage gate on files that have
no tests. `add --include-tests` fixes that: it installs each component's unit
tests alongside its source, so the new files arrive already covered.

```bash
npx @gilav21/shadcn-angular add button --include-tests
```

The first time you pass `--include-tests`, the choice is saved to
`components.json` so every later `add` / `update` includes tests automatically:

```jsonc
{
  "tests": {
    "include": true,      // ship specs on add/update
    "runner": "vitest"    // detected from your project; "vitest" | "jest"
  }
}
```

Pass `--no-tests` to skip specs for a single invocation (it never un-persists the
default).

### vitest and jest

The shipped specs are written for **vitest**. If your project uses **jest**, the
CLI detects it (from your `devDependencies` / config files) and installs a tiny
`vitest-compat` shim into your `lib/` folder, rewriting each spec's
`import … from 'vitest'` to point at it — so the same specs run unchanged on
jest. The shim bridges the portable `vi.*` surface (`vi.fn`, `vi.spyOn`,
`vi.useFakeTimers`, `vi.stubGlobal`, timers, …) to their jest equivalents.

Jest projects need **`@jest/globals`** in their `devDependencies` (the shim
imports it) and their jest config must map the components alias
(`moduleNameMapper`), the same mapping the component source already relies on
for `cn` and other `lib/` imports.

### Switching runners

Migrating a project between runners? One command flips every installed spec and
the shim, in place (your local spec edits are preserved):

```bash
npx @gilav21/shadcn-angular set-test-runner jest     # or: vitest
npx @gilav21/shadcn-angular set-test-runner vitest --dry-run
```

### Which components ship tests

Only components whose specs are **verified portable** — they pass on a plain
vitest (jsdom) setup *and* a jest setup, at full coverage — ship tests today. If
you `add --include-tests` a component that isn't verified yet, its source
installs normally and it simply ships no specs (the verified set grows over
time). Run `npx @gilav21/shadcn-angular why <component>` to see whether a
component carries `testFiles`.

## Updating components

`update` pulls the latest registry version of your installed components:

```bash
npx @gilav21/shadcn-angular update             # all installed components
npx @gilav21/shadcn-angular update data-table  # only the named components
npx @gilav21/shadcn-angular update --fix       # also rewrite your code for renamed inputs, outputs and exports
```

`--fix` writes `.html` templates, inline templates in `*.component.ts` files, and
any `.ts` file that imports a renamed export. Whatever it cannot rewrite safely
is listed with its file and line. Editor history (`.history`) and git worktrees
inside the project are left alone; a nested clone or a submodule is treated as part
of the app.

By default `update` performs a **3-way merge**, so your local edits survive and
only the upstream changes are layered on top. When an upstream change collides
with one of your edits, the conflict is written into the file as git-style
markers:

```text
<<<<<<< ours
...your version...
=======
...upstream version...
>>>>>>> theirs
```

Resolve the markers, then rebuild. Other flags:

- **`--overwrite`** — take the upstream file whole-file, discarding local edits
  (no merge). Teams that always want this can set it as the default in
  `components.json`: `{ "update": { "overwrite": true } }` (an explicit CLI flag
  still wins).
- **`--dry-run`** — preview what would change without writing, including a
  per-file merge prediction (would merge cleanly / WOULD CONFLICT / would keep).
- **`--yes`** — install any newly-required dependencies without prompting. Any
  non-interactive run (`--yes`, or piped / CI stdin) exits non-zero whenever it
  writes conflict markers, so a merge that needs human attention fails the build
  instead of passing silently (see [Exit codes](#exit-codes-for-add-update-and-apply)).
- **`--include-tests` / `--no-tests`** — refresh (or skip) each updated
  component's tests. With `tests.include` persisted in `components.json`, updates
  refresh specs automatically; `--no-tests` skips them for one run.

### Exit codes for `add`, `update` and `apply`

`0` means every file was written and recorded. `1` means something is left for
you, and it is always listed first:

- a **file, shared lib file, `npm install` or lockfile write failed** — listed
  under `Failed:`. A component with a failed file is not recorded as updated, so
  the next `update` still merges the upstream change into your copy;
- a component **could not be checked** because the registry was unreachable or
  answered 404 — listed under `Could not check (registry unreachable)`, never
  offered for overwrite and never written;
- **conflict markers were written** and nobody can resolve them: `--yes`, or
  stdin that is not a terminal. An interactive run keeps exit `0` and prints the
  warning.

The MCP tools `add_component`, `update_component` and `apply_addon` report the
same conditions as `isError: true` with the usual JSON body, including
`failures[]` and `unchecked[]`.

### Refreshing the shared `lib/` files

Components share a small `lib/` layer (`utils.ts`, i18n, parsers, tokens, …) that
belongs to no single component, so an updated component can arrive expecting a
newer `lib/` export. `refresh-lib` reconciles it with the registry:

```bash
npx @gilav21/shadcn-angular refresh-lib             # stale + missing lib files
npx @gilav21/shadcn-angular refresh-lib --dry-run   # preview
npx @gilav21/shadcn-angular refresh-lib --files utils.ts
npx @gilav21/shadcn-angular refresh-lib --force -y  # also overwrite YOUR edits
```

Lib files you customized are protected and listed, never overwritten, unless you
pass `--force` (which confirms first — `-y` skips the prompt). This is the same
routine the MCP `refresh_lib` tool runs. Naming files with `--files` only picks
*which* files to refresh; a customized one you name is still protected unless you
also pass `--force`.

### `components.lock.json`

`init` and `add` maintain a `components.lock.json` at your project root — commit
it. Version 2 records a per-component `ref` (the commit each component's files
were last brought up to); those refs are the baseline the `update` 3-way merge
diffs against. The file is backward-compatible: an older CLI that rewrites it may
drop the `ref` records, which is harmless — they are simply re-recorded on your
next `update`.

## Available Components

### UI Components

- Accordion
- Alert
- Alert Dialog
- Aspect Ratio
- Autocomplete
- Avatar
- Badge
- Breadcrumb
- Button
- Button Group
- Calendar
- Card
- Carousel
- Chat
- Checkbox
- Chip List
- Code Block
- Collapsible
- Color Picker
- Command
- Confetti
- Context Menu
- Data Table
- Date Picker
- Dialog
- Dock
- Drawer
- Dropdown Menu
- Emoji Picker
- Empty State
- Field
- File Upload
- File Viewer
- Hover Card
- Icon
- Input
- Input Group
- Input Mask
- Input OTP
- Kbd (Keyboard Key)
- Label
- Menubar
- Native Select
- Navigation Menu
- Pagination
- Popover
- Progress
- Radio Group
- Rating
- Resizable
- Rich Text Editor
- Scroll Area
- Select
- Separator
- Sheet
- Sidebar
- Skeleton
- Slider
- Speed Dial
- Spinner
- Split Button
- Stepper
- Streaming Text
- Switch
- Table
- Tabs
- Textarea
- Timeline
- Toast
- Toggle
- Toggle Group
- Tooltip
- Tree
- Tree Select
- Virtual Scroll

### Chart Components

- Bar Chart
- Bar Chart Drilldown
- Bar Race Chart
- Column Range Chart
- Org Chart
- Pie Chart
- Pie Chart Drilldown
- Stacked Bar Chart

### Layout & Page Building

- Bento Grid
- Page Builder

### Animation Components

- Blur Fade
- Flip Text
- Gradient Text
- Magnetic
- Marquee
- Meteors
- Morphing Text
- Number Ticker
- Orbit
- Particles
- Ripple
- Scroll Progress
- Shine Border
- Sparkles
- Stagger Children
- Text Reveal
- Typing Animation
- Wobble Card
- Word Rotate

### Kanban

- Kanban

## Troubleshooting

### Slow or unreachable network

Every request the CLI makes gives up after 15 seconds and is retried once if the failure looks transient (a dropped connection, a timeout, an HTTP 5xx or 429). The error names the URL that failed. If the live registry cannot be fetched at startup, the CLI warns and continues with the registry bundled in the package. On a slow mirror or a strict CI budget, change the per-request limit (in milliseconds) with `SHADCN_ANGULAR_FETCH_TIMEOUT_MS`:

```bash
SHADCN_ANGULAR_FETCH_TIMEOUT_MS=45000 npx @gilav21/shadcn-angular update --yes
```

### Which package manager installs npm dependencies

The CLI installs with the package manager that owns your project: the `packageManager` field of the nearest `package.json`, otherwise the nearest lockfile (`pnpm-lock.yaml`, `yarn.lock`, `bun.lock`, `bun.lockb`, `package-lock.json`) found by walking up to the repository root. Only when the project declares none does it use the tool that launched the CLI, then npm. If several lockfiles sit side by side, the launching tool decides, otherwise pnpm, yarn, bun, npm in that order, with a warning; delete the lockfiles you don't use or set `packageManager`.

## Documentation

For full documentation and examples, verify usage in your local development environment
or check the original [shadcn/ui documentation](https://ui.shadcn.com/docs).
