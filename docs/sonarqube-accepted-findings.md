# SonarQube — accepted (Won't-Fix) findings

This file documents the SonarQube findings we **deliberately keep** after the
compliance pass, with the technical reason each is correct as written. They are
all legitimate WAI-ARIA widget patterns (the same ones Radix UI, React-Aria, and
the Angular CDK ship) where the Sonar-suggested native element **cannot** replace
the role without breaking functionality or producing invalid HTML.

Everything else flagged by the scan was fixed by converting to native/semantic
elements (see `git log` for the compliance commits). The demo app, e2e harness,
test bootstrap, and root tooling configs are excluded from the scan in
`sonar-project.properties` because they are **not part of the delivered package**
(clients install the component package + CLI via the CLI, never those files).

> To suppress these in a client's SonarQube: open each issue and mark it
> **Won't Fix** with a link to this file, or mirror it in the project's quality
> profile. The list is intentionally small and concentrated in the advanced
> widgets (rich-text editor, tree, custom selects, drag widgets).

## `Web:S6819` — "use a native element instead of the ARIA role"

Kept only where a native element is impossible:

| Component | Role | Why a native element can't be used |
| --- | --- | --- |
| `rich-text-editor/history` panel revision rows (×2) | `button` | Each row (popover panel + browser dialog) **contains** a nested `<ui-button>` (the "preview" action) and applies on click/Enter/Space. Interactive content can't nest inside a native `<button>`. Moved verbatim from the base editor into the opt-in history addon. |
| `tree-item` children container | `group` | Required by the WAI-ARIA **tree** pattern: a `treeitem`'s child items must live in a `role="group"`. A `<fieldset>` is not a valid child grouping of a `treeitem`. |
| `data-table` column resize handle | `separator` | This is an **interactive splitter** (mouse + touch drag) and it **contains** a child resize-line element. `<hr>` is a void element (no children) and isn't interactive — `role="separator"` is the correct splitter widget role. |
| `rich-text-editor` editable surface | `textbox` | A `contenteditable` rich-text region. `<input>`/`<textarea>` are plain-text only and can't host rich formatting. `role="textbox"` + `aria-multiline` is the WAI-ARIA-endorsed pattern. |
| `rich-text-editor` / `rich-text-mention` / `rich-text-editor/slash-commands` menu (listbox + option) | `listbox`, `option` | Custom, fully-templated mention / slash-command popups. `<select>`/`<datalist>` can't render templated option content (each option is a two-line label + description block). |
| `field-mapper` start and end lists (listbox + option) | `listbox`, `option` | Each list is one tab stop walked with the arrow keys, with `aria-selected` marking the item that waits for a partner. The options are consumer templates carrying a drag handle, placed in a CSS grid shared with the other list so the lines between them can be drawn. `<select>`/`<datalist>` can render none of that. |
| `tree-select` trigger | `combobox` | A custom templated tree-dropdown. `<select>` can't render a tree of templated options. |
| `color-picker` saturation/value area | `slider` | A **two-dimensional** picker (x = saturation, y = value). `<input type="range">` is one-dimensional and cannot represent a 2-D control, so `role="slider"` with `aria-valuetext` is the correct ARIA. (The 1-D hue/alpha sliders use native range inputs.) |

## `typescript:S7741` — "compare with `undefined` directly"

| File | Why `typeof` is required |
| --- | --- |
| `lib/parsers/pdf-pixel-perfect.ts` (`typeof module`) | `module` is a **CommonJS module-scoped** binding, not a global. In an ESM/browser build it is undeclared, so a bare `module === undefined` throws `ReferenceError`. `typeof module !== 'undefined'` is the only safe CJS feature-detection, and `globalThis.module` does not exist. |

All other `S7741` hits were either rewritten (`'window' in globalThis`,
`globalThis.ngDevMode`) or live in the excluded test bootstrap.

## `typescript:S4325` — "unnecessary type assertion"

