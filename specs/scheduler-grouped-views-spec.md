# Scheduler — Grouped Views (Timeline & Group Columns) — Spec

> # 🛑 STOP — READ BEFORE ANY WORK
>
> **This spec depends on:** `scheduler-model-and-rules-spec.md` ·
> `scheduler-views-spec.md` · `scheduler-interaction-and-editing-spec.md`
>
> **Before writing any code, verify each prerequisite is complete** by checking
> its Completion Log — every task row must show a review score ≥ 91.
>
> **If any prerequisite is incomplete: STOP IMMEDIATELY. Do not start. Do not
> work around it. Do not implement the prerequisite yourself.** Alert the user
> that this spec is blocked, name the missing prerequisite, and end your turn.

**Status:** not started
**Scope:** views organised by a **dimension** of the developer's data.
- **Timeline:** one row per key, time running horizontally, in hours, days,
  weeks or months. This is the shift-roster and room-booking view.
- **Group columns:** day and week time grids split into one column per key,
  as in a clinic by provider or a conference by track.
- **Supporting pieces:** group hierarchy, virtualized rows, key-level
  violation rendering (coverage gaps), and an unscheduled-items tray.
- **Dragging:** between keys (reassign) and onto the timeline.

**Source:** maintainer decision 2026-12-04 (afternoon), reversing the morning's
"no resource view", plus `specs/scheduler-use-cases-and-integrations.md` §3
(G-9, G-10).

---

## 0. What already exists (verified 2026-12-04)

- The data side is done by the prerequisites:
  - dimensions, `dimensionKeys`, and `layoutLanes` (per-key lane stacking), all in the model spec UC-5/UC-18;
  - key-level violations (model UC-20);
  - the drag state machine, `previewChange` preview, `blockOn` and batch changes (editing spec).
- `ui-virtual-scroll` virtualizes rows with measured heights (`virtual-scroll.component.ts:105`), and in `'both'` orientation a 2-D grid. That matters for a timeline with 500 rows × many columns.
- `ui-sortable` can reorder rows, if row reordering is enabled.
- Nothing in the repo renders a horizontal time axis today except `ui-timeline`, which is presentational only. The time axis is new.

---

## 1. Product Manager section

### 1.1 Business logic

`view="timeline"` with `groupBy="worker"` renders:
- a sticky **row header column**: one row per key of the dimension, from
  `[groups]` (id, label, avatar, colour, `parentId` for hierarchy, `meta`);
- a sticky **time header**: hours under days, days under weeks, or weeks
  under months, depending on `timelineUnit`;
- each row's items, laid out with `layoutLanes`, so a double-booked worker's
  row grows a second lane, which is visible in its own right.

Key-level violations (coverage gaps) paint as bands in the row. Markings
scoped to a key paint in that key's row only (one worker's vacation).
Dragging an item to another row reassigns it (`patch` of the dimension).
Dragging it sideways moves it in time. Rules preview while dragging.

`groupBy` on `day` / `week` / `workWeek` / `days` views splits each day into
one column per key, under a two-level header (day → key).

The **unscheduled tray** lists items the adapter reports as unscheduled
(`isScheduled(item) === false`, e.g. no start). It is searchable, and
dragging a tray item onto a row and time schedules it.

### 1.2 Why the customer wants this

Rosters, room bookings, rentals, machine plans and leave planners are all
read **per person or resource**. A week grid answers "what is happening
Tuesday?". A timeline answers "who is free, who is overloaded, which room is
empty?", which is the question schedulers of these kinds exist for. FullCalendar
charges for this view as "premium"; the commercial Angular suites sell it as
their flagship.

### 1.3 Use cases — definition of done

