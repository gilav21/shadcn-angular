# Scheduler — Views & Navigation — Spec

> # 🛑 STOP — READ BEFORE ANY WORK
>
> **This spec depends on:** `scheduler-time-and-recurrence-lib-spec.md` ·
> `scheduler-model-and-rules-spec.md` (added in revision 2)
>
> **Before writing any code, verify each prerequisite is complete** by checking
> its Completion Log — every task row must show a review score ≥ 91.
>
> **If any prerequisite is incomplete: STOP IMMEDIATELY. Do not start. Do not
> work around it. Do not implement the prerequisite yourself.** Alert the user
> that this spec is blocked, name the missing prerequisite, and end your turn.

**Status:** not started
**Scope:** `ui-scheduler` — read-only rendering of all views, navigation,
calendars list, mini-month, time zone display, a11y, RTL, responsive.
Interaction that *changes* events (drag, resize, create, editor) is
`scheduler-interaction-and-editing-spec.md`.
**Source plan:** `specs/ideas-backlog-2026-08-19.md` §1 Tier A item 4;
maintainer decisions 2026-12-04 (views: day, week, work-week, custom N-day,
month, year, agenda; display zone + per-event zone; full RRULE).

> **⚠️ Revision 2 (2026-12-04, afternoon) — generic data.** The scheduler is
> generic, `ui-scheduler<T>`, and reads the developer's own objects through
> the adapter from `scheduler-model-and-rules-spec.md`.
> - **Read:** `[events]: SchedulerEvent[]` throughout this spec now means
>   `[items]: T[]` + `[adapter]`. With no adapter, `SCHEDULER_EVENT_ADAPTER`
>   is used, so the simple-mode example still works with `[items]="events"`.
> - **New:** use cases UC-24…UC-31 add item types, rule-violation markings, a
>   conflicts panel, markings, status classes, named time slots and dimension
>   filters. They come from `specs/scheduler-use-cases-and-integrations.md`
>   (G-7, G-8).
> - **Moved:** the grouped (per worker/room) views moved to
>   `scheduler-grouped-views-spec.md`.
>
> The original text is kept below.

---

## 0. What already exists (verified 2026-12-04)

| Claim | Verified state |
|---|---|
| `ui-calendar` can be the mini-month navigator | ⚠️ **Not as-is.** `calendar.component.ts`: `viewDate` is private (:108) with no input/output for the visible month; no per-day marker hook; no adjacent-month days (`calendarDays` :175-196 emits `null` blanks); no week numbers; no arrow-key grid navigation and no grid roles (html :84-89). Changing it would touch `date-picker` and every consumer. → The scheduler gets its **own** `ui-scheduler-mini-month` sub-component built on `lib/scheduler` (see §3.4). |
| Overlays | ✅ `ui-popover` (`open = model`, anchored to its trigger; no arbitrary-anchor input), `ui-dialog` (`open = model`, template-declared), `lib/top-layer.ts:110` `anchorToTopLayer(panel, anchor, …)` for anchoring to any element. Used here only for the "+N more" day popover; the editor is the next spec. |
| Virtualization | ✅ `ui-virtual-scroll` with measured variable heights (`virtual-scroll.component.ts:105`, `scrollToIndex` :545). Used by the agenda view. |
| Density convention | ✅ `ui/card/card.component.css`: `:host { --_d: var(--density-<c>, var(--density, 1)) }` + `@layer components` `calc(base * var(--_d))`. |
| Colours | ✅ theme tokens `--chart-1..5` (`packages/styles.css:39-43`, dark :74-78); `lib/color.ts:445` `readableForeground(bg)`; kanban already uses it for user colours (`kanban-card.component.ts:49-50`). |
| i18n | ✅ `createLocaleBindings(locale, REGISTRY)` → `{ t, isRtl, dir }` (`lib/i18n/i18n.utils.ts:98`); per-component `*.locales.ts` pattern (`ui/kanban/kanban.locales.ts`). `calendar.locales.ts` has short day names only — the scheduler formats day/month names with `Intl.DateTimeFormat` in the locale code instead, and keeps only UI labels in its dictionary. |

---

## 1. Product Manager section

### 1.1 Business logic

`ui-scheduler` is an Outlook/Google-Calendar-class event calendar. In this
spec it **displays** events and lets the user **move through time**:

- **Views:** Day, Week, Work week (configurable working days), N-day
  (2–7, default 3), Month, Year, Agenda (list).
- **Toolbar:** Today, Previous, Next, a localized date-range title
  ("March 8 – 14, 2027" / "8–14 במרץ 2027"), view switcher, time-zone label.
- **Time grid** (day / week / work-week / N-day): hour rows with configurable
  slot size (5/10/15/30/60 min), working-hours shading, an all-day row on top,
  a current-time line, overlapping events side by side (lib layout), event
  blocks showing time, title, location; scrolls to working hours start (or now)
  on open.
- **Month:** 5 or 6 week rows, adjacent-month days dimmed, multi-day bars,
  "+N more" opening a day popover, optional ISO week numbers.
- **Year:** 12 mini months with busy-day dots; clicking a day opens that day.
- **Agenda:** chronological list grouped by day across a range (default 30
  days), virtualized, with empty-range state.
