# Form Builder — Visual Designer — Spec

> # 🛑 STOP — READ BEFORE ANY WORK
>
> **This spec depends on:** `form-builder-renderer-spec.md` · `query-builder-spec.md`
>
> **Before writing any code, verify each prerequisite is complete** by checking
> its Completion Log — every task row must show a review score ≥ 91.
>
> **If any prerequisite is incomplete: STOP IMMEDIATELY. Do not start. Do not
> work around it. Do not implement the prerequisite yourself.** Alert the user
> that this spec is blocked, name the missing prerequisite, and end your turn.

**Status:** not started
**Scope:** `ui-form-builder` — a visual designer that edits a `FormSchema`
(from the renderer spec): palette, structure canvas with drag/keyboard reorder,
property inspector (incl. validators, options, conditional rules via
`ui-query-builder`), live preview through `ui-form-renderer`, JSON
import/export, undo/redo.
**Source plan:** `specs/ideas-backlog-2026-08-19.md` §1 Tier A item 3 ("sibling
of the existing page-builder").

---

## 0. What already exists (verified 2026-12-04)

| Claim | Verified state |
|---|---|
| page-builder's designer can be reused | ⚠️ **Patterns, not code.** page-builder's canvas is `ui-bento-grid` (free 2D x/y/cols/rows, HTML5 DnD palette, `page-builder.component.ts:236-244`) — wrong model for forms, which are an **ordered tree**. Reusable patterns: controlled property editor emitting `{id, prop, value}` (`sub/property-editor.component.ts:59-73`), `@switch` on input type to pick an editor control (html :121-158), export via `showSaveFilePicker` with anchor-download fallback and import via `showOpenFilePicker` with `<input type=file>` fallback (`page-builder.component.ts:403-505`, inline, not factored out), edit/preview toggle (:90, :359-363). ⚠️ Its import validation reports via `alert()` — do not copy that. |
| Ordered/nested reorder with keyboard + touch | ✅ `ui-sortable` (`sortable.component.ts:298-409`): nested paths (`sortable.types.ts`), `reorder`/`dropRejected` outputs, keyboard reordering, aria-live announcements (`lib/sortable-aria-live.ts`), cross-list groups (`lib/sortable-registry.ts`), mouse+touch via `lib/touch.ts`. **Use it for the canvas.** |
| Undo/redo | ⚠️ page-builder has none ("No confirmation and no undo", :338, :541). Pattern to copy: `ui/infinite-canvas/addons/node-editor/node-editor.history.ts` (command + inverse, `COALESCE_MS = 400`, limit 100) — typed to graphs, so write a small schema-command history in the same shape. |
| Rule editing UI | ✅ after prerequisite: `ui-query-builder` with `fields` = the schema's other fields (typed). |
| Live preview | ✅ after prerequisite: `ui-form-renderer`. |

---

## 1. Product Manager section

### 1.1 Business logic

A three-pane designer (palette · structure · inspector) with a Preview mode:

- **Palette:** built-in field types grouped (Text, Choice, Date & time,
  Advanced, Layout: section, step, heading, text, divider) plus consumer
  custom types; drag onto the canvas or activate to append after the
  selection.
- **Structure canvas:** the form as an ordered tree (steps → sections →
  fields) showing each node as a compact card (type icon, label, key, badges:
  required, conditional, validators); select, reorder (drag or keyboard),
  duplicate, delete, move into/out of sections; empty states with guidance.
- **Inspector** for the selected node: label, key (auto-slug from label,
  editable, uniqueness-checked), description, placeholder, default value
  (using the field's own control), width/span, type-specific props (min, max,
  step, currency, accept…), **options editor** (add/reorder/remove, bulk paste
  one-per-line or `value,label`), **validators editor**, **conditions**
  (visible/enabled/required when — `ui-query-builder` over the other fields).
- **Preview:** renders the current schema with `ui-form-renderer`, shows the
  live value JSON and validation state; a device-width switch (mobile/tablet/
  desktop).
- **JSON:** view/copy, import (validated with `validateFormSchema`, errors
  listed inline), export to file.
- **Undo/redo** for every edit (Ctrl/Cmd+Z / Shift+Z / Y, plus buttons).
- The schema is a `model()`; the designer is controlled.

### 1.2 Why the customer wants this

The renderer lets developers store forms as data; the designer lets
**non-developers** (ops, HR, product) create and change them without a
deploy — the actual reason products embed form builders (Typeform-, Jotform-,
Google-Forms-style admin features). Commercial Angular options (Form.io SDK,
SurveyJS Creator) are licensed, heavy, and bring their own design language.

### 1.3 Use cases — definition of done

| ID | Use case |
|---|---|
| UC-1 | A developer binds `[(schema)]` and gets the three-pane designer; every edit emits a new valid `FormSchema` (passes `validateFormSchema`) — or, when the user creates a temporarily invalid state (duplicate key), the issue is shown on the node and in an issues list. |
| UC-2 | Dragging a palette item onto the canvas inserts the node at the drop position (between nodes, into a section, into a step); activating a palette item (click/tap/Enter) inserts after the selection. Works with mouse, touch and keyboard. |
| UC-3 | Nodes reorder by drag and by keyboard (select → Alt+↑/↓ move, Alt+←/→ out of / into section), each move announced; dropping a step inside a section is rejected with feedback. |
| UC-4 | Selecting a node shows the inspector for its type; edits apply immediately and appear in the canvas card and the preview. |
| UC-5 | Key is auto-derived from the label (`"Date of birth"` → `dateOfBirth`) until the user edits the key manually; duplicates are flagged; renaming a key updates every rule that references it. |
| UC-6 | The options editor supports add, remove, reorder, edit value/label, and bulk paste (one per line or `value,label`); duplicate values are flagged. |
| UC-7 | The validators editor adds/removes validators valid for the field type (e.g. `pattern` only for text-like, `min/max` for number/date), with inline parameter inputs and optional custom message; named custom validators from `[validators]` appear in the list. |
| UC-8 | The conditions tab edits `visibleWhen`/`enabledWhen`/`requiredWhen` with `ui-query-builder`, whose fields are the schema's *other* fields with their types; a rule referencing a deleted field is flagged. |
| UC-9 | Duplicate (with a new unique key) and delete (with undo, no confirm dialog) work for fields, sections and steps; deleting a field referenced by rules warns and lists the affected rules. |
| UC-10 | Preview mode renders the schema with `ui-form-renderer`, a value/validity panel, and a mobile/tablet/desktop width switch; returning to edit keeps the selection. |
| UC-11 | Undo/redo restores every edit kind (insert, move, property edit — coalesced while typing, delete, import); history limit 100. |
| UC-12 | JSON panel shows the formatted schema with copy; Import accepts a file or pasted JSON, validates, and lists issues instead of applying a broken schema; Export downloads `<title-or-form>.json` (File System Access API with download fallback). |
| UC-13 | **Custom mode:** `[fieldTypes]` (shared with the renderer) adds palette items with an `inspector` description (`InputDefinition[]`-like) so custom types get property editing; `[palette]` filters/reorders built-in types; `<ng-template uiFormBuilderInspector="rating" let-node let-update="update">` replaces the inspector body for a type; toolbar slot `<ui-form-builder-toolbar>`. |
| UC-14 | Accessibility: panes are landmarks with names; canvas is a tree (`role="tree"`/`treeitem`, `aria-level`, `aria-selected`) navigable with arrows; all actions keyboard-reachable; announcements for insert/move/delete/undo. |
| UC-15 | Responsive: ≥ 1024 px three panes (resizable via `ui-resizable`); 640–1023 px canvas + inspector in a sheet; < 640 px a tabbed layout (Structure / Properties / Preview) with no overflow at 320 px; touch targets ≥ 44 px; RTL mirrors. |
| UC-16 | Performance: a 200-field schema stays interactive — selection < 16 ms, property keystroke to preview update < 50 ms p95. |

### 1.4 Explicitly out of scope

- Collaboration/multi-user editing, schema versioning/publishing workflows,
  storing schemas (consumer persists `schemaChange`).
- Response collection, analytics, theming per form, logic beyond the three
  rule kinds, calculated fields, repeating groups (all out of scope in the
  renderer too).
- AI "generate form from description" (could reuse `lib/ai.ts` later — log as
  follow-up).

---

## 2. QA section — tests are written FIRST

> **The agent must write every test in this section before writing any
> implementation code.**

Start from the renderer's committed fixtures (job application, insurance
claim). Schema-editing logic lives in a pure `form-builder.commands.ts`
(insert/move/update/delete/duplicate/rename-key → new schema + inverse) and is
tested there first; component tests cover wiring only.

