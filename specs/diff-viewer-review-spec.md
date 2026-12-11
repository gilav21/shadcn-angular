# Diff Viewer Review — Spec (draft for decisions)

> # ⛔ PREREQUISITE: `specs/diff-viewer-spec.md` merged
>
> Builds on `ui-diff-viewer` (Wave 0, branch `specs/large-components`),
> including the wrap toggle and the "Viewed" checkbox added 2026-12-11
> (`e2013a9d`). Do not start before Wave 0 is on master.

**Status:** 📝 draft — waiting for the owner's decisions in §0.
**Scope:** review comments, suggested changes with accept/decline, and
agent-written reviews on `ui-diff-viewer`.
**Source:** owner's request 2026-12-11: "modern diff viewers also have an
option to add comments on specific selected text as a review, and accept and
decline that. Now, in the agentic age, agents mostly review and add comments
on PRs."

---

## 0. Decisions for the owner

Each row has my recommendation. Nothing in §3 onward is final until these are
answered; the sections below are written against the recommendations.

| # | Question | Options | Recommendation |
|---|---|---|---|
| D1 | What can a comment point at? | (a) whole lines only, like a GitHub line comment; (b) lines **and** an exact text selection inside them | **(b).** Anchor = side + line range + optional column range. Lines are the stable part; the selection is extra precision. |
| D2 | Who owns the comments? | (a) the component stores them; (b) **controlled**: the app passes `[comments]` and handles events | **(b).** Comments live in the app's backend or an agent's output, never only in a component. The viewer renders and emits; it never persists. |
| D3 | Where does a thread render? | (a) inline, between rows, under the anchored lines (GitHub); (b) in a side rail (Google Docs) | **(a).** It works at 320 px, survives virtualization as an extra row, and keeps the comment next to the code. A rail can come later as an option. |
| D4 | How are suggested changes applied? | (a) Accept emits an event and the app edits its own text; (b) Accept also gives the patched text, computed by a pure lib function | **(b).** `(suggestionAccept)` carries `{ comment, newText }` from `applySuggestion()`, so every app applies a suggestion the same, tested way. The app still decides whether to keep it. |
| D5 | What does an agent's comment carry beyond a person's? | (a) nothing; (b) an author kind (`human`/`agent`), plus optional `severity` (`info`/`warning`/`error`) and `confidence` | **(b) without confidence.** An "AI" badge and a severity are what a reviewer sorts by. Confidence numbers invite false precision; leave them in the app's own metadata field. |
| D6 | The text changed after the comment was written. Now what? | (a) drop the comment; (b) re-anchor by searching for its text; (c) mark it **outdated** and show it folded, as GitHub does | **(c) first, (b) only on an exact unique match.** Each comment stores the text it was anchored to. If that text is still on the same lines it stays; if it moved and appears exactly once, the comment follows it; otherwise it is outdated. Never a fuzzy guess. |
| D7 | What format do agents write? | (a) our typed `DiffComment` only; (b) also a converter from GitHub's review-comment JSON (`path`, `line`, `side`, `start_line`, a ```` ```suggestion ```` block) | **(a) now, (b) as task 9.** Agents already emit GitHub's shape, so the converter makes the viewer usable with existing review bots on day one. It is a pure function, cheap to add. |
| D8 | Multi-file review (file list, "3 of 12 viewed", "Submit review")? | (a) in this spec; (b) a separate `ui-diff-review` container spec | **(b).** This spec makes one file reviewable. The container composes N viewers; it is a separate spec once this API settles. |
| D9 | How is a comment body rendered? | (a) plain text with line breaks; (b) markdown through the existing sanitized `rich-text-view` | **(b), loaded lazily.** Agents write markdown (code spans, lists). Reuse the sanitizer the RTE already hardened; never a second HTML path. Plain text when the view is not installed. |
| D10 | Draft reviews ("Start a review", posted together)? | (a) the component keeps a pending state; (b) every action emits at once, and the app batches if it wants | **(b).** Batching is a backend workflow. A `pending` flag on a comment is enough to render a draft differently. |
| D11 | Can a reader write comments, or only read and act on them? | (a) read + resolve/accept/decline only; (b) full authoring: new thread, reply, edit, delete | **(b), each behind its own flag.** `commentable` turns on authoring; an agent-review screen may want read + accept/decline only. |

---

## 1. Product Manager section

### 1.1 Business logic

A reviewer (a person or an agent) leaves comments on a diff:

- A **comment thread** points at lines, or at selected text inside them, on
  the old or the new side. It renders under those lines, with the author,
  the time and the body.
- A thread can be **replied to**, **resolved** and **reopened**. A resolved
  thread folds to one line.
- A comment can carry a **suggested change**: replacement text for the lines it
  points at. It renders as a small diff inside the thread, with **Accept** and
  **Decline**.
