# Scheduler — Time, Recurrence & Layout Library — Spec

> # ✅ NO PREREQUISITES
>
> This spec is self-contained and can start immediately. It depends on no other
> spec in this set (`specs/large-components-index.md`).
>
> It creates only new, pure files under `packages/components/lib/scheduler/`.
> No component, no template. `scheduler-views-spec.md` and
> `scheduler-interaction-and-editing-spec.md` build on it.

**Status:** done (tasks 1-8; SonarQube deferred to the lead's wave gate)
**Scope:** zoned date arithmetic, RFC 5545 recurrence (RRULE / EXDATE / RDATE /
overrides), iCalendar import/export, localized recurrence text, event layout
(time-grid overlap packing, month-row bar packing).
> **⚠️ Revision 2 (2026-12-04, afternoon).** The maintainer asked for a
> scheduler that works with the developer's own data (shift rosters,
> timetables, bookings), not a fixed event type. Two things changed here, and
> both are marked inline below, with the original text kept:
> 1. `SchedulerEvent` is **no longer the data model**. It is only the default
>    shape for simple mode. Recurrence functions take a neutral
>    `RecurrenceSource` instead (§3.1); the adapter that produces it from any
>    `T` lives in `scheduler-model-and-rules-spec.md`.
> 2. **Layout (UC-14, UC-15, T-16, T-17, task 7) moved** to
>    `scheduler-model-and-rules-spec.md`, which lays out the developer's own
>    occurrences and adds per-key lanes.

**Source plan:** `specs/ideas-backlog-2026-08-19.md` §1 Tier A item 4;
maintainer decisions 2026-12-04: **full RRULE**, **display zone + per-event
zone**, views day / week / work-week / custom N-day / month / year / agenda.

---

## 0. What already exists (verified 2026-12-04)

| Claim | Verified state |
|---|---|
| Date math helpers exist in lib | ⚠️ **No.** There is no addDays / startOfWeek / ISO-week / week-start helper anywhere in `lib/`. Only private inline helpers: `calendar.component.ts:263-272` `parseDate`, `:346` `isSameDay`; `calendar-heatmap.component.ts:28-35` UTC `weekdayOf`. |
| Time-zone handling exists | ⚠️ **No.** The only `timeZone` use is a hard-coded `'UTC'` for time-of-day formatting (`time-picker.component.ts:198`, `time-picker.format.ts:82`). |
| Recurrence exists | ⚠️ **No.** No rrule/recurrence code anywhere. |
| Locale data has first day of week | ⚠️ **No.** `lib/i18n/calendar.locales.ts:11-24` holds `monthNames`, short Sunday-first `dayNames`, labels; no week start, no long day names. `ui-calendar` takes `weekStartsOn` as an input (default 0). |
| `Intl` formatting wrappers | ✅ `lib/i18n/i18n.utils.ts:137` `formatDate`, `:164` `formatRelativeTime`, `:181` `localeDigits`. |
| Backlog said scheduler needs `time-picker` | ✅ `time-picker` now exists (`ui/time-picker`, `value = model<string|null>` `HH:mm`). The prerequisite `form-controls-small` is satisfied. |

**Conclusion:** every piece of this spec is new. It is pure TypeScript with no
Angular dependency, which makes it the highest-value thing to test exhaustively
before any pixels exist.

---

## 1. Product Manager section

### 1.1 Business logic

The scheduler must answer, correctly for any user anywhere:

1. **"What wall-clock time is this instant in zone Z?"** and the reverse,
   including the hour that does not exist (spring-forward) and the hour that
   happens twice (fall-back).
2. **"Which occurrences of this repeating meeting fall in this week?"** —
   for RFC 5545 rules such as "every 2nd Tuesday", "last weekday of the month",
   "every 2 weeks on Mon/Wed until June", minus cancelled dates, plus moved
   occurrences.
3. **"How do overlapping events sit side by side?"** in a day column, and
   "which multi-day bars go in which lane of a month row, and how many are
   hidden behind '+3 more'?"
4. **"Import this .ics from Outlook/Google; export ours back."**
5. **"Describe this rule in words"** — "Every 2 weeks on Monday and Wednesday,
   until 30 June 2027" — localized.

### 1.2 Why the customer wants this

These are the parts every team gets wrong when hand-rolling a calendar: DST
bugs that move a 9:00 meeting to 10:00 twice a year, recurrence expansions that
drift, overlapping events drawn on top of each other. Today the workaround is
`rrule` + `luxon`/`date-fns-tz` + a layout written by hand — three runtime
dependencies, which this library promises not to need. Shipping these as
tested, pure functions (usable without the component, e.g. on a Node server to
compute reminders) is a feature in itself.

### 1.3 Use cases — definition of done