### 2.1 Traceability

| Test ID | Test name | Proves | Type |
|---|---|---|---|
| T-1 | `commands: insert/move/update/delete/duplicate on the claim fixture produce the expected schema; apply(inverse(c)) restores it` | UC-1, UC-2, UC-3, UC-9, UC-11 | unit |
| T-2 | `move rejects a step inside a section; moves across steps/sections keep keys unique` | UC-3 | unit |
| T-3 | `slug from label (unicode/Hebrew → transliteration fallback field1…), uniqueness suffixing, rename updates rule references` | UC-5 | unit |
| T-4 | `bulk paste parsing (lines, value,label, quoted commas, blank lines) and duplicate detection` | UC-6 | unit |
| T-5 | `validators allowed per type` table | UC-7 | unit |
| T-6 | `history coalesces typing within 400 ms, limit 100, redo cleared after a new edit` | UC-11 | unit |
| T-7 | `palette drag (mouse + touch) and activation insert at the right place` | UC-2 | browser |
| T-8 | `keyboard reorder and in/out of sections, announced` | UC-3, UC-14 | browser |
| T-9 | `inspector edits update canvas card and preview; field-type-specific props shown` | UC-4 | component |
| T-10 | `options editor add/remove/reorder/paste` | UC-6 | component |
| T-11 | `validators editor params + custom message + named custom validators` | UC-7 | component |
| T-12 | `conditions tab uses ui-query-builder with the other fields typed; deleted-field reference flagged` | UC-8 | component |
| T-13 | `delete of a referenced field warns with the list; undo restores` | UC-9 | component |
| T-14 | `preview renders, value panel updates, width switch; selection kept on return` | UC-10 | component |
| T-15 | `JSON import validates and lists issues; valid import applies and is undoable; export filename` | UC-12 | component |
| T-16 | `custom type palette + inspector description; inspector template override; palette filter; toolbar slot` | UC-13 | component |
| T-17 | `tree roles, aria-level/selected, landmark names, arrow navigation` | UC-14 | component |
| T-18 | `layout at 1280/800/375/320 (rects), no overflow; RTL mirrored; coarse targets ≥ 44px` | UC-15 | browser |
| T-19 | `perf: 200-field schema selection and keystroke-to-preview budgets` (best of 3, logged) | UC-16 | browser, measured |
| T-20 | Storybook: empty, job application, claim (steps), custom type, preview mode, mobile tabs, RTL — axe clean | all | a11y |
| T-21 | e2e harness `e2e/harness/form-builder/` — consumer install; add three fields, set one required and one conditional, preview, fill, see value | UC-2, UC-4, UC-8, UC-10 | e2e |

