# Query Builder — Spec

> # ✅ NO PREREQUISITES
>
> This spec is self-contained and can start immediately. It depends on no other
> spec in this set (`specs/large-components-index.md`).
>
> The earlier ordering constraint "run after `data-table-contracts`"
> (`specs/ideas-backlog-index.md`) is **satisfied**: every task in
> `specs/data-table-contracts-spec.md` is ✅ (2026-08-25).
>
> ⚠️ It edits `ui/data-table/**`. No other spec in this set touches data-table,
> but check `gh pr list` for open data-table work before starting.
> `form-builder-renderer-spec.md` depends on this spec (it reuses the
> evaluator for show-if rules).

**Status:** not started
**Scope:** extract the data-table's advanced filter builder into a standalone,
table-independent `ui-query-builder` + pure `lib/query.ts`; make it typed,
accessible and exportable; re-point data-table at it.
**Source plan:** `specs/ideas-backlog-2026-08-19.md` §1 Tier A item 2 (named
`query-builder-extraction-spec.md` in the old index; this file replaces that
planned name).

---

## 0. What already exists (verified 2026-12-04)

| Claim | Verified state |
|---|---|
| "It already exists inside data-table" | ✅ `ui/data-table/sub/data-table-filter-builder.component.ts` (255 lines), selector `ui-data-table-filter-builder`; fully controlled: `group = input.required<FilterGroup>()` (:141), `columns = input.required<FilterBuilderColumn[]>()` (:148, `{key, header}` — **no type info**), `labels` (:150), `groupChange` output (:157). Recursive (lists itself in `imports`, :73), unbounded depth, rules tracked by `$index` (:88). Not its own registry entry — a file inside `data-table`'s `files[]` (`registry.json:902`). Public through `ui/data-table/index.ts:14`. |
| Typed value editors / operators per type | ⚠️ **No.** All 12 operators for every column (`OPERATOR_ORDER` :59-62); a single `<input type="text">` value editor (:104-106); typing turns numbers into strings (:171-177). Native `<select>`s, not library components. |
| Evaluator | ✅ `data-table.utils.ts:804` `matchesCondition(cell, op, value)` and `:819` `evaluateAdvancedFilter(group, getValue)`; operators `FILTER_OPS` (:788-801); coercion: numeric-first `looseEquals`, lower-cased text ops, numbers-only gt/lt, **no date-aware comparison**. Pure; imports only types + `stringifyValue`. |
| Types | `data-table.types.ts:314-343`: `FilterOperator` (12), `FilterCondition { type:'condition', column, operator, value? }`, `FilterGroup { type:'group', combinator:'and'\|'or', rules }`, `FilterRule`. |
| Couplings | Toolbar popover `data-table.component.html:384-416`; state `advancedFilter = model<FilterGroup\|null>` (~:1194-1235); view state `DataTableViewState.advancedFilter` (`types.ts:307`, `DATA_TABLE_VIEW_STATE_VERSION = 1`); server contract `DataTableQuery.advancedFilter` (`types.ts:259`), `sameQuery()` compares by reference (:260); locale section `advancedFilter?: FilterBuilderLabels` in all 10 data-table locales (`data-table.locales.ts:46`…) — and `FilterBuilderLabels` also carries two **host-only** labels (`filterButton`, `clearFilters`). |
| Known bug found during survey | ⚠️ `DataTableExportQuery` / `queryState()` (`types.ts:225-234`, component ~:4337) omit `advancedFilter`, so server-side **export ignores the advanced filter**. Fix in this spec (UC-13). |
| Accessibility | ⚠️ Gaps: column/operator/value controls have no accessible name (placeholder only, :91-106); AND/OR toggle has no pressed state or group label (:77-82); groups have no `role="group"`/name; "Remove group" doesn't say which; no announcement or focus move on add/remove; selects/input lack `pointer-coarse` heights; toolbar trigger has no name below `sm` (html :392). |
| Export formats | ⚠️ None (no SQL / Mongo / JSON Logic / URL serialization). |
| Tests | `data-table-advanced-filter.spec.ts` (27 tests: 6 matchesCondition, 4 evaluate, 7 integration, 10 builder), `data-table.component.browser.spec.ts:309,391,412-416`, `data-table-query.spec.ts:57-167`, `data-table-view-state.spec.ts:163-171`, `data-table.coverage.spec.ts:10,266`; no e2e covers the filter. Demo `data-table-demo.component.html:422`; story `data-table.stories.ts:796-819`. |
| Packaging | `@gilav21/shadcn-angular-data-table` closure = `resolveDependencies` of data-table + 3 addons (`packages/cli/scripts/stage-package-lib.ts:30-38,79-112`); a new `query-builder` dependency is pulled in automatically, but its **public API** is only exported if re-exported from the data-table barrel or added to `PACKAGE_ROOTS`. |

---

## 1. Product Manager section

### 1.1 Business logic

`ui-query-builder` lets an end user compose a nested boolean query — groups of
conditions joined by AND/OR, optionally negated — over a list of **typed
fields** the developer declares. Operators and value editors adapt to the
field type (text, number, date, boolean, single-select, multi-select). The
result is a plain JSON tree the developer can:

- evaluate in the browser against objects (`evaluateQuery`),
- send to a server as-is, or convert to **parameterized SQL**, a **MongoDB**
  filter, **JSON Logic**, or a compact **URL string** (and parse it back).

`ui-data-table`'s advanced filter becomes a consumer of this component.

### 1.2 Why the customer wants this

Every reporting screen, segment builder, rule engine and "advanced search"
needs this; today the builder is locked inside data-table, untyped (numbers
become strings, no date picker), and inaccessible. Outside the table, devs
reach for `angular2-query-builder` (unmaintained, Angular 9 era) or
`react-querybuilder` ports, and hand-write SQL/Mongo translation — a classic
injection-bug source.

### 1.3 Use cases — definition of done

| ID | Use case |
|---|---|
| UC-1 | A developer declares `[fields]` (`{ name, label, type, options? }`) and binds `[(query)]`; the user can add conditions and nested groups, switch AND/OR, negate a group (NOT), and remove rules; every edit emits the new immutable tree. |
| UC-2 | Operators offered depend on the field type (text: equals/notEquals/contains/notContains/startsWith/endsWith/isEmpty/isNotEmpty/in/notIn; number: =, ≠, <, ≤, >, ≥, between, isEmpty…; date: on/before/after/between/isEmpty…; boolean: isTrue/isFalse; select: is/isNot/in/notIn; multiselect: containsAny/containsAll/isEmpty…); changing the field resets an incompatible operator and value. |
| UC-3 | Value editors are library components matched to type: `ui-input` (text), `ui-number-input` (number), `ui-date-picker` (date), two editors for `between`, `ui-select` (select), `ui-chip-list`/multi-select (in, multiselect), none for valueless operators; values keep their type (a number stays a number; a date is an ISO date string). |
| UC-4 | `evaluateQuery(query, record, fields)` returns the same answer the current data-table evaluator does for every existing operator on untyped/text data (regression parity), and type-correct answers for numbers and dates (date "on 2027-03-14" matches any time that day in the given zone-less date). |
| UC-5 | `toSql(query, fields, { dialect: 'postgres' \| 'mysql' \| 'sqlite' \| 'mssql' })` returns `{ sql, params }` with **only placeholders for values** and field names validated against `fields` (quoted per dialect); an unknown field throws; no value is ever interpolated. |
| UC-6 | `toMongo(query, fields)` returns a MongoDB filter document; `toJsonLogic(query)` returns JSON Logic; `serializeQuery`/`parseQuery` round-trip a query through a compact URL-safe string. |
| UC-7 | `validateQuery(query, fields)` reports incomplete rules (no field, missing value, between with one bound, unknown field/operator); the component marks them inline and exposes `valid()`. Empty groups are valid and match everything. |
| UC-8 | `maxDepth` limits nesting (the "Add group" button disappears at the limit); `allowNot`, `allowGroups`, `combinators` restrict the UI. |
| UC-9 | Every control has an accessible name ("Field for condition 2", "Operator", "Value"); groups are `role="group"` named "Group 1 (match all)"; AND/OR is a labelled toggle with pressed state; add/remove moves focus sensibly and is announced; full keyboard use; touch targets ≥ 44 px. |
| UC-10 | RTL and all 10 library locales: labels and operator names come from `query-builder.locales.ts`; layout mirrors. |
| UC-11 | At 320 px each condition stacks (field / operator / value on separate rows) without horizontal overflow. |
| UC-12 | **Custom mode:** `<ng-template uiQueryValueEditor="rating" let-ctx>` registers a value editor for a custom field type; `<ng-template uiQueryFieldLabel let-field>` customises field rendering; `class` on host. |
| UC-13 | `ui-data-table` with `enableAdvancedFilter` uses `ui-query-builder`, derives field types from column definitions (`ColumnDef.filterType` or `editType`), keeps its toolbar popover, view state and server query working; **server export now includes the advanced filter**. |
| UC-14 | Saved data-table view-state tokens and server code written for the old shape keep working: `applyViewState` migrates a version-1 token (`column` → `field`) to the new version; the registry `breaking[]` entry documents the renamed types/selector so `update` shows them. *(2026-12-10 integration review: a migrated rule the builder marks invalid, such as `gt` on an untyped column, is kept and marked but no longer filters; the breaking note says so.)* |

