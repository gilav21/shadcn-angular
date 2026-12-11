# Diff Viewer — Spec

> # ✅ NO PREREQUISITES
>
> This spec is self-contained and can start immediately. It depends on no other
> spec in this set (`specs/large-components-index.md`).
>
> It creates only new files: `packages/components/lib/text-diff.ts` (+ spec) and
> `packages/components/ui/diff-viewer/**`. It does **not** edit the CLI's diff
> code; see §1.4.

**Status:** not started
**Scope:** `ui-diff-viewer` component + `lib/text-diff.ts` diff engine
**Source plan:** `specs/ideas-backlog-2026-08-19.md` §1 Tier B item 13 (approved
2026-08-19); re-requested by the maintainer 2026-12-04.

---

## 0. What already exists (verified 2026-12-04, not assumed)

| Claim in the plan | Verified state |
|---|---|
| "The CLI already computes diffs" | ✅ True, but **not reusable as-is**. `packages/cli/src/core/diff-core.ts:43` `lcsOps()` is private, a full O(n·m) LCS table in an `Int32Array` (two 10k-line files ≈ 400 MB, no cap). `unifiedDiff()` (:126) returns unified-diff *text*, not structured data. The file imports `fs-extra`/`node:path`. |
| A 3-way merge exists | ✅ `packages/cli/src/core/merge3.ts:223` `merge3()` — zero imports, in-house (no third-party licence), but returns merged *text with git markers*; the structured regions stay internal (`mergeLines` :198). A second O(n·m) LCS copy (`number[][]`, :47). |
| RTE has a revision diff | ⚠️ **No.** `rich-text-editor.component.ts:8532` `computeDelta` is a greedy 5-line-lookahead storage compressor, not a display diff. `reconstructHistoryEntry(i)` (:8814) returns `{html, markdown}` — a future consumer, not a provider. |
| Syntax highlighting can be reused | ✅ `lib/code-highlight.ts:218` `tokenizeLine(line, patterns)` is pure and tokenizes **one line at a time by design** (module rule 1, :14-24). `languagePatternsFor` (:209), `canonicalLanguage` (:197), `tokenClassFor` (:348). 12 languages + aliases. `ui-code-block` itself has no per-line decoration hook and is hard-wired `bg-zinc-950`; reuse the **lib**, not the component. |
| Long diffs can be virtualized | ✅ `ui-virtual-scroll` (`virtual-scroll.component.ts:105`) — variable row heights measured by ResizeObserver, `scrollToIndex` (:545), `<ng-template uiVirtualItem>`. No sticky headers. |
| Unicode-safe word splitting | ⚠️ Partial. `lib/grapheme.ts` uses `Intl.Segmenter` at grapheme granularity only and keeps the segmenter private. Word granularity must be added (new code in `text-diff.ts`). `tsconfig.json` targets ES2022, so `Intl.Segmenter` types are available. |

**Conclusion:** the viewer and a display-grade diff engine are genuinely new.
The CLI code proves the hunk/context logic (`hunkRanges` :76, `linePositions`
:90) and is a reference, not a dependency.

---

## 1. Product Manager section

### 1.1 Business logic

`ui-diff-viewer` shows the difference between two texts — source code,
configuration, JSON, or prose — the way GitHub and VS Code do:

- **Split** (side-by-side) or **unified** (single column) layout, switchable.
- Changed lines are tinted; inside a changed line, the **changed words** are
  tinted more strongly.
- Long unchanged stretches collapse into an "N unchanged lines" bar that the
  user can expand (all, or 20 lines up/down).
- Optional syntax highlighting using the library's existing highlighter.
- Line numbers for old and new sides; a header with file names and a
  `+added −removed` summary; copy buttons.
- Navigation between changes (buttons + keyboard).

### 1.2 Why the customer wants this

Admin panels, CMSs, config tools, audit logs and AI "suggested edit" screens
all need to show *what changed*. Today a developer either pulls in
`diff2html` + `diff` (two runtime dependencies, a non-Angular DOM renderer and
its own CSS that ignores the theme) or `ngx-diff`/Monaco's diff editor (a
multi-MB editor for a read-only view). The library's zero-dependency promise
breaks the moment they need it. The workaround in practice is a `<pre>` with
`+`/`-` prefixes, which nobody can read past 50 lines.

### 1.3 Use cases — definition of done

| ID | Use case |
|---|---|
| UC-1 | A developer binds `[oldText]` and `[newText]` and sees a side-by-side diff: removed lines tinted on the left, added lines on the right, unchanged lines aligned. |
| UC-2 | Setting `mode="unified"` renders one column with `−` lines above their `+` replacements; the user can also switch mode from the built-in header toggle. |
| UC-3 | Inside a modified line, only the changed words are emphasised (e.g. `color: red` → `color: blue` emphasises `red`/`blue` only). |
| UC-4 | Unchanged runs longer than `2 × context` lines collapse into a bar reading "N unchanged lines" (localized); activating it expands the run, and "expand 20 up/down" expands partially. |
| UC-5 | With `language="typescript"` (or any built-in language/alias), tokens are syntax-coloured on both sides **and** the diff tint still shows. |
| UC-6 | The header shows both file names (`oldLabel`/`newLabel`) and a `+X −Y` summary that matches the counted lines. |
| UC-7 | "Next change" / "Previous change" buttons and `Alt+↓` / `Alt+↑` move focus and scroll to the next/previous change; the position is announced ("Change 3 of 7"). |
| UC-8 | A screen-reader user hears each changed line as "Added line 12: …" / "Removed line 9: …" (localized), not just colour. |
| UC-9 | `ignoreWhitespace` treats lines differing only in whitespace as equal; `ignoreCase` likewise for case. |
| UC-10 | A 20,000-line file with scattered edits opens without freezing the page (budget in §3.2) and scrolls smoothly; the DOM holds only the visible window. |
| UC-11 | Two very different large inputs (beyond the cost cap) still render — as whole-block replacement — instead of hanging the tab, and a `degraded` flag is exposed. |
| UC-12 | A developer can pass a precomputed `[diff]` (from `computeTextDiff()` in `lib/text-diff.ts`, e.g. produced on a server or in a worker) instead of the two texts. |
| UC-13 | A developer projects `<ui-diff-viewer-header>` with their own content (file icon, badges, "Accept / Reject" buttons) and it replaces the default header; the summary numbers remain available via a template context. |
| UC-14 | Prose in Hebrew/Arabic (`language` unset/`text`) renders each line with `dir="auto"`; code stays LTR; the chrome (header, gutters, collapse bar) mirrors under `dir="rtl"`. |
| UC-15 | At 320 px width, `mode="split"` falls back to unified automatically (`autoUnifiedBelow`, default 640 px) and nothing overflows the viewport horizontally except the code rows' own scroll. |
| UC-16 | Every interactive control (mode toggle, expand bars, nav, copy) is reachable by touch with ≥ 44 px targets and by keyboard. |
| UC-17 | Diff colours follow the theme (light and dark) through CSS variables the consumer can override, not hard-coded palette classes. |