### 2.2 Edge cases

Empty schema (onboarding empty state); schema with steps vs flat nodes and
converting between them (adding the first step wraps existing nodes into step
1; removing the last step unwraps); 1-option select; deleting the selected
node (selection moves to neighbour); importing a schema with a newer
`version` (rejected with message); custom type missing from `fieldTypes` on
import (node kept, flagged, preview shows placeholder).

### 2.3 Coverage

`form-builder.commands.ts` and history 100%; `ui/form-builder/**` ≥ 95%.

### 2.4 Mutation check (before Done)

Skip updating rule references on key rename; let duplicate keep the same key;
don't coalesce typing; apply an invalid import; allow a step inside a section;
announce nothing on keyboard move.

---

## 3. Architecture section

### 3.1 Usability — public API

**Simple mode**

```html
<ui-form-builder [(schema)]="schema" />
<!-- persist: (schemaChange)="api.saveForm(id, $event)" -->
```

**Custom mode**

```html
<ui-form-builder [(schema)]="schema" [fieldTypes]="[ratingType]" [palette]="['text', 'email', 'select', 'section', 'rating']"
                 [validators]="{ isbn: isbnCheck }">
  <ui-form-builder-toolbar>
    <ui-button (click)="publish()">Publish</ui-button>
  </ui-form-builder-toolbar>
  <ng-template uiFormBuilderInspector="rating" let-node let-update="update">
    <ui-field><ui-field-label>Stars</ui-field-label>
      <ui-number-input [value]="node.props?.max ?? 5" (valueChange)="update({ props: { max: $event } })" />
    </ui-field>
  </ng-template>
</ui-form-builder>
```

Inputs: `schema = model<FormSchema>(emptyFormSchema())`, `fieldTypes`,
`palette`, `validators`, `mode = model<'edit' | 'preview' | 'json'>('edit')`,
`readonly`, `locale`, `class`. Outputs: `selectionChange`. Methods: `undo()`,
`redo()`, `select(path)`, `exportJson()`, `importJson()`. Extends
`FormFieldTypeDefinition` (renderer spec) with optional `palette: { label,
icon, group }` and `inspector: FormInspectorProp[]`.

### 3.2 Efficiency

Schema edits are structural-sharing immutable updates (only the changed path
is copied), so canvas `@for` with `track node.key/id` re-renders only touched
cards; preview re-render is debounced to one frame. Budgets in UC-16.

### 3.3 DX

- One model in, one model out; works with any persistence.
- Issues list mirrors `validateFormSchema` so the designer and the renderer
  never disagree about validity.
