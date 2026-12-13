# Large Components — Spec Index

Bundle map for the four large components the maintainer chose on 2026-12-04:
**scheduler** (first priority), **form builder**, **query builder**, and
**diff viewer**. Produced with the `plan-to-specs` skill. Every plan claim was
checked against the source first; each spec's §0 records what was found.

**One bundle = one spec file = one agent, start to finish.**

## Maintainer decisions (2026-12-04)

| Question | Decision |
|---|---|
| Scheduler recurrence | Full RFC 5545 RRULE + EXDATE/RDATE + per-occurrence overrides; "this / this and following / all" edits |
| Scheduler time zones | Display zone + per-event zone, through `Intl` (no tz database shipped) |
| Scheduler views | Day, week, work week, custom N-day, month, **year**, agenda |
| Form API | Signal Forms first (structural `value` model, never importing `@angular/forms/signals`), Reactive Forms through CVA + `ValidatorFn` |
| Diff viewer | Added to the set at the maintainer's request |
| **Scheduler data model (revision 2, afternoon)** | **The developer's own types**, read and written through an adapter. Named **dimensions** (worker, room, teacher…), **item types** with their own form schemas, **markings**, and a **rules engine** that flags conflicts such as double-booking. It must suit shift rosters, class timetables, bookings and more, not only meetings. |
| **Overlap thresholds (revision 3)** | Double booking was too narrow. **`concurrency` levels** replace it: each level is a count threshold with its own actions (`mark`, `notify`, `confirm`, `block`), e.g. the 3rd overlap notifies and the 4th is blocked. It absorbs `capacity`. The `[overlap]` shorthand takes `notifyAt`/`blockAt`. The same level shape applies to `maxPerPeriod`, `minGap` and `duration`. |
| **Custom actions + ranges (revision 4)** | Action names are open: developers register handlers with `enter`/`leave`/`gate` hooks (e.g. `createHappyHour`). The built-ins are pre-registered handlers. Levels take `atMost`, so "between 3 and 4" applies only at 3 or 4 and leaves at 5. `combine` decides what happens when several levels match. `during` limits a rule to time windows. Servers run the same hooks via `runRuleActions`. |
| **One rule model (revision 5)** | A full case analysis (`scheduler-rules-casebook.md`, about 50 cases across 8 families) showed that each factory hard-wired its own measurement, grouping and window. Every rule is now `defineRule`: which items → grouped how → measured how → over what window → levels. Built-ins become presets. Added: measures (distinct, days, span, streak, lead time, ratio, balance); rolling and averaged windows; a key universe so absence is checked; pair rules (exclusive types, rotation, linked items, eligibility, coverage by); change rules (freeze, lock past); `override` with a reason and `suggest` actions; hook timing (load and remote deltas never run hooks, `instanceId`, `update`); batch-aggregated gates; server rejections; rules as JSON with a `rule-settings` admin block. Excluded: solving, forecasting, payroll. |
| **Preferences + add-ons + package (revision 6)** | Yes to a compiled **`scheduler-core`** npm package for Node backends. **Personal preferences** are generic: a preference is a person-scoped rule with soft levels, an owner, validity, approval and privacy; 8 families (time, dates, load, shape, place, content, people, any rule); shown as grid bands, picker notes, timeline meters and a separate Preferences tab; a self-service editor with a paint grid. Of the four exclusions: **autofill** (heuristic, not an optimal solver) and **hours report** (classified hours, not pay) become add-ons; Gantt waits for a separate future component; forecasting becomes a docs recipe. |
| **Grouped views (revision 2)** | ⚠️ Reversed the morning's "no resource view": a **timeline** (row per key) and **group columns** are added |
| **Integrations (revision 2)** | Analysed in `scheduler-use-cases-and-integrations.md`. A data-source contract with cache, optimism, concurrency and realtime; Google/Graph/ICS adapters; Excel import; recipes; and starter-kit blocks |

## ⚠️ Order changed from the request, and why

The request ordered them scheduler → form builder → query builder. The
**query builder now comes before the form builder**: the form's show-if rules
are query trees, so the form renderer reuses `lib/query.ts`. In revision 2
the **scheduler editor also depends on the form renderer**, since an item
type's fields are a `FormSchema`. The chains still interleave without anyone
waiting idle.

