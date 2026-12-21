# Diff Viewer Review — Spec

> # ⛔ PREREQUISITE: `specs/diff-viewer-spec.md` merged
>
> Builds on `ui-diff-viewer` (Wave 0, branch `specs/large-components`),
> including the wrap toggle, the "Viewed" checkbox and the per-file fold added
> 2026-12-11 (`e2013a9d`, `7ac79039`). Do not start before Wave 0 is on master.

**Status:** 🚧 in review. Decisions D1–D15 taken (D6 decided 2026-12-11, see the
build log). Tasks 1–12 built by 2026-12-14: the library, the host formats, the threads, replies,
agents, suggestions, new threads, navigation, the rail, the `@` invite, custom threads, the docs,
e2e, performance and the 320 px pass. Open: 0.2, the suggestion reading flagged in the 2026-12-13
log, the format questions in the 10a–10d log, the ⚠️ items in the 2026-12-14 log, and the Sonar
gate, which the lead runs. Wireframes: `specs/diff-viewer-review-wireframes.html`.
**Scope:** review conversations on lines or selected text, suggested changes
with accept/decline, and reviews written by agents, on `ui-diff-viewer`.
**Source:** owner's request 2026-12-11: "modern diff viewers also have an
option to add comments on specific selected text as a review, and accept and
decline that. Now, in the agentic age, agents mostly review and add comments
on PRs." Follow-up the same day (D12): "code review is a back and forth, not a
one-time sticky note."

---

## 0. Decisions

### 0.1 Taken by the owner (2026-12-11)

