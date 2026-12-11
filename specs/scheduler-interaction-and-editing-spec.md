# Scheduler — Interaction & Editing — Spec

> # 🛑 STOP — READ BEFORE ANY WORK
>
> **This spec depends on:** `scheduler-time-and-recurrence-lib-spec.md` ·
> `scheduler-views-spec.md` · `scheduler-model-and-rules-spec.md` ·
> `form-builder-renderer-spec.md` (the last two added in revision 2)
>
> **Before writing any code, verify each prerequisite is complete** by checking
> its Completion Log — every task row must show a review score ≥ 91.
>
> **If any prerequisite is incomplete: STOP IMMEDIATELY. Do not start. Do not
> work around it. Do not implement the prerequisite yourself.** Alert the user
> that this spec is blocked, name the missing prerequisite, and end your turn.

**Status:** not started
**Scope:** everything that *changes* events in `ui-scheduler`: drag-to-create,
drag-move, resize, keyboard move/resize, quick-view popover, the full event
editor (incl. recurrence editor and time zone picker), "this / this and
following / all" scopes for recurring events, delete, undo, ICS import/export
actions.
**Source plan:** maintainer request 2026-12-04 — "an Outlook-like full way to
display and manage meetings and events".

> **⚠️ Revision 2 (2026-12-04, afternoon) — the developer's fields, the
> developer's rules.**
>
> **The editor is the item type's form.** The fixed field list in §1.1 (title,
> location, attendees…) stays only as the form of the *default* `event` item
> type. Every other type renders its own `FormSchema` through
> `ui-form-renderer`, plus built-in scheduler field types for time, repeat,
> zone and dimension. See UC-19…UC-21.
>
> **Changes are generic.** `SchedulerChange<T>`, `applySchedulerChange` and
> `invertSchedulerChange` **moved** to `scheduler-model-and-rules-spec.md`
> (`changes.ts`), taking the adapter. Task 1 below is superseded by that spec.
>
> **Rules act during editing:**
> - live conflict preview while dragging;
> - opt-in blocking or confirmation by severity;
> - availability hints in the editor's dimension pickers.
>
> See UC-22…UC-24.
>
> **Bulk editing (G-6) is now in scope.** It covers multi-select, bulk
> move/reassign/delete and "copy week" (UC-25), and supersedes the
> out-of-scope line for multi-select.
>
> The original text is kept below.

---

## 0. What already exists (verified 2026-12-04)