| File | Why the assertion is required |
| --- | --- |
| `page-renderer.component.ts` (`} as DashboardItem`) | The mapped object literal is structurally **wider** than `DashboardItem` (e.g. `inputs` is a `Record<string, unknown>`), so it is not assignable without the assertion — `satisfies` and removing the cast both fail `tsc`, and dropping it breaks the downstream `item is DashboardItem` type-guard. Sonar's "unnecessary" verdict is a false positive here. |

All other `S4325` assertions were genuinely removable and were deleted.

## `Web:S6845` — "tabIndex on a non-interactive element"

Kept where the focusable `<div>` is a genuinely interactive composite widget
that already has `(keydown)`/`(click)` handlers but cannot take a native
interactive role (it contains its own nested controls):

| Component | Why |
| --- | --- |
| `bento-grid` item | A selectable, drag-and-resizable dashboard card. It has `(click)` + `(keydown.enter/space)` selection handlers, but **contains** its own option button and resize handles, so it can't be a native `<button>`. The `tabindex="0"` is the intended keyboard entry point. |
| `data-table` scroll/keyboard-nav container | The focusable viewport that drives arrow-key cell navigation (`(keydown)="onTableKeydown"`). It hosts the entire interactive table, so it can't be a single native control. |
| `scroll-area` viewport | The `tabindex="0"` makes the scroll viewport keyboard-focusable. This is **required** by axe-core's `scrollable-region-focusable` / WCAG 2.1.1 (keyboard) — removing it fails the project's mandatory axe checks. Sonar's S6845 directly contradicts that rule here, and a `role` can't be added without tripping S6819, so the `tabindex` stays. |
| `virtual-scroll` container | Same `scrollable-region-focusable` case as `scroll-area`: an `overflow-auto` viewport with a `(scroll)` handler that drives the windowing. Without `tabindex="0"` a keyboard-only user cannot scroll the list at all (WCAG 2.1.1) — axe fails the story. It is a scroll container, not a control, so no interactive role applies. |
| `file-viewer` content pane | Same: the `flex-1 overflow-auto` pane that scrolls the rendered document (PDF/DOCX/PPTX/image). Keyboard users reach it only via `tabindex="0"`; axe's `scrollable-region-focusable` requires it. |
| `dock` container | Same: the dock strip is `overflow-x-auto` (it scrolls horizontally when the items exceed `max-w-[calc(100vw-2rem)]`), so axe requires the container to be focusable. The dock items themselves are separately focusable controls; the container is only a scrollport. |
| `tree-item` header (`MouseEventWithoutKeyboardEquivalent`, `S6819`) | A pointer target only, `role="presentation"` (S6819 asks for `<img alt="">`, which cannot hold the row's content). The tree root holds DOM focus and names the active node in `aria-activedescendant` (the WAI-ARIA tree pattern), so every key is handled there. A key handler or `tabindex` on the row made one press toggle the node twice, which is the bug this shape fixes. |
| `infinite-canvas` root | The engine's pannable/zoomable plane. It is a genuinely interactive widget — it owns `(pointerdown/move/up)`, `(wheel)` and `(keydown)` handlers, and arrow keys pan while `+`/`-` zoom — so `tabindex="0"` is what makes the whole component keyboard-operable at all (its spec's UC-12). No native control fits: it **contains** the consumer's projected item components, which have their own buttons and form controls, so a native `<button>` or `role="button"` would be invalid interactive nesting (axe `nested-interactive`, a real WCAG 4.1.2 failure). `role="application"` would satisfy "interactive" but is worse: it suppresses browse mode over every projected item, harming the accessibility of the consumer's own content. It is therefore a focusable labelled `role="region"`, the same shape as the scrollport cases above. |

## `Web:S6819` dialog — drawer