| # | Question | Decision |
|---|---|---|
| D1 | What can a thread point at? | **Lines and an exact text selection inside them.** Anchor = side + line range + optional column range. |
| D2 | Who owns the data? | **The app (controlled).** The app passes `[threads]` and handles events; the viewer renders and emits, never stores. |
| D3 | Where does a thread render? | **Both, the developer chooses:** `threadLayout="inline"` (default; threads under the lines they point at) or `"rail"` (threads beside the code, markers in the lines). A rail narrower than `autoInlineBelow` renders inline, the way split falls back to unified, so phones have one layout. |
| D4 | How is a suggestion applied? | **Accept carries the patched text** from a pure, tested `applySuggestion()`. The app decides whether to keep it. |
| D5 | What marks a person or an agent? | **Both have the same fields.** Every author says whether it is a person or an agent, and an agent says which one: product and model, e.g. "Claude Code · Opus 5.5", "Gemini Carbon". **Severity** (`error` / `warning` / `info`) is open to both and **colours the thread** (edge, anchored line, header count), so a reader sees what to look at first. No confidence score. |
| D6 | The code a thread points at changed | **The GitHub way.** The thread is marked **Outdated** and stays open; only a person (or the app) pressing **Resolve** makes it resolved: a check, greyed, folded. Outdated and resolved are independent, as on GitHub: a thread can be outdated and open, or outdated and resolved. See 0.3. (Owner, 2026-12-11.) |
| D7 | What format do reviews arrive in? | **Our model follows GitHub.** There is no shared standard (0.4). **A converter for each big host** — GitHub, GitLab, Gitea/Forgejo, Bitbucket Cloud, Bitbucket Data Center, Azure DevOps, Gerrit — plus import from the agent/linter formats SARIF and reviewdog. **New formats plug in** through one small public interface, `DiffReviewFormat`, with a contract checker a new converter runs to prove itself (0.5). (Owner, 2026-12-11.) |
| D8 | Multi-file review container | **A separate spec** (`ui-diff-review`: file list, "3 of 12 viewed", submit). |
| D9 | Message bodies | **Markdown, through the existing sanitized `rich-text-view`**, loaded lazily; plain text when it is not installed. |
| D10 | Draft reviews | **No pending state inside the viewer**: every action emits at once and the app batches if it wants; a message may carry `pending` to render as a draft. |
| D11 | Authoring | **Full authoring**, each part behind its own flag (`commentable` for new threads and replies). |
| D12 | One comment or a conversation? | **A conversation.** A thread has an id; each message in it has its own id. People and agents reply to each other in the same thread. **Replying in a thread that has an agent asks that agent to answer** — no separate "Ask agent" button (owner: "isn't it just triggered by writing a comment?"). The viewer emits `(agentReplyRequest)` for each agent in the thread along with `(messageCreate)`; the app runs the agent and streams its answer back. |
| D14 | Avatars | **The app passes each author's picture** (`avatarUrl`, for people and agents alike); a person without one shows initials. **An agent always looks like an agent:** rounded square instead of a circle, and without `avatarUrl` a default agent avatar (the library's bot icon); with one (say the app's logo for that agent) a small agent badge is added in the corner, so a face can never pass for a person. A picture that fails to load falls back the same way. `<ng-template uiDiffAvatar let-author>` renders every avatar the app's own way. (Owner, 2026-12-11.) |
| D15 | Invite an agent | **Yes** (owner, 2026-12-11, from the agent-age list). A person brings an agent into any thread, or starts one on selected code addressed to an agent, by typing `@` and picking from `[agents]` (the agents the app offers). The viewer emits `(agentReplyRequest)` for each agent mentioned, and from then on that agent is in the thread (D12). The mention is stored in the message (`mentions: string[]` of author ids), so converters can write it as the host's @mention text. |
| D13 | Accept button style | **Not the black primary button.** Accept is an outline button with a green (success) accent; Decline a plain outline button. (Owner, on the wireframes.) |

### 0.2 Still open

- **Agent replies to every reply?** As decided (D12), every reply in a thread
  with an agent asks it to answer, including a person's "thanks" or a remark
  meant for a colleague. The app sees each request and may skip some (its own
  rule, or a per-thread "mute agent" it stores). If that proves noisy, a
  composer option "don't ask the agent" is the fallback; not planned now.

### 0.3 D6: outdated, the GitHub way

GitHub (checked 2026-12-11): when the exact line a review comment points at
changes in a later push, the conversation is marked **Outdated**. Outdated is
not resolved: the conversation stays unresolved until someone presses
**Resolve conversation**, which collapses it. A filter lists unresolved,
resolved and outdated threads. Nothing found says an outdated thread is ever
resolved automatically. We do the same:

| Data | Set by | Shown as |
|---|---|---|
| `state: 'open'` | default; Reopen | coloured by severity |
| `state: 'resolved'` | a person (or the app) pressing Resolve | ✓ Resolved, greyed, folded; "Show" opens it |
| `outdated: true` | `anchorThread()` when the anchored text changed, or the host said so on import | an **Outdated** label; the thread shows the code it was written against instead of pointing at the current line. Open stays open, resolved stays resolved. |

A thread whose anchored text only **moved** (it appears exactly once,
unchanged, elsewhere) follows it and is not outdated — never a fuzzy guess.
Labels are locale strings, so a team can rename them. The filter (task 8)
offers open / resolved / outdated, as GitHub's does.

### 0.4 D7 research: is there a standard? (checked 2026-12-11)

No. Each host has its own shape, and the agent/linter world has two more:

| Source | Where a comment points | Suggestions |
|---|---|---|
| GitHub REST (pull request review comments) | `path`, `line` + `side` (`LEFT`/`RIGHT`), and for a range `start_line` + `start_side`. The older `position` counts lines from the first `@@` hunk and is superseded. | A fenced block with the `suggestion` info string in the body replaces `start_line..line`. ⚠️ Taken from general knowledge, not confirmed by the search — verify against the current docs in task 9. |
| GitLab (merge request discussions) | `position` with `new_path`/`old_path`, `new_line`/`old_line`, a `line_range` with start/end, and the base/start/head SHAs. Community reports call the line-range docs incomplete. | Fenced block ```` ```suggestion:-N+M ```` (lines above/below the anchor); applied with `PUT /suggestions/:id/apply`. |
| Gitea / Forgejo | `path`, `old_position` / `new_position` (line numbers, one of them). | No suggestion support found. Not verified; a later converter. |
| reviewdog RDFormat (`rdjson`) | Ranges with severity, rule code and URL. | Yes. reviewdog's own format; it posts to GitHub and GitLab. |
| SARIF 2.x (OASIS standard) | Static-analysis results with ranges and `level` (`error`/`warning`/`note`). | Fixes. GitHub code scanning reads it. |

Added after D7 (searched 2026-12-11; every converter task re-checks its host's
current docs before coding — these are what the search showed, not a contract):

| Source | Where a comment points | Threads / state | Suggestions |
|---|---|---|---|
| Bitbucket Cloud (API 2.0) | an `inline` object: `path` with `from` (old line) or `to` (new line). Community threads report anchoring that silently falls back to a general comment. | replies by `parent.id` | none found |
| Bitbucket Data Center | an `anchor` on the comment (line, line type, file type — fields not confirmed by the search) | replies nested in `comments` | yes: a `comments/{id}/apply-suggestion` endpoint exists; the body syntax is unconfirmed |
| Azure DevOps (Repos) | a thread's `threadContext`: `filePath` and `leftFileStart/End` or `rightFileStart/End`, each `{ line, offset }` — line *and column*, a close match for D1 | a thread holds comments; thread `status` (enum values not confirmed by the search) | unconfirmed |
| Gerrit | `line`, or `range` `{ start_line, start_character, end_line, end_character }` (lines 1-based, characters 0-based, end exclusive) — also columns | `in_reply_to` the parent comment's id; `unresolved` flag | `fix_suggestions` (replacements), moved from robot comments to all comments |

**Plan:** our model follows GitHub's (side + start/end line) plus columns (D1);
every converter maps onto it. Hosts that carry columns (Azure DevOps, Gerrit)
keep them; the rest anchor whole lines. Each converter reads and writes; the
agent/linter formats (SARIF, rdjson) are import only. A field a host cannot
hold (a column on GitHub, a severity on GitLab) is dropped on write and listed
in the write result's `dropped`, never silently lost.

Sources for the added hosts: [Azure DevOps: Pull Request Threads - Create](https://learn.microsoft.com/en-us/rest/api/azure/devops/git/pull-request-threads/create), [CommentThreadContext](https://learn.microsoft.com/en-us/javascript/api/azure-devops-extension-api/commentthreadcontext), [Gerrit REST API: changes](https://gerrit-review.googlesource.com/Documentation/rest-api-changes.html), [Gerrit: move fix-suggestions to Comment](https://gerrit.googlesource.com/gerrit.git/+/ad9efd470ea1867b1a47bac4c82bbdf4756f9dbc%5E%21), [Bitbucket DC REST: pull requests](https://developer.atlassian.com/server/bitbucket/rest/v902/api-group-pull-requests), [Atlassian community: inline PR comments](https://community.developer.atlassian.com/t/api-post-endpoint-for-inline-pull-request-comments/60452), [GitHub changelog: comment outdating](https://github.blog/changelog/2018-09-25-precision-review-comment-outdating/).

### 0.5 D7: adding a format

The converters are not special: each is a plain object implementing a public
interface, and an app's own format for a product that does not exist yet is
built the same way, with no change to the library.

```ts
interface DiffReviewFormat<TIn, TOut = TIn> {
  readonly id: string;                         // 'github', 'acme-review'
  read(data: TIn, ctx: DiffReviewContext): DiffReviewRead;
  write?(threads: readonly DiffThread[], ctx: DiffReviewContext): DiffReviewWrite<TOut>;
}
interface DiffReviewContext { path: string; oldText?: string; newText?: string }
interface DiffReviewRead  { threads: DiffThread[]; skipped: { item: unknown; reason: string }[] }
interface DiffReviewWrite<T> { data: T; dropped: { threadId: string; field: string }[] }
```

- The viewer only ever takes `DiffThread[]`; a format is used by the app:
  `[threads]="github.read(json, { path }).threads"`. No registry, no DI
  (house rule): the app imports the format it needs.
- **Shared helpers** a new format reuses instead of rewriting: fenced
  suggestion blocks (`parseSuggestionFence` / `fenceSuggestion`, with
  GitHub's and GitLab's `-N+M` variants), severity maps, author building
  (person/agent, D5), reply chains from a parent-id field into ordered
  messages, and `anchorThread` for outdated (D6).
- **Contract checker** `checkReviewFormat(format, samples)` returns a list of
  problems (empty = passes), framework-free so any test runner uses it: every
  sample reads without throwing; every thread has a valid anchor and ids;
  `read(write(t))` keeps anchor, bodies, reply order, resolved state and
  suggestions, except what `dropped` lists; malformed items land in
  `skipped` with a reason. Every built-in converter passes it in its own
  spec, so the checker is proven before an app relies on it.
- Each converter is its own lib file, shipped as a diff-viewer addon, so an
  app installs only the hosts it uses.

Sources: [GitHub REST: pull request review comments](https://docs.github.com/en/rest/pulls/comments),
[GitHub REST: pull request reviews](https://docs.github.com/en/rest/pulls/reviews),
[GitLab Suggest Changes API](https://docs.gitlab.com/api/suggestions),
[GitLab forum: discussion on a line range](https://forum.gitlab.com/t/api-request-to-create-a-discussion-on-a-line-range/79157),
[GitLab issue 35935: discussion API underdocumented](https://gitlab.com/gitlab-org/gitlab/-/issues/35935),
[Gitea `pull_review.go`](https://www.github.com/go-gitea/gitea/blob/main/modules/structs/pull_review.go),
[reviewdog](https://github.com/reviewdog/reviewdog),
[SARIF 2.0 (OASIS)](https://docs.oasis-open.org/sarif/sarif/v2.0/csprd01/sarif-v2.0-csprd01.html).

---

## 1. Product Manager section

### 1.1 Business logic

A review is a set of **threads**. A thread points at lines, or at selected text
inside them, on the old or the new side, and holds a **conversation**:

- **Messages** from people and agents, in order, each with its own id, author,
  time and markdown body. Anyone replies; an agent can be asked to reply.
- **Authors** say what they are: a person, or an agent with its product and
  model ("Claude Code · Opus 5.5"). Agents get a distinct avatar shape and
  badge.
- **Severity** (`error` / `warning` / `info`, optional for anyone) colours the
  thread's edge and the line it points at; the file header counts open threads
  by severity.
- A message may carry a **suggested change**: replacement text for the
  anchored lines, shown as a small diff with **Accept** / **Decline**. A later
  message can revise it; only the newest open suggestion is actionable.
- A thread is **open** or **resolved** (by a person: a check, greyed,
  folded). Separately it may be **outdated**: its code changed, shown with a
  label and the code it was written against (D6, the GitHub way).
- New threads start from a **"+"** in a line's gutter, or from a **"Comment"**
  button that appears beside selected text (long-press on touch).

### 1.2 Why the customer wants this

Code review moved from a step people do to one agents do first: an AI reviewer
leaves ten comments, five with fixes, and people accept, decline or argue
with them — and the agent answers back. Apps that show model output ("the
agent changed these files"), config approval flows, contract redlines and CMS
review all need the same things: point at text, talk about it, and accept or
decline a proposed edit. Today that means GitHub (not embeddable), Monaco plus
custom widgets (multi-MB, no theme), or building it by hand.

### 1.3 Use cases — definition of done

| ID | Use case |
|---|---|
| UC-1 | An app passes `[threads]`; each renders by the lines it points at, on the right side, in split and unified layouts and in a virtualized body. |
| UC-2 | With `commentable`, a reader taps "+" in a line's gutter, writes and posts; the viewer emits `(threadCreate)` with the anchor and the first message. |
| UC-3 | A reader selects text in one or more lines; a "Comment" button appears beside it and the new thread is anchored to exactly that text (columns included). Long-press selection on touch works the same. |
| UC-4 | A conversation: a reviewer asks, the author answers, the reviewer answers again — all in one thread. Each reply emits `(messageCreate)` with the thread id and, when replying to a specific message, its id. |
| UC-5 | A person replies in a thread with an agent in it; the viewer emits `(messageCreate)` and one `(agentReplyRequest)` per agent in the thread, with the thread and the new message, so the app can run the agent. No button is needed. |
| UC-6 | An agent's reply that is still being written renders as it arrives (a message with `status: 'streaming'`; the app updates its body), with "<agent> is replying…" until it is complete. |
| UC-7 | Every author shows as a person or an agent; an agent shows its product and model. Avatars per D14: the app's `avatarUrl` for anyone; initials for a person without one; an agent is a rounded square with the default agent avatar, or with its picture plus the agent badge; a broken picture falls back; `uiDiffAvatar` replaces them all. |
| UC-8 | Severity colours the thread edge, the anchored line and the header's count of open threads by severity; no severity is a neutral thread. |
| UC-9 | A message with a suggestion shows the proposed lines as a mini diff. **Accept** emits `(suggestionAccept)` with the patched full text from `applySuggestion()`; **Decline** emits `(suggestionDecline)`. A later suggestion in the same thread replaces the earlier one as the actionable one. |
| UC-10 | **Resolve** / **Reopen** emit `(threadResolve)`; a resolved thread shows ✓, greyed and folded to one line, and opens on "Show". |
| UC-11 | After the text changes: a thread whose anchored text is unchanged stays; one whose text moved to one exact new place follows it; any other is marked Outdated and keeps its open or resolved state, showing the text it was written against. |
| UC-12 | A review from any of the seven hosts (comments, ranges, replies, resolved and outdated state, suggestions where the host has them) renders through its format's `read`; a thread written here converts back with `write`, listing what the host cannot hold. SARIF and rdjson import. An app's own `DiffReviewFormat` works the same and passes `checkReviewFormat`. |
| UC-13 | Navigation moves between threads as well as changes; each is announced ("Thread 2 of 5, error, by Review bot"). A filter shows all / open / by severity / people / agents. |
| UC-14 | Screen readers hear a thread as a labelled region (author kind, side, lines, state); every action is a named button; the keyboard reaches all of it. |
| UC-15 | At 320 px threads stay inside the viewport in wrap and scroll modes; actions are ≥ 44 px under `pointer: coarse`. |
| UC-16 | A 20,000-line diff with 500 threads stays inside the viewer's performance budget. |
| UC-18 | `threadLayout="rail"` shows threads beside the code with a numbered marker in each anchored line; threads line up with their lines and push down rather than overlap. Below `autoInlineBelow` the rail renders inline. |
| UC-20 | `@` in the composer lists `[agents]`; posting a message that mentions one emits `(agentReplyRequest)` for it, in a thread that had no agent or on a new thread from a selection (D15). Keyboard and touch pick the agent; the list is announced. |
| UC-19 | Accept is an outline button with a green accent; Decline is a plain outline button (D13). |
| UC-17 | Simple mode is inputs and outputs only. Custom mode projects a `<ui-diff-thread>` template to render a thread the app's own way, with the same actions in its context. |

### 1.4 Out of scope

- Storing, syncing or posting anywhere (D2): no backend calls, no GitHub/GitLab API calls. The converters only translate JSON.
- Running an agent. The viewer asks the app to; the app calls the model and streams the reply back through `[threads]`.
- The multi-file container (D8) — next spec.
- Reactions, attachments, @mention search, editing someone else's message.
- Calling any host's API: converters translate JSON only (D2).

---

## 2. QA section — tests are written FIRST

Lowest layer that can see the behaviour; a real-shaped review of
`cart.service.ts`: a person-to-person conversation, an agent thread with a
suggestion and a back-and-forth, a resolved thread, and a thread whose code
changed.

| ID | Layer | Behaviour |
|---|---|---|
| T-1 | unit (`lib/diff-review.ts`) | `anchorThread()` keeps, moves (exact unique match) or marks outdated without touching open/resolved; input classes: unchanged, lines inserted above, text moved, text edited, text duplicated (→ outdated, never a guess), a resolved thread whose code changed (→ resolved and outdated). |
| T-2 | unit | `applySuggestion(newText, thread)` replaces exactly the anchored range; LF/CRLF, a final newline, a multi-line range and a column range are preserved; the newest open suggestion wins. |
| T-3 | unit | `checkReviewFormat` itself: it reports each broken contract (a throwing read, a lost anchor, lost reply order, a field dropped without `dropped`) on deliberately broken formats, and passes a correct one. |
| T-4 | unit | Per converter: real-shaped host JSON (single line, range, both sides, replies, resolved, outdated, suggestion where the host has one, one malformed item) reads to the expected threads, and the converter passes `checkReviewFormat`. GitLab includes ```` ```suggestion:-N+M ```` and `line_range`; Azure DevOps and Gerrit include columns. |
| T-5 | component | Threads render by the right row in split, unified and virtualized bodies. |
| T-6 | component | `threadCreate`, `messageCreate` (with `replyTo` and the thread's agents), `threadResolve`, edit/delete of one's own message emit the right payloads; nothing changes until the app's next `[threads]` (controlled). |
| T-15 | component | `@` lists `[agents]`; a mention emits one request per mentioned agent (none for a person mentioned); a new thread from a selection addressed to an agent; `mentions` round-trips through the GitHub format as @text. |
| T-7 | component | A person's reply emits one `agentReplyRequest` per agent in the thread (none in a people-only thread, none for an agent's own message); a `streaming` message renders its partial body and the replying indicator. |
| T-14 | browser | Rail: threads beside their lines (rendered geometry), close threads stacked without overlap, markers in the lines; below `autoInlineBelow` the inline layout renders. |
| T-8 | component | Author kind and agent identity; avatars in the four D14 classes (person with/without picture, agent with/without picture) plus a picture that errors, and a projected `uiDiffAvatar`; severity colours (computed style, real browser) and header counts. |
| T-9 | component | Accept/Decline and a revised suggestion. |
| T-10 | browser | Selection → "Comment" → the anchor's columns match the selected text, across two lines and in RTL prose; long-press on touch. |
| T-11 | browser | 320 px: no overflow in wrap and scroll; ≥ 44 px targets under `pointer: coarse`. |
| T-12 | component | Thread navigation, the filter and the announcements. |
| T-13 | browser | 20k lines + 500 threads inside the budget (§3.2). |

Mutation check per task, as in the house rules.

---

## 3. Architecture section

### 3.1 Public API

```ts
type DiffSeverity = 'error' | 'warning' | 'info';
type DiffThreadState = 'open' | 'resolved';

interface DiffAnchor {
  side: 'old' | 'new';
  startLine: number;          // 1-based, on that side (GitHub: start_line)
  endLine: number;            // GitHub: line
  startColumn?: number;       // UTF-16 offsets for a text selection (D1)
  endColumn?: number;
  text: string;               // the anchored text when written (D6)
}

interface DiffAuthor {
  id: string;
  name: string;
  kind: 'person' | 'agent';   // D5: same fields for both, kind says which
  agent?: { product: string; model?: string }; // "Claude Code", "Opus 5.5"
  avatarUrl?: string;         // D14: anyone; an agent's gets the agent badge
}

interface DiffMessage {
  id: string;                 // D12: every message has its own id
  author: DiffAuthor;
  body: string;               // markdown (D9)
  createdAt: string;          // ISO 8601
  replyTo?: string;           // the message this answers
  mentions?: readonly string[]; // D15: author ids mentioned with @
  suggestion?: { text: string; state: 'open' | 'accepted' | 'declined' };
  status?: 'sent' | 'pending' | 'streaming'; // pending = draft (D10); streaming = agent still writing
  meta?: Record<string, unknown>; // the app's own data, untouched
}

interface DiffThread {
  id: string;                 // D12: the conversation id
  anchor: DiffAnchor;
  severity?: DiffSeverity;    // D5: anyone may set it
  state: DiffThreadState;
  outdated?: boolean;         // D6: its code changed; independent of state
  messages: readonly DiffMessage[];
}
```

```html
<ui-diff-viewer [oldText]="a" [newText]="b"
  [threads]="threads()" commentable [currentUser]="me"
  threadLayout="inline"  <!-- or "rail"; a rail narrower than [autoInlineBelow] renders inline -->
  (threadCreate)="…" (messageCreate)="…" (messageEdit)="…" (messageDelete)="…"
  (threadResolve)="…" (agentReplyRequest)="runAgent($event)"
  (suggestionAccept)="…" (suggestionDecline)="…" />
```

`(agentReplyRequest)` carries `{ thread, message, agent }`: emitted once per
agent in the thread whenever a person posts a message there (D12). The app runs
the agent and adds its reply to `[threads]`, as `status: 'streaming'` while it
is written.

Pure functions in `lib/diff-review.ts`: `anchorThread`, `applySuggestion`,
`threadAgents`. Formats per 0.5: `lib/diff-review-format.ts` (interface, shared helpers,
`checkReviewFormat`) and one file per host.

### 3.2 Budgets

Anchoring 500 threads against a 20k-line diff < 20 ms (an index of line texts,
not a scan per thread). Only visible threads render; a folded thread is one row.

### 3.3 Layouts (both ship, D3)

| Layout | How | Hard part |
|---|---|---|
| **inline** (default) | Threads are extra view lines (`type: 'thread'` in `viewLines`): virtualization, navigation and ordering come free. | None new; code moves down as threads open. |
| **rail** | A second grid column beside the body. Each thread's top is its anchored row's offset; a thread that would overlap the one above is pushed down (a single pass in document order). Rows are measured, so wrap and density are honoured. | A virtualized body renders only a window of rows: the rail places only the threads whose rows are rendered, from the same window. A thread whose row is scrolled away leaves the rail with it. |

The thread component is the same in both; only its placement differs.
`autoInlineBelow` (default 900 px host width) decides when a rail falls back.

### 3.4 Files

- `lib/diff-review.ts` (+ spec): types, anchoring, suggestions.
- `lib/diff-review-format.ts` (+ spec): the interface, shared helpers, `checkReviewFormat`.
- `lib/diff-review-github.ts`, `-gitlab`, `-gitea` (Forgejo shares Gitea's API; verify), `-bitbucket-cloud`, `-bitbucket-dc`, `-azure-devops`, `-gerrit`, `-sarif`, `-rdjson` (+ specs), each a diff-viewer addon.
- `ui/diff-viewer/sub/diff-thread.component.*`, `diff-message.component.*`, `diff-composer.component.*`, `diff-author-avatar.component.*` (built on `ui-avatar`), and the projection directives `diff-thread-template.directive.ts`, `diff-avatar-template.directive.ts`.
- `diff-viewer.utils.ts`: thread lines in `viewLines`.
- Locales en/he/ar, plus the open issue to bring the viewer to the library's 10 languages.

### 3.5 Risks

- Selection anchoring across syntax-highlight spans and `dir="auto"` prose: compute columns from the line's text offsets, never from DOM ranges alone (T-10).
- Agent markdown is untrusted: only the existing sanitizer turns it into HTML (D9).
- An applied suggestion shifts the lines of threads below it: re-anchor after every apply (T-1, T-2).
- A streaming message re-renders often: render it as text until it completes, then as markdown.

---

## 4. Task table

| # | Task | Depends on |
|---|---|---|
| 1 | `lib/diff-review.ts` types + `anchorThread` (T-1) | — |
| 2 | `applySuggestion` (T-2) | 1 |
| 3 | Thread lines in `viewLines`; read-only conversation rendering, author kinds and avatars (D14), severity colours (T-5, T-8) | 1, D3 |
| 4 | Replies, resolve/reopen, edit/delete own message; controlled events (T-6) | 3 |
| 5 | Agent replies: `agentReplyRequest` on a person's reply, streaming messages (T-7) | 4 |
| 5c | Invite an agent: `@` picker, `[agents]`, `mentions` (T-15) | 5, 6 |
| 5b | Rail layout, markers, stacking, `autoInlineBelow` fallback (T-14) | 3 |
| 6 | Gutter "+", the composer, selection → comment, long-press (T-6, T-10, T-11) | 4, D3 |
| 7 | Suggestions: mini diff, accept/decline, revised suggestions (T-9) | 2, 3 |
| 8 | Thread navigation and filter (T-12) | 3 |
| 9 | `DiffReviewFormat`, shared helpers, `checkReviewFormat` (T-3) | 1, 2 |
| 10a | GitHub format (T-4) — verify the suggestion syntax and outdated fields against current docs first | 9 |
| 10b | GitLab format (T-4) | 9 |
| 10c | Gitea / Forgejo format (T-4) — confirm one API serves both | 9 |
| 10d | Bitbucket Cloud and Data Center formats (T-4) — confirm the anchor fields and DC suggestion syntax | 9 |
| 10e | Azure DevOps format (T-4) — confirm the status enum and whether suggestions exist | 9 |
| 10f | Gerrit format (T-4) | 9 |
| 10g | SARIF and rdjson import (T-4) | 9 |
| 11 | Projection `<ui-diff-thread>`; stories; demo with an agent review and a conversation; e2e | 3–8 |
| 12 | Performance (T-13), 320 px pass, mutation check, Sonar gate | all |

---

## 5. Build log

### 2026-12-11 — draft (lead)

First draft with D1–D11 and recommendations.

### 2026-12-11 — owner's decisions (lead)

D1, D2, D4, D8–D11 as recommended. D5 widened: the same fields for people and
agents, the agent's product and model shown, severity colouring. D6 answered as
"done" (check, greyed); the reading is in 0.3, to confirm. D7: no standard
exists (0.4); GitHub- and GitLab-compatible converters. D12 added:
conversations with thread and message ids, and agents asked to reply.

### 2026-12-11 — owner on the wireframes (lead)

D3: both layouts behind `threadLayout`; a narrow rail renders inline. D13:
Accept is not the black primary button. D12 simplified: no "Ask agent" button;
a person's reply in a thread with an agent asks it to answer.

### 2026-12-11 — avatars, and D6 against GitHub (lead)

D14 added from the owner: the app passes avatars for anyone; agents always
look like agents (default agent avatar, or the picture plus a badge);
`uiDiffAvatar` for full control. Owner asked how GitHub handles D6: it marks
the thread Outdated but leaves it unresolved (0.3); the D6 reading awaits the
owner's choice between "done" and the GitHub-like "outdated".

### 2026-12-11 — D6 and D7 decided (lead)

D6: the GitHub way — Outdated is a flag beside open/resolved, never a done
state; `addressed` removed. D7: GitHub-shaped model; converters for GitHub,
GitLab, Gitea/Forgejo, Bitbucket Cloud and Data Center, Azure DevOps, Gerrit;
SARIF and rdjson import; `DiffReviewFormat` + `checkReviewFormat` for formats
that do not exist yet (0.5). 0.4 extended with what the search showed for the
new hosts; unconfirmed fields are marked and each converter task re-checks them.

### 2026-12-11 — D15 agent invite (lead)

From the owner's agent-age list: `@` brings an agent into any thread. The
rest of that list is `diff-viewer-next-spec.md`.

### 2026-12-13 — tasks 1, 2 and 9: the library (implementation agent)

Branch `diff-review/lib` from `c5df389c`. Pure TypeScript, no UI.

- **Task 1** `lib/diff-review.ts`: the §3.1 types (all fields `readonly`;
  `DiffAnchorSide`, `DiffAuthorKind`, `DiffSuggestion`, … named),
  `DIFF_SEVERITIES`, `indexText`, `anchorThread(thread, text | index)`,
  `anchorThreads(threads, { oldText?, newText? })` (indexes each side once:
  500 threads on 20,000 lines ≈ 3 ms incl. the index, budget 20 ms),
  `threadAgents(thread, knownAgents?)`.
- **Task 2** `applySuggestion(text, thread)` and `activeSuggestion(thread)`.
- **Task 9** `lib/diff-review-format.ts`: `DiffReviewFormat` and its result
  types, `DiffReviewField` / `DIFF_REVIEW_FIELDS`, `anchoredText`,
  `parseSuggestionFence` / `fenceSuggestion`, `severityMap` with
  `SARIF_SEVERITY` / `RDJSON_SEVERITY`, `buildAuthor`, `buildReplyChains`,
  `checkReviewFormat(format, samples)`.
- Both files are hand-added to `diff-viewer`'s `libFiles` in the CLI literal
  (`sync-registry` only finds lib files a component imports).

Readings taken while building (each documented in the JSDoc):

- `anchor.text` holds the anchored **lines in full**, joined by `\n`; the
  columns select inside them. That is what an outdated thread shows, and what
  re-anchoring compares.
- Re-anchoring: lines unchanged in place → kept (same object); found at
  exactly one other place → moved, columns kept; else → `outdated`, the anchor
  left where it was written. `outdated` is sticky: an outdated thread is never
  re-anchored or un-outdated, its anchor describes a text that is gone. Limit:
  without the old text there is no diff, so lines that now read the same at
  the old position are taken as unchanged.
- The actionable suggestion is the **newest delivered** one (`pending` and
  `streaming` messages do not count), and only while it is open: when it is
  declined, an older open suggestion it revised does not come back. ⚠️ T-2
  says "the newest open suggestion wins", which could also mean "the newest
  among the open ones"; the two readings differ only in that case. Owner to
  confirm.
- `applySuggestion` returns `undefined` rather than guess: no open suggestion,
  an outdated thread, an old-side anchor, or anchored lines that no longer
  read as written. An empty suggestion on a line anchor deletes the lines.
- `threadAgents` counts an agent mentioned with `@` (D15) as in the thread,
  resolved against the agents the app offers.
- `dropped[].field` is the typed `DiffReviewField` rather than `string`.
  Samples given to `checkReviewFormat` say how many threads and skips a read
  must yield, which is how the checker knows malformed items were skipped.
- With several suggestion blocks in one body, the **last** is the message's
  suggestion (a later one revises an earlier one; a writer appending its block
  after the body then reads back the same) and the others stay in the body.
  ⚠️ Task 10a should check what GitHub does with two blocks in one comment.
- Replies are ordered oldest first when every reply has a time, otherwise in
  input order, and never before the comment they answer.
- A format whose `write` output differs from its `read` input (GitHub: comment
  list in, create-review payload out) passes `checkReviewFormat` a `toInput`
  adapter. Threads whose `id` the host renumbers are matched by anchor and
  first message. `avatarUrl`, `status` and `meta` are app-side and outside
  the round-trip contract.
- Not verified here: GitHub's suggestion syntax and outdated fields against
  current docs (task 10a). The fences follow CommonMark.

Tests: `diff-review.spec.ts` 21, `diff-review-format.spec.ts` 56 (T-1, T-2,
T-3 plus the helpers). Mutation check: about 100 mutants over the tasks and
the review fixes, all killed but one: choosing the anchor's rarest line as
the search pivot only saves time, so it cannot change a result; the budget
belongs to T-13. A bounds guard that no mutant could reach was removed as
redundant.

Review: three `/code-review high` rounds, 23 findings, all fixed with a test
input each: column and line validation in `applySuggestion`, CommonMark
closing-fence rules, blank-edge trimming, reply ordering (a total order, then
parents first), and a sturdier checker (no throws on malformed output,
thread ids, author kind vs agent, ISO times, column bounds, duplicated or
skipped threads after a write, renumbered ids). Round 3's fixes have not had
a fourth review.

### 2026-12-13 — tasks 10a–10d: the git host formats (implementation agent)

Branch `diff-review/formats-git-hosts` from `e6c12c66` (`diff-review/lib`).
One lib file per host, each shipped as a diff-viewer addon (barrel under
`ui/diff-viewer/addons/<host>/`): `diff-viewer/github`, `/gitlab`, `/gitea`
(Gitea and Forgejo), `/bitbucket-cloud`, `/bitbucket-dc`. Each exports a
default format (`GITHUB_REVIEW_FORMAT`, …) and a factory taking
`{ agent(user) }`, so the app says which bot account is which agent and model.

Decisions taken while building:

- **`write` gives the host's read shape back** (what its API returns), so
  `read(write(t))` needs no `toInput` and a review stored as host JSON
  round-trips. Posting goes through each host's create endpoints, which take a
  subset of those fields; the converters call no API (D2). ⚠️ The task 9 log
  imagined GitHub writing its create-review payload; owner to confirm.
- **`dropped` is measured, not predicted**: `roundTripDrops` (new, in
  `diff-review-format.ts`) reads the written data back and lists every field
  that changed. It caught two losses the hand-written lists missed: an outdated
  thread's code on hosts that keep no hunk (it reads back as today's lines),
  and a body that gains a mention in the host's own syntax.
- Other shared helpers added there: `parseMentions` / `withMentions`
  (`@name` outside code spans and blocks, so `@Injectable` is no mention;
  a mention the body does not spell is added as a last paragraph, the body
  then listed), `readMarkdown` / `writeMarkdown`, `AT_USERNAME`,
  `hostNumbers` (non-numeric ids get fresh numbers), `isoTime`.
- Every reply on GitHub, GitLab and Gitea answers the thread's first comment
  (none of them holds replies to replies); Bitbucket Cloud and Data Center keep
  the nesting.
- A range from the old side to the new one (GitHub `start_side`, GitLab
  `line_range`, Bitbucket DC `multilineMarker`) fits no single-side anchor:
  skipped with the reason.
- Hosts without suggestions (Gitea, Bitbucket Cloud) still read a
  ```` ```suggestion ```` block an agent wrote, for the viewer to offer.

Per host (input accepted; what `write` drops; surprises against 0.4):

| Host | Input | `write` drops | Against 0.4 |
|---|---|---|---|
| GitHub | `{ comments, threads? }`: REST review comments plus the GraphQL `reviewThreads` (`isResolved`, `isOutdated`, comment ids) | columns, severity (only Copilot's `copilot_code_review_severity` reads), replies to replies, a settled suggestion's state, an agent's model, non-numeric ids | REST has **no resolved state** (GraphQL only). Outdated: `line` is `null`, `original_line` keeps it; the docs do not show an outdated payload. An outdated thread's code comes from `diff_hunk`, so it survives a write. The docs do not show the `suggestion` fence nor say what two blocks in one comment do: the last wins (⚠️ unverified). |
| GitLab | discussions (`GET …/discussions`) | columns, severity, **outdated** (no flag in the API; read by comparing `head_sha` with the `headSha` option), an outdated thread's code, replies to a later note, a declined suggestion, an agent's model, non-numeric note ids (the discussion id is kept) | Side: `new_line` set → new (added or unchanged), else old. `suggestion:-N+M` counts from the commented line (the range's last); one whose offsets do not cover exactly the anchored lines stays in the body. `applied` → accepted. System notes are left out. Bare `suggestion` (no offsets) and several blocks per note are not documented. |
| Gitea / Forgejo | `PullReviewComment[]` | columns, severity, outdated, a range (**Gitea**; Forgejo keeps it), replies, a settled suggestion's state, agents (no bot flag), non-numeric ids | One API: Forgejo adds `extra_lines_count`, so two formats, `GITEA_REVIEW_FORMAT` and `FORGEJO_REVIEW_FORMAT`. No `in_reply_to`: a conversation is the comments on one line. `position` / `original_position` read as new / old line numbers (⚠️ the struct has no doc comment; `old_position`/`new_position` on create are documented as file lines). Resolved = a `resolver`; written as Gitea's Ghost user. |
| Bitbucket Cloud | `pullrequest_comment[]` (`values`, pages joined) | columns, severity, outdated, a settled suggestion's state, an agent's model, non-numeric ids | `inline.to`/`from` are the **last** line, `start_to`/`start_from` the first: ranges exist. Resolved = `resolution`. No outdated, no suggestions in the schema. Mentions as `@{account_id}` (⚠️ not in the schema). `app_user` → agent. |
| Bitbucket DC | top-level `RestComment[]` with nested `comments` (`GET …/comments?path=…&anchorState=ALL`) | columns, severity, a settled suggestion's state, an agent's model, an outdated thread's code, non-numeric ids | Anchor: `line`, `lineType` ADDED/CONTEXT/REMOVED, `fileType` FROM/TO, `multilineMarker { startLine, startLineType }`; outdated = `orphaned`; resolved = `threadResolved`; `SERVICE` user → agent; `PENDING` → draft. Suggestions apply by `suggestionIndex` (several per comment); the fence syntax is not shown in the docs (⚠️ `suggestion` assumed). `write` writes `CONTEXT` for lines both texts share (from `computeTextDiff`). A `BLOCKER` task reads as a plain comment. |

Docs checked 2026-12-13:
[GitHub REST pulls/comments](https://docs.github.com/en/rest/pulls/comments),
[GitHub REST pulls/reviews](https://docs.github.com/en/rest/pulls/reviews),
[GitHub GraphQL pulls reference](https://docs.github.com/en/graphql/reference/pulls),
[GitHub: commenting on a pull request](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/reviewing-changes-in-pull-requests/commenting-on-a-pull-request),
[GitHub: incorporating feedback](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/reviewing-changes-in-pull-requests/incorporating-feedback-in-your-pull-request),
[GitLab Discussions API](https://docs.gitlab.com/api/discussions/),
[GitLab Notes API](https://docs.gitlab.com/api/notes/),
[GitLab Suggestions API](https://docs.gitlab.com/api/suggestions/),
[GitLab: suggest changes](https://docs.gitlab.com/user/project/merge_requests/reviews/suggestions/),
[Gitea `pull_review.go`](https://raw.githubusercontent.com/go-gitea/gitea/main/modules/structs/pull_review.go),
[Forgejo `pull_review.go`](https://codeberg.org/forgejo/forgejo/raw/branch/forgejo/modules/structs/pull_review.go),
[Gitea API: review comments](https://docs.gitea.com/api/operations/repo-get-pull-review-comments/),
[Gitea API: create review](https://docs.gitea.com/api/operations/repo-create-pull-review/),
[Gitea API: reply](https://docs.gitea.com/api/operations/repo-create-pull-review-comment-reply/),
[Gitea API: resolve](https://docs.gitea.com/api/operations/repo-resolve-pull-review-comment/),
[Gitea swagger](https://gitea.com/swagger.v1.json), [Codeberg (Forgejo) swagger](https://codeberg.org/swagger.v1.json),
[Bitbucket Cloud OpenAPI](https://api.bitbucket.org/swagger.json),
[Bitbucket DC 9.2 OpenAPI](https://dac-static.atlassian.com/server/bitbucket/9.2.swagger.v3.json),
[Bitbucket DC: commenting on a pull request](https://confluence.atlassian.com/bitbucketserver/commenting-on-a-pull-request-1027119882.html).
The Atlassian HTML references render client-side; their OpenAPI JSON was read
instead.

Tests: one spec per host (4–6 tests each: a real-shaped review read in full
with its skips, `checkReviewFormat`, `write` of the viewer's threads with the
exact `dropped` per thread, the `agent` option), shared fixtures in
`diff-review-host-fixtures.ts`, and the new helpers in
`diff-review-format.spec.ts`. T-15's format half: `mentions` round-trip
through GitHub as `@login` text. Mutation check: 41 mutants over the five
converters and the new helpers; 38 killed at first, the 3 survivors were
narrow inputs (a renumbered thread at the same position, a one-line outdated
hunk, no `+M` offset), each fixed in the existing test; all 41 killed.

Review (`/code-review high`, three rounds, every finding checked against the
code):

- Round 1, 8 important, 2 nits, all fixed: GitLab's `suggestion:-N+M` is
  plain code on the other hosts (`PLAIN_FENCE`); Gitea writes no multi-line
  suggestion on the one line it keeps; a Bitbucket Cloud range starting on
  the other side is skipped, not cut; `hostNumbers` numbers per thread;
  `roundTripDrops` matches by id, place and first message time, each
  re-read thread once, with no fallback to position; GitLab reads removed
  lines down to an unchanged one on the old side, skips a discussion with an
  empty note, reads a missing author as Ghost User, and writes unchanged
  lines with both numbers (`unchangedLinePairs`, shared with DC); Bitbucket
  DC mentions an e-mail-shaped name as `@"name"`. 21 mutants, all killed.
- Round 2, 4 important, 4 nits: GitLab, Gitea/Forgejo and both Bitbuckets
  refuse to `write` without both texts (`requireTexts`); Bitbucket Cloud
  skips a deleted comment nobody answers and picks the side both range ends
  are on; DC lists a thread with no messages as dropped; mentions skip
  indented code blocks and code spans stop at a paragraph; no boolean
  mode parameters. 16 mutants, 2 survivors widened, all killed.
- Round 3, 6 important, 3 nits: the replies of a first comment that cannot be
  anchored are skipped with it (GitHub, both Bitbuckets); DC nests a reply
  only under an earlier message (a reply to itself overflowed the stack);
  GitHub reads Enterprise Managed User logins (`_shortcode`); Bitbucket Cloud
  reads `@{{uuid}}`; `withMentions` matches names in any case; `proseOnly`
  split under the complexity limit. GitLab's unchanged lines keep both
  numbers, so an old-side thread there reads back on the new side: documented
  as a GitLab loss (it is in `dropped`). 8 mutants, 2 survivors widened, all
  killed. The round 3 fixes were not re-reviewed (three rounds at most).
- Left for the owner: `apply diff-viewer/<host>` wires `attach.selector`
  as an attribute directive, but these addons export a format constant (as
  `infinite-canvas/node-editor-stdlib` already does), so it breaks the build.
  Dropping `attach` is not possible (installed CLIs reject an addon without
  it, and with it the whole manifest); an import-only attach kind needs a CLI
  change and a publish. No e2e harness for the five addons: e2e runs were
  out of scope for this task.
### 2026-12-13 — tasks 10e, 10f, 10g: Azure DevOps, Gerrit, SARIF, rdjson (implementation agent)

Branch `diff-review/formats-others` from `e6c12c66`. One lib file each, with a
spec, shipped as diff-viewer addons `diff-viewer/azure-devops`, `/gerrit`,
`/sarif`, `/rdjson`.

**Docs checked before coding** (2026-12-13):
[Azure DevOps Pull Request Threads - List](https://learn.microsoft.com/en-us/rest/api/azure/devops/git/pull-request-threads/list?view=azure-devops-rest-7.1),
[Create](https://learn.microsoft.com/en-us/rest/api/azure/devops/git/pull-request-threads/create?view=azure-devops-rest-7.1),
[CommentThreadContext](https://learn.microsoft.com/en-us/javascript/api/azure-devops-extension-api/commentthreadcontext),
[CommentPosition](https://learn.microsoft.com/en-us/javascript/api/azure-devops-extension-api/commentposition),
[CommentThreadStatus](https://learn.microsoft.com/en-us/javascript/api/azure-devops-extension-api/commentthreadstatus),
[Azure Repos: review pull requests (suggestions)](https://learn.microsoft.com/en-us/azure/devops/repos/git/review-pull-requests?view=azure-devops);
[Gerrit REST: changes](https://gerrit-review.googlesource.com/Documentation/rest-api-changes.html),
[Gerrit REST: timestamps](https://gerrit-review.googlesource.com/Documentation/rest-api.html),
[Gerrit REST: accounts](https://gerrit-review.googlesource.com/Documentation/rest-api-accounts.html);
[SARIF 2.1.0 Errata 01](https://docs.oasis-open.org/sarif/sarif/v2.1.0/errata01/os/sarif-v2.1.0-errata01-os-complete.html)
and [its schema](https://docs.oasis-open.org/sarif/sarif/v2.1.0/errata01/os/schemas/sarif-schema-2.1.0.json);
[reviewdog `reviewdog.proto`](https://raw.githubusercontent.com/reviewdog/reviewdog/master/proto/rdf/reviewdog.proto),
[rdf README](https://github.com/reviewdog/reviewdog/tree/master/proto/rdf),
[Diagnostic JSON schema](https://raw.githubusercontent.com/reviewdog/reviewdog/master/proto/rdf/jsonschema/Diagnostic.json).

What the docs say, against the 0.4 table:

| Source | Reading taken | Differs from 0.4 |
|---|---|---|
| Azure DevOps | `threadContext.rightFile*` = new side, `leftFile*` = old; lines 1-based. `offset`: **the docs contradict themselves** (REST pages "starts at 0", extension API page "starts at 1"); read 1-based with the end one past the last character, so a whole line is `1..length+1`, and `{offset: 1}` at both ends (what tools post) is a whole line. Status: `active`/`pending` open; `fixed`/`wontFix`/`closed`/`byDesign` resolved; `unknown` open; numbers 0–6 as the enum. Replies by `parentCommentId` (0 = none). Suggestions: a fenced block written by the light-bulb button, applied by the PR author; the info string is not in the docs, `suggestion` assumed. | Status enum and suggestions now confirmed; the offset base is not. No outdated flag exists (`trackingCriteria` only says a thread was moved). |
| Gerrit | As in 0.4: `range` lines 1-based, characters 0-based, end exclusive, `line` = end line. `side: PARENT` = old. A thread's state is its **last** comment's `unresolved`. Timestamps `yyyy-mm-dd hh:mm:ss.fffffffff` UTC. `fix_suggestions[].replacements[]` with `path`, `range`, `replacement`. | No outdated field. The endpoint returns every patch set's comments; the `patchSet` option (added in review) names the one the texts are, and other patch sets' threads read as outdated. |
| SARIF 2.1.0 | Regions 1-based, `endColumn` exclusive; absent `endColumn` = end of the line without its break; `endLine` = `startLine`; a region ending at column 1 of the next line includes the break. Columns in `run.columnKind` (`utf16CodeUnits` / `unicodeCodePoints`, **no default** in the standard; UTF-16 taken). Level per §3.27.10. `fixes[].artifactChanges[].replacements[]` = `deletedRegion` + `insertedContent.text`. | — |
| rdjson | Lines and columns 1-based; **columns are UTF-8 bytes**; end exclusive; no columns = line-wise (`start`..`end` includes the end line's break; `start` alone excludes it); `end` omitted = zero length. Severity enum `UNKNOWN_SEVERITY/ERROR/WARNING/INFO` (or 0–3). Snake-case JSON. Marked "Proposed / Experimental". proto3 JSON writes unset numbers as 0 and an unset `end` as `{}`: read as absent. | The proto contradicts itself on a line-wise end: its prose includes the end line's break, its example `"abc\r\ndef"` does not, and reviewdog's diff parser writes line-wise suggestion text without a final break ([parser/diff.go](https://raw.githubusercontent.com/reviewdog/reviewdog/master/parser/diff.go), [service/github/github.go](https://raw.githubusercontent.com/reviewdog/reviewdog/master/service/github/github.go)). Read: the range takes in the break, and the text gets it back when it lacks one. |

Built:

- **Shared helpers added to `lib/diff-review-format.ts`** (every format with
  columns or range replacements needs them): `DiffTextRange`/`DiffTextEdit`,
  `rangeAnchor` (a range → anchor; whole-line columns collapse to a line
  anchor; an end at column 0 of the next line ends with the line before),
  `editSuggestion` (edits inside an anchor → `DiffSuggestion.text`),
  `fitEdits` (a linter fix on its issue, else on the whole lines spanning
  both), `utf16Column` (UTF-16 / code point / UTF-8 columns), `sameFile` (a
  reported path or `file://` URI naming the review's file), `DiffFinding` /
  `findingThread` (a placed finding → a thread, unfittable fixes skipped).
  Test fixture `lib/diff-review-fixtures.ts` (the `cart.service.ts` review,
  with a `€ 🛒` line so column units differ).
- **Azure DevOps** `azureDevOpsFormat({ agentOf })`, read + write of
  `{ value: thread[] }`. Offsets past their line anchor the whole lines as
  outdated. System and deleted comments, deleted threads and pull-request-
  level threads are left out. Write drops: severity, outdated, mentions, a
  settled suggestion, non-numeric ids, one-sided or whole-line columns, and
  an agent `agentOf` would not read back.
- **Gerrit** `gerritFormat({ agentOf })` (default: `SERVICE_USER` accounts are
  agents, named by display name), read + write of `{ [path]: CommentInfo[] }`.
  A comment's first fix that touches only this file and stays inside the
  comment is its suggestion; other fixes are skipped. Write drops: severity,
  outdated, mentions, a settled suggestion, a thread id other than its first
  message's, non-numeric account ids, a reply answering nothing (Gerrit
  chains every reply), one-sided or whole-line columns, unrecognised agents.
  A line suggestion `''` (delete) is written as a replacement to column 0 of
  the next line.
