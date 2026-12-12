# Scheduler — Data Sources & Integrations — Spec

> # 🛑 STOP — READ BEFORE ANY WORK
>
> **This spec depends on:** `scheduler-model-and-rules-spec.md` ·
> `scheduler-views-spec.md`
>
> **Before writing any code, verify each prerequisite is complete** by checking
> its Completion Log — every task row must show a review score ≥ 91.
>
> **If any prerequisite is incomplete: STOP IMMEDIATELY. Do not start. Do not
> work around it. Do not implement the prerequisite yourself.** Alert the user
> that this spec is blocked, name the missing prerequisite, and end your turn.
>
> It can run **in parallel with** `scheduler-interaction-and-editing-spec.md`.
> The only shared file is `scheduler.component.ts`, where it adds one input
> (`dataSource`) and the store wiring. Coordinate the merge on the integration
> branch; the store code should be in its own file
> (`scheduler-data.store.ts`) so the conflict stays one import line.

**Status:** not started
**Scope:** how a developer connects the scheduler to their systems:
- a `SchedulerDataSource<T>` contract (load by range, save changes, live
  deltas) and the store behind it (range cache, optimistic writes, rollback,
  version conflicts, realtime merge);
- a dependency-free `fetch` helper;
- ready adapters for the **Google Calendar** and **Microsoft Graph** event
  shapes;
- ICS feeds;
- **spreadsheet import and export** (XLSX/CSV, column mapping, validation
  report);
- free/busy marking sources;
- documented, tested recipes for REST, `HttpClient`, Supabase/Firestore/SignalR
  realtime, and server-side validation in Node.

**Source:** `specs/scheduler-use-cases-and-integrations.md` §3 G-11…G-14 and §4.

---

## 0. What already exists (verified 2026-12-04)

| Need | Verified state |
|---|---|
| Spreadsheet reading | ✅ `lib/parsers/xlsx-reader.ts`, `lib/parsers/xlsx.ts` (XLSX), `lib/parsers/zip-reader.ts`, `inflate.ts`; `ui/data-table/data-table.utils.ts:667` `parseClipboardGrid(text): string[][]` (TSV/CSV). ⚠️ The CSV parser lives in data-table. **Move it to `lib/csv.ts`** and re-point data-table, rather than importing data-table from the scheduler. |
| Column mapping UI | ✅ `ui-field-mapper` (`field-mapper.component.ts:154`): `start`/`end` item lists, `links = model<FieldMapperLink[]>`, `maxLinks`, `searchable`, `linkTone`. Fits "spreadsheet column → item field". |
| Spreadsheet export | ✅ The data-table export addon exists (`ui/data-table/addons/export/`). Check whether its CSV/XLSX writers live in a reusable lib file. If they live in the addon, **extract the writer to `lib/`** in this spec, with data-table re-pointed, and record the decision in the build log. Never copy it. |
| ICS | ✅ After the time-library spec: `parseICS`, `toICS`. |
| HTTP helpers | ⚠️ None in the library, and none needed: `fetch` + `AbortSignal` cover it with no dependency. |

---

## 1. Product Manager section

### 1.1 Business logic

The scheduler never calls a server itself. A developer hands it a **data
source** and it does the bookkeeping that every team otherwise rewrites:
- it asks only for ranges it hasn't loaded;
- it cancels requests made stale by fast navigation;
- it shows a change at once, and undoes it if the server says no;
- it notices when someone else changed the same item;
- it merges other users' updates as they arrive.

Formats from other systems map with ready adapters, and spreadsheets come in
through a guided import.

### 1.2 Why the customer wants this

Every scheduler integration repeats the same fragile code: debounce
navigation, fetch by range, keep a cache, fake optimism, roll back on error,
handle "someone else edited this", wire websockets. Doing it once, tested,
behind a 3-method interface makes "connect it to my backend" a 20-line task
for REST, GraphQL, Supabase, Firebase or a .NET SignalR hub alike. Spreadsheet
import is how real rosters and timetables arrive on day one.