| ID | Use case |
|---|---|
| UC-1 | A developer converts an ISO instant to wall-clock parts in any IANA zone (`zonedParts(instant, 'Asia/Jerusalem')`) and back (`fromZoned(parts, zone)`), getting the correct result across both DST transitions of the zone. |
| UC-2 | A nonexistent local time (02:30 on spring-forward day) resolves forward per RFC 5545 (to 03:30); an ambiguous one (01:30 on fall-back) resolves to the **first** occurrence; both are documented. |
| UC-3 | `addDays`, `addMonths` (clamping 31 Jan + 1 month → 28/29 Feb), `startOfDay`, `startOfWeek(date, weekStart)` and `isoWeek` are correct in a given zone and preserve wall-clock time across DST ("same time tomorrow" stays 09:00). |
| UC-4 | `weekStartFor(locale)` returns the locale's first day of week (`en-US` → Sunday, `de` → Monday, `he` → Sunday, `ar-EG` → Saturday) using `Intl.Locale` week info when available and a built-in fallback table otherwise. |
| UC-5 | `parseRRule` / `formatRRule` round-trip every RFC 5545 RRULE part the library supports (§3.1), and reject malformed rules with a typed error naming the bad part. |
| UC-6 | `expandRecurrence(event, window, zone)` returns exactly the occurrences RFC 5545 defines for FREQ = DAILY/WEEKLY/MONTHLY/YEARLY with INTERVAL, COUNT, UNTIL, BYDAY (incl. ordinals `2TU`, `-1FR`), BYMONTHDAY (incl. negative), BYMONTH, BYSETPOS, WKST — verified against the RFC's own examples (§4.3.10 / §3.8.5.3). |
| UC-7 | Occurrences keep their **wall-clock time in the event's zone** across DST (a 09:00 New York weekly meeting is 09:00 NY every week, and shifts in Jerusalem time when the two zones' DST dates differ). |
| UC-8 | EXDATE removes occurrences; RDATE adds them; an override event (same `seriesId`, `recurrenceId` = original start) replaces the generated occurrence, including when it moves to another day or out of the window. |
| UC-9 | Splitting a series at an occurrence ("this and following") yields the truncated original (UNTIL set just before) and a new series starting at that occurrence, with COUNT recomputed when the original used COUNT. |
| UC-10 | Expansion of an unbounded rule over a window is bounded: it never iterates past the window end, and a hard cap (default 5,000 occurrences per call) stops pathological rules with a `truncated` flag. |
| UC-11 | `describeRRule(rule, locale)` produces a readable sentence in English and Hebrew at minimum, with a locale-dictionary extension point for others. |
| UC-12 | `parseICS(text)` imports VEVENTs (SUMMARY, DESCRIPTION, LOCATION, DTSTART/DTEND/DURATION with TZID or UTC or floating, all-day DATE values, RRULE, EXDATE, RDATE, RECURRENCE-ID, UID, CATEGORIES, ORGANIZER/ATTENDEE as display data), with line unfolding and escaped text, and reports unsupported components without throwing. |
| UC-13 | `toICS(events)` exports a valid VCALENDAR that re-imports to identical events (`parseICS(toICS(x))` equals `x`) and that Outlook/Google accept (RFC-conformant folding at 75 octets, CRLF, escaped text). |
| UC-14 | ⚠️ **Moved** to `scheduler-model-and-rules-spec.md` UC-18 (revision 2). Original text: `layoutDayColumn(events, day, zone)` assigns each timed event a column and column span so that overlapping events never overlap visually and each uses the most width it can (expand right when free). |
| UC-15 | ⚠️ **Moved** to `scheduler-model-and-rules-spec.md` UC-18 (revision 2). Original text: `layoutMonthWeek(events, weekStart, zone, maxLanes)` assigns multi-day and single-day items to lanes in a week row, splits bars at week boundaries with continuation flags, and reports the hidden count per day ("+N more"). |
| UC-16 | All functions are pure and Angular-free: they run unchanged in Node (verified by a test file that imports them without TestBed). |

### 1.4 Explicitly out of scope

- Any component, template or styling (next two specs).
- Shipping a time-zone database. Zones come from the platform's `Intl`
  (`Intl.supportedValuesOf('timeZone')`); a zone the platform lacks throws a
  typed error.
- FREQ = SECONDLY / MINUTELY / HOURLY, BYWEEKNO, BYYEARDAY, BYHOUR/BYMINUTE/
  BYSECOND (rejected with a typed "unsupported" error, not silently ignored).
- VTODO, VJOURNAL, VALARM (reminders), VFREEBUSY, iTIP/iMIP (invitations,
  replies), CalDAV sync.
- Non-Gregorian calendar systems (Hebrew/Islamic calendars). Display of
  localized names is fine; recurrence is Gregorian.

---

## 2. QA section — tests are written FIRST

> **The agent must write every test in this section before writing any
> implementation code.**

Real-shaped inputs: real IANA zones with real DST dates (America/New_York,
Europe/London, Asia/Jerusalem, Australia/Lord_Howe for its 30-minute shift,
Pacific/Chatham, Asia/Kolkata for no-DST), the RFC's own RRULE examples, an
actual Outlook export and an actual Google Calendar export (sanitized,
committed under `lib/scheduler/__fixtures__/`).

### 2.1 Traceability

