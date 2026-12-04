# Scheduler — Rules Casebook (2026-12-04)

Written after the maintainer said: *"Think about those cases, don't let me
keep adding things myself."* Revisions 3 and 4 each answered one question
(thresholds, then custom actions and ranges). This document goes through the
rest of the space in one pass. It lists every business rule shape found across
the 15 domains in `scheduler-use-cases-and-integrations.md`, checks each one
against the design as of revision 4, and records how the gaps are closed. The
closure is **revision 5** of `scheduler-model-and-rules-spec.md` (UC-37…UC-52),
with matching changes in the editing, data and starter-kit specs.

Status legend: ✅ expressible as of rev 4 · ❌ gap closed in rev 5 · ⛔
deliberately excluded (§4).

---

## 1. Rule cases

### A. How many at the same instant

| # | Case (real example) | Status | Expressed as (rev 5) |
|---|---|---|---|
| A1 | A worker can't be in two places at once | ✅ | `noDoubleBooking({ dimension: 'worker' })` |
| A2 | Max 3 bookings at once in a room; the 3rd notifies, the 4th is blocked | ✅ | `concurrency` levels |
| A3 | Students in the group ≤ seats in the room | ✅ | `concurrency({ weight })`, `atLeast: { fromKey: 'seats', plus: 1 }` |
| A4 | Maintenance overlaps **nothing** on a machine, but production jobs may overlap each other | ❌ | `overlapPairs({ dimension: 'machine', conflict: (a, b) => a.type === 'maintenance' \|\| b.type === 'maintenance' })` |
| A5 | An exam and a lecture for the same group can't overlap; two lectures can (hybrid) | ❌ | `overlapPairs` with a pair predicate |
| A6 | At most 5 video meetings at once **company-wide** (licence count) | ❌ | `concurrency` with **no dimension** (the whole schedule is one group) |
| A7 | One worker can stack items at one site but not across sites | ❌ | `groupBy: item => item.workerId` + `overlapPairs(conflict: (a, b) => a.site !== b.site)` |
| A8 | At least 3 nurses on Ward A at all times (coverage) | ✅ | `coverage` = `concurrency` levels with `atMost`, counted over empty time inside `during` (rev 5 unifies them) |
| A9 | Coverage by attribute: at least 1 **senior** nurse per shift | ✅ | `coverage({ when: s => s.grade === 'senior' })` |
| A10 | Ratio: 1 nurse per 4 patients; 1 senior per 3 juniors | ❌ | `ratio({ numerator, denominator })` measure |
| A11 | Every surgery must be covered by an anaesthetist shift in the same theatre | ❌ | `coveredBy({ dimension: 'theatre', items: isSurgery, by: isAnaesthetist, min: 1 })` |
| A12 | Max 2 people on leave per team at once | ✅ | `concurrency({ dimension: 'team', types: ['leave'] })` |

### B. Totals over a period

| # | Case | Status | Expressed as |
|---|---|---|---|
| B1 | Max 40 h per week | ✅ | `perPeriod({ measure: 'minutes', period: 'week' })` |
| B2 | **Minimum** contract hours: at least 20 h per week, including a worker with **zero** shifts | ❌ | `atMost` levels on the low side + **key universe** (`keys`) so an absent key counts as 0 |
| B3 | Max 48 h in **any** 7 days (rolling), not per calendar week | ❌ | `window: { rolling: { days: 7 } }` |
| B4 | EU Working Time: **average** ≤ 48 h/week over a 17-week reference period | ❌ | `window: { period: 'week', average: { weeks: 17 } }` |
| B5 | Max 1 exam per day per group; max 2 posts per channel per day | ✅ | `perPeriod({ measure: 'count' })` |
| B6 | A teacher works in at most 2 buildings per day | ❌ | `distinct({ field: 'building', period: 'day' })` |
| B7 | First start to last end ≤ 13 h per day (split shifts) | ❌ | `span({ period: 'day' })` |
| B8 | At least 2 days off per week; at least 1 free weekend per month | ❌ | `days` measure (distinct days with items) with an `atMost` level; a weekend `during` filter |
| B9 | A night shift 22:00–06:00: do its hours count on Monday, on Tuesday, or split? | ❌ | `attribute: 'split' \| 'start' \| 'end'` (default `split`) |
| B10 | Periods follow the **worker's** zone, not the viewer's | ❌ | `periodZone: 'display' \| (key) => zone` |
| B11 | Weekly cost ≤ budget (sum of shift costs, whole schedule) | ✅ | `perPeriod({ measure: 'weight', weight: cost })` with no dimension |
| B12 | The clinic allows 1 overbook per doctor per **hour** | ❌ | rolling 60-minute window (B3) |