### 1.4 Explicitly out of scope

- Drag-and-drop reordering of rules (follow-up; reorder via keyboard
  move-up/down buttons is in scope only if trivial — it is **not** required).
- OData, Elasticsearch, GraphQL filter outputs.
- Server-side execution helpers beyond the pure converters.
- Natural-language → query (the data-table NL filter stays as it is).
- Relative dates ("last 7 days") — follow-up; record in the log if requested.

---

## 2. QA section — tests are written FIRST

> **The agent must write every test in this section before writing any
> implementation code.**

Real-shaped fields: a CRM contacts schema (name text, age number, signupDate
date, active boolean, country select with 20 options, tags multiselect) and
real records. Move — do not duplicate — the existing evaluator tests into
`lib/query.spec.ts`, adapting imports; they are the parity oracle for UC-4.

### 2.1 Traceability

| Test ID | Test name | Proves | Type |
|---|---|---|---|
| T-1 | (moved) existing `matchesCondition`/`evaluateAdvancedFilter` cases, now against `evaluateQuery` with untyped fields — unchanged expectations | UC-4 | unit |
| T-2 | `typed evaluation: number between, date on/before/after incl. timestamps within the day, boolean, in/notIn, multiselect containsAny/All, NOT groups` | UC-4 | unit |
| T-3 | `operatorsFor(type)` table and field-change reset rules | UC-2 | unit |
| T-4 | `toSql per dialect: placeholders only, identifiers quoted, unknown field throws, injection strings stay in params` (inputs include `'; DROP TABLE x; --` and a field named `name"; --`) | UC-5 | unit |
| T-5 | `toMongo and toJsonLogic produce the documented shapes for the CRM query; JSON Logic result agrees with evaluateQuery on 100 records` | UC-6 | unit |
| T-6 | `parseQuery(serializeQuery(q))` deep-equals q for nested, NOT, between, multiselect, unicode values; malformed strings return a typed error | UC-6 | unit |
| T-7 | `validateQuery` flags each incomplete-rule class; empty group valid | UC-7 | unit |
| T-8 | `component: add condition/group, switch combinator, negate, remove — emitted trees are new objects with the expected content` | UC-1, UC-8 | component |
| T-9 | `typed editors render per type and emit typed values (number stays number, date ISO)` | UC-3 | component |
| T-10 | `maxDepth / allowNot / allowGroups / combinators restrict the UI` | UC-8 | component |
| T-11 | `accessible names, group roles, toggle pressed state, focus after add/remove, live announcements` | UC-9 | component |
| T-12 | `he locale: labels translated and layout mirrored (rects)` | UC-10 | browser |
| T-13 | `320px stacks without overflow; coarse targets ≥ 44px` | UC-9, UC-11 | browser |
| T-14 | `custom value editor template for a custom type, custom field label template` | UC-12 | component |
| T-15 | `data-table integration: toolbar popover uses ui-query-builder; column types derived; filtering, query output, view state still work; export query includes advancedFilter` (update the existing integration/query/view-state/browser tests in place — do not add parallel ones) | UC-13 | component |
| T-16 | `applyViewState migrates a v1 token with column keys` | UC-14 | unit |
| T-17 | Storybook: simple, all types, nested + NOT, restricted, custom editor, RTL, mobile — axe clean | all | a11y |
| T-18 | e2e harness `e2e/harness/query-builder/` (consumer install; build a nested query; see the JSON) + extend `e2e/harness/data-table` with one advanced-filter journey | UC-1, UC-13 | e2e |

### 2.2 Edge cases

Empty query; single condition; depth 5; 200 conditions (render < 50 ms);
`between` with reversed bounds (normalized or invalid — pick **invalid** with a
message); select field with zero options; date field values with and without
time; null/undefined record values for every operator; unicode/RTL values.

### 2.3 Coverage

`lib/query*.ts` 100%; `ui/query-builder/**` ≥ 95% lines; data-table changes
covered by the updated tests.

### 2.4 Mutation check (before Done)

Interpolate a value into SQL instead of a placeholder; skip field-name
validation in `toSql`; make NOT apply to the first child only; let `between`
be exclusive; drop the v1 → v2 migration; leave `advancedFilter` out of the
export query again; keep the old operator when the field type changes.

---

## 3. Architecture section

### 3.1 Usability — public API

**Simple mode**

```html
<ui-query-builder [fields]="fields" [(query)]="query" />
```

```ts
fields: QueryField[] = [
  { name: 'name', label: 'Name', type: 'text' },
  { name: 'age', label: 'Age', type: 'number' },
  { name: 'signupDate', label: 'Signed up', type: 'date' },
  { name: 'country', label: 'Country', type: 'select', options: countries },
];
query = signal<QueryGroup>(emptyQuery());
matches = computed(() => contacts().filter(c => evaluateQuery(this.query(), c, this.fields)));
const { sql, params } = toSql(this.query(), this.fields, { dialect: 'postgres' });
```

**Custom mode**

```html
<ui-query-builder [fields]="fields" [(query)]="query" [maxDepth]="2" [allowNot]="false">
  <ng-template uiQueryValueEditor="rating" let-ctx>
    <ui-rating [value]="ctx.value" (valueChange)="ctx.setValue($event)" />
  </ng-template>
</ui-query-builder>
```

Types (`lib/query.ts`): `QueryFieldType = 'text' | 'number' | 'date' |
'boolean' | 'select' | 'multiselect' | (string & {})`, `QueryField`,
`QueryOperator`, `QueryCondition { type: 'condition'; field; operator; value? }`,
`QueryGroup { type: 'group'; combinator: 'and' | 'or'; not?: boolean; rules }`,
`QueryRule`, `QueryIssue`. Functions: `emptyQuery`, `operatorsFor`,
`evaluateQuery`, `validateQuery`, `toSql`, `toMongo`, `toJsonLogic`,
`serializeQuery`, `parseQuery`.

Component inputs: `fields`, `query = model<QueryGroup>()`, `maxDepth = 3`,
`allowNot = true`, `allowGroups = true`, `combinators = ['and', 'or']`,
`locale`, `class`. Signals: `valid()`, `issues()`.

Data-table: `ColumnDef.filterType?: QueryFieldType` (falls back to
`editType`, then `'text'`), `ColumnDef.filterOptions?`. `advancedFilter` model
becomes `QueryGroup | null`. Toolbar labels `filterButton`/`clearFilters` move
into the data-table locale proper (they are host labels).

### 3.2 Efficiency

Evaluation is O(rules) per record with field lookups pre-indexed once per
query (`Map<name, QueryField>`); data-table filtering of 100k rows with a
10-condition query: < 60 ms p95 (measured best-of-3, compare against the
current evaluator on the same data and record both). Rules tracked by a stable
generated `id` (not `$index`) so focus survives removals.

### 3.3 DX