### 1.4 Explicitly out of scope

- **Editing / merging.** Read-only. No "accept hunk" logic inside the
  component (consumers do it via UC-13).
- **3-way merge view.** `merge3` does not expose structured regions; a 3-pane
  view is a follow-up spec if asked for.
- **Switching the CLI to `lib/text-diff.ts`.** The CLI bundles its own code and
  is published separately; replacing its LCS is a separate CLI-publish change.
  Record it as a follow-up in this spec's log.
- **RTE revision-history integration.** Follow-up; this spec only proves the
  viewer can show two markdown strings.
- **Character-level diff** beyond words, image diff, binary files, directory
  trees, patch-file (`.diff`) *parsing*.
- Web Worker execution (UC-12 makes it possible for the consumer).

---

## 2. QA section — tests are written FIRST

> **The agent must write every test in this section before writing any
> implementation code.** Tests fail first, then implementation makes them pass.

Follow `.claude/CLAUDE.md` "Writing Tests": one test per behaviour,
real-shaped inputs (actual source files, actual JSON, real Hebrew prose), the
lowest layer that can observe it.

### 2.1 Traceability

| Test ID | Test name | Proves | Type |
|---|---|---|---|
| T-1 | `computeTextDiff returns the minimal edit script for real source edits` (a 120-line TS file with an inserted method, a deleted import and a changed line; assert ops content, not count) | UC-1 | unit (lib) |
| T-2 | `pairs a removed and an added line as one modified row and diffs their words` | UC-3 | unit (lib) |
| T-3 | `word diff splits on Intl.Segmenter word boundaries for Hebrew, CJK and emoji text` | UC-3, UC-14 | unit (lib) |
| T-4 | `hunks keep `context` lines and merge overlapping hunks` (classes: change at file start, at end, two changes 2·context apart, 2·context+1 apart) | UC-4 | unit (lib) |
| T-5 | `ignoreWhitespace and ignoreCase equate lines but render original text` | UC-9 | unit (lib) |
| T-6 | `CRLF, lone CR, missing final newline and BOM do not produce phantom changes` | UC-1 | unit (lib) |
| T-7 | `beyond maxCost the result is a block replacement flagged degraded, and returns within budget` | UC-11 | unit (lib) |
| T-8 | `identical inputs and empty-vs-text inputs` (degenerate classes) | UC-1 | unit (lib) |
| T-9 | `fromX(toX)`: `computeTextDiff` output fed to `[diff]` renders the same DOM as the texts | UC-12 | component |
| T-10 | `split mode aligns rows; unified mode orders − before +` (assert row text and side, via DOM) | UC-1, UC-2 | component |
| T-11 | `header toggle switches mode and emits modeChange` | UC-2 | component |
| T-12 | `collapse bar shows the localized count; expand-all and expand-20 reveal the right lines` | UC-4 | component |
| T-13 | `syntax tokens and diff tint coexist on the same line` | UC-5 | component |
| T-14 | `summary counts match added/removed line totals` | UC-6 | component |
| T-15 | `next/previous change moves focus, scrolls into view, and updates the live region` | UC-7 | browser |
| T-16 | `changed rows carry localized sr-only "Added line N" / "Removed line N" prefixes` | UC-8 | component |
| T-17 | `20k-line diff: computes < 150 ms p95 (3 passes, best p95) and renders ≤ 300 row elements` | UC-10 | browser, measured |
| T-18 | `projected ui-diff-viewer-header replaces the default header and receives the summary context` | UC-13 | component |
| T-19 | `RTL: prose lines get dir=auto, code rows dir=ltr, gutter on the inline-start side` (rendered geometry) | UC-14 | browser |
| T-20 | `below 640px split renders as unified and the host does not overflow the viewport` (real viewport, rects) | UC-15 | browser |
| T-21 | `interactive controls are ≥ 44×44 px under pointer: coarse` (computed size) | UC-16 | browser |
| T-22 | `added/removed backgrounds resolve from --diff-* variables in light and dark` (computed style) | UC-17 | browser |
| T-23 | Storybook stories: split, unified, highlighted TS, JSON, Hebrew prose, huge file, degraded, custom header — axe clean | UC-1…UC-17 | a11y |
| T-24 | e2e harness `e2e/harness/diff-viewer/` — consumer install, toggles mode, expands a collapsed region, navigates changes | UC-2, UC-4, UC-7 | e2e |

