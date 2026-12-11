# Scheduler — Add-ons: Autofill and Hours Report — Spec

> # 🛑 STOP — READ BEFORE ANY WORK
>
> **This spec depends on:** `scheduler-model-and-rules-spec.md` (revision 5) ·
> `scheduler-interaction-and-editing-spec.md` (batch changes, rule prompt) ·
> `scheduler-grouped-views-spec.md` (unscheduled tray) ·
> `scheduler-preferences-spec.md` (penalties to optimise)
>
> **Before writing any code, verify each prerequisite is complete** by checking
> its Completion Log — every task row must show a review score ≥ 91.
>
> **If any prerequisite is incomplete: STOP IMMEDIATELY. Do not start. Do not
> work around it. Do not implement the prerequisite yourself.** Alert the user
> that this spec is blocked, name the missing prerequisite, and end your turn.

**Status:** not started
**Wave:** 6 (in parallel with the starter kits; different folders)
**Source:** the four exclusions in `scheduler-rules-casebook.md` §4. On
2026-12-04 the maintainer asked which of them to include, maybe as add-ons.

## 0. Verdict on the four exclusions

| Excluded item | Verdict | Why |
|---|---|---|
| **Solving** (auto-roster) | ✅ **Add-on `scheduler-autofill`**, scoped to a *heuristic assistant*, not an optimal solver | Revision 5 + preferences already give every input a solver needs: hard rules, penalties, candidates, `previewChange`, `findFreeSlots`. "Fill the open shifts" is the most requested roster feature. A bounded greedy + local search is a few hundred lines with no dependency. A true constraint solver (CP-SAT) is a different product and stays out. |
| **Payroll** | ✅ **Add-on `scheduler-hours-report`**, scoped to *classified hours*, not pay | What teams actually export to payroll is hours split into buckets (regular, night, weekend, holiday, overtime) per person per period. The measures already exist. Pay rates, taxes and contracts stay out. |
| **Gantt dependencies** | ⏸ Not now; a **separate future component** | A project-planning product (critical path, lag, baselines) with a different user. The timeline and `linked` rule are the parts it would reuse. Recorded in the ideas backlog. |
| **Forecast-driven staffing** | ❌ No add-on; a **docs recipe** | Forecasting is data science on the consumer's data. The integration point already exists: a coverage level's `atLeast` can be a function of time. One recipe page ("coverage from a demand curve") covers it. |

Both add-ons are registry **addons** of `scheduler` (one addon per feature,
as with data-table and rte).

---

## 1. Product Manager section

### 1.1 Use cases — `scheduler-autofill`

| ID | Use case |
|---|---|
| UC-1 | `autofill({ state, targets, dimension, candidates?, rules, preferences?, moveTimes?: false, budgetMs = 500, seed })` proposes a **batch** that assigns the target items (the unassigned ones by default, or a selected range) to keys. It never adds an error-level (blocking) violation, and it minimises the total penalty. `candidates` defaults to `keys`. With `moveTimes: true` it may also move an item within its allowed windows (`findFreeSlots`). |
| UC-2 | **Algorithm (documented, deterministic for a seed):** most-constrained-first greedy (fewest candidates that add no error), choosing the lowest `scoreChange`, then local search (move and swap) until `budgetMs` runs out or nothing improves. The same seed and input give the same output. |
| UC-3 | **Honest report:** `{ change, assigned, unassigned: [{ item, reasons }], scoreBefore, scoreAfter, hardViolations: 0, elapsedMs, stoppedBy: 'converged' \| 'budget' }`. Every unassigned item says why ("all 4 qualified nurses exceed 45 h"). It is never claimed optimal. |
| UC-4 | **UI:** an "Auto-fill" action in the toolbar and the unscheduled tray. It shows the proposal as **ghosts** with a summary ("Assigned 37 of 40; 3 left, see why"). The user accepts or rejects per item, then accepts all as **one undoable batch**. The work runs in a Web Worker when available, with progress and Cancel, and on the main thread otherwise, sliced to stay under 16 ms per frame. |
| UC-5 | **Fixed items:** `isLocked(item)` and items the user pinned are never moved. Only proposals in the batch change. |
| UC-6 | **Server:** the same function runs in Node from the core package (a nightly "draft next week" job). |

### 1.2 Use cases — `scheduler-hours-report`

| ID | Use case |
|---|---|
| UC-7 | `hoursReport({ occurrences, groupBy, period, buckets, breaks?, zone? })` returns rows of key × period × bucket in minutes, plus totals. A bucket is `{ id, label, during?: windows, dates?: holidays, above?: { minutes, per } }` (overtime), with `when` filters. |
| UC-8 | **Overlapping buckets:** `mode: 'exclusive'` (by bucket order: a night hour on a holiday counts once, as holiday) or `'additive'` (it counts in both, for premium stacking). Night shifts across midnight are split by the window (model UC-39). Unpaid breaks are subtracted (`breaks: item => minutes`). |
| UC-9 | **UI:** `ui-scheduler-hours-report` is a table (`ui-table`) with grouping by key, period switching, totals, and a link from a cell to the items that make it up. It exports CSV and XLSX through the existing `lib/csv.ts` and `lib/parsers` writers. It is responsive and works with RTL and density. |
| UC-10 | It agrees with the rules: a worker flagged at "46 h of max 45 h" shows 46 h in the report for the same week and zone. |