- Docs: "Embed a form designer in your admin", "Add your own field type".

### 3.4 Implementation options

**Option 1 — Reuse page-builder (bento-grid canvas) with a forms palette.**
Pros: existing component. Cons: 2D grid placement is the wrong model for an
ordered form; no sections/steps semantics; no undo; HTML5 DnD (touch via "+"
fallback only). Ruled out.

**Option 2 — New designer: pure command layer + `ui-sortable` tree canvas +
inspector + `ui-form-renderer` preview.**
Pros: right data model; keyboard/touch reorder and announcements already solved
by `ui-sortable`; commands give undo for free; preview is the real renderer.
Cons: a new component of moderate size.

**Option 3 — Edit JSON only (code editor + preview).**
Pros: tiny. Cons: misses the actual customer (non-developers). Kept as the
JSON panel inside Option 2.

**✅ Chosen: Option 2.**

### 3.5 Files

```text
packages/components/ui/form-builder/
  index.ts
  form-builder.component.ts / .html / .css
  form-builder.commands.ts (+ .spec.ts)   # pure schema edits + inverses
  form-builder.history.ts (+ .spec.ts)
  form-builder.slug.ts (+ .spec.ts)
  form-builder.locales.ts                 # 10 locales
  form-builder.directives.ts              # uiFormBuilderInspector
  form-builder.component.spec.ts / .browser.spec.ts
  form-builder.stories.ts
  sub/form-builder-palette.component.ts / .html
  sub/form-builder-canvas.component.ts / .html
  sub/form-builder-node-card.component.ts / .html
  sub/form-builder-inspector.component.ts / .html
  sub/form-builder-options-editor.component.ts / .html
  sub/form-builder-validators-editor.component.ts / .html
  sub/form-builder-conditions.component.ts / .html
  sub/form-builder-json.component.ts / .html
  sub/form-builder-toolbar.component.ts
packages/cli/src/registry/index.ts       # hand-authored entry 'form-builder' (category: editor)
```

Uses `ui-sortable`, `ui-resizable`, `ui-tabs`, `ui-sheet`, `ui-form-renderer`,
`ui-query-builder`, `ui-field`, form controls, `ui-button`, `ui-badge`,
`ui-tooltip`, `ui-icon`, `ui-code-block` (JSON view), `ui-toast` — barrel
imports only. Factor page-builder's file export/import helpers into
`lib/file-io.ts` **only if** page-builder is switched to use it in the same
task (no duplicate copies; otherwise write the designer's own and log the
follow-up).

### 3.6 Risks

| Risk | Mitigation |
|---|---|
| `ui-sortable` nesting limits (steps → sections → fields = depth 3) | spike in task 1; record findings; fall back to explicit drop zones only if sortable can't express a rule |
| Inspector sprawl per type | data-driven inspector descriptors (like page-builder's `InputDefinition`), template override for exceptions |
| Preview cost on big schemas | one-frame debounce, UC-16 budget |
| Key rename breaking rules | pure rename command updates references, T-3 |

---

## 4. Task table (ordered = implementation order)

| # | Task | Proves | Status | Completed | Score | Retrospective |
|---|------|--------|--------|-----------|-------|---------------|
| 1 | Spike `ui-sortable` 3-level nesting (log result); write failing T-1…T-6 | UC-1…UC-3, UC-5…UC-7, UC-9, UC-11 | ⬜ Not started | — | — | — |
| 2 | Implement commands, history, slug | same | ⬜ Not started | — | — | — |
| 3 | Write failing T-7, T-8, T-17; shell, palette, canvas (tree, sortable, keyboard, announcements) | UC-2, UC-3, UC-14 | ⬜ Not started | — | — | — |
| 4 | Write failing T-9…T-13; inspector, options, validators, conditions, delete/duplicate | UC-4…UC-9 | ⬜ Not started | — | — | — |
| 5 | Write failing T-14…T-16; preview, JSON import/export, custom types/slots | UC-10, UC-12, UC-13 | ⬜ Not started | — | — | — |
| 6 | T-18 responsive/RTL/touch; perf T-19 | UC-15, UC-16 | ⬜ Not started | — | — | — |
| 7 | Storybook T-20; demo page ("Build a job application form"); `e2e:scaffold -- form-builder` + extend (T-21); `sync-registry --fix`; `docs:regen`; mutation check §2.4 | all | ⬜ Not started | — | — | — |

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

> Wave note: in a parallel wave the agent runs `npm run sonar` while iterating;
> the lead runs the single `npm run sonar:gate` on the integration branch.

---

## 5. Build log

_(append-only; never delete entries)_