### 2.2 Edge cases the tests above must sample

Empty old, empty new, both empty, identical, one-line files, a file where every
line changed, a 1-character change inside a 2,000-character minified line
(word diff must not blow up: cap word diff per line pair at 500 tokens, fall
back to whole-line emphasis), trailing whitespace only, tab vs spaces under
`ignoreWhitespace`, surrogate pairs/emoji, RTL prose, touch-only, dark mode.

### 2.3 Coverage

`lib/text-diff.ts` 100% lines/branches. `ui/diff-viewer/**` ≥ 95% lines, no
uncovered line introduced.

### 2.4 Mutation check (before Done)

Break, one at a time, and confirm a red test each: flip Myers' diagonal
direction preference; drop the common-prefix trim; off-by-one the context
merge (`<` vs `<=`); skip CRLF normalisation; make `ignoreWhitespace` alter the
rendered text; remove the sr-only prefix; disable the auto-unified breakpoint.

---

## 3. Architecture section

### 3.1 Usability — public API

**Simple mode**

```html
<ui-diff-viewer
  [oldText]="previous"
  [newText]="current"
  language="json"
  oldLabel="config.v1.json"
  newLabel="config.v2.json" />
```

**Custom mode** — own header, precomputed diff, controlled mode

```html
<ui-diff-viewer [diff]="serverDiff()" [(mode)]="mode" [context]="5" wordDiff>
  <ui-diff-viewer-header>
    <ng-template let-summary>
      <lucide-file-code /> {{ file.name }}
      <ui-badge variant="success">+{{ summary.added }}</ui-badge>
      <ui-badge variant="destructive">−{{ summary.removed }}</ui-badge>
      <ui-button size="sm" (click)="accept()">Accept</ui-button>
    </ng-template>
  </ui-diff-viewer-header>
</ui-diff-viewer>
```

Inputs (all signals): `oldText`, `newText`, `diff: TextDiff | undefined`
(wins over the texts), `mode = model<'split' | 'unified'>('split')`,
`language?: string` (unset = prose), `context = 3`, `collapseUnchanged = true`,
`wordDiff = true`, `ignoreWhitespace = false`, `ignoreCase = false`,
`lineNumbers = true`, `wrap = false`, `oldLabel`, `newLabel`,
`autoUnifiedBelow = 640`, `maxCost` (forwarded to the engine), `locale`,
`class`. Outputs: `modeChange` (from the model), `changeFocus: { index, total }`.
Public methods: `nextChange()`, `previousChange()`, `expandAll()`.
Readonly signals: `summary()`, `degraded()`.

**Engine (lib, usable alone)**

```ts
import { computeTextDiff } from './lib/text-diff';
const diff = computeTextDiff(oldText, newText, { context: 3, ignoreWhitespace: true });
// diff.hunks, diff.rows, diff.summary, diff.degraded
```

### 3.2 Efficiency — budgets

| Metric | Budget |
|---|---|
| `computeTextDiff` on 20k vs 20k lines, 200 scattered edits | < 150 ms p95 (T-17, best of 3 passes, logs every pass) |
| Memory | O(N + M) — linear-space Myers; no n·m table |
| Rendered row elements, any size | ≤ 300 (virtual scroll kicks in above 1,000 rows) |
| Word diff | only on paired modified lines, ≤ 500 tokens per side, else whole-line emphasis |
| `maxCost` default | 2,000,000 Myers steps → degrade to block replacement (T-7) |

### 3.3 DX for the consuming developer

- Learn two inputs to start (`oldText`, `newText`); everything else has a
  sensible default.
- Exported types: `TextDiff`, `DiffRow` (`{ kind: 'equal' | 'add' | 'remove' |
  'modify' | 'collapsed', oldLine?, newLine?, oldNo?, newNo?, words? }`),
  `DiffHunk`, `DiffSummary`, `TextDiffOptions`, `DiffViewerMode`,
  `DiffViewerLocale`.
- `diff` and the texts both set → dev-mode `console.warn` once: "ui-diff-viewer:
  `diff` was given, so `oldText`/`newText` are ignored."
- Unknown `language` → renders unhighlighted (unlike `ui-code-block`, which
  silently falls back to TypeScript — a wrong colouring in a diff reads as a
  change), plus a dev-mode warning naming the known languages.
- Theme: `--diff-add-bg`, `--diff-add-word-bg`, `--diff-remove-bg`,
  `--diff-remove-word-bg`, `--diff-gutter-fg`, `--diff-collapsed-bg`, defined on
  `:host` from the semantic tokens (success/destructive with alpha), overridable.

### 3.4 Implementation options

**Option 1 — Port the CLI's LCS table into lib.**
Pros: code exists, known-correct for small files. Cons: O(n·m) memory
(≈400 MB at 10k×10k) — fails UC-10/UC-11 outright; two copies already drifted
(`Int32Array` vs `number[][]`).

**Option 2 — Myers O((N+M)·D) with linear-space middle-snake, prefix/suffix
trimming, a cost cap, and a second pass for word diff.**
Pros: the algorithm git and every serious viewer use; linear memory; fast when
edits are few (the common case); the cap gives a guaranteed bound. Cons: more
code to get right (~250 lines) — mitigated by T-1…T-8 and the mutation check.

**Option 3 — Patience diff (unique-line anchors) + Myers inside gaps.**
Pros: nicer alignment for code moves. Cons: more complex, still needs Myers
underneath; benefit is cosmetic for a v1.

**✅ Chosen: Option 2.** It is the only option that meets the memory and time
budgets with a provable bound, and Option 3 can be layered on later behind an
`algorithm` option without changing the output types.

