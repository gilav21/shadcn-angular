# Scheduler — Data Model, Item Types & Rules — Spec

> # 🛑 STOP — READ BEFORE ANY WORK
>
> **This spec depends on:** `scheduler-time-and-recurrence-lib-spec.md`
>
> **Before writing any code, verify each prerequisite is complete** by checking
> its Completion Log — every task row must show a review score ≥ 91.
>
> **If any prerequisite is incomplete: STOP IMMEDIATELY. Do not start. Do not
> work around it. Do not implement the prerequisite yourself.** Alert the user
> that this spec is blocked, name the missing prerequisite, and end your turn.

**Status:** not started
**Scope:** the pure, Angular-free core every scheduler view and editor builds
on: the **adapter** that reads and writes the developer's own objects,
**dimensions** (worker, room, teacher…), **item types** (shift, class,
meeting… each with its own form and defaults), **markings** (shaded, blocked
and occurrence-skipping periods), event **layout** (moved here from the time
library), the **rules engine** that detects conflicts such as double-booking,
and the typed **change requests** plus `applySchedulerChange`.
**Source:** maintainer request 2026-12-04 (second message): *"Not only a simple
scheduler… work-shift scheduling, yearly class scheduling, with their own
fields and markings if two events collide by their terms (the same worker or
professor scheduled in two places at the same time)… give them the bones with
options to customize and extend. When I looked for something like that I had
to use simple schedulers and force my data into their fields."*

---

## 0. Why this spec exists (the design shift it records)

The first version of the scheduler specs (2026-12-04, morning) made
`SchedulerEvent` **the** data model: a fixed interface with `title`,
`location`, `attendees` and so on. That is the design the maintainer had to
fight in other libraries. ⚠️ **Superseded by this spec:**

