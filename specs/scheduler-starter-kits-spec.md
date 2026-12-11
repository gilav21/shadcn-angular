# Scheduler — Starter Kits (Blocks) — Spec

> # 🛑 STOP — READ BEFORE ANY WORK
>
> **This spec depends on:** `scheduler-model-and-rules-spec.md` ·
> `scheduler-views-spec.md` · `scheduler-interaction-and-editing-spec.md` ·
> `scheduler-grouped-views-spec.md` · `scheduler-data-and-integrations-spec.md` ·
> `form-builder-renderer-spec.md` · ⚠️ (rev 6) `scheduler-preferences-spec.md`:
> `shift-roster` and `class-timetable` ship worker/teacher preferences with the
> self-service editor, and `shift-roster` ships `rule-settings` (UC-8)
>
> **Before writing any code, verify each prerequisite is complete** by checking
> its Completion Log — every task row must show a review score ≥ 91.
>
> **If any prerequisite is incomplete: STOP IMMEDIATELY. Do not start. Do not
> work around it. Do not implement the prerequisite yourself.** Alert the user
> that this spec is blocked, name the missing prerequisite, and end your turn.

**Status:** not started
**Scope:** four installable **blocks** under `packages/blocks/`. Each is a
complete, copy-paste screen built only from the scheduler's public API, which
proves the bones fit domains other than meetings:
- `team-calendar`: Outlook-style meetings.
- `shift-roster`: workers, rules, coverage, timeline, Excel import.
- `class-timetable`: periods, terms, holidays, rooms and teachers, capacity.
- `booking-calendar`: clinic/room booking with free-slot search and a public
  booking panel.

**Source:** `specs/scheduler-use-cases-and-integrations.md` §3 G-15.

---

## 0. What already exists (verified 2026-12-04)

- `packages/blocks/` holds 10 blocks (login, signup, forgot-password,
  dashboard, settings-profile, settings-account, pricing, hero, features,
  faq), each a registry entry with category auth/dashboard/settings/marketing,
  installed by `add <block>`. The backlog noted that blocks are the thinnest
  layer and the strongest first impression (`specs/ideas-backlog-2026-08-19.md`
  "Where we stand").
- After the prerequisites, every capability these kits use exists. **This
  spec adds no scheduler features.** If a kit needs one, that is a finding:
  log it and file an issue; do not patch the scheduler from here.

---

## 1. Product Manager section

### 1.1 Business logic

Each kit ships:
- its own domain types (`Shift`, `Lecture`, `Booking`);
- the adapter, item types with forms, rules and markings;
- a mock in-memory data source;
- a realistic seed dataset;
- a page layout (toolbar, side panel, conflicts panel).

All of it is plain, readable code the developer edits. **The kits are the
documentation**: "make a scheduler for X" becomes "install the nearest kit
and change the types".

### 1.2 Why the customer wants this

Generic bones are only easy if someone shows the assembly. A developer who
can `add shift-roster` and see a working roster with rest-time and coverage
rules learns the adapter, rules and item types in minutes instead of reading
four specs' worth of API.

### 1.3 Use cases — definition of done

| ID | Use case |
|---|---|
| UC-1 | `npx @gilav21/shadcn-angular add team-calendar` installs a page with week/month/agenda, calendars list, the Outlook editor (event type form), recurring edits, time zones, ICS import/export. |
| UC-2 | `add shift-roster` installs a timeline by worker. It covers: shift types (morning/evening/night) with their own forms (role, ward, break); rules for no double booking, an 11 h rest gap, 40 h/week, ward coverage and unassigned shifts; a worker vacation marking; copy last week; Excel import; and per-worker hours summaries. |
| UC-3 | `add class-timetable` installs a week view with named school periods. It covers: views by class group / teacher / room; weekly recurring lessons for a term; holidays as `skip` markings; rules for no overlap by teacher/room/group and weighted room capacity; group columns by room on the day view. |
| UC-4 | `add booking-calendar` installs a day view with one column per provider. It covers: service types with durations and buffer rules; provider hours as `withinWindows`; lunch as recurring `block`; a "find a time" panel using `findFreeSlots`; and a compact public booking panel that lists free slots for a chosen service. |
| UC-5 | Each kit works with **no backend** (mock data source with simulated latency) and has a clearly marked, one-file place to plug a real data source (`<kit>.data-source.ts`). |
| UC-6 | Each kit passes the repo gates: e2e harness journey, axe, responsive (320 px → 1920 px), touch, RTL with Hebrew locale, dark mode. |
| UC-7 | Each kit's demo page links to "how this kit is built", a walkthrough of its adapter, types, rules and markings. |
| UC-8 | **(rev 5) `rule-settings` block:** an admin screen over `RuleConfig` rows (model UC-50). It lists the rules. Each rule is edited with the form renderer, with `ui-query-builder` for "which items". A level editor covers ranges, severity, penalty and actions, with action names chosen from the registered registry. A live preview shows "this would flag N items this week" via `evaluateRules`. The JSON is saved through a callback. The shift-roster kit uses it. |

