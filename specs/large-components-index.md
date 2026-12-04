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
| Scheduler views | Day, week, work week, custom N-day, month, **year**, agenda. No resource/room view |
| Form API | Signal Forms first (structural `value` model, never importing `@angular/forms/signals`), Reactive Forms through CVA + `ValidatorFn` |
| Diff viewer | Added to the set at the maintainer's request |

## ⚠️ Order changed from the request, and why

The request ordered them scheduler → form builder → query builder. The
**query builder now comes before the form builder**: the form's show-if rules
are query trees, so the form renderer reuses `lib/query.ts`. Building the form
first would mean writing a second evaluator, then deleting it. The query
builder is the smallest of the three, so this costs the scheduler nothing:
Wave 0 runs scheduler-lib, query-builder and diff-viewer in parallel.

---

## Wave 0 — start now, no prerequisites, disjoint files

| Spec | Scope | Tasks |
|---|---|---|
| `scheduler-time-and-recurrence-lib-spec.md` | Pure `lib/scheduler/`: zoned date math, week start, RRULE parse/expand/describe, ICS import/export, overlap + month-lane layout | 8 |
| `query-builder-spec.md` | `lib/query.ts` + `lib/query-export.ts` (SQL/Mongo/JSON Logic/URL) + typed accessible `ui-query-builder`; data-table re-pointed at it | 7 |
| `diff-viewer-spec.md` | `lib/text-diff.ts` (linear-space Myers + word diff) + `ui-diff-viewer` (split/unified, collapse, highlighting, virtualized) | 8 |

## Wave 1 — needs Wave 0

| Spec | Prerequisites | Scope |
|---|---|---|
| `scheduler-views-spec.md` | scheduler-lib | `ui-scheduler` all views, navigation, mini-month, calendars list, zones, a11y, RTL, mobile |
| `form-builder-renderer-spec.md` | query-builder | `FormSchema` v1 + `ui-form-renderer` (Signal Forms + Reactive), validation as data, conditional rules, sections/steps |

## Wave 2 — needs Wave 1

| Spec | Prerequisites | Scope |
|---|---|---|
| `scheduler-interaction-and-editing-spec.md` | scheduler-lib, scheduler-views | Drag create/move/resize (mouse+touch+keyboard), quick view, editor dialog, recurrence editor, edit scopes, undo, ICS actions |
| `form-builder-designer-spec.md` | form-builder-renderer, query-builder | `ui-form-builder`: palette, sortable tree canvas, inspector (options, validators, conditions), preview, JSON, undo |

## Conflict map

| Contested surface | Specs | Rule |
|---|---|---|
| `ui/data-table/**` | query-builder only | Check `gh pr list` for open data-table PRs first |
| `lib/touch.ts` | scheduler-interaction consumes it; #297/#306 are changing it | Start scheduler-interaction only after that work merges, and re-read the signatures |
| `ui/scheduler/**` | views → interaction | sequential by wave |
| `ui/form-renderer/**`, `lib/form-schema.ts` | renderer → designer | sequential by wave |
| `packages/cli/src/registry/index.ts` | every spec adds a hand-authored entry | **union-merge**, never `--ours`; `sync-registry` does not invent entries (`ideas-backlog-index.md` item 2) |
| `registry.json`, docs artifacts | all | regenerate on the integration branch, never merge |

## Release consequences (expected — verify with the dry-runs)

- **query-builder:** changes the `@gilav21/shadcn-angular-data-table` closure,
  so a `data-table` package release is needed after merge. No CLI publish unless
  the manifest shape changes.
- **All four:** new components go live on merge. Broad edits to `ui/**` mean
  the utils baselines need regenerating before the next CLI release.

## Progress

| Spec | Written | Implemented |
|---|---|---|
| `scheduler-time-and-recurrence-lib-spec.md` | ✅ 2026-12-04 | ⬜ |
| `scheduler-views-spec.md` | ✅ 2026-12-04 | ⬜ |
| `scheduler-interaction-and-editing-spec.md` | ✅ 2026-12-04 | ⬜ |
| `query-builder-spec.md` | ✅ 2026-12-04 | ⬜ |
| `form-builder-renderer-spec.md` | ✅ 2026-12-04 | ⬜ |
| `form-builder-designer-spec.md` | ✅ 2026-12-04 | ⬜ |
| `diff-viewer-spec.md` | ✅ 2026-12-04 | ⬜ |