### C. Sequences per key

| # | Case | Status | Expressed as |
|---|---|---|---|
| C1 | 11 h rest between shifts | ✅ | `minGap` |
| C2 | Travel or setup time that depends on the pair | ✅ | `minGap({ minutes: (prev, next) => … })` |
| C3 | 48 h off after a run of nights | ✅ | pair function on `prev` |
| C4 | Max 6 consecutive working days; max 3 nights in a row | ❌ | `streak({ unit: 'day' \| 'item', when })` measure |
| C5 | Forward rotation: no early shift straight after a late one | ❌ | `consecutive({ dimension, forbid: (prev, next) => … })` |
| C6 | Turnover / cleaning buffer between bookings, by type | ✅ | `minGap` pair function |
| C7 | Minimum stay of 2 nights; appointment 15–60 min | ✅ | `duration` levels |

### D. Relative to now and to the change itself

| # | Case | Status | Expressed as |
|---|---|---|---|
| D1 | Book at least 24 h ahead; at most 90 days ahead | ❌ | `leadTime` measure (item start − now) |
| D2 | No changes within 48 h of the start (rosters), unless a manager overrides | ❌ | **change rule** `freezeBefore({ hours: 48 })` + `override` action |
| D3 | Past items can't be edited | ❌ | change rule `lockPast()` |
| D4 | A change to a **published** roster notifies the affected workers | ❌ | change rule `when: (change, before) => before.status === 'published'` + a custom action |
| D5 | Shortening a confirmed booking needs approval; extending doesn't | ❌ | change rule on the delta (`after.end < before.end`) |

### E. Relations between items

| # | Case | Status | Expressed as |
|---|---|---|---|
| E1 | Follow-up 7–14 days after the first appointment | ❌ | `linked({ link: a => a.parentId, gap: { atLeast: 7d, atMost: 14d } })` |
| E2 | A lecture series must precede the exam | ❌ | `linked` with an order check |
| E3 | Full project dependencies and critical path | ⛔ | §4 |

### F. Eligibility and preference

| # | Case | Status | Expressed as |
|---|---|---|---|
| F1 | Only ICU-qualified nurses on ICU shifts | ❌ | `eligible({ dimension: 'worker', allowed: (item, key) => … })`. The **picker** also uses it to grey out options |
| F2 | Under-18s not after 22:00 | ✅ | `withinWindows` with `when` |
| F3 | Lecture needs a projector room | ❌ | `eligible` over room metadata |
| F4 | Worker is unavailable on Tuesdays | ✅ | a `block` marking scoped to the key |
| F5 | Worker **prefers** mornings (soft) | ❌ | an `info` level with **`penalty`**. `findFreeSlots` and the picker rank by the total penalty |

### G. Across keys

| # | Case | Status | Expressed as |
|---|---|---|---|
| G1 | Weekend shifts spread fairly: per-worker counts differ by at most 1 | ❌ | `balance({ of: perPeriod(...), maxSpread: 1 })`, flagging the outlier keys |
| G2 | On-call duty evenly distributed over a quarter | ❌ | `balance` |

### H. Engine semantics the cases rely on