- **SARIF** `sarifFormat({ createdAt })`, import. Author = the driver as an
  agent (`semanticVersion`/`version` as the model); body = message (markdown,
  text, or the rule's message string with `{n}` filled) plus the rule id
  linked to `helpUri`. Resolved when suppressed (not `underReview` /
  `rejected`) or `baselineState: 'absent'`. `pass` / `notApplicable` skipped.
  Thread id = `guid`, else `<tool>#<run>.<result>`.
- **rdjson** `rdjsonFormat({ source, createdAt })`, import of a
  `DiagnosticResult` or an rdjsonl array. All `suggestions` together are the
  fix, or none of them. Thread id = `<source>#<n>`; always open.
- Linter fixes that reach past the issue's columns widen the thread's anchor
  to the whole lines spanning issue and fix, so the fix stays actionable.

Addons: each is `ui/diff-viewer/addons/<name>/index.ts`, a barrel
re-exporting its lib file, so `sync-registry` finds the lib closure itself
(the converter, `diff-review-format.ts`, `diff-review.ts`, `text-diff.ts`)
and no hand edit of `libFiles` is needed. The manifest requires `attach` on
every addon; a converter has no directive, so `attach` names the exported
factory as both symbol and selector, as `infinite-canvas/node-editor-stdlib`
does. ⚠️ `apply diff-viewer/<format>` therefore has nothing sensible to wire;
`add` is the command that matters. Sync removed the hand-written
`dependencies: ['diff-viewer']`, since the converters do not import the viewer.

Tests: azure-devops 5, gerrit 6, sarif 5, rdjson 4, plus 9 for the shared
helpers in `diff-review-format.spec.ts` (106 in the six diff-review specs);
each converter passes `checkReviewFormat` on a real-shaped sample (Azure 7
threads / 5 skipped, Gerrit 7 / 7, SARIF 6 / 8, rdjson 12 / 5) and skips a
payload of the wrong shape with a reason. Mutation check: about 95 mutants over
the four converters and the helpers; all killed after strengthening the
tests (18 survived a first run, each closed with an input class or
an assertion), except one equivalent mutant (`lineAt`'s `line >= 1`: a
negative index already reads `undefined`). One redundant branch the
mutants exposed (a `file://` strip in `sameFile`) was removed.

**Code review** (`/code-review high`, three rounds, the cap the task set):

- Round 1 (10 findings; one dismissed, one escalated): malformed input threw
  in all four, and now lands in `skipped`. An Azure reply to a deleted
  comment was dropped with its thread. rdjson read proto3 zero values as
  positions. Azure write could repeat thread ids. Whole-line fallbacks ignored
  the end-at-column-0 rule. `sameFile` suffix-matched relative paths, so in a
  monorepo another package's file matched. Alternative fixes vanished
  silently. Barrel docs lacked the texts.
- Round 2 (9; 8 fixed, 1 left): `splitLines` dropped an empty last line, so
  an anchor ending on one came back a line short (new `anchorLastLine`).
  Azure `{S,1}-{E,1}` over several lines is now whole lines. rdjson
  line-wise suggestions without a final break were skipped. Gerrit got the
  `patchSet` option, and fixes on outdated threads are no longer previewed
  against other text. SARIF and rdjson got a `root` option for absolute
  paths. SARIF now reads `result.rule.id`. An unparsable Gerrit time is listed
  in `dropped`.
- Round 3 (9; all fixed): Gerrit `line` now equals the range's end line. A
  reply to an Azure system comment re-parents, as one to a deleted comment
  does. A payload of the wrong shape no longer throws. `editSuggestion` no
  longer depends on edit order. `sameFile` reads `file:/`,
  `file://localhost/` and drive case. SARIF resolves `uriBaseId`, and gives a
  true reason for character-offset regions.
- Mutation check of every review fix: 64 mutants. Three survived as weak tests, and each was closed with an input class: a deleted comment answering an unknown id, `root` passed to rdjson, and a base URI without its `/`. Two survived as equivalent branches, which were simplified out of the code: an authorless system note, and an artifact index next to a `uri`. One is equivalent and kept: preferring `uri` over `artifacts[index]`, which SARIF §3.4.5 requires to agree.
- ⚠️ Round 3's fixes have had no fourth review; the task capped review at three rounds.
- Left by choice (nit): a Gerrit fix reaching past its comment's range is
  skipped, not widened as the SARIF/rdjson importers do. A human's comment
  range is their own selection, which the thread keeps.

Open for the owner:

- ⚠️ Azure DevOps offsets: 1-based taken against the REST pages' "starts at
  0". One real thread JSON from the UI would settle it; if it is 0-based,
  only `spanAnchor` / `anchorSpan` change.
- ⚠️ Azure DevOps suggestion info string `suggestion` is assumed (the docs
  say "fenced code block").
- `createdAt` for rdjson (and SARIF without an invocation time) is the time
  of reading unless the app passes one: the formats carry no time.
- ⚠️ An addon without a directive still needs `attach`, and
  `apply diff-viewer/<format>` would wire the factory into a template and
  `imports` (review round 1 confirmed this in `apply-wire.ts`), which breaks
  the consumer's build. The existing `node-editor-stdlib` precedent has the
  same problem. The fix is a manifest change (optional `attach`, or a
  non-addon kind for libraries), which needs a CLI publish; not done here.
- ⚠️ Azure `{S,1}-{E,1}` is read as whole lines S..E. A UI selection dragged
  to the start of line E would mean S..E-1; one real multi-line thread from
  the UI would settle it.
- Without the `root` option an absolute SARIF/rdjson path still matches by
  its end, so in a monorepo a same-named file elsewhere can match. Apps that
  know the root should pass it.
- SARIF regions given only by `charOffset`/`charLength` are skipped (with
  that reason), not converted.
- Gerrit: a comment range ending on an empty last line of the file is written
  to character 0 of the line after it, which does not exist; whether Gerrit
  accepts that is untested.
### 2026-12-13 — task 3: threads in the view, read-only (implementation agent)

Branch `diff-review/ui` from `42ecfb5f`.

- **Anchor → rows** (`diff-viewer.anchors.ts`, next-spec N1 / §3.1): `rowIndex(rows)` maps
  each side's line numbers to diff rows once; `anchorRows(index, anchor)` is the one mapping
  every consumer uses (threads now; line selection, annotations, walkthrough later).
  `threadRow` places a thread after its anchor's last row; a thread whose lines are gone
  follows its side's last line (an empty side: the last row), so no thread is lost.
  `lineMarks` gives every anchored line its most urgent open thread's mark.
- **Thread lines in `viewLines`** (`type: 'thread'`): after the row (split) or after the line
  of the thread's side (unified, where − lines come before +). The rows threads point at are
  *pinned*: unchanged runs never hide them (they split runs as a change does), compared by
  content so a streaming reply does not reset what the reader expanded.
- **Inputs**: `threads`, `markdownRenderer` (loader, as the file viewer's: the viewer cannot
  import `rich-text-view` in the copy model; fetched once when the first thread shows; plain
  text without it), `commentable`, `currentUser`, `agents`; outputs declared for tasks 4–7.
  A `DiffThreadContext` (thread, agents, active suggestion, patched text, actions) is built
  per thread and cached by thread identity: the shape a projected thread template gets in
  task 11.
- **Rendering**: `ui-diff-viewer-thread` (header: resolved check, severity, Outdated, lines,
  quoted selection, message count; a resolved thread folds until Show; an outdated one shows
  "Written on" with the anchored text), `ui-diff-viewer-message` (avatar, name, kind with the
  agent's product · model, relative time, Draft badge, body), `ui-diff-viewer-avatar` on
  `ui-avatar` (D14: person circle with picture or initials; agent rounded square with the bot
  or its picture plus a badge; a failed picture falls back the same way), and
  `ng-template[uiDiffAvatar]` for the app's own avatar. Internal selectors are
  `ui-diff-viewer-*`, leaving `<ui-diff-thread>` free for task 11's projection.
- **Severity**: `--diff-severity-error|warning|info|none` and `--diff-thread-resolved`
  colour the thread edge, a bar on each anchored line (outdated threads mark nothing), and
  the header's open-thread counts (`threadCounts` is public).
- An inline thread sticks to the visible start and is as wide as the viewer, so an
  unwrapped body scrolled sideways never hides it. A copy inside a thread copies as the
  browser does (prose, not code).
- `optionalDependencies: rich-text-view` added by hand. ⚠️ `sync-registry --fix` on this base
  rewrites the file-viewer and hover-card entries wrongly (it folds rich-text-view's fields
  into them); only the diff-viewer entry was kept from its output.

Tests: `diff-viewer.anchors.spec.ts` (3), `diff-viewer.review.spec.ts` (8: T-5 split /
unified / virtualized / a new file, pinning, T-8 kinds, the four avatar classes plus failed
pictures, `uiDiffAvatar`, severity colours as computed style and header counts, fold and
outdated, markdown through the real `rich-text-view`). Mutation: 15 mutants, all killed
after two inputs were added (a side that ends before the last row; a thread on a new file's
empty side).

### 2026-12-13 — task 4: replies, resolve, edit and delete (implementation agent)

- `ui-diff-viewer-composer` on `ui-textarea` (Ctrl/⌘+Enter posts, Escape cancels; text
  trimmed, never empty). A thread with `commentable` + `currentUser` shows Resolve / Reopen
  and a "Reply…" button that opens the composer; each delivered message has Reply (to that
  message: `replyTo` is its id, shown as "Replying to Dana", removable), and the reader's own
  messages Edit (inline composer, emits only a changed body) and Delete. Drafts and streaming
  messages take no actions.
- Payloads (no ids: the app assigns them, D2): `messageCreate {thread, message: {author,
  body, createdAt, replyTo?, mentions?}}`, `messageEdit {thread, message, body}`,
  `messageDelete {thread, message}`, `threadResolve {thread, state}` (the state it should
  become). Nothing renders until the app passes new `[threads]`.
- `commentable` gates every write action (reply, resolve, edit, delete, accept/decline).
  Without `currentUser` nothing is writable and dev mode says why. ⚠️ Owner: should
  Accept/Decline and Resolve have their own flags (D11, "each part behind its own flag")? An
  app that only shows an agent's edits may want Accept without replies.

Tests: 4 in `diff-viewer.review.spec.ts` (T-6). Mutation: 10 mutants, 7 killed. The three
survivors are equivalent through the default UI. The composer already trims, and the
thread already checks ownership before it shows Edit/Delete. The third mutant changed
nothing. The viewer's own trim and ownership guards protect the context that task 11
hands to projected templates; task 11's tests cover them.

### 2026-12-13 — task 5: agent replies and streaming (implementation agent)

- A reply posted by a **person** emits `messageCreate` and then one
  `agentReplyRequest {thread, anchor, message, agent}` per agent in the thread
  (`threadAgents(thread, [agents])`: agents who wrote there or were mentioned), once each.
  A people-only thread asks no one; a reader who is an agent (`currentUser.kind: 'agent'`)
  never asks agents. `anchor` is always set, so the same payload serves a new thread (5c),
  where `thread` is `undefined`.
- `status: 'streaming'` renders the body as text, even with a markdown renderer loaded (a
  half-written list or emphasis never flickers through the parser), with "<name> is
  replying…" under it and no actions; once the app sends it complete, it renders as markdown.

Tests: 3 (T-7). Mutation: 6 mutants, all killed. The text-while-streaming mutant needed a
partial body whose markdown differs from its text (a list); an unclosed `**` renders the same
either way.

### 2026-12-13 — task 7: suggestions (implementation agent)

- A message with a suggestion shows it as a small diff (`suggestionPreview`): the anchored
  lines out and the lines they would become in. For a column anchor only the selection is
  replaced, so the touched line is shown as it would read. Each line has a screen-reader
  prefix ("Removed: ", "Added: ").
- Only the thread's actionable suggestion (`activeSuggestion`: the newest delivered, while
  open) gets **Accept** / **Decline** in the thread's action row. An older open one reads
  "Revised below"; accepted / declined ones say so. Once the newest is declined, nothing is
  actionable (the lib's reading of T-2, still flagged for the owner).
- `suggestionAccept {thread, message, text}`: `text` is `applySuggestion(newText, thread)`,
  the whole new side patched (computed on first read, cached per thread and text).
  `suggestionDecline {thread, message}`. Accept is disabled, with the reason beside it, when the
  suggestion no longer applies to the text on screen (outdated thread, old side, the
  anchored lines changed).
- D13: Accept is an outline button with a green (`--diff-thread-resolved`) border, tint and
  text, passed through the button's `class` (the inner `<button>` is outside the thread's
  encapsulated CSS); Decline a plain outline button.

Tests: 4 (T-9 and UC-19, the colours checked as computed style). Mutation: 7 mutants, 6
killed. The survivor (Accept's `variant="default"`) is equivalent: the class overrides the
variant's background, border and text.

### 2026-12-13 — review after tasks 3–7, round 1 (implementation agent)

`/code-review high` on the diff against 42ecfb5f found 9 issues. All 9 were checked against the code, and all were real:

1. A thread arriving on a changed line folded back what the reader had expanded: `runs` had no
   content equality, so the new array reset `expansions`. Fixed: `runs` compares by content.
2. With only `[diff]`, Accept patched the text joined from the rows, which can be wrong when rows
   are collapsed or the line endings differ. Fixed: there is no text to patch, so Accept is not
   offered (Decline stays).
3. A line inside a consumer's `collapsed` row mapped to no row. Fixed: `rowIndex` maps the `count`
   lines it hides.
4. A negative or fractional line was counted from the end of the side by `at()`. Fixed: such a
   line maps to no row, and `lineMarks` goes through `anchorRows`.
5. An old-side suggestion was disabled with the "no longer applies" reason. Fixed: it has its own
   reason. The reason is now visible text next to the disabled button
   (`diff-viewer-accept-reason`), not a tooltip, because a disabled button cannot take focus.
6. Focus fell to the page when an action removed the pressed control (Resolve, Reopen, Delete,
   and Save or Cancel in the editor). Fixed: once the app's update renders, the thread moves focus
   to Resolve, Reopen, Show or Reply. After an edit closes, focus goes to that message's Edit
   button. A control that lost focus some other way (the reader clicked away) is left alone.
7. When every thread was resolved, the screen-reader count was empty. Fixed: it says "0 open".
8. The message component had no `class` input. Fixed.
9. JSDoc was missing on `message`, `editCancelled` and the composer's `placeholder`. Fixed.

Tests: the existing tests gained one input class each, with no new test, except for the anchors cases. Mutation: 12 mutants,
11 killed. The survivor is the message's `class` input, which the viewer never sets (it is a house
convention, kept for projection in task 11).

### 2026-12-13 — review after tasks 3–7, round 2 (implementation agent)

`/code-review high` on 3ea0365d found 9 issues. All 9 were checked against the code, and all were real:

1. A thread on an unchanged line pins its row and splits the run, so everything the reader had
   opened folded back. Fixed: when only the threads reshape the runs, `carryExpansions` keeps
   every row that was showing. A new diff, `context` or `collapseUnchanged` still closes it all,
   as before.
2. A virtualized thread that scrolls out of view is destroyed, and its open reply or edit was lost.
   Fixed: the viewer keeps each thread's open composers and their text (`DiffThreadDraft`). A
   composer that comes back with its thread does not take focus.
3. A reader who clicked page text, after which an update removed the control they had left, got
   focus pulled back into the thread. Fixed: focus lost to nowhere keeps the thread's claim only
   when the control was removed.
4. Each open suggestion was applied to the whole file while its context was built. Fixed:
   `acceptBlock` is read lazily, like `suggestedText`. There is no test for this; it changes cost,
   not output.
5. A revised suggestion still being written (streaming) read "Revised below". Fixed: its state is
   `pending`, with no label.
6. The dev message about a missing `currentUser` repeated on every change, which wrongly flags an
   app that loads its user asynchronously. Fixed: it is said once per viewer.
7. Message times never moved on. Fixed: a clock in the viewer ticks every minute while there are
   threads.
8. Saving an untouched body that ends in a newline sent an edit. Fixed: the comparison uses the
   trimmed body.
9. An inline thread sized to the host could slide under a vertical scrollbar. Fixed: it takes the
   scroll container's client width, measured once after render and then by a ResizeObserver.
   Headless Chromium hides scrollbars, so the test narrows the body with a border, which has the
   same effect.

Tests: 3 added (clock, width, kept draft). The rest add an input class to existing tests.
Mutation: 14 mutants, all killed.

### 2026-12-13 — review after tasks 3–7, round 3 (implementation agent)

`/code-review high` on 10a82c47 found 8 issues. All 8 were checked against the code, and all were real:

1. Every viewer ran a 60-second interval from its constructor, even with no threads. In a zone app
   that keeps the app from ever becoming stable (SSR, hydration, `whenStable`). Fixed: the clock
   runs only in the browser, only while there are threads, and outside the zone.
2. Each `[threads]` update (a streaming reply sends many) rebuilt every view line and repainted
   every row. Fixed: `keepLines` keeps the object of every line that reads the same, and a row
   reads its thread mark outside `cells`, so only the thread itself re-renders.
3. `carryExpansions` cannot keep what was opened in the middle of two runs that a freed row joins
   (a `GapExpansion` opens a run only from its ends). Its doc comment claimed it could; the comment
   now says what it does. ⚠️ Left as is: covering it would need a gap model with holes.
4. Thread lines counted toward virtualizing, so a thread could swap the body and lose the reader's
   place. Fixed: only code and gap lines count.
5. A markdown loader that failed was retried on every threads update. Fixed: it is retried only
   when threads come back or the loader changes.
6. A thread with no messages was announced as "Thread by : …". Fixed: it gets its own label,
   `threadLabelNoAuthor`, in en, he and ar.
7. A JSDoc comment was attached to the wrong declaration. Fixed.
8. The `'old' | 'new'` and severity unions were repeated inline. Fixed: the code uses
   `DiffAnchorSide` and `DiffSeverity`.

Tests: 1 added (`keepLines`). The rest add an input class to existing tests. Mutation: 7
mutants, all killed. This was the third and last round at this review point.

### 2026-12-13 — task 8: thread navigation and filter (implementation agent)

- `[(threadFilter)]`, a `DiffThreadFilter`: `all` (the default), `open`, `resolved`, `outdated`,
  `error` / `warning` / `info`, `people`, `agents`. People and agents go by who opened the thread
  (its first message). The filter decides which threads render, mark their lines and pin their
  rows. The header's counts still count every thread. The default header has a `ui-native-select`
  for it; choosing a filter announces "N threads shown" or "No threads match".
- "Previous thread" and "Next thread" buttons next to change navigation visit the shown threads
  in the order they render: in unified mode an old-side thread comes before a new-side one on the
  same change. They stop at either end, as change navigation does, and either button starts at
  the first thread. A visit focuses the thread's region (`tabindex="-1"`), scrolls it to the
  centre (in a virtual body too, through the same landing loop as changes), marks it
  `data-current`, and announces "Thread 2 of 4, Error, Resolved, Outdated, by Review bot" in the
  live region.
- `nextThread()` and `previousThread()` are public, and a projected header gets `threadFilter`,
  `setThreadFilter`, `nextThread` and `previousThread` in its context.
- Locales: `previousThread`, `nextThread`, `threadPosition`, `threadBy`, `threadFilter`,
  `filterAll`, `filterPeople`, `filterAgents`, `threadsShownOne`, `threadsShown`, `threadsNone`
  (en, he, ar). The registry gains the `native-select` dependency.

Tests: 2 (T-12). Mutation: 11 mutants, all killed. Starting with Previous before any navigation
needed its own assertion, because the mutant `at(-2)` landed on the second-to-last thread.

### 2026-12-13 — review after task 8, round 1 (implementation agent)

`/code-review high` on 7239deae found 6 issues. All 6 were checked against the code, and all were real:

1. `CSS.escape` throws in jsdom, where a consumer's tests run. Fixed: the thread is found by
   `dataset`.
2. The current thread survived a new diff, and a pending virtual landing went on. Fixed:
   `currentThread` is a `linkedSignal` on the rows, like `changeIndex`.
3. Under a filter, a thread the app's answer hides (Resolve under "Open") took the reader's focus
   with it. Fixed: focus moves to the thread now at its place, which is announced, or to the body
   with "No threads match".
4. From a thread the filter has hidden, navigation restarted at the first thread. Fixed: it goes
   on from that thread's row, in either direction.
5. There was no test of navigation in a virtual body, or of the folded state. Both are added.
6. A thread with no messages passed neither People nor Agents. Fixed: it has no opener to filter
   by, so both show it.

Tests: 2 added (virtual landing, focus on a hidden thread). The rest add an input class to
existing tests. Mutation: 8 mutants, all killed. The resume mutants first survived, because
`pick` left focus in the hidden thread; it now focuses the select, as a reader would.

### 2026-12-13 — review after task 8, round 2 (implementation agent)

`/code-review high` on 86e71a40 found 6 issues. All 6 were checked against the code. Four were
fixed, and two are left:

1. Resuming from a hidden thread compared anchor rows, but unified lists a change's old lines
   before its new ones, and threads on one row tie. Fixed: each thread has a place, a key that
   sorts in render order (block start, old before new in unified, row, input order). Next and
   Previous resume from the current thread's stored place.
2. A reader who clicked page text, after which the thread they had left was hidden, got focus
   pulled back into the viewer. Fixed: focus lost to nowhere keeps the record only when its
   control was removed.
3. A thread the app removed made navigation restart at the first thread. Fixed: navigation
   resumes from the place stored when it landed.
4. Focus recovery used an index recorded when focus came, which threads added above had made
   stale. Fixed: it lands after the lost thread's place.
5. ⚠️ Left: thread navigation and change navigation keep separate positions. UC-13 does not
   say whether they share one. This is a question for the owner.
6. Fixed: a plain field was read through `untracked`.

Tests: the existing navigation and focus tests add these classes: unified sides, split input
order, a removed current thread, threads added above, and a click-away. Mutation: 7 mutants, all
killed once the split tie had its case. The unified same-side tie uses the same input-order
term, and has no case of its own.

### 2026-12-13 — review after task 8, round 3 (implementation agent)

`/code-review high` on 9f405016. Each finding was checked against the code. All were fixed:

1. The place stored when navigation landed went stale after the reader switched modes. A split
   key is not a unified one. Fixed: navigation keeps the thread and its input index, and computes
   the place in the current mode and rows when it is needed. A thread the app removed sorts just
   before the thread that took its input position.
2. The window losing focus (focusout to nowhere, with the control still focused) cleared the
   viewer's focus record and the thread's claim on focus. A thread resolved meanwhile left focus
   on the body. Fixed: both keep the record while `document.activeElement` is still the control.
3. A stale microtask from a removed control could clear a record made since. Fixed: the
   microtask clears only the record held at focusout.
4. A thread the virtual body recycled while it held focus pulled focus back when it was hidden
   later. Fixed: the record goes on any loss to nowhere that is not a window blur. A thread that
   leaves needs no record by then, because `keepThreadFocus` took it when the thread left the
   order, before its DOM went.
5. A focus record from an old diff steered focus in the new one. Fixed: the record keeps the
   rows it was made on, and a new diff ignores it.
6. A projected header could not disable its thread buttons or show a position. Fixed: the
   header context gains `threadsNavigable`, `threadIndex` and `threadTotal`.

Tests: 3 added (the place recomputed after a mode switch, a window blur, the projected header's
thread controls). The virtual draft test was split, and its recycle half is its own test. The
rest add input classes to existing tests: a new diff with the focused thread gone, and a removed
thread tied on its row. Mutation: 9 mutants, all killed. The first pass left 5 survivors: three
were missing cases, now added; the "thread leaving" check was dead code and was removed; the
guard it shadowed is now killed.

⚠️ Still open from round 2: thread and change navigation keep separate positions (UC-13).

### 2026-12-13 — task 6: new threads from the gutter and from a selection (implementation agent)

Delivered (T-6, T-10, T-11):

- **Gutter "+"**: with `commentable` and a `currentUser`, every line with text gets a "+",
  over the gutter just before its text (never over the text, so a drag from a line's first
  character still selects). It shows on hover for a mouse and on the change navigation is at.
  It is in the tab order only on that change, so a long diff does not add a tab stop per
  line. On a touch screen a tap chooses a row: its "+" shows at 44×44. It is a plain
  `<button>`, not `ui-button`: there is one per line of a long diff. Labels: "Comment on line
  {n}", and "Comment on line {n} of the original" for a removed or split-original line. An
  unchanged unified line is commented on its new side, as hosts do.
- **Selection → "Comment"**: a selection of code shows a "Comment" button just below its end, in
  the top layer (`popover="manual"`). It follows the text when anything scrolls, and is kept
  on screen (6rem of room, mirrored for RTL). The anchor comes from `selectionAnchor`
  (`diff-viewer.selection.ts`). Columns are offsets in the line's text, counted from the
  line element's text nodes, so token spans, find marks and `dir="auto"` prose do not move
  them. A selection of whole lines has no columns. Split anchors on the column the press
  pinned (as copy does). Unified anchors on the first line's side, and for an unchanged first
  line on the last line's side. Long-press on touch is the platform's own selection, so it
  takes the same path. The button is 44 px tall under `pointer: coarse`.
- **Composer**: one new thread at a time. It renders as a thread line after the threads already
  on its anchor's row, so virtualization and ordering come free, framed as the thread it
  becomes. Its name is "New comment on {anchorLabel}". Its lines are marked as a thread's
  are. Text typed moves with it when the reader picks another line, and survives scrolling
  out of a virtual body. Post emits `(threadCreate)` `{anchor: DiffAnchor (with text, from
  the diff), message: DiffNewMessage}`, and asks the agents the message mentions (5c fills
  in the picker). It closes, and focus goes back to the body. Escape or Cancel closes it with
  nothing emitted. A new diff drops it.
- **`startThread(range: DiffAnchorRange)`** (public; `DiffAnchorRange = Omit<DiffAnchor,
  'text'>`): opens the composer on any range, reads the text from the diff, and scrolls a
  virtual body to it and focuses it. A range the diff does not hold, or a reader who may not
  write, opens nothing. This is the entry point the F2 line-selection model will call.
- Locales en/he/ar: `commentOnNewLine`, `commentOnOldLine`, `commentOnSelection`,
  `newThreadOn`, `newThreadField`, `newThreadPlaceholder`.
- Stories: `ReviewThreads`, `ReviewThreadsSplit` and `ReviewThreadsHebrew`. Each is a
  controlled app that applies every event, accepts suggestions into the text, and streams an
  agent's answer.

Tests: 3 in `diff-viewer.review.spec.ts` (the "+" on removed, unchanged and current-change
lines through post; Escape, new diff and keyboard reach; `startThread` far down a virtual
body). 2 in `diff-viewer.component.browser.spec.ts` (selection columns across highlighted
lines, one split column, whole lines and RTL prose, with the button following a scroll; hover,
touch tap, 44 px and 320 px). The "no writing" test gained the "+" and `startThread`.

Mutation: 26 breaks across 2 passes, 21 killed. The first pass's 5 survivors were handled:
a missing case added (a selection from an unchanged line into a removed one), a clamp only a
320 px viewport reaches (now tested), and two guards that never changed the result, now
deleted. The deleted guards are the split selector's column clause (the side filter already
keeps one column) and a "press under way" flag (a real click does not collapse the selection
first). Left: "text dropped on retarget" is equivalent: the composer keeps its own text while
it moves, because the parent binding never re-renders `''`. "Post skips agents" waits for 5c's
mentions.

