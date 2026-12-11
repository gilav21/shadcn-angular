# Scheduler — Use Cases & Integrations Analysis (2026-12-04)

Input to the scheduler specs, written at the maintainer's request: *"Think
about other possibilities to use it and what would they require, how will
devs connect it to different systems for different uses."*

The method: list the domains people actually build schedulers for, write down
what each needs, and check every need against the **bones** in
`scheduler-model-and-rules-spec.md`, which provides the adapter, dimensions,
item types, markings, rules and changes. A need the bones already meet costs
nothing. A need they don't meet becomes a requirement below (§3), and each
requirement is assigned to a spec. Anything left out is listed in §5 with the
reason.

---

## 1. Domains → what each needs

| # | Domain | Typical data | Dimensions | Rules | Views | Special needs |
|---|---|---|---|---|---|---|
| 1 | **Team meetings** (Outlook-like) | meeting, attendees, room | person, room | no overlap per room; soft overlap per person | week, day, month, agenda | free/busy of others as shading; **"find a time"** for N people |
| 2 | **Work shifts / rosters** (hospital, retail, security, call center) | shift, worker, site, role | worker, site, role | no overlap per worker; **rest gap** (11 h); **max hours/week**; qualified worker; **coverage** ("≥ 3 nurses on Ward A at all times"); unassigned shift | **timeline** row per worker; week per site | open shifts; copy last week; bulk assign; publish/draft status; import from Excel |
| 3 | **School / university timetable** | lecture, teacher(s), room, class group | teacher, room, group | no overlap per teacher/room/group; **room capacity ≥ group size**; max lessons per day per group | week by group / teacher / room; columns per room | **named periods** (P1 08:00–08:45, breaks); term dates; holidays cancel lessons; A/B week rotation |
| 4 | **Clinic / salon / service appointments** | appointment, provider, service, client | provider, chair/room | within provider hours; **buffer between** appointments; service-specific duration | day by provider (columns); week | public booking page = **free slots for a duration**; overbooking limits; no-show status |
| 5 | **Room / equipment / vehicle booking** | booking, resource | resource, building | capacity; within opening hours; approval needed | timeline row per resource; day columns | **status** (pending/approved/rejected) styling; check-in/out |
| 6 | **Hotel / rental / parking** (nights or days) | reservation, unit | unit, unit type | no overlap per unit; min stay | **timeline in days** (nights), months | day granularity, check-in at 14:00/out at 11:00; drag to change unit |
| 7 | **Field service / technicians** | job, technician, location | technician, region | **travel time** between consecutive jobs (gap depends on the pair); skills | timeline per technician; map (out of scope) | unscheduled job list → drag onto a technician |
| 8 | **Production / machine scheduling** | job, machine, product | machine, line | **setup time** between different product types; maintenance blocks | timeline per machine (hours → days) | backlog of unscheduled jobs; capacity per machine |
| 9 | **Sports / venue fixtures** | match, teams, pitch, referee | team, pitch, referee | no overlap per team/pitch/referee; **min rest days** per team | month, timeline per pitch | home/away balance (custom rule) |
| 10 | **Exams** | exam, group, room, invigilator | group, room, invigilator | **max 1 exam per day per group** (count, not minutes); room capacity | week, timeline per room | — |
| 11 | **Leave / vacation planning** | leave request, employee, team | employee, team | **max N absent per team at once**; min staffing | year/month timeline per employee | all-day multi-week items; approval status |
| 12 | **On-call rotations** | rotation slot, engineer | engineer, team | rest gap; fair distribution (custom) | timeline per team | rotation generator (recipe, not core) |
| 13 | **Content / marketing calendar** | post, channel, campaign | channel, campaign | max posts per channel per day | month, agenda | drag between days; status (draft/scheduled/published) |
| 14 | **Conference agenda** | session, track, room, speaker | track, room, speaker | no overlap per speaker/room | **columns per track/room** for one day | public read-only view |
| 15 | **Personal / habit planner** | task, area | area | none | week, month | quick add; minimal UI |

## 2. What the bones already cover

From `scheduler-model-and-rules-spec.md`:

- Any data shape, through the adapter.
- Several dimensions per item, and several keys per dimension (co-teaching).
- Item types, each with its own form.
- Markings that shade, block or skip.
- Recurrence, including A/B weeks through `INTERVAL=2`.
- The built-in rules: `noDoubleBooking`, `capacity` (⚠️ rev 3: both merged into `concurrency` with threshold levels and per-level actions, e.g. notify at 3 and block at 4), `minGap`, `maxMinutesPerPeriod`, `duration`, `withinWindows`, `requireDimension`, `respectBlocks`.
- Custom rules, so domain-specific checks (qualified worker, home/away balance) are a function.
- `previewChange` for live feedback during drag.
- `validateSchedule` on the server.

Domains 1, 3, 5, 9, 13, 14 and 15 need nothing beyond the bones apart from view features.

## 3. Gaps found → new requirements