### 1.4 Explicitly out of scope

Real backends, auth, payments for bookings, notifications. Kits must not add
features to the scheduler (see §0).

---

## 2. QA section — tests are written FIRST

| Test ID | Test name | Proves | Type |
|---|---|---|---|
| T-1 | `team-calendar journey: create recurring meeting, edit one occurrence, export ICS` | UC-1 | e2e |
| T-2 | `shift-roster journey: drag a shift onto a worker who would be double-booked, see blocked/marked, reassign, coverage gap clears; import fixture XLSX` | UC-2 | e2e |
| T-3 | `class-timetable journey: holiday cancels lessons; switching teacher view; capacity warning for an oversized group` | UC-3 | e2e |
| T-4 | `booking-calendar journey: pick a service, choose a free slot, booking appears; slot disappears from the public panel` | UC-4 | e2e |
| T-5 | `each kit renders with the mock source; swapping in a data source file is the only change needed (type-check a sample real source)` | UC-5 | component + type test |
| T-6 | Storybook per kit + axe; browser checks at 320/768/1920, RTL, dark | UC-6 | a11y + browser |
| T-7 | `walkthrough docs exist and link from each demo page` (docs check) | UC-7 | unit (docs) |
| T-8 | (rev 5) `rule-settings: create "max 3 per room, notify at 3, block at 4" without code; the preview count matches evaluateRules on the fixture week; the saved JSON compiles to the same rules; an old config with an unknown action is shown with a warning and does not crash` | UC-8 | browser |

Mutation check: break a rule's wiring in each kit (remove `minGap` from the
roster); the kit's journey test must fail.

---

## 3. Architecture section

### 3.1 Options

**Option 1: demo pages only.**
- Pros: cheap.
- Cons: not installable, and the code lives in the demo app, which consumers
  don't copy.

**Option 2: registry blocks under `packages/blocks/`, installable with
`add`.**
- Pros: installable and owned by the consumer; this is the library's existing
  distribution model for screens.
- Cons: each block is a maintained surface.

**✅ Chosen: Option 2.** Four kits cover the four structurally different
cases: meetings, roster, timetable and booking. Further domains (hotel,
production) are left to docs, which point at the nearest kit.

### 3.2 Files

```text
packages/blocks/team-calendar/      packages/blocks/shift-roster/
packages/blocks/class-timetable/    packages/blocks/booking-calendar/
  <kit>.component.ts / .html
  <kit>.types.ts          # domain types, adapter, item types, rules, markings
  <kit>.data-source.ts    # mock; the swap point
  <kit>.seed.ts
packages/cli/src/registry/index.ts  # hand-authored entries, new category 'scheduling'
```

---

## 4. Task table (ordered = implementation order)

| # | Task | Proves | Status | Completed | Score | Retrospective |
|---|------|--------|--------|-----------|-------|---------------|
| 1 | Write failing journeys T-1…T-4 (e2e harness scaffolds) and T-5 | UC-1…UC-5 | ⬜ Not started | — | — | — |
| 2 | `team-calendar` | UC-1, UC-5 | ⬜ Not started | — | — | — |
| 3 | `shift-roster` | UC-2, UC-5 | ⬜ Not started | — | — | — |
| 4 | `class-timetable` | UC-3, UC-5 | ⬜ Not started | — | — | — |
| 5 | `booking-calendar` | UC-4, UC-5 | ⬜ Not started | — | — | — |
| 5b | (rev 5) `rule-settings` block + T-8 | UC-8 | ⬜ Not started | — | — | — |
| 6 | T-6, T-7, walkthrough docs, registry entries + `sync-registry --fix`, `docs:regen`, mutation check; log every scheduler gap found as an issue | UC-6, UC-7 | ⬜ Not started | — | — | — |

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