| Test ID | Test name | Proves | Type |
|---|---|---|---|
| T-1 | `zonedParts/fromZoned round-trip every hour across both DST transitions of 5 zones` | UC-1 | unit |
| T-2 | `nonexistent time shifts forward, ambiguous time takes the first offset` | UC-2 | unit |
| T-3 | `addDays keeps 09:00 across DST; addMonths clamps month ends; startOfWeek honours weekStart 0/1/6` | UC-3 | unit |
| T-4 | `isoWeek matches ISO 8601 for year-boundary dates (2020-12-31 → W53, 2021-01-03 → W53, 2024-12-30 → 2025-W01)` | UC-3 | unit |
| T-5 | `weekStartFor returns Intl weekInfo when present and the fallback table when absent` (stub `Intl.Locale.prototype.getWeekInfo`) | UC-4 | unit |
| T-6 | `parseRRule/formatRRule round-trip; malformed and unsupported parts raise RRuleError with the part name` | UC-5 | unit |
| T-7 | `expandRecurrence matches every RFC 5545 §3.8.5.3 example the library supports` (table-driven; the expected lists are copied from the RFC text, cited in the fixture) | UC-6 | unit |
| T-8 | `weekly NY 09:00 stays 09:00 NY across March/November; its Jerusalem rendering shifts in the gap weeks` | UC-7 | unit |
| T-9 | `EXDATE removes, RDATE adds, override replaces and can move out of the window` | UC-8 | unit |
| T-10 | `splitSeries at occurrence k: UNTIL-based and COUNT-based originals both produce the same union of occurrences as before` | UC-9 | unit |
| T-11 | `unbounded DAILY over a 1-week window yields 7; a rule matching nothing (FEB 30) terminates and reports truncated=false within the iteration cap` | UC-10 | unit |
| T-12 | `describeRRule en/he for a representative rule set` (daily, weekdays, every 2 weeks Mon+Wed, monthly 2nd Tue, last day of month, yearly, count, until) | UC-11 | unit |
| T-13 | `parseICS imports the committed Outlook and Google fixtures` (assert titles, zones, rules, exdates, all-day, override linkage) | UC-12 | unit |
| T-14 | `parseICS unfolds lines, unescapes \\, \\; \\n, and reports VTODO/VALARM as skipped` | UC-12 | unit |
| T-15 | `toICS output folds at 75 octets (multi-byte safe), uses CRLF, and parseICS(toICS(x)) deep-equals x` | UC-13 | unit |
| T-16 | ⚠️ **Moved** to the model spec T-19 (revision 2). `layoutDayColumn: no two placed rects intersect; free space expands right` (classes: no overlap, chain A–B–C where A∩C=∅, full nest, 20 identical starts, zero-length event) — checked by a rect-intersection invariant, plus exact columns for the small cases | UC-14 | unit |
| T-17 | ⚠️ **Moved** to the model spec T-19 (revision 2). `layoutMonthWeek splits bars at week edges with continuation flags and counts hidden items per day` | UC-15 | unit |
| T-18 | `node-only import: every lib/scheduler module loads and runs in plain vitest node env without Angular` | UC-16 | unit |
| T-19 | Property test: 300 random rules (fresh seed per run, seed logged) — every occurrence satisfies the rule's BY* filters and lies within [DTSTART, UNTIL]; expansion over [a,c] equals expansion over [a,b] ∪ [b,c] | UC-6, UC-10 | unit |

### 2.2 Edge cases the tests must sample

