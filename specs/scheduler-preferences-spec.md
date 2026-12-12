# Scheduler — Personal Preferences — Spec

> # 🛑 STOP — READ BEFORE ANY WORK
>
> **This spec depends on:** `scheduler-model-and-rules-spec.md` (revision 5:
> `defineRule`, `RuleConfig`, penalties, `scoreChange`, `keys`/`keyData`) ·
> `scheduler-views-spec.md` · `scheduler-interaction-and-editing-spec.md` ·
> `scheduler-grouped-views-spec.md` · `scheduler-data-and-integrations-spec.md` ·
> `form-builder-renderer-spec.md`
>
> **Before writing any code, verify each prerequisite is complete** by checking
> its Completion Log — every task row must show a review score ≥ 91.
>
> **If any prerequisite is incomplete: STOP IMMEDIATELY. Do not start. Do not
> work around it. Do not implement the prerequisite yourself.** Alert the user
> that this spec is blocked, name the missing prerequisite, and end your turn.

**Status:** not started
**Wave:** 5 (with the grouped views done; before the starter kits, which use it)
**Source:** maintainer, 2026-12-04: *"A common use case is that each
professor/worker has their preferences and we would like to reflect them to
the user. Is it something we could plan in a generic way into the system?"*

---

## 0. Why this spec exists, and the cases it covers

Every rostering and timetabling product gets this request. The usual answer
is an "availability" checkbox grid that only covers *when*. Collecting real
requests by domain gives eight families. Each one maps onto the revision-5
rule model, so preferences need **no new engine**. A preference is **a rule
scoped to one person, with soft levels and an owner**:

| # | Family | Real examples | Compiles to |
|---|---|---|---|
| P1 | **Time** | "No Fridays", "mornings only", "not before 10:00", "Tuesday evenings off for my course" | a recurring window: a key-scoped **marking** (tint) + a `withinWindows` rule with a penalty (or block for `must`) |
| P2 | **Dates** | vacation request, "my daughter's wedding on 3 May", reserve duty | a one-off window, same as P1; usually `must` |
| P3 | **Load** | "about 20 h a week", "at most 3 teaching days", "no more than 2 nights a month", "I want more shifts" | `total` / `days` / `perPeriod` measures with a **target range**: penalty grows with the distance outside the range |
| P4 | **Shape** | "compact days, no gaps between lectures", "my teaching days back to back", "no early after late", "long shifts rather than split" | `span`, idle-gap (`gap` summed per day), `streak`, `consecutive` |
| P5 | **Place** | "Building B only", "avoid the north campus", "not two campuses on one day" | `eligible`-style check over item fields / `distinct` per day |
| P6 | **Content** | "I prefer first-year courses", "no night shifts", "ICU, not ER" | a `QueryGroup` over item fields (prefer = penalty when *not* matching) |
| P7 | **People** | "with Dana", "not with Yossi", "same team as my partner" | `overlapPairs` over a second dimension |
| P8 | **Anything else** | a domain the list doesn't name | `{ kind: 'rule', rule: RuleConfig }`: any revision-5 rule, scoped to the key |

Cross-cutting questions the families raise, answered in §1:

- **Strength:** must, strong or weak.
- **Validity:** this semester only.
- **Approval:** requested vs approved.
- **Privacy:** a reason may be medical or religious.
- **Fairness:** one person's preferences always win.
- **Conflicts** between people.
- **Self-service entry.**
- **Showing it all** to the scheduler user.

---

## 1. Product Manager section

### 1.1 Business logic

Preferences are **data**. They live in the consumer's database, are entered by
the person or a manager, and are loaded through the data source. The library:
- compiles them into rules and markings;
- scores schedules against them;
- shows them where scheduling decisions are made;
- ships a self-service editor.

The default stays a normal calendar: with no preferences given, nothing
changes.

```ts
interface KeyPreference {
  id: string;
  dimension: string;            // 'teacher'
  key: string;                  // 'cohen'
  kind: 'time' | 'dates' | 'load' | 'shape' | 'place' | 'content' | 'people' | 'rule';
  stance: 'prefer' | 'avoid' | 'unavailable' | 'target';   // per kind, validated
  strength: 'must' | 'strong' | 'weak';
  weight?: number;              // overrides the strength's default penalty
  // kind-specific payload (windows, range, QueryGroup, other keys, RuleConfig)
  spec: PreferenceSpec;
  validFrom?: string; validTo?: string;    // e.g. the semester
  status?: 'requested' | 'approved' | 'rejected';
  note?: string;                          // the person's reason, private by default
  source?: 'self' | 'manager' | 'contract';
}
```

### 1.2 Why the customer wants this