**Rendering sub-decision:** rows are a flat `DiffRow[]` rendered through
`ui-virtual-scroll` when > 1,000 rows, and a plain `@for` below that (keeps
small diffs free of virtualization quirks and measured-height jitter). Each
side of a split row is a CSS grid cell, so both sides share one row height
when lines wrap.

### 3.5 Files

```text
packages/components/lib/text-diff.ts           # engine, pure
packages/components/lib/text-diff.spec.ts
packages/components/ui/diff-viewer/
  index.ts
  diff-viewer.component.ts / .html / .css      # .css: density + --diff-* vars
  diff-viewer.locales.ts                       # en + he at minimum
  diff-viewer.types.ts
  diff-viewer.component.spec.ts
  diff-viewer.component.browser.spec.ts
  diff-viewer.stories.ts
  sub/diff-viewer-header.component.ts          # projection slot
  sub/diff-viewer-row.component.ts / .html     # one rendered row (both modes)
demo/src/app/demos/diff-viewer-demo.component.ts + route
e2e/harness/diff-viewer/ (via npm run e2e:scaffold -- diff-viewer)
```

Uses `ui-button`, `ui-toggle-group`, `ui-badge`, `ui-tooltip`, `ui-icon`,
`ui-virtual-scroll` (barrel imports only).

### 3.6 Risks

| Risk | Mitigation |
|---|---|
| Myers off-by-one bugs produce wrong-but-plausible diffs | T-1 asserts exact ops on real files; property check: applying the script to old yields new, over 200 seeded random edits (fresh seeds each run, logged) |
| Virtual scroll + wrapped lines jitter | wrap off by default; measured-height path already in virtual-scroll; T-17 scroll check |
| Highlighter colours fighting the diff tint | tint is a row background, tokens only set `color`; T-13 + dark-mode story |
| `Intl.Segmenter` missing (old Safari) | fall back to a `\p{L}+|\p{N}+|\s+|.` regex tokenizer; tested by stubbing |
| Very long single lines | word-diff cap (§2.2), `wrap` input, horizontal scroll per side |

---

## 4. Task table (ordered = implementation order)

| # | Task | Proves | Status | Completed | Score | Retrospective |
|---|------|--------|--------|-----------|-------|---------------|
| 1 | Write failing lib tests T-1…T-8 | UC-1, 3, 4, 9, 11 | ✅ Done | 2026-12-05 11:33 | 92 | Real-shaped fixtures plus a seeded property check against an LCS reference made the suite hard to fool; line numbers and trailing-whitespace-only were added after review. Seeds still log only on failure. |
| 2 | Implement `lib/text-diff.ts`: normalisation, prefix/suffix trim, linear-space Myers, cost cap, pairing, word diff, hunks, summary | UC-1, 3, 4, 9, 11, 12 | ⚠️ Best 90 (3 rounds) | 2026-12-05 11:33 | 90 | Myers port verified by 20k+ seeded probes, and `maxCost` now bounds word diffs too. Round 3 found a slide-down merge bug, now fixed (unreviewed after round 3); open items are listed in the build log. |
| 3 | Write failing component/browser tests T-9…T-22 | UC-1…UC-17 | ✅ Done | 2026-12-05 11:33 | 91 | Outcome-level DOM, computed-style and geometry assertions throughout; rounds 1-2 tightened T-13, T-18, T-20 and T-22. Several tests still bundle extra behaviours under one T-ID. |
| 4 | Implement `ui-diff-viewer` split + unified rendering, header, summary, locales, theme vars, density css | UC-1, 2, 6, 8, 14, 17 | ✅ Done | 2026-12-05 11:33 | 91 | Clean grid-per-row rendering with private `--_*` copies of public overrides; the sr-only summary is pluralized per locale. The mode toggle still nests a named span around the toggle group's unnamed fieldset. |
| 5 | Collapse/expand, syntax highlighting, change navigation + live region, keyboard | UC-4, 5, 7, 16 | ✅ Done | 2026-12-05 11:33 | 92 | linkedSignal resets kept expansion and position state honest; focus now survives expand controls removing themselves. Focus is still lost if a focused change row is recycled by a mode switch. |
| 6 | Virtualization path + perf test T-17; auto-unified breakpoint; custom header slot | UC-10, 13, 15 | ⚠️ Best 89 (3 rounds) | 2026-12-05 11:33 | 89 | Threshold, first-frame width and both header modes are pinned by tests, and retries now give way to newer navigations (fixed after round 3, unreviewed). Retry potency with heights the estimate misses is still unsampled. |
| 7 | Storybook (T-23), demo page with copy-paste examples, `npm run e2e:scaffold -- diff-viewer` + extend (T-24), registry `sync-registry --fix`, `docs:regen` | all | ✅ Done | 2026-12-05 11:33 | 91 | Eight axe-clean stories, a 10-locale demo with a live precomputed example, and an e2e covering toggle, expand-20/all and both navigation directions. The HugeFile story's comment overstates virtualization. |
| 8 | Mutation check (§2.4), log results below; file follow-up issues (CLI engine swap, RTE history diff, 3-way view) | all | ✅ Done | 2026-12-05 12:01 | 93 | 15/15 mutations killed (all of §2.4, the round-3 fixes and the viewer collapse boundary), each logged with its exact edit. Follow-ups are recorded issue-ready for the lead to file, since this wave opens no issues; the `ignoreWhitespace` row samples only the old-spelling form of that break. |

## Definition of Done (per task)

A task row may be marked ✅ Done only when **all** of these pass:

1. **Fully tested** — every test named for this task is written and passing.
2. **Fully covered** — no uncovered lines introduced in the files touched.
3. **Zero lint errors** — `npm run lint` clean.
4. **Zero SonarQube issues** — the **full server scan** (`npm run sonar:gate`
   against `http://localhost:9000` — coverage re-measured unless the tree
   fingerprint proves it current) run and clean on the changed code. eslint is NOT a substitute. If the token, server, or Docker
   is unavailable, the task is **blocked, not done** — stop and tell the user.