| ID | Requirement | Needed by | Goes to |
|---|---|---|---|
| G-1 | **Coverage / staffing rule**: `coverage({ dimension: 'ward', role?, min: (key, time) => n })` reports *time ranges per key* where too few items are scheduled. Its violations have **no item**, so the engine and views must support key-level violations. | 2, 11 | model spec |
| G-2 | `capacity` with **`weight`**: the sum of `weight(item)` must stay ≤ `max(key)`, e.g. students in the group ≤ seats in the room. | 3, 10, 5 | model spec |
| G-3 | **`maxPerPeriod`** with `measure: 'minutes' \| 'count'`, generalizing `maxMinutesPerPeriod` (exams per day, posts per day). | 10, 13, 2 | model spec |
| G-4 | `minGap` where **`minutes` is a function of the pair** `(a, b)`: travel time, setup time between product types. | 7, 8 | model spec |
| G-5 | **`findFreeSlots`**: for a duration and a set of keys, within windows, minus busy items and blocks, return candidate slots. Needed for "find a time" and public booking. | 1, 4, 5 | model spec |
| G-6 | **Batch changes**: one change that creates, updates or deletes many items, undoable as one step. Plus `copyRange` ("copy last week's roster to this week") and bulk reassign. | 2, 8, 12 | model spec (+ editing UI) |
| G-7 | **Status / item classes**: `itemClass(occ, violations)` and per-type status styling (draft, pending, approved, cancelled, no-show), with no fixed status enum. | 2, 4, 5, 11, 13 | views spec |
| G-8 | **Named, non-uniform time slots** (school periods, clinic slots) for the time grid: labels, snapping and selecting a whole period. | 3, 4 | views spec |
| G-9 | **Timeline in days, weeks or months** (nights, leave, production), not only hours; group hierarchy (department → worker); virtualized rows (500 workers). | 2, 6, 8, 11 | grouped views spec |
| G-10 | **Unscheduled items tray**: items without a time (open jobs, backlog) listed beside the timeline and dragged onto a key and time. | 7, 8, 2 | grouped views spec |
| G-11 | **Data source and sync**: loading by visible range, caching ranges, optimistic saves with rollback, optimistic concurrency (version/etag), and realtime deltas from other users (WebSocket/SSE/Supabase/Firestore). | all multi-user | new data spec |
| G-12 | **External calendar shapes**: ready adapters for the Google Calendar `Event` resource and the Microsoft Graph `event` resource, plus ICS feeds (CalDAV, Outlook/Google "secret iCal address"). Mapping only, no API calls or auth. | 1, 4, 5 | new data spec |
| G-13 | **Spreadsheet import**: XLSX or CSV → column mapping (`ui-field-mapper`) → typed items → validation report → `batch` create. Spreadsheet **export** of a range (CSV/XLSX). | 2, 3, 10 | new data spec |
| G-14 | **Free/busy overlays from other sources**: read-only external busy times shown as `shade`/`block` markings per key. | 1, 4 | new data spec (a marking source) |
| G-15 | **Starter kits**: complete, copy-paste screens that prove the bones work for different domains (shift roster, school timetable, clinic booking, room booking). | adoption | new starter-kits spec |

## 4. How developers connect it to their systems

The scheduler core never talks to a server. Developers connect at **four seams**:

1. **Read**: a `SchedulerDataSource<T>.load(range, { signal })` returning
   `T[]`, as a Promise or an Observable. The scheduler calls it for each
   visible range and caches loaded ranges.
2. **Write**: `SchedulerDataSource<T>.save(change)` for each `SchedulerChange<T>`
   (or a batch). The scheduler applies the change optimistically, rolls back
   on rejection, and refetches on a version conflict (HTTP 409 or a
   `version` mismatch). The `canChange` veto from the editing spec stays.
3. **Live updates**: `SchedulerDataSource<T>.subscribe?(range, push)` takes a
   callback that receives `{ upserted: T[], removed: id[] }` deltas from
   WebSocket, SSE, SignalR, Supabase Realtime, Firestore `onSnapshot` or
   polling. The deltas are merged by id.
4. **Server rules**: the same `lib/scheduler` files run in Node.
   - `validateSchedule` rejects illegal changes server-side with the same
     messages the UI shows.
   - `expandRecurrence` drives reminder jobs.
   - `toICS` serves calendar feeds.

Recipes to ship in docs, each tested as a demo:

- **REST**: `createFetchDataSource({ url, toQuery(range), parse })`. It is a
  small helper over `fetch` with AbortSignal, so it adds no dependency.
- **Angular `HttpClient`**: return the Observable; no helper needed.
- **Supabase / Firestore / SignalR realtime**: `subscribe` examples. These
  live in docs only and are never imported by the library.
- **Google Calendar / Microsoft 365**: the consumer's backend calls the API.
  The frontend uses `GOOGLE_EVENT_ADAPTER` / `GRAPH_EVENT_ADAPTER` so the
  scheduler reads the API's own JSON with no mapping.
- **ICS feed subscription**: the backend proxies the feed, and `parseICS`
  turns it into items.
- **Excel roster import**: the `ui-scheduler-import` flow (G-13).
- **Node validation**: an Express/Nest handler example that calls
  `validateSchedule` before writing.

**Packaging note:** consumers who also run Node backends would benefit from
a compiled `lib/scheduler` package, like the rte and data-table packages, so
the backend can `npm install` it instead of copying files. This is a decision
for the maintainer after the core lands. It is recorded here, not specced.

## 5. Deliberately not covered (and why)

| Item | Why not |
|---|---|
| Automatic roster or timetable **solving** | A different product (constraint solving). `previewChange`, `findFreeSlots` and `validateSchedule` are the hooks a solver would use. |
| Gantt dependencies (arrows, critical path) | A project-planning product. A custom rule can still check order. |
| Maps / route optimisation (field service) | Needs map data and breaks zero-dependency. Travel time comes in through G-4's function. |
| Calling Google, Microsoft or CalDAV APIs directly | Needs auth, secrets and server code. The shapes are supported (G-12) and the call stays in the consumer's backend. |
| Notifications / reminders / invitations (iTIP) | Server concerns. Change outputs and `toICS` are the hooks. |
| Payments for bookings | Out of the component's domain. |
| Presence cursors / collaborative editing | Realtime deltas (G-11) cover data freshness, which is what scheduling needs. |