- **Side panel (optional):** a mini-month navigator and a **calendars list**
  (multiple calendars with colour swatches and visibility checkboxes).
- **Time zones:** renders in `timeZone` (default: browser zone); events carry
  their own zone; optional secondary zone column in time-grid views.
- **Recurring events** are expanded for the visible range with the lib.

### 1.2 Why the customer wants this

"We had to buy a scheduler" is the most common gap in Angular UI libraries.
The current options are commercial (Syncfusion, DevExtreme, Bryntum —
licensed per developer, heavy, themed in their own design system) or
FullCalendar (a non-Angular core with an Angular wrapper, its own CSS, and a
premium tier for resource views). A team that has adopted this library wants a
calendar that looks like the rest of their app, uses their tokens and density,
and whose source they own.

### 1.3 Use cases — definition of done

| ID | Use case |
|---|---|
| UC-1 | A developer binds `[events]` and gets a Week view of the current week with each event placed at its start time and sized by duration in the display zone. |
| UC-2 | `[(view)]` switches between `day`, `week`, `workWeek`, `days` (N-day, `[dayCount]`), `month`, `year`, `agenda`; the built-in switcher does the same and emits `viewChange`. |
| UC-3 | `[(date)]` controls the visible period; Today / Previous / Next move by the view's unit (day, week, N days, month, year, agenda range) and emit `dateChange` and `rangeChange({ start, end })` so the consumer can fetch that range. |
| UC-4 | Overlapping events in a day column render side by side without covering each other (verified by rendered rects). |
| UC-5 | All-day and multi-day events render in the all-day row (time grid) or as bars spanning days (month), split at week boundaries with a visual continuation cue. |
| UC-6 | A recurring event (`rrule`) shows every occurrence in the visible range, with EXDATEs absent and overrides shown at their moved time, and a recurrence icon. |
| UC-7 | With `timeZone="America/New_York"` the grid and title render in New York time; an event authored in `Asia/Jerusalem` appears at its New York time; `secondaryTimeZone` adds a second hour gutter labelled with its zone. |
| UC-8 | The current-time line appears in today's column at the correct position in the display zone and moves at least once a minute (paused when the tab is hidden). |
| UC-9 | `workingHours`, `workingDays`, `slotDuration`, `weekStartsOn` (default from `weekStartFor(locale)`), `hourHeight` and `minTime`/`maxTime` shape the grid. |
| UC-10 | Month view shows at most the lanes that fit; extra events collapse to "+N more" (localized, digits localized); activating it opens a popover listing that day's events. |
| UC-11 | Year view shows 12 months with dots on days that have events; activating a day switches to the Day view of it (`view` and `date` change). |
| UC-12 | Agenda view lists occurrences grouped by day for `agendaDays` (default 30), virtualized, and shows a localized empty state when there are none. |
| UC-13 | `[calendars]` (`{ id, name, color, visible }`) renders a calendars list; toggling a calendar hides its events and emits `calendarsChange`. Event colour comes from `event.color` → its calendar's colour → the palette, with readable text colour. |
| UC-14 | The mini-month in the side panel highlights the visible range, marks busy days, navigates months, and selecting a day sets `date`. |
| UC-15 | Activating an event (click, tap, Enter) emits `eventClick({ occurrence, nativeEvent })`; activating empty slot/day emits `slotClick({ start, end, allDay })`. (Changing events is the next spec.) |
| UC-16 | Keyboard: the grid is reachable by Tab; arrow keys move between days (and slots in time grid views), PageUp/PageDown change period, `T` jumps to today, `1–7` (or `D W M Y A`) switch views when the scheduler has focus; events are reachable and each announces title, time, location and recurrence. |
| UC-17 | Screen readers get a grid structure (`role="grid"` / `row` / `gridcell` with date labels), the period change is announced, and every event has a full accessible name (not only "9:00"). |
| UC-18 | Under `dir="rtl"` (e.g. `locale="he"`) days run right to left, the hour gutter sits on the right, prev/next arrows mirror, and Hebrew month/day names and digits come from `Intl`. |
| UC-19 | Below 640 px the default view becomes `days` with `dayCount` 1–3 (configurable via `mobileView`), the side panel collapses into a toolbar button, and nothing overflows the viewport at 320 px. |
| UC-20 | Touch: swiping left/right on the grid changes period; all controls are ≥ 44 px under `pointer: coarse`; nothing depends on hover. |
| UC-21 | **Custom mode:** a developer provides `<ng-template uiSchedulerEvent let-occ>` to render event content, `<ng-template uiSchedulerDayHeader let-day>` for column headers, and `<ui-scheduler-toolbar>` content to replace the toolbar — while keeping layout and positioning. |
| UC-22 | Density and theme: `--density-scheduler` scales paddings/row heights; light and dark mode render with theme tokens; `class` merges on the host. |
| UC-23 | Performance: a week with 500 events and a month with 2,000 events (incl. 100 recurring series) render within the budgets in §3.2. |

**Added in revision 2:**

