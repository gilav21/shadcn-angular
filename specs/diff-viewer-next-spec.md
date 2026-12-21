# Diff viewer — reviewer features and agent-age changes

> **Status:** owner-approved feature list (2026-12-11); each feature's open
> questions (0.2) are decided before its task starts.
> **Prerequisites:** `diff-viewer-spec.md` (on master), Wave 0
> (`specs/large-components`) merged. `diff-viewer-review-spec.md` for the
> features that touch threads (F4, A4).
> **Related:** the multi-file container (review spec D8) takes the cross-file
> halves of F3, A5 and A6.

The viewer already has split/unified, word diff, moved-code detection, ignore
whitespace/case, folded unchanged lines with expand, syntax highlighting, wrap,
Viewed and fold. This spec adds what mature viewers have and ours lacks (F1–F7)
and what reviewing agent output needs (A1–A7).

---

## 0. Decisions

### 0.1 Taken by the owner (2026-12-11)

| # | Feature | Decision |
|---|---|---|
| F1 | Find inside the diff | **Must have.** |
| F2 | Line links and range selection | **Must have.** |
| F3 | Changes since your last review | **Yes.** |
| F4 | Batch suggestions | **Yes; the developer decides whether accepted suggestions are hidden** (an input). |
| F5 | Rendered view | **Yes.** Markdown: a **Rendered / Text** toggle in the diff viewer, and the same toggle in `ui-file-viewer` (it shows `.md` as plain text today). Image diffs with it. |
| F6 | Copying | **Must copy without markers, and copy each side** (old, new, both). |
| F7 | Keyboard shortcuts | **Must have.** |
| A1 | Keep or undo each change | **Yes.** |
| A2 | Live diff while an agent writes | **Yes.** |
| A3 | Annotation layer | **A task**; the owner was unsure of its value — the case is in 0.2, and it is the one feature that may be dropped at review. |
| A4 | Invite an agent into a thread | **Yes** — specified in `diff-viewer-review-spec.md` (D15). |
| A5 | Why-notes and a reading order | **Yes.** |
| A6 | Grouping mechanical changes | **Yes.** |
| A7 | Proof attached (tests run) | **Yes — the owner's favourite.** |

### 0.2 Open — decide before the feature's task starts

- **A3, why an annotation layer?** Threads are conversations; most things an
  app wants to show on a line are not: which agent or prompt wrote it, whether
  a test covers it, a lint error, a risk score, a possible leaked secret. Without
  a layer each becomes its own input, or apps fake them as threads (noise in
  the conversation list, counted as open). One `[annotations]` input renders
  all of them as small gutter marks with a tooltip and a filter, and A7's
  coverage and A6's "formatting only" badge render through it too. If dropped,
  A7 needs its own gutter marks. **Recommendation: keep it, as the base A7
  builds on.**
- **F3, where does "last reviewed" come from?** The viewer cannot know
  versions. Proposal: the app passes `[reviewedText]` (the new text as it was
  when the reader last marked the file Viewed); the viewer offers "All changes /
  Since last review", and Viewed turns itself off when `newText` no longer
  matches what was marked (GitHub does this). The app stores the text or a hash.
- **F5, a rendered markdown diff.** Proposal: diff the markdown by blocks
  (heading, paragraph, list item, code block, table row), render each block
  with `rich-text-view`, and mark added / removed / changed blocks with the
  same colours; inside a changed paragraph, the word diff. A changed table or
  code block shows old above new. Alternatives (diffing rendered DOM) are
  fragile with sanitization.
- **A1, what does Keep/Undo emit?** Proposal: controlled, like suggestions:
  `(changeDecision)` with the change, the choice, and the resulting full text
  (new text with the undone changes reverted). The app keeps or discards it.
- **A2, how live?** Proposal: the app updates `newText` as the agent writes;
  the viewer re-diffs at most once per animation frame and within `maxCost`,
  keeps the reader's scroll anchored to the line they look at, and marks the
  change being written. `live` input switches this on.
- **F7, which keys?** Proposal below (3.7); only while focus is inside the
  viewer, never overriding the browser's own (Ctrl+F is taken over only when
  the viewer has focus and the body is virtualized).

---

## 1. Product Manager section

### 1.1 Use cases — definition of done