| ID | Use case |
|---|---|
| UC-1 | `view="timeline" groupBy="worker" [groups]="workers"` renders one row per worker with their shifts placed by time in the display zone; the row header shows label and optional avatar; `<ng-template uiSchedulerGroupHeader let-group>` customises it. |
| UC-2 | `timelineUnit: 'hour' \| 'day' \| 'week' \| 'month'` with `timelineSpan` (e.g. 1 day of hours, 2 weeks of days, 12 months of weeks) controls axis density; navigation moves by the span; zoom in/out buttons and Ctrl+wheel/pinch change the unit. |
| UC-3 | Day-granularity bookings (hotel nights) can render from check-in to check-out time (`timelineSnap: 'day'` with `dayBoundary: '14:00'`), so a 3-night stay spans three cells. |
| UC-4 | Overlapping items of one key stack into lanes (row height grows); with `noDoubleBooking` on that dimension the stacked items also carry the violation marking. (⚠️ rev 3: any `concurrency` level with `'mark'`; the row can also tint the time span by the level reached.) |
| UC-5 | **Hierarchy:** groups with `parentId` render as collapsible sections (Department → Worker), with an aggregate row per parent showing summed load (count/hours) per column; collapse state is a model. |
| UC-6 | **Scale:** 500 rows × 4 weeks of days with 10,000 items scrolls at ≥ 55 fps on the reference machine (best-of-3 frame p95 < 12 ms) with ≤ 60 rendered rows (vertical virtualization) and only visible items per row. |
| UC-7 | **Key-level violations** (coverage gaps) render as bands in the affected key's row with the message on hover/focus/tap; activating one opens quick-create prefilled for that key and range. |
| UC-8 | **Drag between rows** emits one `update` change patching the dimension (and the time if moved sideways); multi-key items (co-teaching) move only the dragged key's assignment; `previewChange` + `blockOn` apply. Keyboard: `Alt+↑/↓` moves the focused item to the previous/next row. |
| UC-9 | **Group columns:** `groupBy` on day/week views renders per-key sub-columns under each day with a two-level header; at < 640 px it falls back to one key at a time with a key switcher. |
| UC-10 | **Unscheduled tray (G-10):** `[unscheduled]` (or adapter `isScheduled`) items list in a searchable side tray; dragging one onto a row/time schedules it (`update` with start/end/dimension); keyboard: select in tray, then `Enter` on a focused slot. |
| UC-11 | **Row data:** `[groupSummary]="(key, range) => string"` shows per-row text (e.g. "38 h / 40 h"), and the model spec's rule results can drive it (e.g. hours from `maxPerPeriod`'s measurement, exposed on its violations and on a `ctx.measure` helper). |
| UC-12 | a11y: the timeline is a `grid` with row headers (`rowheader`) and column headers; arrow keys move across cells; items announce key, time and violations; RTL mirrors the time axis (time runs right-to-left) and the row header moves to the right. |
| UC-13 | Touch: horizontal and vertical panning, long-press to drag, pinch to zoom the unit; row headers stay sticky; targets ≥ 44 px. |
| UC-14 | **(rev 5) Rows from the key universe:** rows come from `keys` (data spec UC-16), so keys with no items still show, and a worker under the minimum hours shows a key-level violation band. `groupSummary` shows a rule's measure against its levels ("18 h / min 20 h"), coloured by the level reached. `balance` violations highlight the outlier rows. |

### 1.4 Explicitly out of scope

- Gantt dependencies, critical path, progress bars.
- Automatic assignment or levelling (the solver is out of scope, see the
  use-case analysis §5).
- Row reordering persisted to the server. Order comes from `[groups]`; an
  optional `rowReorder` emitting the new order is allowed only if it is
  trivial with `ui-sortable`.
- Map views.

---

## 2. QA section — tests are written FIRST

> **The agent must write every test in this section before writing any
> implementation code.**

Fixtures: the model spec's hospital roster (12 workers, 3 wards), plus a
generated **large roster** (500 workers, 10,000 shifts, fixed seed for perf
and a fresh logged seed for correctness), and a **hotel** fixture (rooms,
nightly reservations).

### 2.1 Traceability

| Test ID | Test name | Proves | Type |
|---|---|---|---|
| T-1 | `timeline rows per worker; shift rects match time on the axis (rendered geometry)` | UC-1 | browser |
| T-2 | `units hour/day/week/month, span navigation, zoom buttons, ctrl+wheel` | UC-2 | browser |
| T-3 | `hotel nights span check-in→check-out cells with dayBoundary` | UC-3 | browser |
| T-4 | `double-booked worker row has two lanes and the violation marking` | UC-4 | browser |
| T-5 | `hierarchy collapse/expand model; parent aggregate row sums per column` | UC-5 | component |
| T-6 | `perf: 500×28 days, 10k items: ≤ 60 rendered rows, scroll frame p95 < 12 ms` (best of 3, logged) | UC-6 | browser, measured |
| T-7 | `coverage gap band in Ward A row; activating it opens quick-create prefilled` | UC-7 | browser |
| T-8 | `drag to another row reassigns (patch of dimension only, plus time when moved sideways); co-taught item moves only that key; blockOn honoured; Alt+↑/↓` | UC-8 | browser |
| T-9 | `group columns in week view; mobile key switcher at 375px` | UC-9 | browser |
| T-10 | `unscheduled tray search; drag/keyboard scheduling emits the right update` | UC-10 | browser |
| T-11 | `groupSummary text; ctx.measure exposes hours per key` | UC-11 | component |
| T-12 | `grid/rowheader roles, arrow navigation, RTL axis mirrored (rects)` | UC-12 | browser |
| T-13 | `touch pan, long-press drag, pinch zoom; sticky headers; 44px targets` | UC-13 | browser |
| T-14 | Storybook: roster timeline (with violations and coverage gaps), hotel, hierarchy, group columns, tray, RTL, dark — axe clean | all | a11y |
| T-15 | e2e: extend `e2e/harness/scheduler` with a timeline journey (reassign by drag, see violation clear) | UC-1, UC-8 | e2e |
| T-16 | (rev 5) `a worker with no shifts has a row with an under-minimum band; the summary reads "18 h / min 20 h" in the warning colour; the weekend-balance outlier row is highlighted` | UC-14 | browser |