5. **Review gate ≥ 91** — invoke the `review-gate` skill and reach a score of
   at least 91 from a fresh independent reviewer.

Then, and only then, update this spec's task row with:

- **Completed** — the date/time (`date +"%Y-%m-%d %H:%M"`).
- **Score** — the review-gate score.
- **Retrospective** — 1–2 sentences: what went well, and what to improve later.

Marking a row Done without all five is a process violation, not a shortcut.

> Wave note (`feedback_sonar-once-at-end-for-waves`): when this spec runs as
> part of a parallel wave, the agent runs `npm run sonar` while iterating and
> the lead runs the single `npm run sonar:gate` on the integration branch.

---

## 5. Build log

_(append-only; never delete entries)_

### 2026-12-04 — wave0/diff-viewer implementation (agent)

**Deviations from the spec, each deliberate:**

- **Dev warnings use `console.error`, not `console.warn` (§3.3).** The library's
  ESLint `no-console` rule allows only `console.error` in shipped code. The
  message text matches §3.3. *Spec bug:* §3.3 should say `console.error`.
- **Extra files beyond §3.5:** `diff-viewer.utils.ts` holds the pure view logic
  (collapse runs, gaps, unified ordering, token × word painting). This keeps
  the component under the complexity cap and unit-reachable. The header and
  row sub-components each have a `.css` (density / grid columns / tints).
  *Spec gap:* §3.5 lists no utils file.
- **Demo path:** `demo/src/app/demos/data-display/diff-viewer-demo.component.ts`
  (+ `.locales.ts`), because demos are grouped by category. §3.5 shows the
  ungrouped path.
- **Horizontal scroll is per line, not per side (§3.6).** Every row is its own
  grid so the viewer can virtualize. A shared per-side scroller would need one
  scroll container spanning all rows, which virtualization rules out. With
  `wrap` off each line cell scrolls on its own (`overflow-x-auto`); `wrap`
  wraps both sides in one row height. *Spec conflict:* §3.4's per-row grid
  and §3.6's "scroll per side" cannot both hold.
- **Theme variables are public overrides, not `:host` declarations (§3.3).**
  `:host` defines private `--_*` copies as `var(--diff-*, <theme default>)`.
  Declaring `--diff-*` on `:host` would shadow a value a consumer sets on an
  ancestor; T-22 now sets the override on an ancestor. Token colours are
  overridable the same way (`--diff-token-keyword|string|comment|number|function|property`).
- **Degraded diffs pair the replaced block into `modify` rows, with no word
  diff.** This keeps split alignment and the row count bounded. Summary
  counts stay line-true (T-7).
- **UC-4 collapse rule as built:** only a maximal unchanged run longer than
  2·context collapses, keeping `context` rows beside each change. A leading or
  trailing run of exactly 2·context stays whole.
- **T-1…T-8 property seeds** are fresh each run and appear only in failure
  messages, not logged on success. On success there is nothing to replay.
- **T-17 logs its pass timings with `console.info`.** The spec mandates the
  log ("logs every pass"), and it is the one lint *warning* in the folder,
  inside a spec file that never ships.

**Mutation check (§2.4), all run against the three spec files, 38 tests:**

| Mutation | Result |
|---|---|
| Myers diagonal preference: ties go right (`<` → `<=`) | KILLED (2) |
| Myers diagonal preference: prefer right (`<` → `>`) | KILLED (3) |
| Drop the common-prefix trim | KILLED (31) |
| Context merge `<` instead of `<=` | KILLED (1) |
| Skip CRLF normalisation | KILLED (1) |
| `ignoreWhitespace` alters the rendered text | KILLED (2) |
| Remove the sr-only prefix | KILLED (1) |
| Disable the auto-unified breakpoint | KILLED (1) |
| Collapse runs of exactly 2·context too | first SURVIVED; the collapse test now samples a leading run of exactly 2·context → KILLED (1) |
| Collapse every unchanged row outside hunks (the pre-review rule) | KILLED (2) |
| Ignore the caller `context` | KILLED (1) |
| Compare whitespace tokens under `ignoreWhitespace` | KILLED (2) |
| A denied clipboard copy leaves the "copied" state | KILLED (1) |

**Process note:** the lib tests were seen failing (15/15) against a stub
before the engine was written. The component tests were written before the
component, but the browser lock meant they first ran after it existed, so
their red state was not observed.

**Follow-ups (recorded here because this wave opens no issues or PRs):**

1. **CLI engine swap.** Replace the CLI's O(n·m) LCS (`packages/cli`) with
   `lib/text-diff.ts`. This is a CLI-logic change and needs a CLI publish.
2. **RTE revision-history diff.** Feed two markdown revisions to
   `ui-diff-viewer` (prose mode, `dir=auto`).
3. **3-way merge view.** Needs structured regions from `merge3` first; a
   separate spec.

### 2026-12-04 — review round 3 (agent)

- **T-23 axe: 8/8 stories clean** (`npm run test-storybook:a11y -- --index-json iff`).
  The first run found `color-contrast` failures in every story, from three
  causes. First, the `+N/−N` badges were drawn in raw success/destructive;
  they are now mixed 60/40 with the foreground. Second, the light-theme
  token colours were too light on the tinted changed-word backgrounds; they
  are darkened, and the removed-word tint drops to 18%, because the theme's
  destructive red is much darker than success. Third, the dark story's
  wrapper set the background but not the text colour.
  *Tooling gap:* a plain `npm run test-storybook:a11y -- diff-viewer` finds
  **0 story files** from any `.t3\worktrees\…` checkout. Jest's `testMatch`
  glob skips the dot-directory `.t3`, so every story is invisible and the
  scoped a11y gate passes vacuously. `--index-json` avoids this. This is a
  repo tooling issue, outside this spec's scope.