⚠️ The selection button was checked in Chromium with touch emulation, not on a real phone. If
iOS clears the selection on the tap before the click, the button goes before it is pressed.
Task 12's device pass should check it.

### 2026-12-13 — review after task 6, round 1 (implementation agent)

`/code-review high` on ce49e3ad found 10 issues. All 10 were checked against the code and are
real, and all were fixed:

1. Thread navigation counted and visited the new-thread composer's stand-in line. It showed
   "Thread 1 of 1" on a diff with no threads, and focus went nowhere. Fixed: `threadOrder`
   leaves it out.
2. `startThread` on a line in a folded run showed the composer below the fold bar, with the
   line hidden. Fixed: a thread being started pins its rows, as a thread does.
3. Text typed for a new thread came back in the next one after a new diff. Fixed:
   `newThreadText` resets with the rows.
4. Under `ignoreWhitespace`/`ignoreCase` an unchanged unified line shows the new text, but an
   old-side anchor's column was applied to the old text. Fixed: a column is set only where the
   selection cuts into its line, and only when the line shows the anchored side's text
   (`selectionAnchor` takes a `textOf` lookup). Otherwise that end anchors the whole line, so a
   whole-line start or end now has no column, independently of the other end.
5. The "+" sat over nothing without line numbers, and at 44 px on touch over the previous
   column's text. Fixed: without a gutter it shows only on the current change or a tapped
   row, and under `pointer: coarse` it sits over the start of its own line.
6. Revoking writing (`commentable` off, or `currentUser` cleared) left a composer whose Post
   did nothing. Fixed: `openNewThread` shows it only while the reader may write.
7. In a virtual body, scrolling the row a selection starts in out of the window silently
   shrank the anchor to the rows still rendered. Fixed: a selection end that the browser moved
   between rows hides the button. Each render checks the selection again
   (`afterEveryRender`), because recycling a row fires no `selectionchange`.
8. A triple-click, which ends at the start of the next line, counted an empty next line.
   Fixed: an empty line counts only when the range passes over it.
9. (nit) Every selection change on the page re-rendered the button. Fixed: a selection ending
   outside this body's rows returns early, and an unchanged result sets nothing.
10. (nit) A CSS comment had come apart from its rule. Fixed.

Tests: one test added (the virtual recycle). The rest add input classes to existing tests: a
selection under `ignoreWhitespace` at either end, an empty line after a triple-click, no line
numbers, the touch "+" inside its cell, a new diff with text typed, writing revoked, a folded
line opened by `startThread`, and navigation with a composer open. Mutation: 12 mutants, 11
killed. The template's `canWrite` gate on the selection button survived because the per-render
check already hides it, so the gate was removed.

### 2026-12-13 — review after task 6, round 2 (implementation agent)

`/code-review high` on 575d6feb found 10 issues. All 10 were checked against the code and are
real, and all were fixed:

1. The selection button showed while the mouse was still dragging, so it jumped along the drag.
   Fixed: it is held while a pointer is down and checked again on `pointerup`/`pointercancel`.
2. A browser without `Range.getClientRects` (jsdom) threw on every selection. Fixed: the
   button needs that measure and is not shown without it.
3. `startThread` on a line in a folded file showed nothing. Fixed: it unfolds the file first.
4. Pressing the button collapsed the selection before the click. Fixed: the press is
   prevented (`pointerdown` and `mousedown`).
5. The check for an end moved off its row was too strict: an end on the bar above a change
   (a rendered item, no row) also hid the button. Fixed: only an end inside the scroll but
   outside every rendered item counts as stranded.
6. A selection scrolled out of view kept its button floating over other content, and one
   near the bottom put it below the screen. Fixed: out of view hides it; its top is clamped.
7. Touch: a long-press (text selection) armed the row, the current row's "+" stayed over the
   text on coarse pointers, and starting a thread left the row armed. Fixed: only a tap with
   a collapsed selection arms; the current row shows no "+" on coarse pointers unless armed;
   `startThread` clears the arm.
8. Closing the composer by a new diff or revoked writing dropped focus to the page. Fixed:
   focus goes back to the body when the composer leaves with focus nowhere.
9. (nit) Two JSDoc blocks were stacked on one member. Fixed.
10. (nit) A test title claimed more than it checked. Fixed.

Tests: no test added; the cases join the existing selection, touch and new-thread tests
(mid-drag hold and release, no `getClientRects`, folded `startThread`, the press keeping the
selection, an end on a change bar in a virtual body, out of view, near the bottom, long-press,
coarse current row, revoked writing). Mutation: 13 mutants, 13 killed (two survived the first
pass and were killed by the change-bar end and the near-bottom case).

### 2026-12-13 — review after task 6, round 3 (implementation agent)

`/code-review high` on 1cccaf76 found 9 issues. All were checked against the code. 8 were
fixed in full and 1 in part:

1. A composer leaving (new diff, writing revoked) took focus to the body, and scrolled the page
   to it, even when the reader had moved elsewhere. Fixed: focus moves only when the composer
   held it (a view effect asks before the composer goes), and without scrolling.
2. Once the selection's button hid (its end scrolled out of view), it never came back for the
   same selection; a non-virtual body scrolled below the fold pinned it to the screen edge.
   Fixed: while the reader may write, scrolls and renders check any selection, and an end off
   the screen hides the button.
3. Keyboard: on a coarse pointer the current change's "+" was hidden and so not focusable.
   Fixed: it is clipped away from a finger but stays in the tab order, showing on focus.
   ⚠️ Left: the keyboard still reaches only the current change's "+"; a cursor over any line is
   the F2 line-selection model, out of scope here.
4. Revoking writing only hid a thread being started; granting it again brought back its stale
   text. Fixed: revoking writing drops the thread and its text.
5. Navigation found a thread's line by thread id, which an app's thread named `new-thread`
   shared with the composer's stand-in. Fixed: matched by line id.
6. The "+" could be copied with the code. Fixed: `user-select: none`.
7. Document `selectionchange`/`pointerup` were host listeners, so every caret move anywhere
   rendered every viewer. Fixed: listened to by hand only while the reader may write; a render
   happens only when the button changes.
8. `startThread` passed columns through unchecked. Fixed: columns past a line's end, negative,
   or a reversed span on one line open nothing.
9. Hebrew (and Arabic) names of the selection's button did not contain its visible label
   (WCAG 2.5.3). Fixed.

Tests: no test added; the cases join the existing ones (focus left elsewhere, revoke and
grant, a thread id of `new-thread` in a virtual body, bad columns, an empty line, the button
returning on scroll, off-screen in a non-virtual body, the coarse current "+" hit-tested and
focused, `user-select`). Mutation: 14 mutants, 12 killed. Survivors: re-checking on render
only while the button shows (equivalent here: the scroll listener brings it back) and focus
without `preventScroll` (Chrome does not scroll to a body already on screen).

### 2026-12-13 — task 5b: the rail layout (implementation agent)

Delivered (T-14, UC-18):

- `threadLayout: 'inline' | 'rail'` (default `inline`, type `DiffThreadLayout`) and
  `autoInlineBelow` (default 900; `0` never falls back). A rail on a narrower host renders
  inline, as split renders unified below `autoUnifiedBelow`; an unmeasured host counts as wide.
- The rail is a second grid column of the body (`--diff-rail-width`, default 22rem). Each
  thread sits level with the line its anchor ends on, the line an inline thread follows. A
  thread that would overlap the one above is pushed below it (8 px apart), in one pass in render
  order. Rows and threads are measured after each render, so wrap, density, replies and a
  lazily loaded markdown renderer are honoured; a placement that changes renders once more.
  Extents are rounded to whole pixels: a fractional one re-placed forever (a test catches it).
- A non-virtual body grows to hold the rail's last thread. A virtual body places only the
  threads whose lines are rendered, and the rail clips to the body: a scroll moves the rail in
  the same frame (a capture listener translates it), then the next render re-places it.
- Markers: each line a rail thread follows shows that thread's number in the gutter, in the
  column of the thread's side in split; the thread in the rail carries the same number. A thread
  being started opens its composer in the rail, beside its line, unnumbered.
- Thread navigation and `startThread` scroll a virtual body to the line a rail thread follows,
  then focus it once the rail has placed it. The thread template is shared by both layouts.
- `DiffThreadLine` gains `side` (the side of the line it follows).
- Story: `ReviewThreadsRail`.

Tests: 2 browser tests in `diff-viewer.component.browser.spec.ts`: placement beside lines,
stacking (and re-stacking after a reply), markers and numbers (unified and split), the composer
in the rail, RTL, the inline fallback at 800 px, rows not stretched; a virtual body placing only
rendered threads, moving with its scroll in the same frame, and navigation to a thread 1,100
lines down. Mutation: 15 mutants, 14 killed after a second pass. One rule found inert by its
survivor (keeping the lines from stretching beside a taller rail) was removed; the body's
sideways scroll guard was equivalent and removed. ⚠️ jsdom (portable leg) reports failures in
`diff-viewer.component.spec.ts` that read computed CSS variables jsdom cannot resolve; none
touch the rail.