| ID | Use case |
|---|---|
| UC-24 | **Own data:** `<ui-scheduler [items]="shifts()" [adapter]="shiftAdapter">` renders the hospital roster fixture (model spec) with no mapping code. Every output (`eventClick` etc.) and template context carries the developer's `T`, typed. |
| UC-25 | **Item types:** `[itemTypes]` gives each type its colour, icon and label. `<ng-template uiSchedulerItem="shift" let-occ>` renders one type differently from another (a shift shows the worker avatar; a meeting shows the room). Falls back to the generic `uiSchedulerEvent` template, then to the default rendering. |
| UC-26 | **Violations visible:** with `[rules]`, each occurrence that breaks a rule gets a severity marking: error = solid red ring + icon, warning = amber, info = dotted. Colour is never the only signal; the icon and accessible name say it too. Hover, focus or tap shows the messages. |
| UC-27 | **Conflicts panel:** an optional `<ui-scheduler-conflicts>` (side panel or toolbar badge with count) lists all violations in the evaluated range, grouped by rule and severity. Activating one navigates to and focuses the involved item, or the time range for key-level violations. `violationsChange` emits the list for the consumer's own UI. |
| UC-28 | **Markings:** `[markings]` render `shade` as a tinted band with optional label (holiday, exam week), `block` as a hatched band that also refuses slot activation (with an announcement), and `skip` as a ghosted "cancelled: <title>" occurrence when `showSkipped` is on. Markings scoped to a dimension key render only in views filtered or grouped by that key. |
| UC-29 | **Status and custom classes:** `[itemClass]="(occ, violations) => string"` and `[slotClass]="(slot) => string"` let the developer style any status (draft, pending, cancelled, no-show) or any slot (lunch, overtime) without a fixed status enum. |
| UC-30 | **Named time slots (G-8):** `[timeSlots]="[{ label: 'P1', start: '08:00', end: '08:45' }, …]"` replaces uniform hour rows in time-grid views with the developer's periods: labelled gutter, breaks between periods rendered as gaps, slot activation and snapping by period. |
| UC-31 | **Dimension filter and colour:** `[filter]="{ worker: ['w-3'] }"` shows only items of those keys (e.g. "my schedule"). `colorBy="ward"` colours items by a dimension key's group colour instead of the item type. The calendars list (UC-13) can list the keys of any dimension (`[sideList]="'ward'"`), with visibility toggles. |
| UC-32 | **Normal calendar by default; easy opt-in (maintainer decision 2026-12-04).** With no `[rules]` / `[doubleBooking]` the scheduler looks and behaves like Outlook or Google Calendar: overlapping events side by side, no conflict markings, no conflicts panel badge, no blocking. Turning on double-booking is one input: `[doubleBooking]="{ worker: 'block', room: 'mark' }"` (model spec UC-27). **`[blocks]`** is shorthand for `block` markings (`[{ start, end, label?, dimension?, keys? }]` → closed hours, holidays, one worker's vacation), so developers never build `SchedulerMarking` objects for the common case. ⚠️ **Revision 3:** the input is `[overlap]`, not `[doubleBooking]`, and it takes thresholds: `[overlap]="{ worker: 'block', room: { notifyAt: 3, blockAt: 4 } }"` (model spec UC-28…UC-31). Only `'mark'` levels draw persistent markings. `'notify'` shows a toast and emits `ruleNotice`. |
| UC-33 | **(rev 5) Explained violations:** the quick view and the conflicts panel show value, bound, unit and level label ("4 of max 3 at once, 10:00–11:00"). The panel groups by rule → level and sorts by severity. `partial: true` violations say "based on the loaded weeks". Levels that only carry a `penalty` (no `mark`) never render. |

### 1.4 Explicitly out of scope

- Creating, moving, resizing, deleting or editing events; editor dialog;
  recurrence edit scopes — all in `scheduler-interaction-and-editing-spec.md`.
- Resource / room / timeline views (maintainer chose not to include them).
  ⚠️ Revision 2: the maintainer reversed this. They are now
  `scheduler-grouped-views-spec.md`, which comes after editing.
- Printing layout, reminders/notifications, free/busy lookup, invitations.
- Data fetching: the scheduler is controlled; the consumer loads events in
  response to `rangeChange`.

---

## 2. QA section — tests are written FIRST

> **The agent must write every test in this section before writing any
> implementation code.**

Real-shaped data: a fixture week of a real team calendar (standups recurring
weekdays, a biweekly 1:1, an all-day offsite spanning Thu–Mon, a cross-zone
meeting authored in Jerusalem, three overlapping meetings at 10:00, a
cancelled occurrence, a moved occurrence), committed under
`ui/scheduler/__fixtures__/team-week.ts`. Layout assertions use rendered
geometry in the browser leg, never class strings.

### 2.1 Traceability

| Test ID | Test name | Proves | Type |
|---|---|---|---|
| T-1 | `week view places each fixture event at its start and duration` (rect top/height vs hour rows) | UC-1 | browser |
| T-2 | `view model and switcher switch all seven views and emit viewChange` | UC-2 | component |
| T-3 | `today/prev/next move by the view unit and emit dateChange + rangeChange with the exact range` (per view, incl. weekStartsOn 0/1/6 and N-day) | UC-3, UC-9 | component |
| T-4 | `overlapping 10:00 meetings do not intersect and use the available width` | UC-4 | browser |
| T-5 | `offsite bar spans Thu–Sat in week 1 and Sun–Mon in week 2 with continuation markers` (month) and sits in the all-day row (week) | UC-5 | browser |
| T-6 | `standup shows on weekdays except the cancelled date; the moved occurrence shows at its new time; recurrence icon present` | UC-6 | component |
| T-7 | `display zone and per-event zone: Jerusalem-authored 16:00 renders at 09:00 New York (winter) and 10:00 in the DST gap week`; secondary gutter labels | UC-7 | component |
| T-8 | `now line position matches the display-zone time; updates on a fake-timer minute; stops while document.hidden` | UC-8 | component |
| T-9 | `+N more appears when lanes overflow, count matches hidden events, popover lists them` | UC-10 | component |
| T-10 | `year view dots on busy days; activating a day opens Day view of it` | UC-11 | component |
| T-11 | `agenda groups by day, virtualizes 5,000 occurrences (≤ 200 row elements), and shows the empty state` | UC-12 | browser |
| T-12 | `toggling a calendar hides its events and emits calendarsChange; colour precedence event → calendar → palette; text contrast ≥ 4.5:1` | UC-13 | component |
| T-13 | `mini-month highlights visible range, marks busy days, selecting a day sets date` | UC-14 | component |
| T-14 | `eventClick and slotClick payloads for mouse, touch and Enter` | UC-15 | component |
| T-15 | `keyboard: arrows move focus across days/slots, PageUp/Down change period, T today, view shortcuts only while focused` | UC-16 | browser |
| T-16 | `grid roles, gridcell labels and event accessible names; period change announced in the live region` | UC-17 | component |
| T-17 | `RTL: first day column is rightmost, gutter on the right, arrows mirrored, Hebrew names and digits` (rects) | UC-18 | browser |
| T-18 | `at 375px the default view is 3-day/1-day, side panel collapses, no horizontal overflow at 320px` | UC-19 | browser |
| T-19 | `swipe changes period; coarse-pointer targets ≥ 44px` | UC-20 | browser |
| T-20 | `custom event template, day header template and toolbar slot render while positions stay correct` | UC-21 | component |
| T-21 | `--density-scheduler changes row height; dark mode colours resolve from tokens` (computed style) | UC-22 | browser |
| T-22 | `perf: week 500 events first render < 120 ms p95; month 2,000 events < 200 ms p95; navigation re-render < 50 ms p95` (best of 3, logged) | UC-23 | browser, measured |
| T-23 | Storybook: every view, side panel, RTL, dark, dense, empty, many-overlaps, custom templates — axe clean | all | a11y |
| T-24 | e2e harness `e2e/harness/scheduler/` — consumer install; switch views; navigate; open "+N more"; toggle a calendar | UC-2, UC-3, UC-10, UC-13 | e2e |
| T-25 | `roster fixture renders through the shift adapter; eventClick payload is the original Shift object (identity)` | UC-24 | component |
| T-26 | `per-type template, generic template, default — precedence` | UC-25 | component |
| T-27 | `violation markings per severity: ring/icon present, accessible name includes the message, tap shows messages` (rendered, not class strings) | UC-26 | browser |
| T-28 | `conflicts panel lists roster violations grouped; activating one focuses the item or scrolls to the key-level range` | UC-27 | component |
| T-29 | `markings: shade band, block hatched and refuses slotClick with announcement, skip ghost when showSkipped` | UC-28 | browser |
| T-30 | `itemClass/slotClass applied` and `school periods: gutter labels, break gaps, slotClick returns the period range` | UC-29, UC-30 | component |
| T-31 | `filter by worker; colorBy ward; side list of a dimension toggles visibility` | UC-31 | component |
| T-32 | `perf with rules: roster month (2,000 items, 6 rules) first render < 250 ms p95` | UC-26 | browser, measured |
| T-33 | `default render of the roster fixture shows overlapping shifts side by side with no markings, badge or blocked slots; [doubleBooking] turns markings on; [blocks] renders hatched bands and refuses slotClick` | UC-32 | browser |
| T-34 | (rev 5) `the quick view and the panel show "46 h of max 45 h, week 49"; grouping by rule → level; a partial 17-week average says so; a penalty-only preference draws nothing` | UC-33 | component |

### 2.2 Edge cases the tests must sample

Empty calendar; one event; event exactly at midnight; event crossing midnight
(renders in both columns); zero-duration event (min visual height); events
outside `minTime`–`maxTime` (clamped with an indicator); the DST transition
day (23- and 25-hour days: the grid shows the real hours, labels skip/repeat
correctly); week containing the year boundary (title "Dec 29, 2027 – Jan 4,
2028"); leap day; 6-row month; `weekStartsOn` Saturday; 50 events at the same
minute; `hourHeight` very small (dense); touch-only; dark mode; RTL + secondary
zone.

### 2.3 Coverage

`ui/scheduler/**` ≥ 95% lines, no uncovered line introduced.

### 2.4 Mutation check (before Done)

Use the display zone's offset for an event's own zone; drop the week-boundary
split; off-by-one `rangeChange.end` (inclusive vs exclusive); forget to hide
events of invisible calendars in the agenda; let view shortcuts fire while
typing in an input outside the scheduler; render the RTL gutter on the left.

---

## 3. Architecture section

### 3.1 Usability — public API

**Simple mode**

```html
<ui-scheduler
  [events]="events()"
  [calendars]="calendars()"
  [(view)]="view"
  [(date)]="date"
  timeZone="Europe/Berlin"
  locale="de"
  (rangeChange)="load($event)"
  (eventClick)="open($event.occurrence)" />
```

**Custom mode**

```html
<ui-scheduler [events]="events()" view="week" [workingHours]="{ start: '08:00', end: '18:00' }"
              [slotDuration]="15" sidePanel>
  <ui-scheduler-toolbar>
    <my-team-picker />
    <ui-scheduler-nav />          <!-- built-in today/prev/next/title, reusable -->
    <ui-scheduler-view-switcher [views]="['day', 'week', 'month']" />
  </ui-scheduler-toolbar>

  <ng-template uiSchedulerEvent let-occ>
    <div class="flex items-center gap-1">
      <my-avatar [user]="occ.event.meta.owner" size="xs" />
      <span class="truncate">{{ occ.event.title }}</span>
    </div>
  </ng-template>

  <ng-template uiSchedulerDayHeader let-day>
    {{ day.label }}  <!-- localized "Mon 8" from the store -->
    @if (holidays().has(day.iso)) { <ui-badge>Holiday</ui-badge> }
  </ng-template>
</ui-scheduler>
```

Inputs: `events: SchedulerEvent[]`, `calendars: SchedulerCalendar[]`,
`view = model<SchedulerView>('week')`, `date = model<Date | string>(today)`,
`dayCount = 3`, `agendaDays = 30`, `timeZone?`, `secondaryTimeZone?`,
`weekStartsOn?: 0..6` (default `weekStartFor(locale)`),
`workingDays = [1,2,3,4,5]`, `workingHours = { start: '09:00', end: '17:00' }`,
`slotDuration = 30`, `hourHeight?` (default from density), `minTime = '00:00'`,
`maxTime = '24:00'`, `scrollToTime?` (default working start or now),
`showWeekNumbers = false`, `sidePanel = false`, `views` (switcher list),
`mobileView = 'days'`, `mobileDayCount = 1`, `locale`, `class`.
Outputs: `viewChange`, `dateChange`, `rangeChange`, `calendarsChange`,
`eventClick`, `slotClick`. Methods: `today()`, `next()`, `previous()`,
`scrollToTime(time)`, `goToDate(date, view?)`.
Exported types: `SchedulerView`, `SchedulerCalendar`, `SchedulerRange`,
`SchedulerEventClick`, `SchedulerSlotClick`, `SchedulerLocale`, plus the lib's
`SchedulerEvent` / `Occurrence`.

### 3.2 Efficiency — budgets

| Metric | Budget |
|---|---|
| Week, 500 events, first render | < 120 ms p95 |
| Month, 2,000 events incl. 100 recurring series | < 200 ms p95 |
| Navigate prev/next (re-expand + re-layout + render) | < 50 ms p95 |
| Agenda DOM rows | ≤ 200 regardless of count (virtualized) |
| Now-line timer | one `setTimeout` aligned to the next minute; none while hidden |

Expansion and layout are `computed()`s keyed on (events, range, zone,
visible calendars); event blocks are `@for` with `track occ.key`. Positioning
is absolute inside each day column using CSS custom properties
(`--top`, `--height`, `--col`, `--cols`) so a re-layout touches style only.

### 3.3 DX for the consuming developer

- Start with `[events]` only; every other input has a working default.
- Events are plain JSON (`SchedulerEvent` from the lib spec) — no class
  instances, so they come straight from an API.
- Dev-mode warnings: an event with `end <= start` ("rendered as 15 minutes"),
  an unknown `timeZone`, an invalid `rrule` (event shown once, error logged with
  the lib's message), duplicate `id`s.
- Docs page: "Fetching by range", "Time zones explained", "Recurring events",
  "Theming the scheduler".

### 3.4 Implementation options

**Option 1 — One component with `@switch` on view, all views inline.**
Pros: simple wiring. Cons: a multi-thousand-line component (data-table's
4,000-line file is the cautionary tale); impossible to tree-shake views.

**Option 2 — Shell + one sub-component per view family, sharing a
`SchedulerStore` (signals, provided by the shell).**
Families: `time-grid` (day/week/work-week/N-day), `month`, `year`, `agenda`;
plus `toolbar`, `nav`, `view-switcher`, `mini-month`, `calendars-list`,
`event-block`. The store owns view/date/range/zone/expanded occurrences and is
injected by sub-components.
Pros: each file stays reviewable; custom mode can reuse `ui-scheduler-nav`
etc.; matches the library's sub-component convention. Cons: one more
abstraction (the store) to learn — internal only.

**Option 3 — Extend `ui-calendar` into the month view and mini-month.**
Pros: reuse. Cons: `ui-calendar` lacks visible-month control, markers,
adjacent days, keyboard grid, roles (§0); changing it risks `date-picker` and
every consumer, and its local-`Date` model conflicts with display zones.
Ruled out for this spec; a follow-up may port the scheduler's mini-month back
into `ui-calendar` once both exist.

**✅ Chosen: Option 2.**

### 3.5 Files

```text
packages/components/ui/scheduler/
  index.ts
  scheduler.component.ts / .html / .css
  scheduler.store.ts             # signals: view, date, range, zone, occurrences
  scheduler.types.ts
  scheduler.locales.ts           # en, he, ar, de, fr, es, ja, zh, ru, pt (UI labels only)
  scheduler.directives.ts        # uiSchedulerEvent, uiSchedulerDayHeader templates
  scheduler.component.spec.ts / .browser.spec.ts
  scheduler.stories.ts
  __fixtures__/team-week.ts
  sub/
    scheduler-toolbar.component.ts
    scheduler-nav.component.ts
    scheduler-view-switcher.component.ts
    scheduler-time-grid.component.ts / .html / .css
    scheduler-month.component.ts / .html / .css
    scheduler-year.component.ts / .html
    scheduler-agenda.component.ts / .html
    scheduler-event-block.component.ts / .html
    scheduler-mini-month.component.ts / .html
    scheduler-calendars-list.component.ts / .html
demo/src/app/demos/.../scheduler-demo.component.ts + route
e2e/harness/scheduler/ (npm run e2e:scaffold -- scheduler)
```

Composes `ui-button`, `ui-button-group`, `ui-toggle-group` or `ui-select`
(switcher; select below `sm`), `ui-popover`, `ui-checkbox`, `ui-badge`,
`ui-icon`, `ui-scroll-area`, `ui-virtual-scroll`, `ui-sheet` (mobile side
panel), `ui-tooltip` — barrel imports only.

### 3.6 Risks

| Risk | Mitigation |
|---|---|
| DST days break the hour grid (23/25 hours) | Grid rows are generated from real zoned instants, not 0..23; T-edge DST case |
| Absolute positioning + RTL | position with `inset-inline-start`, never `left`; T-17 rects |
| Grid roles with absolutely positioned events confuse AT | events are focusable children of their day's `gridcell`; a11y story reviewed with NVDA notes in the log |
| Perf regression from per-event computed signals | one layout computed per column, plain objects out; T-22 |
| Scope creep into editing | out-of-scope list; next spec owns it |

---

## 4. Task table (ordered = implementation order)

| # | Task | Proves | Status | Completed | Score | Retrospective |
|---|------|--------|--------|-----------|-------|---------------|
| 1 | Write failing tests T-1…T-8, T-14, T-16 + fixture | UC-1…UC-9, UC-15, UC-17 | PR 1: merged (#500) | — | — | — |
| 2 | Shell, store, toolbar/nav/switcher, locales, density css | UC-2, UC-3, UC-9, UC-22 | PR 1: merged (#500) | — | — | — |
| 3 | Time-grid views (day/week/work-week/N-day): layout, all-day row, now line, zones, secondary gutter, event block | UC-1, UC-4…UC-8, UC-15 | PR 1: merged (#500) | — | — | — |
| 4 | Write failing tests T-9…T-13; implement month (+N more popover), year, agenda | UC-10…UC-12 | PR 2: merged (#502) | — | — | — |
| 5 | Side panel: mini-month + calendars list | UC-13, UC-14 | PR 2: merged (#502) | — | — | — |
| 6 | Write failing T-15, T-17…T-20; keyboard, grid a11y, RTL, responsive/mobile, swipe, custom templates | UC-16…UC-21 | PR 3: merged (#503) | — | — | — |
| 7 | Perf test T-22 and fixes | UC-23 | PR 4: merged (#504) | — | — | — |
| 7a | (revision 2) Write failing T-25, T-26; generic `ui-scheduler<T>` with adapter and item types (do this **inside tasks 2–3** if they are not started yet; the store must be generic from its first line) | UC-24, UC-25 | PR 1: merged (#500) | — | — | — |
| 7b | (revision 2) Write failing T-27…T-29, T-32; violation markings, conflicts panel, markings rendering | UC-26…UC-28 | PR 4: merged (#504) | — | — | — |
| 7c | (revision 2) Write failing T-30, T-31; itemClass/slotClass, named time slots, dimension filter/colour/side list | UC-29…UC-31 | PR 4: merged (#504) | — | — | — |
| 7d | Write failing T-33; default-off behaviour, `[doubleBooking]` and `[blocks]` inputs (⚠️ rev 3: the input is `[overlap]` with thresholds; T-33 reads `[overlap]`) | UC-32 | PR 4: merged (#504) | — | — | — |
| 7e | (rev 5) Write failing T-34; violation explanation, grouping, partial note | UC-33 | PR 4: merged (#504) | — | — | — |
| 8 | Storybook (T-23, plus roster and timetable fixtures with violations), demo page with copy-paste examples, e2e scaffold + extend (T-24), `sync-registry --fix` (verify lib/scheduler in `libFiles`), `docs:regen`, mutation check §2.4 | all | PR 5: merged (#505) | — | — | — |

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

### 2026-12-22 — PR 1: shell, store, navigation, time grid (branch `feat/scheduler-views`)

Owner decisions for this spec (2026-12-22): five PRs, each merged into master
before the next; the registry entry, stories, e2e and docs come last. The
per-task review gate in "Definition of Done" is replaced by one gate per PR
(`sonar:gate` with 0 new issues, `/code-review high`, at most three rounds).

Choices made while building, where they differ from the text above:

- **Grid in wall-clock time (changes the DST edge case in 2.2).** Week columns
  share one hour gutter, so a 23 or 25 hour day cannot show its real hours in
  one column only. Every day has the same rows, as in Outlook; the two
  occurrences of a repeated hour are laid out side by side.
- **All-day items stay on their own dates** in every display zone (the decision
  the model spec left open).
- **`scrollToTime` input is `scrollTime`**: the name is taken by the method.
- **Event colours** are a tint of the colour with normal text, so contrast does
  not depend on the colour given.
- **T-4, T-12:** colour is `item.color`, else the item type's; the calendar
  list's colour arrives with PR 2.
- **Unreadable items** (bad date, zone or rule) are handled in the store: the
  calendar keeps showing, and each is reported once on the console.
- `views` offers only the four time-grid views until PR 2.
- Arrow-key navigation, the phone default view and swipe are PR 3.
- Mutation check (2026-12-22): 29 breaks; 14 got through the first tests,
  cases were added, all 29 are caught. The tests were written after the code,
  not before it.
- Not yet done for PR 1: the Sonar gate and the review.

Library findings (from the model spec's build log) that these views can hit,
for PR 4: `concurrency` has no lookaround past the view edge; `partial: true`
for averaged windows was never built (UC-33 needs it).

2026-12-23, PR 1 Sonar gate: the first run reported 12 issues (10 ARIA roles
where native elements exist, 2 `.at()`). The time grid is now a
`table role="grid"` (S6842 excluded, as for the calendar). The second run
reported 1 more, `aria-hidden` on the hour gutter cell; the attribute moved to
the hour labels. The final verdict is the gate run on the PR's final head.

2026-12-23, PR 1 code review (round 1, `/code-review high`): 9 findings. Fixed
with a failing test first: an invalid `Date` blanked the calendar; an app-wide
locale lost its region; a malformed tag (`en_US`) threw; changing the zone after
navigating moved the period (navigation now sets `date` to `YYYY-MM-DD`);
second-zone labels in a clock-change week; slots not matching the grid when
`minTime` is off the hour; the first hour label; the day-count label. Left for
PR 4: with an hour row under 60px, the 1.25rem minimum height can cover the top
of a short event starting 20 minutes later.

- 2026-12-23, owner question on PR 1: `workingDays` defaulted to Monday-Friday for every locale, so a Hebrew calendar's work week dropped Sunday. The default is now the days outside the locale's weekend (`workingDaysFor` in `lib/scheduler/week-start.ts`), which replaces `workingDays = [1,2,3,4,5]` above. The input still overrides it.

### 2026-12-23 — PR 2: month, year, agenda, side panel (branch `feat/scheduler-month`)

Tests for tasks 4 and 5 were written first (`scheduler.period-views.spec.ts`).

- The views list now offers all seven views by default.
- The mini month tints the visible period only for the day-based views and the
  agenda; in month and year view the tint would cover everything (narrows UC-14).
- The side panel is hidden where the scheduler is narrower than 640px; the
  toolbar button that opens it there (UC-19) is PR 3.
- A narrow month shows "+N" and titles without times.
- On the days after its first, an item shows no start time (agenda, "+N more").
- `ui-virtual-scroll` types its item as unknown, so the agenda casts it: the
  demo build rejected the template that `typecheck:templates` accepted.

- **Separate days (owner request, after PR 2 was built).** Ctrl/Cmd+click or a long press on a day of the side panel's mini month adds it to the columns shown, starting from the current date; picking it again takes it out, and one left is an ordinary day. New two-way `selectedDays` (ISO dates), used by the `day` view with two or more, at most 14. A plain click or another view drops the pick; Previous/Next move it by whole weeks. Phones have no side panel, so they have no pick.

- **PR 2 review, round 1.** Fixed: a second "+N more" opened empty; month lanes stayed stale when the week count changed; hiding a calendar revived a moved occurrence (calendars are now filtered after expansion); the agenda kept its scroll across periods; `date` set from outside was ignored while days were picked; the day view opened although `views` left it out (now only the date moves); a continued month bar repeated its start time; Ctrl/long press did nothing in the year view; a 12-hour time could turn an RTL title around. Left for PR 3: day buttons under 44px on touch (seven do not fit the 15rem panel or a phone month).

### 2026-12-25 — PR 3: keyboard, phone, touch (branch `feat/scheduler-a11y-touch`)

Tests first (`scheduler.a11y-touch.spec.ts`). Mutation check: 23 breaks, 22 caught at first;
the phone day count needed a test where it differs from the desktop one.

Choices made where the text above leaves room or differs:

- **One tab stop per grid** (time grid, month, each small month). Arrows move; Enter
  activates the slot the cursor is on, which a click also moves. Events stay tab stops.
- **Phone** means the scheduler itself is under 640px, not the window. It opens in
  three days (`mobileDayCount` defaults to 3, not the 1 of 3.1: one column wastes the
  width and "1 days" is a day). Only the default `week` view gives way, and only once.
- The side panel opens as a full-width sheet from a button in `ui-scheduler-nav`, so a
  custom toolbar that reuses the nav keeps it.
- Keys are read by letter, or by position on a layout that types another alphabet.
- **Under 44px on touch, left as they are:** timed blocks (as tall as their duration),
  and the month view's day number, "+N" and bars (a phone month cell is about 45px wide).
- A real touch device has not been tried; swipe and long press are tested with
  synthetic touch events, and the 44px sizes were measured in the emulated phone.

- **PR 3 review, round 1.** Fixed: the phone default ignored `views`; it was skipped for a scheduler first drawn hidden; an open phone panel survived widening and swallowed the keys; Page keys no longer scrolled the agenda and year views (they scroll there again, so UC-16's period change applies to the grids and the toolbar); a narrow `days` view could show more columns than `dayCount` (`mobileDayCount` is now a maximum); punctuation switched views on AZERTY and Dvorak; mini-month days were ovals on a touch tablet; a toolbar wrapped in another element removed the built-in one; a swipe in the "+N more" list changed the month.
- Also under 44px: the mini month days beside the calendar on a touch tablet (round, about 31px; seven do not fit the 15rem panel).

### 2026-12-25 — PR 4: rules, conflicts, markings, filters, time slots, speed (branch `feat/scheduler-conflicts`)

Tests first (`scheduler.rules.spec.ts`, `scheduler.options.spec.ts`, `scheduler.workload.spec.ts`).

Choices made where the text above leaves room or differs:

- **Inputs added:** `rules`, `overlap`, `blocks`, `markings`, `showSkipped`, `loadedRange`, `filter`, `colorBy`, `sideList`, `timeSlots`, `itemClass`, `slotClass`; output `violationsChange`.
- **Partial values (UC-33):** the scheduler cannot know what was loaded, so it takes `loadedRange`; a conflict whose rule reads further says so. No `partial` field was added to the library.
- **The edge of the view:** rules read as far as everything that overlaps a visible item, which covers the `concurrency` lookaround gap without changing the library.
- **`notify` and `ruleNotice`** are about a change creating a violation. The views change nothing, so they come with editing.
- **The mark on an item** is an icon and a ring. Tapping the icon opens the conflicts list; the accessible name and the title carry the messages.
- **Markings and blocks scoped to keys** show, and refuse slots, only while `filter` asks for those keys.
- `ruleKeys` and `ruleKeyData` hand the rules the key universe and key records, for coverage rules and `fromKey` bounds.
- **Speed (best of three, this PC):** week of 500: 121 ms first render (budget 120), 28 ms to the next week; month of 2,000: 73 ms, with 6 rules 72 ms.


- **PR 4 review, round 1.** Fixed: a short block refused the whole day (a whole day is refused only when blocks cover it); flagged items had no focus ring; picking a conflict did nothing in the year view or on a non-working day, and left the screen when its items were on it; switched-off keys came back when items changed; an unreadable block or a rule with a throwing `lookaround` blanked the calendar; with several keys filtered, one key's block applied to all; marking and month slot colour classes were overridden; `violationsChange` missed changes of items or severity; side-list colours did not reach the items.
- **PR 4 review, round 2** (the fix commits). Fixed: a day blocked from midnight to midnight could be picked on the spring-change day; picking a conflict did nothing when its items were folded under "+N more" or outside the grid's hours (its day now opens).

### 2026-12-26 — PR 5: installable, stories, e2e (branch `feat/scheduler-release`)

- **Registry:** `scheduler` is installable (`data-display`); `sync-registry` lists all 28 `lib/scheduler` files.
- **Shipped tests:** the scheduler is not in `portable-tests.json`, so `add --include-tests` ships none. Its specs measure layout in a real browser and read the library's fixtures, which an install does not have.
- **T-23:** stories for every view, side panel, Hebrew, dark, dense, empty, many overlaps, custom templates, and the roster and timetable with violations.
- **T-24:** `e2e/harness/scheduler/` switches views, navigates, opens "+N more" and switches a calendar off.
- **Demo:** a fourth example with a projected toolbar, day header and event template.
- **§2.4 mutation checks:** all six re-run. "View shortcuts fire outside the scheduler" survived, because the test only typed in a field, which ignores shortcuts anyway; it now also presses a key on the page itself.
- **Review fixes:** the demo limits `views` on the scheduler, not on the switcher; its snippet defines `eventAdapter`; stories for the remaining options. Looking at them showed that period names (UC-30) were clipped out of the gutter since PR 4; they now sit above the time, and the test checks where they are drawn.

### 2026-12-27 — period labels (branch `fix/scheduler-period-labels`)

- **Closes the two items PR 5 left:** period labels overlapped with hour rows under 48px, and period names could not be read by touch or by a screen reader.
- A label now fills exactly its period. Where two lines do not fit, the time alone is drawn.
- A label is a button that opens the name and the period's start and end. It is a tab stop, before the grid's one.
- The keyboard announcement starts with the period's name.
- The button is as tall as its period, which for a short period is under the 44px touch minimum: a taller one would cover the next period.
- **Review fixes:** an unnamed slot keeps the label an hour has; the keyboard matches a period by its start, so overlapping ones are named right; the hover text moved to the button, since the name can be hidden; the details close when something else scrolls.