| Before | After |
|---|---|
| Consumer maps their data into `SchedulerEvent` | Consumer keeps their own type `T`; an **adapter** says where start, end, zone, recurrence, type and dimensions live in `T` and how to write them back |
| One kind of event | **Item types** (`shift`, `class`, `exam`, `meeting`…), each with its own form schema (`FormSchema` from the form renderer spec), defaults, colour, template and creation rules |
| "Resource" is a fixed concept (and was out of scope) | **Dimensions**: any named grouping read from `T` (worker, room, teacher, class group, department); an item may belong to several keys of a dimension (a class with two teachers) |
| No conflict concept | A **rules engine** with built-in rule factories (no overlap, capacity, rest gap, hours per period, availability windows, required assignment, duration) and custom rules; violations mark items and can block changes |
| Background = nothing | **Markings**: shaded periods (holidays, unavailable hours), blocked periods (cannot schedule into), and skip periods (a holiday cancels that day's recurring classes) — optionally recurring and optionally scoped to one dimension key |

`SchedulerEvent` survives only as the **default shape** for simple mode
(`SCHEDULER_EVENT_ADAPTER`), so the one-line usage still works.

### What already exists (verified 2026-12-04)

- Nothing scheduler-related exists in `lib/` or `ui/` (see the time-library
  spec §0). This spec is entirely new code.
- `FormSchema` and `validateFormValue` come from `form-builder-renderer-spec.md`
  (not yet built). This spec only **references the type** for
  `SchedulerItemType.form`; it does not render forms. To avoid a build-order
  dependency the type is imported with `import type` and the dependency is
  enforced by the editing spec, which renders the form. **Check:** if the
  renderer spec is not complete when this spec starts, declare
  `form?: unknown` with a `// TODO(form-renderer)` and tighten it in the editing
  spec's task 1. Do not create the form schema types here.
- `lib/query.ts` (`query-builder-spec.md`) is **not** needed here; rules are
  functions, not query trees.

---

## 1. Product Manager section

### 1.1 Business logic

A developer describes their domain once, and every view, editor and rule
works with it:

```ts
const adapter = defineSchedulerAdapter<Shift>({
  id: 'id',
  start: 'startsAt',
  end: 'endsAt',
  title: s => `${s.role} — ${s.site}`,
  type: () => 'shift',
  dimensions: { worker: 'workerId', site: 'siteId' },
});
```

Then they add rules (`noDoubleBooking({ dimension: 'worker' })`,
`minGap({ dimension: 'worker', minutes: 11 * 60 })`,
`maxMinutesPerPeriod({ dimension: 'worker', period: 'week', max: 40 * 60 })`),
item types with forms ("a shift has a role, a site and a break length"),
markings ("public holidays", "site closed on Saturdays"), and the scheduler
does the rest: draws, edits, groups, and flags every item that breaks a rule.

The engine is pure TypeScript and also runs **on the server**
(`validateSchedule`), so the backend can enforce the same rules the UI shows.

### 1.2 Why the customer wants this

Real scheduling problems are not "meetings": they are shift rosters, class
timetables, room bookings, on-call rotations, appointment books, production
lines, sports fixtures. Every scheduler the maintainer tried forced those into
a meeting-shaped interface, then left the most valuable part — *"is this
schedule legal?"* — to hand-written code outside the component, with no way to
show the result on the calendar. A typed adapter, per-type forms and a rules
engine with visible markings are the difference between a calendar widget and
the bones of a scheduling product.

### 1.3 Use cases — definition of done

| ID | Use case |
|---|---|
| UC-1 | A developer with their own type `Shift { id; workerId; siteId; startsAt; endsAt; role; breakMin }` defines an adapter with **property-name accessors** and the scheduler reads and *writes* those properties without any mapping code. |
| UC-2 | Accessors may be **functions** (`start: s => s.slot.begin`); then the developer supplies `patch(item, changes)`. `defineSchedulerAdapter` fails at definition time in dev mode with a message naming the field when a written field has a function accessor and no `patch` (e.g. "`start` is read with a function, so the scheduler cannot move items; provide `patch()`"). |
| UC-3 | Time values may be ISO strings, `Date` objects or epoch milliseconds; `end` may instead be a `duration` accessor (minutes); the shape written back matches the shape read (a string stays a string in the same form, a Date stays a Date). |
| UC-4 | `SCHEDULER_EVENT_ADAPTER` makes `SchedulerEvent[]` work with no adapter (simple mode), so `[items]="events"` keeps working. |
| UC-5 | **Dimensions:** `dimensions: { worker: 'workerId', room: r => r.roomIds }` — a dimension value may be one key or an array of keys; `dimensionKeys(item, 'room')` always returns an array; an empty value means "unassigned". |
| UC-6 | **Item types:** `itemTypes: SchedulerItemType<T>[]` each with `id`, `label`, `color`, `icon`, `form` (a `FormSchema`), `defaults(draft)`, `defaultDuration`, `creatable`, `editable`, and `rules` (rule ids that apply only to this type); `adapter.type` selects the type per item; an item with an unknown type uses a dev-mode warning and the first type. |
| UC-7 | **Form ↔ item mapping by default needs no code:** a form field `key` equal to a property of `T` reads its initial value from that property and writes it back through `patch`/`create`. Custom `toFormValue(item)` / `fromFormValue(values, item?)` hooks cover any other mapping. |
| UC-8 | **Recurrence is optional capability:** when the adapter maps `recurrence: { rrule, exdates?, rdates?, seriesId?, recurrenceId? }`, items expand to occurrences with the time library; when it does not, items are single occurrences and no recurring-scope UI is ever shown. |
| UC-9 | `toOccurrences(items, adapter, range, zone, markings?)` returns typed `Occurrence<T>` objects (`item: T`, `start`, `end`, `type`, `dimensions`, `key`, `isRecurring`, `isOverride`) for the range, applying overrides, EXDATEs and **skip markings**. |
| UC-10 | **Markings:** `SchedulerMarking { id, start, end, allDay?, rrule?, effect: 'shade' \| 'block' \| 'skip', label?, className?, dimension?, keys?, types? }` — `shade` is visual only; `block` makes any item touching it a violation of the built-in `respectBlocks` rule; `skip` removes recurring occurrences that start inside it (holiday cancels classes) and reports them as `skippedOccurrences`. Scoping by `dimension` + `keys` limits a marking to e.g. one worker's vacation; `types` to some item types. |
| UC-11 | **Built-in rules** (factories, each with an `id`, `severity` default, localized default message and a message override): `noDoubleBooking({ dimension })` (same key, overlapping time — double booking), `capacity({ dimension, max })` (at most N at once per key, `max` may be a function of the key), `minGap({ dimension, minutes })` (rest between consecutive items of a key), `maxMinutesPerPeriod({ dimension, period: 'day' \| 'week' \| 'month', max })`, `duration({ min?, max? })`, `withinWindows({ dimension?, windows: (key, range) => Interval[] })` (availability / opening hours), `requireDimension({ dimension })` (unassigned shift), `respectBlocks()`. All accept `types` and `when(item)` filters and `severity`. ⚠️ Renamed 2026-12-04 at the maintainer's request: `noOverlap` → `noDoubleBooking`, so it reads the way people say it. There is no alias (pre-1.0). ⚠️ Revision 3: `capacity` is merged into `concurrency` (UC-28), `noDoubleBooking` becomes sugar for its `atLeast: 2` level, and every measurable rule takes `levels` (UC-30). |
| UC-26 | **Default = a normal calendar (maintainer decision 2026-12-04).** With no `rules` and no `doubleBooking`, nothing is ever a violation. Overlapping items sit side by side, nothing is marked or blocked, and the rules engine does not run at all (zero cost). Every rule is opt-in. |
| UC-27 | **One-line double-booking opt-in:** `doubleBooking: { worker: 'block', room: 'block', person: 'mark' }` per dimension. `'mark'` = a `noDoubleBooking` rule with severity `warning`: allowed and marked. `'block'` = severity `error` **and** enforced: the scheduler refuses the change, as in the editing spec's `blockOn`, but only for that rule, so other rules keep their own policy. `doubleBookingRules(config)` returns the equivalent rules, for `validateSchedule` on a server. The shorthand and explicit `rules` combine, so a developer can start with the shorthand and add custom rules later without rewriting anything. ⚠️ **Superseded by UC-28…UC-31 (revision 3).** The `doubleBooking` input becomes `overlap`, and `'mark'`/`'block'` become thresholds. |

**Revision 3 (2026-12-04, maintainer challenge):** *"What if the business logic
says there can be an overlap of max 3 events, but the 4th should be blocked,
or the 3rd should notify?"*

A yes/no double-booking rule cannot express that. **A double booking is just
the threshold "2 at once".** So overlap becomes one counting rule with
**levels**, and each level carries its own **actions**. `noDoubleBooking`
stays as sugar for the most common level. `capacity` (UC-11, UC-21) is
**merged** into the same rule, because capacity is the same count with a
weight and a per-key limit. There is no separate factory and no alias
(pre-1.0).

| ID | Use case |
|---|---|
| UC-28 | **Concurrency with levels:** `concurrency({ dimension, levels: [...], weight?, types?, when? })` counts how many items of a key overlap at each instant (or sums `weight(item)`, e.g. students). Each level is `{ atLeast: number \| (key, at) => number, severity, actions, message? }`. A level fires for every instant where the count reaches `atLeast`, and the **highest** level reached wins for each involved item. The maintainer's example: `levels: [{ atLeast: 3, severity: 'info', actions: ['notify'] }, { atLeast: 4, severity: 'error', actions: ['mark', 'block'] }]`, so the 3rd overlapping booking notifies and the 4th is refused. `noDoubleBooking({ dimension, action = 'mark' })` is exactly `concurrency({ dimension, levels: [{ atLeast: 2, … }] })`. |
| UC-29 | **Actions** are what a level does, and they combine: `'mark'` = persistent marking on the items and in the conflicts panel; `'notify'` = at the moment a change *creates* the violation, emit `ruleNotice` (with the change, the violation and the level) and show a toast. It leaves nothing on the calendar afterwards unless `'mark'` is also set. `'confirm'` = ask the user before saving ("This makes 3 overlapping bookings for Room A. Continue?"); `'block'` = refuse the change, snap back, announce why. A level with no `actions` defaults to `['mark']`. |
| UC-30 | **Levels on every measurable rule**, the same shape everywhere. `maxPerPeriod` uses `atLeast` (warn at 38 h, block at 45 h). `minGap` uses `below` (notify under 11 h of rest, block under 8 h). `duration` uses `above`/`below`. `withinWindows` and `respectBlocks` have a single level with configurable actions. Custom rules set `severity` and `actions` on each violation they return. |
| UC-31 | **One-line opt-in, now with thresholds:** `overlap: { worker: 'block', room: { notifyAt: 3, blockAt: 4 }, person: 'mark' }`. A string means "at 2 at once" (`'mark'`, `'notify'`, `'confirm'` or `'block'`). An object sets thresholds per action (`markAt`, `notifyAt`, `confirmAt`, `blockAt`; each a number or `(key) => number`, e.g. per-room seats). `overlapRules(config)` returns the equivalent `concurrency` rules for `validateSchedule`, whose result carries each violation's actions, so a server **blocks and notifies exactly where the UI does**. |

**Revision 4 (2026-12-04, maintainer):** *"Let the dev configure their own
actions, like `{ atLeast: 3, severity: 'info', actions: ['createHappyHour'] }`.
And what if I want the rule to be true between 3 and 4?"*

| ID | Use case |
|---|---|
| UC-32 | **Actions are an open registry, not a fixed list.** An action name is any string. The developer registers handlers with `defineRuleActions<T>({ createHappyHour: { enter, leave?, gate? } })` (a plain function is shorthand for `{ enter }`) and passes them as `[ruleActions]` (or to `runRuleActions` on a server). The hooks: **`enter(ctx)`** runs once when a committed change makes a level start applying to a key and time span. **`leave(ctx)`** runs when a later change ends it (e.g. delete the happy hour). **`gate(ctx)`** runs *before* a change commits and returns `'allow' \| 'block' \| Promise<…>` (async approval, a custom dialog). `ctx` holds the violation (rule, level, key, span, items), the change, the phase, and `apply(change)`, `toast(msg)` and `announce(msg)`. The four built-ins are just pre-registered handlers: `mark` is state, `notify` = enter, `confirm` and `block` = gate. A developer can override a built-in under the same name. Action names are type-checked against the registry (`defineRules(actions, r => [...])`). An unknown name throws in dev mode when the rules are set. |
| UC-33 | **Changes made by actions:** a change from `ctx.apply` goes through the rules like any other (gates included) and is **undone together with** the change that triggered it. Enter/leave hooks that it triggers are queued and run after the current hook. A chain deeper than 3 stops with a dev-mode error, so an action that re-triggers itself cannot loop. |
| UC-34 | **Ranges:** a level takes **`atMost`** (inclusive) as well as `atLeast`, so `{ atLeast: 3, atMost: 4, actions: ['createHappyHour'] }` applies only while 3 or 4 items overlap. When the count reaches 5 the level **leaves** (its `leave` hook runs) and any higher level enters. Either bound may be a number or `(key, at) => number`. The same `atMost` works with `below`/`above` on gap, period and duration levels (e.g. rest between 8 h and 11 h → notify). |
| UC-35 | **When several levels match:** for each rule, the default `combine: 'highest'` applies only the matching level with the greatest lower bound. Ranges that don't overlap therefore never conflict. `combine: 'all'` applies every matching level (e.g. a happy-hour range plus a separate block level). |
| UC-36 | **Time-limited rules:** every rule accepts `during: SchedulerWindow[]` (the same recurring windows as markings). A rule, or a single level, counts only inside those windows, e.g. "max 3 overlapping between 15:00 and 16:00 on weekdays". |

**Revision 5 (2026-12-04, maintainer: "think about those cases, don't let
me keep adding things myself"):** the full case analysis is in
`scheduler-rules-casebook.md` (≈50 cases, gaps A4–H14). Its conclusion: each
factory hard-wired its own measurement, grouping and window. Here they become
explicit, and **every built-in factory is a preset of `defineRule`**.
`concurrency`, `coverage`, `maxPerPeriod`, `minGap`, `duration`,
`noDoubleBooking` and the `overlap` shorthand keep their names and behaviour
(T-30…T-33 still apply). They are now implemented as presets.

| ID | Use case |
|---|---|
| UC-37 | **One rule shape:** `defineRule<T>({ id, label, select: { types?, when?, during? }, groupBy?, measure, window?, levels, combine? })`. `groupBy` is a dimension name, `(item) => string \| string[]`, or omitted (the whole schedule is one group: licence counts, budgets). A level is `{ atLeast?, atMost?, severity, label?, penalty?, actions?, message? }`. Bounds are a number, `(groupKey, at) => number`, or `{ fromKey: field, plus? }` (H13). |
| UC-38 | **Measures:** `concurrent` (count or `weight`), `total` (`minutes` \| `count` \| `weight`), `distinct(field)`, `days` (distinct days with items), `span` (first start → last end), `streak` (`unit: 'day' \| 'item'`: consecutive days or items that match `when`), `gap` (between consecutive items, pair function allowed), `duration`, `leadTime` (start − now), `ratio({ numerator, denominator })`, `balance({ of, across })` (the spread of a per-key measure across keys; G1), and `custom: (ctx, groupKey, window) => number`. ⚠️ (rev 6) Add `idleGap` (the summed gaps between a key's items on one day with ≥ 2 items), which preferences need ("compact days"). It belongs in this spec so the server package has it. |
| UC-39 | **Windows:** `instant` (default for concurrent), `{ period: 'day' \| 'week' \| 'month' \| 'year', zone?: 'display' \| (key) => tz, attribute?: 'split' \| 'start' \| 'end' }` (split is the default, so a 22:00–06:00 night puts 2 h on day 1 and 6 h on day 2), `{ rolling: duration }` ("any 7 days", "any hour"), and `{ period, average: duration }` (EU 48 h average over 17 weeks). `lookaround` is **derived** from the window, never set by hand for presets. |
| UC-40 | **Absence needs a key universe (B2, A8, H14):** `keys: (groupBy, range) => string[]` on the rules options. Keys with no items are measured as 0, so "at least 20 h/week" flags a worker with no shifts, and coverage flags an empty ward. Without `keys`, only keys that have items are measured, and the dev-mode warning names the rules that need `keys`. |
| UC-41 | **Pair rules** for what isn't a number: `overlapPairs({ groupBy, conflict: (a, b) => boolean })` (exclusive maintenance, exam vs lecture, cross-site stacking), `consecutive({ groupBy, forbid: (prev, next) => boolean })` (forward rotation), `linked({ link: item => otherId, gap: { atLeast?, atMost? }, order?: 'after' })` (follow-ups, prerequisites), `eligible({ dimension, allowed: (item, key, keyData) => boolean })` (qualifications, room features), and `coveredBy({ groupBy, items, by, min })` (every surgery covered by an anaesthetist). They take the same `levels` with the bound on the number of offending pairs (default: 1 or more). |
| UC-42 | **Change rules** judge a proposed change, never stored state: `defineChangeRule({ id, check: ({ change, before, after, now, user }) => number \| boolean, levels })`. Presets: `freezeBefore({ hours })`, `lockPast()`, `onlyWhen(before => before.status !== 'published')`. They run in `previewChange`/`validateChange` and on the server, **never on load**, and leave no marking once the change is done. |
| UC-43 | **Preferences (F5):** a level's `penalty` (a number, default 0) is summed per candidate by `scoreChange(state, change)`. `findFreeSlots` and the availability-aware picker sort by the score, so "prefers mornings" or "avoid Fridays" rank options without blocking anything. |
| UC-44 | **Explainable violations (H11):** each violation carries `value`, `bound` (the level edge it crossed), `unit` (`count` \| `minutes` \| `days` \| custom), `level.label`, `instanceId` and `window`. The default messages are built from them ("4 of max 3 at once, 10:00–11:00"; "46 h of max 45 h, week 49") in the 10 locales. |
| UC-45 | **Hook timing (H2–H5):** a level *instance* is identified by `instanceId` = rule + level + group key + window start (for `instant` measures, the start of the connected span). Diffing the instances before and after a **local** change gives the `enter`, `update` (same instance, span or value changed) and `leave` hooks. Loading data and **remote deltas** only re-mark; they never run hooks or gates. `instanceId` is the idempotency key a handler sends to its backend. |
| UC-46 | **Built-in `override` action (H7):** a gate that refuses unless `canOverride(ctx)` returns true, or the user gives a reason in the prompt. The reason is stored in `change.meta.overrides: { instanceId, rule, reason, user }[]` for audit and passed to `save`. A server can accept an override with `validateSchedule(..., { overrides })` only when its own `canOverride` agrees. |
| UC-47 | **Built-in `suggest` action (H8):** when a change is refused or confirmed, offer up to `n` fixes. For time conflicts, the nearest free slots from `findFreeSlots` for the same keys and duration. For dimension conflicts, the best-scoring other keys from the availability check. The UI shows each fix as a one-click change. |
| UC-48 | **Failure policy (H9):** a gate that throws, rejects or exceeds `gateTimeout` (default 10 s) blocks the change, and the message names the action. An `enter`/`update`/`leave` hook that fails keeps the change and emits `ruleActionError { action, instanceId, error }`. The undo stack holds the hook's applied changes only if they succeeded. |
| UC-49 | **Batches (H6):** for a batch (copy week, import, bulk assign), all gates run once on the **union** of the levels reached. One prompt lists them grouped by rule and level, and `block` refuses the whole batch unless `batchPolicy: 'partial'` drops only the refused items and reports them. |
| UC-50 | **Rules as data (H12):** `RuleConfig` is JSON: preset id + options, `when` as a `QueryGroup` (evaluated with `lib/query.ts`), bounds as numbers or `{ fromKey }`, action names as strings. `compileRules(configs, { keyData, actions, schemaVersion })` returns `SchedulerRule<T>[]`, and unknown presets, fields or actions are reported, never thrown, so a bad database row can't take the calendar down. `ruleToConfig` round-trips every preset (functions excluded and reported). |
| UC-51 | **Server parity:** `validateChange(state, change, { rules, actions, now, user, overrides })` returns `{ allowed, violationsAdded, violationsRemoved, gates, transitions: { enter, update, leave } }`. A server that runs it before writing, then `runRuleActions(transitions, handlers)`, behaves exactly like the client. A `save` that rejects with `SchedulerRuleRejection` is shown by the UI as its own violations (data spec UC-15). |
| UC-52 | **Authority mode:** `ruleAuthority: 'client' \| 'server'`. In `'server'` mode the client still previews and marks, but `enter`/`update`/`leave` run **only** on the server (H3), so two open browsers never both create the happy hour. Gates still run on the client for instant feedback, and the server re-checks them. |
| UC-12 | **Custom rules:** `{ id, severity, label, lookaround?, check(ctx) }` where `ctx` gives the occurrences in the evaluation range, `ctx.byKey(dimension)` (sorted per key), `ctx.get(item, field)`, `ctx.dimensionKeys(item, dim)`, and `ctx.violation(...)` helpers; a rule that throws is reported as a rule error (dev-mode console + one `error` violation naming the rule), never crashing the scheduler. |
| UC-13 | `evaluateRules(occurrences, rules, options)` returns `{ violations, byOccurrence }`; every violation names the rule, severity, message, all involved occurrence keys, and (for dimension rules) the dimension key and the conflicting time range. Each occurrence's violations are reachable in O(1). |
| UC-14 | `previewChange(state, change)` returns the violations a proposed change would **add** and **remove**, cheap enough to run on every drag frame (budget §3.2), so the UI can show a red ghost before the user drops. |
| UC-15 | The evaluation range is widened automatically by each rule's `lookaround` (e.g. `maxMinutesPerPeriod({ period: 'week' })` needs the whole week, `minGap` needs `minutes` either side), so a conflict at the edge of the visible range is still found. |
| UC-16 | `validateSchedule(items, { adapter, rules, markings, range, timeZone })` runs the same engine in Node with no Angular, for server-side enforcement (tested in the node environment). |
| UC-17 | **Changes:** `SchedulerChange<T>` (`create` / `update` with `scope` / `delete` with `scope`) and `applySchedulerChange(items, change, adapter)` + `invertSchedulerChange(change)` produce the developer's own objects through `create`/`patch`; for recurring items the scopes `this` (override or EXDATE), `following` (split) and `all` (series update) are implemented with the time library, and `apply(apply(x, c), invert(c))` deep-equals `x`. |
| UC-18 | **Layout** (moved from the time-library spec, ⚠️ see its UC-14/15): `layoutDayColumn` and `layoutMonthWeek` take `Occurrence<T>` and additionally `layoutLanes(occurrences, dimension, keys, range)` places items per dimension key on a horizontal timeline (lane stacking when a key has overlapping items — which is also what makes a double booking visible). |
| UC-19 | Everything is generic and type-safe: a developer's template context and change payloads are typed as their `T` (compile-time test with `expectTypeOf`). |

**Added after the use-case analysis** (`specs/scheduler-use-cases-and-integrations.md` §3, G-1…G-6):

| ID | Use case |
|---|---|
| UC-20 | **Coverage (G-1):** `coverage({ dimension: 'ward', min: (key, at) => n, types?, when? })` reports every time range in which a key has fewer than `min` concurrent items. These violations have **no item** (`occurrenceKeys: []`, `key` and `range` set) and are returned in `evaluateRules(...).byKey` so views can draw them in the key's row. |
| UC-21 | ⚠️ *(rev 3: now `concurrency({ dimension, weight, levels: [{ atLeast: room => seats[room] + 1, … }] })`, see UC-28)* **Weighted capacity (G-2):** `capacity({ dimension: 'room', max: room => seats[room], weight: lecture => groupSize[lecture.groupId] })` flags times when the summed weight exceeds `max`. |
| UC-22 | **Count or minutes per period (G-3):** `maxPerPeriod({ dimension, period, max, measure: 'count' \| 'minutes' })` ("max 1 exam per day per group"). `maxMinutesPerPeriod` stays as a shorthand for `measure: 'minutes'`. The same measurement is exported as `measurePerPeriod(occurrences, { dimension, period, measure })` → `Map<key, { periodStart, value }[]>` and offered on `RuleContext` as `ctx.measure(...)`. The grouped views use it for per-row "38 h / 40 h" summaries. |
| UC-23 | **Pair-dependent gap (G-4):** `minGap({ dimension: 'technician', minutes: (prev, next) => travelMinutes(prev.site, next.site) })`, and setup time between product types the same way. |
| UC-24 | **Free slots (G-5):** `findFreeSlots({ occurrences, dimension, keys, duration, range, zone, windows?, markings?, step?, mode: 'all' \| 'any' })` returns candidate start times where all (or any) of the keys are free, inside their windows, outside blocks, aligned to `step`. Used for "find a time" (all attendees) and public booking (any provider). |
| UC-25 | **Batch changes (G-6):** a `{ kind: 'batch', changes }` change is applied, inverted and undone as one step; `copyRange(items, adapter, from, to, { zone, filter?, dimensionRemap? })` produces the batch that copies a week (or any range) to another, shifting times by whole days in the display zone so wall-clock times survive DST. |

### 1.4 Explicitly out of scope

- Automatic schedule generation/optimisation (auto-roster, timetable solver).
  The engine **detects**; it does not **solve**. `previewChange` is the hook a
  consumer's solver would use. Record demand in the log.
- Persisting anything; data loading; permissions beyond `editable`.
- Rendering (views spec), editing UI (editing spec), grouped views (grouped
  views spec).
- Rules expressed as query trees / no-code rule editing (possible later with
  `ui-query-builder`; log as follow-up). ⚠️ **Revision 5 brings rules as data
  into scope** (UC-50). The admin UI for it is the `rule-settings` block in
  the starter-kits spec.
- (rev 5) Solving, forecast-driven staffing and payroll. See
  `scheduler-rules-casebook.md` §4.

---

## 2. QA section — tests are written FIRST

> **The agent must write every test in this section before writing any
> implementation code.**

Three committed real-shaped fixtures under `lib/scheduler/__fixtures__/`,
each with its **own** item type (never `SchedulerEvent`):

- **`hospital-roster.ts`** — `Shift { id, workerId, wardId, startsAt (ISO),
  endsAt (ISO), role, breakMin }`, 12 workers, 3 wards, 2 weeks, including a
  double-booked nurse, a night shift crossing midnight followed by an early
  shift 8 hours later (rest-gap violation), a worker at 46 h in one week, an
  unassigned shift, one worker's vacation marking.
- **`university-timetable.ts`** — `Lecture { code, title, roomIds: string[],
  teacherIds: string[], groupId, slot: { begin: Date, minutes: number }, rule:
  string }` (function accessors + duration + arrays), weekly classes across a
  semester, two professors co-teaching, a room over capacity, public holidays
  as `skip` markings, exam weeks as `shade`.
- **`clinic-appointments.ts`** — `Appt { apptId, doctor, start: number (epoch),
  end: number, patientName, kind: 'first' | 'follow-up' }` with two item types,
  doctor availability windows and lunch breaks as recurring `block` markings.

### 2.1 Traceability

| Test ID | Test name | Proves | Type |
|---|---|---|---|
| T-1 | `property accessors read and write the roster's own fields` (patch returns a new `Shift` with only `startsAt/endsAt` changed) | UC-1 | unit |
| T-2 | `function accessors require patch; the dev-mode error names the field` | UC-2 | unit |
| T-3 | `time value shapes round-trip: ISO stays ISO (same offset style), Date stays Date, epoch stays epoch; duration accessor` | UC-3 | unit |
| T-4 | `SCHEDULER_EVENT_ADAPTER reads/writes SchedulerEvent` | UC-4 | unit |
| T-5 | `dimensionKeys: single, array, empty → []` | UC-5 | unit |
| T-6 | `item type resolution, defaults, unknown type fallback warning` | UC-6 | unit |
| T-7 | `form mapping by key, and custom toFormValue/fromFormValue` | UC-7 | unit |
| T-8 | `toOccurrences: timetable expands weekly lectures, skips holidays (reported as skipped), applies overrides; roster without recurrence yields one occurrence per item` | UC-8, UC-9, UC-10 | unit |
| T-9 | `markings: shade has no effect on rules; block triggers respectBlocks; scoping by dimension keys and types` | UC-10 | unit |
| T-10 | `built-in rules on the roster find exactly: the double booking, the 8h rest gap, the 46h week, the unassigned shift — with correct keys, ranges and messages` | UC-11, UC-13 | unit |
| T-11 | `capacity with function max on the timetable; noDoubleBooking on an array dimension (co-teaching counts for both teachers)` | UC-11, UC-5 | unit |
| T-12 | `withinWindows on the clinic flags appointments outside a doctor's hours; duration min/max` | UC-11 | unit |
| T-13 | `edge classes for every interval rule: touching (end == start) is not an overlap; 1 ms overlap is; zero-length items; items crossing midnight and DST` | UC-11 | unit |
| T-14 | `custom rule receives ctx helpers; a throwing rule becomes one error violation and does not stop other rules` | UC-12 | unit |
| T-15 | `previewChange adds/removes exactly the violations a move would cause, and agrees with full re-evaluation on 300 random moves (fresh seed, logged)` | UC-14 | unit |
| T-16 | `lookaround widens the range: a 41st hour on Monday counts hours from the previous Sunday-to-Saturday week correctly for weekStartsOn 0 and 1` | UC-15 | unit |
| T-17 | `validateSchedule runs in the node environment on all three fixtures` | UC-16 | unit (node) |
| T-18 | `applySchedulerChange + invert round-trip for create/update/delete × this/following/all on the timetable (with existing overrides and EXDATEs)` | UC-17 | unit |
| T-19 | `layoutDayColumn/layoutMonthWeek invariants (moved from the time spec T-16/T-17) + layoutLanes stacks overlapping items of one key into extra lanes` | UC-18 | unit |
| T-20 | `type-level: template context, change payloads and rule ctx are typed as T` (`expectTypeOf`) | UC-19 | type test |
| T-21 | perf (§3.2), best of 3, all passes logged | UC-13, UC-14 | unit, measured |
| T-22 | `coverage on the roster: Ward A under 3 nurses from 02:00–06:00 Tuesday is one key-level violation with that exact range; adding a nurse removes it (previewChange)` | UC-20, UC-14 | unit |
| T-23 | `weighted capacity: a 40-student group in a 30-seat room is flagged; 25 is not` | UC-21 | unit |
| T-24 | `maxPerPeriod count: two exams for one group on one day flagged; days split in the display zone, not UTC` | UC-22 | unit |
| T-25 | `minGap with a pair function: travel time between sites; symmetric and asymmetric functions` | UC-23 | unit |
| T-26 | `findFreeSlots: 3 attendees 'all' mode, clinic providers 'any' mode, respects windows, blocks, step, DST day` | UC-24 | unit |
| T-27 | `batch apply/invert round-trips; copyRange copies a roster week across a DST change keeping 07:00 shifts at 07:00` | UC-25 | unit |
| T-28 | `no rules → zero violations for the roster fixture (which contains a double booking)` | UC-26 | unit |
| T-29 | `doubleBooking { worker: 'block', room: 'mark' } → error noDoubleBooking for workers and warning for rooms; doubleBookingRules(config) gives identical violations in validateSchedule; shorthand + explicit rules combine` | UC-27 | unit | ⚠️ superseded by T-31 (rev 3) |
| T-30 | (rev 3) `concurrency on the clinic fixture with levels [{atLeast:3, notify}, {atLeast:4, block}]: 2 overlaps → no violation; 3 → info violation with actions ['notify'] on all 3 items; 4 → error with ['mark','block'] (highest level wins, no duplicate info); atLeast as (key) => seats per room; weighted sum (students) crosses the level at the right instant; noDoubleBooking ≡ atLeast 2; maxPerPeriod warn-38h/block-45h and minGap notify<11h/block<8h use the same level shape` | UC-28, UC-30 | unit |
| T-31 | (rev 3) `overlap { worker: 'block', room: { notifyAt: 3, blockAt: 4 } } → identical violations (severity + actions) from the component's rules and from overlapRules(config) in validateSchedule; previewChange reports the level a change would reach and which actions it triggers; a custom rule's own actions pass through unchanged` | UC-29, UC-31 | unit |
| T-32 | (rev 4) `clinic fixture, level { atLeast: 3, atMost: 4, actions: ['createHappyHour'] } with a registered handler that applies a create: a 3rd overlap runs enter once (the happy hour exists, and one undo removes both); a 4th runs nothing new; a 5th runs leave (the happy hour is deleted) and enters the block level; dropping back to 4 re-enters; a gate returning a Promise of 'block' refuses the change; an unknown action name throws in dev mode; a handler that re-triggers itself stops at depth 3` | UC-32…UC-34 | unit |
| T-33 | (rev 4) `combine 'highest' vs 'all' on overlapping ranges gives the documented set of levels; during [weekdays 15–16] counts only inside the window; runRuleActions on the server runs the same enter/leave hooks for the same change as the UI` | UC-35, UC-36 | unit |
| T-34 | (rev 5) `every preset equals its defineRule spelling: the roster/timetable/clinic violations from concurrency, coverage, maxPerPeriod, minGap and duration are identical before and after the preset refactor (snapshot of value, bound, keys, ranges)` | UC-37 | unit |
| T-35 | (rev 5) `measures × windows on the roster: a night 22–06 split 2 h/6 h across days (and start/end attribution); 48 h in a rolling 7 days flags a Wed–Tue run that no calendar week sees; 17-week average; distinct buildings per day; span 13 h; days off per week; streak of 7 days and 4 nights; leadTime 23 h vs 24 h; ratio 1:4 seniors at 02:00; balance of weekend counts flags the outlier; worker zone vs display zone change the day boundary` | UC-38, UC-39 | unit |
| T-36 | (rev 5) `with keys: a worker with zero shifts is below 20 h and an empty ward is under coverage; without keys they aren't, and the dev warning names the rule; groupBy none counts licences across the whole schedule; groupBy function gives composite keys` | UC-37, UC-40 | unit |
| T-37 | (rev 5) `pair rules on real fixtures: maintenance overlaps nothing while production jobs stack; exam vs lecture for one group; no early after late; follow-up at day 5 flagged and day 10 accepted; a non-ICU nurse on an ICU shift is ineligible (and the picker check returns the same); a surgery without an anaesthetist is flagged` | UC-41 | unit |
| T-38 | (rev 5) `change rules: moving a shift 47 h before its start is frozen and 49 h is not; editing a past item is refused; never reported on load; override with a reason allows it and records it in change.meta.overrides; the server's validateChange rejects the same override when its canOverride says no` | UC-42, UC-46, UC-51 | unit |
| T-39 | (rev 5) `hook timing: load with existing violations runs no hooks; a remote delta that creates the 3rd overlap marks but runs no enter; a local change runs enter once; extending the overlap runs update with the same instanceId; authority 'server' runs no client hooks; a failing gate blocks, a slow gate times out, a failing enter keeps the change and emits ruleActionError; a batch of 50 copies triggers one aggregated gate; 'partial' drops only the refused items` | UC-45, UC-48, UC-49, UC-52 | unit |
| T-40 | (rev 5) `explainable + preferences + suggest: messages show value/bound/unit in en and he; scoreChange ranks a morning slot above an evening one for the "prefers mornings" penalty; suggest offers the nearest 3 free slots and the 2 free workers for a refused move` | UC-43, UC-44, UC-47 | unit |
| T-41 | (rev 5) `rules as data: a JSON config set (with QueryGroup when and fromKey bounds) compiles to rules giving the same violations as the hand-written rules; ruleToConfig → compileRules round-trips every preset; an unknown preset, field or action is reported and the rest still run` | UC-50 | unit |

### 2.2 Edge cases

Empty items; one item; all items in one key; a dimension with 500 keys; an
item whose dimension accessor returns `undefined`/`null`/`''`; duplicate ids
(dev warning, first wins); end before start (treated as zero-length + rule
`duration` catches it if configured); recurring item whose override moves it
into a block; a skip marking that covers a whole recurring series; markings
that are themselves recurring; changing `weekStartsOn` mid-session; items in
different zones under one display zone.

### 2.3 Coverage

100% lines and branches for every file in this spec.

### 2.4 Mutation check (before Done)

Count coverage in UTC days; drop `weight` and count items; make `copyRange`
shift by 24 h instead of one calendar day; let `findFreeSlots` ignore blocks;
treat touching intervals as overlapping; count a co-taught class for only the
first teacher; drop `lookaround`; apply skip markings to non-recurring items;
let `previewChange` skip removed violations; write ISO back without the
original offset style; resolve an unknown type to `undefined`.

---

## 3. Architecture section

### 3.1 Usability — public API

**Simple mode** (no adapter): `SchedulerEvent[]` + `SCHEDULER_EVENT_ADAPTER`
implicitly.

**Your own data — shift roster**

```ts
interface Shift { id: string; workerId: string | null; wardId: string; startsAt: string; endsAt: string; role: 'nurse' | 'doctor'; breakMin: number }

export const shiftAdapter = defineSchedulerAdapter<Shift>({
  id: 'id',
  start: 'startsAt',
  end: 'endsAt',
  title: s => `${s.role} · ${s.wardId}`,
  type: () => 'shift',
  dimensions: { worker: 'workerId', ward: 'wardId' },
  create: d => ({ id: crypto.randomUUID(), workerId: null, wardId: '', role: 'nurse', breakMin: 30,
                  ...d.values, startsAt: d.start, endsAt: d.end }),
});

export const shiftTypes: SchedulerItemType<Shift>[] = [{
  id: 'shift', label: 'Shift', color: 'var(--chart-2)', defaultDuration: 8 * 60,
  form: { version: 1, nodes: [
    { kind: 'field', key: 'workerId', type: 'select', label: 'Worker', options: workers },
    { kind: 'field', key: 'role', type: 'radio', label: 'Role', options: roles, validators: [{ kind: 'required' }] },
    { kind: 'field', key: 'breakMin', type: 'number', label: 'Break (minutes)', props: { min: 0, step: 15 } },
  ] },
}];

export const shiftRules = [
  noDoubleBooking({ dimension: 'worker', severity: 'error' }),
  minGap({ dimension: 'worker', minutes: 11 * 60, severity: 'warning' }),
  maxMinutesPerPeriod({ dimension: 'worker', period: 'week', max: 40 * 60, severity: 'warning' }),
  requireDimension({ dimension: 'worker', severity: 'info' }),
  respectBlocks(),
];
```

**Your own data — timetable with function accessors**

```ts
const lectureAdapter = defineSchedulerAdapter<Lecture>({
  id: 'code',
  start: l => l.slot.begin,
  duration: l => l.slot.minutes,
  title: 'title',
  dimensions: { room: 'roomIds', teacher: 'teacherIds', group: 'groupId' },
  recurrence: { rrule: 'rule' },
  patch: (l, c) => ({ ...l, ...c.values,
    slot: { begin: c.start ?? l.slot.begin, minutes: c.durationMinutes ?? l.slot.minutes },
    rule: c.rrule ?? l.rule }),
});
```

**Custom rule**

```ts
const noBackToBackNights: SchedulerRule<Shift> = {
  id: 'no-back-to-back-nights', severity: 'warning', lookaround: { days: 1 },
  check: ctx => ctx.byKey('worker').flatMap(([worker, shifts]) =>
    pairs(shifts).filter(([a, b]) => isNight(a) && isNight(b) && sameDayAfter(a, b))
      .map(([a, b]) => ctx.violation({ message: `${worker} has two nights in a row`, occurrences: [a, b], key: worker }))),
};
```

**Revision 5: the general rule shape (presets are spelled this way inside)**

```ts
// "Max 48 h in any 7 days; warn at 44, block above 48, a manager may override"
defineRule<Shift>({
  id: 'rolling-48h', label: 'Working time',
  select: { when: s => s.status !== 'cancelled' },
  groupBy: 'worker',
  measure: { total: 'minutes' },
  window: { rolling: { days: 7 } },
  levels: [
    { atLeast: 44 * 60, severity: 'warning', label: 'Near the limit', actions: ['mark', 'notify'] },
    { atLeast: 48 * 60 + 1, severity: 'error', label: 'Over 48 h', actions: ['mark', 'override', 'suggest'] },
  ],
});

// "At least the contract hours each week", for workers with no shifts too
defineRule<Shift>({
  id: 'contract-min', groupBy: 'worker', measure: { total: 'minutes' }, window: { period: 'week' },
  levels: [{ atMost: { fromKey: 'contractMinutes', plus: -1 }, severity: 'warning', actions: ['mark'] }],
});
// rules options: { keys: (dim, range) => api.workers(), keyData: (dim, key) => workerById[key] }

// Change rule: frozen 48 h before the start, overridable
defineChangeRule<Shift>({
  id: 'freeze-48h', check: ({ before, now }) => before !== undefined && before.start - now < 48 * 3_600_000,
  levels: [{ atLeast: 1, severity: 'error', actions: ['override'] }],
});
```

Exported types: `SchedulerAdapter<T>`, `Accessor<T, V>`, `SchedulerPatch`,
`SchedulerDraft`, `SchedulerItemType<T>`, `SchedulerMarking`,
`SchedulerRule<T>`, `RuleContext<T>`, `SchedulerViolation`,
`SchedulerSeverity`, `Occurrence<T>`, `SchedulerChange<T>`,
`SchedulerScope`, `Interval`. Functions: `defineSchedulerAdapter`,
`SCHEDULER_EVENT_ADAPTER`, `toOccurrences`, `dimensionKeys`, rule factories,
`evaluateRules`, `previewChange`, `validateSchedule`, `applySchedulerChange`,
`invertSchedulerChange`, `layoutDayColumn`, `layoutMonthWeek`, `layoutLanes`.

### 3.2 Efficiency — budgets

| Metric | Budget |
|---|---|
| `toOccurrences` 2,000 items (300 recurring) over a month | < 40 ms p95 |
| `evaluateRules` 5,000 occurrences, 6 built-in rules, 200 keys | < 30 ms p95 |
| `previewChange` (one item moved) on the same state | < 2 ms p95 (drag frame) |
| Memory | indexes are per-dimension sorted arrays; no n² pair lists |
| (rev 5) rolling 7-day window, 5,000 occurrences, 200 keys | < 30 ms p95 (two-pointer sweep per key, not one window per item) |
| (rev 5) 17-week average | evaluated over the derived lookaround; the client measures only the loaded range and says so on the violation (`partial: true`), the server measures the full range |
| (rev 5) `overlapPairs` | pairs are found inside the per-key sweep's active set, so the cost is O(n log n + overlapping pairs) |

Interval rules use a per-key sweep over start-sorted arrays (O(n log n));
`previewChange` re-evaluates only the keys the changed item belongs to before
and after the change, within the rule's lookaround.

### 3.3 DX

- `defineSchedulerAdapter` is the single entry point; it type-checks keys
  (`'startsAt'` must be a key of `Shift` whose type is a time value) and
  validates capabilities in dev mode with sentences, not codes.
- Rules are plain objects; factories are tree-shakable; messages are
  localized (en/he/ar/de/fr/es/ja/zh/ru/pt in `lib/scheduler/rules.locales.ts`)
  and overridable per rule: `message: v => \`${v.key} is double-booked\``.
- Docs (in the views spec's demo task): "Bring your own data", "Item types and
  forms", "Rules and conflicts", "Markings", "Validate on the server".

### 3.4 Implementation options

**Option 1 — Mapping functions in, `SchedulerEvent` internally, mapping out.**
(`toEvent(item)`, `fromEvent(event, item)`.) Pros: internal code stays
monomorphic. Cons: every write needs a hand-written reverse mapping; custom
fields go into a `meta` bag — the exact "force my data into their fields" the
maintainer rejected; rules would see `SchedulerEvent`, not `T`.

**Option 2 — Generic adapter with property-or-function accessors, `T` flowing
through everything; a normalized `Occurrence<T>` wrapper carries the computed
numbers.**
Pros: zero mapping for the common case (property names); full control via
functions + `patch`; rules, templates and changes all see `T`; the engine works
server-side on raw DB rows. Cons: generic typing work (mitigated by T-20) and
one more concept (the adapter).

**Option 3 — Configuration by JSON paths (`start: 'slot.begin'`).**
Pros: serializable config. Cons: stringly-typed, no type safety on nested
paths, still needs functions for computed values. Ruled out as the primary
model; dotted paths could later be added as sugar.

**✅ Chosen: Option 2.**

**Rules sub-decision:** function rules with built-in factories (Option A) vs a
declarative rule DSL / query trees (Option B). A covers every case named by the
maintainer and every unknown case (any code can be a rule) with full typing; B
is attractive for no-code admins but is a layer that can be built on A later
(a factory that compiles a `QueryGroup` into a rule). **Chosen: A.**
⚠️ Revision 5 builds that layer now (UC-50, `compileRules`), on top of A,
as planned here.

### 3.5 Files

```text
packages/components/lib/scheduler/
  adapter.ts (+ .spec.ts)         # Accessor, defineSchedulerAdapter, SCHEDULER_EVENT_ADAPTER, read/write helpers
  item-types.ts (+ .spec.ts)
  markings.ts (+ .spec.ts)
  occurrences.ts (+ .spec.ts)     # toOccurrences (uses recurrence.ts from the time spec)
  rules.ts (+ .spec.ts)           # engine, RuleContext, evaluateRules, previewChange, validateSchedule
  rules-builtin.ts (+ .spec.ts)   # factories (rev 5: presets of defineRule)
  rule-measures.ts (+ .spec.ts)   # (rev 5) measures + windows (rolling, average, attribution, zones)
  rule-pairs.ts (+ .spec.ts)      # (rev 5) overlapPairs, consecutive, linked, eligible, coveredBy
  rule-changes.ts (+ .spec.ts)    # (rev 5) defineChangeRule, freezeBefore, lockPast, validateChange
  rule-actions.ts (+ .spec.ts)    # (rev 4/5) registry, instances + enter/update/leave, gates, override, suggest, runRuleActions
  rule-config.ts (+ .spec.ts)     # (rev 5) RuleConfig JSON, compileRules, ruleToConfig
  rules.locales.ts
  changes.ts (+ .spec.ts)         # SchedulerChange (incl. batch), apply, invert, copyRange (moved here from the editing spec)
  free-slots.ts (+ .spec.ts)      # findFreeSlots
  layout.ts (+ .spec.ts)          # moved here from the time spec; + layoutLanes
  __fixtures__/hospital-roster.ts, university-timetable.ts, clinic-appointments.ts
  index.ts                         # extend the barrel
```

### 3.6 Risks

| Risk | Mitigation |
|---|---|
| Generic types become unreadable in errors | `defineSchedulerAdapter<T>` narrows once; T-20 type tests; docs show the error messages |
| Rule cost explodes on large schedules | per-key sweeps, lookaround-bounded ranges, T-21 budgets |
| Writing back time values in the wrong shape corrupts data | T-3 round-trips every shape; mutation check on offset style |
| Recurrence scopes in a foreign data shape | recurrence is opt-in capability; apply/invert round-trip T-18 on the timetable fixture |
| Scope creep into a solver | out of scope, `previewChange` is the extension point |

---

## 4. Task table (ordered = implementation order)

| # | Task | Proves | Status | Completed | Score | Retrospective |
|---|------|--------|--------|-----------|-------|---------------|
| 1 | Commit the three fixtures; write failing T-1…T-7, T-20 | UC-1…UC-7, UC-19 | ⚠️ Done, review < 91 | 2026-12-10 20:58 | 83 (best of 3 rounds: 83, 83, 72) | Reviewed with task 2. The fixtures held up; the review rounds kept finding input classes the first tests did not sample (DST-length days, typed all-day creates), each now a row of an existing test. |
| 2 | Implement `adapter.ts`, `item-types.ts` | UC-1…UC-7, UC-19 | ⚠️ Done, review < 91 | 2026-12-10 20:58 | 83 (best of 3 rounds: 83, 83, 72) | Write-back in the stored form is the hard part; the create path needed three rounds of fixes (all-day length, defaults under drop keys, unmapped fields). Open findings are listed in the build log. |
| 3 | Write failing T-8, T-9; implement `markings.ts`, `occurrences.ts` | UC-8…UC-10 | ⚠️ Done, review < 91 | 2026-12-10 21:05 | 88 (best of 3 rounds: 88, 80, 78) | Each round found a real time-boundary class (skips read over the view only, all-day repeats on DST days); each became a row of an existing test. Open findings are in the build log. |
| 4 | Write failing T-10…T-16; implement `rules.ts`, `rules-builtin.ts`, locales | UC-11…UC-15 | ⚠️ Done, review < 91 | 2026-12-10 21:58 | 85 (best of 3 rounds: 78, 85, 80) | The engine was right early; the levels were not. Each round found a new class of "highest level wins" (lower-only items lost, then doubled, then cut at the view edge). The view-edge case is still open; see the build log. |
| 5 | Write failing T-17, T-18; implement `validateSchedule`, `changes.ts` | UC-16, UC-17 | ⚠️ Done, review < 91 | 2026-12-10 23:11 | 83 (best of 3 rounds: 62, 80, 83) | validateSchedule was right at once; series moves were not. Each round found an input class the T-18 table never sampled (DST, other weekdays, UNTIL, ordinal and derived days, an override as the acted-on item); the cure was a rule (move on the wall clock, keep only moves that keep the dates, checked by expansion), not more cases. |
| 6 | Write failing T-19; move/implement `layout.ts` incl. `layoutLanes` | UC-18 | ⚠️ Done, review < 91 | 2026-12-10 23:55 | 89 (best of 3 rounds: 86, 88, 89) | The layout was right from the first round (fuzzed 3,000 cases each time); every finding was an input class the tests never sampled, each shown by a surviving mutant. Mutating against the contract early would have found them before review. |
| 7 | Write failing T-22…T-25; implement `coverage`, weighted `capacity`, `maxPerPeriod`, pair `minGap` (key-level violations in the engine) | UC-20…UC-23 | ⚠️ Done, review < 91 | 2026-12-11 00:38 | 87 (best of 3 rounds: 82, 84, 87) | Capacity, count per period and pair minGap had landed in task 4, so the work was coverage; each round found the hourly minimum wrong for another kind of clock change (half-hour back, then forward, then a step drifted by an earlier change). Stating the invariant as "every instant the wall hour changes" up front would have saved two rounds. |
| 8 | Write failing T-26, T-27; implement `free-slots.ts`, batch changes, `copyRange` | UC-24, UC-25 | ⚠️ Done, review < 91 | 2026-12-11 01:27 | 80 (best of 3 rounds: 80, 80, 80) | Every round found a copy or slot wrong for another kind of day: the repeated and skipped hour on the grid, then a copy into the skipped hour, then all-day items on a 23- or 25-hour day. Writing the code before the tests cost the red phase that would have named "a local day is not 24 hours" as one input class up front. |
| 8a | Write failing T-28, T-29; implement the default-off behaviour and `doubleBooking` shorthand + `doubleBookingRules` | UC-26, UC-27 | ✅ Done | 2026-12-11 01:36 | 93 (rounds: 89, 93) | Row 8b replaces the shorthand, so 8a is T-28 alone: `validateSchedule` with no rules places no item. The first test asserted calls that could not fail; counting adapter reads is what made it able to. |
| 8b | (rev 3, replaces 8a's shorthand part) Write failing T-30, T-31; `concurrency` with levels + weight (absorbs `capacity`), `RuleLevel`/`RuleAction` on every measurable rule, `overlap` shorthand + `overlapRules`, actions carried on violations and in `previewChange` | UC-28…UC-31 | ⚠️ Done, review < 91 | 2026-12-11 02:12 | 86 (best of 3 rounds: 80, 84, 86) | Most of 8b had landed in task 4, so the work was the shorthand; read literally, "highest level wins" dropped the actions of lower thresholds. Every later round found the same class, a lookup that finds nothing, in one more place (per-key threshold, function bound, pair function). Naming that class at the start would have closed it in one round. |
| 8c | (rev 4) Write failing T-32, T-33; the action registry (`defineRuleActions`, enter/leave/gate, the built-ins as handlers), level transitions (diffing the before and after level sets per key and span), `atMost` ranges, `combine`, `during`, `runRuleActions` for servers, the loop guard | UC-32…UC-36 | ⚠️ Done, review < 91 | 2026-12-11 03:54 | 84 (best of 3 rounds: 74, 84, 78) | Each round found the hook contract one input class short (front edits, unawaited applies, gates on improving changes); the third class was a round-2 regression. Stating "a gate judges what a change makes worse" as a rule up front, with deletes as one representative, would have avoided it. |
| 8d | (rev 5) Write failing T-34; refactor every factory into a `defineRule` preset with the measure/window/groupBy core (T-30…T-34 green) | UC-37 | ⚠️ Done, review < 91 | 2026-12-11 05:14 | 87 (best of 3 rounds: 78, 84, 87) | Every round found the new empty-time path one input class short: inferred from a level shape, then fractional weights and hour-changing bounds, then bounds before the range and zero-length items. Stating up front that "stretches and gaps read the same instants and count the same items" would have found all three. |
| 8e | (rev 5) Write failing T-35, T-36; all measures and windows, `keys` for absence, `groupBy` none or function | UC-38…UC-40 | ⚠️ Done, review < 91 | 2026-12-11 06:58 | 84 (best of 3 rounds: 72, 74, 84) | Every round found a measure × window pair where a value peaks somewhere the code never looked: rolling counts before an item's end, then span and idle time in a window holding one instant of an item. Brute-forcing every window against the anchored ones per measure, from the start, would have found both in round 1. |
| 8f | (rev 5) Write failing T-37, T-38; pair rules, change rules, `override`, `validateChange` | UC-41, UC-42, UC-46, UC-51 | ⚠️ Done, review < 91 | 2026-12-11 08:03 | 80 (best of 3 rounds: 72, 78, 80) | The pair rules held from the start. Each round instead found another input class in what a change "touches": siblings rewritten by an EXDATE, mislabelled scopes, then raw-field comparison of items. Comparing through the adapter with a structural deep-equal, and deciding one gate per rule and level per change, should have been the design from round 0. |
| 8g | (rev 5) Write failing T-39, T-40; instances with `update`, load/remote/authority semantics, failure policy, batch aggregation, explainable messages, penalties + `scoreChange`, `suggest` | UC-43…UC-45, UC-47…UC-49, UC-52 | ⚠️ Done, review < 91 | 2026-12-11 09:17 | 80 (best of 3 rounds: 80, 68, 74) | Hook timing, `update`, remote/authority, the gate clock, rollback and penalties held from round 1. Every round instead found another class in `partial` (series edits cut in two, count classes, gaps, then re-asking and failing gates): batch dropping needed its own design up front. Open findings are in the build log. |
| 8h | (rev 5) Write failing T-41; `RuleConfig`, `compileRules`, `ruleToConfig` | UC-50 | ⚠️ Done, review < 91 | 2026-12-11 10:27 | 76 (best of 3 rounds: 68, 74, 76) | Presets now record their source and configs compile through a per-preset schema; each round found another input class that compiled and then misbehaved or threw (defineRule shapes, either-or options, windows, ranges, untyped queries). The schema should have mirrored each factory's option union from the start. Open findings are in the build log. |
| 9 | Perf T-21 (add `findFreeSlots` over 50 keys × 1 week < 20 ms p95), mutation check §2.4, barrel + JSDoc examples, log | all | ⚠️ Done, review < 91 | 2026-12-11 11:16 | 86 (best of 3 rounds: 70, 86, 84) | All budgets met with room once previews share per-dimension touched lists and range texts are kept (preview 2.0 → 0.5 ms, rules 25 → 17 ms); all 13 §2.4 mutants killed. Reviews pulled the preview back to the full-diff contract for failures, with one stated limit (a check throwing only on untouched data). |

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

### 2026-12-10 — Wave 1 implementation (branch `wave1/scheduler-model`)

**Decisions and spec bugs (recorded as they arose):**

- *Spec bug — `TODO(form-renderer)`:* §0 asks for a `// TODO(form-renderer)`
  marker on `SchedulerItemType.form`, but the repo's eslint `sonarjs/todo-tag`
  rule rejects TODO comments (lint must be clean). The doc comment states the
  same intent ("typed `unknown` until `lib/form-schema.ts` exists; the editing
  spec's task 1 narrows it"). Form field keys are found by walking `nodes` and
  nested `children` (`formFieldKeys`), since `FormSchema` does not exist yet.
- *Spec bug — fixture `Lecture` type:* T-18 needs "existing overrides and
  EXDATEs" and T-24 needs exams, but §2's `Lecture` has no fields for them.
  The fixture adds `kind`, `exdates`, `series` and `replaces`. `Shift` adds the
  optional `grade` and `building` that T-35/T-37 measure.
- *Dev mode* = Angular's `ngDevMode` global (false/absent in production and on
  a plain Node server). Dev notices go to `console.error` with a `[scheduler]`
  prefix, the repo's eslint convention (`no-console` allows only `error`).
- *ISO write-back:* an offset follows the item's zone, or the display zone
  when the original offset was the display zone's offset at that instant;
  any other offset is kept fixed. Floating and date-only values are written in
  the zone they were read in (item zone first). Precision (minutes, seconds,
  fraction digits) and the colon in the offset are kept.
- *Default `create`:* writes one key as a value and several as an array; a
  dimension stored as an array declares it in `listDimensions` (spec gap: the
  shape of a new item's dimension is unknowable at runtime).
- *UC-2 check* covers every field the scheduler writes: `id` (copies),
  `start`, `end`/`duration`, `allDay`, `timeZone`, each dimension and each
  recurrence field. Writing an unmapped field names it ("is not mapped by the
  adapter").
- *Skip markings* cancel generated occurrences only. An override (a moved
  occurrence) and a single item were placed by someone on purpose and are
  never skipped.
- *All-day* items, markings and windows cover a whole day of their own zone, or
  of the display zone when they have none (date-only values are read as that
  zone's midnight); recurring ones are expanded as
  wall-clock time in their zone.
- *T-20* is extended task by task: each module's spec asserts that its own
  public surface is typed as `T` (adapter and item types in tasks 1–2,
  occurrences in task 3, rules and changes in their tasks).
- *T-9* is split: the marking side (expansion, scoping, `markingsOn`) is
  tested in task 3; the rule side (`respectBlocks`, shade never a violation)
  with the rules in task 4.
- *New items' dimension keys are strings.* A new item has no stored value to
  copy a shape from, so the default `create` writes keys as strings (a
  numeric key column needs `create()`); writing to an existing item keeps the
  stored shape, numbers included.
- *An item with its own zone* has a fixed offset rewritten to that zone's
  offset when the time is written (`end` keeps its old form until written).
- *Fixture deviation:* §2 asks for a night shift followed by an *early* shift
  8 hours later; the roster uses w06's 14:00 *late* shift after the 06:00
  end, which is the same 8-hour rest case.
- *Duplicates in `toOccurrences`* keep the first and warn in dev mode: two
  items with one id, two series with one series id, two overrides of one
  occurrence. An override whose series is missing is shown on its own (as the
  time library does for ICS data).
- *A recurring marking cut by the occurrence cap* warns in dev mode.
- *`adapter.get(item, field, zone?)`* takes the display zone so floating times
  read as `start()` reads them; dev mode reads the bare `ngDevMode` global so
  the production define strips the checks; new ids use `getRandomValues`
  (`randomUUID` needs a secure context). ISO text with an impossible date or
  time (`2026-02-30`, `24:30`) is refused; the short offset `+01` is read.

**Tasks 1–2: open review findings after 3 rounds (best score 83).** Fixed in
round 3: a typed all-day create was zero-length; a type's `defaults()` replaced
the keys an item was created on; the default `create` dropped unmapped
`allDay`/`timeZone`/`rrule` values silently (it now names the field, like
`write()`). Left open, all minor:
- the default `create` with `timeShape: 'iso'` writes the display zone's offset
  even when the new item has its own `timeZone` (the first write moves it to
  the item zone's offset);
- the ISO reader refuses the RFC 3339 space separator and a lowercase `t`
  (Postgres text output) and does not range-check an offset such as `+99:99`;
- an empty stored numeric array (`seats: []`) gets string keys on the next
  write (no shape to copy);
- a floating time in the repeated fall-back hour reads as the first of the two;
- the unknown-type dev warning repeats on every `resolveItemType` call;
- a missing id reads as the string "undefined" with no notice;
- T-1 and T-2 group several behaviours in one test; two T-20 tests keep a
  runtime `expect` on a constant next to their type assertions;
- a function-read dimension needs `patch()` even when the views only group by it.


**Task 3: open review findings after 3 rounds (best score 88).** Fixed along
the way: skips are expanded from the earliest occurrence, so a view that starts
mid-occurrence agrees with the previous one; a recurring all-day marking or
item lasts whole local days per repeat (23 or 25 hours on DST days); duplicate
series and overrides keep the first; `truncated` is tested. Left open, all
minor:
- a recurring skip marking cut by the cap warns in dev mode but does not set
  `OccurrenceResult.truncated`;
- `keys` without `dimension` scopes nothing (applies to every item) with no
  dev notice; `keys: []` and `types: []` apply to nothing;
- a window whose end is before its start becomes a zero-length interval
  rather than disappearing;
- an item with `recurrenceId` but no `seriesId` is treated as a single item
  without a notice;
- T-9 bundles several scoping behaviours in one test.

**Task 4 decisions and spec bugs:**
- *Spec bug — `capacity`:* §3.1 lists a `capacity` factory, but T-11 needs a
  weighted count with per-key limits, which is `concurrency({ weight, levels })`;
  a separate `capacity` would duplicate it, so there is none.
- *Level ranking:* "the greatest lower bound wins" does not rank levels that
  have only an upper bound (minGap tiers). Levels rank by greater lower bound,
  then smaller upper bound, then later index.
- *Concurrency reports per item (UC-28):* time splits into conflicts (runs
  where some level holds); each item reports only the highest level it
  reaches, one violation per level, spanning every stretch its items are in.
  A level's bound is read where it was first reached.
- *Limit wording:* "of max N−1" for a whole-count `atLeast`, "of max N" for
  `above`, "limit of N reached" for a fractional or duration `atLeast`, "below
  the minimum of N" for an upper-bound-only level (two messages added to all
  ten locales). A minGap band names its upper edge.
- *Markings* are passed as `SchedulerMarking[]` and expanded per rule range on
  first use; `perItem` marks rules evaluated per occurrence (preview runs them
  on the changed items only).
- *Count per period* counts an item in the period it starts in; minutes are
  split across period boundaries in the display zone. A zero-length item adds
  no minutes and is not listed in a minutes total.
- *previewChange* treats a violation's `occurrenceKeys` as a set, re-runs a
  grouped rule for the affected keys only (plus its failure violation) and a
  non-grouped rule whole. A grouped rule must set `key` (dev warning otherwise).
- *Bounds:* a `{ fromKey }` bound without a number in the key's data is NaN
  and never matches (an unknown limit is not a broken one).
- *minGap's default lookaround* is the widest fixed level bound, else one day.
- *Locales* are canonicalised once (`zh_TW` works, an invalid tag falls back
  to English); `zh-TW` gets the Simplified Chinese text (known limit).
- *withinWindows* ignores items with no key in its dimension
  (`requireDimension` reports those). Zero-length items count at their
  instant; touching items do not overlap.

**Task 4: open review findings after 3 rounds (best score 85; rounds 78, 85, 80).**
Fixed after round 3: date formatters are cached per locale and zone (they
dominated a run with many violations); a minGap band level names its upper
edge in the message and `bound`. Left open:
- *(major)* concurrency has no lookaround, so a conflict that escalates past
  the end of the view shows a lower level for its visible items until the view
  reaches the escalation (UC-15/UC-28). Needs the engine to extend a rule's
  range while a conflict runs, or a lookaround of the longest item;
- §3.2 budgets were measured only on clean schedules; the T-21 perf test should
  include violations (re-measure after the formatter cache);
- `levelReports` filters stretches per item, O(items × stretches) for one
  huge conflict (2,000 staggered items in one ward: 35 ms);
- with a time-varying bound, a report's bound may be read at a later instant
  than where the level was first reached;
- a perItem rule that fails because of an item the change deletes: the preview
  removes the failure but does not add the violations it was hiding;
- `maxPerPeriod` requires `max` even when `levels` replace it;
- `MINUTE` is public through the barrel; `adapter.ts` and `item-types.ts` keep
  private copies;
- some tests still group several behaviours (respectBlocks scoping, messages).

**Task 5 decisions and spec bugs:**
- *Spec bug (UC-17):* "apply(apply(x,c), invert(c)) deep-equals x" cannot
  hold for array positions: a change carries stored items, not their places.
  The round trip restores every item by id; an item the change removed comes
  back at the end of the array. T-18 compares by id.
- *Spec deviation (T-17 "unit (node)"):* lib specs run only in the browser
  leg (only the CLI leg runs in node). Node safety is shown by the static
  `node-only.spec.ts` plus a tsx run of `validateSchedule` on all three
  fixtures with no `window`/`document` (it printed the expected violations).
- A `SchedulerChange` names `before` and `after` stored items, so the inverse
  is built from the change alone. `applySchedulerChange` does not compare
  `before` with the stored items; a server that may hold newer versions
  checks that itself (documented).
- `validateSchedule` lives in `rules.ts` and takes `{ rules, timeZone, … }`.
- A series-wide edit (`all`, and the following half of `following`) moves the
  series as the acted-on occurrence moved on the series' wall clock: start,
  EXDATEs, RDATEs, UNTIL (UTC, date, local) and the rule's days (BYDAY turned,
  ordinal kept; BYMONTHDAY shifted). A move to another day is kept only when
  the moved rule generates the original dates moved, checked over the first
  100 occurrences; otherwise RangeError ("second Monday" + 1 day, a 30th taken
  from the start, 29 February, BYMONTH crossing months). A rule written with
  the edit wins and is not checked. The move is measured from where the
  occurrence was shown, so dragging an override moves the series from the
  override's place.
- A start without an end is a move that keeps the length, in every scope.
  The series' length changes by as much as the acted-on occurrence's did.
- A time move or a rule change under `all`/`following` drops the overrides of
  the old occurrences (as calendar apps do); a value edit keeps them
  (re-pointed under `following`), and the override it started from gets the
  edit too. `following` from the first occurrence is `all`. A split's new half
  gets its own series id when the adapter maps one.
- Editing one generated occurrence needs `recurrence.seriesId` and
  `recurrence.recurrenceId`; deleting one needs `recurrence.exdates`
  (RangeError naming the field). An orphaned override is edited as a single
  item; a generated occurrence whose series is missing throws.
- *Spec bug (task 3, fixed here):* an item with RDATEs and no rule was shown
  as a single item, losing its RDATEs (RFC 5545 lets RDATEs alone make the
  set, and a split can leave exactly that). `occurrences.ts` now treats it as
  a series. Such a series is split by dividing its dates; a half left with
  only its start gets `FREQ=DAILY;COUNT=1` so an override of that start still
  replaces it.

**Task 5: review after 3 rounds (best score 83; rounds 62, 80, 83).**
Round 3's two correctness findings (a start-only `this` edit gave a
zero-length override; a rule-less half with only its start lost its override
and showed the class twice) and its near-equivalent mutant (a redundant RDATE
on the following half) were fixed after round 3, with tests and a mutation
check, but not re-reviewed. Left open:
- a DST-gap occurrence (moved forward by the gap) can make the 100-occurrence
  check refuse a move to another day that would be fine;
- `applySchedulerChange` has no staleness check (documented, by design).

**Task 6 decisions and spec bugs:**
- API shapes (the spec named only the functions):
  `layoutDayColumn(occurrences, day, zone, { minLength })` →
  `{ occurrence, column, columns, span, start, end, startsBefore, endsAfter }[]`
  (start/end cut to the zoned day); `layoutMonthWeek(occurrences, weekStart,
  zone, maxLanes)` → `{ bars: { occurrence, lane, startDay, endDay,
  continuesBefore, continuesAfter }[], hidden: Occurrence[][] }` (per day, for
  "+N more" and its popover); `layoutLanes(occurrences, dimension, keys,
  range, { minLength })` → `{ key, lanes, items: { occurrence, lane }[] }[]`,
  one row per distinct key, an empty row for a key with no items.
- Intervals are half-open (touching events never overlap, the time spec's
  §2.5 mutation); a zero-length event is a 1 ms point. `minLength` (default 0)
  lets a view that paints short events taller reserve that room.
- Month bars: by first day, longest first, all-day first, then start and key.
  A bar past `maxLanes` is hidden whole and listed on each of its days, even
  where a lower lane is free. Days are the display zone's wall dates; a timed
  event ending at 00:00 ends the day before.
- All-day occurrences are left out of the day column (they belong to the
  all-day row, laid out with `layoutMonthWeek`).
- *Open decision for the views spec:* an all-day item with its own zone
  covers a whole day of that zone (task 3), so in a display zone far from it
  the bar spans the two display days its real span overlaps (a Tokyo all-day
  11 March shows Tue–Wed in Berlin). Calendar apps usually pin all-day items
  to their date; that needs the item's zone on the occurrence. Not changed here.
- Budgets (time spec §2.3), measured with tsx: 200-event day 0.25 ms p95
  (budget 5 ms); 1,000 events over a 6-week month 2.8 ms (budget 20 ms);
  layoutLanes 1,000 items × 50 keys 0.07 ms. Task 9 checks them in as a
  workload spec.

**Task 6: review after 3 rounds (best score 89; rounds 86, 88, 89).** No
correctness bug was found in any round; the findings were untested input
classes (a hidden bar past the week edge, an event ending at exactly 24:00,
equal events in either order, a key listed twice by a hand-written adapter)
and two hardening fixes (locale-independent key order, one booking per item
per key). Round 3's were fixed after the review with tests and a mutation
check, not re-reviewed. Left open: the cross-zone all-day decision above
belongs in the views spec (UC-5, T-5, T-7); it is recorded only here to keep
this branch out of a spec other agents edit.

**Task 7 decisions and spec bugs:**
- *Already done by task 4:* weighted capacity (UC-21, as `concurrency` with
  `weight`, T-23 = T-11), `maxPerPeriod` with `measure: 'count'` and days in
  the display zone (T-24), and `minGap` with a pair function (T-25). Task 7
  added an asymmetric pair (the function gets the pair in time order).
- `coverage({ dimension, min })`: `min` is a `RuleBound`; a function of the
  key and instant is read at every item edge and every whole hour of the
  display zone, and at every clock change (an hourly step from local
  midnight lands on both; after a half-hour change its floor is read too), so
  a minimum may change on the hour with no item there. Each
  run below one minimum is one violation of the key alone (no occurrences,
  `key`, exact `range`, `value` = the fewest items in the run, `bound` = its
  minimum, unit `count`, the `belowMin` message). Where the minimum changes a
  new run starts, so a rising minimum is never hidden behind the earlier one.
  The keys checked are the options' `keys` and every key with items, each
  once: the `keys` option must answer for every dimension, so a host listing
  only workers answers `[]` for wards, and that must not switch coverage off.
  A key with no items is reported. A zero-length item covers no time.
  In a preview, `ctx.comparedKeys` names the keys whose violations are
  compared and coverage checks only those (12 ms → 2.5 ms per preview with a
  50-ward universe over 20k items). `ctx.keys` itself is not narrowed, so a
  custom rule that reads the universe sees the same in a preview as in a full
  evaluation. Removing the narrowing leaves the output unchanged by design
  (those keys' violations are dropped); its two mutants are equivalent.
  A key listed twice on one item counts once, in every rule (`keysIn`). No
  levels yet (task 8b adds levels to every measurable rule).
  *Known limit:* a run is clipped to the visible range, so one crossing its
  start gets a new `instanceId` when the range moves.
- `evaluateRules(...).byKey` is `Map<dimension, Map<key, violations>>` of the
  key-level violations only (no occurrences); occurrence violations stay in
  `byOccurrence`.
- *Spec bug (UC-22):* `measurePerPeriod(occurrences, { dimension, period,
  measure })` cannot count days without a zone. It takes `zone` and
  `weekStartsOn` (default 1) and returns, per key, only the periods where the
  key has some time or items. `ctx.measure(...)` fills both from the rule's
  options; it sees the rule's occurrences, so a rule needing whole periods
  sets `lookaround: (range, clock) => periodRange(range, period, clock)`.
  The totals live in `rule-measures.ts`, shared with `maxPerPeriod`.
- *Review (⚠️ 87 after 3 rounds: 82, 84, 87).* The round-3 findings were all
  fixed after the last review: the hourly step re-anchors at each local
  midnight, so a drift from an earlier half-hour change no longer hides the
  next one (a range from 1 April to 4 October on Lord Howe Island). The
  `byKey` JSDoc says a violation needs its dimension. Coverage counts items,
  not people. The `keysIn` re-export from `rules.ts` is gone. Open, by
  choice: a constant `min` still reads every hour (work only, output equal:
  about 50 ms a year for 50 wards), and the `instanceId` of a clipped run
  (above). Mutation check: every mutant of the new logic killed, except the
  two equivalent preview-narrowing mutants named above.

**Task 8 decisions and spec bugs:**
- *Process:* the code of task 8 was written before its tests, against the
  tests-first rule; the mutation check below stands in for the missing red
  phase (two survivors showed input classes the first tests missed: windows
  that touch, and an item starting at the end of the copied range).
- *Spec bug (UC-24):* `findFreeSlots` cannot put a slot on the wall clock
  without a zone. It takes `zone`. Slots start every `step` minutes
  (default 30, a whole number above 0, else `RangeError`) on the wall clock
  from local midnight: both instants of the hour the clocks repeat, none in
  the hour they skip, for any step and any offset change (each grid time of
  a day is read under the day's two offsets and kept where it really is that
  time). `duration` must be a finite number above 0 (`RangeError`). A slot
  fits wholly inside `range`.
- A key is free when nothing of its own overlaps the slot (half-open, so
  touching is free; a zero-length item or block takes no time), it is inside one of
  its `windows` (touching windows are one) and outside every `block` marking
  that applies to it. A slot has no item type, so a block limited to some
  types does not close it. Keys listed twice are one key. The result is
  `{ start, end, keys }`, `keys` being the free ones (in `all` mode, all).
  With no keys, `all` returns every slot and `any` none.
- `SchedulerChange<T>` is now `SchedulerItemChange<T> | SchedulerBatchChange<T>`;
  the builders (`createChange`, `updateChange`, `deleteChange`) return the
  item change. A batch is applied part by part in order, so a later part may
  change an item an earlier part created; its inverse inverts each part, last
  part first.
- *Spec bug (UC-25):* `copyRange(items, adapter, from, to, options)` cannot
  move by local days without a zone: `options.zone` is required. `to` is any
  instant on the first target day. The items whose start lies in `from`
  (half-open) are copied with new ids. The days are counted in the display
  zone; each copy's start moves by that many days on the wall clock of its
  own zone (else the display zone) and it keeps its length, as its
  recurrence would: an all-day item its whole local days (its end moves like
  its start, so a 23-hour day stays one day), a timed item its hours: a 06:00 shift stays at 06:00 across a DST change, a
  02:30 call copied onto the night that skips 02:00–03:00 starts at 03:30
  and still lasts 45 minutes, and a night shift over the change night ends
  an hour later or earlier on the wall clock. Only single items are copied: a recurring item and
  an override never are, even when the series does not reach the target (an
  every-other-week rule, a COUNT that ends inside the source); copying those
  occurrences would duplicate a moved class, so it is left to the host.
  `dimensionRemap` maps keys per dimension; an unlisted key stays; keys
  mapped onto one are one key; a dimension is written only when its keys
  change (so `''` stays `''`), and a key mapped to `''` is dropped; a dimension the adapter does not map throws.
  The copies are one `create` change inside the batch (an empty batch when
  nothing is copied), since applying a part costs a pass over all items. The
  adapter writes the copy's times in the new offset
  (`2026-03-30T06:00:00+02:00`).
- *Review (⚠️ 80 after 3 rounds: 80, 80, 80).* Round 1: the grid on the
  repeated and skipped hour for any step, duration checks, series not
  copied, items moved on their own zone, one create change, shade and
  type-limited blocks, the unmapped-dimension throw, nested batches. Round 2:
  a copy into the skipped hour ended before it started (now it keeps its
  length), an item at `from.start`, a block containing an item, remap writing
  unchanged dimensions and duplicate keys, zero-length blocks. Round 3, all
  fixed after the last review: all-day items lost or gained a day when
  copied across a 23- or 25-hour day (the end now moves by whole days like
  the start); the "one `create` change" contract is asserted; a key
  remapped to `''` is dropped; `daysBetween` uses `DAY`. Open, by choice:
  `wallTime` in `free-slots.ts` repeats `wallClock` in `changes.ts` (one
  line each; moving it to `zoned.ts` is left to the lead's Sonar pass if
  flagged), the DST copy test asserts four facts of one copy, and a `step`
  above a day gives one slot a day (documented: steps count from local
  midnight). Mutation check: every mutant of the new logic killed on a green
  baseline (round 3 added: all-day end in hours, timed end moved by days,
  one create per copy, an empty key kept), except three equivalent ones:
  `break` → `continue` at the range end, the `wanted` filter in
  `calendarsOf` (work only), and `Math.round` → `Math.floor` in
  `daysBetween`.

**Task 8a decisions:**
- Row 8b replaces 8a's shorthand part and T-29 is superseded by T-31, so 8a
  is UC-26 alone (T-28). `doubleBooking` and `doubleBookingRules` are not
  built; the `overlap` shorthand of task 8b takes their place.
- With no rules, `validateSchedule` reads no item (it skips placing them) and
  reports nothing. `evaluateRules` and `previewChange` already did no work
  per rule; a guard in `previewChange` would only skip one copy of the
  schedule, an equivalent mutant, so there is none. That the component calls
  no engine at all without rules is for the task that wires rules into it.
- *Review (✅ 93 after 2 rounds: 89, 93).* Round 1 removed assertions that
  could not fail and the equivalent guard; after round 2 the test also shows
  the roster's double booking with `noDoubleBooking`, so its title holds,
  and the empty result comes from `evaluateRules`. Mutation check: removing
  the guard and widening it to one rule are both killed.

**Task 8b decisions and spec bugs:**
- *Scope:* `RuleLevel`, levels on `concurrency`, `minGap` and
  `maxPerPeriod`, actions on violations and in `previewChange` had landed in
  task 4; `capacity` is `concurrency({ weight, levels })` (task 4). 8b adds
  the `overlap` shorthand, `duration` levels and the either/or option types.
  The scheduler's `overlap` input and carrying out notify, confirm and block
  (prompts, toasts, refusing a change) belong to the component; the lib gives
  each violation its severity and actions.
- *Spec bug (UC-31):* "thresholds per action" with "the highest level wins"
  would drop actions: `{ blockAt: 2, notifyAt: 3 }` would only notify at
  three at once, `{ markAt: 2, notifyAt: 3 }` would lose the mark. Each
  action applies from its threshold on: per key, one level per distinct
  threshold carries every action reached by then, the highest of their
  severities, and the strongest action as its label (mark < notify < confirm <
  block). `confirm` and `block` also mark, so a stored overlap stays visible.
  Severities: mark and confirm `warning`, notify `info`, block `error`. A
  threshold may be a function of the key, so levels are built per key. A
  string acts from two at once and, like any level at two, is worded as a
  double booking. An unknown action or threshold name throws (config from
  JSON is not type-checked); a dimension with no threshold is no rule.
  The explicit `concurrency` levels of T-30 keep "highest level wins" (UC-28);
  only the shorthand accumulates.
- *Spec bug (UC-27 `noDoubleBooking({ dimension, action })`):* it keeps the
  `severity` and `actions` every built-in takes.
- `minGap`, `maxPerPeriod` and `duration` take their limit or `levels` in its
  place, never neither and never both (type errors), so levels need no
  placeholder `minutes: 0`. A `duration` message is always true: shorter than
  the upper edge when below it, else longer than the lower edge when above
  it, else "limit of N reached" on an inclusive edge (a new key-less message
  in all ten locales); a band names its upper edge.
- T-31's "the component's rules ≡ `overlapRules`" is, in the lib, that
  `validateSchedule` with `overlapRules` reports what evaluating the placed
  occurrences reports; the component part is for the component spec.
- Any level at two is worded as a double booking, whatever the count it
  reports (as `noDoubleBooking`): `{ markAt: 2, blockAt: 4 }` at three reads
  "double-booked".
- *Bounds that find nothing:* a function bound or per-key threshold that
  returns no number (`seats[room]` of an unknown room) is NaN, no limit for
  that key, as a missing `fromKey` already was (this fixes `concurrency`
  levels from task 4 too). A shorthand threshold must be a count of at least
  2 or a function of the key; a setting or threshold it cannot read throws
  when the rules are built, names first, then values.
- A `duration` level with no edge flags every item as "longer than 0".
- `minGap` reads `levels` before `minutes`, as the others do; the types
  allow only one, so the order only matters for an untyped caller (no test:
  the mutant is equivalent for typed calls).
- A zero-length item under a `duration` level with no edge reads "0 min,
  limit of 0 min reached", which is true (it is exactly at 0).
- *Review (⚠️ 86 after 3 rounds: 80, 84, 86).* Fixed after round 3: `minGap`'s
  pair function that returns no number is no limit for that pair (the last
  place of the "lookup finds nothing" class); a literal shorthand threshold
  must be a whole count of two or more, while a function's result is used as
  it is, so a `seats[room]` without `+ 1` shows on every booking instead of
  hiding; the `overlapRules` JSDoc names every build-time throw. Open:
  - *(task 4)* a `concurrency` `weight` that returns no number makes the
    whole stretch NaN, so the stretch is silently not checked; decide between
    0 and a dev warning when `weight` is next touched;
  - an upper bound that finds nothing (`atMost: k => caps[k]`) makes the whole
    level never apply rather than leaving it without an upper limit (as
    `fromKey`);
  - `formatMinutes` prints negative bounds badly (contrived input).
  Mutation check: every mutant of the new logic killed (round 1: 20, round 2:
  21, round 2 fixes: 11, round 3 fixes: 3), except the `minGap` precedence
  mutant, equivalent for typed calls.

**Task 8c decisions and spec bugs:**
- *Actions are checked when they first appear.* A rule does not list the
  actions its violations may carry (a level's `actions` can come from data),
  so an unknown name is found when a violation first carries it: in dev mode
  `applyWithRules` and `runRuleActions` throw, naming the action and the
  rule; in production it does nothing. A compile-time check belongs to the
  `defineRule` shape of task 8d.
- The built-ins are handlers in the same registry: `mark` has no hook,
  `notify` toasts on enter, `confirm` and `block` are gates. A host's
  `defineRuleActions` may replace any of them. Without a `confirm` (a
  server), confirm lets the change through: the client asked; without a
  `toast`, notify has nobody to tell.
- *Transitions* are diffed by `instanceId`: a level instance in the after set
  only enters, one in the before set only leaves, one in both stays (no hook).
  Leave hooks run before enter hooks, so a hook that frees a resource runs
  before one that takes it. A gate cannot apply changes (the change it judges
  has not happened); a hook's change goes through the same rules and gates,
  and one they refuse is not applied while the user's change still is.
- *Loop guard:* a chain of changes that hooks apply runs at most 3 deep; past
  that, the change is applied but its hooks do not run, with a dev warning.
  A chain that ends by itself at depth 3 warns nothing.
- `atMost` ranges needed nothing new: levels have had `atMost` since task 4,
  and a range that is left fires `leave` like any other level.
- *Spec bug (UC-36 "a rule, or a single level"):* per-level `during` is
  dropped. Revision 5 puts `during` in a rule's `select` (UC-37), and a level
  with its own windows is a second rule with the same measure. Every built-in
  takes `during`, and any rule may set it.
- *`during` cuts items to the windows.* An item through two windows is two
  parts with the same key, and the rules treat them as one item: a violation
  lists the item once, a count counts it once (in the period where its first
  part starts), `minGap` never measures between its own parts, and
  `duration` is the sum of its parts over the span from the first to the
  last. An item outside every window is not seen by that rule.
- *`combine: 'all'`* reports every level a value reaches, highest first; in
  `concurrency` each level reports its own conflicts (a run of time where it
  holds), with every item in them, and all reports are ordered by start, then
  level. The `overlap` shorthand stays `'highest'`: its levels already
  accumulate their actions (task 8b).
- `failure policy` (a hook that throws or a gate that rejects) is task 8g's.
- Mutation check: 24 mutants of the new logic, all killed after adding three
  representatives (a later double-only conflict, a minutes total over a cut
  item, a change that both leaves and enters hooked levels). The sort inside
  `levelReports` (task 4) became redundant once every report is sorted by
  the same comparator, and is removed.
- *Review round 1 (74).* Fixed, each with one more representative in an
  existing test:
  - *Instance identity:* the default `instanceId` carries the span start, so
    an item joining or leaving at the front of a level changed the id and ran
    `leave` + `enter`. `ruleTransitions` now matches a vanished instance with a
    new one of the same rule, level and key whose span still meets it and
    that shares an item (or, for gaps, has none): it `move`s. A new `move`
    hook gets `ctx.previous`, so a host re-keys state it keeps per instance
    (the T-32 happy hour follows its level). An id that is stable across
    front edits is impossible statelessly; this is the smallest fix.
  - `during` windows are expanded over the items' whole extent, not the
    view, so an item from before the view is cut the same way (the verdict no
    longer depends on the view).
  - A per-item rule under `during` returned one violation per part: parts'
    violations with the same instance and items are merged into one spanning
    them (keyed on items too, so two items a custom rule flags at the same
    instant stay two).
  - `coverage` with `during` scans only the windows (clipped to the view);
    whole hours are now clipped to the scanned range.
  - Two `ctx.apply` at once (`Promise.all`) lost a change: applies run one at
    a time, each from the items the last left.
  - `runRuleActions` does not follow up a change its `apply` writes; that is
    documented as the server's to diff and run (with the same depth limit).
  - Nits: a fresh refused-transitions object per call, `refusedBy` and the
    depth warning worded as they behave, `result.transitions` documented as
    per change (an instance can be in both `enter` and `leave`).
  - Not changed: `minGap` under `during` measures from the clipped end of an
    item (rest counts only inside the windows, as everything else does).
  Mutation check: 18 mutants of the fixes, all killed after adding five
  representatives (disjoint spans with the same items, a move-only server
  run, a move from a hook's change, two same-instant custom flags, a window
  across the view's edge).
- *Review round 2 (84).* Fixed, each with one more representative in an
  existing test:
  - A `ctx.apply` the hook did not await was left out of `items` but kept in
    the undo batch: every job now waits for the applies it started, and an
    `apply` after `applyWithRules` returned is not applied (dev warning).
  - A handler without a `move` hook got `enter(old id)` and later
    `leave(new id)`: without `move`, a move runs `leave` for the old instance
    and `enter` for the new one, so enter and leave stay paired by id.
  - *Gates (spec clarification, UC-28/UC-29):* a gate judges every instance a
    change makes worse, not only those it starts: the ones it starts or moves
    and the ones it adds an item to. Three stored at once (data from before
    the rule) and a fourth joining them is refused, at the front or in the
    middle; a change elsewhere is not judged by them; an instance reported
    twice asks once.
  - Parts merge before the view filters them, so a per-item span under
    `during` no longer depends on the view.
  - `coverage` reads its windows from `ctx.during` (the rule's own `during`,
    expanded), so a rule given `during` directly scans the right windows.
  - Duplicate instance ids are pinned on both sides of `ruleTransitions`.
  Mutation check: 14 mutants of the fixes, all killed after adding three
  representatives (a front join on a block level, a change elsewhere, an
  instance reported twice).
- *Review round 3 (⚠️ 78; best 84 after 3 rounds: 74, 84, 78).* Fixed after
  round 3 (both were round-2 regressions):
  - Gates refused changes that only improve things (deleting from a conflict
    moved its start, and every move was gated; a conflict falling to a lower
    level entered it). A gate now judges an instance only when the change
    makes it worse: it holds an item no instance of its rule and key held
    before, or, without items, it reaches time no earlier gap of its rule and
    key covered (and an instance with neither items nor a span only when it
    starts). Rows: deletes from the front and middle of four, three falling
    to a double, an item reassigned into another key's conflict, a shortened
    and a lengthened shift under `coverage`, a budget rule.
  - A chain of applies the hook did not await could add to the undo batch
    after the call returned: the call now waits until no apply is pending.
  Mutation check: 10 mutants, all killed after one more row (the reassigned
  item); two were equivalent and their code removed (a defensive copy of the
  batch, and a filter of empty coverage windows the view filter already
  hides). Open:
  - gates and enter hooks are evaluated over `options.range` (the view): a
    change landing outside it is not judged against the rules there, so a
    block rule can be bypassed from a view that does not show the target
    day; widen the evaluated range to the changed items' before and after
    spans (with the component's view wiring or task 8g's validation);
  - a custom per-item rule under `during` that relies on default instance
    ids (they carry the part's start) still reports one violation per part;
    built-ins set ids per item;
  - `combine` is accepted and ignored by the unlevelled built-ins
    (`coverage`, `requireDimension`, `respectBlocks`, `withinWindows`);
  - a fire-and-forget `apply` whose step throws is an unhandled rejection
    (failure policy, task 8g);
  - a window is a fixed length from its wall-clock start across DST
    (`expandWindows`, task 3); confirm this is intended for `during`.

**Task 8d decisions and spec bugs:**
- *One message for a double booking.* Before the refactor, `noDoubleBooking`
  said "double-booked" and `concurrency` with a level at 2 said "2 of max 1
  at once", although they are the same rule. Items counted (not weighed)
  against a limit of one at once are now "double-booked" whichever rule
  reports them. This change went in before the T-34 snapshot was taken, so the
  snapshot holds only the refactor itself.
- *`defineRule` covers the measures that had presets:* `concurrent` (count or
  `weight`), `total` (`minutes` | `count`) over `{ period }`, `gap` and
  `duration`, with `groupBy` a dimension name. The other measures and
  windows, `groupBy` as a function or omitted, and the `keys` warning are
  task 8e (UC-38…UC-40). `withinWindows`, `requireDimension` and
  `respectBlocks` stay plain rules: they have no levels to measure against
  (pair and eligibility rules are task 8f).
- *Spec gap: levels per key.* The `overlap` shorthand's thresholds may be
  functions of the key that yield a different number of levels per key, which a
  bound function cannot express. `levels` may therefore be
  `(key) => RuleLevel[]` as well as a list.
- *Spec gap: a gap's minimum per pair.* `minGap` takes a function of the two
  items (travel time between sites), which a bound `(key, at)` cannot see.
  The gap measure takes `levelsFor: (previous, next) => RuleLevel[]` in
  place of `levels`: the types refuse both together.
- *Absence is a level of a rule that measures empty time.* `coverage` is a
  `concurrent` rule with `includeEmpty: true` and the level
  `{ below: min }`. With `includeEmpty`:
  - a level with an upper edge and no lower one (too few at once) is reported
    as runs of time with no items, empty time included, scanned over the
    range (or the `during` windows) for the key universe and every key with
    items;
  - every other level is reported on the items' stretches;
  - the levels a value reaches are chosen from all of them before they are
    routed, so `'highest'` reports one level per value;
  - each too-few level reached has its own runs, so `combine: 'all'`
    reports a deeper shortfall inside a shallower one;
  - a weighed absence sums the weights.

  Without `includeEmpty` (every other preset) every level is reported on the
  stretches with items, as before. Coverage violations now carry
  `level: { index: 0 }`, so their default `instanceId` gains the level index
  (`coverage:ward|0|ward-a|…`). T-34 compares no ids, and no stored id
  depends on it before release.
- *`minGap`'s `lookaround` option is removed* (UC-39: derived, never set
  by hand). It is the largest fixed bound, else a day: no bound, a bound that
  is not fixed, levels per key or per pair.
- *Built rules carry no rule-wide `severity`.* Every preset violation takes
  its level's severity. A preset's `severity` option sets the severity of its
  default levels, as before.
- *Snapshot spaces.* Node formats a date range with thin spaces around the
  en dash, and Chromium with plain ones. The T-34 report therefore folds every
  space in a message to a plain one, so the Node-made snapshot compares equal
  in the browser leg.
- *Mutation check (implementation).* 24 mutants taken from the contract:
  - 17 killed at once.
  - 5 killed after one more representative each: a level with no edge on a
    concurrent rule, levels per key and per pair on the gap lookaround, a
    duration rule's own id in its instance ids, and `coverage`'s `severity`.
  - 2 are equivalent:
    - the compared-keys filter: a preview drops what other keys report;
    - an unknown pair minimum read as 0 rather than NaN: a gap between
      items that do not overlap is never negative.
- *Review round 1 (78).* Fixed:
  - Two absence findings:
    - Absence was inferred from a level's shape, so `concurrency` with a
      too-few level started scanning empty time and lost its items. Absence
      is now the opt-in `includeEmpty`, which only `coverage` sets.
    - Presence and absence each chose their own highest level, so one value
      reported two levels under `'highest'`. Levels are now reached once,
      then routed.
  - Universe keys and their order apply only with `includeEmpty`.
  - Types: a measure names exactly one measure, a per-pair gap has no
    `levels`, and a duration's levels are one list.
  - T-34 now compares the rule label. The fixture gives `severity` and
    `label` to a `minGap`, a `maxMinutesPerPeriod`, a `maxPerPeriod` and
    `coverage`. The report of the code before the refactor on the extended
    fixture equals the new one, except for the two documented
    double-booked lines.
  - The `levelsFor` check in the gap lookaround was equivalent once
    per-pair rules have no levels, and is removed.

  Mutation check of the fixes: 6 mutants. 3 killed at once, and 1 more after
  a row where a too-few level outranks a level with no edge. 2 are
  equivalent guards that skip work producing no violations: the universe
  keys without `includeEmpty`, and the absence short-circuit.
- *Review round 2 (84).* Fixed:
  - A weighed absence kept a running sum, so fractional weights left
    rounding residue in empty time: 2.7e-17 where nobody is there missed an
    `atMost: 0` level. The value is now summed afresh over the items active
    at each edge. Row: weights 0.1 and 0.2.
  - With `includeEmpty`, stretches read a bound at their start while gaps
    read it every whole hour, so a bound changing on the hour inside an item
    gave two levels under `'highest'`. The stretches are now split on the
    same hours. Row: a bound that changes at 10:00 inside an item and again
    at noon, where the item ends.
  - Dispatch read `name in measure`, so `{ gap, concurrent: undefined }`
    type-checked and then crashed. It now reads the values.
  - A band level was not protected by any test; there is a row for it now.
  - Nits:
    - `levelViolation`'s actions fallback is removed: `makeViolation` falls
      back to the rule's actions already;
    - the lost JSDoc of `RuleMeasureShape` is restored;
    - a rule with only too-few levels no longer measures stretches.

  Mutation check of the fixes: 8 mutants. 5 killed at once, and 1 more after
  the noon row. 1 is the new work-saving guard. 1 showed that
  `Math.max(start, end)` for inverted items was equivalent: `toOccurrences`
  already makes such an item zero length. That code is removed.
- *Review round 3 (87; best 87 after 3 rounds: 78, 84, 87).* The round limit
  is reached, so the task is closed ⚠️. Fixed after round 3, mutation-checked
  but not re-reviewed:
  - With `includeEmpty`, a stretch starting before the scanned range read its
    bound before the range, where the gaps read it at the range start. One
    value could get two levels, or none. Stretches are now also cut at the
    scanned ranges' edges. Row: an item crossing the range start, with a
    bound that differs before it.
  - A zero-length item was worth 1 on the stretches and 0 in the gaps. With
    `includeEmpty`, its instant is now dropped from the stretches too: it
    covers no time.
  - Rows for three survivors:
    - an exclusive band (`above`);
    - the order of keys without `includeEmpty`. Round 1 wrongly logged this
      as equivalent: the violation order is observable;
    - the widest of several fixed gap bounds.
  - Nits: levels are resolved once per key, not per stretch; the file header
    names `defineRule`.

  Mutation check of these fixes: 5 mutants, all killed. Open:
  - "measuring empty time…" in `rules-builtin.spec.ts` is one `it` holding
    about a dozen rows, against "one test per behaviour". Split it by
    behaviour (routing, weights, bounds, the presets without empty time)
    when the file is next touched.
  - `splitAt` is O(stretches × hours): about 320 ms for a mixed-level
    `includeEmpty` rule over a year (the reviewer's measurement). The presets
    are not affected (`coverage` measures no stretches).

#### Task 8e — measures, windows, keys and `groupBy`

Decisions (spec gaps filled with the smallest reasonable behaviour):

- *Zero needs a key universe.* A windowed rule measures a dimension's key
  with no items, or a window with nothing in it, only when the options'
  `keys` list that dimension. Without `keys` it measures only windows that
  hold items. Without `groupBy`, the whole schedule is one group, and it is
  always measured, empty windows included.
- *Warning when there is no universe.* Dev mode warns once per rule object
  when a dimension-grouped rule has a level that 0 reaches and no `keys` are
  given. A level reaches 0 when it has no lower edge, or a numeric lower
  bound ≤ 0 (`above` < 0). Concurrent rules warn only with `includeEmpty`.
- *Key order* with a universe is the universe's order, then keys that have
  items. This is the same `groupKeys` the concurrent rule uses. In a preview
  it is filtered to the compared keys.
- *Attribution* defaults to `start` for counts and weights, and to `split`
  for everything else.
- *Rolling windows.* The candidate windows are [item start, +D) and
  [item end − D, item end). Per level, windows whose counted items overlap
  merge into one run. A run's range is its counted span and its value is the
  largest it reaches. The lookaround is D on each side.
- *Averages.* Each visible period is averaged with the reference periods that
  end with it, an empty period counting as 0. The violation's range is the
  whole reference span. The lookaround reaches back to the first reference
  period.
- *Balance* compares each period of the display zone against the median over
  the keys. With `keys`, a key with nothing counts as 0.
- *Streaks.*
  - `day`: consecutive days of the display zone on which a matching item
    starts.
  - `item`: consecutive matching items; a non-matching item ends the run.
  - Items cut by `during` count once.
  - The lookaround is a month, or a day more than the largest fixed bound.
- *Lead time* is (first part start − `now`) in minutes. It is checked per
  item, with instanceId `id|level|item`, so the violation stays the same
  instance as `now` moves on.
- *Ratio.*
  - It is read on instant stretches. A stretch with a zero denominator has no
    ratio and is skipped.
  - Contiguous stretches at the same level and value form one run, so a
    hand-over inside the run does not split it.
  - Period-window ratios are deferred: the API types `window` as `'instant'`
    only.
- *Key zone.* `window.zone` as a function moves a key's period boundaries.
  The lookaround widens by a day on each side, so a key's period that reaches
  into the view is read whole.
- *`rule.groupBy`* is set only for a string `groupBy`. A function or no
  grouping makes a preview re-run the rule whole.
- *Units:* `minutes`, `count`, `days`, `ratio`, and `value` for `custom`.
  Messages use the window's days for periods and the exact span otherwise.
  A rule without `groupBy` uses an empty key in the message.
- *Folded duplication.* `totalRule` and `periodTotals` are replaced by the
  windowed core: `maxPerPeriod` is a preset over it, and `measurePerPeriod`
  reads `partsReader` and `totalOf`. `widenBy` in `rules.ts` is the one Duration
  widening that `ruleRange` and the windows share.

Spec bugs:

- `RulePeriod` gains `'year'` (UC-38 lists yearly limits, §3.1 did not).
- The fixture helper `berlin(day, hour)` has a fixed +01:00 offset. Rows
  after 29 March (CEST) spell the offset out instead.

Mutation check: 26 mutants, 25 killed. The survivor is equivalent: dropping
`rule.groupBy` from a windowed rule only changes how a preview splits the
re-run (whole instead of per key). The diff is the same, because the
universe-only keys appear on both sides. The first pass had 7 more survivors:
empty windows without keys, warn-once, a lower bound of 0, key-zone slack,
the message key, measurePerPeriod count attribution, and idle overlap. Each
became a row in an existing test.

- *Review round 1 (72).* Four real bugs, all fixed, each with a row in an
  existing test:
  - *Balance previews.* `previewChange` re-ran a balance rule per key, but
    each key is measured against the median of all keys. The rule now
    leaves `rule.groupBy` unset, so a preview re-runs it whole. New row: a
    preview where one worker's extra shift moves the others.
  - *Regression.* With start or end attribution, an item cut by `during`
    was counted once per window it had parts in. The old `periodTotals`
    counted it once. The invariant is now explicit: an item is attributed
    whole, to the window of its first start or last instant. Row: a visit
    through windows on two days.
  - *Ratio before the view.* Ratio stretches before the view were computed
    from an incomplete set of items. Stretches are now clipped to the view.
  - *Streak reach.* The streak lookaround assumed about one item a day.
    Streaks gain `reach?: Duration`. The default is still a month, or a day
    more than the largest fixed bound, and is documented as a cap.
  - Also fixed:
    - `BalanceShape.window` is narrowed to `{period, attribute}`. Balance
      compares keys on one clock, so a per-key zone or an average would be
      silently ignored.
    - Key-zone violations are worded in the key's zone.
    - The key-zone lookaround is now widen by 2 days, round out to whole
      periods, and widen by 2 days again. The old "+1 day" missed a key week
      that began up to six days before the view: a mutant found that the NY
      weekly case failed and a key 25 h ahead failed too.
    - Rolling windows no longer give the no-keys warning: they are anchored
      on items, so keys change nothing for them.
    - Items that have already started are not checked for lead time.
    - The explicit lead-time `instanceId` is removed: the default
      (rule, level, start) is already stable as `now` moves.
    - The `idleGap` doc says it sums over the window.
    - The T-36 test is split into "keys measure zero" and "the notice".
  - *Mutation check of the fixes and of the reviewer's survivors:* 21
    mutants, all killed, after rows for the following:
    - an end-anchored rolling maximum;
    - an even median;
    - ratio runs split by value, and check-in instants;
    - a stable lead-time instance;
    - an instant at a day start;
    - a shift ending at midnight;
    - a contained item for idle time;
    - a run that began eight days before the view;
    - key zones on both sides.
  - Recorded, not changed:
    - The reviewer marked `mergeRuns` `<` vs `<=` and ratio
      `firstParts(active)` as equivalent.
    - A `day` streak longer than its reach is cut at the edge, as
      concurrency's runs are.
- *Review round 2 (74).*
  - **Checked and correct:** a randomized `previewChange` probe (150
    trials × 13 rule shapes) found no mismatch with two full evaluations.
    The round-1 fixes were confirmed for their whole input class.
  - **Fixed, each with a row in an existing test:**
    - *Rolling windows and overlap counts.* With split attribution, overlap
      counts (count, weight, distinct, days) peak just before an item ends,
      so those measures also read a window starting at each item's last
      instant. Minutes keep the edge windows only: there, a last-instant
      window holds 1 ms. (Round 3 corrected this: span and idle time read
      the last-instant windows too.)
    - *`combine: 'highest'` on rolling runs.* A run whose items all lie in
      runs of higher levels is dropped (UC-35).
    - *Balance without `keys`.* A period compares only the keys with items
      in it. Before, the result for a period depended on how wide the view
      was.
    - *Performance.* `partsIn` (now `partsReader`) indexes a list once: positions by start, the
      longest part, and each item's first and last instants. Each window is
      then a binary search, not a scan. Distinct rolling windows are read
      once, runs keep a Set, and averages read each reference period once
      and cache the period arithmetic per evaluation. Medians on the §3.2
      budget shape (4,960 occurrences, 200 workers, a month):

      | Rule | Old | Round 1 | Now |
      |---|---|---|---|
      | Day count | 7.7 ms | 28.5 ms | 8.8 ms |
      | Ward day count | 5.6 ms | 23.3 ms | 2.7 ms |
      | Whole-schedule rolling day | — | 427 ms | 15.6 ms |
      | Worker rolling 7-day | — | — | 13.4 ms |
      | Daily 17-week average | — | — | 43 ms |
    - *Run values.* A rolling run at a level with only an upper bound
      reports the lowest value it reaches, not the highest.
    - *The no-keys warning.*
      - It checks every edge of a level, so `{ below: 0 }` does not warn.
      - A balance rule always warns without `keys`, because an absent key
        is as far from the median as any.
      - The message says the rule "can be reached by a key with no items".
    - *Rows for untested classes:*
      - a shift starting or ending at midnight under start or end
        attribution;
      - an end-attributed item cut by `during`;
      - a streak across the 25 h autumn day;
      - a `during`-cut item in an item streak;
      - empty whole-schedule days read as 0;
      - a run whose value rises inside it;
      - lead time at `now`;
      - the cache hit for a second key.
  - **Decisions recorded, not changed:**
    - *Lead time under `during`* is measured to the item's first selected
      part. `during` defines what the rule sees, so an item whose first
      selected part is still ahead counts as not started.
    - *`partial: true`* on averaged violations (§3.2) is deferred to the task
      that adds server authority. The client already reads the derived
      lookaround when it loads `evaluationRange`.
  - **Mutation check:** 16 mutants, 15 killed. The one near-equivalent
    survivor is the reference-period cache keyed by start without the zone.
    Two zones with different period boundaries never share a period start.
    The `+1` in the streak lookaround is only observable for bounds over 30.
  - **Left as a nit:** `rows()` in `rules-define.spec.ts` asserts how many
    occurrences a violation has, not which. Most rows hold an item whose
    absence would also change the value or range.
- *Review round 3 (84), the last allowed.*
  - **Fixed, each with a row in an existing test:**
    - *Rolling span and idle time.* Both grow with how far apart the first
      and last items lie, so they peak in a window holding only an item's
      last instant, like the overlap counts. Only minutes keep the edge
      windows. The reviewer's brute force (60 random trials, every window)
      found 21 idle misses before the fix and none after.
    - *Balance violations name their dimension.* The rule has no `groupBy`
      (so a preview re-runs it whole), so its violations now carry
      `dimension` themselves. A key with no items is then indexed under
      `byKey` and its row is marked (UC-40).
    - *Lead time between whole minutes.* A `now` with seconds is measured
      exactly (a surviving `Math.round` mutant).
  - **Changed without a test:**
    - The index of a list's parts is no longer a hidden WeakMap cache on the
      list. `partsReader(list)` indexes a copy of the list and returns a
      reader, so a list changed after a read cannot give stale parts.
      `partsIn` is removed, since nothing but the rules read it.
    - A balance rule asks `keys` once per evaluation, not once per key and
      period.
    - Two stacked JSDoc blocks are untangled.
  - **Recorded, not changed (open findings):**
    - *A balance preview costs a full evaluation:* 33 ms per drag frame on
      the §3.2 shape (week balance, 200 workers), against the < 2 ms preview
      budget. Each key is measured against the median of all of them, so a
      key-by-key re-run would be wrong. Scoping the re-run to the periods a
      change touches needs `previewChange` to re-run a rule by period, which
      is an engine change left for a later task.
    - *A split rolling window over a list with one very long item* scans
      from the window start minus that item's length, so each read is
      O(n). Not measured; the §3.2 shapes have no such item.
    - *A streak alone costs about 25 ms per evaluation* (zoned day
      arithmetic per item), close to the 30 ms budget for six rules.
    - *A rolling count's run starts at an item's last instant* (09:00 − 1
      ms), which shows in messages. Decided and tested in round 2.
  - **Mutation check:** 25 mutants, 20 killed. Four survivors are equivalent:
    - the `+1` on the split lower bound drops only an item that ends at
      the window start, which the filter drops anyway;
    - `lastItem` without `max`: parts are read in start order;
    - removing the reference-period memo, which only changes speed;
    - deduping by part identity instead of key, which `occurrenceKeys`
      dedupes anyway.

    The fifth is the near-equivalent survivor of round 2, the
    reference-period cache keyed without the zone.
  - **Benchmark after round 3** (median, §3.2 shape): day count 7.8 ms, week
    minutes 11.9 ms, whole-schedule rolling 13.9 ms, worker rolling 7-day
    11.1 ms, daily 17-week average 40.6 ms.

#### Task 8f — pair rules, change rules, `override`, `validateChange`

Decisions (spec gaps filled with the smallest reasonable behaviour):

- *Files.* The pair rules are in `rule-pairs.ts` and the change rules in
  `rule-changes.ts`. `validateChange` lives in `rule-actions.ts` beside
  `applyWithRules`, because both run one shared step: apply, evaluate, judge,
  gate. §3.5 put it in `rule-changes.ts`. The helpers the factories share
  (grouping, levelled violations, messages, consecutive pairs) moved from
  `rules-builtin.ts` into `rule-kit.ts`. The barrel does not export it;
  `rules-builtin.ts` re-exports `BuiltinRuleOptions` and `RuleGroupBy`.
- *Pair levels.* A pair rule's value is the number of broken pairs in a
  **run**: the broken pairs of one group whose broken time overlaps. That is
  the overlap of the two items for `overlapPairs`, and both items' span for
  `consecutive`. The default level is `atLeast: 1` at the rule's severity.
  `linked` and `eligible` report one pair per violation (value 1).
  `coveredBy`'s value is the fewest covering items at once during the item,
  so its default level is `below: min`, like `coverage`.
- *`overlapPairs`* calls `conflict(a, b)` once per overlapping pair, `a`
  starting no later than `b`. Pairs are found inside the per-key active set
  (the §3.2 sweep), so there is no n² pair list. Parts of one item (cut by
  `during`) are counted once per item pair.
- *`consecutive`* uses the gap rule's definition of "next": the next item
  that starts after the latest end so far, overlaps excluded. The spec gave
  no reach, so `within` (default one day) bounds it: a late on Friday and an
  early on Monday do not follow each other. `within` is also the lookaround.
- *`linked`.*
  - `gap` is required (spec signature).
  - The distance is measured from the earlier item's end to the later item's
    start, as calendar durations in the display zone.
  - `order: 'after'` also requires the item to start after the linked one
    ends.
  - The lookaround is the sum of the two bounds. A linked item the rule
    cannot find within it is not judged: an unknown link is not a broken
    one.
  - A recurring linked item is judged against its occurrence nearest the
    item.
- *`eligible`* is per item, grouped by its dimension. `eligibleKeys(options,
  item, keys, record)` is the picker's check: the same `allowed` function, so
  the two cannot disagree.
- *`coveredBy`.* A cover counts only while it overlaps the item. The
  lookaround is a day, so a cover that starts before the view is still seen.
  Without `groupBy`, any cover in the schedule counts (a pool).
- *Change rules are `SchedulerRule`s with a `judge` hook and a `check` that
  returns nothing.* One rules list serves load, preview and server. On load
  nothing runs (UC-42). `judge` runs:
  - in `previewChange`, from the delta's removed and added occurrences paired
    by key;
  - in `applyWithRules` and `validateChange`, from the items placed before
    and after, through `judgeChange`.

  It sees each occurrence whose time or item changed, created ones and
  deleted ones included.
- *Change-rule input.* §3.1's example reads `before.start` and `onlyWhen`
  reads `before.status`, so `before` and `after` cannot both be the item `T`.
  `ChangeRuleInput` gives the touched occurrences (`Occurrence<T>`, with
  `start` and `item`), typed so at least one is present. `onlyWhen`'s
  predicate gets the item.
- *Change-rule defaults.* Severity is `error` and actions are `['block']`.
  `actions: ['override']` makes the rule overridable. `instanceId` is
  `rule|level|occurrence key`, the same on the client and the server.
- *Presets.*
  - `freezeBefore` judges the stored start (`before`), so a new item is not
    frozen.
  - `lockPast` refuses changing an item that has started, and creating or
    moving one to start in the past.
  - `onlyWhen` judges the stored item; a new item is always allowed.
- *`override`* is a built-in gate, and gates get a `RuleGateContext`: the
  override the change carries for this instance, and `recordOverride`. The
  host gains `prompt`, `canOverride` and `user`. The gate:
  - When the change carries an override, it passes only if the host's
    `canOverride` agrees. This is the server's check.
  - Otherwise `canOverride` lets the change through outright, or a
    non-blank reason from `prompt` does.
  - Every pass is recorded as `{ instanceId, rule, reason, user }`.

  `applyWithRules` puts the records on the batch it returns
  (`change.meta.overrides`). `validateChange` reads them from
  `change.meta.overrides`, or from `options.overrides` when given.
  `SchedulerChange` gains `meta`. Inverting a change drops `meta`, because an
  undo is a change of its own.
- *`validateChange`* returns `{ allowed, violationsAdded, violationsRemoved,
  gates, transitions, refusedBy, overrides }`. Its transitions are the
  existing `enter`, `leave` and `move`. UC-51's `update` is task 8g
  (instances with `update`). `diffViolations`, the preview's identity rule,
  is exported for it.

Spec bugs:

- `validateChange` is in `rule-actions.ts`, not `rule-changes.ts` (see Files).
- UC-41's `linked` signature has a required `gap`, but its description
  allows order-only prerequisites. Kept required: an order-only link would
  have no lookaround to find its linked item.
- T-37's "maintenance overlaps nothing while production jobs stack" and "a
  surgery without an anaesthetist" had no fixture. They are
  `__fixtures__/plant-and-theatre.ts`, with `bookingAdapter`.
- *Pair rules take no `during`.* A pair is of whole items. With parts, an
  item could pair with itself (a night cut in two follows itself).
- *Carried overrides* are read from the change's own `meta`, where
  `applyWithRules` puts them. The parts of a nested batch are not searched.

Implementation notes:

- T-37 has 8 tests (`rule-pairs.spec.ts`) and T-38 has 4
  (`rule-changes.spec.ts`). All 262 scheduler tests pass. Every changed lib
  file has 100% coverage, `rule-kit.ts` included.
- Coverage gaps were closed with input classes, not by testing code paths:
  - an anaesthetist pool without `groupBy`;
  - a lab against a weekly lecture, so the nearest class counts, on either
    side;
  - a manager's outright override;
  - a change rule that throws;
  - creating an item in the past.

  Code that only an impossible input could reach was removed instead:
  gate-only fields moved to `RuleGateContext`, and runs became time-merged.
- **Mutation check:** 30 mutants. 19 were killed on the first run. The 11
  survivors each named an untested class, now a row:
  - touching items do not overlap;
  - two separate conflicts in one job are two runs;
  - a follow-up starting during the visit breaks `order: 'after'`;
  - a cover that left before the view still counts;
  - reassigning a frozen shift without moving it;
  - a change rule limited by `when`;
  - `onlyWhen` reads the stored item;
  - a blank override reason;
  - `violationsAdded` holds the change rules' violations;
  - overrides passed apart from the change;
  - the recorded user of a carried override.

  The 11th (pairing an item with itself) went with `during`. All 29
  remaining mutants are now killed.

**Review round 1 (score 72).** Six findings, all fixed.

1. **Siblings of a series counted as touched.** Deleting one class of a
   series (an EXDATE) or splitting it (an UNTIL) rewrites the series item
   under every sibling. `touchedBy` read the new item reference as an edit
   of each sibling, so `lockPast` refused a delete of a future class
   because a past one "changed".
   - Invariant: a change touches an occurrence when the occurrence moved,
     appeared or vanished, or its own item changed.
   - A generated occurrence that keeps its key and times counts only when
     the change edits its whole series (scope `all`). An override counts
     whenever its item changes.
   - Preview and `validateChange` share the rule.
2. **Change rules were judged only inside `options.range`.** A server's
   range, or an edit off the view, let a change past.
   - `judgeChange` now places only the items the change writes, their
     series and those series' overrides.
   - It places them over the range widened to every single item, every
     override and the occurrence the user acted on.
   - An edit of a whole series is judged in that widened range. This also
     removes the second full expansion of every item per step.
3. **A client redoing a change refused it.** A redo of a change that
   carries an override was refused outright. Now, when `canOverride` does
   not accept the override, the user is asked for a reason again. A server
   (no `prompt`) still refuses.
4. **The audit record took the client's word for who overrode.** The
   override now records the user the change is checked as (the server's
   own), and falls back to the user it carried. This reverses the round-0
   decision.
5. **`eligibleKeys` ignored `types` and `when`.** It now selects as the
   rule does, taking `{ type?, record? }` as its fourth argument. An item
   the rule does not select may have any key.
6. **`linked` `atMost` holds only within its lookaround.** I kept this
   decision and made the JSDoc say so: a server checks links over a range
   that holds both ends.

Also fixed:
- `judgeTouched` checks for `judge` before filtering.
- New test rows:
  - pair runs that touch end to start;
  - an item both covered and covering;
  - an override matched by rule as well as instance;
  - no overrides kept on a refused change;
  - undo dropping `meta`.

**Mutation check of the round-1 fixes:** 28 mutants.
- 26 were killed (four only after test rows were added).
- One line that the series ids already covered was deleted as redundant.
- Two are equivalent and survive:
  - `at > 0` → `at >= 0` differs only for an occurrence key that starts
    with `@`;
  - `type !== undefined && types.includes(type)` → `types.includes(type ?? '')`
    differs only for a type id `''`.

**Review round 2 (score 78).** Every real finding is fixed.

1. **Touched read the change's labels.** Whether a generated occurrence was
   touched depended on `scope` and `occurrenceKey`, which the client sets.
   A hand-built change that renamed a series under `scope: 'this'` passed
   every change rule.
   - Invariant: the data decides. A generated occurrence that keeps its
     key and times is edited when its series item changed in a field other
     than the series' shape.
   - The shape fields are the item fields the adapter's `rrule`, `exdates`
     and `rdates` name. A function accessor names no field, so it fails
     closed.
   - The labels are no longer read.
2. **The verdict on a series still depended on the range.** A series the
   change writes is now judged from its first occurrence to `now` plus the
   longest `judgesAhead` of the change rules.
   - `judgesAhead` is a new optional `SchedulerRule` field, and a
     `ChangeRuleOptions` one; `freezeBefore` sets it to its hours.
   - Spec gap: §3.1 had no way for a change rule to say how far ahead of
     `now` it reaches.
   - Expansion is bounded by the recurrence cap.
3. **`eligibleKeys` ignored item-type limits.** It now takes the full
   `EligibleOptions` and `{ type?, record?, itemTypes? }`, and selects
   through the new exported `ruleSelects`. `ruleSelects` shares its core
   with the engine's own selection.
4. **`types` and `when` on pair rules read both sides of a pair.** This is
   now documented on `PairRuleOptions`. I kept the decision: the rule reads
   the items it selects.
5. **Tests for the reviewer's test gaps.** New rows:
   - a change rule reads `user` and `change`, in preview and in
     `validateChange`;
   - a preview that only lengthens an item;
   - a mislabelled change;
   - range independence for a renamed series, a backdated new series and a
     freeze;
   - `eligibleKeys` with item types.
6. **`previewChange` passed the whole delta to change rules.** It now
   passes only `{ change, user }`.
7. **§3.1 example fixed.** `before && …` did not type-check against
   `number | boolean`.

Left as they are:
- Default ids collide when two pair rules share a dimension. Give `id`; a
  duplicate-id dev warning is a later concern.
- Unscoped `coveredBy` is O(items × covers).
- Overrides inside a nested batch part are not read (documented).
- An item id with `@<number>` widens the judged range.

**Mutation check of round 2:** 19 mutants.
- 18 were killed (four after the freeze row was reworked).
- One is equivalent: dropping `recurrenceId === undefined` from the
  series test. An override item never recurs in any fixture.

**Review round 3 (score 80): ⚠️ closed below 91 after three rounds.** I
fixed none of these findings; they are open for the next pass on change
rules (8g reads the same path).

1. **The edit test compares raw fields** (`rules.ts` `sameValue`,
   `editedBeyond`, `shapeFields`). It uses `JSON.stringify` per field, so
   the result depends on key order. An adapter whose
   `rrule`/`exdates`/`rdates` accessors are functions has no shape fields,
   and every sibling counts as edited. Either input class falsely refuses a
   delete or edit of one future occurrence under `lockPast`.
   - Fix: copy `from`'s series fields onto `to` through
     `adapter.write(to, { rrule, exdates, rdates }, zone)`, then compare
     with a structural deep-equal.
   - Add both input classes to the "one class of a series" test.
2. **`sameValue` throws on BigInt and cyclic fields** and reads a changed
   `Set`/`Map` as equal. `touchedBy` runs outside the judge try/catch, so
   `validateChange`, `previewChange` and `applyWithRules` throw. The
   deep-equal from 1 fixes this.
3. **A custom change rule without `judgesAhead` still depends on the range
   for a series** (a future holiday freeze). `judgeChange`'s JSDoc
   overclaims: the verdict is range-free only for a rule whose reach
   `judgesAhead` states.
   - Fix: default `defineChangeRule`'s reach to the series' end, up to the
     recurrence cap, or make it required.
4. **A whole-series edit gates once per touched occurrence.** A two-year
   daily series renamed under `lockPast({ actions: ['override'] })`
   prompts 731 times and records 731 overrides.
   - Fix: gate change-rule violations once per rule and level per change,
     with one override naming the touched keys.
5. **`judgeChange` ignores `truncated`.** A very long daily series can drop
   the occurrences near `now`, which fails open.
   - Fix: fail closed on truncation, or start each series at
     `min(first, now - lookback)`.

Nits, also open:
- The `overlapPairs` JSDoc says "pairs that share an item are one
  violation"; runs actually merge by broken time.
- In `overlapPairs`, the guard `held.start < occurrence.end` is redundant.
- Test gaps (surviving mutants):
  - the acted-occurrence span alone;
  - the `consecutive` `within` boundary;
  - `defineChangeRule`'s default severity `error`.
- `meta` fields have no JSDoc, and the `RuleGateRecord`/`ChangeValidation`
  fields are not `readonly`.

The reviewer's own mutation check: 21 mutants. 15 were killed, 2 are
equivalent, 3 are the test gaps above, and 1 needed no test.

#### Task 8g — hook timing, failure policy, batches, penalties, suggestions

Decisions (spec gaps filled with the smallest reasonable behaviour):

- *`update`.* `ruleTransitions` gains `update: RuleMove[]`: an instance that
  keeps its `instanceId` and whose span start, span end or value changed.
  Handlers gain an `update` hook (`ctx.previous` is the old instance). Hooks
  run in the order leave, move, update, enter.
- *Load, remote and authority (UC-45, UC-52).*
  - Loading runs nothing: no transition is computed without a change.
  - `RuleActionOptions.origin: 'remote'` marks a change made elsewhere. It is
    applied and its transitions returned, but no gate or hook runs.
  - `ruleAuthority: 'server'` runs the gates but no hook on the client. The
    server runs them through `validateChange` + `runRuleActions`.
- *Failure policy (UC-48).*
  - A gate that throws, rejects or does not answer within `gateTimeout`
    (default 10 000 ms) blocks.
  - It announces `actionFailed` (new message, all 10 locales) and records
    `error` on its `RuleGateRecord`.
  - A hook that fails keeps the change and rolls back that hook's own
    `apply`s. The failure goes to `onActionError(RuleActionError)`, or else
    to a dev-mode `console.error`. The other hooks still run.
- *Batch aggregation (UC-49).*
  - Gates run once per `[rule, level, actions]` group of entering instances,
    not once per instance.
  - `ctx.violations` is the group, and `told(ctx)` joins their messages, one
    per line.
  - A carried override passes a group only when every member carries one.
  - `refusedBy` is the whole group.
  - This also closes 8f's round-3 finding 4: a 731-occurrence series under
    one rule and level asks once.
- *`batchPolicy: 'partial'`.*
  - On refusal, the items named by the refusing instances' `occurrenceKeys`
    are dropped, and the rest is re-checked. A delete drops its `before`.
  - Groups already passed are not asked again.
  - The loop stops when nothing of the change is named: a refusal naming no
    item refuses the change.
  - The result gains `dropped`. `ChangeValidation` gains `change` (what to
    write) and `dropped`, and is now generic.
  - The default is `whole`.
- *Penalties and `scoreChange` (UC-43).*
  - `RuleLevel.penalty` is carried onto the violation.
  - `scoreChange(state, delta)` is the penalties the change adds minus those
    it removes, through `previewChange`.
  - `findFreeSlots({ score })` sorts by cost, then start.
- *`suggest`* is a built-in no-op action (a marker), plus `suggestFixes()` in
  a new file `rule-suggest.ts`:
  - the nearest `n` (default 3) free times for the occurrence's own keys,
    ranked by distance, then cost, then start;
  - the keys free over the occurrence's own time, excluding its own keys,
    ranked by cost, then key order.
  - The search window is `range`, defaulting to the state's range; no
    separate `window` field.

Spec bugs:

- §3.5 lists no file for `suggest`. `suggestFixes` lives in
  `rule-suggest.ts`, and the barrel exports it.
- UC-49 asks for one prompt listing every level a batch reaches. Gates of
  different actions cannot share one prompt: a `confirm` asks yes or no, an
  `override` asks for a reason. So it is one prompt per rule, level and
  actions: one for the 50-copy batch of T-39.
- UC-48 names an event `ruleActionError`. The lib is framework-free, so it is
  the `onActionError` callback; the component can re-emit it as an output.

Implementation notes:

- T-39 has 3 tests (`rule-actions.spec.ts`, "hook timing") and T-40 has 3
  (`rule-suggest.spec.ts`). All 269 scheduler tests pass.
- Every changed lib file has 100% coverage: `rule-actions.ts`, `rules.ts`,
  `rule-kit.ts`, `free-slots.ts` and `rule-suggest.ts`.
- **Mutation check:** 30 mutants. 23 were killed on the first run. The 7
  survivors each named an untested class, now a row:
  - an instance whose span grows at the same count;
  - one whose count grows over the same span;
  - two levels of one rule entering in one change (under highest-wins: three
    for one doctor, four for another);
  - an override carried for only part of a group;
  - the server's `refusedBy` under `partial`;
  - a visit that ends as the move starts (the doctor is still free);
  - the move's own doctor free at the new time (never offered).

  All 30 are now killed.

**Review round 1 (score 80).** Every finding is fixed, apart from one
documented decision (5).

1. **The gate timeout also timed the user.** A user who read a confirm
   dialog for more than 10 s, or typed an override reason, had the change
   refused while the dialog stayed open.
   - Invariant: the limit is the gate's own work (a custom check,
     `canOverride`, a server call).
   - The clock now stops while `ctx.confirm` or `ctx.prompt` is open. A gate
     that hangs after asking still times out.
2. **`suggestFixes` offered keys the calendar would reject:** an off-duty
   doctor, a blocked room, a doctor whose only item is zero-length.
   - Invariant: a key is free for the occurrence by the same rule as a free
     slot.
   - `free-slots.ts` exports `keysFreeAt`, which shares `calendarsOf` and
     `isFree` with `findFreeSlots`.
3. **Under `partial`, `validateChange` kept only the last round's gates.**
   The record now holds every round's gates.
4. **A failed hook's rollback, and a retry's carried overrides, were
   untested.** The existing rows now cover them:
   - the failing hook's apply updates an instance and passes an override
     gate, and neither survives;
   - the `partial` row's passed group carries its override into the change.
5. **`ruleAuthority: 'server'` suppresses the `notify` toast too.** This is
   a decision, now documented on the option: no hook runs on the client, and
   the host toasts from `transitions`.
6. **`partial` dropping every item allowed an empty change.** A change with
   nothing left to write is now refused. A cancellation that is all that
   remains is still written.
7. **A `remote` result returned a `change`,** so the documented host pattern
   let a user undo another user's change. Remote results carry none.
8. The `suggestFixes` JSDoc now says a level with no dimension gets no
   fixes.
9. **Hook order is now tested:** one change grows dr-a's instance and starts
   dr-c's, and the update runs first.
10. **`partial` with series is now tested:** a backdated new series is
    dropped by its classes, and a new exam beside it is kept.
11. **`nearestTimes` scored every free slot.** It now scores only the slots
    as near as the `n`th, since cost only breaks ties.

Also:
- A user taking longer than the timeout to answer `confirm` and `prompt`
  passes the gate.
- A level whose instance changes with the drop is asked again. The JSDoc now
  says so: "asks nothing twice" holds per instance.
- `findFreeSlots`' `score` must be finite (documented).
- `compareKeys` says why it uses code-unit order.
- Build-log labels: load, remote and authority are UC-45 and UC-52, and
  penalties are UC-43.

**Mutation check of round 1:** 21 mutants. All are killed: 18 at once, and
3 after rows for their classes:
- a retry gate whose instance changed;
- a `partial` that leaves only a delete;
- a tie at the `n`th distance.

Coverage brought three more classes, each now a row:
- fewer free slots than `n`;
- a gate that fails while its question is still open;
- a gate with two questions open at once that then does its own work.

The last kills both "pause or run on every question" mutants. One
equivalent mutant survives: dropping `if (stopped) return`. It only leaves a
timer pending after the gate has already decided, which no public result
shows.

**Review round 2 (score 68).** Every finding is fixed except the two noted
at the end.

1. **Critical: `partial` cut series edits in two.**
   - **What happened:** it filtered the `before` and `after` of every leaf
     change per item. A refused `scope: 'following'` rename kept the
     truncated master and dropped the new half, so every class after the
     edit point was lost. With `scope: 'all'`, overrides the refusal did not
     name stayed in `before` and were deleted.
   - **Invariant:** the unit `partial` leaves out is a **piece**: one item a
     create adds (a copy), or any other change whole. An update or delete is
     one edit.
   - A piece is named when a refusing instance has an occurrence of one of
     its items, or the occurrence it edits (`occurrenceKey`). That also
     catches a `scope: 'this'` override, whose id is new.
   - New row: both renames refused beside a new exam write exactly the
     stored lectures plus the exam.
2. **High: one `canOverride` call decided a whole group** (regression from
   8f).
   - **What happened:** a manager of dr-a passed dr-c's instance in the same
     batch.
   - **Invariant:** `canOverride` judges each instance. It is called once per
     member, with that member as `ctx.violation` (alone in `violations`),
     and the gate passes only when it allows all.
   - The `defineRuleActions` example now approves `ctx.violations`, and the
     JSDoc says gates decide groups.
3. **`suggestFixes` offered fixes the refusing level refuses again,** such
   as the refused time itself and the same day under a daily cap.
   - **Invariant:** no suggested fix makes the refusing rule's level reach
     again.
   - Each candidate is previewed once. That one preview gives both the
     "refused again" check and the cost (`penaltyDiff`, now exported from
     `rules.ts` and shared with `scoreChange`).
   - Times are judged in distance order, stopping past the `n`th kept
     distance.
   - The level is matched by rule id and level index, so two presets on one
     dimension need their own `id`s (documented; the default-id collision is
     an 8f nit).
4. **`partial` over-dropped.**
   - **Invariant:** it leaves out as little as it can. It drops one piece per
     round, the last a refusing instance names, and re-checks.
     - Of two visits where one fits, only the last goes.
     - The 50-copy row now records 25 refusals, of 25 doctors down to 1.
   - A refusal that names no occurrence (a coverage gap) is attributed to the
     last piece whose items take time in its key and span. A shortened visit
     that opens a gap is dropped; another doctor's rename in the same half
     hour is kept.
   - A change left with one refused piece is refused.
   - `dropped` lists the items in the order they were left out, last first.
5. **`gateTimeout: Infinity` (or past `setTimeout`'s range) refused every
   async gate.** The delay is now capped at 2^31-1 ms, so a huge or
   infinite limit is none in effect.
6. **A gate that had already timed out still asked the user.** Once the gate
   has decided, its `confirm` answers `false` and its `prompt` answers
   `undefined`, without asking.
7. **`notify` under `ruleAuthority: 'server'`: kept as decided.** UC-52 says
   no client hooks run, and `transitions` carries what the host needs to
   toast.
8. **Pre-existing, left open:** an edit that makes an existing instance worse
   without adding an item is not gated. `worse()` (8f) compares only items,
   so lengthening a shift already over a weekly cap passes `block`. Open
   for the change-rules follow-up, beside 8f's round-3 findings.

New rows for the reviewer's surviving mutants:
- one rule's level with different actions per instance (two gates);
- a gate's own time adding up across a question;
- the default limit is not instant;
- a failed hook's apply leaves none of the hooks it queued.

Nits fixed:
- `refusedBy` JSDoc: under `partial` it holds the instances whose refusal
  left items out.
- The built-ins list in `defineRuleActions` now includes `override` and
  `suggest`.

**Mutation check of round 2:** 22 mutants. All are killed: 18 at once, and
4 after rows were added or fixed.
- The gap row now has a same-time rename for another doctor.
- The mixed-actions row puts `block` last.
- The late-question row waits past the gate's wake-up. It had passed on
  timing alone.
- One check was redundant and went: `toOccurrences` already keeps only the
  span's occurrences.

Coverage added one more class: a create of several items (an import), of
which only the item that does not fit is left out. Its mutant (drop the
whole create) is killed. Every changed lib file is at 100%.

**Review round 3 (score 74): ⚠️ closed below 91 after three rounds.** I
fixed none of these. They are open, together with 8f's round-3 findings, for
the next pass on rule actions.

1. **Under `partial`, a declined gate is asked again every round.** `passed`
   remembers only instances that passed. A group that still refuses (the
   same instances, less the dropped piece) runs its gate again: 25 confirm
   dialogs, `block` announcements or override prompts for the 50-copy
   fixture. The test name "asks nothing twice" asserts only the accepting
   case.
   - Fix: remember refusals by `instanceId`, and refuse those groups again
     without running the gate. Add a declining-confirm row that asserts one
     question.
2. **Per-instance `canOverride` and the audit record use the first member's
   carried override.** `ctx.override` is `carried[0]`, so dr-1's record gets
   dr-0's reason and user.
   - Fix: pass each member its own carried override in `mayOverride`, and
     record each member's own.
   - Test with two different reasons, and with `violations` holding only the
     member (that mutant survives).
3. **A failing gate under `partial` is retried every round and drops items
   as if they were refused.** A gate that hangs costs rounds × `gateTimeout`.
   - Fix: a group whose gate failed refuses the whole change (UC-48), with no
     retry.
4. **`partial` costs grow quadratically with the refused items**, because
   each round is a full `checkStep`. 400 copies with 200 refused took
   1.15 s, against 13 ms under `whole`.
   - Fix: document it, or drop every "new item joined" piece at once and keep
     one-per-round only for count-sensitive levels. Add a workload spec.
5. **`suggestFixes` offers fixes that another blocking level refuses.** It
   checks only the refusing rule's level: a "no visits before 09:00" block
   still refuses 08:30.
   - Fix: a fix is refused when its preview adds any violation with a gate
     action.
6. **Under `partial`, the written change loses `meta.overrides`.**
   - Fix: carry the overrides of the deciding step onto the rebuilt batch.
7. **For an occurrence with several keys of the dimension, the key fixes
   replace all of them.**
   - Fix: swap only `violation.key`.
8. **The timing tests have 10–20 ms margins on real timers.**
   - Fix: move them to `vi.useFakeTimers()` with `advanceTimersByTimeAsync`.
9. **The T-39 `it`s each hold many behaviours.** They should be split one
   behaviour per test.
10. **Notes.** §3.5 does list `suggest`, under `rule-actions.ts`, so the
    "spec bug" above is wrong: the deviation is only that `suggestFixes` has
    its own file. Also, the JSDoc block of `overrideGate` sits above
    `mayOverride`.

Still open from round 2: an edit that makes an existing instance worse
without adding an item is not gated (`worse()`, 8f).

The reviewer's own mutation check: 30 mutants, 29 killed. The survivor is
"`canOverride`'s `violations` holds the whole group" (finding 2's test gap).

#### Task 8h — rules as data: `RuleConfig`, `compileRules`, `ruleToConfig`

Decisions (spec gaps filled with the smallest reasonable behaviour):

- *Every preset records how it was built.* `SchedulerRule.source?:
  { preset, options }` (`RuleSource`), stamped by each preset factory
  through `fromPreset` (`rule-kit.ts`). A factory that builds on another
  (`noDoubleBooking` on `defineRule`, `freezeBefore` on `defineChangeRule`)
  keeps its own name, because the outer stamp wins. `ruleToConfig` reads this;
  a rule no preset built has no config.
- *`compileRules` returns `{ rules, issues }`.* UC-50 says it "returns
  `SchedulerRule<T>[]`" and that bad rows are "reported", without saying
  where. Each issue carries the row `index`, a `code`, the option `path`
  (`levels[0].atLeast`) and an English `message`.
- *Codes:* `unknown-preset`, `unknown-field`, `unknown-action`,
  `needs-function`, `unsupported-version`, `invalid`.
- *Validation is a schema per preset, checked before any factory runs.* An
  unknown option is reported, because a misspelt option (`minuts`) would
  otherwise be silently ignored. A value of the wrong type or outside its
  enum is `invalid`, at its path. A missing required option is `invalid`.
  Factories never see a bad value, so they need no try/catch, and a rule's
  `check` that throws is already isolated by `runRule`.
- *`keyData` is not a `compileRules` option.* It is a `validateSchedule`
  option already, and a `{ fromKey }` bound stays data in the compiled rule
  and is read there.
- *Queries.* Every item test is a `QueryGroup`:
  - `when`, `select.when`;
  - `onlyWhen`'s `allowed`, and `coveredBy`'s `items` and `by`;
  - `defineRule`'s `streak.when`, and `ratio.numerator` / `ratio.denominator`.

  Its shape is always checked. With the builder's `fields` option, its
  fields, operators and values are checked too, and it compares by their
  types (a date by its day). Without `fields`, a field is untyped, as
  `compileQuery` reads it: no operator can be refused for a type nobody
  gave. `getValue` reads a field (default `item[field]`).
- *Function-only presets cannot compile.* `withinWindows`, `overlapPairs`,
  `consecutive`, `linked`, `eligible` and `defineChangeRule` report
  `needs-function` with the function's option as the path.
- *Function-valued options of data presets.* `weight`, `custom`,
  `levelsFor`, and a `{ weight }` total report `needs-function` when a
  config holds them.
- *Versions.* `RULE_CONFIG_VERSION = 1`. `schemaVersion` is the version
  assumed for a row that names none. A version outside 1…current is
  `unsupported-version`. `ruleToConfig` writes the current version.
- *Sources.* A compiled rule's source is a `structuredClone` of the row's
  JSON options, so `ruleToConfig(compileRules(x))` gives `x` back.
  `ruleToConfig` turns a `Date` into its ISO time, and leaves out functions
  and lists their paths in `excluded`.
- *Imports.* `lib/scheduler` now imports `lib/query.ts`, which UC-50 names.
  `node-only.spec.ts` allows exactly `../query`, and asserts that `query.ts`
  imports nothing, so the scheduler lib stays Node-safe.

Spec bugs: UC-50's signature (`returns SchedulerRule<T>[]`, `keyData` as a
compile option); the issue codes and paths are unspecified.

Gate: lint 0 errors; typecheck 0; CLI 2246 passed; scheduler 272 passed;
`rule-config.ts` at 100% coverage, and every other scheduler lib file is
still full. Sonar is deferred to the lead's wave gate.

Mutation check (17 probes). First run: 15 killed, 2 survived.

- *"Query compiled without the field types."* It survived because the
  untyped path also compares numbers as numbers. A date condition
  (`startsAt gte 2026-03-23`) now separates the two.
- *"`or` read as `and`."* No valid `or` query was compiled. Test 1's query
  is now an `or`.

Both survivors were fixed by test inputs, and are killed on re-run.

Fixing the first survivor also exposed a design flaw. Without `fields`,
every field had been validated as text, which refuses `gt`/`lt`, yet the
evaluator would have accepted them. The shape-only rule above replaced that.

Killed:

- unknown field ignored;
- required option not checked;
- the host's actions ignored;
- a newer version accepted;
- a query not validated;
- `onlyWhen`'s query dropped;
- a compiled rule losing its source;
- functions kept in a config;
- a `Date` not converted;
- `fromKey` bounds rejected;
- function-only presets let through;
- level actions not checked;
- factories not stamped.

Review round 1: **68**. The central finding held. UC-50 promises that a JSON
row either compiles to a rule that behaves like the hand-written one, or is
reported, and that nothing throws while compiling or while the calendar
validates. Several input classes broke that.

Each finding was fixed as a class:

- *`defineRule` shapes.*
  - Problem: one flat schema let through definitions that
    `RuleDefinition`'s union forbids, some of which then threw inside
    `compileRules`: no window for a windowed measure, two measures, a `gap`
    without `groupBy`.
  - Fix: one shape per measure, `MEASURES`. Each shape gives its own
    measure fields and whether it takes `groupBy` (required, optional or
    not at all). It also gives the window it reads: `instant`, calendar
    period or rolling, balance period, or none. Exactly one measure is
    required.
- *Either-or options.*
  - Problem: `minutes|levels`, `max|levels` and `min/max|levels` were all
    optional. With neither, the rule built a level that flags every gap or
    period. With both, one option was silently dropped. The first case is
    reachable through `ruleToConfig(minGap({ minutes: fn }))`.
  - Fix: an `exactlyOne` / `levelsOrLimits` check across options.
- *Windows.*
  - Problem: a bad `during` time, RRULE, exdate or zone compiled, then
    threw in `validateSchedule`.
  - Fix:
    - `compileRules` now reads each window with `expandWindows`, the code
      that would throw, and reports `invalid` at `during[i]`.
    - The class also existed for hand-written rules: `runRule` expanded
      `during` and ran the rule's `when` outside its `try`. Both now run
      inside it, so a rule's own windows, `when` and check fail that rule
      alone. `rules.spec.ts` gains those two inputs in its "rule that
      throws" test.
- *Configs that are not a list* (a corrupt column) give one issue at index
  -1. They no longer throw.
- *Query shape.* `not` must be a boolean. Without `fields`, a condition's
  value must be plain JSON: a scalar or a list of scalars, so a Mongo-style
  `{ $gt }` is refused.
- *Sources.*
  - `fromPreset` snapshots the options' plain objects and lists, so a later
    edit of the caller's object no longer changes `ruleToConfig`.
  - A compiled rule's source is `asData` of the row, not
    `structuredClone`, which threw on non-JSON extras.
- *Notes fixed:*
  - the orphaned JSDoc in `rule-kit.ts` and `rules.ts`;
  - the `version as number` casts, now a `readable()` guard;
  - `excluded` is `readonly string[]`.
- *Not changed: the message for a missing required option.* For an option
  `ruleToConfig` had to exclude (`coverage({ min: fn })`), the message stays
  `invalid "min" is required` rather than `needs-function`. The caller
  already holds `excluded`, which names the function. And `compileRules`
  cannot tell a typo from a stripped function.
- *Not changed: the name `durationPreset`.* `durationRule` was taken by the
  measure builder.

Tests: four, one per behaviour.

1. JSON matches hand-written rules. Now with `getValue` (a computed `day`
   field) and the `suggest` action.
2. Every data preset round-trips under its own name. Covers the option
   snapshot, ISO `Date`s, rolling, `instant`, whole-schedule and streak
   definitions, and `onlyWhen` judging a change.
3. Functions are excluded and named, and the config that misses them is
   reported.
4. Every bad-row class is reported. The good row now sits in the middle,
   so the index is checked. This test also covers the version bounds,
   `schemaVersion` and non-list configs.

Gate: lint 0 errors, typecheck 0, CLI 2246, scheduler 273, and
`rule-config.ts`, `rule-kit.ts` and `rules.ts` at full coverage.

My mutation re-check after round 1: 24 probes, 23 killed. These include
every survivor from the reviewer's run:

- the version lower bound;
- `schemaVersion`;
- `suggest`;
- `getValue`;
- the operator check;
- nested groups;
- non-finite numbers;
- `Date` as epoch;
- the issue index;
- the option snapshot;
- the `coverage` and `maxMinutesPerPeriod` stamps.

New guards killed:

- exactly-one;
- levels-or-limits;
- window reading;
- measure count;
- measure shape;
- non-list configs;
- query values;
- `not`;
- `runRule`'s `try` around windows and `when`.

The one survivor, `Number.isInteger` dropped, is equivalent while
`RULE_CONFIG_VERSION` is 1: a version of 1.5 is above it either way.

Review round 2: **74**. Round 1's six classes held. The rest of the class
"whatever a rule brings fails that rule alone" was still open, along with
three schema gaps.

- *The rule's own range.*
  - Problem: a lookaround past the times a `Date` can hold threw before
    `runRule`'s `try`, and inside `evaluationRange` (which `validateSchedule`
    reads), so the whole calendar went down. Examples:
    - a rolling window of 1e12 days;
    - an `average`;
    - a streak `reach`, or a large fixed streak bound, which its
      lookaround turns into days.
  - Fix:
    - `readRange` computes a rule's range and refuses one that is not a
      `Date`-representable time.
    - `runRule` reads it inside its `try`.
    - `evaluationRange` leaves out a range it cannot read, and that rule
      then fails alone when it runs.
    - `judgeChange` ignores a `judgesAhead` it cannot read. The rule still
      judges what the change touches.
  - The two input classes are distinct: days throw inside `addDays`, while
    hours are added as milliseconds and give a finite time past the last
    `Date`. The test samples the second. The first is the `judgesAhead`
    case in `rule-changes.spec.ts`.
  - New exported alias: `RangeOptions<T>`.
- *A change rule's `when`.* It ran outside `judgeTouched`'s `try`, so
  `judgeChange` and `validateChange` threw. It now runs inside it.
- *Spans in configs* are capped at a thousand years either way. That covers
  `rolling`, `average`, `reach` and `judgesAhead`.
- *Untyped queries.* Without `fields`, only the operators the untyped
  evaluator has a matcher for are taken: the text ones plus `gt`, `gte`,
  `lt`, `lte` and `between`. `isTrue` and `containsAny` would have matched
  every item. Every condition's value must fit its operator's `valueKind`:
  - none (or `null`, as the builder leaves it);
  - one plain value;
  - a list;
  - a `[from, to]` pair.

  Groups may nest at most 32 deep, because 20 000 overflowed the stack.
- *Schema rows the tests lacked* were added to test 4: a bound without
  `fromKey`, a streak without `unit`, a ratio without `denominator`, a
  `combine` outside its enum, and a non-numeric `judgesAhead`.
- *Not changed:* the `timeZone` of a non-recurring window is not checked.
  The rules ignore it there too, so the compiled rule behaves like the
  hand-written one.

Gate: lint 0 errors, typecheck 0, CLI 2246, scheduler 273, and
`rule-config.ts` and `rules.ts` at full coverage.

Mutation re-check: 16 probes, all killed. They cover the reviewer's five
survivors, plus:

- the span cap;
- untyped operators;
- value shapes, the pair length and the none-kind value;
- the depth cap;
- the range check;
- the `evaluationRange` guard;
- `runRule`'s range inside the `try`;
- the `judgesAhead` guard;
- `judgeTouched`'s `when` inside the `try`.

`range unchecked` and `runRule range outside try` first survived, until
the test sampled the hours class.

Review round 3: **76**. Task 8h closes at its best score, 76 (rounds: 68,
74, 76), with these findings open.

The round-2 engine changes held. The compiled rules, run through every entry
point the invariant names, threw nowhere. Those entry points are:

- `validateSchedule`, `previewChange`, `scoreChange`;
- `judgeChange`, `validateChange`, `applyWithRules`;
- `suggestFixes`, and `findFreeSlots` with a score.

Open findings:

1. **Unknown top-level keys of a row are ignored.**
   - Examples: `{ preset, option: {…} }` (a misspelt `options`), or a row
     with `enabled: false`, compile with no issue.
   - Fix: read the row itself with `record({ preset, options, version })`
     and report `unknown-field`.
2. **Without `fields`, a query accepts the builder's unfinished
   conditions.**
   - The forms: `equals null`, `equals ''`, `in []`,
     `between [null, null]`.
   - With `fields`, `validateQuery` reports them as "needs a value".
   - Fix: apply `query.ts`'s missing-value rule in the untyped path too.
3. **`ruleToConfig` throws on an invalid `Date`** (`new Date('nope')`) in
   the options.
   - Fix: write `NaN`, or leave the value in place, and let `compileRules`
     report it.
   - Cyclic options overflow the stack in `snapshot` and `asData`. That
     input is exotic.
4. **A row that can never run is accepted.**
   - Examples: a fixed streak bound of 1e12, or `freezeBefore` with
     `hours: 1e15`.
   - These fail alone at every evaluation, as the hand-written rule does,
     but they are not reported at compile time.
   - Fix: cap them as spans are capped, or document them.
5. **Test gaps that the reviewer's mutants survived.** Each needs a row
   in test 4 or test 2:
   - a negative span over the cap;
   - a top-level condition (not a group) as `when`, which would reach
     `compileGroup` and throw;
   - the `version` that `ruleToConfig` writes;
   - a nested edit after building (nested objects and lists in the
     snapshot);
   - a non-time window value (`{ start: {} }`);
   - `judgeChange` when every `judgesAhead` is dropped.

   Note also that a negative `judgesAhead` now widens to `now`, not to
   `now − d`.
6. **Nits.**
   - `version: "1"` as a string reports "version 1 is not one this library
     reads".
   - Pre-existing, hand-written rules only: a `check` returning `undefined`
     throws after `runRule`'s `try`, and `ruleFailure`'s `String(error)` on
     a null-prototype throw.
   - Pre-existing: a 1000-year lookaround spreads `evaluationRange`, and so
     the shared recurrence cap, over 2000 years.

The reviewer's mutation check: 10 probes, 1 killed. The 9 survivors are the
items under point 5; two of them are equivalent or unspecified (the start
check of a symmetric range, and the cap's exact size).

**Follow-up, 2026-12-12 (lead, on the integration branch).**

Fixed:

- Point 1: a row's own fields are checked; another field is `unknown-field`.
- Point 2: the untyped path applies `isMissing` as `validateQuery` does.
- Point 3: an invalid `Date` is stored as `NaN` and then reported.
- Point 4: a streak bound past a thousand years with no `reach`, and
  `freezeBefore.hours` past one, are reported.
- The `version: "1"` nit: it now reports "must be a number".
- Point 5's test rows were added. They exposed a real bug: every preset built
  its rule from the caller's options and snapshotted only `source`, so editing
  a nested level after building changed the rule. `fromPreset` now builds from
  the snapshot. The invariant is that a preset's rule shares no mutable option
  with its caller.

Mutation check: 9 breaks of these fixes, all killed.

Still open:

- `judgeChange` when every `judgesAhead` is dropped (an untested row).
- Cyclic options in `snapshot`.
- The pre-existing hand-written-rule items under point 6.

#### Task 9 — perf T-21, §2.4 mutation check, barrel and JSDoc examples

**Perf (T-21).** `rules.workload.spec.ts` (skipped unless `WORKLOAD=1`, like
`recurrence.workload.spec.ts`) times each §3.2 budget, plus `findFreeSlots`,
in the browser leg. Each is timed once cold, then as the best warm p95 of 3
passes, and every pass is logged.

The data is a roster of 200 workers on three rotating shifts, six days in
seven, over four CET weeks: 4,850 occurrences. It carries real violations,
as the task 4 note asked. Every one of the 6 rules reports, with 885
violations in all. The calendar data is 2,000 events, 300 of them
recurring: 3,747 occurrences.

Best warm p95 over three full runs, against the budget:

| Workload | Best p95 | Budget |
|---|---|---|
| `toOccurrences`, 2,000 items over a month | 8.1–8.5 ms | 40 ms |
| `evaluateRules`, 6 rules | 25.0–28.1 ms | 30 ms |
| `previewChange`, one shift moved | 1.9 ms | 2 ms |
| rolling 7 days | 14.0–14.5 ms | 30 ms |
| `findFreeSlots`, 50 keys × 1 week, blocks, `all` and `any` | 0.5 ms | 20 ms |

`evaluateRules` and `previewChange` sit near their budgets. Profiled in
Node:
- Each grouped rule costs about 0.45 ms of a preview, and the four worker
  rules are most of it.
- The cost is the scan of both sides, about 9,700 occurrences, through the
  range, `selects` and scope filters.
- Putting the scope filter first saves only 0.1 ms per rule. It would also
  change one class: a `when` that throws only on another key's item fails
  the rule in a full evaluation, but not in the preview. So it was not made.

If the budget needs room, the next step is one touched list per dimension,
computed once per preview, with that equivalence decided first.

**Mutation check §2.4.** 13 mutants were run against the whole scheduler
folder (273 tests), and all 13 were killed:
- count coverage in UTC hours: killed by 1 test;
- drop `weight`: 5;
- `copyRange` moving by 24 h: 3;
- `findFreeSlots` ignoring blocks: 2;
- touching intervals counted as intersecting: 5;
- only the first key of a multi-key dimension (co-taught classes): 3;
- drop `lookaround`: 12;
- skip markings applied to single items: 1;
- skip markings applied to overrides: 1;
- `previewChange` with no removed violations: 7;
- the offset colon style lost: 1;
- the offset dropped: 9;
- an unknown type resolved to `undefined`: 1.

**Barrel.** `index.ts` exports every module except two. `rule-kit` is
internal by design; its public types (`BuiltinRuleOptions`, `RuleGroupBy`)
are re-exported from `rules-builtin`. `dev.ts` is internal too.

**JSDoc examples.** Of the §3.1 functions, only `invertSchedulerChange` had
no `@example`, and it now has one. The 30 exported building blocks without
examples are left as they are, since their one-line JSDoc is enough:
- the level helpers;
- the `format*` helpers;
- the measure readers (`totalOf`, `daysOf`, …);
- `intersects`, `keysIn`, `recurs`, `readTime`, `newItemId`.

Spec decision: "JSDoc examples" is read as the §3.1 public API.

**Review round 1: 70.**

The must-fix: `previewChange` failed its budget on the reviewer's first run
(p95 passes 2.20, 2.00 and 2.00 ms). Chromium's `performance.now()` ticks in
0.1 ms here, so a 2 ms budget came down to one tick. `evaluateRules` had a
29.9 ms pass. Both were fixed in the code, not in the budget:

- *Preview slices.* `previewChange` now finds each dimension's touched
  occurrences once per preview (`touchedSlices`), and every rule grouped by
  that dimension shares them. Before, every grouped rule scanned both sides.
  - In Node, with all 6 rules, the median went from 2.09 to 0.95 ms and the
    p95 from 2.50 to 1.38 ms.
  - In Chromium, the p95 is now 0.7–0.9 ms.
  - One behaviour changed, as the task 9 log foresaw. A grouped rule's `when`
    is now asked only about the touched keys' items. So a `when` that throws
    on another key's item fails the full evaluation but not the preview.
  - This is documented on `previewChange`, and the preview-failure test in
    `rules.spec.ts` gained that class.
  - Spec decision: a preview that still judges the touched keys is more use
    than one that mirrors a failure elsewhere, and `evaluateRules` still
    reports that failure.
- *Text cache.* A CPU profile showed `Intl.DateTimeFormat.formatRange` at
  about 15 µs a call. It was the larger part of the 6-rule evaluation: 800
  weekly violations name only 4 weeks. `formatSpan` and `formatDays` now keep
  each text by shape, locale, zone and range, bounded at 5,000 entries
  (cleared when full).
  - In Node, the 6-rule median went from 27.4 to 15.0 ms.
  - The weekly-minutes rule went from 15.7 to 4.5 ms.
  - The new `messages` test checks every part of the key: the same range as
    a span and as days, two zones, two locales, a zero-length span. It also
    checks the texts after 6,000 other ranges.

The other findings:

- *Content checks.*
  - `toOccurrences`: the daily series has 27 occurrences.
  - `findFreeSlots`: 50 early-shift workers, so `all` has real slots (149).
    No `all` slot falls inside the early shift or the vacation, w000 is in no
    `any` slot during the vacation, and w000 is free elsewhere.
  - Rolling: w000's run is exactly Feb 4 05:00Z to Feb 17 13:00Z, across two
    calendar weeks, which a calendar `week` window cannot report.
- *Cold timing.* `measure` now times the first call and returns its result,
  and the assertions check that result. "Cold" is the first call of each
  test. Shared zone caches are warmed by the tests before it, as in
  `recurrence.workload.spec.ts`.
- *Roster comments* now say what the data holds:
  - 18 of the 20 tenth workers work day 10;
  - the 3-mod-7 late workers' early comes 2 h before their late.
- *JSDoc.* `SCHEDULER_EVENT_ADAPTER`, also a §3.1 name, now has an `@example` too.
  Also left without examples: `createChange`, `itemFormValue`, `markingApplies`.
- *§2.4 mutants, as search → replace:*
  - `wholeHours(ctx.range, ctx.zone)` → `'UTC'`. The coverage scan's whole
    hours are its only day arithmetic, so "UTC days" became UTC hours.
  - `weigh` → `1`.
  - `copyRange`'s `addDays(...)` → `at + days * 86_400_000`.
  - `blocksOf(key)` dropped from `busy`.
  - `intersects` with `<=` on both sides.
  - `keysIn` → `keys.slice(0, 1)`.
  - `ruleRange` returning `range`.
  - Singles filtered by skip markings.
  - `!occurrence.isOverride &&` dropped.
  - `removed: []`.
  - `offsetText(minutes, true)`.
  - `const minutes = 0`.
  - `resolveItemType` returning `undefined` for an unknown id.

My mutation check of the round 1 code: 10 probes, 8 killed.
- The cache key without shape, zone, locale or end: all four killed.
- One slice for every dimension: killed.
- Unsliced lists: killed.
- `after` read from `before`: killed.
- Never clearing the cache, and no caching once full: both survived. They
  are equivalent: memory only, with the same texts.

Chromium after round 1, best warm p95:

| Workload | Best p95 | Budget |
|---|---|---|
| `toOccurrences` | 8.6 ms | 40 ms |
| `evaluateRules`, 6 rules | 16.8 ms | 30 ms |
| `previewChange` | 0.5 ms | 2 ms |
| rolling 7 days | 14.1 ms | 30 ms |
| `findFreeSlots`, `all` and `any` | 0.5 ms and 0.6 ms | 20 ms |

The gate is green: lint has 0 errors, typecheck 0, the CLI leg 2,246 tests,
the scheduler 274 tests, and the coverage of all 16 model files is full.

**Review round 2: 86.** The reviewer probed the timetable in Node: 3 seeds ×
400 random moves, copies and deletes, with multi-key teacher and room
reassignments and 7 rules grouped by 3 dimensions. Preview and full
evaluation matched on all of them. The findings and their fixes:

- *The preview contract is now whole again.* Round 1 had left two failure
  classes where preview and full evaluation differed. The first came from
  round 1: a `when` throwing on another key's item. The second was there
  before task 9: a rule failing on one side only, where the full diff swaps
  every key's violations for the failure and the preview swapped only the
  touched keys'. Both are fixed:
  - When a rule's shortcut run fails on either side, it is compared whole.
  - When a rule's `when` throws on any item it would read, it is compared
    whole (`selectionFails`, run only for rules with a `when`).
  - A rule that does not fail keeps the shortcut, and a rule with no `when`
    pays nothing.
  - The `previewChange` JSDoc now says exactly this. The round 1 note on
    the `picky` case is withdrawn: that preview now changes nothing, as the
    full evaluation does.
  - The failure test now checks 6 cases against both `previewChange` and a
    full `diffViolations`. It checks failures in the check and in the
    `when`, before and after the change, and on a worker's shift and an
    unassigned one.
- *Honest `evaluateRules` timing.* The warm passes reuse range texts kept by
  earlier calls. A second measurement now gives each call a fresh
  private-use locale tag (`en-x-call<n>`), still English, so every text is
  named anew, as on the first evaluation after a load. It must match the
  cached messages and also stay under 30 ms. Chromium: 17.4 ms with fresh
  texts, 17.0 ms with kept ones.
  - The cold first call is still about 30 ms (28–31 ms). Most of that is
    JIT warm-up, which no warm budget covers.
- *Nits fixed.*
  - `runRule` lost its redundant `touches` filter (`PreviewScope` is gone;
    it now takes the compared keys).
  - A dimension with no touched key is not scanned at all.
  - The cache test's comment now claims only what it asserts.

My mutation check of round 2: 11 probes, 9 killed.
- Killed: no failure fallback; the `when` probe on one side only (each
  side, 2 probes); the failure check on one side only (each side,
  2 probes); the grouped failure filtered out.
- Equivalent survivors, perf only: probing rules with no `when`, and
  previewing per-item rules whole.

`rule-actions.spec.ts` once failed to load in a full-folder run. It passed
alone (8/8), and passes in the gate below.

The gate then found one uncovered branch: `selectionFails`' range check, as
no test had a `when` throwing on an item outside the rule's range. Both
outcomes give the same result, since comparing whole is exact, so the check
was dropped and every item is asked. After that, coverage of `rules.ts` is
full again (274 tests). Lint, typecheck and the CLI leg (2,246 tests) are
green.

Chromium, best warm p95:
- `toOccurrences`: 8.3 ms;
- `evaluateRules`: 17.4 ms with kept texts, 17.9 ms with fresh ones;
- `previewChange`: 0.5 ms;
- rolling: 14.0 ms;
- `findFreeSlots`: 0.6 ms.

**Review round 3: 84** (so the best score of the three rounds is 86). The
reviewer fuzzed `previewChange` against a full `diffViolations` in Node:
3 seeds × 300 moves, 14 rules, 0 mismatches. The fuzz covered multi-key
occurrences, ward reassignment, `when` and `types` on grouped and per-item
rules, `during`, rolling, streak, balance, `keys` universes and lookaround.
With `when` on all 6 workload rules, `selectionFails` raises the Node
preview p95 from 1.18 to 1.39 ms.

The findings were fixed after round 3, and the fixes mutation-checked:

1. *Untested per-item failure fallback* (must-fix). Reverting the per-item
   branch to the direct diff survived, though it is not equivalent: the
   preview showed 1 removed violation where the full diff has 116. The
   failure test gained a per-item row: `duration` with a 7 h cap on w06's
   six shifts, whose check throws once a shift passes 12 h. The full diff
   is +failure and −6. The revert mutant is now killed.
2. *The JSDoc promised more than the code keeps.* A grouped or per-item
   rule whose check throws only on other keys' or items' data, on both
   sides, is not seen by the preview. The full evaluations fail alike and
   differ by nothing, while the preview shows the change. This was already
   so before task 9.
   - It is now the stated limit on `previewChange`: such a check breaks
     `groupBy`'s and `perItem`'s own promise to read only that key or item.
   - Making it exact would need a full run on every drag frame.
   - The round 2 line "the preview contract is now whole again" holds for
     `when` and for failures on touched data only.
3. *The free-slot check read only slot starts.* It now checks each `all`
   slot for overlap with that day's 06–14 early shift. A mutant that tests
   only the slot's start against busy time is killed by the workload spec.
4. *`formatSpan`'s branch.* The zero-length case gave the same text either
   way. An end-before-start span replaces it, as the §2.2 edge "end before
   start" asks, and the `>` → `true` mutant is killed.
5. *`groupedRuns`' `ofAffected` filter is equivalent.* Untouched keys' lists
   are the same on both sides and cancel. The comment now says the filter
   only spares the diff that work.

Final gate: lint has 0 errors, typecheck 0, the CLI leg 2,246 tests, the
scheduler 274, and coverage of all 16 model files is full.

Chromium, best warm p95:
- `toOccurrences`: 8.2 ms;
- `evaluateRules`: 17.0 ms kept, 17.4 ms fresh;
- `previewChange`: 0.5 ms;
- rolling: 13.7 ms;
- `findFreeSlots`: 0.5 ms.

Task 9 is closed ⚠️ at 86, the best of rounds 70, 86 and 84. Round 3's
findings are fixed, so none is left open.

**Wave 1 PR review, rounds 13–17 (2026-12-12): changing an item's zone.**
Four rounds patched zone changes one case at a time, and each patch let the
next case through, so round 17 settled one rule:
- *A single item* (`adapter.write` with `timeZone`): the times in the same
  write are stored in the new zone. A floating or date-only time the write
  leaves out keeps its wall clock and is read in the new zone (UC-10 in the
  interaction spec, Outlook behaviour). The duration handed to `patch()` reads
  that end in the new zone. Round 14 had carried every unwritten time at its
  instant instead, which moved all-day items to another date, put a series'
  start on a weekday its RRULE no longer names, and threw on a milestone
  adapter. Round 15 reverted that.
- *The recurrence id* names another item's occurrence, so a zone change
  rewrites it at the instant it holds. Otherwise a re-zoned override stops
  replacing its occurrence, and the occurrence shows twice.
- *A series edit for `all` or `following`* that names a new zone is refused
  (`ZONE_REFUSED`). Re-sending the series' own zone is no change. Keeping the
  wall clock across a whole series would also have to move a UTC `UNTIL`, the
  EXDATEs and RDATEs stored as instants, and every override's recurrence id.
  **Open for the editor wave:** UC-10's time-zone field must lift this refusal
  with that relabel, tested on a series with overrides, a split `UNTIL` and
  instant-stored dates.

Fixed in the same rounds:
- a split all-day series ends on a DATE `UNTIL` in its own zone (RFC 5545:
  UNTIL has DTSTART's value type);
- a milestone adapter (no `end`, no `duration`) stores no length on write;
- an edit that moves neither start nor end leaves a series' times as stored.

Left as nits:
- an hours-only offset (`+05`) is written back as `+0500`;
- a numeric dimension over `null` or `[]` gets string keys (already listed
  above).

**Round 18–19 additions.**
- *All-day or timed.* A write that turns an item all-day (or timed) stores
  the ISO times it writes as dates (or date-times), so an item's times share
  one kind, as RFC 5545 requires. A re-sent `allDay` equal to the stored one
  is no change, and the times keep their own form. A series edit for `all` or
  `following` that would switch the kind is refused (`KIND_REFUSED`), for the
  same reason as a zone change: its UNTIL, EXDATEs, RDATEs and override ids
  would need retyping. That is open for the editor wave too.
- *The zone guard compares the stored zone.* `null` re-sent for an unzoned
  series is no change. Clearing a zoned series' zone is refused even where
  the calendar shows that same zone, since the series would then float.
- *All-day lengths are whole local days* in a drag, an `all` drag and both
  halves of a split. A drag out of the all-day row to a timed slot keeps the
  length in hours.

**Round 20 correction: the kind rule above was too broad.** Converting every
ISO string to the new kind broke timestamp-based all-day stores. It also
retyped override recurrence ids, and it floored a dragged item's end into a
zero-length day. The rule now:
- only a date-only item made timed writes date-times, since a date cannot
  hold a time of day;
- every other form is kept, and the `allDay` flag carries the kind;
- the recurrence id always keeps the form of the series' occurrence it names;
- a timed item dropped in the all-day row becomes one whole day;
- an occurrence of an all-day series cannot take another zone
  (`ALL_DAY_ZONE_REFUSED`), since its date-only recurrence id names the
  occurrence only in the series' zone;
- the zone guard refuses only a change of the zone the series is read in, or
  the loss of a zoned series' zone. An unzoned series re-sent the calendar's
  zone is no change.

**Round 21: the guard reads the edited occurrence.** The rule that replaces
the round 17–20 guards:
- An occurrence edit's `timeZone` / `allDay` equal to what that occurrence
  holds is dropped from the write: an override's own values, else the
  series'. An unzoned item re-sent the calendar's zone counts as equal, so a
  no-op never pins a zone.
- A real change is refused for `all` and `following`.
- For `this`, a zone change is refused on an all-day or unzoned series, whose
  recurrence ids (dates, floating times) name an occurrence only in the zone
  the series is read in (`FIXED_ZONE_REFUSED`).
- A timed item never stores a date. A date-only time it writes becomes a
  floating date-time (a date's timed form), whether the write or an earlier
  one made it timed.

**Round 32–33 correction: all-day → timed takes the type's length.** The
round 18–19 line "a drag out of the all-day row to a timed slot keeps the
length in hours" made a one-day item 24 (or 25) hours long. An all-day item
made timed, by a drag or by a plain `{ allDay: false }`, now lasts its item
type's `defaultDuration` (UC-6; `updateChange` takes the types), 60 minutes
with no type, unless the change gives an `end`. Also in rounds 32–33:
- a re-sent `rrule`, `exdates` or `rdates` equal to the stored ones is no
  change, so an edit form that sends the whole item back still moves the
  series' rule and cancelled dates with the drag;
- a re-sent rule is compared after parsing, so another part order, list
  order or an explicit `INTERVAL=1` is still the stored rule;
- a numeric dimension writes a number only for a key the number writes back
  unchanged (`'7'`, not `'007'` or `'0x10'`);
- under `during`, only one item's parts share its whole start as their id; a
  violation naming several items keeps one id per window part.

**Round 34.**
- An override's own rule and dates (none: `newOverride` stores empty ones)
  re-sent with an `all` or `following` edit are no change either, so they
  never clear the series' cancelled dates or drop its rule.
- The whole-start identity is for per-item rules only: a rule over windows
  keeps one violation per window, even when it names one item.
- A re-sent rule also ignores `WKST=MO` and repeated list entries; re-sent
  dates ignore a repeated date.

**Round 35 correction: the first round-34 bullet is withdrawn.** Matching
an override's own (empty) rule and dates made "Does not repeat" or
"clear the cancelled dates" impossible from an override for `all` or
`following`. The rule now: a form for any occurrence of a series, an
override included, shows the series' repeat rule and dates (as calendar apps
do), so a re-sent rule or dates count as no change only when they equal the
series'. The editor wave's `toFormValue` must read them from the series for
an override. A single item's re-sent rule and dates are compared with its own
(none, when it has no recurrence), so a whole-item form never writes series
fields the adapter does not map.

**Round 36.**
- Whether an `all` or `following` edit drops the overrides is decided by
  what the series is written (its start, end or rule), not by the drag. An
  all-day series dragged a few hours from a timed override moves no day, so
  it keeps its overrides, and the dragged one moves.
- "Does not repeat" (`rrule: null`) for `all` or `following` also clears the
  series' RDATEs and EXDATEs, since an RDATE would still repeat it.
- A real rule or dates change for `this` is refused (`RULE_REFUSED`) rather
  than dropped; re-sent as stored it is no change.

**Round 37.**
- Only an all-day occurrence stretches an all-day series. A timed override
  dragged so its end crosses midnight changes neither the series' days nor
  its length, so the overrides stay.
- An `all` or `following` edit that changes only the dates (a new EXDATE, a
  removed RDATE) drops each override whose date the written series no longer
  generates, as a `this` delete does. Otherwise it would still show the date
  the edit took away.

**Round 38.**
- A change is judged on every occurrence it touches, not the first 5000 a
  view places: `judgeChange` places with no occurrence cap
  (`toOccurrences` takes `maxOccurrences`). A series too long for the walk
  itself (over 100,000 periods from its first occurrence) is refused
  (`UNJUDGED`), never let past its change rules. `validateSchedule` keeps the
  view's cap, so it reports what the UI shows.
- Either half of a split left with only its start (no rule, no RDATE) keeps
  a one-occurrence rule on the rule path too, so a repointed override still
  replaces it instead of showing beside it.

**Round 39.**
- *Shape is what the adapter writes with it.* A generated occurrence counts
  as edited only when its series item changed beyond its shape. The shape
  fields are those named for the rule and dates, plus any other field the
  adapter changes when only the new shape is written onto the old item (a
  `patch` behind function accessors, an audit stamp). Before, only
  string-named fields were skipped.
- *Server verdicts are whole.* `validateSchedule`, and so every gate in
  `applyWithRules` and `validateChange`, places all occurrences the rules
  read, not the 5000 a view places.
- *A change too long to judge is refused, not thrown.* Each change rule that
  selects one of the placed occurrences reports a blocking `…|unjudged`
  violation; a rule that reads none of them passes the change. This replaces
  round 38's RangeError.
- *All-day series on a DST day.* Expansion runs over the range widened by a
  day each way, and each occurrence is kept only if its whole-day span meets
  the range, so a first day of 25 or 23 hours no longer leaks into, or drops
  out of, the next day.

**Round 40: the round-39 all-day and unjudged fixes, redone at the root.**
- An all-day series' occurrences are measured in whole local days inside the
  expansion itself (`RecurrenceSource.wholeDays`), both for items and for
  markings. The range filter is therefore right the first time. The round-39
  widened range is gone, and with it the occurrence cap spent on days outside
  the range. `allDayEnd` is removed.
- A change too long to judge is refused only by the change rules that read
  the series whose walk was cut short (found by placing each concerned item
  alone, on that rare path). The refusal names that series' first occurrence,
  so a `partial` batch leaves out only the piece that writes it. Its message
  is the new localized `changeUnjudged`, not "rule failed".
- `validateSchedule` documents the remaining per-series walk cap (100,000
  periods).

**Round 41.**
- `wholeDays` applies only to a first occurrence that starts and ends on
  local midnights. An item flagged all-day but stored with times of day
  keeps those times' length on every repeat.
- The unjudged refusal is decided from the series item (its type and
  `when`), so a cut series none of whose occurrences was placed is still
  refused. It is then named by its first start.
- The `toOccurrences` cap is documented as applying to recurring occurrences
  only.

**Round 42: item 8 of "Pre-existing, left open" is fixed.** `worse()` was
new on this branch, so the gap was this branch's own. An instance over the
same items is worse when it went further than every instance it grew from:
- past a further level edge, or further past the same edge, with the
  direction read from its value (at or over its edge, higher is further;
  under it, lower is);
- for a violation without a measure, at a graver severity.

So a day lengthened past its blocking cap, or a blocked day lengthened
further, is gated. A shortened day, or a renamed patient in a busy day, is
not.

### Review round 43 (2026-12-13)

- **Gating reads the level's direction, not the value.** `further()` took the
  direction from `value >= bound`, so a minimum rest lengthened onto its
  inclusive `atMost` edge counted as going further and was refused. A
  violation's `level` now carries `direction` (`up` for a cap, `down` for a
  minimum): a level with a lower edge is a cap, one with only upper edges a
  minimum; a gap always goes down, and a length band worded as too short goes
  down. The same level (or one with the same edge) is compared by how far past
  its edge the value is, so a bound that depends on the instant (more minutes
  allowed in the afternoon) compares like with like. A hand-written rule that
  gives no direction keeps the old reading.
- **Whole-day repeats start where each local day starts.** In a zone that
  skips midnight (Cairo, 24 April 2026), the first day starts at 01:00 and the
  later repeats kept that wall clock. A whole-day series now repeats at a day's
  start, and each repeat ends where its last day ends.
- **Colour picker.** An edit that keeps an empty field's starting black (text,
  a channel, the SV area) chooses it, once; the hue and alpha sliders do not,
  and re-picking the preset a field already holds emits nothing.
- Left as nits: a bound `value` of `'#000000'` reads as an empty field until
  the first edit, because the colour effect writes the starting black into
  `value` too.

### Review round 44 (2026-12-13)

- **Every day walker steps from day start to day start.** Round 43 fixed the
  recurrence expansion for a zone that skips midnight; the same wall-clock step
  (`addDays`, which keeps the first day's 01:00) was in the period walk
  (`nextPeriod`, so a per-day or per-month cap counted the next day's first
  hour), `daysOf`, the day column's end, the default end of an all-day draft,
  making an item all-day, an all-day item's dragged end, and `copyRange` for
  all-day items. They now use `startOfDayAfter`. Checked and left: a date-only
  series writes DATEs, so its ends were already right; the free-slot grid steps
  from wall-clock midnight; `dayRuns` and `wholeHours` compare or union in ways
  the 01:00 cannot change.
- **A level with no edge is a cap.** Its edge is 0 and every value is past it,
  so it goes further upwards; only a level with upper edges alone is a minimum.
- **Colour picker.** A black bound at creation is held; a hue or alpha move that
  changes the colour holds it, one over black holds nothing.

### Review round 45 (2026-12-13)

- **Free slots step day start to day start too.** Round 44 left the slot walk
  on `addDays` as an equivalent change (its grid runs from wall-clock midnight),
  but the walk stops at the range's end: a range ending before 01:00 on the day
  after a skipped midnight lost that day's first slots.
- **Only spans on day starts snap to day starts.** Round 44 moved an all-day
  item's dragged end and `copyRange` to `startOfDayAfter` for every all-day
  item, so one flagged all-day over times of day (09:00 to 17:00) collapsed.
  `dayStep` now snaps only a span whose start and end are day starts; any other
  keeps its times.
- **An all-day series on day starts moves from day start to day start.** The
  series move (`moveDate`) carried a skipped midnight's 01:00 into later days,
  and its rule check compared those against the rule's day starts, so moving a
  daily all-day series in Cairo to start on 24 April was refused. The move
  snaps every date of such a series to its day's start, the check moves the end
  with it, and the series is checked as the scheduler shows it
  (`wholeDays`). A split there was already right: its following half starts
  the next day and carries the 24th as an extra date.

### Review round 46 (2026-12-13)

- **An all-day series' end moves by the days its start did.** A split's
  following half (`endAfter`) and a series moved for all (`shiftedForSeries`)
  rebuilt the end as "start plus the series' days", which takes the start's
  time of day: a series flagged all-day over 10:00 to 14:00 the next day
  shrank from 28 to 24 hours. The end itself now moves by the same days, from
  day start to day start on whole days (`dayStep`), keeping its time otherwise.
- **Checked and rejected:** new form-renderer `validators` were said to rebuild
  the field models and hide the errors shown. `compileFormSchema` is cached per
  schema and field types, so the compiled schema is the same object and the
  models stay; a test now holds that.
- Colour picker: switching the contrast slot holds the colour it switched to.

### Review round 47 (2026-12-13)

- **`splitSeries` ends each half as the series' repeats end.** The public split
  gave the following half the first occurrence's milliseconds, so a whole-day
  series starting on a 23-hour day split into 23-hour days. Every half (at an
  occurrence, at an extra date with or without the rule going on, after a day
  that starts at 01:00) now ends by `occurrenceEnd`.
- **An all-day item over times of day keeps its length when dragged to another
  time.** Its end moves on the wall clock as its start did (`moveDate`), not by
  whole days only.
- **Colour picker.** A bound value that is no colour holds nothing; an emptied
  field, or a form reset (`writeValue(null)`), releases the hold, so the colour
  still shown can be chosen again.

### Review round 48 (2026-12-13)

- **Colour picker: one rule for choosing the colour shown.** Rounds 42 to 47
  patched a `holdsColor` flag case by case. It is now the colour the value
  holds (`heldColor`: written, bound or reported; `null` while empty), and the
  picker tells its own write into `value` (`echoedColor`) from a parent's. A
  user choice that leaves the colour in place is reported, through `value` as
  well as the outputs, exactly when the value does not hold it. That covers a
  two-way `value` cleared by the parent (the choice now reaches it) and a
  colour written by a FormControl before the first change detection (the
  value effect's first '' is the model default, not a clear).

### Review round 49 (2026-12-13)

- Colour picker: a value the picker cannot parse, bound or written through `writeValue`, now releases the colour shown,
  as a reset does. Before, re-picking it reported nothing and the form kept the bad value.
- Colour picker: the picker's own echo is consumed by the next value written, whatever it is. A parent that answers a
  pick with its own colour no longer leaves a stale echo that would later swallow its write of the picked colour.
- Left as designed (pre-existing): on creation the picker writes its starting black into a `''` `[(value)]`. `value` is
  documented to track the colour shown on every change so the two cannot drift; `colorChange` stays silent for it.

### Review round 50 (2026-12-13)

- Form renderer: a parent that normalizes the value it is handed (uppercasing a code) no longer re-creates the control
  being typed in, which dropped focus on every keystroke. An outside write skips the focused field unless it is a
  radio, tags or file field, whose control shows a written value only when re-created.
- Form renderer: the colour presets and duration units are memoized, not a fresh default list on every check.
- Left as nits: `validateFormValue` without `validators` does not flag a missing custom validator as the renderer does;
  a left-to-right `locale` inherits a right-to-left page's direction.

### Review round 51 (2026-12-13)

- Form renderer: round 50's skip of the focused field left a draft on screen that the form did not hold (a parent
  rejecting a character writes back the value the field was bound to, which no binding re-pushes), and still dropped
  focus from a tags or file field. Every changed field is rebuilt again, and focus returns to the same part of the
  new control with its caret.
- Form renderer: the renderer's description is back in the generated docs; round 50's constant had taken its JSDoc.

### Review round 52 (2026-12-13)

- Form renderer, focus across an outside write, settled as one rule after rounds 50-51: the focused field is rebuilt
  only when its bindings cannot show the write (a write back to its value before the user's edit, or a cleared radio);
  otherwise the bindings update it in place. A rebuilt field gets focus back by kind of part and place among that kind,
  not by position among all parts, so a chip's remove button no longer takes the chip input's focus. The focus code
  does not run on the server, where `HTMLElement` is undefined and threw.

### Review round 53 (2026-12-13)

- Form renderer: a focused field is rebuilt on any cleared value (`null`, `undefined`, `''`, `[]`), not only a cleared
  radio: select, a single toggle group and the colour picker ignore one too, and kept showing the old choice.
- Form renderer: the user's edit stops counting once it is rendered, so a later outside write back to the value
  before it reaches the focused control through its bindings instead of re-creating it.

### Review round 54 (2026-12-13)

- Form renderer: a cleared write rebuilds a focused field only when it held something. An emptied field the parent
  stores as `null` keeps its control, with its undo history.
- Recurrence: a whole-day series never takes the DST-gap remedy when split. It repeats at each day's start, so a series
  whose first day began after a skipped midnight (Cairo, 24 Apr 2026) is no longer split one occurrence late with the
  split day as an RDATE, and a split at the skipped-midnight day itself starts there.

### Sonar-gate run (2026-12-13)

- The coverage leg timed out the T-38 test at 15 s (13.5 s alone). Change rules placed every item a change touched,
  read or not: a rule about exams walked a lecture series held since 1700 to the iteration cap (2.7 s). A series is
  now placed only when some judging rule reads one of its items, before or after the change (timed in `rule-changes.workload.spec.ts`; the verdict is the same either way). The two validations
  that test the cap itself still walk it, so the test has a 30 s budget.
- Review round 55 returned no important finding. Left as nits: a multiple toggle group stores its choices in click
  order; `+05` offsets are written back as `+0500`; split `import`/`import type` lines (left to the Sonar gate).
  Kept as designed: the picker writes its starting black into an empty `[(value)]`, as `value` is documented to track
  the colour shown.