---

## Wave 0 — start now, no prerequisites, disjoint files

| Spec | Scope |
|---|---|
| `scheduler-time-and-recurrence-lib-spec.md` | Pure `lib/scheduler/`: zoned date math, week start, RRULE parse/expand/describe, ICS (layout moved out in revision 2) |
| `query-builder-spec.md` | `lib/query.ts` + exports (SQL/Mongo/JSON Logic/URL) + typed accessible `ui-query-builder`; data-table re-pointed |
| `diff-viewer-spec.md` | `lib/text-diff.ts` + `ui-diff-viewer` |

## Wave 1

| Spec | Prerequisites | Scope |
|---|---|---|
| `scheduler-model-and-rules-spec.md` *(rev 2, new)* | time-lib | Adapter for any `T`, dimensions, item types, markings, layout + lanes, rules engine (incl. coverage, weighted capacity, free slots), changes + batch + copyRange, server `validateSchedule` |
| `form-builder-renderer-spec.md` | query-builder | `FormSchema` v1 + `ui-form-renderer` |

## Wave 2

| Spec | Prerequisites | Scope |
|---|---|---|
| `scheduler-views-spec.md` | time-lib, model | `ui-scheduler<T>` views, item types, violation markings, conflicts panel, markings, named time slots, filters |
| `form-builder-designer-spec.md` | renderer, query-builder | `ui-form-builder` designer |
| `scheduler-core-package-spec.md` *(rev 6, new)* | time-lib, model, query-builder | `@gilav21/shadcn-angular-scheduler-core`: Node ESM build of `lib/scheduler/**` + `lib/query.ts`, tarball contract test, release train |

## Wave 3

| Spec | Prerequisites | Scope |
|---|---|---|
| `scheduler-interaction-and-editing-spec.md` | time-lib, views, model, renderer | Drag/resize/create, type-driven form editor, live conflict preview, `blockOn`, availability pickers, recurring scopes, bulk + copy week, undo, ICS actions |
| `scheduler-data-and-integrations-spec.md` *(rev 2, new)* | model, views | Data-source store (cache, optimistic, 409, realtime), fetch helper, Google/Graph adapters, ICS feeds, Excel import/export, marking sources, recipes |

## Wave 4

| Spec | Prerequisites | Scope |
|---|---|---|
| `scheduler-grouped-views-spec.md` *(rev 2, new)* | model, views, editing | Timeline per dimension key (hour→month units, hierarchy, 500 rows virtualized, coverage bands, drag between rows, unscheduled tray) + group columns |

## Wave 5

| Spec | Prerequisites | Scope |
|---|---|---|
| `scheduler-preferences-spec.md` *(rev 6, new)* | model, views, editing, grouped, data, renderer | Personal preferences: model + compile to rules/markings, satisfaction and fairness, grid overlay, picker notes, timeline meters, self-service editor with a paint grid, approval, privacy |

## Wave 6

| Spec | Prerequisites | Scope |
|---|---|---|
| `scheduler-starter-kits-spec.md` *(rev 2, new; ⚠️ moved from wave 5 in rev 6)* | all scheduler specs + renderer + preferences | Blocks: `team-calendar`, `shift-roster`, `class-timetable`, `booking-calendar` (+ `rule-settings`) |
| `scheduler-addons-autofill-and-hours-spec.md` *(rev 6, new)* | model, editing, grouped, preferences | Add-ons `scheduler-autofill` (greedy + local search, proposals as undoable batch) and `scheduler-hours-report` (classified hours, CSV/XLSX); demand-curve recipe |

## Proposed — waiting for the owner's decisions

| Spec | Prerequisites | Scope |
|---|---|---|
| `diff-viewer-review-spec.md` *(draft 2026-12-11)* | `diff-viewer-spec.md` on master | Review conversations on lines or selected text, suggestions, agent reviews, replies and @-invites; converters for seven hosts + SARIF/rdjson, `DiffReviewFormat` for new ones (inline or rail layout) |
| `diff-viewer-next-spec.md` *(approved list 2026-12-11)* | `diff-viewer-spec.md`; review spec for F4 | Find, line links, since-last-review, batch suggestions, rendered markdown (+ file-viewer toggle), image diff, clean copy, shortcuts; agent age: keep/undo per change, live diff, annotations, walkthrough, grouped edits, test evidence |