Leap day DTSTART with YEARLY; BYMONTHDAY=31 in 30-day months (skipped, per
RFC); BYSETPOS=-1 with BYDAY=MO..FR (last weekday); WKST affecting
`FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,SU` (the RFC's own WKST example); UNTIL given
as DATE vs DATE-TIME vs UTC; all-day events (date-only, zone-less) never shift
across zones; floating times; events spanning midnight; events spanning a DST
transition (duration preserved in absolute time); 30-minute-offset zone;
`Intl.Segmenter`-independent (not needed here); an empty calendar; 10,000
events in a week for layout performance.

### 2.3 Performance (measured, not asserted by feel)

- `expandRecurrence` of 500 recurring series over a month: < 30 ms p95.
- `layoutDayColumn` of 200 events in one day: < 5 ms p95.
- `layoutMonthWeek` of 1,000 events in a 6-week month view: < 20 ms p95.
- Each as best-of-3 passes with all passes logged (house convention).

### 2.4 Coverage

100% lines and branches for `lib/scheduler/**`.

### 2.5 Mutation check (before Done)

Break one at a time and confirm a red test: resolve ambiguous time to the
second offset; skip negative BYMONTHDAY; ignore WKST; apply EXDATE by date only
(ignoring time); let layout use `<` instead of `<=` for touching events (an
event ending 10:00 and one starting 10:00 must **not** overlap); fold ICS at 75
characters instead of octets.

---

## 3. Architecture section

### 3.1 Usability — public API

```ts
import {
  zonedParts, fromZoned, addDays, addMonths, startOfWeek, isoWeek, weekStartFor,
  parseRRule, formatRRule, expandRecurrence, splitSeries, describeRRule,
  parseICS, toICS, layoutDayColumn, layoutMonthWeek,
  type SchedulerEvent, type Occurrence, type RRule, type ZonedParts,
} from './lib/scheduler';

const weekStart = weekStartFor('de');                      // 1
const occ = expandRecurrence(events, { start, end }, 'Europe/Berlin');
const placed = layoutDayColumn(occ, day, 'Europe/Berlin');  // [{ occurrence, column, columns, span }]
```

**⚠️ Revision 2 — what this library takes as input.** Recurrence and zone
functions never see the developer's type. They take:

```ts
export interface RecurrenceSource {
  /** Identifies the series; the model spec's adapter supplies it from the developer's id. */
  seriesId: string;
  start: number;          // epoch ms
  end: number;            // epoch ms, exclusive
  allDay: boolean;
  timeZone: string;       // zone the wall-clock rule is evaluated in
  rrule?: string;
  exdates?: number[];
  rdates?: number[];
}
export interface RecurrenceOverride { seriesId: string; recurrenceId: number; start: number; end: number; ref: unknown }
export function expandRecurrence(sources: RecurrenceSource[], overrides: RecurrenceOverride[],
  window: { start: number; end: number }, opts?: { maxOccurrences?: number }):
  { occurrences: { seriesId: string; originalStart: number; start: number; end: number; override?: unknown }[]; truncated: boolean };
```

Wherever the rest of this spec says `expandRecurrence(event…)`, read
`expandRecurrence(sources…)`. `SchedulerEvent` below stays as the **default
simple-mode shape** (`SCHEDULER_EVENT_ADAPTER` in the model spec maps it), and
`parseICS`/`toICS` keep producing and consuming it, because ICS *is* that shape.
`Occurrence<T>` moves to the model spec as a generic.

**The event model (original text, superseded as the model; kept as the default shape):**

```ts
export interface SchedulerEvent<TMeta = unknown> {
  id: string;
  title: string;
  /** ISO 8601. With an offset or Z = an instant. Date-only (`2027-03-14`) = all-day. */
  start: string;
  end: string;                       // exclusive
  allDay?: boolean;                  // inferred from date-only start when omitted
  /** IANA zone the event was authored in; recurrence keeps wall-clock time here. Default: the display zone. */
  timeZone?: string;
  /** RFC 5545 RRULE value without the `RRULE:` prefix, e.g. `FREQ=WEEKLY;BYDAY=MO,WE`. */
  rrule?: string;
  exdates?: string[];
  rdates?: string[];
  /** On an override: the series it belongs to and the original start it replaces. */
  seriesId?: string;
  recurrenceId?: string;
  calendarId?: string;
  color?: string;
  location?: string;
  description?: string;
  organizer?: { name?: string; email?: string };
  attendees?: { name?: string; email?: string; status?: 'accepted' | 'declined' | 'tentative' | 'needs-action' }[];
  editable?: boolean;
  meta?: TMeta;
}

export interface Occurrence<TMeta = unknown> {
  event: SchedulerEvent<TMeta>;      // the series or the override
  start: number;                     // epoch ms
  end: number;
  isRecurring: boolean;
  isOverride: boolean;
  /** Stable key: `${seriesId}::${originalStartIso}` — survives re-expansion, used for trackBy and edit scope. */
  key: string;
}
```

Supported RRULE parts: `FREQ` (DAILY/WEEKLY/MONTHLY/YEARLY), `INTERVAL`,
`COUNT`, `UNTIL`, `BYDAY` (with ordinals), `BYMONTHDAY`, `BYMONTH`, `BYSETPOS`,
`WKST`. Anything else → `RRuleError { part, reason: 'unsupported' }`.

### 3.2 Efficiency

See §2.3 budgets. Expansion is lazy per window (generator internally, array at
the boundary), starts from DTSTART but jumps whole periods arithmetically when
the window is far in the future (no iterating 10 years of daily occurrences to
render next week). `Intl.DateTimeFormat` instances are cached per zone (they
are the expensive part).

### 3.3 DX

- One import path, `lib/scheduler` (barrel `lib/scheduler/index.ts`).
- Errors are typed and say what to do: `RRuleError('BYHOUR is not supported;
  supported parts: FREQ, INTERVAL, …')`, `TimeZoneError('Unknown time zone
  "Europe/Jeruslem" — Intl.supportedValuesOf("timeZone") lists the valid ones')`.
- Every exported function has JSDoc with one example.

### 3.4 Implementation options

**Option 1 — `Temporal` API.**
Pros: the correct, standard model for zoned arithmetic; would delete most of
`zoned.ts`. Cons: not available in every browser the library supports, and a
polyfill would be a runtime dependency (forbidden). **The agent must check
current support at implementation time** (MDN/caniuse) and record the finding
in the build log; do not assume.

**Option 2 — `Intl.DateTimeFormat#formatToParts` offset resolution over
epoch-ms numbers.**
Pros: universal support, zero dependencies; the technique luxon and
date-fns-tz use; small (~150 lines). Cons: offset lookup costs a formatter call
(cached per zone, memoized per hour bucket); ambiguous/nonexistent handling is
on us — covered by T-1/T-2.

**Option 3 — Local `Date` only, zone as display decoration.**
Pros: trivial. Cons: wrong — fails UC-1/UC-7 and the maintainer's decision.
Ruled out.

**✅ Chosen: Option 2**, with internals written against a narrow
`ZoneOffsetProvider` interface (`offsetAt(epochMs, zone)`) so a Temporal-backed
provider can replace it later without touching callers.

**Layout sub-decision.** Time grid: the classic "sweep and pack into columns,
then expand right" algorithm (sort by start then longer-first; build overlap
clusters; greedy first-free column; each event expands across following
columns that are free for its whole span). Month rows: greedy lane assignment
sorted by (start, longer-first), ≤ `maxLanes` visible, remainder counted per
day. Both O(n log n).

### 3.5 Files

```text
packages/components/lib/scheduler/
  index.ts             # barrel
  types.ts             # SchedulerEvent, Occurrence, RRule, ZonedParts, errors
  zoned.ts             # offsets, zonedParts, fromZoned, add*/startOf*, isoWeek
  week-start.ts        # weekStartFor + fallback table (CLDR-derived, cited)
  rrule.ts             # parse/format RRULE
  recurrence.ts        # expandRecurrence, splitSeries, override merge
  rrule-describe.ts    # describeRRule + RecurrenceTextLocale (en, he)
  ics.ts               # parseICS, toICS
  layout.ts            # ⚠️ moved to the model spec (revision 2)
  __fixtures__/        # outlook.ics, google.ics, rfc5545-examples.ts
  *.spec.ts            # one per module
```