- `query` is plain JSON; safe to persist and send.
- `toSql` errors: `QueryFieldError('Unknown field "emial" — declared fields: name, email, …')`.
- Dev-mode warning when a condition references a field missing from `fields`
  (rendered as an invalid rule, not dropped silently).
- Docs page: "Filter an array", "Send to your API", "Generate SQL safely",
  "Custom field types".

### 3.4 Implementation options

**Option 1 — Move the file as-is into `ui/query-builder/`, keep types/evaluator
in data-table, add types later.**
Pros: smallest diff. Cons: the standalone component would import data-table
types — the opposite of "table-independent"; typed editors would be bolted on
later anyway; form-builder (next) could not use the evaluator without pulling
in data-table.

**Option 2 — Pure `lib/query.ts` (+ `lib/query-export.ts`) as the single
source of types/evaluation; new typed `ui-query-builder` built from library
controls; data-table depends on both and drops its copies.**
Pros: one evaluator for table, form-builder show-if rules and consumers;
typed and accessible from the start; data-table shrinks. Cons: touches
data-table's public types (breaking, pre-1.0 — documented via `breaking[]`
and a view-state migration because tokens are persisted data).

**Option 3 — Keep data-table's builder and write a second, generic one.**
Pros: zero risk to data-table. Cons: two builders and two evaluators to keep
consistent — the drift this repo has paid for before. Ruled out.

**✅ Chosen: Option 2.** Per the project's pre-1.0 rule there are no alias
types left behind for the old names — except the **persisted** view-state
token, which is data in users' databases and therefore migrated.

### 3.5 Files

```text
packages/components/lib/query.ts (+ .spec.ts)          # types, operatorsFor, evaluateQuery, validateQuery, (de)serialize
packages/components/lib/query-export.ts (+ .spec.ts)   # toSql, toMongo, toJsonLogic
packages/components/ui/query-builder/
  index.ts
  query-builder.component.ts / .html / .css
  query-builder.locales.ts      # 10 locales — seed from data-table's advancedFilter sections
  query-builder.directives.ts   # uiQueryValueEditor, uiQueryFieldLabel
  query-builder.component.spec.ts / .browser.spec.ts
  query-builder.stories.ts
  sub/query-group.component.ts / .html
  sub/query-condition.component.ts / .html
  sub/query-value-editor.component.ts / .html
packages/components/ui/data-table/   # edits: remove sub/data-table-filter-builder.*, re-point imports,
                                     # types → lib/query, locales, export query fix, view-state v2 migration
packages/cli/src/registry/index.ts   # new hand-authored entry 'query-builder' (category: form) — sync-registry
                                     # does NOT invent entries (see ideas-backlog-index.md item 2)
packages/components/registry.json    # regenerated; data-table gains dependency query-builder; add breaking[] entry
packages/cli/scripts/stage-package-lib.ts  # decide: re-export ui-query-builder from the data-table package's
                                           # public API (recommended) — record decision in the log
```

Then: `npm run docs:regen` (api-docs, component-docs, llms.txt reference the
old file), update demo `data-table-demo.component.html:422` and the data-table
story, add a query-builder demo page.

### 3.6 Risks