## Conflict map

| Contested surface | Specs | Rule |
|---|---|---|
| `ui/data-table/**` | query-builder; data-integrations (moves `parseClipboardGrid` to `lib/csv.ts`) | different waves; check `gh pr list` for open data-table PRs first |
| `lib/touch.ts` | scheduler-editing and grouped views consume it; #297/#306 are changing it | start them only after that work merges, and re-read the signatures |
| `ui/scheduler/scheduler.component.ts` | editing ∥ data-integrations (wave 3) | data work lives in `scheduler-data.store.ts`; resolve the one-line wiring conflict on the integration branch |
| `lib/scheduler/**` | time-lib → model → data-integrations (adapters/) | sequential by wave; distinct files |
| `ui/form-renderer/**`, `lib/form-schema.ts` | renderer → designer; scheduler-editing consumes | sequential |
| `packages/cli/src/registry/index.ts` | every spec adds a hand-authored entry | **union-merge**, never `--ours`; `sync-registry` does not invent entries (`ideas-backlog-index.md` item 2) |
| `registry.json`, docs artifacts | all | regenerate on the integration branch, never merge |

## Release consequences (expected — verify with the dry-runs)

- **query-builder:** changes the data-table package closure, so a `data-table`
  package release follows. **data-integrations** moves `parseClipboardGrid`
  out of data-table, which needs a data-table release as well.
- **All:** new components go live on merge. Broad edits to `ui/**` mean the
  utils baselines need regenerating before the next CLI release.
- ~~**Open maintainer decision:** a compiled `lib/scheduler` package for Node
  backends.~~ ⚠️ Decided yes (rev 6): `scheduler-core-package-spec.md`. Its
  first publish is manual. It is a new package release train
  (`scheduler-core-v*`) and needs no CLI publish.

## Progress

| Spec | Written | Implemented |
|---|---|---|
| `scheduler-time-and-recurrence-lib-spec.md` | ✅ 2026-12-04 (rev 2 same day) | ✅ 2026-12-10 Wave 0, 8/8 at 92; integration `ae48b3e5` |
| `scheduler-model-and-rules-spec.md` | ✅ 2026-12-04 | 🟡 2026-12-11 Wave 1, integrated on `specs/large-components-wave1`; 16 of 17 tasks at the 3-round cap (76-89), task 8h with open findings; owner to accept |
| `scheduler-views-spec.md` | ✅ 2026-12-04 (rev 2 same day) | ⬜ |
| `scheduler-interaction-and-editing-spec.md` | ✅ 2026-12-04 (rev 2 same day) | ⬜ |
| `scheduler-data-and-integrations-spec.md` | ✅ 2026-12-04 | ⬜ |
| `scheduler-grouped-views-spec.md` | ✅ 2026-12-04 | ⬜ |
| `scheduler-starter-kits-spec.md` | ✅ 2026-12-04 | ⬜ |
| `query-builder-spec.md` | ✅ 2026-12-04 | ✅ 2026-12-10 Wave 0; tasks 3-6 at the 3-round cap (87, 88, 90, 90), accepted by the owner 2026-12-10; data-table package release due |
| `form-builder-renderer-spec.md` | ✅ 2026-12-04 | 🟡 2026-12-11 Wave 1, integrated on `specs/large-components-wave1`; tasks 1-6 at the 3-round cap (82-89), task 7 at 91; owner to accept |
| `form-builder-designer-spec.md` | ✅ 2026-12-04 | ⬜ |
| `diff-viewer-spec.md` | ✅ 2026-12-04 | ✅ 2026-12-05 Wave 0; tasks 2 and 6 at the cap (90, 89), accepted by the owner 2026-12-10 |
| `scheduler-rules-casebook.md` (analysis) | ✅ 2026-12-04 | — |
| `scheduler-core-package-spec.md` | ✅ 2026-12-04 | ⬜ |
| `scheduler-preferences-spec.md` | ✅ 2026-12-04 | ⬜ |
| `scheduler-addons-autofill-and-hours-spec.md` | ✅ 2026-12-04 | ⬜ |