`lib/` files are folder-free by convention except shared families; a
`lib/scheduler/` folder mirrors how `lib/i18n/` and `lib/parsers/` are grouped.
**Check:** `sync-registry.ts` must pick up `lib/scheduler/*` as `libFiles` of
the scheduler component — verify with the "files[] covers disk" check from
`specs/ideas-backlog-index.md` item 6, and note
`reference_sync-registry-misses-lazy-lib-imports` (static imports only).

### 3.6 Risks

| Risk | Mitigation |
|---|---|
| Subtle RRULE semantics (BYSETPOS, WKST, negative indices) | Tests copied from RFC text (T-7) + property test (T-19) |
| Engine time-zone data differs across browsers/Node versions | Fixtures pick transitions stable for years; tests assert offsets the zone has held since 2010+ only |
| Infinite loops on impossible rules | Iteration cap independent of occurrence cap; T-11 |
| ICS from the wild is messy (Windows zone names like "Pacific Standard Time") | Map the Windows→IANA names that Outlook emits (CLDR windowsZones subset, cited) ; unknown TZID → treat as floating + warning in the result |
| Hebrew `describeRRule` grammar (ordinals, gender) | Locale functions, not string templates, for ordinal phrases; native-speaker review noted in log |

---

## 4. Task table (ordered = implementation order)

| # | Task | Proves | Status | Completed | Score | Retrospective |
|---|------|--------|--------|-----------|-------|---------------|
| 1 | Write failing tests T-1…T-5, T-18 (zoned math) and commit fixtures | UC-1…UC-4, UC-16 | ✅ Done | 2026-12-04 21:59 | 92 (gated with task 2) | Real 2026 transitions of five zones, hand-checked by two reviewers, made the tests potent. T-18 could not run in plain Vitest Node (the root config loads a DOM setup file); it proves Angular-freedom statically instead, logged in §5. |
| 2 | Implement `types.ts`, `zoned.ts`, `week-start.ts`; record Temporal support finding in the log | UC-1…UC-4 | ✅ Done | 2026-12-04 21:59 | 92 | Intl offsets with ±1-day candidate offsets resolve gaps and repeats per RFC 5545 in one small function. The first fallback table was CLDR-from-memory and wrong for AE/CN; it is now checked against the engine for every region. |
| 3 | Write failing tests T-6…T-11, T-19 | UC-5…UC-10 | ✅ Done | 2026-12-04 22:13 | 92 (gated with task 4) | All 35 RFC 5545 §3.8.5.3 examples as data, checked line by line against the RFC by the reviewer. The first property test reused the implementation's ordinal logic; it now compares against an independent day-by-day oracle with unordered BY* lists. |
| 4 | Implement `rrule.ts` + `recurrence.ts` (expansion, EXDATE/RDATE/overrides, split, caps) | UC-5…UC-10 | ✅ Done | 2026-12-04 22:13 | 92 | Three review rounds found real bugs (BYMONTH order, `COUNT=5=6`, a DST-gap split repeating at the wrong wall time); each was fixed for its class with a test. The window jump for uncounted rules keeps far-future windows cheap without walking from DTSTART. |
| 5 | Write T-12; implement `rrule-describe.ts` (en, he) | UC-11 | ✅ Done | 2026-12-10 09:28 | 92 (round 2) | Reading BY* lists as sets and naming only the dates a rule produces turned many special cases into one rule; the locale-function design let Hebrew inflect duals and ordinals. The Hebrew still needs a native speaker's review (§3.6). |
| 6 | Write T-13…T-15; implement `ics.ts` incl. Windows-zone mapping | UC-12, UC-13 | ✅ Done | 2026-12-10 09:28 | 92 (round 3, gated with tasks 7-8) | The `parseICS(toICS(x))` round trip found most export bugs (DST folds, UTC ends, escaping), and VTIMEZONE rules derived from Intl stay right past the sampled years. A round trip can hide a lenient reader, so the escaped UID is now also pinned literally. |
| 7 | ~~Write T-16, T-17 + §2.3 perf tests; implement `layout.ts`~~ ⚠️ **Moved** to `scheduler-model-and-rules-spec.md` task 6 (revision 2). Do only the §2.3 perf tests for expansion here. | UC-14, UC-15 (moved) | ✅ Done | 2026-12-10 09:28 | 92 (gated with task 6) | Measuring first showed a 10× miss; offsets memoized per zone and UTC day brought p95 to ~15 ms against the 30 ms budget. An hour bucket, the spec's first idea, is wrong for zones that change mid-UTC-hour. |
| 8 | Mutation check (§2.5), barrel + JSDoc examples, log results | all | ✅ Done | 2026-12-10 09:28 | 92 (gated with task 6) | All five applicable mutations were killed; the layout one moved with layout. A later review found a break the round trip hid (unescaped `;` in UID), so round-trip tests alone are not a mutation guard. |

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