### 1.3 Docs recipe (no code)

| ID | Use case |
|---|---|
| UC-11 | "Coverage from a demand curve": a page showing `coverage({ levels: [{ atMost: (key, at) => forecast(key, at) - 1 }] })` with a CSV demand curve, linked from the rules docs. |

---

## 2. QA section — tests are written FIRST

Fixtures: the roster with 40 open shifts in week 2, worker preferences (from
the preferences spec), 3 locked shifts, and one shift no one can legally
take.

| Test ID | Test name | Proves | Type |
|---|---|---|---|
| T-1 | `autofill on the roster: 39 of 40 assigned, no error violations added (verified by full evaluateRules), the impossible shift reported with its reason, the penalty lower than greedy alone` | UC-1…UC-3 | unit |
| T-2 | `same seed → identical batch; different seed may differ but keeps 0 errors; budgetMs is respected (stoppedBy budget)` | UC-2, UC-3 | unit |
| T-3 | `locked and pinned items never change; moveTimes false never changes a start` | UC-5 | unit |
| T-4 | `UI: ghosts and summary, accept one, reject one, accept all is one undo step; worker progress and Cancel; the main-thread fallback keeps frames < 16 ms (measured)` | UC-4 | browser |
| T-5 | `node: autofill from the core package gives the same batch for the same seed` | UC-6 | unit (node) |
| T-6 | `hoursReport: a 22–06 night on a holiday Monday counts as 2 h Sunday night + 6 h holiday (exclusive) or in both (additive); overtime above 40 h/week; breaks subtracted; worker zone` | UC-7, UC-8 | unit |
| T-7 | `report UI groups, switches period, links a cell to its items, exports CSV/XLSX whose cells equal the table; 320 px, RTL, axe` | UC-9 | browser |
| T-8 | `report and rules agree: the 46 h week matches the maxPerPeriod violation value` | UC-10 | unit |

Mutation check: let autofill accept a change that adds an error; ignore
locks; seed-independent shuffling; count a holiday night twice in exclusive
mode; skip breaks.

---

## 3. Architecture section

**Autofill options:** (1) greedy only: fast, but poor on tight rosters. (2)
greedy + local search under a time budget: good quality and still small. (3)
a general constraint solver: best quality, but a large dependency or a
large hand-written core, against the "few packages" policy. **✅ Chosen: 2.**
It is designed so a consumer can swap in their own solver: `autofill`'s
inputs and outputs are plain data, and the UI accepts any `SchedulerChange`
batch as a proposal (`[proposal]` input).

**Report options:** computing hours inside the table component (duplicated
logic) vs a pure `hoursReport` reusing the rule measures. **✅ Chosen: the
pure function.**

```text
packages/components/lib/scheduler/autofill.ts (+ .spec.ts)
packages/components/lib/scheduler/autofill.worker.ts
packages/components/lib/scheduler/hours-report.ts (+ .spec.ts)
packages/components/ui/scheduler/addons/autofill/…        # toolbar action, proposal ghosts, summary
packages/components/ui/scheduler/addons/hours-report/…    # ui-scheduler-hours-report
```

Budgets: autofill 200 open shifts × 60 workers converges or stops within
`budgetMs` (default 500 ms). `hoursReport` for 300 people × a month < 40 ms
p95.

---

## 4. Task table (ordered = implementation order)

| # | Task | UCs | Status | Completed | Score | Retrospective |
|---|---|---|---|---|---|---|
| 1 | Write failing T-1…T-3, T-5; `autofill.ts` + worker | UC-1…UC-3, UC-5, UC-6 | ⬜ Not started | — | — | — |
| 2 | Write failing T-4; autofill addon UI (`[proposal]`, ghosts, summary, accept/reject, progress) | UC-4 | ⬜ Not started | — | — | — |
| 3 | Write failing T-6, T-8; `hours-report.ts` | UC-7, UC-8, UC-10 | ⬜ Not started | — | — | — |
| 4 | Write failing T-7; `ui-scheduler-hours-report` + export | UC-9 | ⬜ Not started | — | — | — |
| 5 | Recipe UC-11; Storybook; demo pages; registry `addons[]` + `sync-registry --fix`; e2e specs for both addons (`npm run e2e -- scheduler` expands to them); mutation check | UC-11, all | ⬜ Not started | — | — | — |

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

(append-only)