| Risk | Mitigation |
|---|---|
| Regression in data-table filtering semantics | T-1 parity oracle moved verbatim; perf comparison recorded |
| Breaking consumers who imported `DataTableFilterBuilderComponent` / `FilterGroup` | `breaking[]` registry entry + release note; pre-1.0 policy |
| Persisted view tokens break | v1 → v2 migration, T-16 |
| SQL injection via field names | allow-list against `fields`, dialect quoting, T-4 hostile names |
| Compiled data-table package changes | **requires a `data-table` package release** after merge — record in the pending-releases memory; CLI publish not required unless the manifest shape changes (`breaking[]` already exists in the shape) |
| Registry entry missing (sync doesn't invent) | hand-author `registry/index.ts` entry; verify `add query-builder` in e2e |

---

## 4. Task table (ordered = implementation order)

| # | Task | Proves | Status | Completed | Score | Retrospective |
|---|------|--------|--------|-----------|-------|---------------|
| 1 | Move evaluator tests to `lib/query.spec.ts` (T-1) and write failing T-2, T-3, T-7 | UC-2, UC-4, UC-7 | ✅ Done | 2026-12-04 22:32 | 92 | Moving the legacy tests verbatim gave a real parity oracle. Writing the typed classes before the code would have surfaced the emptiness-by-type rule earlier. |
| 2 | Implement `lib/query.ts` (types, operatorsFor, evaluateQuery, validateQuery) | UC-2, UC-4, UC-7 | ✅ Done | 2026-12-04 22:32 | 92 | One rule per semantic (validation reads values as evaluation does) kept the three layers aligned. Took two review rounds to state those rules; state them up front next time. |
| 3 | Write failing T-4…T-6; implement `lib/query-export.ts` + (de)serialize | UC-5, UC-6 | ⚠️ Done, below bar | 2026-12-05 10:53 | 87 (3 rounds: 83, 85, 87) | Reference interpreters (JSON Logic, then MongoDB) turned "agrees with the evaluator" into an executable oracle and found every real drift. SQL still has only snapshots in-repo; a `node:sqlite` agreement test in the Node leg is the follow-up (see build log). |
| 4 | Write failing T-8…T-11, T-14; implement `ui-query-builder` (group/condition/value editor subs, locales, custom templates) | UC-1, UC-3, UC-8, UC-9, UC-12 | ⚠️ Done, below bar | 2026-12-05 12:22 | 88 (3 rounds: 81, 88, 86) | Each round found real accessibility edges (focus into groups, repeated announcements, issue → control association, label-in-name). Naming library internals from outside stays fragile; giving those controls their own `ariaLabel`/`ariaDescribedby` inputs is the follow-up. |
| 5 | T-12, T-13: RTL, mobile stacking, touch sizes | UC-10, UC-11 | ⚠️ Done, below bar | 2026-12-10 09:43 | 90 (3 rounds: 84, 89, 90) | Rendered-rect tests over a fixture holding every value editor caught real gaps (untested Hebrew operator names, an unmeasured select trigger). The open item is §2.2's 50 ms budget: a bare-controls baseline shows the library controls alone exceed it, so the lead has to restate it or schedule virtualisation. |
| 6 | Re-point data-table (T-15, T-16): delete old sub-builder, types, locales, export-query fix, view-state migration, registry entry + `breaking[]` | UC-13, UC-14 | ⚠️ Done, below bar | 2026-12-10 10:19 | 90 (3 rounds: 85, 90, 87) | Every round found a real input class the tests had not sampled: untyped numeric columns, stores that drop null keys, and a typed first column, where a fresh condition hid every row. The lesson: when a component is re-pointed, test its seed state over every field type, not only the type the fixture happens to list first. |
| 7 | Storybook (T-17), demo page, e2e scaffold + data-table journey (T-18), `sync-registry --fix`, `docs:regen`, package public-API decision, mutation check §2.4 | all | ✅ Done | 2026-12-10 11:07 | 91 (3 rounds: 85, 88, 91) | The axe run and a filter on real demo data found what typecheck could not: a story viewport Storybook 10 ignores, an unnamed chip button, and a demo filter that matched 2 rows in 100. A story or demo is only checked once it has run and its output has been read. |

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

### 2026-12-04 — Tasks 1–3 (wave 0, agent `wave0/query-builder`)

- **Sonar (DoD 4):** deferred to the lead's wave gate, as the wave instructions direct; no sonar command was run here.
- **T-1 moved, originals kept until Task 6.** The parity tests live in `lib/query.spec.ts`; the copies in `ui/data-table/data-table-advanced-filter.spec.ts` are deleted in Task 6, together with the legacy evaluator they test.
- **Decided semantics (one rule each, so evaluator, validation and exporters agree):**
  - *Validation reads values exactly as evaluation does.* Every ordered operator, on any type, and equality on number/date read the value as a number or a day; any other operator takes it as text. A day is a real calendar day, alone or followed by a time (`2027-03-14`, `2027-03-14T22:41Z`, `2027-03-14 08:30`).
  - *Values are data.* A value, list item or range bound is text, a number or a boolean; an object (`{ var: … }`, `{ $ne: … }`, a `Date`) is `invalidValue`. A list is validated item by item like a single value.
  - *Option values compare exactly* (numeric-first, never case-folded) for select, multiselect and custom types. A scalar multiselect cell is a list of one. SQL `=` and Mongo `$eq` are not numeric-first: they compare by storage / BSON type (an exporter limit, below).
  - *Emptiness is by type.* An untyped `[]` cell is the text `"[]"` (legacy parity); a multiselect cell is empty when it holds no option.
  - *Dates:* an ISO string's day is read as written; a `Date` or epoch is read in the local calendar.
- **Deviations from the spec text:**
  - One directive per file (`query-value-editor.directive.ts`, `query-field-label.directive.ts`) instead of a shared `query-builder.directives.ts` — the project's one-class-per-file rule.
  - `toJsonLogic(query, fields = [])` takes optional fields: without them every field is untyped. (Review round 7: only a left-out `fields` is untyped; a given `[]` is an allow-list that allows nothing.)
  - T-6 round-trips the query *shape*: serialization drops rule `id`s and `not: false`, which the builder re-assigns (`ensureRuleIds`), so a builder query deep-equals its round trip only after ids are stripped.
  - No `ngTemplateContextGuard` on the template directives: it would need an `eslint.config.mjs` exemption (the `_ctx` naming rule), outside this spec's scope.
  - Registry `testFiles` left out: only components listed in `portable-tests.json` keep them.
- **Exporter limits, documented in each converter's JSDoc:** SQL `LOWER` follows the collation (SQLite folds ASCII only; MySQL/SQL Server default collations are case- and trailing-space-insensitive), `TRIM` strips spaces only, text equality compares text (`'1.0'` ≠ `'1'`), `timestamptz` days follow the session time zone. Mongo `$regex` matches string cells only and BSON dates are UTC days. JSON Logic has no case folding, coerces as JavaScript (whitespace-only text), compares `in`/`containsAny`/`containsAll` strictly, needs array multiselect cells, and checks a date cell's shape, not its calendar.
- **Verification beyond the spec tests:** the SQL output was executed against `node:sqlite` out of band (80 queries × 300 rows, all agreeing with `evaluateQuery`); the spec tests run in Chromium, which has no SQL engine. Mutation check of the fixes: 28 mutants, all killed except one equivalent mutant (dropping the day check in `isCalendarDay` — any two-digit day overflow also moves the month).

### 2026-12-05 — Task 3 closed at the review cap (resumed run)

- **Review rounds:** 83 → 85 → 87. The project's 3-round cap ("do not churn our own bugs") was reached, so the row is ⚠️ with the best score.
- **Fixed in rounds 2–3:** day arithmetic at the calendar's edges (years 0–99 were read as 1900–1999 by `Date.UTC`; no day follows 9999-12-31, so a range ending there is open and nothing is after it), JSON Logic `containsAll` testing a string cell for a substring, blank values on undeclared fields (null reads as `''`, an empty needle matches every cell, a blank equals every blank cell), a `QueryFieldError` whenever any issue is a field issue, a typed error for an unknown SQL dialect, booleans and days bound per dialect (SQL Server `YYYYMMDD`), Mongo's true end-of-text anchor. New: a reference MongoDB matcher checking `toMongo` against `evaluateQuery` on 100 BSON-shaped records over the shared typed agreement queries.
- **Refuted:** "a lone UTF-16 surrogate does not round-trip" — `JSON.stringify` escapes it before `TextEncoder`; probed, it round-trips.
- **Open findings (round 3), documented as exporter limits rather than fixed:** SQL select/multiselect compare by storage type, not numeric-first (`'04'` ≠ `'4'`; JSON `["4"]` holds no `4`; SQLite/SQL Server `containsAll ['4', 4]` counts two values); a boolean value on a text field binds as 1/0 on SQLite/SQL Server; Mongo `{ f: null }` treats a multiselect `[null]` as empty; JSON Logic reads a `true` cell as 1.
- **Open, not fixed:** (a) SQL agreement is verified in-repo by snapshots only; a `node:sqlite` agreement test in the Node leg (`vitest.config.cli.ts`, environment node) would make the out-of-band check part of the suite with no new dependency — the CLI config's include scope needs a decision, so it is left as a follow-up. (b) The Mongo agreement test assumes a machine time zone within ±11 h of UTC (records are noon-UTC BSON dates; the evaluator reads a `Date` in the local calendar) — the documented BSON-UTC-day limit; it fails under UTC+12…+14.
- **Mutation check (task 3, this run):** 13 mutants, 13 killed — including §2.4 "interpolate a value into SQL" and "skip field-name validation in `toSql`", Date.UTC day arithmetic, the 9999-12-31 open bound, Mongo `$lte` day start / `$ne`→`$nin` null / unanchored equals / `containsAll`→`$in`, JSON Logic `containsAll`→substring and both blank-value rules, field-error-only-when-first.
- **Sonar (DoD 4):** deferred to the lead's wave gate.

### 2026-12-05 — Task 4 (`ui-query-builder`)

- **Files beyond §3.5:** `query-builder.context.ts` (the `QUERY_BUILDER` token the group / condition / value-editor parts inject instead of passing a dozen inputs down every level), `query-builder.tree.ts` (pure, immutable tree edits by rule id), and `sub/query-control-name.directive.ts` / `sub/query-control-issue.directive.ts`.
- **Naming library internals:** `ui-number-input`, `ui-date-picker`, `ui-autocomplete` and `ui-chip-list` take no `ariaLabel`, so two directives set `aria-label`, and `aria-invalid` + `aria-describedby` for an issue, on the control's focusable element (text box, combobox or popup button). They re-apply after every render, because a control may replace its inner element, and remove only what they set. Giving those controls their own `ariaLabel` input is the cleaner long-term fix, but it is outside this spec's scope.
- **Issues are described on the control they concern:** field issues on the field picker, operator issues on the operator picker, value issues on the value control(s). The row itself carries only `data-invalid` for styling.
- **NOT toggle:** its accessible name is its visible text "NOT" (WCAG 2.5.3 label in name). The enclosing `role="group"` name ("Group 2 (match none)") supplies the context, so the old `negate` locale key was removed.
- **Combinators:** `emptyQuery(combinator?)` and `createGroup(combinator?)` take the starting combinator. New groups use the first allowed combinator, and a group that holds a disallowed one keeps its toggle visible so the user can fix it. A consumer allowing only OR starts from `emptyQuery('or')`.
- **Dev notice uses `console.error`, not a warning (§3.3):** the project's `no-console` rule allows only `console.error`.
- **Announcements:** a repeated message alternates a trailing no-break space, so the live region changes and the message is spoken again.
- **Editors show loose values as the evaluator reads them:** numeric text (`'18'`), a day with a time (`2027-03-14T22:41Z`), and a numeric option written as text (`'2'`). That matters for task 6, which feeds legacy string values in.
- **§2.2 "200 conditions < 50 ms" and "depth 5":** not covered by task 4's component tests. The render budget belongs with the browser leg (task 5). Depth is bounded only by `maxDepth`, and the recursion has no depth-dependent logic.

### 2026-12-05 — Task 4 closed at the review cap

- **Review rounds:** 81 → 88 → 86 (best 88). The 3-round cap was reached, so the row is ⚠️.
- **Fixed after round 3, not re-reviewed:** the built-in editor follows the operator's value shape as well as the field type, so a field's own `operators` (`number` with `in`, `text` with `between`) gets chips or a new two-box `text-range` editor. A list on a number or date field is edited as chips, which emit text, and validation reads the items as numbers or days. A date picker's button name is the label plus its visible date. The issue directive appends to and restores a control's own `aria-describedby`. The root's id is reserved, so no rule can collide with it. Nested groups indent by container size. The `removeRule` import is aliased.
- **Open (documented, not fixed):** (a) a consumer that round-trips the builder's output through `serializeQuery` / `parseQuery` and binds the parsed result back loses the rule ids (serialization drops them), so every row is re-created on each edit and the focused box loses focus. Keep the builder's `query` as the source of truth and serialize it on change rather than binding the parsed query back. (b) The internal sub-components have no `class` input; they are not exported. (c) T-9 drives the number and autocomplete editors through their models, not by typing.
- **Mutation check (task 4, all rounds):** 22 mutants, 22 killed. Round 1: 10, covering group focus target, repeated announcement, new-group combinator, disallowed-combinator toggle, issue target per control, issue clearing, numeric-first option display, number display, day-with-time display, and option-list emission. Round 2: 7, covering NOT on a negated group, empty combinators, custom-editor issue id, built-in before custom, duplicate ids, numeric-first `offersValue`, and name/issue re-application on a replaced control. Round 3: 5, see the commit.
- **Sonar (DoD 4):** deferred to the lead's wave gate.

### 2026-12-10 — Task 5 (RTL, small screens, touch) — resumed run

- **Resume:** the 2026-12-05 stop left the browser spec and coarse-pointer template classes uncommitted (`3edbf6ce`). After `npm ci` on the merge with master (`5db5b8d3`) and `sync-registry --fix` (already in sync), the query, query-builder and data-table suites passed (33 files, 1018 tests), the WIP spec included.
- **T-12 (`he`):** labels, the group and field names, the operator names and the AND/OR labels render from `QUERY_BUILDER_LOCALES.he`; the host carries `dir="rtl"`; a row reads field → operator → value from the right edge; a nested group indents from the right (`ms-*`, logical).
- **T-13:** at 320 px the field, operator and value boxes stack and nothing crosses the viewport; on a coarse pointer (Chromium touch emulation) every `button`, `input`, `[role="combobox"]` and `[role="button"]` is at least 44×44. The fixture renders every built-in value editor (text, number, number range, date, date range, select, option list, chips) and a nested negated group. `ui-button` and `ui-select-trigger` carry `data-slot`, which the global coarse rule (`packages/styles.css:207`) skips, so they get `pointer-coarse:min-h-11 pointer-coarse:min-w-11` where the builder uses them.
- **§2.2 "200 conditions (render < 50 ms)": not met; reported as a likely spec conflict.** `query-builder.render.workload.spec.ts` (`WORKLOAD=1`) times the builder beside a baseline: 200 rows of the same library controls a condition renders (field and operator `ui-select`, the value editor, the remove `ui-button`) with no builder logic. Every row has a value editor, cycling text, number, date and select. Each run times one change-detection pass (`detectChanges(false)`, no dev-only `checkNoChanges`); an earlier run measured with and without that pass and got the same time (195 vs 195 ms). Measured 2026-12-10 (dev mode, JIT, TestBed, Chromium, best of four): builder 238 ms, baseline 201 ms. The builder adds about 18 %; the rest is the library controls that UC-3 requires. No AOT production build was measured, so these are upper bounds, and whether a production build reaches 50 ms is **unverified**. Even so, the controls alone are 4× the budget in this setup. Left for the lead: restate the budget relative to the bare controls (e.g. "within 25 %"), measure an AOT build, or schedule rule-list virtualisation as a follow-up.
- **Mutation check (task 5):** 9 mutants, 8 killed: the host `dir` binding removed, the nested indent `ms-*`→`ml-*`, the condition row `flex-row` at every width, the coarse classes removed from the remove button, from the value-select trigger and from the NOT toggle, the combinator label hard-coded to English, and the operator label shown as its raw key. **Survived, equivalent under the spec:** the date-range editor's two bounds side by side at 320 px. UC-11 requires field / operator / value on separate rows and no overflow, and both still hold; the number-range editor is two columns at every width by design.
- **Review rounds:** 84 → 89 → 90 (best 90). The 3-round cap was reached, so the row is ⚠️.
- **Fixed after round 3, not re-reviewed:** the Hebrew group and field names in T-12 are built from `he.*` with `interpolate`, not hard-coded. The 320 px test runs in RTL (`he`) as well as LTR, so a physical-side offset that pushes a mirrored row off the left edge is caught. (On its own it does not catch `ms-*`→`ml-*`: an 8 px indent does not overflow. T-12's indent-side assertion does.)
- **Open findings (round 3), for the lead:** (a) §2.2's render budget is unmet, and the workload only logs times. Once the budget is restated, add a relative bound (e.g. builder ≤ 1.25× the bare controls) to the workload, or move the budget to a follow-up. (b) Touch size is measured on the border box, so a hit area enlarged by a pseudo-element would fail; `a`, `select`, `textarea` and `[tabindex]` controls are not sampled (none exist today). (c) The coarse-pointer classes repeat at 8 call sites because `ui-button` and `ui-select-trigger` do not size themselves on a coarse pointer; a library-level fix in those two components is the follow-up. (d) Commit `3edbf6ce` keeps its "wip" title; squash or retitle it at merge.
- **Earlier round-2 notes (task 5):** Round 2's points were addressed: the stacking assertion runs over every condition, the touch test runs at 320 px, the workload renders value editors and skips `checkNoChanges`, and `min-w-11` was dropped from full-width triggers and text buttons. Commit `3edbf6ce` keeps its "wip" title: it is the lead's commit, and rewriting it is outside this run's scope.
- **Sonar (DoD 4):** deferred to the lead's wave gate.

### 2026-12-10 — Task 6 (re-point data-table)

- ~~**Untyped columns keep the numeric comparisons.** A column with neither `filterType` nor `editType` is a `text` field whose `operators` are the text operators plus `gt`, `gte`, `lt`, `lte` and `between` (`UNTYPED_COLUMN_OPERATORS`). The old builder offered all twelve operators on every column, so a saved "Amount > 1000" on an undeclared column stays a valid, editable rule, not an `operatorNotAllowed` issue. The spec's "falls back to `'text'`" holds for the type; the operator list is the deviation.~~ **Reversed 2026-12-10** (integration review, below): no exporter can translate an ordered comparison on a text field, so untyped columns offer the text operators only.
- **What changed:** `ui-data-table-filter-builder` and the table's own evaluator (`matchesCondition`, `evaluateAdvancedFilter`) are deleted. The toolbar popover holds `ui-query-builder` over `queryFields()`, one field per column (`queryFieldFromColumn` in `data-table.utils.ts`): `filterType`, else the type the `editType` implies (`checkbox` → `boolean`, `select` → `select` with its `editOptions`), else `text`. `filterOptions` overrides options. The table filters with `compileQuery` once per data change, reading each cell through its column (so an `accessorFn` column filters on what it displays). `advancedFilter` is `model<QueryGroup | null>`; `DataTableQuery`, `DataTableExportQuery` and `DataTableViewState` hold a `QueryGroup`.
- **UC-13 export bug fixed:** `DataTableExportQuery` gains `advancedFilter`, and `queryState()` fills it, so a server-side export filters what the user sees.
- **UC-14 view state:** `DATA_TABLE_VIEW_STATE_VERSION = 2`. `applyViewState` takes `DataTableViewState | DataTableViewStateV1` (the v1 shape is exported, with `DataTableLegacyFilterGroup`) and applies a version-1 token with each condition's `column` renamed to `field` at every depth (`migrateLegacyAdvancedFilter`). A v1 token with no filter (`null`, the common case) is applied with none. The filter is migrated and shape-checked **before** any state changes, and a v1 filter no v1 build could have written (no `rules`, an unknown operator) refuses the whole token, as an unknown version does. ~~**Semantics are preserved only on columns that declare no type:** there the twelve v1 operators keep their meaning (the T-1 parity oracle).~~ **Corrected 2026-12-10:** on an untyped column the v1 text operators keep their meaning; a v1 `gt` / `lt` / `between` there is migrated, kept and marked `operatorNotAllowed`, and filters nothing until the user changes it. A column with an `editType` or `filterType` is now compared by that type (numbers and days numerically, select option values exactly, checkbox as boolean); that is UC-13's intent, and it is announced as a `breaking[]` entry.
- **Locales:** the builder's words come from `QUERY_BUILDER_LOCALES`; the table hands the builder `localeForChild(this.t, QUERY_BUILDER_LOCALES)`, so a table in `he` gets a Hebrew, RTL builder. The two host labels move into the data-table dictionary as `advancedFilterButton` / `clearAdvancedFilter`. **Spec bug (§0):** "locale section `advancedFilter?` in all 10 data-table locales" — only `en` and `he` had one; the other eight fell back to English. All ten now carry the two labels (ar, de, fr, es, ja, zh, ru, pt translated here). The trigger's label is `sr-only sm:not-sr-only` instead of `hidden sm:inline`, so the icon-only trigger below `sm` keeps its accessible name (§0 accessibility gap). "Clear all filters" is a `ui-button`.
- **Registry:** `sync-registry --fix` adds the `query-builder` dependency and `lib/query.ts`. Hand-authored on the data-table entry: four `breaking[]` entries (selector `ui-data-table-filter-builder` → `ui-query-builder`; the `Filter*` types → `Query*`; the removed exports and methods; the locale section), all `codemod: 'none'`, and `obsoleteFiles` pruning the deleted sub-builder on reinstall. `plan.spec.ts` checks that `collectBreakingChanges(['data-table'])` surfaces them (UC-14, "`update` shows them"); its old rule "every data-table breaking note points at the context-menu addon" is scoped to the addon moves.
- **Fixes in task-4 code that the CLI suite surfaced:** (a) the sub-components (`ui-query-group`, `-condition`, `-value-editor`) get a `class` input merged with `cn()` (house rule; `check-completeness` failed). This supersedes task 4's open item (b). (b) The dev log prefix and the id prefix drop the `ui-` selector name (`[query-builder]`, `query-builder-N`), because `selector-references` flags selector strings a `--prefix` install would leave stale.
- **Package closure:** the `@gilav21/shadcn-angular-data-table` closure grows from 23 to 27 components (query-builder, autocomplete, chip-list, number-input) and from 197 to 232 staged files. The pinned counts in `stage-package-lib.spec.ts` are updated. The public-API decision (re-export `ui-query-builder` from the package) is task 7.
- **Docs:** `docs:regen` was run in full (API docs, llms.txt, component docs, README, file sizes); `documentation.json` was restored to its stub.
- **§3.2 performance:** `data-table-advanced-filter.workload.spec.ts` (`WORKLOAD=1`) filters 100k rows with a 10-condition nested query, with the legacy evaluator copied in as the reference. Measured 2026-12-10 (Chromium, 20 runs each), same 20,890 matches: legacy best 46.8 ms / p95 51.6 ms, query best 16.5 ms / p95 17.0 ms. That meets the < 60 ms p95 budget and is about 3× faster than before.
- **Tests (T-15, T-16), updated in place:** `data-table-advanced-filter.spec.ts` keeps only what the table adds: field derivation for every source, typed filtering through the columns (number between, a day matching timestamps, boolean, select `in`, an `accessorFn` column, NOT), the count and clear, the page reset, and the popover's `ui-query-builder` wired to `advancedFilter` and the badge. Its evaluator copies (already moved to `lib/query.spec.ts` in task 1) and its old builder tests are gone. The query, view-state, coverage and component specs use the new shape, and `queryState` asserts the advanced filter. The browser spec's old builder touch rows are gone (T-13 measures the new controls).
- **Mutation check (task 6, §2.4 items included):** 9 mutants, 9 killed: drop the v1 → v2 migration; refuse v1 tokens; leave `advancedFilter` out of the export query; ignore `filterType`; ignore `editType`; read cells by property instead of through the column; migrate the top level only; keep the page on an edit; leave the builder's `queryChange` unwired. The lock was held for nine runs of four data-table specs (~8 min).
- **Verification:** query, query-builder and data-table specs plus the consumers (`data-table-range-chart`, `conformance.browser`, `locale-labels`, `shortcut-bindings-dialog`, demo `docs` and `demos/data-display`): 48 files, 1239 tests green. CLI suite 113 files, 2246 tests green. Typecheck 0 errors; `typecheck:templates` (ngc) clean; lint 0 errors (3 pre-existing CLI warnings).
- **Review round 1 (85), fixed:** untyped columns keep the numeric comparisons (above); a fifth `breaking[]` entry announces typed comparisons on columns with an `editType`; T-16 covers a v1 token with no filter and one with an unreadable filter (refused, nothing changed); migration happens before any state changes; the `DataTableViewStateV1` type replaces two casts; the popover test types a value in the builder and checks the rows; the builder's locale is tested for a library language and for a custom RTL dictionary in a language the builder has no words for (with `[locale]` unbound the second falls back to LTR English, which `provideComponentLocale` alone would mask); the `i18n.utils.ts` doc example no longer names the removed `advancedFilter` section (the staged rte-package copy is that package's release train and is left alone). §3.2 now also times the table's own path (`filteredData()`, cells read through the columns): best 25.7 ms, p95 28.1 ms on the same 100k rows (evaluator alone p95 17.4 ms, legacy p95 49.8 ms). Round-1 mutants: 4, all killed (untyped columns lose the numeric comparisons, no null guard in the v1 migration, malformed v1 filter applied instead of refused, `[locale]` unbound).
- **Review round 2 (90), fixed:** the `QueryGroup` breaking note now tells server code about negated groups and the seven new operators; a token whose store dropped the null `advancedFilter` key (v1 or v2) is applied with no filter instead of refused; a column's options attach only to a type chosen from a list (a `text` filter over a `select` editor stays text); T-15 covers `filterOptions` over `editOptions` and boolean edit options (offered as `'true'` / `'false'`, which match the boolean cells); the stale `advancedFilter` entry left `locales.spec.ts`. Round-2 mutants: 5, all killed (missing key refused at v2, missing key refused at v1, `editOptions` preferred, options on a scalar type, boolean options not stringified). Stories still name the old builder; they are task 7.
- **Review round 3 (87), fixed after the cap:** (1) a condition still being built (no field, no value, a range with one bound) no longer filters: `finishedQuery` drops it, and any group it empties, before the table filters or sends `DataTableQuery` / `DataTableExportQuery` (`activeAdvancedFilter`); the view state keeps the whole tree so the builder reopens it. Before, a new condition on a number, date or select column (`equals null`) hid every row. A complete rule its field no longer offers (`operatorNotAllowed`, e.g. a migrated `contains` on a select) still filters with its old meaning and is shown as invalid in the builder; a v1 rule with an empty value (`equals ''`) no longer filters. Both are in the typed-comparisons breaking note. (2) The clear button carries `pointer-coarse:min-h-11`, and a browser touch row measures it. That row found the filter popover spilling off the left edge of a 414 px viewport: `ui-popover` clamps the anchor point, not the panel's edge, so a centred panel near the left overflows. The old builder had the same width there, so this predates the change. The data-table popover is now `align="start"`; the general clamp in `popover-content` is left for the lead as a separate issue. (3) The export test asserts that the provider receives `advancedFilter`. Round-3 mutants: 6, all killed (filter by the raw tree, keep emptied groups, raw tree to the server, drop not-offered rules, small clear button, centred popover). **Open, not fixed:** a v2 token's `advancedFilter` is applied without a shape check, while a v1 filter is checked. The unchecked v2 path predates this change.
- **data-table e2e:** `npm run e2e -- data-table` 4/4 passed (data-table, -context-menu, -export, -pivot), with query-builder (18 files) installed in each consumer app; the fixture was reset afterwards.
- **Sonar (DoD 4):** deferred to the lead's wave gate.

### 2026-12-10 — Task 7 (stories, demo, e2e, package, §2.4)

- **Stories (T-17):** `query-builder.stories.ts` has Simple (the playground, every input on Controls, with the emitted JSON), All Field Types (one condition per built-in type), Nested Groups + NOT, Restricted (no groups, no NOT, AND only, a field limited to two operators), Custom Value Editor (a `rating` type edited with `ui-rating`, field labels by `uiQueryFieldLabel`), RTL (Hebrew) and Mobile (375 px). axe: 7/7 clean (`test-storybook:a11y`); also the 30 data-table stories and 8 autocomplete stories after their changes.
- **axe found two real defects, fixed:** `ui-autocomplete`'s chip remove buttons had no accessible name (`button-name`, critical). They are now "Delete <item>" in the common locale's words, tested in the autocomplete browser spec. The builder's option-list editor uses that autocomplete. The stories' scrollable JSON `<pre>` blocks get `tabindex="0"` (`scrollable-region-focusable`).
- **The Storybook build found one:** `query-control-issue.directive.ts` iterated a `NodeList` with `for…of`, which compiles only with the `dom.iterable` lib. Storybook's tsconfig lacks it, and so does Angular's default consumer tsconfig. It now uses `Array.from`, as the rest of the library does. `npm run typecheck` does not cover that config; `typecheck:templates` and the Storybook build do.
- **Storybook under `.t3`:** the runner's file mode matches no story file in a worktree under a dot folder, and a junction does not help, because jest resolves the real path. `--index-json <title-pattern>` against the booted server works. Every run was capped with `timeout 900`.
- **Demo:** a Query Builder page (Inputs, `query-builder`): a customer list filtered live by `evaluateQuery`, with the JSON and the PostgreSQL `toSql` output; while a condition is unfinished the list keeps the last complete query (a `linkedSignal`); a flat AND list; a custom `rating` editor. Locales en + he. The data-table demo's advanced-filter section uses typed columns (`filterType` number / select), a two-way `[(advancedFilter)]` starting tree and a copy-paste snippet; the data-table story is renamed `AdvancedFilter` and starts from a typed select column and a saved tree.
- **e2e (T-18):** `e2e/harness/query-builder` is a consumer install that builds a nested, negated query through the UI (Add condition, Add group, field / operator / value pickers, OR, NOT) and checks the JSON it emits. `e2e/harness/data-table` gains a second, toolbar-enabled table: a new condition hides no row; Score > 15 leaves Charlie and Alice; the badge shows 1; Clear all filters restores the rows. The original sort test is scoped to its own table. `npm run e2e -- query-builder data-table`: 5/5 passed. One earlier run failed only because an orphan server held port 4250.
- **Package public API (decision):** the `@gilav21/shadcn-angular-data-table` package re-exports `ui-query-builder` (`query-builder` joins `PACKAGE_ROOTS['data-table']`; the closure is unchanged, since it was already a dependency). It also re-exports `lib/query` and `lib/query-export` through a new `PACKAGE_PUBLIC_LIB`. `[(advancedFilter)]` holds a `QueryGroup`, and the package could not name it before; a server can now filter with `toSql` / `toMongo`. CLI barrels are unchanged. `npm run build:package -- data-table` built cleanly, and its typings export `QueryBuilderComponent`, `QueryGroup`, `compileQuery`, `evaluateQuery` and `toSql`. The package README has an "Advanced filter and the query builder" section. **A data-table package release is required after merge.**
- **Mutation check §2.4 (on `a25a6daf`):** 7 mutants, 7 killed: SQL interpolates a value instead of a placeholder; `toSql` skips field-name validation; NOT applies to the first child only; `between` is exclusive; the v1 → v2 migration is dropped; the export query drops the advanced filter; the old operator is kept when the field changes.
- **Verification:** autocomplete, query-builder, data-table, lib/query and the demo app specs: 66 files, 1239 tests green. CLI suite 2246 green. Typecheck, `typecheck:templates` and lint at 0 errors (the 3 lint warnings in the CLI were already there). `sync-registry --fix` clean; `docs:regen` run, `documentation.json` restored, `docs:check` 0 stale.
- **Sonar (DoD 4):** deferred to the lead's wave gate.
- **Review round 1 (85), fixed:** the Mobile story set `viewport.defaultViewport`, which Storybook 10 removed and the test runner never applied, so its axe run had checked a desktop layout. It now renders the builder in a 375 px container; the builder lays out by container queries (`@md` = 448 px), so that is a phone screen to it in the docs page and the runner alike (axe 7/7 again). The data-table e2e journey makes Score the first filter column, so a new condition is `equals null` on a number: a table filtering by the raw tree hides every row there (mutant run: killed at "Received: 0"). Bob's score is 9, so `> 15` keeps him only under a text comparison. The autocomplete label test samples Hebrew too ("מחק Apple"; a hard-coded English label is killed); `getDisplayValue` gets its JSDoc back. The story's field hints are keyed by type. The demo's JSON panel says it is the applied query, a `serializeQuery` line shows §3.3's "send it to your API", and the age column is `w-16 sm:w-[80px]`. The package re-exports `lib/query` whole, deliberately: the tree helpers are what custom editors build on, so every export there is semver surface. The JSDoc on `PACKAGE_PUBLIC_LIB` says so. Autocomplete consumers (kanban, conformance, RTE typography): 120 tests green.
- **Review round 2 (88), fixed:** the data-table demo's starting filter (`amount > 500 AND (success OR client contains "ben")`) matched about 2 of 100 generated rows: amounts run 50–549 and no client name contains "ben". It is now `> 300 … "Labs"`, about a fifth of the rows. The toolbar badge counted the raw tree, so it read 1 while a just-added condition filtered nothing. It now counts what filters the rows (`activeAdvancedFilter`). "Clear all filters" still shows whenever the builder holds a rule (`hasAdvancedFilterRules`). Unit and e2e tests pin both, and mutants for either revert are killed. The query-builder demo has copy-paste snippets (fields, `[(query)]`, `evaluateQuery`, `toSql`, `serializeQuery` / `parseQuery`, a custom value editor), and its empty row spans the table. The query-builder e2e reads `not: false` as no `not`, which the model permits. `renderPublicApi` puts the root's own barrel first by rule, not by alphabet. Left as documented: `lib/query` is the package's semver surface (above), and no unit test guards an `export *` collision; `build:package` is that check and passed. e2e 5/5 again.
- **Review round 3 (91), passed.** Fixed after it: the query-builder usage snippet now uses `this.query()` / `this.fields` throughout, so it compiles as pasted, and the data-table snippet lists the demo's four status values. Left as minor (knowingly): the root-barrel-first sort has no unit case where it changes the order; no unit test guards an `export *` name collision (`build:package` does); the data-table e2e checks rows but not the badge after Clear (the unit spec covers it); the story `<pre>` blocks carry `aria-label` on a generic role (axe: incomplete, not a violation); the docs page folds "send to your API" and "generate SQL safely" into one section.

### 2026-12-10 — Integration review (`/code-review high` on `specs/large-components`)

Five findings on this spec's code, all fixed on the integration branch:

- **Group spacing.** The S6819 fix turned the group into a `<fieldset>`, but `query-group.component.css` still selected `div[data-slot="query-group"]`, so groups lost their padding and gap. The selectors now match by `data-slot` alone. A browser test measures the padding and gap at 320 px and 900 px.
- **Untyped columns: reverses the Task 6 deviation above.** They no longer offer `gt` / `gte` / `lt` / `lte` / `between`. `toSql` and `toMongo` cannot translate those operators on a text field: a numeric cast of free text fails at run time in SQL. So a server that took the table's query straight to an exporter threw. The new rule is that every operator a column offers, every exporter can translate. A numeric column takes `filterType: 'number'`.
- **What the table applies and sends** (`finishedQuery`). It keeps only the conditions `validateQuery` accepts and drops every nested group left with nothing in it, including one that was empty from the start. Before, a reversed range, a value of the wrong type or a not-offered operator was still applied and sent, so the exporters threw. And "Add group" inside an OR made the table show every row. **This reverses the Task 6 choice** that "a complete rule its field no longer offers still filters". Such a rule is now marked in the builder and filters nothing until the user changes it. The registry's breaking note says so.
- **Duplicate server requests.** `activeAdvancedFilter` compares by content, ignoring rule ids (`sameFilter`, since moved to `lib/query.ts` as `sameQuery`). An edit that changes nothing applied, such as adding a condition or choosing its operator, no longer emits `query`. A test in `data-table-query.spec.ts` covers it.
- **JSDoc.** `QueryControlIssueDirective`'s doc comment now sits on the directive.

### 2026-12-10 — Second integration review (`/code-review high` on `ef945a45`)

Seven findings, all checked against the code, all fixed:

1. **Page reset on edits that apply nothing.** `onAdvancedFilterChange` returns to page 0 only when `activeAdvancedFilter` changed. A condition just added, or an empty group, keeps the page.
2. **Saved v1 `gt` on an untyped column.** The decision above stays: untyped columns no longer offer ordered comparisons. The UC-14 row and the §395 note are corrected to say such a rule is migrated, marked, and no longer filters. The breaking note already said so.
3. **Years 0–99** (time-lib code): see the time-lib spec's log.
4. **Rule ids.** `ensureRuleIds` gives an id-less rule a positional id (`rule-<path>`, de-duplicated), not a random one. Binding back a parsed `?q=` query after every edit therefore keeps the rows and the focus. This closes item (a) of the "Open (documented, not fixed)" note under Task 4. A component test types through that round trip.
5. **v2 token shape.** `readAdvancedFilter` checks a v2 filter as `migrateLegacyAdvancedFilter` checks a v1 one: a group with no `rules`, or a rule that is not one, refuses the whole token. This closes the Task 6 "Open, not fixed".
6. **`not: false`** counts as a missing `not` in `sameFilter` (now `sameQuery`), so toggling NOT on and off sends no new request.
7. **Custom locales.** `DataTableLocale.queryBuilder` (optional) carries builder words for a language the builder does not ship. It is laid over the builder's dictionary for the code. Master's `advancedFilter` labels section is gone, so without this a hand-written table locale could not translate the filter.

### 2026-12-10 — Third integration review (`/code-review high` on `1a87e51a`)

Five findings. Four were fixed:

- **29 February in the date picker.** `fromQueryDate` built `new Date(0, m - 1, d)`, a day in 1900, which has no 29 February, so the picker showed 1 March. It now sets year, month and day in one call.
- **Years below 1000.** `toQueryDay`, the value editor and the data-table's `toLocalDateString` write a four-digit year. Days compare as text, so "999-…" sorted after "2027-…".
- **Focus through a URL round trip on add and remove.** Positional ids alone could not keep focus when a removal renumbered the rows. The builder now remembers the tree it last emitted. A query bound back with no ids that `sameQuery` finds equal to that tree is that tree, so rows, focus and the focus target all survive. A query that carries ids of its own is never replaced.
- **Partial `queryBuilder.operators`** in a table locale is laid over the builder's dictionary one level deep (`resolveLocale`). It no longer replaces the whole section.

`sameFilter` moved to `lib/query.ts` as the exported `sameQuery`, because the builder and the data-table both need it.

**Not fixed, owner's decision:** a saved version-1 `gt` / `lt` / `between` on an untyped column (or v1 `contains` on a typed column) is migrated, kept and marked, but no longer filters. The first review asked for the opposite: an untyped column offering `gt` made `toSql` / `toMongo` throw on the server. Each fix creates the other failure.

### 2026-12-10 — Fourth integration review (`/code-review high` on `dcc6eaa3`)

Run after the owner accepted the untyped-column behaviour above. Two findings in this spec's code, both fixed:

- **An offered operator with no matcher matched every record.** A field's `operators` can offer `isTrue` / `isFalse` on a custom type, or `containsAny` / `containsAll` on a text field. `validateQuery` accepted the condition, and `matcherFor` found no matcher, so `compileRule` returned "match all". Rule: every operator a field can offer has a matcher. An operator its type's table lacks now falls back to the table that owns it (text, then boolean, then multiselect).
- **"[object Object]" in the value box.** The single-value text editor and the chip list used `String()`, unlike the range editor. Both now use `textOf`, so an object value from a tampered URL or view state shows as empty.

### 2026-12-10 — Fifth integration review (`/code-review high` on `0df03b91`)

One bug and four smaller findings. Four were fixed:

- **A select value that is no option filtered every row away.** A saved view holding an option removed since passed validation, matched nothing, and the picker showed it empty with no message. Rule: a select or multiselect condition holds only its options' values, the rule `changeConditionField` already applied. `validateQuery` now reports `invalidValue` for it, so the builder marks it and the data table drops it. A text field's options are suggestions and are not checked; a select with no options yet is not checked either.
- **The fourth round's matcher fallback** applies to declared fields only. An undeclared field stays untyped text, where an operator text cannot apply matches everything, as `toJsonLogic` converts it (the parity test caught the difference).
- **`DataTableLocale.queryBuilder`** is typed section by section (`QueryBuilderWords`), so `{ operators: { contains: '…' } }` compiles, as the merge already allowed. The merge lists the sections, so a new section fails to compile until it is listed.
- **Forms.** `ui-query-builder` is a `ControlValueAccessor`: `[formControl]` / `ngModel` write the query, each edit reports a change, leaving a control marks it touched, and a disabled control makes the builder `inert`. A new `disabled` input does the same.
- **`exportableFields(…, allowUndeclared)`** was split into `exportableFields` and `exportableUntypedFields` (S2301).

**Not changed, owner's decision:** a version-1 view's `gt` on an untyped column no longer filters (third review above). The reviewer asked to at least report it; it is marked in the builder and listed in the breaking-change notes.

### 2026-12-10 — Sixth integration review (`/code-review high` on `d16d8d91`)

Two findings in this spec's code (the scheduler spec logs the others):

- **Server rendering crashed.** `QueryControlNameDirective` and `QueryControlIssueDirective` created a `MutationObserver` in their constructors, which also run on the server, where there is none. The observer now starts in `afterNextRender`; `afterRenderEffect` already applies the names after each render, so nothing is missed before it starts. The test renders with Angular's server flag set and no `MutationObserver`. A sweep of the other new code found no other browser-only API at construction.
- **A bound filter on a key that is no column stops filtering, unseen.** The behaviour stays (the breaking-change note covers a column that is gone), but in development the table now reports it once per field when no builder is shown; with `enableAdvancedFilter`, the builder already reports it.

Also fixed, found by the gate's full test run: the third round's `queryBuilder: {}` in the English table dictionary broke the locale-shape check, which wants every language to match English. English no longer has the key; it is only for a language the builder does not ship.

**Left, nit:** the diff viewer ships en, he and ar, where the query builder and data table ship ten languages. The spec asks for en and he at minimum; the other seven are a follow-up.


### 2026-12-11 — Wave 0 PR review rounds 1–3 (`/code-review high`)

Fixed in this spec's code:

- **Server code could not import the exporters from the package.** The data-table package's root loads every compiled component, so `import { toSql }` failed without Angular. The query model now also ships as `@gilav21/shadcn-angular-data-table/query`, which imports nothing; the root re-exports that entry, so `QueryFieldError` is one class across both paths. Staging refuses a query file that imports outside the entry, and the build gate checks the export and the bundle.
- **`toJsonLogic` with fields read undeclared fields.** Given fields are now an allow-list, as for `toSql` and `toMongo`; without fields everything is untyped, as before.
- **Filter options.** A `select` / `multiselect` column with no options filters as text (round 8 reversed this: a list type keeps its type while its options load, so a restored `containsAny` keeps filtering); a blank edit option (`null`, `''`, through `isMissing`) is left out of the filter options.
- **A form write or reset emitted `queryChange`.** It now writes the builder's own state only.
- **Dropped conditions are reported in development** (`droppedFilterWarnings`), owner's choice for restored version-1 views: with the builder shown, a rule only code can bring in (`operatorNotAllowed`, `unknownOperator`; the builder logs an unknown field itself); without it, every dropped condition. The behaviour stays: such a rule is marked in the builder and filters nothing.
- **Checkbox columns read cells as the checkbox shows them** (`checkboxCellValue`), owner's choice: `1`, `'true'` are true, `0` false, a missing value stays missing. A `1`/`0` column from a SQL store filters as it renders and as `toSql`'s `= TRUE` reads it.
- **"Add condition" is disabled while there are no fields.**

Not changed: the builder's root focus key `'root'` cannot clash with a nested group's id in practice (a group's actions follow its rules, so a nested match comes first in document order, and the root is targeted only once it is empty).