Schedulers are judged by the people who are scheduled. Every tool the
maintainer evaluated forced preferences into either a hard "unavailable" flag
or a free-text note nobody reads. Soft, weighted, visible preferences are what
turn a calendar into a scheduling product.

### 1.3 Use cases — definition of done

| ID | Use case |
|---|---|
| UC-1 | **Model:** `KeyPreference` as above, with a `PreferenceSpec` per kind (P1–P8). `validatePreferences(prefs)` reports invalid combinations (e.g. `target` on `time`) as sentences, never throwing. |
| UC-2 | **Compile:** `compilePreferences(prefs, { strengths?, status? })` returns `{ rules, markings }`. The default strength mapping is: `must` → severity error, actions `['mark', 'override']`, marking `block`; `strong` → warning with penalty 10, marking tint `avoid`/`prefer`; `weak` → info with penalty 3, no persistent mark. The mapping is replaceable. Only `approved` preferences are compiled unless `status: ['approved', 'requested']`. |
| UC-3 | **Validity:** a preference applies only inside `validFrom`/`validTo`, evaluated in the key's zone, so a semester's preferences stop at the semester's end. |
| UC-4 | **Load targets:** a `target` range (`{ atLeast: 18 h, atMost: 22 h, per: 'week' }`) gives a penalty proportional to the distance outside the range (`penaltyPerUnit`), so 17 h costs less than 10 h. "I want more shifts" is a target, not a cap. |
| UC-5 | **Shape:** idle gaps between a person's items on one day (`idleGap` measure: the sum of gaps on a day with ≥ 2 items) and teaching-day compactness (`days` + `streak`) are available as preference kinds and as general measures (added to model UC-38's list). |
| UC-6 | **Satisfaction:** `preferenceReport(state, prefs)` gives, per key and period: the preferences met and unmet (with the items responsible), weighted satisfaction 0–100 %, and the total penalty. `balance` over satisfaction (`preferenceFairness`) flags people whose preferences are consistently ignored compared with others. |
| UC-7 | **In the grid:** with `[preferences]` set and a key in focus (filtered to one person, a selected timeline row, or a chosen attendee), the time grid shows that person's preference windows as tinted bands: prefer green, avoid amber, unavailable hatched. Each band has a legend, a `show preferences` toggle, and an accessible description. Several people in focus show the intersection ("all prefer"). |
| UC-8 | **When deciding:** the availability-aware picker lists each candidate with its unmet preferences ("Cohen: avoids Fridays (strong)") and sorts by score. The quick view of an item says "2 of Cohen's preferences not met" with the list. Unmet preferences appear in a separate **Preferences** tab of the conflicts panel, never mixed with errors. |
| UC-9 | **In the timeline:** each row can show a satisfaction meter ("8/10 met"). Hovering or focusing it lists the unmet ones, and the row tints its avoid/unavailable windows. |
| UC-10 | **Self-service editor:** `ui-scheduler-preferences-editor` edits one person's preferences. It has a **paint grid** for P1: drag across a week grid to paint prefer, avoid or unavailable, with touch paint mode and keyboard cell painting. It has form-renderer sections for P2–P7 and a status display (requested / approved). It emits the `KeyPreference[]` delta and works stand-alone (an employee portal) or inside the scheduler. |
| UC-11 | **Approval:** `[preferenceApproval]` shows requested preferences to a manager with approve and reject buttons. Rejecting asks for a reason. Both emit changes for the data source. |
| UC-12 | **Privacy:** `note` is shown only when `canSeePreferenceNote(viewer, pref)` returns true (default: owner and managers). Others see only the stance ("Unavailable"). Markings never contain the note. |
| UC-13 | **Data:** the data source may provide `preferences(range)` and `savePreferences(delta)`. Preferences are cached by range like items. `validateSchedule` / `validateChange` accept `preferences`, so a server enforces `must` and reports penalties identically. |
| UC-14 | **Scoring is reused:** the penalties feed `scoreChange`, `findFreeSlots` ranking, `suggest` and the autofill add-on. Nothing in this spec ranks anything on its own. |

### 1.4 Explicitly out of scope

- Inferring preferences from history ("Cohen always swaps Fridays").
  Possible later from `preferenceReport` data.
- Bidding/auction rosters (points to spend on shifts): a product of its own,
  expressible with `weight`.

---

## 2. QA section — tests are written FIRST

Fixtures: extend `university-timetable.ts` with 12 teachers' preferences
covering P1–P7 (including a `must` vacation, a weekly target, a compact-days
preference, a "not with" pair, one `requested`, and one private note), and
`hospital-roster.ts` with no-nights and target-hours preferences.