- **Agent comments** show an "AI" badge and, when given, a severity. A reader
  can hide or show agent comments, and accept every suggestion from one author
  at once.
- Each changed line's gutter shows a **"+" button** to start a thread on it.
  Selecting text opens a small **"Comment"** button next to the selection.

### 1.2 Why the customer wants this

Code review moved from a step people do to one agents do first: an AI reviewer
leaves ten comments, five with suggested fixes, and a person accepts, declines
or answers them. Apps that show model output ("the agent changed these
files"), config approval flows, contract redlines and CMS editorial review all
need the same three things: point at text, discuss it, and accept or decline a
proposed edit. Today that means GitHub (not embeddable), Monaco plus custom
widgets (multi-MB, no theme), or building it by hand. A diff viewer that
already themes, localizes, virtualizes and works on touch is the natural home.

### 1.3 Use cases — definition of done

| ID | Use case |
|---|---|
| UC-1 | An app passes `[comments]` and each thread renders under the lines it points at, on the right side, in split and unified layouts. |
| UC-2 | With `commentable`, a reader taps "+" in a line's gutter, writes a comment and posts it; the viewer emits `(commentCreate)` with the anchor and body. |
| UC-3 | A reader selects text inside one or more lines; a "Comment" button appears next to the selection, and the new thread is anchored to exactly that text. On touch, long-press selection works the same way. |
| UC-4 | A reader replies to a thread, resolves it (it folds to one line) and reopens it. |
| UC-5 | A comment with a suggestion shows the proposed lines as a mini diff. **Accept** emits `(suggestionAccept)` with the patched full text; **Decline** emits `(suggestionDecline)`. Both mark the comment decided in the app's next `[comments]`. |
| UC-6 | An agent's review arrives as JSON (ours, or GitHub's review-comment shape through `fromGitHubReviewComments()`) and renders with an "AI" badge and severity. |
| UC-7 | A reader filters by author kind (all / people / agents), and accepts all open suggestions by one author in one action. |
| UC-8 | After the text changes, a comment whose anchored text is still there stays; one whose text moved to one exact new place follows it; any other is shown as outdated, folded, with the text it was written against. |
| UC-9 | Next/previous navigation can move between **threads** as well as changes; each thread is announced ("Comment 2 of 5, by Review Bot"). |
| UC-10 | Screen readers hear a thread as a labelled region (author, side, lines); every action is a button with a name; keyboard reaches all of it. |
| UC-11 | At 320 px threads stay inside the viewport, in both wrap and scroll modes; actions are ≥ 44 px touch targets. |
| UC-12 | A 20,000-line diff with 500 comments stays inside the existing performance budget; threads are virtualized rows. |
| UC-13 | Simple mode is inputs only (`[comments]`, flags, outputs). Custom mode projects a `<ui-diff-comment>` template to render a thread in the app's own way, with the same actions in its context. |

### 1.4 Out of scope

- Storing, syncing or posting comments anywhere (D2). No backend, no GitHub API calls.
- The multi-file review container (D8) — next spec.
- Real-time co-editing of a comment, @mentions with user search, reactions, attachments.
- Running an agent. The viewer renders what an agent wrote; it does not call a model.
- Conflict resolution between two suggestions on overlapping lines beyond "the second one becomes outdated once the first is applied" (D6).

---

## 2. QA section — tests are written FIRST

Lowest layer that can see the behaviour; real-shaped inputs (a real review of
`cart.service.ts` with a human thread, an agent thread with a suggestion, and
a resolved thread).

| ID | Layer | Behaviour |
|---|---|---|
| T-1 | unit (`lib/diff-review.ts`) | `anchorComment()` keeps, moves (exact unique match) or outdates a comment; input classes: unchanged text, lines inserted above, text moved, text edited, text duplicated (→ outdated, never a guess). |
| T-2 | unit | `applySuggestion(newText, comment)` replaces exactly the anchored range; line endings (LF/CRLF), a final newline and a multi-line range are preserved. `fromX(toX(x))` round trip with the anchor. |
| T-3 | unit | `fromGitHubReviewComments()` maps `line`/`start_line`/`side`/```` ```suggestion ```` blocks; a malformed entry is skipped with a reason, never thrown. |
| T-4 | component | Threads render under the right row in split and unified, on the right side, including on a virtualized body. |
| T-5 | component | Create (gutter "+"), reply, resolve/reopen, edit and delete emit the right events with the right anchors; nothing changes without the app's next `[comments]` (controlled). |
| T-6 | browser | Text selection → "Comment" button → anchor columns match the selected text, across two lines and inside RTL prose. |
| T-7 | component | Accept/Decline emit; Accept carries `applySuggestion()`'s text; "accept all from author" emits one event per open suggestion, in document order. |
| T-8 | component | Agent badge, severity, author filter. |
| T-9 | browser | 320 px: no viewport overflow in wrap and scroll modes; actions ≥ 44 px under `pointer: coarse`; long-press selection opens the comment button. |
| T-10 | component | Thread navigation and its live-region announcement. |
| T-11 | browser | 20k lines + 500 comments within the §3.2 budget. |

Mutation check per task, as in the house rules.

---

## 3. Architecture section

### 3.1 Public API (against the recommendations)

```ts
interface DiffCommentAnchor {
  side: 'old' | 'new';
  startLine: number;          // 1-based, on that side
  endLine: number;
  startColumn?: number;       // UTF-16 offsets inside startLine/endLine (D1)
  endColumn?: number;
  text: string;               // the anchored text when written (D6)
}