- **2026-12-04 — Temporal support (task 2).** Checked caniuse / MDN
  (`caniuse.com/temporal`, `caniuse.com/mdn-javascript_builtins_temporal`) and
  the Chrome 144 release notes: Temporal ships in Firefox 139+ and Chrome/Edge
  144+, but **no stable Safari** (desktop or iOS 26.x) has it, and Node 25.5
  (`typeof Temporal === 'undefined'`) does not either. A polyfill would be a
  runtime dependency, so **Option 2 stands**: `Intl.DateTimeFormat`
  offsets behind `ZoneOffsetProvider` (`INTL_ZONE_OFFSETS`), so a
  Temporal-backed provider can replace it later.
- **2026-12-04 — week-start fallback table (task 2).** The table is CLDR 48
  as shipped in ICU 78.2. CLDR changed regions over time (AE and CN are now
  Monday; IS is Sunday), so a test compares the table with the engine's own
  `getWeekInfo()` for every region; it fails when an engine ships newer CLDR
  data, which is the signal to refresh the table.
- **2026-12-04 — UC-16 / T-18 deviation.** T-18 asks for "plain vitest node
  env", but the repo's single Vitest config always loads `packages/test-setup.ts`,
  which touches `Element.prototype`, and changing that config is outside this
  spec's scope. The test therefore proves Angular-freedom statically (sibling
  imports only, no browser globals) and in the default browser run; the plain
  Node smoke check is the `npx tsx` command in `node-only.spec.ts`.