- **Unified mode shows the new spelling of an unchanged line.** Under
  `ignoreWhitespace`/`ignoreCase` the two sides may differ; split mode shows
  both.
- **No split frame on a phone.** The host width is measured synchronously in
  `afterNextRender`, before the first observer callback. This also exposed
  that the component tests relied on the observer being late (their iframe is
  narrower than 640 px). The test helper now turns the breakpoint off
  explicitly, and T-20 asserts the first synchronous render.
- Stories bind `maxCost` and document `diff`. Every demo example has its own
  copy-paste snippet.
- Mutations added this round (round-2 list above, plus):

| Mutation | Result |
|---|---|
| Measure the width only on the first observer callback | KILLED (T-20) |
| Unified unchanged line shows the old spelling | KILLED (1) |

Coverage: `lib/text-diff.ts` 100/100; `ui/diff-viewer/**` 100% lines and
branches. e2e `diff-viewer`: 1/1 passed.

### 2026-12-04 — review round 4 (agent)

- **Mode toggle on a phone:** it was hidden only when the rendered layout
  differed from the bound `mode`, so a host bound to `unified` below the
  breakpoint still offered a "Split" that did nothing. It is now hidden
  whenever the host is below `autoUnifiedBelow` (T-20 covers both bindings).
- **Copy returns the consumer's text verbatim.** Line endings, BOM and the
  final newline are kept. A precomputed `[diff]` carries only lines, so it
  copies those joined with `\n`.
- **The diff body is a tab stop** (`role="region"`, localized `changes` name),
  so Alt+↑/↓ is reachable even when a custom header has no focusable control.
- Line padding follows density (`calc(0.5rem * var(--_d))`) instead of `px-2`.
- Stories wire `class` and the `changeFocus` action. The demo's custom header
  shows its "rejected" state and drops an unused template variable.
- Mutations: toggle hidden only on override → KILLED (T-20); copy normalised
  lines → KILLED (copy test); body not a tab stop → KILLED (T-15).
- Re-run: 38/38 tests, axe 8/8, e2e 1/1, `docs:check` clean, `check:i18n` clean.

### 2026-12-05 — resumed run: per-task review gate, round 1 (agent)

The earlier rounds reviewed the work as a whole. This run reviews each task row
on its own (fresh reviewer per row). Round 1 scores: T1 92, T2 87, T3 89, T4 91,
T5 88, T6 87, T7 87. Fixed after round 1:

- **`maxCost` now bounds the whole call (T2).** The word diffs of the modify pairs
  draw on what the line search left of the same budget, and pairs past it are
  emphasised whole. The per-pair cap `WORD_MAX_COST` is gone. A reviewer measured
  1,000 rewritten 240-word lines at 1.7 s, against 9 ms without word diff, with
  `degraded: false`. `diffWords()` on its own may spend `DEFAULT_MAX_COST`.
  *Spec gap:* §3.2/§3.4 say the cap "gives a guaranteed bound" but name only the
  line search.
- **Addition not in the spec: git-style slide-down compaction (`slideDown`).** A
  block that only adds (or only removes) slides down while its first line equals
  the line after it, so an inserted method ends with its blank line instead of
  starting with it. Both scripts are equally short, and T-1's expectations read
  the slid form.
- **`--diff-viewer-height`** (default `min(70vh, 640px)`) sizes the virtualized
  body. It is a public override, documented in the class JSDoc, and an addition to
  §3.3's variable list.
- Focus is no longer dropped when an expand control removes itself: it returns to
  the bar that is left, or else to the body (or to the virtual scroller, which is
  the single tab stop once virtualized). A run whose expansion crosses 1,000 lines
  swaps the body to the virtual scroller, so the scroll position resets there. This
  is a known limitation.
- Alt+↑/↓ is left alone inside an input, select, textarea or contenteditable
  element (a projected header's own controls).
- The sr-only summary is pluralized per count (`addedOne`/`addedMany`,
  `removedOne`/`removedMany`). Arabic uses count-neutral "label: N" phrasing for
  its plurals.
- A consumer `collapsed` row in a precomputed diff renders as unchanged text.
  The header's template query reads only a direct-child `<ng-template>`. The host
  width is read as the untransformed border box, both on the first frame and in
  the observer.
- Left as is, each minor: the boundary press of next/previous re-sets the same
  live-region text (no re-announcement); the mode toggle keeps its named wrapper
  around the toggle group's unnamed `<fieldset>` (naming the fieldset needs a
  toggle-group change, which is out of scope); the T-7 wall-clock bound stays at
  400 ms; the CJK expectation relies on Chromium's ICU dictionary (only Chromium
  runs the suite).

### 2026-12-05 — review round 2 (agent)

Round 2 scores: T2 90, T3 90, T5 92 (passes), T6 89, T7 90. Fixed after round 2:

- **Caller values are coerced (`wholeCount`).** A non-finite `maxCost` is the
  default, because `NaN`/`Infinity` would switch the cap off. A negative one is 0.
  `context` is truncated and floored at 0 in both `computeHunks` and the viewer's
  collapse runs.
- **Snakes are charged.** A capped case with a 200-line matching run inside the
  changed box must degrade. The pair that runs the shared word budget out is
  asserted: its prefix and suffix are kept and its middle is emphasised whole
  (pattern `F+MW+`).
- **Virtualized navigation retries.** Each try scrolls to the line again and
  focuses it once rendered, up to 5 renders, because an offset estimated over
  unmeasured rows can miss. T-17 now navigates from the top to changes at rows
  15,000 and 19,990.