### 2.2 Coverage and mutation check

New files ≥ 95% lines. Mutations to try:
- use `left` instead of `inset-inline-start` (the RTL test must fail);
- render all rows (the perf test must fail);
- patch every key of a multi-key item;
- drop the lane stacking;
- compute day cells in UTC.

---

## 3. Architecture section

### 3.1 Usability

```html
<ui-scheduler [items]="shifts()" [adapter]="shiftAdapter" [itemTypes]="shiftTypes" [rules]="shiftRules"
              view="timeline" groupBy="worker" [groups]="workers()" timelineUnit="hour" [timelineSpan]="{ days: 7 }"
              [groupSummary]="hoursThisWeek" />
```

```html
<!-- clinic: one column per doctor in the day view -->
<ui-scheduler [items]="appts()" [adapter]="apptAdapter" view="day" groupBy="doctor" [groups]="doctors()" />
```

New inputs: `groupBy?: string` (dimension name), `groups:
SchedulerGroup[]`, `collapsedGroups = model<string[]>([])`, `timelineUnit`,
`timelineSpan`, `timelineSnap`, `dayBoundary`, `groupSummary`, `unscheduled?:
T[]`, `showUnscheduledTray`. Adapter gains optional `isScheduled(item)`.
`SchedulerGroup { id; label; parentId?; color?; avatar?; meta? }`.

### 3.2 Efficiency

The timeline lays out per row lazily: only rows in the virtual window are
laid out, and lanes are cached per (key, range, items version). The time axis
is one absolutely-positioned layer per row, with items positioned by CSS
variables. See UC-6 for the budget.

### 3.3 Implementation options

**Option 1 — A separate `ui-scheduler-timeline` component.**
- Pros: smaller `ui-scheduler`.
- Cons: a consumer switching between week and timeline would rewire
  everything, and every consumer would need two sets of templates, rules and
  editing wiring.

**Option 2 — A new view family inside `ui-scheduler`, sharing the store, the
rules, the editing and the templates.**
- Pros: one component; `view="timeline"` is one input; all
  revision-2 features apply automatically.
- Cons: the store grows a grouping concern. That is acceptable, because
  dimensions already live in the model.

**✅ Chosen: Option 2.** Its files live under `ui/scheduler/sub/timeline/`,
in their own sub-folder.

### 3.4 Files

```text
packages/components/ui/scheduler/sub/timeline/
  scheduler-timeline.component.ts / .html / .css
  scheduler-timeline-axis.component.ts / .html
  scheduler-timeline-row.component.ts / .html
  scheduler-group-header.component.ts / .html
  scheduler-unscheduled-tray.component.ts / .html
packages/components/ui/scheduler/sub/scheduler-group-columns.component.ts / .html
```

### 3.5 Risks

| Risk | Mitigation |
|---|---|
| Sticky headers inside a virtualized 2-D scroller | prototype in task 1 and log the approach; fallback: header layers synced by scroll position in rAF |
| Long spans (12 months of weeks) | unit-aware layout; perf fixture includes a year span |
| Drag across virtualized rows (target row not rendered yet) | auto-scroll plus row hit-testing by index math, not DOM |

---

## 4. Task table (ordered = implementation order)

| # | Task | Proves | Status | Completed | Score | Retrospective |
|---|------|--------|--------|-----------|-------|---------------|
| 1 | Sticky/virtualization prototype (log the result); write failing T-1…T-4, T-6 | UC-1…UC-4, UC-6 | ⬜ Not started | — | — | — |
| 2 | Timeline axis, rows, lanes, units, virtualization | UC-1…UC-4, UC-6 | ⬜ Not started | — | — | — |
| 3 | Write failing T-5, T-7, T-11; hierarchy, key-level violation bands, row summaries | UC-5, UC-7, UC-11 | ⬜ Not started | — | — | — |
| 4 | Write failing T-8, T-10; drag between rows, unscheduled tray | UC-8, UC-10 | ⬜ Not started | — | — | — |
| 5 | Write failing T-9, T-12, T-13; group columns, a11y, RTL, touch | UC-9, UC-12, UC-13 | ⬜ Not started | — | — | — |
| 5b | (rev 5) Write failing T-16; rows from `keys`, level-aware summaries, balance highlighting | UC-14 | ⬜ Not started | — | — | — |
| 6 | Storybook T-14, demo pages (roster, hotel), e2e T-15, `docs:regen`, mutation check | all | ⬜ Not started | — | — | — |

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