| Finding | Why kept |
| --- | --- |
| `dialog` `role="dialog"` (`dialog/sub/dialog-content.component.html`) | Added 2026-10-17 so the panel is exposed as a named, modal dialog (`aria-modal`, `aria-labelledby`/`aria-describedby` resolved from the projected or simple-mode title and description). The panel is a managed element opened through the overlay stack (native top layer, shared scroll lock, Escape ownership; see `overlay-stack-scroll-lock-and-escape-spec.md`). A native `<dialog>` needs imperative `showModal()`/`close()` and brings its own focus, top-layer and `::backdrop` behaviour, which would conflict with that stack — the same reason as the drawer below. Scoped in `sonar-project.properties` (`dialogrole`) to this one file. |
| `drawer` `role="dialog"` | The drawer is a signal-driven modal rendered/removed via `@if`. Switching to a native `<dialog>` would require imperative `showModal()/close()` and change focus-trap, top-layer and `::backdrop` behaviour — a behavioural change. `role="dialog"` + `aria-modal` on a managed div is the same approach the Angular CDK and Radix use. |

| `rich-text-editor` AI panel `role="dialog"` | A **non-modal**, caret-anchored panel positioned with `left`/`top` and rendered/removed via `@if`. A native `<dialog>` is `display:none` until `.show()`/`.showModal()` is called imperatively, so adopting it means adding lifecycle management and changing focus behaviour on a working component — and the non-modal, position-anchored case is the one `<dialog>` fits least. Same reasoning as the drawer above; `role="dialog"` + an accessible name is the CDK/Radix approach. |