| ID | Use case |
|---|---|
| UC-F1 | A search box (button, and Ctrl+F while the viewer has focus) finds text on both sides, including rows not rendered by the virtual body; "3 of 17", next/previous scroll to and mark the match; options for case and whole word; folded unchanged lines that match are expanded. |
| UC-F2 | Click a line number to select it, shift-click to extend; the selection is a `model()` (`side`, `startLine`, `endLine`) the app can set to open the viewer at a range; "Copy link" emits `(lineLinkCopy)` with the range so the app builds its own URL. The review composer starts from this selection. |
| UC-F3 | With `[reviewedText]`, a toggle shows "Since last review": only what changed between the reviewed version and now; Viewed turns off by itself when the file changed after it was marked. |
| UC-F4 | "Add to batch" on suggestions collects them; "Apply N suggestions" emits one `(suggestionBatchAccept)` with the patched full text; conflicting (overlapping) suggestions cannot both join. `hideAccepted` (developer's choice) hides accepted suggestions and their resolved threads. |
| UC-F5 | For markdown, a Rendered / Text toggle: rendered shows block-level changes with the house colours. `ui-file-viewer` gets the same toggle for `.md` files. For images: side by side, swipe and fade modes. |
| UC-F6 | Copying a selection gives the code only: no +/− markers, no line numbers; in split, a selection stays inside one side. Each change has Copy old / Copy new; the header has Copy old file / Copy new file / Copy as patch. |
| UC-F7 | Shortcuts for next/previous change and thread, Viewed, fold, wrap, split/unified, find, Resolve, Accept; "?" opens their list. Every shortcut has a visible button (touch rule). |
| UC-A1 | With `decidable`, each change has Keep / Undo, plus Keep all / Undo all; a decided change shows its state and can be reverted; `(changeDecision)` carries the resulting text. |
| UC-A2 | With `live`, `newText` updating several times a second renders without flicker, without jumping the reader's scroll, with the change being written marked; when it stops, the diff settles. |
| UC-A3 | `[annotations]` puts marks in the gutter or on a line range: kind, label, optional severity and icon, tooltip/popover on tap; a filter shows/hides by kind. Built-in kinds render authorship, coverage, risk, lint and secrets; a pure `detectSecrets(text)` helper is included. |
| UC-A5 | `[walkthrough]`: ordered steps (anchor + markdown note). A "Walk through" button runs the steps with the tour component; each change's note can also show collapsed above it. |
| UC-A6 | The viewer groups changes that are the same edit repeated ("`getUser` → `fetchUser` in 12 places") into one group that is kept, undone or marked viewed once; formatting-only changes get a badge and can fold away. |
| UC-A7 | `[evidence]`: test runs the app passes (name, status, duration, what lines each covers). A summary bar ("42 passed, 1 failed"); each change shows the tests covering it and their status; an uncovered change is marked; a failed test jumps to its change. |
| UC-X | Every feature: RTL, 320 px, touch (≥ 44 px), screen readers (announced counts and states), locales, Storybook, demo. |

### 1.2 Out of scope

- Storing anything, running tests, running agents (the app does; D2 of the review spec).
- Cross-file search, reading order and grouping — the multi-file container spec.
- Three-way merge / conflict resolution — a separate component if wanted.

---

## 2. QA section — tests are written first

| ID | Layer | Behaviour |
|---|---|---|
| T-F1 | unit + browser | Search over view lines finds matches in unrendered and folded rows; next scrolls the virtual body to the match (rendered geometry); counts announced. |
| T-F2 | component | Click / shift-click / keyboard selection; setting the model scrolls to the range; `lineLinkCopy` payload. |
| T-F3 | unit + component | Interdiff of reviewed → new; Viewed clears when `newText` differs from the marked text and stays when equal. |
| T-F4 | unit + component | Batch patch equals applying each in order; overlapping suggestions refused; `hideAccepted` both ways. |
| T-F5 | unit + browser | Block diff of markdown (input classes: paragraph edit, inserted heading, moved list item, table row edit, code block edit); the toggle; file-viewer toggle; image modes at 320 px. |
| T-F6 | browser | Clipboard text of a selection across added/removed rows contains no markers or numbers; split selection stays in one column; per-change copy buttons. |
| T-F7 | component | Each shortcut acts only with focus inside; "?" dialog lists them; each has a button. |
| T-A1 | unit + component | Reverting undone changes gives the right text (LF/CRLF, final newline, adjacent changes); Keep all / Undo all; revert a decision. |
| T-A2 | browser | Text growing over 50 updates: no layout shift of the line under the reader (rendered geometry), re-diff budget held, marker on the changing hunk. |
| T-A3 | component | Annotations render per kind on the right rows (split, unified, virtual); the filter; `detectSecrets` input classes (AWS-style key, JWT, private key block, a false-positive-looking hash). |
| T-A5 | component | Walkthrough order, notes, tour start/stop. |
| T-A6 | unit | Repeated-edit grouping: identical rename in N places → one group; similar-but-different edits → not grouped; formatting-only detection. |
| T-A7 | component | Summary counts, per-change coverage, uncovered marking, failed test → change. |

Mutation check per task, house rules.

---

## 3. Architecture section (sketch; each task refines its part)

- **3.1 Shared base: line ranges.** F2 selection, review anchors, annotations,
  walkthrough steps and evidence coverage all use the review spec's
  `DiffAnchor` (side + lines + optional columns). One type, one mapping from
  anchor to view rows, built once.
- **3.2 Find (F1)** searches the view-line model, not the DOM, then asks the
  virtual body to scroll to the row — the same path `goToChange` uses.
- **3.3 Interdiff (F3)** is `diff(reviewedText, newText)` rendered with the
  same body; "Viewed" stores a fingerprint of `newText` the app keeps.
- **3.4 Decisions (A1) and suggestions (F4)** share one pure patcher in
  `lib/diff-review.ts` (`applySuggestion` grows into `applyEdits`).
- **3.5 Live (A2)** diffs incrementally where possible (only the tail changed)
  and coalesces updates per frame; scroll anchoring keeps the first visible
  row's offset.
- **3.6 Annotations (A3), evidence (A7), walkthrough (A5)** render through one
  gutter-mark slot per row, so the row grid gains one column, not three.
- **3.7 Shortcuts (F7)** proposal: `j`/`k` change, `n`/`p` thread, `v` Viewed,
  `f` fold, `w` wrap, `s` split/unified, `/` or Ctrl+F find, `r` resolve, `a`
  accept, `?` help. Locale-independent keys; all rebindable through an input.
- **3.8 Rendered markdown (F5)** reuses `rich-text-view` lazily (as the review
  spec's D9); `ui-file-viewer` gets the toggle for `.md` independently.

---

## 4. Task table

| # | Task | Depends on |
|---|---|---|
| N1 | Shared anchor → rows mapping (3.1) | review spec task 1 |
| N2 | F6 copy without markers; one-side selection; copy buttons (T-F6) | — |
| N3 | F2 line selection model, link copy (T-F2) | N1 |
| N4 | F1 find over view lines, virtual scroll to match (T-F1) | — |
| N5 | F7 shortcuts + help dialog + rebinding (T-F7) | N4 |
| N6 | F3 since-last-review, Viewed fingerprint (T-F3) | 0.2 decided |
| N7 | F4 batch suggestions, `hideAccepted` (T-F4) | review spec task 7 |
| N8 | F5a `ui-file-viewer` markdown Rendered / Text toggle | — |
| N9 | F5b markdown block diff + rendered toggle in the diff viewer (T-F5) | 0.2 decided, N8 |
| N10 | F5c image diff: side by side, swipe, fade | — |
| N11 | A1 Keep / Undo per change, `applyEdits` (T-A1) | 0.2 decided |
| N12 | A2 live mode: coalesced re-diff, scroll anchoring, writing marker (T-A2) | 0.2 decided |
| N13 | A3 annotation layer + `detectSecrets` (T-A3) | N1, 0.2 decided |
| N14 | A5 walkthrough notes + tour (T-A5) | N1 |
| N15 | A6 repeated-edit grouping, formatting-only badge (T-A6) | N11 |
| N16 | A7 evidence: summary, per-change coverage, uncovered marks (T-A7) | N13 |
| N17 | Stories, demo (an agent change set with evidence and a walkthrough), locales, e2e, 320 px pass, performance, Sonar gate | all |

A4 (invite an agent) is task 5c of `diff-viewer-review-spec.md`.

---

## 5. Build log

### 2026-12-11 — feature list approved (lead)

Owner approved F1–F7 and A1–A7 (A3 with doubt; case in 0.2). F4 adds
`hideAccepted`; F5 adds the file-viewer markdown toggle; F6 adds copying each
side. Spec written; open questions per feature in 0.2.

### 2026-12-13 — N2 (F6, copying) and N4 (F1, find) built

**N2 / F6.** A selection inside the body copies through a `(copy)` handler that
reads the line elements the selection touches (clipped at both ends): signs,
line numbers and the screen-reader prefixes sit outside them, so none is
copied. In split, a pointer down in a cell sets `data-select-side` on the body
and the other column turns `user-select: none`, so the drag itself stays in one
column; the handler also copies only the column the selection started in. A
selection that reaches outside the body is left to the browser. Each change
gets a bar above it (`ui-diff-viewer-change-actions`) with Copy original / Copy
modified (a side the change lacks has no button) — the same slot A1's
Keep/Undo and A5's notes can use. The header keeps Copy original / Copy
modified file and adds Copy as patch: `formatPatch()` writes what `git diff`
writes (removed before added, `-6` without `,1`, the "No newline at end of
file" note), from an exact re-diff of the texts so the ignore options never
thin the patch; the labels are written verbatim after `---`/`+++` (pass `a/x`,
`b/x` for `git apply`). `formatPatch` is exported.

**N4 / F1.** `findMatches()` searches the rows in the reading order of the
mode (split: old column before new; unified: removed lines before added,
unchanged lines once, new spelling), escapes the query (literal search), and
offers case and whole word (letters, digits, `_` as word characters). It stops
at 5,000 matches and says "N of 5000+". The header's search button or Ctrl/⌘+F
while focus is inside the viewer opens `ui-diff-viewer-find`; typing goes to
the first match, Enter / Shift+Enter (and the arrow buttons) go next /
previous, wrapping round; Escape closes and returns focus to the search
button. Going to a match unfolds the file, opens the whole collapsed run it is
in, then scrolls the virtual body to it through the same retry path as change
navigation (`landWhenRendered`, shared now) and marks it (`data-match`, current
one outlined; `--diff-find-bg`, `--diff-find-current-bg`). Focus stays in the
field. The position is a polite live region in the bar. Custom headers get
`copy(target)` and `openFind()` in their context.

Tests: `diff-viewer.copy.spec.ts` (patch equals `git diff --no-index` output;
new file, one-line counts, identical texts), `diff-viewer.find.spec.ts`
(order per mode, case, whole word, literal regex characters, ignore-case
spelling, cap; `markPieces` cutting token and word pieces), component tests
(per-change copy and patch, find through folded runs with Ctrl+F / Enter /
Shift+Enter / Escape, custom-header context) and browser tests (real selection
copy in split and unified with the user-select geometry; find opening a folded
run of a 20k-line diff and scrolling the virtual body to an unrendered row).
Mutation check: 35 breaks, all killed after adding four input classes the
first round missed (ignore-case spelling, whole word preceded by a letter, the
capped count, Shift+Enter with three or more matches).

Review round 1 (`/code-review high`, 9 findings, all fixed): the split column
is now pinned on the body directly at pointer down (zoneless change detection
ran after the mousedown that starts the selection) and a line-number press
pins its column too; one source for the copied column; reopening find, or a
mode switch, lands on the first match; Copy as patch with nothing to patch
writes nothing and announces "No changes", and a final-newline-only
difference gets its hunk (`textPatch`); focus returns to where find was
opened; the run find opened folds back when the search moves elsewhere; Ctrl+F
also works on Hebrew/Arabic layouts (`code === 'KeyF'`); no boolean
parameter. Ten more mutations, all killed.

Review round 2 (10 findings; 8 fixed, 1 not valid, 1 documented): a split
copy reads every selection range (Firefox splits one per row where it crosses
the unselectable column); Copy as patch keeps each line's break and a BOM
(a CRLF file's patch applies, a line-ending-only change is a change); a
precomputed diff's `collapsed` placeholders cut a hunk and headers are counted
from the rows written; a press on a bar spanning both columns pins the column
under the pointer; a mode switch (also a resize across the breakpoint) keeps
the current match; Enter/Escape during IME composition are the IME's; ⌘F
only on Apple platforms, and a consumer's own text field keeps Ctrl+F; marks
are built per search, so stepping repaints two rows. Not valid: the copy-bar
labels are already `select-none` (ui-button). Documented, not fixed: past the
5,000-match cap ("5000+") later matches are unreachable until the query is
narrowed. Thirteen more mutations, all killed.

Review round 3 (9 findings; all fixed): Copy as patch writes an unchanged
line whose break is on one side only (an unterminated last line on one side)
as a change, so a zero-context patch still applies (`git diff -U0`); its
CR/BOM stand-ins are noncharacters neither text holds, so a text's own
U+FFFE/U+FFFF is written as it is; whole word treats a combining mark as part
of the word (Devanagari vowel signs, decomposed accents); find folds back
only the run it opened and the reader has not changed since (Expand all
stays expanded); exactly 5,000 matches reads "5000", not "5000+"; a mode
switch whose current match has no twin in the new mode lands on the next
match from that row, not the first; Ctrl+F on a header control that holds no
text (the Viewed checkbox) opens find; the "No newline" writer no longer
takes a boolean switch. Eight more mutations, all killed.

Open for the owner: (1) Ctrl+F is taken over whenever focus is inside the
viewer, not only when the body is virtualized as 0.2's F7 note proposed;
(2) matches in folded runs are counted at once, but only the run holding the
current match is open (find folds it back when it moves on); (3) the change bar adds one short row above every
change.

### 2026-12-13 — N8 done: file-viewer markdown Rendered / Text toggle

Branch `file-viewer/markdown-toggle` (from `c5df389c`).

- **API.** `markdownRenderer: FileViewerMarkdownRenderer | null` (a loader,
  `() => Promise<Type>`; the component gets the file's text on `value`) and
  `markdownView = model<'rendered' | 'text'>('rendered')`. The usual value is
  `() => import('./ui/rich-text-view').then(m => m.RichTextViewComponent)`.
- **Why a loader input, not `import('../rich-text-view')` inside the viewer.**
  In the copy model a static path to a component the consumer did not install
  fails their build, so "plain text when it is not installed" (review spec D9)
  needs the app to name the renderer. A loader keeps it lazy: it runs only when
  a markdown file opens, once per loader. Unset, pending or rejected: the text
  view stays and no toggle shows. The registry lists `rich-text-view` under
  `optionalDependencies`; the hard dependency added is `toggle-group`.
- **Default `rendered`.** A markdown file is written to be read rendered; the
  source is one click away, and without a renderer the text shows anyway.
- **Markdown is known by** `.md` / `.markdown` (the `filename` input or the
  file's own name, URL loads included) or a `text/markdown` / `text/x-markdown`
  type; the bytes alone cannot tell markdown from text.
- Pressing the pressed toggle item keeps it pressed (as the diff viewer's
  split / unified toggle). The toolbar row now wraps (320 px).
- Locales: `markdownView`, `markdownRendered`, `markdownText` in all ten.
- Tests: unit (shipped, stub renderer) for the toggle, MIME detection and
  `markdownView="text"`, a non-markdown file (no toggle, loader never called),
  and the fallback (no renderer / loader rejects / renderer removed while
  loading); browser, with the real `rich-text-view`, for sanitized untrusted
  markdown (`<script>`, `javascript:` link, `onerror`) and 44 px touch targets.
  29 mutants of the change, all killed.
- N9 (diff viewer) can reuse the same input shape for its own toggle.
- Review round 1 fixed: a MIME type with parameters (`text/markdown; charset=utf-8`,
  as a fetch returns it) is markdown; a display `filename` no longer hides the
  file's own `.md` name; a loader that failed is tried again by the next
  markdown file (the comment said so, the effect never re-ran); the toggle
  shows only while the file is shown. Also fixed in `file-type-detector`:
  UTF-8 text in any script is text (it counted only ASCII, so a Hebrew, CJK
  or Cyrillic README was "unknown" and reached neither view).
- Review round 2 fixed: the toolbar no longer clips controls at 320 px on a
  touch screen (the controls group kept `shrink-0`, so its wrap never applied)
  and a long file name truncates again on a wide viewer instead of pushing the
  controls to a second row (the title takes `grow basis-32`); both guarded by
  a browser layout test. A loader that throws is handled like one that
  rejects; a short file cut inside a UTF-8 character is not text.
- Review round 3: the renderer is not fetched in custom mode (it could not
  show). Rendered markdown loads the remote images it links to, which the text
  view never did; an enclosing `[uiRichTextAllow]` image policy reaches the
  renderer (browser test), and the `markdownRenderer` JSDoc says so.
  **Open for the owner:** block remote images by default in the rendered view?
  rich-text-view has no block-all value (an empty host list means no policy),
  so a default would need a new rich-text-view option.