| Claim | Verified state |
|---|---|
| Mouse + touch drag helpers | ✅ `lib/touch.ts`: `onPointerDrag(onMove, onEnd, start)` (:583-637, follows the grabbing finger), `isDragHeld` (:562), `onLongPress` (:70, 500 ms, cancels after 10 px), `onDoubleTap` (:236), `onContextGesture` (:328). ⚠️ `onPointerDrag` is being changed by the open branch `fix/297-touch-drag-finger` (#297/#306): **build against master after that work merges**, and re-read the signatures then. |
| Auto-scroll while dragging | ✅ `lib/auto-scroll.ts:112` `startAutoScroll({ edge, maxSpeed })` → `{ update(x, y), stop() }`, finds the scrollable ancestor under the pointer. |
| Reference drag pattern | ✅ `ui/sortable/sortable.component.ts:822-864`: `isDragHeld` guard → `startAutoScroll()` → `onPointerDrag(move, end, start)`. Follow it. (Kanban uses HTML5 DnD — mouse-only — do **not** copy kanban.) |
| Editor building blocks | ✅ `ui-dialog` (`open = model`), `ui-sheet` (mobile), `ui-popover`, `ui-input`, `ui-textarea`, `ui-date-picker` (CVA, `date` input + `dateChange`), `ui-time-picker` (`value = model<string|null>` `HH:mm`), `ui-select`, `ui-switch`, `ui-checkbox`, `ui-toggle-group`, `ui-number-input`, `ui-autocomplete` (zone search), `ui-field` + `ui-field-error`, `ui-alert-dialog`, `ui-toast` (with `promise()`), `ui-color-picker`. |
| Imperative dialog open | ⚠️ No service API; only `ConfirmDirective` (`ui/button/confirm.directive.ts:63-97`) creates a component imperatively. The editor is therefore **declared in the scheduler's template** and opened via its `open` model — no new service. |
| Undo infrastructure | ⚠️ Not generic. Pattern to copy: `ui/infinite-canvas/addons/node-editor/node-editor.history.ts` (command + inverse, coalescing, limit). |

---

## 1. Product Manager section

### 1.1 Business logic

The scheduler stays **controlled**: it never mutates `events`. Every change is
emitted as a typed **change request**; the consumer applies it (optimistically
or after a server call) and passes new `events` back. A helper,
`applySchedulerChange(events, change)`, applies a request to an array for
consumers who keep events in memory.

Interactions (Outlook parity):

- **Create:** drag across empty slots (time grid) or days (month / all-day
  row) → a draft block → release opens the quick-create popover (title + Save /
  More options). Double-click/double-tap a slot creates a default-length event.
- **Move:** drag an event to another time/day (snapping to `slotDuration`,
  15-min default), across the all-day row ↔ timed area, and across days in
  month view. Hold `Alt` (or a toolbar "copy" toggle on touch) to duplicate.
- **Resize:** drag the bottom edge (time grid) or the end of a month bar.
- **Keyboard:** with an event focused, `Alt+↑/↓` moves by a slot,
  `Alt+←/→` by a day, `Alt+Shift+↑/↓` resizes; `Enter` opens it; `Delete`
  deletes (with confirm); `N` / `Enter` on an empty slot creates.
- **Quick view:** clicking an event opens a popover with time, zone, location,
  recurrence text, organizer/attendees, and Edit / Delete.
- **Editor:** a dialog (sheet on mobile): title, all-day switch, start
  date+time, end date+time, time zone, repeat (presets + custom RRULE editor
  with live `describeRRule` text and "ends never / on date / after N"),
  calendar, colour, location, description, attendees (display + simple add by
  email), and custom fields via a projected template.
- **Recurring edit scope:** changing or deleting an occurrence of a series
  asks "This event / This and following events / All events" (Outlook
  wording); the emitted change carries the scope and the lib computes the
  resulting series edits (override, split, or series update).
- **Undo:** after a change, a toast offers Undo; `Ctrl/Cmd+Z` inside the
  scheduler undoes the last change (emits the inverse change request).
- **ICS:** `exportICS(range?)` method and optional toolbar actions
  "Import .ics" (emits `importRequest` with parsed events) / "Export".
- **Permissions:** `readonly`, per-event `editable: false`, and per-calendar
  `editable` disable the relevant gestures and controls.

### 1.2 Why the customer wants this

Displaying events is half a calendar; the reason teams buy one is the
direct-manipulation editing and correct recurring-series handling. Getting
"this and following" right across overrides and EXDATEs is exactly where
hand-built calendars corrupt data. A controlled, typed change stream fits
every backend (REST, GraphQL, Firestore) without the library owning state.

### 1.3 Use cases — definition of done

| ID | Use case |
|---|---|
| UC-1 | Dragging across empty slots in the week view shows a draft block snapped to `slotDuration`; releasing opens quick-create; Save emits `eventCreate({ event })` with the dragged range in the display zone (event `timeZone` = display zone). |
| UC-2 | Dragging across days in month view or the all-day row creates an all-day event spanning those days (date-only `start`/exclusive `end`). |
| UC-3 | Dragging an event to another slot/day emits `eventChange({ before, after, scope })` with start/end moved by the snapped delta, preserving duration; dragging between the all-day row and the timed area converts it (timed default length 1 h). |
| UC-4 | Resizing an event's end emits `eventChange` with only `end` changed; the event cannot be resized below one slot or before its start. |
| UC-5 | All drags work with mouse and with touch: touch starts with a long-press (so scrolling still works), follows the finger that started it, auto-scrolls near edges, and a second finger does not end the drag. `Escape` or `touchcancel` cancels and restores. |
| UC-6 | Keyboard move/resize/create/delete as listed in §1.1, each announced ("Moved Standup to Tuesday 10:00"). |
| UC-7 | Clicking an event opens a quick-view popover (dialog-sheet on mobile) with localized time range incl. zone, recurrence description, location, organizer/attendees and Edit/Delete actions. |
| UC-8 | The editor dialog edits every field in §1.1, validates (title required, end after start, valid RRULE, UNTIL after start) with field errors, and Save emits `eventCreate` or `eventChange`; Cancel emits nothing. |
| UC-9 | The repeat field offers None / Daily / Weekdays / Weekly on <day> / Monthly on <ordinal weekday> / Monthly on day <n> / Yearly / Custom; Custom edits FREQ, INTERVAL, BYDAY, monthly mode, end (never / until / count) and shows the live `describeRRule` sentence. |
| UC-10 | The time zone field lists `Intl.supportedValuesOf('timeZone')` with search, shows the current offset ("GMT+2 Jerusalem"), and changing it keeps the wall-clock times as typed (Outlook behaviour). |
| UC-11 | Changing or dragging an occurrence of a recurring series prompts for scope; **This event** emits an override (`seriesId` + `recurrenceId`); **This and following** emits a split (truncated series + new series); **All events** emits a series update that shifts every occurrence by the same delta. Deleting uses the same prompt (EXDATE / truncate / delete series). |
| UC-12 | `applySchedulerChange(events, change)` applies any emitted change (create, change incl. every scope, delete incl. every scope) to an array, and applying the change then its `inverse` returns the original array (deep-equal). |
| UC-13 | After any change a toast with Undo appears; Undo or `Ctrl/Cmd+Z` emits the inverse change; history keeps the last 50 changes. |
| UC-14 | `readonly`, `event.editable === false` and `calendar.editable === false` disable drag, resize, keyboard edit and the Edit/Delete buttons for the affected events, with the quick view still available. |
| UC-15 | `exportICS()` returns a VCALENDAR of the visible (or given) range's series; the toolbar "Import .ics" opens a file picker, parses with `parseICS`, and emits `importRequest({ events, skipped })` — it does not add events itself. |
| UC-16 | **Custom mode:** the consumer can replace the editor entirely (`<ng-template uiSchedulerEditor let-draft let-save="save" let-cancel="cancel">`), add fields to the built-in editor (`<ng-template uiSchedulerEditorFields let-draft>`), or turn off built-in UI (`[editor]="false"` → consumer listens to `editRequest` and opens their own). |
| UC-17 | `eventChange` can be **rejected**: the consumer returns `false` from a `canChange(change)` input function (sync or Promise), and the dragged event snaps back with an announcement; a rejected Promise shows the error via toast. |
| UC-19 | **(rev 2) Type-driven create:** when several `itemTypes` are `creatable`, quick-create shows a type picker (remembering the last choice). A toolbar "New ▾" menu lists types. Drag-create uses the selected type. The draft gets the type's `defaultDuration` and `defaults(draft)`. |
| UC-20 | **(rev 2) The editor renders the item type's `form`** with `ui-form-renderer`: validation, conditional fields, sections and steps all come from the schema. The built-in field types `scheduler:time-range` (start/end/all-day), `scheduler:repeat` (UC-9's editor), `scheduler:timezone` (UC-10's select) and `scheduler:dimension` (UC-22) can be placed anywhere in the schema. When the schema omits the time range, it is inserted first. Values map to the item through the adapter (model spec UC-7). |
| UC-21 | **(rev 2) Per-type editor templates:** `<ng-template uiSchedulerEditor="exam" …>` replaces the editor for one type; a type with no `form` gets only the time fields. The `event` type's form reproduces §1.1's fields, so the Outlook experience is just the default schema. |
| UC-22 | **(rev 2) Availability-aware dimension picker:** the `scheduler:dimension` field (e.g. "Worker") lists the dimension's keys. Each option shows what choosing it would cause, computed with `previewChange`: "Free", "Double-booked 10:00–14:00", "Would exceed 40 h". Options are sorted free first; error options stay selectable unless `blockOn` forbids it. |
| UC-23 | **(rev 2) Live conflict preview while dragging/resizing:** the ghost shows the would-be severity (ring + icon) and a tooltip with the messages ("Dana would be double-booked"); key-level violations that would appear or disappear (coverage) flash in their range. Budget: preview ≤ 4 ms per frame together with drag rendering. |
| UC-24 | **(rev 2) Enforcement policy:** `blockOn: 'error' \| 'warning' \| 'never'` (default `'never'`: allowed, then marked) refuses a drop or save that would add violations at or above that severity, snapping back with an announcement. `confirmOn` (default `'never'`) asks "This change adds 2 warnings: … Save anyway?" first. Emitted changes carry `violationsAdded`/`violationsRemoved` so a backend can log overrides. `doubleBooking: { worker: 'block' }` (model spec UC-27) enforces **its own** rule regardless of `blockOn`; `'mark'` never blocks. With no rules configured, no preview, picker annotation or refusal ever appears, so the default is a plain calendar. ⚠️ **Revision 3:** enforcement follows each violation's **actions** (model spec UC-29). `notify` lets the change through, shows a toast once and emits `ruleNotice`. `confirm` prompts first. `block` refuses the change and announces why. The highest level a change reaches decides what happens, so the 3rd overlap can notify while the 4th is blocked. `blockOn` and `confirmOn` remain only as the fallback for violations that carry no actions. The drag preview names the level the drop would reach. ⚠️ **Revision 4:** actions are developer-registered handlers (model spec UC-32). Before a drop, save or batch commits, the editor runs every `gate` the change would trigger, including async ones. While a gate is pending it shows a pending state, and the change is refused if any gate returns `'block'`. After the commit it runs the `enter`/`leave` hooks. `confirm` and `block` are the built-in gates. |
| UC-25 | **(rev 2, G-6) Bulk editing:** multi-select with Ctrl/Cmd+click, Shift+click, lasso drag in empty space, or a "Select" mode toggle on touch. Then move/resize-by-delta, reassign a dimension ("Assign to…"), delete, or duplicate the selection as one `batch` change. "Copy range…" (e.g. last week → this week) uses `copyRange`, with a preview of the conflicts it would create before applying. Undo treats the batch as one step. |
| UC-26 | **(rev 5) Rule prompt:** every gate a change triggers (single, drag or batch) is shown in **one** dialog. On screens under 640 px it opens as a bottom sheet. The dialog groups the violations by rule and level and states value and bound ("46 h of max 45 h, week 49"). `override` adds a required reason field, hidden when `canOverride` is false. `suggest` lists each fix as a button that applies that change instead. While an async gate is pending, the ghost shows a spinner and a Cancel button. Outcomes are announced to screen readers. |
| UC-27 | **(rev 5) Change rules in the UI:** an item a change rule freezes (e.g. 48 h before its start) shows a lock with the reason in its quick view. A drag still starts, but the ghost shows the refusal before the drop, so the item never snaps back by surprise. A failed `enter`/`update`/`leave` hook (`ruleActionError`) shows an error toast with Retry, which re-runs the hook with the same `instanceId`. |
| UC-18 | Everything works in RTL (drag direction mirrors, `Alt+←/→` follows visual direction), at 320 px (editor becomes a full-height sheet), and on touch-only devices (no hover dependency, ≥ 44 px handles; the resize handle is always visible on touch for the focused event). |

### 1.4 Explicitly out of scope

- Sending invitations, RSVP handling, free/busy lookup, room booking,
  reminders/notifications (consumer concerns; attendees are display + simple
  add).
- Rich-text event descriptions (plain text; a consumer can project the RTE via
  UC-16).
- Conflict detection beyond `canChange` (the consumer decides).
- ~~Multi-select / bulk move of events; copy-paste between days (follow-up).~~
  ⚠️ Revision 2: now in scope (UC-25).
- Persisting undo history across reloads.

---

## 2. QA section — tests are written FIRST

> **The agent must write every test in this section before writing any
> implementation code.**

Use the `team-week` fixture from the views spec. Drag tests drive real pointer
and touch events in the browser leg (`userEvent`/CDP touch), assert emitted
payload **content** and the resulting rendered position after the test host
applies the change via `applySchedulerChange`.

### 2.1 Traceability

| Test ID | Test name | Proves | Type |
|---|---|---|---|
| T-1 | `drag-create in week view snaps to 30-min slots and Save emits the event in the display zone` | UC-1 | browser |
| T-2 | `drag-create across month days creates an all-day event with exclusive end` | UC-2 | browser |
| T-3 | `drag-move by +1 day +90 min keeps duration; all-day ↔ timed conversion` | UC-3 | browser |
| T-4 | `resize changes only end and clamps to one slot` | UC-4 | browser |
| T-5 | `touch: long-press starts, finger identity is followed, second finger ignored, edge auto-scroll, touchcancel restores` | UC-5 | browser |
| T-6 | `Escape mid-drag restores and emits nothing` | UC-5 | browser |
| T-7 | `keyboard Alt+arrows move/resize, N creates, Delete confirms — each announced` | UC-6 | browser |
| T-8 | `quick view shows zone-qualified time, describeRRule text, attendees; Edit/Delete present` | UC-7 | component |
| T-9 | `editor validates required title, end after start, until after start; Save emits create vs change; Cancel emits nothing` | UC-8 | component |
| T-10 | `repeat presets map to the expected RRULE for a Tuesday 2nd-week start; Custom builds FREQ/INTERVAL/BYDAY/ends and shows the live sentence` | UC-9 | component |
| T-11 | `time zone search finds "Jerusalem", shows offset, and keeps typed wall-clock times when changed` | UC-10 | component |
| T-12 | `scope prompt: this → override; following → split; all → series shift — for move and for delete` | UC-11 | component |
| T-13 | `applySchedulerChange + inverse round-trips every change kind and scope` (table-driven over the fixture, incl. a series that already has overrides and EXDATEs) | UC-12 | unit |
| T-14 | `undo toast and Ctrl+Z emit the inverse; history capped at 50` | UC-13 | component |
| T-15 | `readonly / editable:false / calendar editable:false disable gestures and buttons but keep quick view` | UC-14 | component |
| T-16 | `exportICS round-trips through parseICS; import emits importRequest with parsed + skipped` | UC-15 | component |
| T-17 | `custom editor template, extra editor fields, and editor=false + editRequest` | UC-16 | component |
| T-18 | `canChange false (sync) snaps back with announcement; rejected Promise snaps back and toasts` | UC-17 | browser |
| T-19 | `RTL drag direction and Alt+←/→ follow visual direction; 320px editor is a full sheet; coarse-pointer handle ≥ 44px` | UC-18 | browser |
| T-20 | Storybook: create, move, resize, recurring scope prompt, editor (all repeat modes), readonly, custom editor — axe clean (dialog + popover open states included) | all | a11y |
| T-22 | (rev 2) `type picker on quick-create; "New ▾" menu; defaults and defaultDuration applied` | UC-19 | component |
| T-23 | (rev 2) `roster shift editor renders the shift type's FormSchema (worker, role, break) with scheduler:time-range first; save patches the Shift through the adapter (only changed fields differ)` | UC-20 | component |
| T-24 | (rev 2) `per-type editor template; event type reproduces the Outlook fields` | UC-21 | component |
| T-25 | (rev 2) `worker picker annotations match previewChange for each candidate on the roster fixture; free first` | UC-22 | component |
| T-26 | (rev 2) `drag ghost shows would-be error over a double booking and clears when moved away; coverage gap flashes` | UC-23 | browser |
| T-27 | (rev 2) `blockOn error refuses the drop; confirmOn warning prompts; payload carries violationsAdded/Removed` | UC-24 | browser |
| T-29 | `default: dragging onto an overlapping time just moves it (no preview, no prompt); doubleBooking worker 'block' refuses a double-booking drop even with blockOn 'never'; 'mark' allows and marks` | UC-24 | browser | ⚠️ superseded by T-30 (revision 3) |
| T-30 | (rev 3) `room { notifyAt: 3, blockAt: 4 }: 2nd booking moves silently; 3rd is saved, toasts once and emits ruleNotice, leaves no marking; 4th snaps back with the reason announced; confirmAt prompts and Cancel emits nothing; the drag preview shows the level the drop would reach. Same for create and for a batch (a batch is refused if any item reaches a block level)` | UC-24 (rev 3) | browser |
| T-28 | (rev 2) `multi-select (mouse, keyboard, lasso, touch select mode) → batch move/assign/delete/duplicate; copy last week previews conflicts then applies; one undo restores all` | UC-25 | browser |
| T-31 | (rev 5) `a refused move with override: the dialog lists "46 h of max 45 h", the reason is required, and the saved change carries meta.overrides; canOverride false hides the option; suggest applies the nearest free slot; copying a batch week shows one dialog; a pending async gate shows the spinner and Cancel; < 640 px renders a bottom sheet; axe clean` | UC-26 | browser |
| T-32 | `an item 47 h before its start shows the lock and its reason; the drag ghost shows the refusal before the drop; a failing enter hook shows the error toast, and Retry re-runs it with the same instanceId` | UC-27 | browser |
| T-21 | e2e: consumer install; create by drag; move; edit title in dialog; change a recurring occurrence with "This event"; undo | UC-1, UC-3, UC-8, UC-11, UC-13 | e2e |

### 2.2 Edge cases

Drag across a DST transition (wall-clock delta preserved for the event's own
zone); move an occurrence onto another occurrence of the same series; "this and
following" on the **first** occurrence (= all) and on the **last**; COUNT-based
series split; delete the only remaining occurrence; drag ending outside the
scheduler (cancels); drag while the grid is scrolled; two quick successive
changes before the consumer echoes `events` (draft stays at the new place until
the echo or a timeout of 5 s, then reverts with an announcement).

### 2.3 Coverage

New code ≥ 95% lines; `scheduler-changes.ts` (apply/inverse) 100%.

### 2.4 Mutation check (before Done)

Use the display zone for the drag delta of an event in another zone; make
"all events" also move overrides that were moved individually; drop the
`touchcancel` restore; emit `eventChange` on Cancel; invert the RTL day delta;
skip the scope prompt for overrides.

---

## 3. Architecture section

### 3.1 Usability

**Simple mode — in-memory**

```ts
events = signal<SchedulerEvent[]>(seed);
onChange(change: SchedulerChange) {
  this.events.update(list => applySchedulerChange(list, change));
}
```

```html
<ui-scheduler [events]="events()"
  (eventCreate)="onChange($event)" (eventChange)="onChange($event)" (eventDelete)="onChange($event)" />
```

**Server-backed with veto**

```html
<ui-scheduler [events]="events()" [canChange]="saveToServer" (eventChange)="onChange($event)" />
```

```ts
saveToServer = (change: SchedulerChange) =>
  firstValueFrom(this.api.save(change)).then(() => true);
```

**Custom editor**

```html
<ui-scheduler [events]="events()">
  <ng-template uiSchedulerEditorFields let-draft>
    <ui-field><ui-field-label>Project</ui-field-label>
      <ui-select [(value)]="draft.meta.projectId" [options]="projects()" />
    </ui-field>
  </ng-template>
</ui-scheduler>
```

New inputs: `readonly = false`, `editor = true`, `canChange?:
(c: SchedulerChange) => boolean | Promise<boolean>`, `snapMinutes?` (default
`slotDuration`), `defaultEventMinutes = 60`, `undo = true`,
`icsActions = false`. Outputs: `eventCreate`, `eventChange`, `eventDelete`
(all `SchedulerChange`), `editRequest`, `importRequest`. Methods:
`exportICS(range?)`, `undo()`, `openEditor(occurrenceOrDraft)`.

```ts
export type SchedulerScope = 'this' | 'following' | 'all';
export type SchedulerChange =
  | { kind: 'create'; event: SchedulerEvent }
  | { kind: 'update'; before: SchedulerEvent; after: SchedulerEvent; scope?: SchedulerScope; occurrenceKey?: string }
  | { kind: 'delete'; event: SchedulerEvent; scope?: SchedulerScope; occurrenceKey?: string };
export function applySchedulerChange(events: SchedulerEvent[], change: SchedulerChange): SchedulerEvent[];
export function invertSchedulerChange(change: SchedulerChange): SchedulerChange;
```

The scoped change is **expressed as data** (scope + occurrence key);
`applySchedulerChange` uses the lib's `splitSeries`/override helpers so the
consumer's backend can do the same on the server with the same pure code.

### 3.2 Efficiency

Drag feedback updates only the dragged block's CSS variables in an rAF loop
(no re-layout of other events until drop): < 4 ms per move frame p95 with 500
events in view (measured, best of 3). The editor dialog is lazily rendered
(`@if (editorOpen())`).

### 3.3 DX

- One union type, two helpers; every output uses the same `SchedulerChange`.
- Dev-mode warning when `eventChange` has no listener and `readonly` is false:
  "ui-scheduler: events can be dragged but nothing listens to (eventChange);
  set [readonly]=\"true\" or handle the change."
- Docs: "Saving changes", "Recurring edits explained" (with the three scopes
  drawn), "Using your own editor".

### 3.4 Implementation options

**Option 1 — Uncontrolled: the scheduler owns an internal copy and emits the
new array.**
Pros: zero wiring for demos. Cons: two sources of truth; server rejections and
concurrent updates are awkward; recurring-scope results hidden inside the
component.

**Option 2 — Controlled: emit typed change requests; ship pure
`applySchedulerChange`/`invertSchedulerChange`.**
Pros: one source of truth, backend-agnostic, undo is just "emit the inverse",
the same code can run server-side. Cons: one line of wiring for the simplest
case (shown above).

**✅ Chosen: Option 2.** It is also the only one where undo and `canChange`
are simple.

**Drag sub-decision:** pointer handling uses `onPointerDrag` + long-press
start on touch (Option A) vs Pointer Events with `setPointerCapture` (Option B).
B is cleaner, but the library standardised on `lib/touch.ts` (CLAUDE.md §6,
resizable/slider/sortable), and #297 is fixing finger identity there — sharing
that fix is worth more than API elegance. **Chosen: A.**

### 3.5 Files

```text
packages/components/ui/scheduler/
  scheduler-changes.ts (+ .spec.ts)      # apply/invert, pure
  scheduler-drag.ts                      # gesture state machine, no DOM writes outside the dragged block
  scheduler-history.ts                   # undo stack (pattern: node-editor.history.ts)
  sub/scheduler-quick-view.component.ts / .html
  sub/scheduler-editor.component.ts / .html / .css
  sub/scheduler-recurrence-editor.component.ts / .html
  sub/scheduler-timezone-select.component.ts / .html
  sub/scheduler-scope-prompt.component.ts / .html   # uses ui-alert-dialog
  scheduler.locales.ts                   # extend with editor/scope/undo labels (all 10 locales)
```

### 3.6 Risks

| Risk | Mitigation |
|---|---|
| Touch drag vs scroll conflict | long-press to start, `touch-action: none` only on the dragged block, T-5 |
| `lib/touch.ts` API changes from #297/#306 | build after merge; re-read signatures (banner note in §0) |
| Recurring-scope data corruption | pure apply/invert with T-13 round-trip over overrides + EXDATEs |
| Optimistic echo races | draft hold + 5 s revert (§2.2) |
| Editor size on mobile | sheet variant + T-19 at 320 px |

---

## 4. Task table (ordered = implementation order)

| # | Task | Proves | Status | Completed | Score | Retrospective |
|---|------|--------|--------|-----------|-------|---------------|
| 1 | ~~Write failing T-13; implement `scheduler-changes.ts` (apply/invert, all scopes)~~ ⚠️ Superseded (revision 2): done in `scheduler-model-and-rules-spec.md` task 5. Here only **verify** T-13 there covers the scopes this UI emits, and tighten `SchedulerItemType.form` to `FormSchema` if the model spec left it `unknown`. | UC-11, UC-12 | ⬜ Not started | — | — | — |
| 2 | Write failing T-1…T-7, T-18; implement drag state machine: create, move, resize, touch, keyboard, `canChange` | UC-1…UC-6, UC-17 | ⬜ Not started | — | — | — |
| 3 | Write failing T-8, T-12, T-15; quick view, scope prompt, readonly/editable gating, delete | UC-7, UC-11, UC-14 | ⬜ Not started | — | — | — |
| 4 | Write failing T-9…T-11; editor dialog, recurrence editor, time zone select | UC-8…UC-10 | ⬜ Not started | — | — | — |
| 5 | Write failing T-14, T-16, T-17; undo history + toast, ICS import/export actions, custom editor slots | UC-13, UC-15, UC-16 | ⬜ Not started | — | — | — |
| 6 | T-19 RTL/mobile/touch polish; perf measurement §3.2 | UC-18 | ⬜ Not started | — | — | — |
| 6a | (rev 2) Write failing T-22…T-24; type-driven create and form-renderer editor with the scheduler field types (rework task 4's editor onto this if task 4 is done) | UC-19…UC-21 | ⬜ Not started | — | — | — |
| 6b | (rev 2) Write failing T-25…T-27; availability-aware dimension picker, live conflict preview, `blockOn`/`confirmOn` | UC-22…UC-24 | ⬜ Not started | — | — | — |
| 6b+ | Write failing T-29; per-rule enforcement from the `doubleBooking` shorthand ⚠️ rev 3: write T-30 instead; per-level actions (`notify` → toast + `ruleNotice`, `confirm` → prompt, `block` → refuse) drive enforcement, and `blockOn`/`confirmOn` apply only to violations that carry no actions | UC-24 | ⬜ Not started | — | — | — |
| 6c | (rev 2) Write failing T-28; multi-select, batch operations, copy range | UC-25 | ⬜ Not started | — | — | — |
| 6d | (rev 5) Write failing T-31, T-32; rule prompt (override reason, suggest fixes, aggregated batch, pending gates, bottom sheet), change-rule lock and pre-drop refusal, `ruleActionError` toast with Retry | UC-26, UC-27 | ⬜ Not started | — | — | — |
| 7 | Storybook (T-20, plus roster editing with conflicts), demo page "Outlook-style team calendar" with copy-paste examples, extend e2e (T-21), `sync-registry --fix`, `docs:regen`, mutation check §2.4 | all | ⬜ Not started | — | — | — |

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