interface DiffCommentAuthor { id: string; name: string; kind: 'human' | 'agent'; avatarUrl?: string }

interface DiffComment {
  id: string;
  threadId: string;           // the first comment's id for a thread root
  anchor: DiffCommentAnchor;  // the root's anchor; replies inherit it
  author: DiffCommentAuthor;
  body: string;               // markdown (D9)
  createdAt: string;          // ISO 8601
  suggestion?: { text: string; state: 'open' | 'accepted' | 'declined' };
  severity?: 'info' | 'warning' | 'error';
  resolved?: boolean;         // on the root
  pending?: boolean;          // a draft (D10)
  meta?: Record<string, unknown>; // the app's own data, passed through untouched
}
```

```html
<ui-diff-viewer [oldText]="a" [newText]="b"
  [comments]="comments()" commentable [currentUser]="me"
  (commentCreate)="..." (commentReply)="..." (commentEdit)="..." (commentDelete)="..."
  (threadResolve)="..." (suggestionAccept)="..." (suggestionDecline)="..." />
```

Pure functions in `lib/diff-review.ts`: `anchorComment`, `applySuggestion`,
`threadsOf`, `fromGitHubReviewComments`.

### 3.2 Budgets

Anchoring 500 comments against a 20k-line diff < 20 ms (a line-text index, not
a scan per comment). Rendering adds only the visible threads; a folded thread
is one row.

### 3.3 Implementation options

| Option | Pros | Cons |
|---|---|---|
| **A. Threads as extra view lines** (a `type: 'thread'` entry in `viewLines`) | Virtualization, navigation and ordering come free; works in both layouts. | `viewLines` grows a fourth kind. |
| B. Overlay layer positioned over rows | Rows untouched. | Fights virtualization and wrap heights; breaks at 320 px. |
| C. Side rail | Familiar from Docs. | Needs width; no story for phones. |

**Recommendation: A.**

### 3.4 Files

- `packages/components/lib/diff-review.ts` (+ spec): types, anchoring, suggestion application, GitHub converter.
- `ui/diff-viewer/sub/diff-comment-thread.component.ts/.html`, `diff-comment-composer.component.ts`, `diff-comment.component.ts` (projection, UC-13).
- `diff-viewer.utils.ts`: thread lines in `viewLines`.
- Locales en/he/ar (and the open issue to bring the viewer to 10 languages).

### 3.5 Risks

- Selection anchoring across syntax-highlight `<span>`s and `dir="auto"` prose: compute columns from the line's text offsets, never from DOM ranges alone (T-6).
- Markdown from agents is untrusted input: only the existing sanitizer may turn it into HTML (D9).
- A suggestion applied while other comments point below it shifts their lines: re-anchor after every apply (T-1, T-2).

---

## 4. Task table

| # | Task | Depends on |
|---|---|---|
| 1 | `lib/diff-review.ts` types + `anchorComment` (T-1) | — |
| 2 | `applySuggestion` (T-2) | 1 |
| 3 | Thread lines in `viewLines`; read-only thread rendering (T-4) | 1 |
| 4 | Resolve/reopen, reply, edit, delete; controlled events (T-5) | 3 |
| 5 | Gutter "+" and the composer; `commentable` (T-5) | 4 |
| 6 | Selection → comment, incl. long-press (T-6, T-9) | 5 |
| 7 | Suggestions: mini diff, accept/decline, accept-all-by-author (T-7) | 2, 3 |
| 8 | Agent badge, severity, author filter; thread navigation (T-8, T-10) | 3 |
| 9 | `fromGitHubReviewComments` (T-3) | 1 |
| 10 | Projection `<ui-diff-comment>` (UC-13); stories; demo with an agent review; e2e | 3–8 |
| 11 | Performance (T-11), 320 px pass (T-9), mutation check, Sonar gate | all |

---

## 5. Build log

### 2026-12-11 — draft (lead)

Written after the owner's request; not started. Waiting on §0.