### 2026-12-13 — review after task 5b, round 1 (implementation agent)

`/code-review high` on 8e574c6e found 7 issues. All were checked against the code. 5 were
real defects and all 5 were fixed; the 2 nits were fixed too:

1. A thread after a folded run (an anchor past the file's end falls back to the hidden last
   line) never rendered in the rail. Fixed: the rail measures gap bars as well as rows.
2. In a virtual body, threads stacked past the last line were clipped with no way to scroll
   to them. Fixed: the virtual scroller gets end padding for the rail's extent while the rail
   shows (removed with the rail; the scroller belongs to `ui-virtual-scroll`).
3. In a virtual body, a tall thread vanished as soon as its line left the rendered window, and
   the threads below it jumped up. Fixed: the rail remembers where each thread was (for as long
   as the lines are the same), keeps a thread placed while it is on screen, and lets a thread
   whose line is not rendered still push the ones below it.
4. Beside a rail, long lines scrolled sideways inside the lines, not the body, so the keyboard
   could not reach them. Fixed: the lines are then the focusable scroll region in place of the body.
5. The marker covered the sign column, line numbers, or (without line numbers) the code.
   Fixed: markers moved out of the row into the rail's edge, level with their line; the row
   component is back as it was.
6. (nit) The rail wrote a style and read layout in the same render hook. Fixed: the write runs
   in the write phase, the measure in the read phase.
7. (nit) `autoInlineBelow` had no story control. Fixed: the rail story has controls for it and
   for `threadLayout`.

Found on the way: the rule keeping the lines from stretching beside a taller rail had been
removed after round 0's mutation survived. That test compared two rows that stretch alike. A
rail taller than its code (a folded file) then loops change detection; the debug log showed
the rows moving down each pass. The rule is back, and the test now compares a row's height
with the inline layout's.

Tests: the cases join the two rail tests (folded-run thread, threads past the end, a tall
thread scrolled half out, keyboard sideways scroll, markers off the code). Mutation: 9
mutants, 9 killed (2 after a second pass).

### 2026-12-13 — review after task 5b, round 2 (implementation agent)

`/code-review high` on 0f2377f8 found 6 issues. All were checked against the code. 4 were real
and fixed; the 2 nits were fixed too:

1. In a virtual body, navigation focused a rail thread that stacking had put below the
   view; the rail clips, so `scrollIntoView` could not reach it. Fixed: focusing a rail thread
   (or the composer) scrolls the virtual body to it. That only counts as landed once the thread
   shows, because the room below the last line grows a render later: the next attempt then
   scrolls the rest of the way.
2. A thread that grew with no render (an image loading in its markdown) overlapped the next.
   Fixed: a ResizeObserver on the rail's threads re-places them.
3. Beside a rail, the lines' tab stop had no name or role, and focus fell to the page when the
   rail fell back inline. Fixed: the lines are a region named "Changes", and focus moves to the
   new scroll region when the region changes.
4. The rail's queries could match rows and scrollers inside a thread's own markdown. Fixed:
   they look only inside the code (the lines' grid or the virtual scroller).
5. (nit) The rail measured on every render even without threads. Fixed: it stops early.
6. (nit) The JSDoc still put the marker "in the line". Fixed.

Tests: the cases join the rail tests, and the keyboard case is now its own test (the rail test had
grown past complexity 15). Mutation: 7 mutants, 6 killed. The survivor, the early stop
without threads, is equivalent: the full pass yields the same empty places.

### 2026-12-13 — review after task 5b, round 3 (implementation agent)

`/code-review high` on 495e2f18 found 4 important issues and 3 nits. Each was checked against the
code; all were real.

1. The focus-keeping effect touched `document` on the server. Fixed: it does nothing outside a
   browser.
2. A selection dragged from the code into the rail took in every line after its start, since the
   rail follows all the code: the "Comment" button and copy both used it. Fixed: a range with
   an end in the rail is no code selection: no button, and copy is left to the browser.
3. A thread or the composer holding focus lost it when the layout moved it between its line and
   the rail. Fixed: the viewer gives focus back where the element was placed, retrying as
   navigation does until it is rendered (in a virtual body too).
4. In a virtual body, the positions remembered for threads outside the rendered window went stale
   when the lines above them changed height. Fixed: the rail follows the first rendered line and
   shifts the remembered positions below it by as much as that line moved.
5. (nit) Measured on every render while threads exist. ⚠️ Left: measuring is a read pass of the
   rendered threads only; task 11 (performance) owns the budget.
6. (nit) The ResizeObserver kept removed threads. Fixed: it unobserves the ones that left.
7. (nit) Beside the rail both the body and the lines were named "Changes". Fixed: only the lines.

Tests: the rail tests cover 2, 3 (inline ⇄ rail, a plain and a virtual body) and 7. Mutation:
9 mutants, 7 killed (1 after a test was added for the virtual body). ⚠️ The two survivors have no
browser-leg observer: unobserving a removed thread (only memory), and the anchor shift (needs
lines above the window to change height after a scroll). The server guard is not reached by the
browser leg either.

### 2026-12-13 — task 5c: invite an agent with @ (implementation agent)

Delivered (T-15 component half, UC-20, D15):

- **The `@` list.** Typing `@` at the start of a word in a reply or a new thread's composer lists
  the agents of `[agents]` whose name starts with what follows (case ignored; a person in
  `[agents]` is never listed). Arrows move and go round, Enter or Tab picks, Escape closes the list
  but not the composer, and that `@` stays closed until the caret leaves it or a new `@` is typed. A
  tap picks too, without taking focus from the text. Picking replaces what was typed with
  `@<name>` plus a space (none if one follows), the caret after it. Ctrl/⌘+Enter still posts with
  the list open. The list is a `listbox` named "Agents to mention", rendered in the flow (a rail
  clips overflow, so not a popover); its options are 44 px under `pointer: coarse`. A status line
  announces the agent the arrows are on ("Gemini review, 2 of 2").
- **Mentions.** On post, `mentions` holds the ids of the agents the text names as `@<name>`: at
  the start of a word (an address is not), the whole name (`@Lint bots` is not `Lint bot`), the
  longer of two names that both fit, case ignored, in first-mentioned order. Typed or picked counts
  the same. People named with `@` stay text. `messageCreate`/`threadCreate` carry the ids, and
  `agentReplyRequest` goes once to each mentioned agent beyond the thread's own (task 5 already
  merged them). On a new thread `thread` is `undefined` and `anchor` set.
- **API.** `DiffThreadContext.mentionable`: the agents a reply may mention (`[agents]`, none when
  the reader may not write), so a projected thread template can offer the same list. The composer
  takes `[agents]`. Parsing is in `diff-viewer.mentions.ts` (`mentionQuery`, `mentionOptions`,
  `mentionedAgents`), with its own spec.
- Locales en/he/ar: `mentionList`, `mentionActive`.
- Story: `ReviewThreadsAgents` (Claude and Lint bot offered; a mention streams an answer).

Tests: 3 unit tests (`diff-viewer.mentions.spec.ts`: what counts as a mention, the query at the
caret, the options), 2 component tests (`diff-viewer.review.spec.ts`: a reply picks from the
keyboard, mid-text, and asks only the mentioned agent; a new thread addressed by a tap), and the
320 px composer test now types `@` with a real keyboard, checks the list's size and fit, and taps
an option.

Mutation: 23 mutants in 2 passes, 21 killed. The first pass's survivors were real gaps: the caret
position (a pick at the end of the text left it where the browser puts it anyway: the test now
picks mid-text, which found that ui-textarea's ngModel write moved the caret, now placed after it)
and the tap keeping focus. ⚠️ Left: the option's `mousedown` guard survives, as `pick` refocuses
the field. It only spares a phone's keyboard a hide-and-show, which no test here can see.

⚠️ Not mine: T-15's "mentions round-trip through the GitHub format as @text" belongs to
`lib/diff-review-github.ts`, which the format agents own. The viewer's side of that is
`DiffMessage.mentions`, set as above.

⚠️ The portable leg fails 8 layout tests in `diff-viewer.review.spec.ts` on HEAD before this
task too (jsdom has no layout); the new tests pass in both legs.

### 2026-12-13 — review after task 5c, round 1 (implementation agent)

Correction to the task 5c entry: its mutation run was 22 mutants, not 23 (21 killed).

`/code-review high` on 8366cce1 found 3 important issues and 7 nits. All were checked against the
code; all were real. Nine are fixed:

1. Moving the caret off the `@` (Left/Right, Home/End) left the list open, so Enter picked an
   agent instead of breaking the line. Fixed: every caret key re-reads the `@` at the caret.
2. When `[agents]` shrank under the option the arrows were on, Enter picked nothing and threw.
   Fixed: the active option is kept within the list.
3. A name followed by punctuation outside a short ASCII set (the Arabic comma `،`, an
   apostrophe, `**`) was not a mention. Fixed: a name ends where no letter or digit (any script)
   follows. Likewise (nit 5), an `@` counts unless a letter or digit comes before it, so
   `(@Claude` is a mention and `a@b` an address.
4. (nit) After a pick or Escape the `@` stayed closed for good. Fixed: it stays closed while the
   text after it continues the picked name or dismissed query; erasing back past it reopens the list.
6. (nit) A pick with the caret inside a word kept the word's tail (`@Claude a`). Fixed: the
   rest of the word goes too.
7. (nit) Shift+Tab picked. Fixed: it leaves the field.
8. (nit) Enter ending an IME composition picked. Fixed: composition keys are the IME's, and a
   pick reads the field's own text.
9. (nit) An `@name` in a quoted line, fenced code or inline code counted as a new mention.
   Fixed: those do not count (a line walk, not one regex, which ESLint flagged as super-linear).
10. (nit) ⚠️ Left: the options are native `<button>`s, not `ui-button`. `role="option"` and
    `aria-selected` must sit on the element that is the option, and `ui-button` renders its
    button inside its host. This is the same accepted pattern as the rich-text-editor's mention list.

Tests: the reply test now picks inside a word and reopens after erasing. A new test covers the list
following the caret, a shrinking `[agents]`, Shift+Tab and IME Enter. The unit tests gain the
Arabic comma, emphasis, `(@`, and quotes and code. Mutation: 14 mutants, 13 killed. The survivor
(a code span blanked to nothing rather than a space) only differs for a word glued to the span's
backtick, such as ``the`x`@Claude``.

### 2026-12-13 — review after task 5c, round 2 (implementation agent)

`/code-review high` on 293410d9 found 6 important issues and 2 nits. All were checked against the
code; all were real, and all are fixed:

1. A pick before a line break put the caret on the next line. Fixed: only a space or tab already
   there replaces the inserted one, so the caret stays after the name.
2. Picking a shorter name and typing on into a longer agent's name asked the longer agent. Fixed:
   the composer remembers the agents picked, and where several names fit one `@`, a picked one
   wins (`mentionedAgents(body, agents, picked)`).
3. Code and quotes that markdown shows as such still counted. Fixed: one length-keeping pass
   (`said`) blanks fenced code (closed only by a bare fence of the same kind), indented code (after
   a blank line), quotes with their lazy continuation lines (until a blank line), and code spans of
   any backtick run length. The picker uses the same pass, so (nit 7) it no longer lists agents
   inside code or a quote, where a pick would not count.
4. The closed `@` was known by its offset alone, so another `@` at the same offset stayed closed.
   Fixed: it is also known by the text before it.
5. Safari's IME confirm Enter (sent after `compositionend`, not composing) picked. Fixed: a
   keydown between `compositionend` and the next keyup is the IME's. (`keyCode === 229` is
   deprecated, which ESLint flags.)
6. Letters outside the BMP were read half at a time at a name's edges. Fixed: boundaries read
   whole code points.
8. (nit) The list stayed open after focus left the field. Fixed: it closes on `focusout`. A tap on
   an option keeps focus, so it still picks.

Tests: the unit tests gain astral letters, a picked name, the full code and quote set (lazy
continuation, an info-string line inside a fence, indented code, double backticks), the positive
sides (a blank line ends a quote; an indented paragraph line is not code), and the picker inside
code or a quote. The component tests gain the caret before a line break, two `@`s at one offset,
focusout, Safari's IME order, and a tap on the shorter of two names sharing a start. Mutation:
18 mutants, 16 killed on the first pass and the last 2 after adding the positive cases.

### 2026-12-13 — review after task 5c, round 3 (implementation agent)

`/code-review high` on 62e38fcb found 7 important issues and 1 nit. All were checked against the
code; all were real. The 7 are fixed:

1. A line opening with ```` ```npm ci``` ```` (inline code) was read as a fence, which dropped every
   mention below it. Fixed: a backtick fence's info string holds no backtick (CommonMark).
2. A caret moved with no key the list follows (⌘←, Ctrl+A/E, a touch handle) left the list open,
   so Enter picked. Fixed: every keydown re-reads the caret while a list may show.
3. A pick applied at every `@` in the message, even after it was erased. Fixed: a pick belongs to
   its `@`, and holds only while the text before that `@` is unchanged and the name is still there.
4. An `@` closed with Escape, erased and typed again in the same place stayed closed. Fixed:
   leaving the closed `@` forgets it.
5. A composition ended with no key (a clicked candidate) left the next key ignored. Fixed: the
   skip lapses a task later.
6. A code span paired backticks across paragraphs, so a stray one swallowed a later mention. Fixed:
   spans end with their paragraph.
7. With the caret inside a closed code span, the picker listed agents that a post would not count.
   Fixed: the picker blanks the whole text, then reads up to the caret.
8. (nit) ⚠️ Owner: editing a message neither offers the `@` list nor re-reads mentions
   (`messageEdit` carries the body only), so fixing a mistyped `@Claud` in an edit asks no one.
   Should an edit ask the agents it newly mentions? D15 speaks of posting only.

Tests: the unit tests gain inline triple backticks, a stray backtick across paragraphs, a pick
bound to its `@`, and the picker in a closed span. The component tests gain a caret moved with
no key, an `@` erased and retyped, a composition ended by a click, and a pick whose lead was
rewritten. Mutation: 9 mutants, 8 killed on the first pass and the last after the rewritten-lead
case was added.

This was the third and last review round for task 5c.

### 2026-12-14 — tasks 11 and 12: custom threads, docs, e2e, performance, 320 px (implementation agent)

**Custom mode (UC-17).** `<ng-template uiDiffThread>` projected into `ui-diff-viewer` renders every
thread. The spec named a `<ui-diff-thread>` element; a template directive was chosen instead, like
`uiDiffAvatar`, because each thread needs its own context and an element cannot be stamped once
per thread. The template gets `DiffThreadContext`: the thread, `agents`, `suggestion`,
`suggestedText`, `acceptBlock`, `canWrite`, `mentionable` and the actions `reply`, `resolve`,
`reopen`, `edit`, `remove`, `accept` and `decline`. The actions are the default UI's own, so their
guards hold in custom mode too: a blank reply, or an edit or delete of someone else's message,
emits nothing, and a reply asks the agents in the thread or mentioned. Placement, line marks,
`[current]` and thread navigation stay the viewer's. Navigation focuses the thread's frame
(`tabindex="-1"`), and when a projected control the app removed held the focus, focus falls back to
the frame.

**Stories.** `ReviewThreadsReadOnly`, `ReviewThreadsCustom` (an app card built from `ui-badge`,
`ui-button` and `ui-rich-text-view`, with its own avatars) and `ReviewFromGitHub` (`GITHUB_REVIEW_FORMAT.read` from the
`diff-viewer/github` addon) join the earlier review stories.

**Demo.** A new `diff-viewer-review-demo.component.ts` on the diff viewer page shows:
- a controlled review app with an agent's error and suggestion, a person/agent conversation under
  it, a resolved thread, a range warning from a lint agent, and an outdated thread;
- `@` mentions of Claude and Lint bot, with streamed answers;
- the rail layout;
- a custom thread card;
- a GitHub review read through the addon.

Every example has a copy-paste snippet. The labels are in all ten demo locales.

**e2e.** The labels are `npm run e2e -- diff-viewer` and `npm run e2e -- diff-viewer-github`.
- `diff-viewer` has a `?review` page. Its new spec comments on a line from its "+", replies,
  resolves, and opens the resolved thread again.
- `diff-viewer-github` (an `EXPLICIT_SPECS` entry with `names: ['diff-viewer',
  'diff-viewer/github']`) installs the viewer and the converter addon. It reads GitHub JSON into
  threads (an agent with a suggestion, a reply, a resolved range) and writes them back.
- The harnesses and specs type-check with `ngc` and `strictTemplates`, against the sources through
  the consumer `@/components` paths. The e2e suites were not run here.

**T-13 performance** (`diff-viewer.review.browser.spec.ts`, Chromium on the dev machine): 20k lines
and 500 threads, spread one per 40 lines.

| Measure | Result | Budget |
|---|---|---|
| `anchorThreads` | 2.5–9 ms | 20 ms |
| First render inline (includes the 20k-line diff) | 75–380 ms | asserted under 2 s |
| First render rail | 90–114 ms | asserted under 2 s |
| Rows rendered (virtualized) | 26–37 | asserted ≤ 300 |
| Threads rendered | 0–4 | asserted ≤ 50 |
| One streamed message update | 4–5 ms synchronous | asserted under 50 ms |
| A scroll to 50 % or 90 % | 20–65 ms | asserted under 500 ms |

The rail's `measureRail` cost at most 0.8 ms a call and at most 9 ms a session, so it was left as
it is.

**320 px pass** (browser leg, touch emulated). The pass covers the header, find, change actions and
the threads: a long link body, an outdated thread with a long quote and the code it was written
on, a suggestion, and an open reply. It runs with wrap off and wrap on. Nothing may stick out of
the viewport or overflow its box, and every visible button must be at least 44 px. The rail falls
back inline there.
- It found one real defect: on touch, the text buttons were 44 px tall but narrower than 44 px.
  "Hide" was the case that failed.
- Fix: `pointer-coarse:min-w-11` on the thread toggle, Accept, Decline, Resolve and Reopen, the
  composer's Cancel and Post, the message's reply-to, and the gap expander.

**Portable leg.** The shipped specs failed 15 tests in jsdom: computed Tailwind styles and layout
that jsdom cannot see, and a `navigator.clipboard` it lacks. The fix:
- The layout tests moved to `diff-viewer.review.browser.spec.ts` and
  `diff-viewer.component.browser.spec.ts`.
- The clipboard is stubbed in the test.
- The shared review fixtures moved to `diff-viewer.review-fixtures.ts`. That file is test code:
  eslint's shipped-component rules and the API docs skip `*-fixtures.ts`.

Results:
- `vitest.portable.config.ts` on diff-viewer and file-viewer: 213 of 213 pass.
- Browser leg on diff-viewer: 97 pass.

⚠️ diff-viewer is not in `portable-tests.json`'s verified list, so its specs do not ship with
`--include-tests` today. Verifying it later must also ship the fixtures file the review spec
imports.

**Mutation.**

| Change checked | Mutants | Killed |
|---|---|---|
| Custom mode | 6 | 6 |
| Fixtures filter of the API docs | 1 | 1 |
| T-13 test | 4 | 2 |
| 320 px test | 4 | 3 |

- Custom mode: the template input forced to null, the frame fallback, the own-message guards on
  edit and delete, and the blank and trim guards on a reply.
- T-13: removing the index cache and changing `VIRTUALIZE_ABOVE` were both killed. Two mutants
  survived, and both are equivalent:
  - unwiring `keepLines` changed neither the time nor the DOM;
  - bypassing the context cache gave the same output at this size.
- 320 px: the toggle's `min-w`, the quote's `truncate`, and the code's `overflow-x-auto` were
  killed. The last two were killed only after the long-quote and spill inputs were added. The
  message's `break-words` survived as an equivalent: the body still wraps without it.

⚠️ `sync-registry --fix` again rewrote the file-viewer and rich-text-view/hover-card entries. They
were restored, and the one new file (`sub/diff-viewer-thread.directive.ts`) was added to the
registry by hand.

⚠️ `GITHUB_REVIEW_FORMAT.write` is typed optional, because `DiffReviewFormat.write?` covers the
import-only formats. A consumer therefore writes `.write!(…)` or `.write?.(…)` even for a host that
always writes. Typing the host formats as `Required<…>` would read better.

⚠️ Still not done: the iOS selection check on a real device.

### 2026-12-14 — review after tasks 11 and 12, rounds 1–3 (implementation agent)

`/code-review high` ran three times on the diff against 7362e1b2. Every finding was checked
against the code.

- **Round 1:** 1 important issue and 5 nits.
  - Important: the custom-thread demo viewer had no `(threadCreate)` handler, so a posted comment
    vanished. The rail and custom snippets had the same gap. Fixed, and checked in the browser: the
    thread now stays and the mentioned agent answers in it; without the binding it vanishes.
  - An agent asked into a new thread found its thread by timestamp. It now uses the id `create()`
    gave (demo and story).
  - Fixed: the custom card's labels are localized, the review snippet appends to the app's current
    thread and compiles, and the fixtures file lost a duplicated header comment.
- **Round 2:** 1 important issue and 3 nits.
  - Important: a projected `uiDiffThread` replaces the messages, so the story's `uiDiffAvatar`
    never rendered. The card now draws its own avatars and the story text is corrected.
  - Fixed: markdown bodies render through `ui-rich-text-view`, the story clears its streaming
    timers on destroy, and the baseline freshness check ignores `*-fixtures.ts`.
- **Round 3:** 1 pre-existing issue and 3 nits.
  - The story's `clear` thread anchor was off by one line. Fixed.
  - The custom header's `toggleWrap` → `pre-wrap` path had lost its check in the portable split. A
    browser test covers it now; unwiring `toggleWrap` turns it red.
  - Custom cards now draw inside the thread frame instead of a second box.