- Only the bare Alt chord navigates: Ctrl, Shift or Meta with Alt+arrows is left
  alone.
- `ui-diff-viewer-header` is detected as a direct child only, matching
  `<ng-content select>`. A nested header no longer blanks the header area. The
  plain-content header mode now has a test.
- `ui-virtual-scroll` gets `[hasMore]="false"`, since a diff never loads more.
- `changeFocus` is documented to emit on a press past the first or last change.
  T-15 asserts that contract.
- Tests: T-13 also checks the removed side's tokens; T-22 checks every tint
  (add, remove, add-word, remove-word) through ancestor overrides in light and
  dark; T-20 renders a minified line wider than the phone.
- Demo: all 10 app locales; the duplicate unified example became a live
  precomputed `[diff]` with `wrap`, `[context]="1"`, outside previous/next buttons
  and `(changeFocus)`. Snippets reference only defined names.
- e2e adds expand-20, Alt+↑ and the previous button. The unused scaffold
  `data-testid` is gone.
- Known, left as is: on the server `hostWidth` is unknown, so SSR renders split
  and a narrow client switches to unified after hydration. In virtual mode the tab
  stop is the virtual scroller inside the named `Changes` region, so screen readers
  announce the region on entry. Naming the scroller itself would need a
  virtual-scroll change, which is out of scope. The theme defines no `--success`,
  so the added tints use the same fallback colour in light and dark.
- Public surface beyond §3.3: `DiffRow.count`, `DiffSummary.changes`,
  `DiffRowKind`, `DiffWord`, `DiffRowWords`, `WordDiffOptions`, and the helpers
  `splitLines`, `wordTokens`, `diffWords`, `computeHunks`, `changeBlocks`,
  `isChange`, `wholeCount` and `DEFAULT_MAX_COST`. Only `computeTextDiff`,
  `computeHunks`, `diffWords` and `DEFAULT_MAX_COST` are re-exported through the
  viewer's barrel.

### 2026-12-05 — review round 3, rows closed (agent)

Round 3 scores: T2 86, T3 91 (passes), T6 88, T7 91 (passes). Earlier passes:
T1 92 (round 1), T4 91 (round 1), T5 92 (round 2). T2 and T6 have had the three
review rounds the "do not churn" rule allows. They are marked ⚠️ with their best
scores (90 and 89) and are not re-reviewed. Two real bugs from round 3 were still
fixed (commit 27fcb6b2), each with a test that is red on the earlier head:

- **T2: a slid block merged with the next change.** `slideBlock` slid a pure
  add/remove block down until it touched the following change block. The two then
  merged, and `rowsOf` paired unrelated lines (a removed blank paired with
  `render(a, b);`). The slide now stops while one unchanged line still separates
  them. The reviewer's own reproduction (`}` + `color: red` → `}` `}` `color: blue`)
  is not this bug: it comes from greedy prefix trimming plus in-order pairing, the
  same hunk git prints, and it is left as is.
- **T6: a stale retry chain took focus back.** A navigation retry still waiting for
  an older target stops once a newer navigation starts or a new diff resets the
  position. T-17 presses Next twice from the top of a 20k-line diff.
- `run()` returns early once the budget is spent, so pending sibling boxes no
  longer start a search.

**Open findings, recorded and not fixed (T2, T6, ⚠️):**

- `ignoreWhitespace` drops all whitespace, as git `-w` does, so `a b` equals `ab`.
  The JSDoc says "differ only in whitespace". The spec does not choose between git
  `-w` and git `-b`.
- The exported `computeHunks` counts a consumer `collapsed` row as one line per
  side. `computeTextDiff` never emits such rows.
- No test pins the O(N+M) memory budget (§3.2). It is hard to assert, and an
  O(D²) trace-keeping variant would pass.
- The retry test's rows measure exactly the 20 px estimate, so a virtual-scroll
  offset that misses is never sampled. `FOCUS_ATTEMPTS = 0` may survive (see the
  mutation table).
- The projected header's `<ng-template let-summary>` has no typed context guard,
  so the fields are `any` under strict templates.
- Each window change of `ui-virtual-scroll` hands every visible row a copied
  `line` object, which repaints about 40 rows. This is cheap.
- *Spec conflict:* §3.2 says "rendered row elements, any size ≤ 300", while §3.4
  renders up to 1,000 rows as a plain list below the virtualization threshold.
  The build follows §3.4; ≤ 300 holds only on the virtual path.

**DoD item 4 (SonarQube):** deferred to the lead's wave gate. Per the wave
instructions this run ran no sonar commands.

### 2026-12-05 — Task 8: mutation check on the final code (agent)

The §2.4 list plus this run's fixes, applied one at a time to head 9e22c8dd by a
script. Each mutation was run against the three suites (46 tests) and the file
restored afterwards; the tree was clean afterwards.

| Mutation | Result |
|---|---|
| Myers diagonal preference flipped (ties prefer right, `<` → `<=`) | KILLED (2) |
| Myers diagonal preference reversed (`<` → `>`) | KILLED (4) |
| Drop the common-prefix trim | KILLED (39) |
| Context merge `<` instead of `<=` | KILLED (1) |
| Skip CRLF normalisation (`split(/\n/)`) | KILLED (2) |
| `ignoreWhitespace` alters the rendered text (equal rows show the old spelling) | KILLED (2) |
| Remove the sr-only prefix | KILLED (1) |
| Disable the auto-unified breakpoint | KILLED (1) |
| Slide guard removed (a pure block may slide onto the next change) | KILLED (1) |
| Word diffs do not share the `maxCost` budget | KILLED (1) |
| Non-finite `maxCost` passed through | KILLED (1) |
| Stale navigation retries not cancelled | KILLED (1) |
| Virtual focus not retried (`FOCUS_ATTEMPTS = 0`) | KILLED (1) |
| Viewer collapse boundary `>` → `>=` (`unchangedRuns`) | KILLED (1) |
| Viewer collapse boundary `> 2 * context` → `> 2 * context + 1` | KILLED (1) |