(The drawer's backdrop-click dismissal — previously a `MouseEventWithoutKeyboardEquivalentCheck` finding — was fixed by making the overlay a native `<button aria-label="Close">`, which has built-in keyboard activation.)

## `Web:MouseEventWithoutKeyboardEquivalentCheck` — `<ui-button (click)>`

Kept only where the element with the `(click)` handler is a **`<ui-button>`** — the
library's button primitive, which renders a native `<button>` and is therefore
already keyboard-activatable (Enter/Space fire `click`). SonarQube's static HTML
analyzer can't see through the custom tag, so it reports a missing keyboard
handler; **adding one would make the action fire twice on Enter** (once from
ui-button's native activation, once from the redundant `(keydown)`). Raw-element
cases (e.g. the drawer backdrop above) are still fixed with a native `<button>`,
not suppressed — this exemption is scoped to the `ui-button` and
`ui-pagination-link` primitives, both of which render a native `<button>`.
The one other case is the data-table group row noted in its table entry below,
whose native `<button>` sits inside the clickable element.

| File | Instances |
| --- | --- |
| `data-table-range-chart/data-table-range-chart.component.html` | 1 |
| `file-upload/file-upload.component.html` (dropzone `<div>`, see below) | 1 |
| `data-table/data-table.component.html` | 2: one `<ui-button>`, and the group row `<ui-table-row (click)>`, whose keyboard path is the chevron `<button>` inside it. A row-level key binding toggled the group a second time. |
| `rich-text-editor/rich-text-editor.component.html` | 4 |
| `rich-text-editor/addons/actions/rich-text-actions-dialog.component.html` | 2 |
| `rich-text-editor/addons/links/rich-text-links-form.component.html` | Remove/Cancel/Insert are `<ui-button (click)>` — native `<button>` underneath, Enter/Space already fire click. |
| `rich-text-editor/addons/ai/rich-text-ai-panel.component.html` | Go/Accept/Discard/Retry are `<ui-button (click)>` — native `<button>` underneath, Enter/Space already fire click. |
| `signature-pad/signature-pad.component.html` | Undo/Clear are `<ui-button (click)>` — native `<button>` underneath, Enter/Space already fire click. |
| `data-table/sub/data-table-column-header.component.html` | The sort `<ui-button (click)>`. It also bound Enter/Space, which made one key press sort twice (#165); native activation alone is correct. |
| `data-table/sub/data-table-pagination.component.html` | First/previous/next/last `<ui-pagination-link (click)>` — native `<button>` underneath. The redundant Enter/Space bindings paged twice per press (#165). |
| `tour/tour.component.html` | Skip/Previous/Next are `<ui-button (click)>` — native `<button>` underneath. The redundant Enter/Space bindings advanced the tour twice per Enter, and Enter on Previous also ran `next()`; native activation alone is correct. |
| `diff-viewer/diff-viewer.component.html` | 9: the fold chevron, the wrap toggle, previous/next change, copy old/new, and the three expand buttons on a collapsed run are `<ui-button (click)>` — native `<button>` underneath, Enter/Space already fire click. |
| `diff-viewer/sub/diff-viewer-message.component.html` | 3: reply, edit and delete are `<ui-button (click)>` — native `<button>` underneath, Enter/Space already fire click. |
| `diff-viewer/sub/diff-viewer-thread.component.html` | 7: the collapse toggle, accept, decline, reopen, resolve, cancel-reply-target and reply are `<ui-button (click)>` — native `<button>` underneath, Enter/Space already fire click. |

**The one raw-`<div>` exception — the `file-upload` dropzone.** It is
`role="presentation"` and its `(click)`/drag handlers are a *pointer convenience*,
not the control: the real, natively keyboard-operable control is the
`<input type="file">` **inside** it (visually `sr-only`, fully focusable —
Enter/Space open the picker). So the keyboard path already exists and is the
native one. Adding a `(keydown)` to the wrapper would (a) re-open the picker a
second time when the focused inner input is activated and the event bubbles, and
(b) re-create the focusable-wrapper-around-a-focusable-input `nested-interactive`
axe failure that making it presentational was what fixed. Sonar's static HTML
scan can't see that the keyboard affordance lives on the child input.

## `typescript:S6268` — "make sure disabling Angular built-in sanitization is safe"

Every `bypassSecurityTrust*` call in the package operates **only on
trusted, internally-produced content** — never raw user input — so disabling
sanitization is safe. These were previously suppressed by inline
`// eslint-disable sonarjs/no-angular-bypass-sanitization` comments, but those
shipped into consumers' projects (which don't install `eslint-plugin-sonarjs`)
and surfaced as lint errors. The suppression now lives in the **dev-only,
non-shipped** scanner config (`sonar-project.properties`,
`sonar.issue.ignore.multicriteria`), keyed by rule + file so it survives
re-scans.

| File | Source of the bypassed content |
| --- | --- |
| `file-viewer/file-viewer.component.ts` | `blob:` URLs from `URL.createObjectURL`, and HTML produced by our own DOCX/PDF/PPTX parsers. Never user-supplied strings. |
| `icon/icon.component.ts` | `rawHtml` comes exclusively from `DEFAULT_ICONS` (hardcoded SVG paths) or consumer-registered icons via `provideIcons()`. Never user input. |
| `rich-text-editor/addons/images/rich-text-images-resizer.component.ts` | Trusted static SVG icon constants (alignment + delete) defined in the file. Never user input. |
| `rich-text-editor/addons/images/rich-text-images-button.component.ts` | The trusted static `IMAGE_ICON` SVG constant defined in the file. Never user input. |
| `rich-text-editor/sub/rich-text-toolbar.component.ts` | Trusted static toolbar SVG icons (and developer-supplied custom icons via the public API). Never untrusted end-user input. |
| `rich-text-editor/addons/emoji/rich-text-emoji-button.component.ts` | The trusted static `EMOJI_ICON` SVG constant defined in the file. Never user input. |
| `rich-text-editor/addons/colors/rich-text-colors-button.component.ts` | The trusted static `FOREGROUND_ICON`/`BACKGROUND_ICON` SVG constants defined in the file. Never user input. |
| `rich-text-editor/addons/typography/rich-text-typography-button.component.ts` | The trusted static `SIZE_ICON`/`FAMILY_ICON` SVG constants defined in the file. Never user input. |
| `rich-text-editor/addons/history/rich-text-history-panel.component.ts` | **The only entry here that is not a static icon, so it earns a longer note.** The revision preview renders document content, which IS user input — but only after `RichTextSanitizerService.sanitize()`, the same allowlist that governs the live editor. Two sanitizers are in play and exactly one should run: Angular's default pass strips every `style` attribute, so a revision containing coloured or highlighted text previewed as plain black and the panel showed the user something the revision never was. Nothing can render in the preview that could not already be sitting in the editor behind it. Locked by a test that asserts a `<script>` is still dropped. |
| `rich-text-editor/addons/links/rich-text-links-button.component.ts` | The trusted static `LINK_ICON` SVG constant defined in the file. Never user input. |
| `rich-text-editor/addons/tables/rich-text-tables-button.component.ts` | The trusted static `TABLE_ICON` SVG constant defined in the file. Never user input. |
| `rich-text-editor/addons/file-import/rich-text-file-import-button.component.ts` | The trusted static `IMPORT_ICON` SVG constant defined in the file. Never user input. |

> To suppress these in a client's SonarQube: mark each issue **Won't Fix** /
> **Accepted** with a link to this file, or mirror the file/rule exclusion in
> their own scanner config.

## `typescript:S6268` — the node-editor browser node (a DIFFERENT case)

`demo/src/app/demos/layout/node-editor-demo/nodes/browser-node.component.ts`
does not belong in the table above, and it is listed separately so nobody
reads it as fitting that pattern.

**Every other bypass in this repo operates on trusted, internally-produced
content. This one frames a URL the user typed.** Filing it under "never user
input" would be false.

It is accepted because the bypass is not what carries the risk, and three
controls stand in front of it:

1. **The scheme is validated before the bypass, not by it.** The value is
   parsed with `new URL()` and refused unless the protocol is `http:` or
   `https:`, so `javascript:` and `data:` never reach the sanitizer at all.
   Angular's own sanitizer is not being relied on and then overruled — it is
   replaced by a stricter, explicit check.
2. **The sandbox omits `allow-same-origin`.** Combined with `allow-scripts`
   that flag would let framed content escape the sandbox entirely; without it
   the document sits in an opaque origin and cannot reach the parent.
   `referrerpolicy="no-referrer"` is set for the same reason.
3. **It is demo code and ships to nobody.** The decision to keep the browser
   node out of the library was made deliberately, precisely so that a
   component library does not choose a sandbox and CSP policy on a consumer's
   behalf. Anyone building this node in their own app makes that call with
   their own threat model.

There is no way to bind a dynamic URL to `iframe[src]` in Angular without
`bypassSecurityTrustResourceUrl`. Setting `src` imperatively would evade the
same protection while hiding that it had been evaded, which is worse.

## `typescript:S5843` — "regular expression is too complex" (FIXED, not accepted)

The syntax-highlighter keyword matchers in `code-block.component.ts` were single
long `\b(kw1|kw2|…)\b` regex literals (complexity up to 49). They are now built
at runtime from per-language keyword **arrays** via a small `keywordPattern()`
helper, so there is no longer a complex regex *literal* to flag — and the
keyword lists are more maintainable. Matching behaviour is byte-for-byte
identical (same pattern string, no flags), verified by the code-block test
suite. No suppression needed.

## Security Hotspots

ReDoS hotspots (`S5852`) were **eliminated at the source** — every flagged
regex was rewritten to a linear form (negated character classes between
delimiters, collapsed overlapping quantifiers, atomic-group `(?=(\s+))\1`,
unrolled-loop comment matchers) or had its open quantifiers **bounded**
(`{0,N}` with a generous N), so SonarQube no longer reports them. Behaviour is
verified by the parser/markdown/code-block/CLI test suites.

The remaining hotspots are categorical false positives for this codebase and
are marked **Reviewed / Safe** (via `scripts/sonar-hotspots-safe.mjs`):

| Rule | Count | Why safe |
| --- | --- | --- |
| `S2245` (insecure randomness) | 29 | `Math.random()` drives **visual animations** only (confetti, particles, meteors, …) — never a security/cryptographic context. |
| `S4036` (OS command from PATH) | 10 | The **dev CLI** and the maintainer tooling (`check-completeness`, `new-component`, `release-cli`, `release-package`, `package-build`, `migrate-core`, `check-fixture-pristine`, `baselines-lib`, `affected`) intentionally invoke `git`/`npm`/`npx` from `PATH`; every command is a fixed literal and no argument is attacker-controlled. Resolving these to absolute paths is not possible across the platforms the CLI supports. |

Result: Security Hotspots reviewed = 100%, 0 to-review.

### Re-running the marking after new tooling lands

`scripts/sonar-hotspots-safe.mjs` needs a SonarQube **user token** with
*Administer Security Hotspots*. The `sqa_…` **analysis** token in `.env` uploads
scans but is refused by every `/api/hotspots/*` endpoint, so the script cannot
run with it — and a refusal reads as an empty result unless the caller checks
for the `errors` field.

Any change that adds a `git`/`npm`/`npx` invocation raises new `S4036` hotspots
and drops *new-code* hotspots-reviewed below 100%, failing the quality gate even
though `new_violations` stays 0. Generate a user token
(**Account → Security → Generate Token**) and run:

```bash
SONAR_TOKEN=<user-token> node scripts/sonar-hotspots-safe.mjs
```

Then update the count in the table above.

## Notes

- `Web:S6845` ("tabIndex on non-interactive element") and the form-control
  roles (`checkbox`, `radio`, `slider`, `progressbar`) are **not** in this list —
  they were fixed by converting to native inputs / making the focus target
  genuinely interactive. See the compliance commits.

## `Web:S6819` (`role="img"`/`role="group"`) + `MouseEventWithoutKeyboardEquivalentCheck` — data-viz charts

Chart/heatmap components render an inline `<svg>` carrying an ARIA role +
`[attr.aria-label]` — the WAI-ARIA "complex graphic" pattern. S6819 wants a native
`<img>`, which is impossible for inline SVG, so the role is required, not redundant.
Scoped in `sonar-project.properties` to `*chart*`, `heatmap`, `calendar-heatmap`,
`histogram`, `boxplot`, `candlestick` and `treemap` component HTMLs only (raw
non-chart elements stay checked).

### The `*chart*` glob is a pattern-level defect, not a four-name gap

The last four are listed individually for a purely mechanical reason, and it is
worth stating plainly because it will keep recurring:

> **`packages/components/ui/*chart*/` silently fails to match any chart whose
> folder name does not literally contain the substring `chart`.**

`histogram`, `boxplot`, `candlestick` and `treemap` are all charts, all render the
same inline-SVG-under-`role="group"` pattern, and **none of them contains
`chart`** — so the family glob skips all four. `heatmap` and `calendar-heatmap`
were already in this list for exactly the same reason, which means the workaround
has now been applied three separate times.

Confirmed against a real scan rather than assumed: the identical finding fires on
`tree/sub/tree-item.component.html` ("Use `<address>` or `<details>` or
`<fieldset>` or `<optgroup>` instead of the group role"), which is precisely what
these four charts' containers would otherwise report.

**Do not fix this by appending a fifth, sixth and seventh name.** The glob is
matching on a naming coincidence rather than on what the files actually are. The
next person to touch this should replace the name-matching with something that
tracks the real property — for example an explicit chart-family list generated
from the registry's `category: 'charts'`, or a marker the chart components
themselves carry. Until then, every new chart not named `*chart*` needs a manual
entry here and will otherwise fail the Sonar gate for a reason that has nothing
to do with its code.

The same glob shape is used for the CPD exclusions further down
(`sonar.cpd.exclusions`), so it has the identical blind spot there.

Which role: charts whose data points are keyboard-focusable (`tabindex="0"` on
`<rect>`/`<circle>`) use **`role="group"`**, not `role="img"`. `role="img"` makes the
whole subtree presentational, which contradicts — and hides from assistive tech — the
focusable points inside it; axe reports that as `nested-interactive`, and it is a real
WCAG 4.1.2 failure, not a false positive. Static charts with no focusable data points
(`bullet-chart`, `gauge-chart`) keep `role="img"`, which is correct for them. See
`docs/a11y-backlog.md`.

## CPD exclusions — inherently repetitive files

`sonar.cpd.exclusions` skips copy-paste detection on files that are repetitive
**by design**, where CPD is noise: `*-locales.ts`/`*.locales.ts` (i18n
dictionaries — every language carries the same key structure), the generated
`registry/legacy-baselines.ts` hash table, and `emoji-data.ts` (a static lookup
table). Real logic files (including all chart implementations) remain in CPD.

## `Web:S6845` — `tabindex` on the infinite-canvas root

`packages/components/ui/infinite-canvas/infinite-canvas.component.html`

The rule objects to `tabindex` on a non-interactive element. The `<section>` it
flags **is** interactive: it is the pan/zoom surface, and it handles
`pointerdown`/`pointermove`/`wheel` plus a keyboard map (arrow keys pan,
`+`/`-` zoom, `0` resets). Without `tabindex="0"` the canvas is unreachable by
keyboard, which is the WCAG 2.1.1 failure the rule is nominally protecting
against — so honouring it here would *cause* the defect it guards.

The element is not silently a widget either: it carries `aria-label` and
`aria-roledescription="pannable and zoomable canvas"`, and `e2e/harness/
infinite-canvas` asserts that focusing it and pressing `ArrowRight` pans the
plane on one axis only. Making it a `<button>` — the rule's usual remedy — is
wrong: it is a 2-D manipulation surface, not a command.

## `Web:ItemTagNotWithinContainerTagCheck` — `<dt>` in data-list-item

`packages/components/ui/data-list/sub/data-list-item.component.html`

The rule wants every `<dt>` surrounded by a `<dl>` **in the same file**. Here
the `<dt>`/`<dd>` pair lives inside an `<ng-template #row>` that the parent
`ui-data-list` stamps into its own `<dl>` via `ngTemplateOutlet` — so at
runtime the container relationship holds exactly, and it is asserted by both
`data-list.component.spec.ts` and `e2e/harness/data-list`, which check that
`dl > *` yields only `DT`/`DD` with no wrapper element in between.

This indirection is deliberate and load-bearing. The rows were previously
projected with `display: contents` on the host, which does **not** satisfy
`definition-list`/`dlitem`: those rules inspect the DOM tree, not the
accessibility tree, so a host sitting between `<dl>` and `<dt>` is a *serious*
axe violation whatever it computes to. Stamping through a template is what
removes the host from the document entirely. A single-file static check cannot
see across that boundary.

## `Web:S6825` — `aria-hidden` on the node-editor minimap `<canvas>`

The rule guards against hiding a **focusable** element from assistive tech,
which strands a keyboard user on a control their screen reader never announces.
That is not this markup. The minimap is a `<button>` carrying the full
`aria-label` (`ariaLabel() + ': ' + summary()`), and the `<canvas>` inside it is
the decorative rendering surface: no `tabindex`, no fallback content, therefore
not focusable and exposing nothing to the accessibility tree either way.

Marking a decorative canvas `aria-hidden` inside a labelled control is the
recommended pattern, and axe's own `aria-hidden-focus` — the rule that
implements this WCAG requirement — does not flag it; the project's mandatory
axe gate passes over this component. Sonar's static HTML analyzer appears to
treat every `<canvas>` as focusable because a canvas *may* carry interactive
fallback content; this one does not.

Scoped to the minimap file so S6825 keeps running everywhere else.

### Not accepted here: the palette's `(click)` on `<ui-command-item>`

The same scan reported
`MouseEventWithoutKeyboardEquivalentCheck` on
`node-editor/addons/palette/…component.html`, which looks like the `ui-button`
false positive above but **was a real bug**. `ui-command-item` renders
`<div role="option" tabindex="0" (keydown.enter)="onClick()">`, and `onClick()`
emits the `selectItem` output — it never dispatches a DOM `click`. So a
consumer bound to `(click)` on the host gets a palette that highlights under
the arrow keys and then refuses to pick anything, while the mouse works fine.
Fixed by binding `(selectItem)` (which both paths reach) and pinned by a spec
that fails when the binding is reverted.

The general lesson for this rule: check what the custom element *does with the
keyboard*, not merely whether it is a custom element.

## `Web:MouseEventWithoutKeyboardEquivalentCheck` — field-mapper line hit area

`field-mapper.component.html` puts `(click)` on the invisible 44px-wide stroke
that sits under each drawn line, inside an `aria-hidden` `<svg>`. It is a
pointer and touch target only, so it is not focusable and should not be. The
keyboard reaches the same action from the items, which are focusable options:
the arrow key pointing toward the other list (mirrored in RTL) selects the
item's lines in turn, and Delete removes the selected one. Both are pinned by
`field-mapper.component.spec.ts` (portable) and the RTL case by
`field-mapper.component.browser.spec.ts`. Scoped to that one file.

## `Web:MouseEventWithoutKeyboardEquivalentCheck` — `<ui-context-menu-item (click)>`

`bento-grid.component.html` binds `(click)` on each `<ui-context-menu-item>`.
The item is a custom element that handles `keydown.enter` and `keydown.space`
itself (`activateAsClick` in `lib/menu-activation`), re-dispatching them as a
`click`, so the template's `(click)` already runs on the keyboard. A
`(keydown.enter)` beside it would fire every action twice, which is why the
duplicate handlers were removed. The static HTML scan cannot see through the
custom tag. The item's keyboard path is pinned by
`context-menu.component.spec.ts`. Scoped to that one file.

## `typescript:S1874` — IME `event.keyCode === 229`

`lib/ime.ts` (`isImeKey`, shared by chip-list, command-input, autocomplete and the
overlay stack) reads the deprecated `keyCode` on purpose. Safari fires
the `keydown` that ends an IME composition *after* `compositionend`, with
`isComposing` already `false`; `keyCode === 229` is the only signal left on that
event, and no non-deprecated property carries it. Without the check, confirming
a Japanese or Chinese candidate with Enter would also commit the chip or run the
highlighted row, and cancelling one with Escape would also close the dialog or
list. The matching ESLint rule is switched off for that file in
`eslint.config.mjs`. Scoped to that one file.

## `typescript:S7741` — `typeof ngDevMode` in the scheduler model

`lib/scheduler/dev.ts` (`schedulerDevMode`) reads Angular's `ngDevMode` as a
bare global with `typeof ngDevMode !== 'undefined'`. The rule's fix,
`ngDevMode !== undefined`, throws a ReferenceError wherever the global was never
declared: the scheduler model is plain TypeScript, also run on a Node server
without Angular. Reading `globalThis.ngDevMode` instead would avoid both, but a
production build replaces only the bare identifier with `false`, so the dev
checks would no longer be stripped from the bundle. Scoped to that one file.

## `Web:S6842` — `role="grid"` on the calendar's `<table>`

`calendar.component.html` is a `<table role="grid">`, the markup the WAI-ARIA
date picker pattern prescribes. The role says the table is one widget: a single
tab stop, arrow keys between days, `aria-selected` on the cells. Dropping it
would announce a data table; replacing the table with `div`s brings back
`Web:S6819` for every row and cell. Scoped to that one file.

The scheduler's time grid and month view (`scheduler-time-grid.component.html`,
`scheduler-month.component.html` in `scheduler/sub/`) are
accepted on the same grounds: a table of focusable day cells that is one widget.