### 1.3 Use cases — definition of done

| ID | Use case |
|---|---|
| UC-1 | `[dataSource]="source"` replaces `[items]`; the scheduler calls `load(range, { signal })` for the visible range (plus the rules' lookaround), shows a non-blocking loading state, and renders the result. |
| UC-2 | **Range cache:** navigating back to a loaded range does not call `load` again until `invalidate(range?)` or `staleAfter` passes. Overlapping requests are merged to the missing sub-ranges. Fast navigation aborts superseded requests through the `AbortSignal`. |
| UC-3 | `load` may return `Promise<T[]>`, `Observable<T[]>` (from `HttpClient`) or `T[]`; errors render an inline retry state (localized) and emit `loadError`. |
| UC-4 | **Optimistic save:** every `SchedulerChange<T>` (incl. batch) is applied immediately, then `save(change)` runs. On success the server's returned items (if any) replace the optimistic ones, so server-assigned ids and fields arrive. On failure the change is rolled back, a toast shows the error, and `saveError` emits. |
| UC-5 | **Concurrency:** if the adapter maps `version` (etag/rowversion/updatedAt), it is sent with updates. A `SchedulerConflictError` thrown by `save` (e.g. from HTTP 409) refetches the affected items, rolls back, and shows "Someone else changed this item" with Reload/Keep-mine (Keep-mine retries with the new version). |
| UC-6 | **Realtime:** `subscribe(range, push)` receives `{ upserted?: T[]; removed?: string[] }` deltas, merged by id into the cache. An incoming change to an item being dragged or edited is deferred until the drop or close and then reconciled. Unsubscribed on range change/destroy. |
| UC-7 | `createFetchDataSource({ url, query: range => params, parse?, save?: { method, body }, headers? })` builds a REST data source on `fetch` with AbortSignal and JSON. No dependency. |
| UC-8 | **Google Calendar:** `GOOGLE_EVENT_ADAPTER` reads/writes the Google Calendar API `Event` resource (`start.dateTime`/`start.date`, `timeZone`, `recurrence: ['RRULE:…']`, `recurringEventId`, `originalStartTime`, `etag` as version, `attendees`, `location`). It is verified against fixtures copied from the API's documented examples, with the URL cited in the fixture. |
| UC-9 | **Microsoft 365:** `GRAPH_EVENT_ADAPTER` reads/writes the Microsoft Graph `event` resource (`start`/`end` as `dateTimeTimeZone` with **Windows zone names** mapped through the time library's Windows→IANA table, `isAllDay`, `recurrence.pattern/range`, which is converted to and from RRULE, `seriesMasterId`, `type: occurrence/exception`, `@odata.etag` as version). It is verified against fixtures from Graph's documented examples. |
| UC-10 | **ICS feeds:** `createIcsDataSource({ fetch: () => Promise<string> })` turns any ICS text source (CalDAV, an Outlook/Google "secret address" proxied by the consumer's backend) into a read-only data source of `SchedulerEvent`. |
| UC-11 | **Spreadsheet import (G-13):** `<ui-scheduler-import [adapter] [itemTypes] (importItems)>` walks the user through four steps: 1. drop an XLSX/CSV file; 2. pick the sheet and header row; 3. map columns to item fields with `ui-field-mapper`, with suggestions by name similarity (Hebrew headers included) and date/time format detection; 4. review: valid, invalid and conflicting rows, each with the reason, run through `validateFormValue` per type plus the rules. It emits one `batch` create of the valid rows. |
| UC-12 | **Spreadsheet export:** `exportRange(range, { format: 'csv' \| 'xlsx', columns? })` writes the occurrences in the range with dimension labels and times in the display zone. |
| UC-13 | **Free/busy marking sources (G-14):** `[markingSources]` (each `load(range) → SchedulerMarking[]`, cached like items) shade other people's busy time or block unavailable resources without making them items. |
| UC-14 | **Recipes, each a working demo page with a mock backend** and a docs section: REST with `createFetchDataSource`; `HttpClient`; Supabase Realtime; Firestore `onSnapshot`; SignalR/WebSocket; Google via the consumer's backend + `GOOGLE_EVENT_ADAPTER`; Node/Express handler that runs `validateSchedule` before saving and serves `toICS` as a feed. The demos use in-memory fakes; the docs show the real calls. **Nothing in the library imports Supabase, Firebase, SignalR or googleapis.** |
| UC-15 | **(rev 5) Server rule rejections and overrides:** `save` may reject with `SchedulerRuleRejection { violations }`, checked with the `isRuleRejection` helper. `createFetchDataSource` maps an HTTP 422 whose body is `{ violations }` to it. The store rolls the change back, and the views show those violations with `source: 'server'`. `change.meta.overrides` is sent with `save`. The Node recipe uses `validateChange` + `runRuleActions` (model spec UC-51). |
| UC-16 | **(rev 5) Keys and key data:** a data source may provide `keys(dimension, range)` and `keyData(dimension, key)` (the worker list, room seats, contract hours). Both are cached like ranges and feed the rules' `keys`/`keyData` and the grouped views' rows. Realtime deltas never run hooks (model UC-45). With `ruleAuthority: 'server'`, the recipe shows the server running them. |

### 1.4 Explicitly out of scope

- OAuth or any auth flow, token storage, calling Google/Microsoft/CalDAV APIs
  from the browser.
- Offline persistence (IndexedDB queue).
- Server frameworks: the Node recipe is documentation plus a tested pure
  function, not a shipped server package. A compiled core package for backends
  is a maintainer decision (use-case analysis §4).
- Conflict *merging* (field-level three-way merge). Conflicts are reload or
  retry.

---

## 2. QA section — tests are written FIRST

> **The agent must write every test in this section before writing any
> implementation code.**

The data store is tested with a scripted fake backend that records calls and
can delay, fail, return 409, or push deltas, driven by fake timers. The
adapters are tested against committed fixtures of the real API JSON shapes.

### 2.1 Traceability

| Test ID | Test name | Proves | Type |
|---|---|---|---|
| T-1 | `loads the visible range plus lookaround; loading state; render` | UC-1 | component |
| T-2 | `cache: back-navigation hits cache; overlap fetches only the gap; invalidate; staleAfter; abort of superseded requests` | UC-2 | unit (store) |
| T-3 | `Promise, Observable and array loaders; error → retry state + loadError` | UC-3 | unit + component |
| T-4 | `optimistic apply; server reply replaces ids; failure rolls back exactly (deep-equal) and toasts` | UC-4 | unit + component |
| T-5 | `409 conflict: refetch, rollback, prompt; keep-mine retries with new version` | UC-5 | component |
| T-6 | `realtime deltas merge by id; delta during drag deferred and reconciled; unsubscribe on range change and destroy` | UC-6 | unit + component |
| T-7 | `createFetchDataSource builds URLs, passes signal, parses JSON, saves with method/body` (stub fetch) | UC-7 | unit |
| T-8 | `GOOGLE_EVENT_ADAPTER: timed, all-day, recurring + exception instance, etag; patch writes Google's shape` | UC-8 | unit |
| T-9 | `GRAPH_EVENT_ADAPTER: Windows zone names, isAllDay, pattern/range ↔ RRULE for daily/weekly/absoluteMonthly/relativeMonthly/absoluteYearly/relativeYearly, exceptions, etag` | UC-9 | unit |
| T-10 | `createIcsDataSource over the time library's Outlook/Google fixtures` | UC-10 | unit |
| T-11 | `import: real XLSX roster fixture (Hebrew headers, Excel serial dates) → suggested mapping → review shows invalid and conflicting rows with reasons → batch of valid rows` | UC-11 | component + browser (file drop) |
| T-12 | `exportRange csv/xlsx: columns, display-zone times; xlsx re-reads with the library's reader` | UC-12 | unit |
| T-13 | `markingSources load per range, cached, rendered as shade/block` | UC-13 | component |
| T-14 | `each recipe demo runs against its fake and performs load/save/realtime` (demo-level tests) + `Node handler rejects an illegal change with validateSchedule` (node env) | UC-14 | component + unit (node) |
| T-15 | `lib/csv.ts move: data-table paste tests still pass unchanged` (move tests, do not duplicate) | — (refactor safety) | unit |
| T-16 | Storybook: data-source states (loading, error, conflict prompt), import wizard steps — axe clean | UC-1…UC-5, UC-11 | a11y |
| T-17 | (rev 5) `a 422 with violations rolls the change back and shows the server violations; overrides reach the fake backend in save; the Node recipe rejects a 49 h roster with the message the UI shows, and runs the enter hook once with two clients connected; keys/keyData load once per range and feed a min-hours rule` | UC-15, UC-16 | unit + component |

### 2.2 Edge cases

- **Network:** zero-result ranges; very fast navigation (10 ranges in 1 s);
  a save that resolves after the user already undid it; a delta that deletes
  an item open in the editor (the editor closes with a notice).
- **Import:** empty sheet; merged cells; dates as text in several formats and
  as Excel serials; time zones in the file versus the display zone; 10,000 rows
  (the review step is virtualized).
- **Recurrence formats:** Graph recurrence with `numberOfOccurrences` versus
  `endDate`.

### 2.3 Coverage and mutation check

New files: 100% for the store and the adapters, ≥ 95% for the import UI.
Mutations to try:
- skip the rollback on failure;
- leave the deltas from other users unmerged during a drag;
- map Windows "Israel Standard Time" to UTC;
- fetch the whole range again instead of only the gap;
- ignore the abort signal.

---

## 3. Architecture section

### 3.1 Usability

```ts
export interface SchedulerDataSource<T> {
  load(range: SchedulerRange, opts: { signal: AbortSignal }): Promise<T[]> | Observable<T[]> | T[];
  save?(change: SchedulerChange<T>): Promise<T[] | void> | Observable<T[] | void>;
  subscribe?(range: SchedulerRange, push: (delta: { upserted?: T[]; removed?: string[] }) => void): () => void;
}
```

```ts
// REST in a few lines
source = createFetchDataSource<Shift>({
  url: '/api/shifts',
  query: r => ({ from: r.start.toISOString(), to: r.end.toISOString() }),
  save: { url: '/api/shifts/changes', method: 'POST' },
});
```

```ts
// HttpClient + SignalR, no helper
source: SchedulerDataSource<Shift> = {
  load: (r) => this.http.get<Shift[]>('/api/shifts', { params: { from: iso(r.start), to: iso(r.end) } }),
  save: (c) => this.http.post<Shift[]>('/api/shifts/changes', c),
  subscribe: (r, push) => { const h = (d: Delta) => push(d); this.hub.on('shifts', h); return () => this.hub.off('shifts', h); },
};
```

```html
<ui-scheduler [dataSource]="source" [adapter]="shiftAdapter" [rules]="shiftRules" view="timeline" groupBy="worker" />
<ui-scheduler-import [adapter]="shiftAdapter" [itemTypes]="shiftTypes" (importItems)="source.save!($event)" />
```

```ts
// Google Calendar events fetched by your backend
<ui-scheduler [items]="googleEvents()" [adapter]="GOOGLE_EVENT_ADAPTER" />
```

### 3.2 Efficiency

- The range cache is an interval set per data source, so a lookup costs
  O(log n).
- Merging deltas is O(delta) with an id index.
- The import parses in chunks. For 10,000 rows, mapping and validation finish
  in under 1 s p95 and the UI stays responsive by yielding between chunks.
  Moving this to a worker is out of scope; `specs/parsers-in-web-worker-spec.md`
  is the existing precedent.

### 3.3 DX

- **One interface, three optional powers:** load, save and live updates.
- **Typed errors:** `SchedulerConflictError`, and `SchedulerSaveError` with a
  `userMessage`.
- **Dev-mode warnings:**
  - `[items]` and `[dataSource]` both set: "dataSource wins; items ignored".
  - `save` missing while editing is enabled: "changes are emitted but not
    saved".

### 3.4 Implementation options

**Option 1: no store, only outputs.** The consumer does everything.
- Pros: nothing to build.
- Cons: every team rewrites caching, optimism, rollback and concurrency,
  which is the pain this spec exists to remove.

**Option 2: a data-source contract plus an internal signal store, with an
outputs-only mode kept (`[items]`).**
- Pros: zero work for common backends, and full control remains for those who
  want it.
- Cons: one more concept, and the store is real code to test.

**Option 3: ship adapters for specific backends (Supabase, Firebase).**
- Pros: even less code for those users.
- Cons: runtime dependencies or version coupling to third-party SDKs, which
  breaks zero-dependency. These become recipes instead.

**✅ Chosen: Option 2, with Option 3's backends delivered as recipes.**

### 3.5 Files

```text
packages/components/lib/csv.ts (+ .spec.ts)                 # moved from data-table.utils (parseClipboardGrid) + writer
packages/components/lib/scheduler/data-source.ts (+ .spec.ts) # contract, range cache, createFetchDataSource, createIcsDataSource
packages/components/lib/scheduler/adapters/google.ts (+ .spec.ts, __fixtures__/google-events.json)
packages/components/lib/scheduler/adapters/graph.ts (+ .spec.ts, __fixtures__/graph-events.json)
packages/components/ui/scheduler/scheduler-data.store.ts (+ .spec.ts)
packages/components/ui/scheduler/sub/import/scheduler-import.component.ts / .html (+ steps)
demo/src/app/demos/scheduler/recipes/*.ts                      # one per recipe, with fakes
docs: a "Connecting your backend" page generated into the demo docs
```

### 3.6 Risks

| Risk | Mitigation |
|---|---|
| Google/Graph shapes drift | fixtures copied from the documented examples with source URLs; adapters only read documented fields |
| Graph recurrence ↔ RRULE mismatch | table-driven T-9 for every pattern type; unsupported patterns throw a typed error naming the pattern |
| Optimistic state diverges | rollback restores the exact snapshot (deep-equal tests); server reply is authoritative |
| Moving `parseClipboardGrid` breaks data-table | move tests with it (T-15); `npx shadcn-angular why data-table` consumers run |

---

## 4. Task table (ordered = implementation order)

| # | Task | Proves | Status | Completed | Score | Retrospective |
|---|------|--------|--------|-----------|-------|---------------|
| 1 | Move `parseClipboardGrid` to `lib/csv.ts` (+ writer, or extract the export addon's writer); T-15 | — | ⬜ Not started | — | — | — |
| 2 | Write failing T-2, T-4 (unit parts), T-6 (unit), T-7, T-10; implement `data-source.ts` | UC-2, UC-4, UC-6, UC-7, UC-10 | ⬜ Not started | — | — | — |
| 3 | Write failing T-1, T-3…T-6 (component), T-13; implement `scheduler-data.store.ts` + wiring + marking sources | UC-1…UC-6, UC-13 | ⬜ Not started | — | — | — |
| 4 | Write failing T-8, T-9; implement Google and Graph adapters | UC-8, UC-9 | ⬜ Not started | — | — | — |
| 5 | Write failing T-11, T-12; import wizard and export | UC-11, UC-12 | ⬜ Not started | — | — | — |
| 5b | (rev 5) Write failing T-17; `SchedulerRuleRejection`, 422 mapping, overrides in `save`, `keys`/`keyData` on the data source, authority mode in the Node recipe | UC-15, UC-16 | ⬜ Not started | — | — | — |
| 6 | Recipes with fakes + docs page (T-14); Storybook T-16; `sync-registry --fix`; `docs:regen`; mutation check | UC-14 | ⬜ Not started | — | — | — |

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