Final runs on 163f2a42:
- browser leg (diff-viewer, file-viewer, `lib/diff-review*`): 383 pass;
- portable leg (diff-viewer, file-viewer): 213 pass;
- CLI config: 2258 pass.

The full CLI run had found one more break, fixed on this branch: the completeness check read
`diff-viewer.review-fixtures.ts` as a shipped component.

⚠️ Left as is, raised in rounds 1 and 3: the T-13 test asserts wall-clock budgets in the default
browser leg. The 20 ms anchoring limit is the §3.2 budget, and best-of-5 measures 2.5–9 ms. Under
heavy parallel load (both coverage legs at once) it could flake. If it does, move the timings to
a `*.workload.spec.ts` and keep the count checks.

⚠️ Round 3 was the last round the brief allows. The fixes made after it have not had a review of
their own.

### 2026-12-14 — integration review round 1 (lead)

`/code-review high` on the integration branch found 7 important issues and 1 nit, all fixed.

**Fixes:**
- **SSR:** the selection listener no longer runs on the server.
- **Edits:** an edit carries its `mentions`. An agent named for the first time in an edit is asked to answer. An agent named before is not asked again, and neither is the thread's own agent.
- **Mention picks:** picks keep their offsets after a letter whose lower case is longer, such as `İ`.
- **Suggestion preview:** a line anchor's replacement is previewed the same way `applySuggestion` reads it, so a blank line is shown as one empty line.
- **Azure DevOps:** comments read GitLab's `suggestion:-N+M` blocks as plain text.
- **Markdown loader:** a loader that throws at once fails the same way as one that rejects, and is tried again.
- **Selection "Comment" button:** a press made before writing turned on no longer hides it.

**CLI finding:** published CLIs up to 0.0.57 wire the new import-only addons as directives. The fix is to ship the `attach.kind` CLI change as its own PR and publish it **before** this branch merges.

**Tests and mutants:** every fix is covered by an existing test, extended with the input class that missed it. The one exception is the server render, which got one new test. All 12 mutants were killed.

### 2026-12-14 — integration review round 2 (lead)

Round 2 found 3 important issues and 1 nit.

1. **CLI publish order.** This is the same finding as in round 1. It is handled by shipping the CLI change first, as its own PR.
2. **Edits re-asked agents.** An edit asked the thread's own agents again. An edit now asks only the agents it brings into the thread.
3. **Custom-template `edit()` / `reply()` without mentions.** They now read mentions from the body, the same way the composer does. Edits are trimmed, and an empty edit is ignored.
4. **`lineText` (nit).** A line missing from the row index now has no text, instead of the last row's.

**Mutation check:** all 5 mutants killed.

### 2026-12-14 — integration review round 3 (lead)

Round 3 found 4 important issues and 3 nits.

**Important:**
1. **CLI publish order.** The same finding as rounds 1 and 2, handled by shipping the CLI change as its own PR first.
2. **Azure DevOps `write`.** It now measures what `read` does to a written comment. A body or suggestion that comes back changed is listed in `dropped`.
3. **Gerrit `write`.** It keeps an author only when the numeric id reads back as the same text (`007` comes back as `7`).
4. **Editor focus.** Closing the message editor finds the message by dataset, not by a selector built from the app's id.

**Nits:**
- SARIF `{{` / `}}` are literal braces (§3.11.5).
- A CRLF body closes its fences when mentions are read from it.
- The CLI's unknown-kind message prints the raw `kind`. This belongs to the CLI-only PR.

**Mutation check:** all 6 mutants killed.

### 2026-12-14 — integration review round 4 (implementation agent)

Three findings from the lead's review, each fixed as a class.

1. **Keyboard reach of the "+" (UC-14).** Invariant: the keyboard can start a thread on every
   line that has a "+", through one tab stop. The gutter is now a roving tabindex: one "+" is
   tabbable (the one focused last while its line shows, else the current change's first, else the
   diff's first). ↑/↓ move to the previous/next line's "+" in the same column (split: the same
   side; unified: one column), Home/End to the first/last; a line the virtual body has not rendered
   is scrolled to and focused once it renders, the way change navigation lands. Change navigation
   takes the stop with it. The resting stop is focusable but clipped until it has focus, so no
   "+" is painted over a line nobody pointed at. Touch is unchanged.
2. **Gerrit `write` comment ids.** Invariant: every comment `write` emits has an id no other
   comment in the file has, and its `in_reply_to` names its parent's written id. A message id
   another thread in the file already uses is written as `<id>-<n>` (the first `n` no message
   uses); `dropped` lists `messages.id` for that thread, and `id` when its root was renamed. The
   other writers were checked: GitHub, GitLab, Gitea and both Bitbuckets number comments through
   `hostNumbers` (file-unique already); Azure DevOps comment ids are per thread on the host;
   SARIF and rdjson only read.
3. **Accept re-anchors.** The demo's `accept()`, both copy-paste snippets that handle
   `(suggestionAccept)`, the review story and the output's JSDoc now set the new text and then
   `anchorThreads(threads, { newText: event.text })`. The e2e harness and the review fixture only
   record the event.

**Tests:** the T-12/UC-14 browser test is new (split, unified and a virtualized body, real key
events); the Gerrit write test gained a three-thread input sharing message ids, read back and
passed through `checkReviewFormat`. **Mutation:** 13 mutants, all killed (two survivors on the
first pass led to stronger inputs: a split diff whose last line has no old "+", and a renamed
thread whose id was its root's). The demo and story changes have no test leg.

**Review (`/code-review high`), round 1:** 3 important issues, 2 nits, 1 pre-existing.
- Fixed: in split the new side's "+" was out of keyboard reach (the stop starts on the old side and
  ↑/↓ keep the column). ←/→ now cross to the other side of the line, the way it is on screen
  (right to left, the old side is on the right).
- Fixed: a virtual body scrolled away from the stop left the gutter with no tab stop. The stop
  is now kept only while its line is rendered; otherwise it is the first "+" on screen.
- Fixed (nit): Safari focuses no pressed button, so the stop now follows the press (pointerup),
  not focus. Only a pointer reaches a "+" that is not the stop: the others are hidden, from
  assistive technology too.
- Documented, not changed: after Accept the accepted thread reads as outdated, since the text it
  was written against is gone (UC-11, as on a host). The `suggestionAccept` JSDoc says so.
- Left: a message id repeated inside one thread is written twice by Gerrit (ids are unique per
  thread in the model; `hostNumbers` assumes the same), and a `replyTo` naming another thread's
  message is written as is (pre-existing).
- Mutation: 5 more mutants (17 in all), all killed.

**Review round 2:** 7 findings, all checked against the code; 6 fixed, 1 documented.
- Fixed: the "+" carried its own `data-side`, which the copy bar's column test (`columnAt`)
  counted as part of the old column: in a right-to-left split without line numbers, a hidden
  "+" (no box) stretched the old column over the whole row. The side is now read from the "+"'s
  cell. T-F6's bar press gained that input class.
- Fixed: the virtual fallback could still pick a "+" past the rendered window. The stop is now
  the first "+" from the screen's top to the window's end, else one rendered above.
- Fixed: a tap leaves its row hovered on a touch screen, which painted the stop "+" there at full
  size. It stays clipped until it has focus. The touch test now taps with a real pointer.
- Fixed: the stop's scans no longer slice or search the whole diff on every scroll (an id→index
  map and the current change's line are computed once per change of lines).
- Fixed: the review snippet's `accept` marks the suggestion accepted, as the live demo does.
- Fixed: the gutter test is four tests, one per behaviour.
- Documented: Gerrit comment ids are unique across a change, not per file. `write` sees one file,
  so an app merging several files into one review must give messages ids unique across them.
- Mutation: 5 more mutants (22 in all), all killed.

**Review round 3:** 1 important issue, 3 nits, 1 pre-existing.
- Fixed: a "+" reached with Tab was not held. In a virtual body a scroll then moved the fallback
  stop off the focused "+", which lost its tab stop and was hidden while it still had focus.
  Focus holds the stop again, and so does a press (Safari focuses no pressed button). The
  virtual test scrolls under a focused stop; the pointer test presses without focus.
- Fixed (nit): the `suggestionAccept` JSDoc wrapping.
- ⚠️ Left (nit): Alt+↓ past the last change takes the stop back to the change's first "+". It
  also focuses the change row again, so the stop follows where focus went.
- ⚠️ Left for the owner (nit): screen readers in browse mode keep ↑/↓ for their own cursor, so
  the roving keys work in focus mode only, and nothing tells a screen reader user they exist.
  The brief said to announce nothing beyond the button's name. A hint (`aria-keyshortcuts` or a
  description) is the owner's call.
- ⚠️ Left (pre-existing): Gerrit writes a message id repeated inside one thread twice, and a
  `replyTo` naming another thread's message as is.
- Mutation: 23 mutants in all, all killed. This was the third and last review round; its fixes
  have had no review of their own.

### 2026-12-17 — integration review round 5 (lead)