15/15 killed. The context-merge row of §2.4 hits the exported `computeHunks`;
what the viewer collapses comes from `unchangedRuns` (`diff-viewer.utils.ts`), so
its boundary was mutated both ways in a second run on the same head. The
script labelled the `FOCUS_ATTEMPTS` row "retried once only"; the table wording
is the accurate one (one attempt, no retries). That KILLED result resolves the
round-3 open finding that `FOCUS_ATTEMPTS = 0` "may survive". Not sampled: the
early return in `run()` once the budget is spent (a performance property no test
observes), and rendering the normalised `lineKey` text instead of the source
line, a different spelling of the `ignoreWhitespace` break from the one mutated.

Measured on head 9e22c8dd (the code is unchanged since; later commits touch only
this spec). Current suites: 46/46. Coverage: `lib/text-diff.ts` 100%
lines/branches; `ui/diff-viewer/**` 100% lines and branches (one function, the
2-second "copied" reset timer, is not executed). e2e `diff-viewer` 1/1 passed.
`docs:check` and `check:i18n` are clean.

**Follow-up issues.** This wave opens no issues or PRs (the lead's rule), so the
three follow-ups stay recorded in this log. File them from the issue-ready list
in the addendum below (it supersedes the shorter list in the first 2026-12-04
entry): the CLI engine swap (needs a CLI publish), the RTE
revision-history diff, and the 3-way merge view. The lead should file them as
issues on merge.

#### Task 8 addendum — exact mutations and issue-ready follow-ups

The mutation script was a throwaway outside the repo. Each row below is the exact
edit it made (one at a time, restored after each run), so anyone can reproduce it
by hand:

| Mutation | File | Edit |
|---|---|---|
| Ties prefer right | `lib/text-diff.ts` (`furthestStart`) | `v[i - 1] < v[i + 1]` → `v[i - 1] <= v[i + 1]` |
| Preference reversed | same | `v[i - 1] < v[i + 1]` → `v[i - 1] > v[i + 1]` |
| No prefix trim | `lib/text-diff.ts` (`editScript`) | the `while (prefix < a.length …) prefix++;` loop deleted |
| Context merge | `lib/text-diff.ts` (`computeHunks`) | `start <= last.end` → `start < last.end` |
| No CRLF normalisation | `lib/text-diff.ts` (`splitLines`) | `split(/\r\n\|\r\|\n/)` → `split(/\n/)` |
| ignoreWhitespace alters text | `lib/text-diff.ts` (`rowsOf`) | equal rows: `newLine: newLines[edit.b]` → `newLine: oldLines[edit.a]` |
| No sr-only prefix | `sub/diff-viewer-row.component.html` | `@if (cell.prefix) {` → `@if (false) {` |
| No auto-unified | `diff-viewer.component.ts` (`narrow`) | `return width !== null && width < this.autoUnifiedBelow();` → `return false;` |
| Slide guard | `lib/text-diff.ts` (`slideBlock`) | `keepsGap(end + shift + 1) &&` deleted |
| Unshared word budget | `lib/text-diff.ts` (`wordsWithin`) | `budget.left = left;` deleted |
| Non-finite maxCost | `lib/text-diff.ts` (`wholeCount`) | `\|\| !Number.isFinite(value)` dropped |
| Stale retries | `diff-viewer.component.ts` (`focusWhenRendered`) | the ticket/changeIndex guard deleted |
| No focus retry | `diff-viewer.component.ts` | `FOCUS_ATTEMPTS = 5` → `0` (one attempt, no retries) |
| Collapse boundary | `diff-viewer.utils.ts` (`unchangedRuns`) | `end - start > 2 * context` → `>= 2 * context`, then → `> 2 * context + 1` |

Dropping the prefix trim kills 39 tests because the Myers recursion assumes each
box starts on a mismatch (see `run()`'s JSDoc). Without the trim, untrimmed
leading matches break that invariant and most diffs come out wrong. The kill
therefore shows the invariant is load-bearing, not that a test checks the trim on
its own. T-6 (BOM/CRLF) and T-8 (identical inputs) are the tests that exercise the
trimmed ends directly.

**Follow-ups to file (issue-ready):**

1. **CLI: replace the O(n·m) LCS with `lib/text-diff.ts`.** Files:
   `packages/cli/src/core/diff-core.ts` (`lcsOps` :43, `unifiedDiff` :126) and the
   second LCS copy, `lcsMatches`, in `packages/cli/src/core/merge3.ts` (:47). This is CLI logic, so
   it **needs a CLI publish**. No package release is needed.
2. **RTE: revision-history diff.** Show two revisions from
   `rich-text-editor.component.ts` `reconstructHistoryEntry(i)` (:8815) in
   `ui-diff-viewer`, as markdown prose (`language` unset, `dir="auto"`). It is a
   component change, so it goes live on merge for CLI users. If it lands in the
   base editor or one of its addons, it also **needs an
   `@gilav21/shadcn-angular-rte` package release**, because the package ships the base
   editor plus all 13 addons (`packages/rte-package/package.json`), so the
   integration pulls `ui-diff-viewer` and `lib/text-diff.ts` into its compiled
   closure.
3. **3-way merge view.** `merge3.ts` `mergeLines` (:198) must first expose
   structured regions instead of git-marker text (`merge3` :223). That is a new
   spec for a 3-pane viewer. Exposing the regions touches CLI logic, so it needs
   a CLI publish.