- **2026-12-04 — describeRRule (task 5).** Phrases are locale *functions*
  (`RecurrenceTextLocale`), so Hebrew can inflect: dual units (יומיים,
  שבועיים, חודשיים, שנתיים), masculine ordinals agreeing with יום, and the
  attached conjunction ו (ו-15 before a numeral). The Hebrew sentences were
  written by the implementing agent and still need a native speaker's review
  (§3.6). **Addition to UC-11's signature:** an optional third argument,
  the series (`{ start, timeZone }`). With it, `UNTIL` reads as the last date
  the series can occur on: an inclusive bound, which is the last occurrence's
  own date only for a rule that occurs daily. For a DATE-TIME UNTIL, that
  day's occurrence is resolved through DST gaps and folds as expansion
  resolves it, and the day before is named when the occurrence starts after
  UNTIL. A DATE or DATE-TIME UNTIL before DTSTART names DTSTART's date. With
  the series, the day or weekday a rule takes from DTSTART is also named
  (`withStartDefaults`, shared with expansion). A DTSTART off the pattern
  (RFC 5545 leaves it undefined; expansion counts it as the first
  occurrence) is not mentioned: `FREQ=MONTHLY;COUNT=3;BYDAY=-1FR` from a
  Monday reads "Every month on the last Friday, 3 times".
  Without it, UNTIL is said with its time ("until December 31, 2029 at 23:00
  UTC") and DTSTART-derived days go unsaid. The sentence must name the dates
  the rule produces, so: BY* lists are read as sets; a plain weekday in a
  month or year is "every Monday", and so is a plain weekday filtered by
  month days in a yearly rule over several months; BYSETPOS is folded into
  the day phrase only when it picks from one month or one year of plain
  weekdays, otherwise the set is named and followed by "the first of these
  each month" (the period scoped); WKST is said where it decides which days
  form a week (several weekdays every N weeks, or BYSETPOS). A rule that can
  produce no date (`BYMONTH=4;BYMONTHDAY=31`) is still described as written.
  Hebrew names Monday–Friday ("משני עד שישי") rather than "יום חול", which in
  Israeli usage includes Sunday.
- **2026-12-04 — DTSTART counts (task 4).** Following RFC 5545 §3.8.5.3,
  DTSTART is always the first occurrence, even off the pattern, and COUNT
  includes it; EXDATE applies after COUNT. BY* lists are treated as sets
  (order and repeats ignored) — review round 1 found a YEARLY walk that
  depended on BYMONTH order.
- **2026-12-04 — split at a DST-gap occurrence (task 4), deviation from UC-9.**
  UC-9 says the new series starts "at that occurrence". When a spring-forward
  gap moved that occurrence (a 02:30 series occurs at 03:30), a series starting
  at 03:30 would recur at 03:30. `splitSeries` then starts the new series at
  the next occurrence and carries the split occurrence as an RDATE, so the two
  halves still yield exactly the original occurrences. Also: splitting past the
  100,000-period iteration limit throws a RangeError naming the limit, and a
  window may be unbounded (`±Infinity`).
- **2026-12-04 — ICS (task 6).** Decisions the spec left open:
  - *`SchedulerEvent` gained `categories`* (UC-12 imports CATEGORIES; §3.1 had no field).
  - *Date forms:* all-day is `YYYY-MM-DD`, zoned is local time with its offset
    plus `timeZone`, UTC ends in `Z`, floating has no offset and no zone.
  - *Overrides* get the id `${UID}::${recurrenceId}` and `seriesId` = UID.
  - *TZID* resolves as IANA, then Windows (the full CLDR `windowsZones` territory-001
    list with current IANA names, plus three retired names, in `windows-zones.ts`),
    then floating with a warning. VTIMEZONE blocks in the input are not read: the
    zone's own rules apply.
  - *DURATION:* days and weeks are nominal (same wall time); an all-day event's time
    part rounds up to whole days.
  - *Malformed input:* an END that closes nothing open, and an unclosed VEVENT, are
    reported as warnings; a date or time outside the calendar ~~throws a RangeError~~ skips its own event with a warning (changed 2026-12-10, fourth integration review: one bad value lost the whole file).
  - *Export of a DST fold:* a zoned instant in the repeated hour of a fall-back night
    has no TZID wall time, since a reader takes the first pass. Such an end is written
    as an exact `DURATION:PTnS`, so the event round-trips. Such a start is written in
    UTC: the instant is kept, the `timeZone` is lost.
  - *VTIMEZONE* is built from Intl's transitions, sampled from the year before the
    first event to ten years after the last. A change that follows a one-month yearly
    rule (nth weekday, last weekday, or a weekday in a 7-day window of month days, e.g.
    Jerusalem's `BYDAY=FR;BYMONTHDAY=23..29`) through that last year is written as one
    open-ended RRULE, so it stays right for recurring events after the horizon. Earlier
    changes are written as they happened.
  - *Horizon limit:* zones whose change no such rule names (Casablanca follows Ramadan;
    Cairo's autumn change can fall in November) are exact only to the horizon. After
    it, the last offset holds. A test checks the written offsets against Intl's to 2060
    for New York, Jerusalem, Santiago, St John's, Sydney and London, and to the horizon
    for Cairo and Casablanca.
  - *Fixtures* are hand-written to the published Outlook and Google formats: no real
    exports were provided.
- **2026-12-04 — §2.3 expansion budget (task 7).** `recurrence.workload.spec.ts`
  (`WORKLOAD=1 npx vitest --run <file>`) expands 500 series over November 2026.
  The series start over 2024-2026 in five zones and use ten rule shapes, a COUNT=400
  daily rule among them; a quarter have EXDATEs and a tenth an override, giving 3,165
  occurrences. Each pass takes the p95 of 40 runs; the test asserts the best of 3.
  - *First measurement:* p95 295 / 398 / 359 ms, ten times over budget. Every
    occurrence asked Intl for an offset three times, and COUNT rules walk from DTSTART.
  - *Fix, per §3.2:* offsets are memoized per zone and **UTC day** rather than per hour
    bucket. An hour bucket is wrong for changes that fall mid-UTC-hour (Lord Howe's
    02:00 at +10:30 is 15:30Z). A day whose two midnights agree has no change, and one
    whose midnights differ has exactly one, found by binary search to the millisecond.
    This is exact under the rule `fromZoned` already relies on: no zone changes its
    offset twice within two days. `fromZoned` skips its validity check when the
    offsets a day either side agree. `utcOf`, `daysInMonth` and expansion's `dateOf`
    became arithmetic; `dateOf` matches `Date` for every day from year -2000 to 4000.
  - *Result (node env, 2026-12-04 23:12):* p95 per pass **15.78 / 14.58 / 14.49 ms**
    against the 30 ms budget.
  - *Cache size:* each zone's cache is dropped after 50,000 days, so memory stays
    bounded in a long session.
  - *Layout budgets* (`layoutDayColumn`, `layoutMonthWeek`) moved with layout to the
    model spec.
- **2026-12-05 — §2.5 mutation check (task 8).** Each break was made alone
  against the full `lib/scheduler` suite, then restored:
  | Mutation | Result |
  |---|---|
  | Ambiguous time resolves to the second offset (`Math.max` in `fromZoned`) | killed: 4 tests (T-1, T-2, toICS fold, describe UNTIL) |
  | Negative BYMONTHDAY skipped | killed: 3 (two RFC examples, T-19 property) |
  | WKST ignored (Monday always) | killed: 2 (RFC WKST example, T-19) |
  | EXDATE applied by date only, ignoring time | killed: 1 (T-9) |
  | ICS folded at 75 UTF-16 units instead of octets | killed: 1 (T-15) |
  | Layout `<` instead of `<=` | n/a: layout moved to the model spec (revision 2) |
  The barrel `lib/scheduler/index.ts` exports every module; every exported
  function carries a JSDoc `@example`. Coverage of `lib/scheduler/**` is 100%
  statements, branches, functions and lines.
- **2026-12-05 — review round 1 for tasks 5-8.**
  - *Task 5:* the week start is said, WKST or the RFC's Monday, when weeks
    starting on Sunday or Monday would group the rule's weekdays, or DTSTART's
    weekday, differently. An off-pattern Sunday DTSTART decides which weeks a
    bi-weekly Monday/Wednesday rule takes. An all-day series reads its day in
    UTC, as expansion keeps it. The locale tag also splits on `_`.
  - *Task 6:* UID and COLOR are written and read as TEXT. A line break in a
    value that cannot escape one (an email, a CN, PRODID) makes `toICS` throw a
    RangeError rather than end the content line. A TZID is looked up as an own
    key of the Windows table only. VALUE is compared case-insensitively. Years
    0-99 stay in the first century. `daysInMonth` throws for a month outside
    1-12.
  - *Known limit (UC-13):* a **recurring** zoned event whose DTSTART is in the
    repeated hour of a fall-back night is exported with a UTC DTSTART, so the
    re-imported series has no zone, and after the next DST change its
    occurrences are an hour off the original wall time. Writing the TZID wall
    time instead would move DTSTART itself to the first pass. Both are lossy,
    and the rarer loss is kept.
  - *Left as nits:* a VTIMEZONE is still written for a floating start that
    carries a `timeZone` (unused, harmless). A multi-valued quoted parameter
    (`MEMBER="a","b"`) is not split, and no imported field reads one.
- **2026-12-05 — review round 2 for tasks 5-8.**
  - *Task 5 (92):* month days a weekday may fall on are alternatives ("when
    it falls on day 13 or the last day"), and a Sunday-to-Thursday row pins
    "every weekday" to Monday-Friday. The Hebrew still awaits the
    native-speaker review §3.6 asks for. Two reviewers read it as
    grammatical, but neither is a native speaker, so this stays open for the
    maintainer.
  - *Task 6, export keeps each date's form:* a UTC date stays UTC. An offset
    the event's zone does not hold, such as a flight's arrival zone, which
    `SchedulerEvent` cannot name, is written and re-read in UTC. A UTC end of
    a zoned start is written as an exact DURATION and re-read in the start's
    zone. The instant is always kept. `toICS`'s JSDoc names exactly what
    moves. A DATE or local UNTIL on a zoned or UTC DTSTART is written in UTC
    (RFC 5545 §3.3.10), and a test shows it expands to the same occurrences.
    A leading BOM is ignored.
  - *Known limits, left:*
    - A floating or all-day DTSTART keeps whatever UNTIL form the rule has.
      `splitSeries` writes a UTC UNTIL on a floating series, which strict
      readers may reject. A floating series has no zone to resolve that UNTIL
      in, so the fix belongs with floating-time handling in the model spec.
    - Zones where only one of the two yearly changes fits a rule (Asia/Gaza's
      autumn change) are written with that rule open-ended and the other
      change only up to the horizon. After the horizon, such a zone reads as
      permanent daylight time, not "the last offset". This affects a handful
      of zones whose changes follow no fixed rule.
    - A `"` in a CN is written as `'`, and RFC 6868 caret escapes are not
      decoded.
- **2026-12-10 — rows 5-8 recorded after the master merge.** The earlier run
  stopped before recording them. Task 5 scored 92 in review round 2. Tasks 6-8
  scored 92 in round 3, and its one finding (the UID's `;` escape was not
  pinned) was fixed in `1c09c286`. After merging origin/master (`671f7962`,
  which left `lib/scheduler` untouched) and running `npm ci`: 67 tests pass, `lib/scheduler/**`
  is at 100% statements, branches, functions and lines, `npm run lint` has 0
  errors (its 3 warnings are in master's CLI code), and `npm run typecheck`
  has 0 errors. DoD item 4 (SonarQube) is **deferred to the lead's wave gate**.

### 2026-12-10 — Integration review (`/code-review high` on `specs/large-components`)

- **`splitSeries` at an RDATE.** `expandRecurrence` lists RDATE instants as occurrences, but `splitSeries` threw on them. It now splits there:
  - **The rule continues past the RDATE:** the following series starts at the rule's next occurrence and keeps the RDATE.
  - **The rule ended before it:** the original keeps its own UNTIL or COUNT, because an UNTIL just before the RDATE would have extended it. The following series is the RDATE plus the later RDATEs.

  The test checks that the two halves still give exactly the original occurrences in all four cases (UNTIL or COUNT, rule continuing or ended).
- **A DST gap after the RDATE.** When a DST gap moved the rule's next occurrence, the following series is built the same way as a split at a moved occurrence (`startAfterGap`). The test has two such cases: the rule continues, or that moved occurrence is its last.
- **Years 0–99** (second review). `dayNumber` in `recurrence.ts`, `UNTIL` in `rrule.ts`, `rrule-describe.ts` and `ics.ts` (`localTransition`, `vtimezone`) used `Date.UTC`, which reads years 0–99 as 1900–1999. Every civil-date conversion now goes through `utcOf` in the new internal `civil.ts`, which the barrel does not export. Tests: an RRULE `UNTIL=00500105T000000Z` round-trips, and a daily series in the year 50 expands in that year.

### 2026-12-10 — Fourth integration review (`/code-review high` on `dcc6eaa3`)

- **One bad date lost the whole import.** A malformed DTSTART, DTEND, EXDATE, RDATE, RECURRENCE-ID or DURATION threw out of `parseICS`, so a 500-event file with one bad EXDATE imported nothing. The event is now skipped with the warning `Event <uid> was skipped: <reason>`, the way a malformed RRULE is dropped with a warning.
- **DST fold on export (UC-13, known limit, unchanged).** The review found it again: a zoned start in the repeated hour is written in UTC and loses its `timeZone`. This was decided in review round 1 (both options are lossy), and `toICS`'s JSDoc now says so too.

### 2026-12-10 — Sixth integration review (`/code-review high` on `d16d8d91`)

- **A Windows zone the engine lacks threw out of the whole import.** `resolveZone` checked an IANA TZID but returned a Windows name's mapping unchecked, and a newer mapping (`Europe/Kyiv` under older ICU data) threw `TimeZoneError`, which the per-event guard does not catch. Rule: a TZID this engine cannot use is read as floating time with the warning, whichever way it was named. The mapped zone is now checked too. The test loads a fresh module with `Intl.DateTimeFormat` refusing `Europe/Kyiv`.
- **UNTIL in a different form from DTSTART.** RFC 5545 §3.3.10: UNTIL takes DTSTART's value type. `toICS` converted UNTIL only for UTC and zoned starts. For an all-day start UNTIL is now a DATE, and for a floating start a local time: a UTC UNTIL becomes its UTC wall time (such a series expands with its wall time read as UTC), and a DATE UNTIL of a floating start becomes that day's last second.