| Test ID | Test name | Proves | Type |
|---|---|---|---|
| T-1 | `validatePreferences reports every invalid kind/stance pair as a sentence and accepts all fixture preferences` | UC-1 | unit |
| T-2 | `compilePreferences on the timetable: the must vacation blocks with override, "no Fridays" strong gives a warning with penalty 10 and an avoid tint, weak gives info and no mark; requested ones are ignored by default and included with status; a custom strength map changes the output` | UC-2 | unit |
| T-3 | `validity: a semester preference stops at validTo in the teacher's zone; DST week` | UC-3 | unit |
| T-4 | `load target 18–22 h: 17 h costs less than 10 h; 20 h costs 0; "wants more" is a target` | UC-4 | unit |
| T-5 | `idleGap: lectures at 08–10 and 14–16 give 4 h idle; one lecture a day gives 0; compact-days preference` | UC-5 | unit |
| T-6 | `preferenceReport: per-teacher met/unmet with responsible items and satisfaction %; fairness flags the teacher whose satisfaction is lowest by more than the spread` | UC-6 | unit |
| T-7 | `grid: focusing Cohen shows the prefer/avoid/unavailable bands with a legend; two focused people show the intersection; toggle off hides them; axe clean` | UC-7 | browser |
| T-8 | `picker lists candidates by score with their unmet preferences; the quick view lists "2 of Cohen's preferences not met"; the Preferences tab is separate from errors` | UC-8 | browser |
| T-9 | `timeline row meter "8/10 met" and its list on focus` | UC-9 | browser |
| T-10 | `editor paint grid: mouse drag, touch paint mode and keyboard painting produce the same windows; P2–P7 sections round-trip through the form; the emitted delta is minimal` | UC-10 | browser |
| T-11 | `approval: approve emits status approved; reject requires a reason` | UC-11 | component |
| T-12 | `privacy: a colleague sees "Unavailable" without the note; the owner and a manager see it` | UC-12 | component |
| T-13 | `server parity: validateChange with preferences gives the same penalties and must-blocks as the UI` (node) | UC-13 | unit (node) |
| T-14 | Storybook: preferences overlay, picker, timeline meters, editor (paint grid, RTL, dark, 320 px), approval — axe clean | UC-7…UC-11 | a11y |

Mutation check: compile requested preferences by default; ignore `validTo`;
apply flat penalties to targets; leak the note into markings; let paint mode
skip touch.

---

## 3. Architecture section

### 3.1 Options

**Option 1 — A separate preference engine** that scores schedules on its
own. Pros: easier to reason about alone. Cons: it duplicates the rules engine
(measures, windows, zones), and server parity has to be built twice.

**Option 2 — Preferences compile to revision-5 rules and markings.** Pros:
one engine, server parity for free, and the scoring is already used by the
picker, suggest and autofill. P8 ("anything else") costs nothing. Cons: the
compile step must keep the preference id on every violation to report
satisfaction (`violation.source = { preferenceId }`).

**✅ Chosen: Option 2.**

### 3.2 Files

```text
packages/components/lib/scheduler/
  preferences.ts (+ .spec.ts)          # KeyPreference, validate, compile, report, fairness
packages/components/ui/scheduler/
  sub/scheduler-preference-overlay.component.ts/.html
  sub/scheduler-preference-meter.component.ts/.html
packages/components/ui/scheduler-preferences-editor/   # own registry entry (usable stand-alone)
  scheduler-preferences-editor.component.ts/.html/.css
  sub/preference-paint-grid.component.ts/.html/.css
```

### 3.3 Budgets

`compilePreferences` for 300 people × 8 preferences < 15 ms; overlay redraw
on focus change < 16 ms; `preferenceReport` over a month of the roster
< 40 ms p95.

---

## 4. Task table (ordered = implementation order)

| # | Task | UCs | Status | Completed | Score | Retrospective |
|---|---|---|---|---|---|---|
| 1 | Write failing T-1…T-6, T-13; `preferences.ts` (model, validate, compile, targets, idleGap, report, fairness) | UC-1…UC-6, UC-13, UC-14 | ⬜ Not started | — | — | — |
| 2 | Write failing T-7…T-9; overlay, picker and quick-view annotations, Preferences tab, timeline meters | UC-7…UC-9 | ⬜ Not started | — | — | — |
| 3 | Write failing T-10…T-12; preferences editor with the paint grid, approval, privacy | UC-10…UC-12 | ⬜ Not started | — | — | — |
| 4 | Storybook T-14, demo page "Teacher preferences", `e2e:scaffold scheduler-preferences-editor`, registry + `sync-registry --fix`, docs, mutation check | all | ⬜ Not started | — | — | — |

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