| # | Question | Status | Answer (rev 5) |
|---|---|---|---|
| H1 | Which items count: cancelled, tentative, draft? | ✅ | `when` on every rule |
| H2 | Data loaded with violations already in it: do `enter` hooks run? | ❌ | No. Load only **marks**. Hooks and gates run for **local changes** only |
| H3 | Realtime deltas from other users: do hooks run? | ❌ | No, or every open client would create the happy hour. Only the client that commits runs hooks; a server-authoritative mode runs them on the server only |
| H4 | The same violation seen twice: is a duplicate run possible? | ❌ | Every active level has a stable **`instanceId`** (rule + level + group key + start of span) that handlers use as an idempotency key |
| H5 | The overlap grows from 10–11 to 10–12: is that leave + enter? | ❌ | No. Same instance, so the **`update`** hook runs |
| H6 | Importing 200 items: 50 confirm dialogs? | ❌ | Gates are **aggregated** per change, including batches: one prompt listing every level reached. The import report groups violations by level |
| H7 | "Block, but a manager may override with a reason" | ❌ | built-in action **`override`**: a gate that asks for a reason (or checks `canOverride(ctx)`) and writes it to `change.meta.overrides` for audit |
| H8 | "Don't just say no, propose a slot or a free worker" | ❌ | built-in action **`suggest`**: uses `findFreeSlots` and the availability-aware picker to offer fixes in the refusal |
| H9 | A gate throws or times out | ❌ | Fail **closed**: blocked, with a message. A failing `enter`/`leave` keeps the change and emits `ruleActionError` |
| H10 | The server rejects with its own violations | ❌ | The data source's `save` may reject with `SchedulerRuleRejection { violations }`; the UI shows them exactly like local ones |
| H11 | "Why is this red?" | ❌ | A violation carries `value`, `bound`, `level.label` and `unit` → "4 of max 3 at once, 10:00–11:00" |
| H12 | Admins change limits at runtime; rules stored in a database | ❌ | **Rules as data**: `RuleConfig` JSON (`when` as a `QueryGroup`, thresholds as numbers or `{ fromKey: 'seats' }`), plus `compileRules(configs, { keyData, actions })`, and a `rule-settings` starter block |
| H13 | Thresholds from resource records (room seats, contract hours) | ❌ | `keyData: (dimension, key) => record`, and `{ fromKey: field }` bounds |
| H14 | Rules that check for **absence** (coverage, min hours) need every key, not only keys with items | ❌ | `keys: (dimension, range) => string[]` (shared with the grouped views' row source) |

## 2. Gaps that are really one gap

Revisions 3 and 4 kept adding options to separate factories. Most of the
❌ rows come from one design flaw: **each factory hard-wires its own
measurement, grouping and window.** Revision 5 makes these explicit, so every
rule is five choices:

```text
which items     types, when, during
grouped how     dimension | groupBy(item) | none (the whole schedule); keys for absence
measured how    concurrent | total | distinct | days | span | streak | gap | duration
                | leadTime | ratio | balance | custom
over what       instant | period (calendar, zone, attribution) | rolling | average
                | consecutive | relative to now
then what       levels: ranges → severity, label, penalty, actions
```

Every built-in factory becomes a **preset** of `defineRule`. A case nobody
listed is then a new combination, not a new factory. Pair predicates
(`overlapPairs`, `consecutive`, `linked`, `eligible`, `coveredBy`) and
**change rules** are the two shapes that don't reduce to "a number with
ranges", so they get their own constructors.

## 3. Coverage after revision 5

Every row in §1 is ✅ except E3. The engine needs **no** new concept beyond:

- measures;
- windows;
- `groupBy` and `keys`;
- pair rules;
- change rules;
- `instanceId` with the `update` hook;
- the `override` and `suggest` actions;
- rules as data.

## 4. Still excluded

| Item | Why |
|---|---|
| E3 project dependencies, critical path | A Gantt product. `linked` covers pairwise order |
| Solving: auto-roster, auto-timetable, auto-fix assignment | Optimisation. `suggest` offers **candidates** from `findFreeSlots` and the picker, not a solution |
| Forecast-driven staffing (demand prediction) | Data science. A `coverage` level's `atLeast` can be a function, so a forecast plugs in |
| Payroll / overtime pay | Accounting. `measurePerPeriod` gives the numbers |