Merged master and the CLI import-only PR (#474) first; the CLI files take #474's reviewed
version (the integration carried an older copy of the same fix). The review found:

1. **Gerrit and Azure DevOps `write` lost data unlisted.** Invariant: `dropped` lists exactly the
   fields `read(write(threads))` does not give back. Both formats predicted their drops; neither
   host stores the anchored code (`read` takes it from `ctx` again), so a thread written against
   older code came back with today's text, and one past the end of the file came back as nothing,
   neither listed. Both now measure with `roundTripDrops(threads, read(data, ctx).threads)`, as
   GitHub, GitLab, Gitea and both Bitbuckets already did; the prediction code is gone.
2. **Publish order** (repeat): the converter addons need the CLI that reads `attach.kind`. #474
   carries it and must be merged and published before this branch merges.
3. Nits fixed: the thread quote splits `anchor.text` on any line break, as the rest of the model
   does; the renderer-loader JSDoc says when a failed loader is retried; `hostNumbers` takes the
   maximum with a reduce, not a spread that overflows on a bulk export.

**Tests:** the Gerrit and Azure write tests gained a stale-text thread and a past-the-end thread
(both failed before the fix); one unit test for `selectedText` covers LF, CRLF and CR anchors.
**Mutation:** 7 mutants, all killed.

### 2026-12-17 — integration review round 6 (lead)

1. **Selecting code threw on engines without the Popover API** (Safari 16, Firefox before 125).
   Invariant: promoting the selection's button to the top layer never throws. The effect asked
   for `:popover-open` before checking for `showPopover`; it now checks the API first.
2. **Publish order** (repeat): carried by #474.
3. Nits fixed as classes: a body that leaves a code fence open (a truncated or streamed message)
   no longer swallows the suggestion block written after it: `withBlock` closes the fence first,
   for `writeMarkdown` and Azure's comment text. Copilot's severity is a `Map`, so a level named
   `constructor` is no severity. Azure's thread ids take their maximum with a reduce, like
   `hostNumbers`. SARIF's own keyed lookups were checked too: an inherited member there carries
   no `uri` or `text`, so they already read as missing; left unchanged.

**Tests:** the T-10 browser test gained an engine without the Popover API; the markdown write
test gained an unclosed and a closed fence; Azure's write test an unclosed fence; GitHub's read
test a `constructor` severity. Each failed before its fix. **Mutation:** 7 mutants, all killed.

### 2026-12-17 — integration review round 7 (lead)

No new important finding; the one important item is the publish order again (#474).
Two nits fixed because each was a real failure:

1. **Server rendering asked for focus.** Invariant: no effect reads the global `document` on the
   server. `keepComposerFocus` was the one effect that did, once an app opened a thread while
   rendering; it now returns on the server like `keepLayoutFocus`. Every other read is in an event
   handler or an `afterNextRender`, which the server never runs.
2. **SARIF: a fix with no changes was skipped as "fix changes another file".** It now gets its
   own reason, "fix has no changes".

Left, minor: `apply`'s import-only message prints the manifest's import symbol without
`printable()` escaping. That is CLI code in #474 (already reviewed and gated), and the text comes
from this repo's own manifest; it goes into the CLI follow-up.

**Tests:** the server-rendering test opens a thread and moves it while its composer shows; the
SARIF skip test gained an empty fix. **Mutation:** 3 mutants, all killed (the first server test
survived its mutant: the effect asks for focus only once the composer exists, so it now moves
the thread while the composer shows).

### 2026-12-17 — Sonar gate and integration review round 9 (lead)

**Sonar gate** on 69be7fc2: 18 new issues. Eight fixed (optional chains, a `Set`, `.at(-1)`,
`Math.min`, a regex for a string's tail); the ten `MouseEventWithoutKeyboardEquivalentCheck` on
`<ui-button (click)>` in the message and thread templates join the documented `uibtn`
exclusions (a native `<button>` underneath). Re-run on 2273f736: quality gate OK, 0 new issues.

**Review round 9** (on 2273f736):
1. **Mentions written inside an open fence** (important; round 6's class, missed there).
   Invariant: anything written after a body starts outside any fence the body left open.
   `withMentions` now appends its line through `withBlock`, as the suggestion block does.
2. **Publish order** (repeat; #474).
3. **A reader threw on malformed input** (nit, fixed as a class). Invariant: `read` answers any
   input, never throws (the `DiffReviewRead` contract). `checkReviewFormat` now holds every format
   to it: other JSON types at the top, and copies of each sample with a `null` in each of its
   lists. It found GitHub (null GraphQL thread or node), Azure DevOps (null comment), SARIF (null
   rule, fix, change or replacement), rdjson (null suggestion), and GitLab, Gitea/Forgejo and both
   Bitbuckets (a non-list at the top, now `notAList`). All fixed; the spec's example app format
   (`acme-review`) shows the guard an app's own reader needs.

**Tests:** the checker's table gained two broken readers (one throwing on a non-list, one on a
null comment); the markdown write test gained a mention after an unclosed fence. Every format's
existing contract test now runs the malformed probe. **Mutation:** 12 mutants, all killed.

### 2026-12-17 — Review round 10 (lead)

**Sonar gate** on 9c7704c4: quality gate OK, 0 new issues.

**Review round 10** (on 9c7704c4):
1. **GitHub read had no shape guard** (important). Invariant: every reader answers any input
   (round 9's class), and input that is not the format is named, never read as empty. The REST
   comment list on its own read as an empty review, and `{ comments: {} }` threw. GitHub now
   names anything that is not a `{ comments, threads }` object, both of them lists when present.
2. **Entries that are not objects were dropped without a reason** (nit, fixed as a class).
   Invariant: every entry of a host list is read or skipped with a reason. The shared
   `objectsOf(list, what, skipped)` filters host lists for GitHub, GitLab, Gitea/Forgejo, both
   Bitbuckets and Azure DevOps; SARIF results, rdjson diagnostics and Gerrit comments skip theirs
   as `not a result`, `not a diagnostic`, `not a comment`. The local `isObject` guard became the
   exported one these share.
3. **Gerrit `message` is optional** in its `CommentInfo` (nit): it reads as an empty body, not
   `undefined`.
4. **Publish order** (repeat; #474).

**Tests:** each format's contract test gained a null entry, asserted as a named skip; GitHub's
gained the REST list, a non-list `comments` and a non-list `threads`; Gerrit's gained a comment
without a message. **Mutation:** 14 mutants, all killed.

### 2026-12-17 — Review round 11 (lead)

**Sonar gate** on 08b36fc4: quality gate OK, 0 new issues.

**Review round 11** (on 08b36fc4):
1. **Readers still threw on malformed nested data** (important, two findings, one class: round 9's
   invariant, that `read` answers any input, held only for the cases the probe tried). The probe
   added a `null` only at the end of each list, so a Gerrit sample whose first fix had already
   been read never tried a null fix first; and it never put a non-list where a list belongs. The
   probe now breaks each sample in one place at any depth: a `null` first or last in a list, an
   object for a list, text for an object. It found 17 sites in seven formats (Gerrit fixes,
   replacements and account tags; GitHub GraphQL nodes; GitLab suggestions; Azure DevOps
   comments; Bitbucket DC replies; rdjson suggestions; SARIF rules, results, fixes, changes and
   suppressions). Rule: a list field holding anything but a list reads as absent, like `null`
   (shared `listOf`); a list entry that is not an object is skipped as `not <what>` (`objectsOf`),
   except a suppression, which says nothing and so suppresses nothing.
2. **Non-object entries skipped with the wrong reason** (nit): an Azure comment `42` read as
   'comment has no author', a Bitbucket DC null reply likewise, a SARIF null fix as 'fix has no
   changes', a GitLab null note as 'has no id'. Each now reads 'not a comment' / 'not a fix' /
   'a note of the discussion is not a note'.
3. **A skipped SARIF result or rdjson diagnostic was still read** (nit): both now return after the
   skip.
4. **Publish order** (repeat; #474).

**Tests:** the checker table gained a read that throws on a null first and one that throws on an
object for a list; the Azure and Bitbucket DC contract tests gained a non-object nested entry;
GitLab's null note expects the new reason. **Mutation:** 21 mutants, all killed (two reason
mutants survived the first run; the Azure and Bitbucket DC lines above kill them).

### 2026-12-17 — Review round 12 (lead)

**Sonar gate** on 955eae3f: quality gate OK, 0 new issues.

**Review round 12** (on 955eae3f):
1. **GitHub threw on `threads: null`** (important) and **every host reader threw on a number where
   text belongs** (important): round 11's class again, because the probe still sampled only some
   wrong types. The probe now sets every value, at any depth, to `null` and to a value of
   another JSON type (a number for text, text for a number or an object, an object for a list),
   besides a `null` first or last in each list. It found 20 sites: every markdown body (GitHub,
   GitLab, Gitea/Forgejo, both Bitbuckets, Azure DevOps), GitHub's `diff_hunk` and `threads`,
   Azure DevOps' `filePath`, rdjson suggestion text, SARIF message text and markdown and
   artifact `uri`, and the spec's own example app reader. Rule, alongside round 11's `listOf`: a
   text field holding anything but text reads as empty (shared `textOf`). The example reader
   skips a comment without a user and reads its body through `textOf`, the guards an app's own
   reader needs.
2. **Posting trimmed the first line's indent** (nit): an indented suggestion fence posted with its
   opening fence at 0 and its lines still indented, so the suggestion gained the indent. The
   posted body is now what the reader wrote without blank lines or trailing space at either end
   (`postedBody`, shared by posting, editing and the "edit unchanged" check). The first line
   keeps its indent.
3. **Publish order** (repeat; #474).

**Tests:** the checker table gained a reader that throws on a null field and one that throws on
a number for text; the reply test posts a leading blank line and an indent; the custom-template
test expects the indent kept. **Mutation:** 22 mutants, all killed (one equivalent mutant
rewritten; the two probe mutants needed the new checker cases).

### 2026-12-17 — Review round 13 (lead)

**Sonar gate** on a39579d9: quality gate OK, 0 new issues.

**Review round 13** (on a39579d9):
1. **The probe checked only that `read` answered, never what it answered** (important). Readers
   built threads from fields of the wrong kind (an author name that is a number, a `createdAt`
   of `null`) and handed them on; the viewer then threw while rendering them (`initialsOf`).
   Invariant: whatever the host sent, a read is as valid as any read, since the viewer renders
   it. The probe now runs the checker's own thread checks on every broken copy's read, and every
   format's `read` ends in the shared `validRead`: a thread the viewer could not render, or one
   repeating an earlier id, moves to `skipped` with what is wrong with it. 123 distinct problems
   in all ten formats (the spec's example formats included) are now skipped with a reason. An
   app's own format gets the same guard by ending its `read` there (`DiffReviewFormat` says so).
   After a write, the checker now names why the re-read skipped what was written.
2. **Gerrit's `message` was not read through `textOf`** (important, round 12's class): a number
   message now reads as an empty body instead of skipping the thread.
3. **Publish order** (repeat; #474).
4. **`diff-review-format.ts` in the base `libFiles`** (nit, known): kept, as spec 0.5 decided.

**Tests:** the checker table gained a read that answers malformed input with threads the viewer
cannot render; the after-write tests expect the re-read's skip reasons; the Gerrit test gained a
number message. The test's identity format reads through `validRead`; a lax copy of it keeps
feeding broken threads to the checker's own thread checks. **Mutation:** 17 mutants, all killed
(the probe-output and Gerrit mutants needed the two new lines above).

### 2026-12-17 — Review round 14 (lead)

**Sonar gate** on a927ac84: quality gate OK, 0 new issues.

**Review round 14** (on a927ac84):
1. **GitLab threw on `notes` given as an object with a `0` key** (important, the malformed-input
   class): `isOnPath` read `notes?.[0]` and let it through to `notes.some`. The probe's object
   for a list was `{}`, which has no `[0]`; it is now an object holding the list's entries by
   index, so `list[0]` reads and `list.some` throws. GitLab reads `notes` through `listOf` where
   every discussion first passes (`isOnPath`); no other reader failed the stronger probe.
2. **Find bar: Safari's composition-ending Enter also moved to the next match** (important). The
   composer had the guard; the find bar checked `isComposing` alone. Invariant: a key that ends
   an IME composition is the IME's in every field the viewer acts on keys in (the composer and
   the find bar; the host's keys are chords no IME ends). Both now use the shared `ImeKeys`.
3. **A precomputed diff's `collapsed` placeholder row took threads** (important). Invariant: a
   thread anchors only on code; a placeholder stands for lines it does not show. Its cells show
   no "+" (`cellCommentAt`), and `anchorOf` never takes its text, so a selection across it
   anchors nothing.
4. **One malformed reply skips its whole thread** (nit, left): only host data the viewer could
   not render; the thread is listed in `skipped` with the reason. Dropping just the message and
   re-pointing replies is a later refinement.
5. **SARIF/rdjson rule links are not escaped** (nit, known, left).
6. **Publish order** (repeat; #474).

**Tests:** the checker table gained a reader that takes an object with a first entry for a list;
the find test sends Safari's order (`compositionend`, then Enter); the placeholder test shows no
"+" on the placeholder and one on a code row; the anchors test refuses the placeholder's text.
**Mutation:** 11 mutants, all killed (GitLab's two redundant guards became one; the probe mutant
needed the new checker case).

### 2026-12-17 — Review rounds 15 and 16, e2e (lead)

**Round 15** (on 20289fb1, Sonar OK, 0 new issues): only nits and the publish order (#474).
Left: the CLI's `ignored` may list `scan` (the #474 follow-up); rdjson reads `null` as malformed
as SARIF, Gerrit and Azure DevOps do; drafts of virtualized threads are not pruned when a thread
leaves `[threads]`.

**e2e, full suite** (impact: all): 215 of 221. Five specs failed on a cold first batch (`ng serve`
not ready) or a page that never rendered (field-mapper), and passed on rerun. The sixth was this
branch's: the `diff-viewer/github` harness did not compile under strict templates (Angular's
template check does not short-circuit `written?.data.comments` past the optional link), and its
spec looked for the agent badge, which only overlays an agent's photo, so it could not pass. The
count now renders inside `@if (written)`, and the spec asserts the bot's avatar is an agent's;
a bot of type `User` fails it.

**Round 16** (on 52393f53, Sonar OK, 0 new issues):
1. **Editing dropped the people a message mentioned** (fixed). `DiffMessage.mentions` lists every
   author mentioned, but an edit's `mentions`, which replaces them, listed only agents. Rule: an
   edit lists the agents its body names and keeps the people the message mentioned whose id the
   body still holds (every host's mention syntax holds the id).
2. **Gerrit read an inherited member for a path named like one** (`constructor`; fixed with
   `Object.hasOwn`). SARIF's `messageStrings` and `originalUriBaseIds` lookups read the same as a
   missing key there, so they are unobservable (as round 6 found).
3. **Publish order** (repeat; #474).

**Mutation:** 3 mutants, all killed.

**Round 17** (on 15b0b6b7):
1. **Round 16's people rule matched ids as substrings** (reverted). `body.includes(id)` kept `ann`
   for a body naming `@joanna`, missed a case change, and kept an id inside a code span. People
   are named in their host's syntax, which the viewer does not read, so an edit's `mentions`
   lists the agents its body names again, and `DiffMessageEditEvent.mentions` documents that an
   app keeping people in `mentions` re-reads them from the new body with its format's
   `parseMentions`. The Gerrit own-key fix stays.
2. **Publish order** (repeat; #474).

**Round 18** (on c0615a74, Sonar OK, 0 new issues):
1. **Copy original / modified copied a server's placeholder label** (fixed). Given a precomputed
   `diff`, the side text joined every row's line, and a `collapsed` placeholder's line is its
   label. Rule: a placeholder holds no line of the file, so it adds nothing to a copy, as it adds
   nothing to find, anchors, the comment button or the patch. The header copy test now sends its
   diff with five unchanged lines folded into a placeholder.
2. **The CLI README said the import-only paragraph twice** (merge leftover; merged into one).
3. **Publish order** (repeat; #474).

**Mutation:** dropping the placeholder skip fails the copy test.

**Round 19** (on b8bd02b9, Sonar OK, 0 new issues):
1. **A thread whose own lines changed could jump onto a copy that was already elsewhere**
   (fixed). After Accept, `anchorThreads(threads, { newText })` found the thread's old lines
   once elsewhere (a second class with the same `total`, a second `return null;`) and moved it
   there, though the output's JSDoc says the accepted thread reads as outdated. Rule: one copy
   elsewhere shows the lines moved only if the text before held them once. `anchorThread` and
   `anchorThreads` take the text before as an optional last argument; the Accept recipe (JSDoc,
   demo, snippet, story) passes it. Without it the rule is as before: a server's threads loaded
   against a new revision have no text before to ask.
2. **The demo's and story's edit handlers dropped the event's `mentions`** (fixed; nit).
3. **Publish order** (repeat; #474).

**Mutation:** 3 mutants (ignore the text before, drop it in `anchorThreads`, "held at least
once"), all killed.

**Round 20** (on b08f6e87, Sonar OK, 0 new issues):
1. **Round 19's count of copies before was the wrong rule** (regression, fixed). A thread whose
   lines only moved was marked outdated when the patch removed the other copy, since the text
   before held its text twice. Rule, as a host does it: given the text before, a thread follows
   its own lines through an exact diff of the two texts. Lines the diff keeps move with it (all
   of them, in order); lines it rewrote leave it outdated unless the change wrote them anew at
   exactly one place (a moved block). A copy that was already there is never its lines. A
   thread the text before does not hold where it points is anchored by its text alone.
2. **The selection's Comment over a collapsed placeholder opened nothing** and cleared the
   selection (fixed). Rule: Comment is offered only for a range a thread can start on
   (`anchorOf` holds it), the same test `startThread` makes.
3. **A keydown with no `key` (autofill) threw in the find shortcut** (fixed; nit).
4. **Ctrl+F in a comment field is the browser's** (doc narrowed; nit). **Accept's JSDoc** now
   says the accepted thread reads as outdated when the patch rewrote its lines (nit).
5. **The demo's edit handler keeps only the agents the event lists** (left; nit): its threads
   mention no people, and `DiffMessageEditEvent.mentions` says how an app keeps them.
6. **Publish order** (repeat; #474).

**Mutation:** 7 mutants (ignore the text before, drop the holds-before guard, never follow kept
lines, follow any copy, never follow a moved block, check only the first kept line, offer Comment
over a placeholder), all killed; the first-line one survived until the test's patch kept the
thread's first line.

**Round 21** (on 4a467644, Sonar OK, 0 new issues):
1. **Gerrit skipped only the first comment of a thread it could not place** (fixed); its replies
   vanished from both lists. Rule, as every other host reads it: a thread's replies go to
   `skipped` with its first comment. The fixture's past-the-end comment gained a reply.
2. **A diff past its cost cap made unchanged threads outdated** (fixed). Its middle is one block
   replacement, so it keeps none of the lines there, and a thread on a repeated line (`}`) was
   marked outdated where its text still stood. A degraded diff says nothing of where lines went,
   so the thread is anchored by its text alone. The test reformats every other line of 3,000.
3. **`anchorThread` with `before` diffs on every call** (documented; nit): `anchorThreads` diffs
   once per side.
4. **The demo's edit handler dropped mentioned people** (fixed; nit, second time): it reads them
   from the new body with `parseMentions(body, GITHUB_MENTION)`.
5. **Drafts of a removed thread are not pruned** (left; nit, as before).
6. **Publish order** (repeat; #474).

**Mutation:** 2 mutants (trust a degraded diff, skip only Gerrit's first comment), both killed;
the degraded one survived until the test's edits were dense enough to reach the cap.

**Round 22** (on ced34261, Sonar OK, 0 new issues): only nits and the publish order (#474).
Pushing then failed two pre-push gates the local loop had not run: the i18n check flagged the
patch's default `a`/`b` file names (git's path prefixes, allowlisted with that reason), and the
Storybook build, whose tsconfig has no `DOM.Iterable`, could not iterate a `NodeList` in
`elementsBy`. A consumer's tsconfig may lack the lib too, so the loop uses `Array.from`, as the
rest of the library does (the branch had no other such loop).

**Round 23** (on dbbddf54):
1. **A later suggestion cut off left the earlier one acting** (fixed). Rule: a suggestion fence
   left open revises the earlier ones into something unknown, so none acts; the "finds no
   suggestion" table gained a closed suggestion followed by an open one.
2. **Closing a fence a body leaves open added a blank code line** when the body ended at a
   line's end (fixed). The cut-body write test now cuts after a line break.
3. **`ignored` can list `scan`** (left; nit, #474 follow-up as before).
4. **Publish order** (repeat; #474).

**Mutation:** 2 mutants (ignore the open revision, always break before the close), both killed.

**Round 24** (on 862b05c0), and the push's Storybook a11y gate:
1. **Two code boxes scrolled without a tab stop** (axe `scrollable-region-focusable` on the
   rail story; fixed). The suggestion preview and an outdated thread's "written on" code scrolled
   sideways, which a keyboard cannot reach. Rule: code inside a thread wraps (`pre-wrap`,
   `overflow-wrap: anywhere`; a wrapped suggestion line hangs after its +/− mark), so nothing
   in it scrolls. The 320 px phone test let it through twice: it counted any scroller as
   reachable, and it stopped at a box that only clips, never seeing the scroller inside the
   suggestion's `figure`. It now counts a scroller only if it can take focus, stops only at
   scrollers, and its discount suggestion is a long line.
2. **The viewer read an indented line in a list as code** (fixed), so it missed an agent mention
   that `parseMentions` reads. Rule, as CommonMark and `parseMentions` read it: after a blank
   line inside a list an indented line continues the item; outside a list it is code.
3. **Closing a cut-off `suggestion` fence on write makes it a suggestion** (left; nit): only a
   body streamed or cut inside a suggestion fence, written to a host with a mention added.
4. **GitLab drops a discussion whose `notes` is not a list without a reason** (left; nit, as in
   round 14: it reads as "not this file").
5. **Two threads with the same id overlap** (left; nit): `[threads]` is the app's, and host
   reads already skip repeated ids.
6. **Publish order** (repeat; #474).

**Mutation:** 4 mutants (the list ignored for code, a list that never ends, either code box not
wrapping), all killed. The Storybook a11y run of the diff-viewer stories passes (16).

**Round 25** (on 88e1a106; the branch is pushed):
1. **The viewer's mention reader kept a quote open past a fence, a list item or a heading**
   (fixed), so an `@agent` after them was not asked; and it started indented code only after a
   blank line, so code after a closed fence or a heading counted its `@name`. Rule, by
   CommonMark's block structure: a quote runs on lazily over paragraph text only, so a fence, a
   list item, a heading or a thematic break ends it; indented code cannot interrupt a paragraph,
   and starts after any other block. The walk tracks whether paragraph text came last.
2. **`printable()` on the import line** (left; nit, the #474 follow-up).
3. **Drafts keyed by thread id outlive their file** (left; nit, as before).
4. **An outdated GitHub comment without a `diff_hunk` shows today's lines as "written on"**
   (left; nit): GitHub sends the hunk with every review comment.
5. **Publish order** (repeat; #474).

**Mutation:** 5 mutants (a fence, a list item or a heading keeping the quote, code only after a
blank, a heading read as paragraph text), all killed.

**Round 26** (on 37aacd9c, Sonar OK, 0 new issues):
1. **The viewer and the host formats read mentions with two different block walkers** (fixed).
   `parseMentions` counted a quoted `@name` and read an indented line after a heading as prose,
   so whether an agent joined a thread depended on where its message came from. Rule: one
   reader of what a message says. The viewer's CommonMark walker moved to `lib/diff-review.ts`
   as `proseOf` (code, quotes and code spans blanked at the same offsets); `parseMentions` and
   the viewer's mentions both read from it, and the format's own walker is gone.
2. **GitLab dropped a discussion with malformed notes as another file's** (fixed; nit, raised
   three times): one whose notes are not a list or whose first note is not an object is read,
   and so skipped with its reason.
3. **`printable()` on the import line** (left; nit, the #474 follow-up).
4. **Publish order** (repeat; #474).

**Mutation:** 2 mutants (GitLab treats malformed notes as elsewhere, `parseMentions` reads the
raw markdown), both killed; the walker's own rules are the round-25 mutants.

**Round 27** (on e505e402, Sonar OK, 0 new issues):
1. **The shared reader followed lists and quotes by line patterns, not as containers** (fixed).
   A fence indented to a list item's content (a nested bullet's code) was read as prose, and a
   code span paired across a list item or a heading. Rule: read lines as CommonMark's block
   parser does. `proseOf` is now a `ProseReader`: each line continues the open quotes and list
   items (a quote by its marker, an item by its content's indent, a blank line too), or
   continues paragraph text lazily, then opens new ones, and the rest is a leaf block's line
   (indented code, a fence, a setext underline, a heading or break, or paragraph text). Code
   spans are blanked within one paragraph's lines, their line breaks kept, so every offset
   stays. Linear in the body: a 10,000-line quote with lazy lines reads in a few milliseconds.
2. **Host readers dropped quoted mentions** (fixed). Round 26 made `parseMentions` blank quotes as
   the viewer does, but GitHub and GitLab notify whoever a quote names, and `withMentions`
   then wrote a quoted mention again. Rule: a host reads what the host notifies.
   `proseOf(body, { quotes: true })` reads a quote by the same rules (code inside it is still
   code); `parseMentions` uses it. The viewer still does not ask an agent that a reply only quotes.
3. **A setext `===` underline did not end paragraph text** (fixed; nit, by the rewrite).
4. **The story's edit handler kept agents only** (fixed; nit, raised again): it merges the
   people the body names in GitHub's syntax, as the demo does.
5. **Publish order** (repeat; #474).

**Mutation:** 12 mutants (no lazy lines, items never open, any ordinal interrupting a paragraph,
a blank line ending an item, content past five spaces read as text, no setext underline, spans
crossing paragraphs, an indented paragraph line read as code, quotes always kept, the formats
blanking quotes, a quoted fence not read, a span dropping its line breaks), all killed.

**Round 28** (on 873fcf02, Sonar OK, 0 new issues):
1. **Nested markers overflowed the stack** (fixed): opening containers recursed once per marker,
   so a comment of a few thousand `>` made every format's `read` throw. Rule: reading is
   iterative; containers open in a loop. 20,000 nested items read in milliseconds.
2. **Host readers put a quoted agent into `mentions`, so it joined the thread** (fixed; this
   reverses round 27's item 2). Rule: `mentions` holds whom a message calls, and a quote only
   repeats whom another message called; so `parseMentions` skips quotes as the viewer does, and
   `proseOf` has no option. `withMentions` therefore writes an id the body only quotes, since
   not every host notifies inside a quote: a repeated `@` costs nothing, a missed one costs the
   notification.
3. **An empty list item's content column was one short** (fixed): it is one column past the
   marker, not the line's end.
4. **Tabs were measured from each slice's start** (fixed): the reader carries the absolute
   column, and a tab partly inside a container indents the text after it by the rest.
5. **HTML comments and raw HTML blocks read as prose** (fixed; was there before the branch):
   CommonMark's HTML block kinds 1 and 2 (`<pre>`, `<script>`, `<style>`, `<textarea>`,
   `<!--`) are blanked to their end, and an HTML comment inside paragraph text is blanked with
   the code spans.
6. **Publish order** (repeat; #474).

**Mutation:** 13 mutants (an empty item's content at the line's end, tabs as one column, no lazy
lines, any ordinal interrupting, a blank line ending an item, no setext underline, an indented
paragraph line as code, no HTML blocks, an HTML block never ending, no inline comments,
recursive opening, `withMentions` counting quotes, quotes kept), all killed. A tab taken
whole, or measured from the reached column, is equivalent: both reach the same multiple of 4.

**Round 29** (on e51d9bfe, Sonar OK, 0 new issues):
1. **Deep nesting read in quadratic time** (fixed): each nested marker tested the whole rest of
   the line for a thematic break, and blank lines walked every open container. Rule: at most
   100 quotes and list items nest (as markdown-it caps it); deeper markers are text. 64 KB of
   nested markers reads in tens of milliseconds.
2. **Text after an HTML block's end on the same line was blanked** (fixed): the block ends with
   its end (`-->`, `</pre>`), and the text after it renders, so it is read (its own inline
   comments and code spans blanked).
3. **A body left inside an open HTML block hid the mentions written after it** (fixed):
   `withBlock` closes an open HTML block (`-->`, `</pre>`) as it closes a fence, through the
   reader's `openBlockEnd`, which replaces the format's own fence walk. A block open inside a
   quote or list item needs no close: the blank line and unindented text end it.
4. **A backtick inside an HTML comment opened a code span** (fixed): inline code spans and
   comments are read in one left-to-right pass, the first to open holding.
5. **`<!-->` and `<!--->` did not end on their line** (fixed): the end is searched from the
   block's start, and the inline pattern takes both forms.
6. **An empty list item ran on over a blank line** (fixed; was there before the branch): an
   item may begin with one blank line only, so a blank line ends it while it is still empty.
7. **Publish order** (repeat; #474).

**Mutation:** 10 mutants (no nesting cap, the end line blanked whole, the end searched after
the opening, spans before comments, an empty item over a blank line, an open HTML block or
fence not closed on write, an empty item's content at the line's end, no lazy lines, an HTML
block never ending), all killed.

**Round 30** (on 905a5602):
1. **Text after an HTML block's end on a quoted line was not blanked** (fixed): a fence or HTML
   block line is blanked as quoted like any other line.
2. **Inline reading was quadratic** (fixed): every span or comment rescanned the rest of the
   paragraph. Rule: one pass. `InlineScan` lists the backtick runs once and resumes each search
   for a closing run or a `-->` where the last stopped; 1 MB of spans reads in about 50 ms.
3. **An HTML comment left open inside a list item or quote swallowed the appended mention**
   (fixed): an HTML block ends on the line that holds its end, so `closeOpenBlock` (which
   replaces `openBlockEnd`) writes ` -->` on the last line, inside any container, read without
   the trailing breaks, whose blank line would end a quote first. A fence still closes on a
   line of its own, at the top level only.
4. **A backslash-escaped backtick opened a code span** (fixed): `\`` and `\<` open nothing, as
   in CommonMark; inside a span a backslash escapes nothing.
5. **Text after an HTML block's end was read as markdown** (fixed; nit): it is raw HTML, so only
   its comments are blanked, not backtick spans.
6. **Past the nesting cap, markers read as text** (fixed; nit): what would nest deeper than 100
   renders nothing, as in markdown-it, so it is blanked.
7. **Publish order** (repeat; #474).

**Mutation:** 9 mutants (raw lines not quote-blanked, no escapes, the remainder read as markdown,
past the cap read as text, the cap off by one, a nested HTML block left open, trailing breaks
read, the HTML end on its own line, a closing run not passed on), all killed.

**Round 31** (on 7f74426d, Sonar OK, 0 new issues):
1. **Raw HTML left open still let the rest read as prose** (fixed). A comment its quote or list
   item ends first, or one opened after an HTML block's end on the same line, stays open in the
   page and hides all that follows. Rule: raw HTML left open hides the rest of the body, so the
   reader blanks it. A comment opened after a block's end runs on as an HTML block of its own,
   to its `-->`, so `closeOpenBlock` closes it on the last line when the body ends inside it.
2. **The nesting cap blanked only the line that went deeper, and claimed markdown-it's rule**
   (fixed): a body that would nest past 100 quotes and items is not read past that line, a
   bound of our own (no review comment nests so deep), and only a line that really opens a
   container (a `2.` continuing paragraph text does not) reaches it.
3. **An open fence was closed after the trailing breaks** (fixed; nit): it closes before them,
   which would add empty lines to its code.
4. **A kind-1 closer written on an unfinished tag (`<pre title="draft`)** (left; nit): a body
   that cuts a tag mid-attribute is malformed past any closer the writer could add.
5. **A mention appended after raw HTML a container left open is hidden in the page** (left;
   nit): no markdown written after it can close raw HTML that its container already ended; the
   reader no longer reads that tail as prose, so no agent is called on it.
6. **Publish order** (repeat; #474).

**Mutation:** 6 mutants (a dangling HTML block not hiding the rest, hidden lines read, a comment
after an end not carried on, the cap not hiding, a fence closed after the trailing breaks, an
open comment in raw HTML kept), 5 killed; hidden lines read again is equivalent (the line is
blanked after its containers are opened as well).

**Round 32** (on a19f1c01, Sonar OK, 0 new issues), and the reader's scope:
Rounds 27-31 each found new cases in how a page renders malformed raw HTML (a comment that its
quote ends first, a `<!--` inside a `<pre>`, a `<textarea>` after a block's end). A browser's
HTML parser has no end of such cases, and round 31's "raw HTML left open hides the rest" was
itself wrong per CommonMark (the lines after an HTML block's end are markdown, where `-->` is
escaped). **Decision:** the reader follows CommonMark, a spec with fixed answers, not a
browser. An HTML block (kinds 1 and 2) runs to its end condition; on its last line the rest is
raw HTML, whose comments are blanked to their end or the line's end; nothing carries past the
block. Malformed raw HTML that a browser lets run on may hide text read here as prose
(documented on `proseOf`).
1. **A comment opened after a block's end was carried over markdown lines** (fixed, by the
   scope): it runs to the line's end only.
2. **A `<pre>` its quote ended hid the rest** (fixed, by the scope: round 31's hiding is gone).
3. **A `<!--` inside a `<pre>`, or a `<textarea>` after a block's end** (left; nit, by the
   scope): browser parsing of malformed raw HTML.
4. **Open fences lost their trailing blank lines on close** (fixed; reverts round 31's item 3):
   the closer goes after the body as written, as before.
5. **Publish order** (repeat; #474).

**Mutation:** 2 mutants (an open comment in raw HTML kept as text, a fence closed after the
trimmed body), both killed; the nesting cap's mutants are round 31's.

**Round 33** (on 3f1aa2c5, Sonar OK, 0 new issues):
1. **Only HTML blocks of kinds 1 and 2 were read** (fixed): a ```` ``` ```` line inside a `<div>`
   opened a fence that hid the rest. Rule: all seven kinds, as CommonMark 4.6 starts and ends
   them. Kinds 3 to 5 (processing instruction, declaration, CDATA) render nothing and are
   blanked to their end; kinds 6 (a block tag such as `<div>` or `<details>`) and 7 (a lone
   tag, which cannot interrupt paragraph text) end at a blank line, and their lines are raw
   HTML, read as text with only their comments blanked.
2. **An `@` in a URL's path counted as a mention** (fixed): `https://x.com/@claude` summoned
   the agent. Rule: an `@` after `/` names no one, in every host syntax (`AT_USERNAME`,
   `GITHUB_MENTION`, `BITBUCKET_DC_MENTION`) and in the viewer.
3. **A cut-off suggestion fence closed on write becomes a suggestion** (left; nit, accepted in
   round 23).
4. **A suggestion fence inside an HTML comment is read as the suggestion** (left; nit): the
   suggestion reader finds its fence by lines, as the hosts' own suggestion parsers do; a bot
   hiding a suggestion example in a comment is the only case.
5. **Inline HTML tags and autolinks do not take precedence over code spans** (left; nit): a
   backtick inside a tag's attribute or an autolink is the only case.
6. **Publish order** (repeat; #474).

**Mutation:** 7 mutants (blank-ended blocks read as markdown, or blanked, no processing
instructions, the `/@` rule off in each of the three syntaxes and the viewer), all killed.

**Round 34** (on cb1409b4, Sonar OK, 0 new issues):
1. **Round 33's `/@` rule dropped `@alice/@bob`** (fixed; replaces round 33's item 2): the
   lookbehind is back as it was in every syntax and the viewer. Rule: a URL names no one. A
   `scheme://` URL that starts a word is blanked to its end, as code spans are, so
   `https://x.com/@claude` and `?q=@claude` summon no one and `@alice/@bob` names both.
2. **Round 33's kind 6 dropped a comment that spans lines inside `<details>`** (fixed): an
   unclosed `<!--` on a raw-HTML line is carried to the next one until `-->` or the block's
   blank line. Tags on those lines render nothing and are blanked too, so an `@` in an
   attribute (`<img alt="@claude">`) names no one.
3. **A lone tag on the line after a quote was read as the quote's lazy continuation**
   (fixed): any HTML block start, kind 7 included, ends lazy continuation, and kind 7 accepts
   a self-closing tag (`<br/>`).
4. **A mention appended after raw HTML that a container ended** (left; nit): only a container
   ending in raw HTML hits it, and the mention is still written.
5. **Publish order** (repeat; #474).

**Mutation:** 5 mutants (no URL blanking, comments not carried, tags kept, a lone tag lazy, no
self-closing lone tag), all killed. A URL inside a word is blanked too in one variant; that
guard only bounds the scan, so its mutant is equivalent and was dropped.

**Round 35, final review** (on a038b4df, Sonar OK, 0 new issues; the owner chose to finalize after
this round and fix only real bugs):
1. **Round 34's item 3 was wrong: a lone tag after quoted text is lazy** (fixed; reverts it):
   kind 7 cannot interrupt paragraph text, so cmark keeps it, and the line after it, in the
   quote. Only an HTML block that interrupts a paragraph ends lazy continuation; `<br/>`
   stays a lone tag.
2. **A comment left open in a `<details>` or `<div>` hid the appended mention** (fixed): the
   reader already knew the comment was open at the end, so the writer now closes it with
   ` -->`, as it does for a comment block.
3. **An `@` in an inline tag's attribute in prose counted** (fixed): inline open and closing
   tags (CommonMark 6.6) are blanked like comments, so `<img alt="@dana">` names no one,
   in raw HTML and in prose alike.
4. **A URL ran on into the next cell of a compact table row** (fixed; nit): a URL ends at `|`.

**Mutation:** 7 mutants (a lone tag ending a quote, an open raw-HTML comment left unclosed, no
inline tags, attribute values skipped, a URL through `|`, no single-quoted attribute, no
self-closing lone tag), all killed. The tag is read part by part with no backtracking, so
pathological tags (100 000 unclosed `<a x="`, 300 000 spaces in a tag) read in 136 ms.

**Round 36, review of the whole PR** (on 9c80bc7f, Sonar OK, 0 new issues):
1. **A suggestion on a selection was posted to whole-line hosts as is** (fixed): accepting it
   on the host replaced the anchored lines with the selection's text, losing the code around
   it. Rule: a host applies a suggestion to whole lines, so `suggestionsOnWholeLines` writes
   a selection's suggestion as those lines with its text in place of the selection
   (`selectionReplaced`, which the viewer's preview now shares), on GitHub, GitLab,
   Gitea/Forgejo, Bitbucket Cloud and Data Center. Azure DevOps keeps the selection, so a thread
   with a suggestion it posts (an open one) is written on whole lines too. Gerrit holds the
   selection in its fix ranges and is unchanged. The shared host fixture had a whole-lines
   suggestion on a selection, the very mismatch; it now replaces only the selection.
2. **The CLI registry marks addons `attach.kind: "import"` before a CLI that reads it is out**
   (repeat; publish order #474, then the CLI publish, then this PR).
3. **Real CSS inline in `styles:`** (fixed): the find bar and change actions have their
   `.css` files, as the trio convention asks.
4. **`ApplyCoreResult.ignored` did not name `scan`** (fixed, doc). The MCP tool takes no
   `scan` input, so its description stands.
5. **Gerrit's colliding ids start at `-2`** (fixed, doc): the doc now says so; the ids are
   unique and read back.

**Mutation:** 10 mutants (each of the six hosts writing the selection's text, the columns kept,
Azure widening a declined suggestion, no text kept before or after the selection), all killed.

**Round 37, review of the whole PR on dca09904** (Sonar OK, 0 new issues):
1. **Import-only addons in the registry before a CLI that reads them** (repeat; publish order).
2. **A new diff threw away a thread being started, typed text and all** (fixed): accepting a
   suggestion in another thread sets a new text, and the reader lost what they were typing. Rule:
   a thread being started moves with its lines as `anchorThread` moves the app's threads, keeps its
   text and focus, and is dropped only when its lines no longer read the same in one place (or the
   diff is precomputed, with no texts to follow). Its text starts empty when a thread is started
   with none open, and moves with it when another is started.
3. **A reply draft could reopen in another file's thread under a reused id** (fixed): a draft
   returns only to the thread it was typed in (its id and its first message), and drafts of
   threads the app removed are forgotten.
4. **A copy that copied nothing said nothing** (fixed): with no clipboard (a page on plain http)
   or a denied one, the live region announces "Could not copy" (`copyFailed`, all three locales).

**Mutation:** 8 mutants (the new thread dropped on any diff, a rewritten line kept, a fresh start
keeping old text, the moved composer losing focus, drafts never pruned, a draft returning to any
thread with its id, a missing or denied clipboard staying silent), all killed.

**Round 38, review of the whole PR on 6df04abe** (Sonar OK, 0 new issues):
1. **With a precomputed `[diff]`, a re-sent diff dropped the thread being started** (fixed; the
   class of round 37's item 2): there are no texts to follow lines through, so the thread now
   stays wherever its lines still read the same, and is dropped only when they read otherwise.
   The same check closes the texts case: a thread whose lines are not found in one place stays
   only if its line numbers still read the same.
2. **The base `diff-viewer` installed `diff-review-format.ts`, which no base file imports**
   (fixed; reverses an earlier accepted nit): every converter addon lists it, so it comes with the
   addon that needs it. Pruned by hand in both registries (sync-registry merges libFiles).
3. **A leftover doc comment above `URL_AT`** (fixed): merged into one.
4. **`fenceSuggestion`'s `offsets` meant "no offsets"** (fixed): renamed `plain`.

**Mutation:** 3 mutants (a precomputed diff re-anchored against no text, lines that read
otherwise kept, the thread dropped on any diff), all killed; round 37's `outdated` check became
redundant under the text check and was removed rather than kept as an equivalent mutant.

**Round 39, review of the whole PR on 96cbd7f3** (Sonar OK, 0 new issues):
1. **A suggestion written after a fence left open in a list item was lost on reading back**
   (fixed): the writer closed only top-level fences, while the suggestion reader, which knows no
   containers, saw the item's fence open and took the suggestion's closer for its end. Rule: a fence
   whose line starts with only spaces (up to three) opens for both readers, so the writer closes it
   at its opener's indent, which stays in the item for CommonMark. A fence opened after a quote or
   list marker on its own line is invisible to the suggestion reader and is still left to end with
   its container.
2. **An unknown severity from app JSON counted nowhere** (fixed): it counts as none.
3. **Boolean parameters that switch behaviour** (fixed; S2301 in CLAUDE.md): `rawHtml` takes the
   offset to read from, with `rawHtmlInComment` for a line a comment opens inside; `markKind` no
   longer takes `inside`.

**Mutation:** 5 mutants (an item's fence left open, the closer without its indent, a marker-line
fence closed too, a carried comment ignored, an unknown severity uncounted), all killed.

**Round 40, review of the whole PR on b8e6c089** (Sonar OK, 0 new issues):
1. **Round 39's fix closed only fences CommonMark still had open** (fixed by the class; reverts round
   39's writer change): a list item ended by text after it had closed its fence for CommonMark, not
   for the suggestion reader, which knows no containers. Rule: the suggestion reader and the prose
   reader see the same fences. The suggestion is now found among the fenced blocks outside any
   quote or list item as `ProseReader` reads them (`topLevelFences`), so a fence a list item leaves
   open ends with the item for both, and a fence inside an item is never the suggestion (a writer
   appends its block at the top level). The writer again closes only top-level fences.
2. **Round 38's fallback kept a thread being started on a copy of its line** (fixed): with texts,
   lines `anchorThread` finds rewritten or in more than one place drop it, as before; only a
   precomputed diff keeps it where its lines still read the same.
3. **An unknown severity was normalised only in the count** (fixed by the class): `knownSeverity`
   (lib) is the one rule, used by the count, the thread's badge and `data-mark`, the line mark (so
   an error thread on the same line keeps its colour) and the navigation announcement.
4. **`DiffMessageEditEvent.mentions` pointed at `parseMentions` the base no longer installs**
   (fixed, doc): it names `lib/diff-review-format.ts`, which every host converter addon installs.

**Mutation:** 7 mutants (fences in containers counted, a closed fence left open, an outdated new
thread kept, an unknown severity kept, the badge, thread mark and line mark on the raw severity),
all killed.

**Round 41, final review on fdac2568** (Sonar OK, 0 new issues):
1. **A suggestion on a selection could reach the host as a different change** (fixed): the
   selection's replacement is literal (a final line break adds a line; an empty result leaves an
   empty line), whole-line suggestion text is not (`splitLines` drops a final break, and empty
   text deletes the line). `suggestionsOnWholeLines` now writes the lines the replacement leaves
   in whole-line form (`suggestionText`), so every host writer applies what the viewer shows. Rule,
   tested at the lowest layer: a thread written on whole lines applies to the same text as the
   thread on its selection (plain, ending in a break, emptying the line).
2. **`let-author` in a `uiDiffAvatar` template was `any`** (fixed): the directive has the same
   `ngTemplateContextGuard` as the thread template's, and is listed in eslint's guard exception.
3. **Left as nits:** `afterEveryRender` re-measures a railed viewer after every app render (a cost on
   pages with many railed viewers, no wrong result); copying an empty side says "Copied" and puts ''
   on the clipboard.

**Mutation:** writing the literal replacement again: killed.

**Round 42, review on d682b1a5** (Sonar OK, 0 new issues):
1. **A viewer an app shows inside a thread was read as the outer viewer's own** (fixed by the
   class): an app's `uiDiffThread` template may hold a `ui-diff-viewer` (a thread's patch, say). Rule:
   every element the viewer looks up (a change, a row's "+", a thread, the new-thread composer, a
   find match, a gap's bar, the scroll region, the rail's rows and threads, the lines a selection
   copies or anchors) is its own, never a nested viewer's (`ownElements`, `ownElement`). Before,
   Next change could land on the nested viewer's change of the same number, and a drag starting
   in the thread copied and anchored the nested lines.
2. **Rejected:** "an absent SARIF `columnKind` defaults to code points". SARIF 2.1.0 §3.14.27 (read
   in errata01) gives no default: a producer that reports results on text files SHALL write it, so
   reading UTF-16 when it is absent stays the documented fallback.
3. **Left as a nit:** a scroll anywhere on the page while text is selected in the body re-runs the
   selection check over the rendered lines and the rows (a cost on very large diffs, no wrong result).

**Mutation:** change navigation, the copied lines and the selection anchor each read from the
whole subtree again: all 3 killed.

**Round 43, review on 96a7a2b9** (Sonar OK, 0 new issues; the commit before it gives the lazy
markdown renderer's first import 5 s, after the pre-push run timed it out twice under load):
1. **A Bitbucket Cloud reply returned without its own `inline` vanished** (fixed): the reader kept
   only comments whose own place was the file, so such a reply was in neither `threads` nor
   `skipped`. Rule, as in the GitHub, Gerrit and Bitbucket DC readers: a reply follows its thread's
   file (`placeOf` walks to the nearest placed comment it answers). The read fixture's nested
   reply now has no `inline`.
2. **`BITBUCKET_DC_MENTION` was not exported by its addon** (fixed): the Bitbucket DC barrel
   exports it, as the GitHub and Bitbucket Cloud barrels export theirs.
3. **Left as nits:** an inline (not railed) viewer still runs one `querySelector` per app render in
   `measureRail` before it finds no rail (same family as round 41's rail nit); `markdownRenderer`
   loads when there are threads, even when the filter hides them all (the doc says "when the
   first thread shows").

**Mutation:** keeping only comments placed on the file again: killed.

**Round 44, review on 2d84d350** (Sonar OK, 0 new issues):
1. **Azure DevOps and Gerrit wrote without both texts** (fixed by the class): they keep no anchored
   code, so their round-trip read could anchor nothing and listed every thread as dropped. Rule:
   every writer whose host keeps no code refuses a context without both texts (`requireTexts`), as
   GitLab, Gitea, Bitbucket Cloud and Bitbucket DC already did. Each write test asserts the throw.
2. **Not reproduced, left:** "a focus restore after a layout change scrolls a virtual body to the
   top when the focused thread is gone (`scrollToIndex(-1)`)". Switching to the rail while the
   focused thread far down a virtual body was removed left the body where it was (browser).
3. **Left as nits:** a Gerrit whole-line range whose last line is the file's empty last line ends at
   character 0 of the line after it (Gerrit's own whole-line form; whether Gerrit accepts a line past
   the end is unverified without a server).

**Mutation:** each writer without the check: both killed.

**Round 45, review on 70b3b00a:** nits only. It was given a list of settled points not to report, and
the CI result was not read: CodeQL had failed on that head.

**Round 46, review of the whole change on bd82b897** (the merge of master; no list of settled points):
1. **One key acted on two viewers** when an app shows a viewer in a thread template (fixed by the
   class). Rule: what a viewer reads around an event or a selection is its own. The outer viewer
   ignores the inner one's keys and focus (`isOwn`, `closestOwn`); the inner one no longer takes the
   outer one's thread, rail or list for its own (`closestIn`), which had also blocked copying as
   code, the "Comment" button on a selection and the touch "+" inside it.
2. **A GitLab discussion left on an older head read as current** (fixed): `gitlabReviewFormat({ headSha })`
   marks it outdated, so its suggestion cannot be accepted onto other lines. Without the option
   nothing says which head the texts are of, as with Gerrit's `patchSet`.
3. **Hostile or huge payloads froze or crashed the page** (fixed by the class): reply chains, deleted
   comments and inherited places are climbed once instead of once per reply, and Bitbucket Data
   Center's nesting is read and written with loops, not recursion.
4. **SARIF plain text was rendered as markdown** (fixed): `text` is escaped so it shows as written
   (code spans keep their look), and links to log locations become their text. `markdown` messages
   stay as they are. Checked against the real renderer with 1,500 generated messages: 0 differ,
   507 without the escaping. reviewdog posts rdjson messages as markdown, so those stay.
5. **A GitHub conversation whose first comment is gone vanished** (fixed): its replies are a thread of
   their own, the oldest first. A reply whose first comment is there but on another path is still skipped.
6. **Azure DevOps merged ids past 2^53** (fixed): they are numbered anew.

**CodeQL alert 27** (`js/bad-tag-filter` on the comment block's `-->`): a false positive. The pattern
finds CommonMark's end of a comment block, which `--!>` is not, and nothing relies on it to make HTML safe.

**Mutation:** 14 mutants, the old code of each fix among them: all killed.

**Round 47, second review of the whole change, on round 46's fixes** (no list of settled points):
1. **One malformed value could lose a whole review** (fixed by the class). JSON can hold an object whose
   `toString` is no function; a template, `Date.parse` or a sum throws on it, and all nine readers had
   such places. Rule: every `read` goes through `readHost`, which makes such objects printable, checks the
   threads (`validRead`), and skips the data whole, with the reason, should a reader throw all the same.
   `checkReviewFormat` now breaks every field of a sample this way, and reports a reader that gave up.
2. **A payload of tens of thousands of items froze or crashed the page** (fixed): the context's texts
   are split once per read, threads are matched to re-read ones by lookup, and no payload-sized
   list is spread into a call. A SARIF message whose arguments add over 100,000 characters is skipped.
3. **A package read as a mention** (fixed): `@angular-devkit/build` and `@claude-ai/sdk` name no one, in any
   host's syntax or in the viewer.
4. **A lone CR hid mentions** (fixed): it is a line break, so the fence before it closes.
5. **SARIF text could still make markdown** (fixed): `!` before a link, and brackets in a link's label.
   Rule links from SARIF and rdjson are only made for `http(s)` addresses.
6. **Left as a nit:** thousands of findings that each span a whole huge file copy its text per thread.

**Mutation:** 18 mutants. Five survived the first tests; four of those tests were fixed and kill them, and the
fifth (arguments still copied past the cap) changes only the memory used, not the result.

**Round 48, third review of the whole change, on 36fb19dd** (Sonar: 1 new issue, fixed):
1. **A half-written reply could move into another file's thread** (fixed by the class): an app that swaps
   the diff's file can give the thread in view another's id, as a linter's log numbers its findings
   per file. Rule: what the reader has open belongs to the conversation, not to the id; it is the same one
   while its first message (id and time) and either its code or its words stay (`sameConversation`).
2. **SARIF rules were looked up in the driver only** (fixed): CodeQL's rule packs are extensions
   (§3.52), and an index leading to a rule of another id is no longer taken. Rules are found by id
   through a map, not a scan per result.
3. **A rule id could end its code span and add markdown** (fixed): the span is longer than any run of
   backticks in the id, and holds no line break.
4. **A small log could copy the file, or one rule's text, until the memory was full** (fixed by the class):
   one read copies 50 million characters at most (`takeText`); what comes after is skipped, and said so.
   This closes round 47's nit.
5. **Writing to Gerrit took quadratic time** when every thread starts with the same id (fixed).
6. **Carrying the opened lines over took quadratic time** on a diff of thousands of changes (fixed; same
   result as before on 20,000 random diffs).
7. **Left:** rdjson messages stay markdown (round 46); the small sub-components keep inline templates,
   as 200 others in the library do.

**Mutation:** 18 mutants, two surviving the first tests, which were then extended: all killed.

**Round 49, fourth review of the whole change, on a4bfcd58** (Sonar OK, 0 new issues):
1. **Round 48's rule for a conversation was too strict** (fixed): a log without times is dated anew by each
   read, and a first message can be deleted, so a reply being typed was lost. `sameConversation` now
   compares a message both hold: on the same code its words or its time must stay, on changed code
   both and its line.
2. **Columns in one very long line, and one endless shared address, still froze the page** (fixed by the
   class): what a read walks to place a finding counts against `takeText` too, and a SARIF address
   over 8,192 characters is not read.
3. **Nits fixed:** a rule line after a message cut off inside a fence, false reasons for what a read
   left out, and colliding written ids next to 2^53 (`freeNumbers`).

**Mutation:** 10 mutants: all killed.

**Round 50, fifth review of the whole change, on 7583ddad:**
1. **A SARIF log could still grow a hundredfold** (fixed; the class swept): every text a log gives once and a
   read repeats, or that its own placeholders repeat, now counts against `takeText`: arguments, addresses
   put together from bases, rule and tool names, rule messages, and a level longer than any real one is
   not walked. rdjson's shared fields (source name, severity) are covered the same way.
2. **A reply could answer a message deleted while it was written** (fixed): what it answers is looked up in
   the thread by id, and when it is gone the reply is to the thread.
3. **Nits fixed:** a finding with one rejected suppression stays open; a file really named `a%20b` is found;
   many replies stamped before their parent are ordered in no quadratic time; Escape in a composer no
   longer closes a dialog around the viewer.
4. **Left:** the two marker directives sit in `sub/` (as `field-mapper`'s do), and round 48's two.

**Mutation:** 11 mutants: 9 killed, two change only the time taken.

**Round 51, sixth review of the whole change, on 18767891** (Sonar OK, 0 new issues). By the owner's rule, only
what a reader would meet in normal use was fixed:
1. **Editing a second message erased the text typed in the first** (fixed): each message's text is kept until
   it is saved or cancelled.
2. **A push that moved and changed the commented line dropped a reply being typed** (fixed by removing a
   condition from round 49's rule): the same message, words and time are one conversation wherever it moves.
3. **Types in rdjson messages vanished** (`Promise<void>` read as a tag; fixed): a `<` that would open a tag is
   escaped outside code; the rest stays markdown.
4. **Left:** a line-wise rdjson suggestion with a start line alone and a trailing break adds a blank line; a second
   failed copy in a row is not announced again; round 48's inline templates; a rule's same words under
   the same id in two files' logs take a reply along.

**Owner's phone check, on 05fd4ff3:** the agent badge cut its label off mid-character ("Opus 5"), since an ellipsis
cannot apply on the badge's own flex box, at a 160 px cap the row did not need (fixed): the badge takes the row's
width on a phone, and a label too long for that ends in an ellipsis. The 320 px test accepted `text-overflow` on a
flex box; it no longer does, and checks that the usual label shows whole.
The same check found that deleting a thread's only message left an empty card in the demo and the story (fixed there: the
app owns the threads, so it drops the thread with its last message, as GitHub does). There is no "Delete thread": the
reader deletes their own messages, and resolves a thread that holds other people's.
**A posted reply to one message looked like any other** (fixed; owner's decision: offer both layouts). The composer
said "Replying to Dana", and the posted message did not. `replyLayout` ties the two:
- `quote` (default): messages stay in the order given; a reply names the message its `replyTo` points at, with its
  first words, and pressing that brings the message into view.
- `nested`: the reply sits indented under the message, one level deep; a reply to a reply also names the one it answers.

GitHub, GitLab and Gitea have no replies to replies, and Azure DevOps' reply box answers the first comment: they (or
our reader) named that comment for every reply, whatever its writer answered. Their formats no longer set that `replyTo`, so no message claims to answer someone it did not;
`write` reports the field as dropped.
