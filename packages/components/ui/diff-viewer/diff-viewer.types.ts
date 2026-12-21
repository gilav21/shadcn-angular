import { InjectionToken, type Signal, type Type } from '@angular/core';
import type { DiffAnchor, DiffAnchorSide, DiffAuthor, DiffMessage, DiffSeverity, DiffThread, DiffThreadState } from '../../lib/diff-review';
import type { DiffRow, DiffSummary } from '../../lib/text-diff';

export type {
    DiffAgentIdentity,
    DiffAnchor,
    DiffAnchorSide,
    DiffAuthor,
    DiffAuthorKind,
    DiffMessage,
    DiffMessageStatus,
    DiffSeverity,
    DiffSuggestion,
    DiffSuggestionState,
    DiffThread,
    DiffThreadState,
} from '../../lib/diff-review';

export type {
    DiffHunk,
    DiffRow,
    DiffRowKind,
    DiffRowWords,
    DiffSummary,
    DiffWord,
    TextDiff,
    TextDiffOptions,
} from '../../lib/text-diff';

/** `split` shows old and new side by side; `unified` shows one column, removed lines above their replacements. */
export type DiffViewerMode = 'split' | 'unified';

/**
 * Where review threads render: `inline` under the lines they point at, or `rail` in a column
 * beside the code, each beside its line, with a numbered marker at the rail's edge level with the line.
 */
export type DiffThreadLayout = 'inline' | 'rail';

/**
 * How a reply to one message (`replyTo`) is tied to it. `quote`: messages stay in the order they
 * were given, and the reply names and quotes the message, a press away. `nested`: the reply sits
 * indented under the message, one level deep; one to a reply under it also names that reply.
 */
export type DiffReplyLayout = 'quote' | 'nested';

/** Which text a unified line comes from: the old one, the new one, or both (an unchanged line). */
export type DiffLineSide = 'old' | 'new' | 'both';

/** What the header's copy buttons put on the clipboard: one side's whole text, or a unified patch of the two. */
export type DiffCopyTarget = 'old' | 'new' | 'patch';

/** Payload of `(changeFocus)`: the 0-based change now focused, and how many there are. */
export interface DiffChangeFocus {
    readonly index: number;
    readonly total: number;
}

/**
 * A run of unchanged rows hidden behind a collapse bar. `start`/`end` are row
 * indices (end exclusive) of what is still hidden; `key` is the run's first row
 * before any expansion, so the run keeps its identity while it shrinks.
 */
export interface DiffGap {
    readonly key: number;
    readonly start: number;
    readonly end: number;
    /** A change sits above the run, so revealing its top lines ("expand down") reads on from it. */
    readonly afterChange: boolean;
    /** A change sits below the run, so revealing its bottom lines ("expand up") leads into it. */
    readonly beforeChange: boolean;
}

/** One rendered row of the viewer. */
export type DiffViewLine =
    | {
          readonly type: 'split';
          readonly id: string;
          readonly row: DiffRow;
          /** Set on the first line of a change block: the block's 0-based index. */
          readonly change?: number;
      }
    | {
          readonly type: 'unified';
          readonly id: string;
          readonly row: DiffRow;
          readonly side: DiffLineSide;
          readonly change?: number;
      }
    | { readonly type: 'gap'; readonly id: string; readonly gap: DiffGap }
    | DiffThreadLine;

/** A line of code: one row in split mode, one side of a row in unified mode. */
export type DiffCodeLine = Extract<DiffViewLine, { readonly type: 'split' | 'unified' }>;

/** A review thread, rendered under (or, in the rail, beside) the line its anchor ends on. */
export interface DiffThreadLine {
    readonly type: 'thread';
    readonly id: string;
    readonly thread: DiffThread;
    /** The side of the line it follows: the anchor's, or the other where that row lacks it. */
    readonly side: DiffAnchorSide;
}

/**
 * Loads the component that renders message bodies as markdown, e.g.
 * `() => import('./ui/rich-text-view').then((m) => m.RichTextViewComponent)`. It receives the
 * markdown as its `value` input. Without one, bodies show as plain text.
 */
export type DiffViewerMarkdownRenderer = () => Promise<Type<unknown>>;

/** Open threads per severity (`none`: open threads without one), and the totals. */
export interface DiffThreadCounts {
    readonly total: number;
    readonly open: number;
    readonly error: number;
    readonly warning: number;
    readonly info: number;
    readonly none: number;
}

/** Context of a `<ng-template uiDiffAvatar let-author>`: the author whose avatar to draw. */
export interface DiffAvatarContext {
    readonly $implicit: DiffAuthor;
    readonly author: DiffAuthor;
}

/** A message the reader posted, before the app gives it an id (D2: the app owns the data). */
export interface DiffNewMessage {
    /** The viewer's `currentUser`. */
    readonly author: DiffAuthor;
    /** Markdown. */
    readonly body: string;
    /** ISO 8601, when it was posted. */
    readonly createdAt: string;
    /** The message this one answers. */
    readonly replyTo?: string;
    /** Ids of the agents mentioned with `@`. */
    readonly mentions?: readonly string[];
}

/** Where a new thread points, without its text: the viewer reads that from the diff (see `startThread`). */
export type DiffAnchorRange = Omit<DiffAnchor, 'text'>;

/** Payload of `(threadCreate)`: a new thread on `anchor`, opened with `message`. */
export interface DiffThreadCreateEvent {
    readonly anchor: DiffAnchor;
    readonly message: DiffNewMessage;
}

/** Payload of `(messageCreate)`: a reply posted in `thread`. */
export interface DiffMessageCreateEvent {
    readonly thread: DiffThread;
    readonly message: DiffNewMessage;
}

/** Payload of `(messageEdit)`: the reader rewrote their own `message`. */
export interface DiffMessageEditEvent {
    readonly thread: DiffThread;
    readonly message: DiffMessage;
    readonly body: string;
    /**
     * Ids of the agents the new body mentions with `@`: the agents of `message.mentions` it
     * replaces. People are named in the body in their host's syntax, which the viewer does not
     * read; an app that keeps them in `mentions` reads them from the new body with its format's
     * syntax: `parseMentions(body, GITHUB_MENTION)`, from `lib/diff-review-format.ts`, which every
     * host converter addon (`diff-viewer/github` and the others) installs.
     */
    readonly mentions: readonly string[];
}

/** Payload of `(messageDelete)`: the reader deleted their own `message`. */
export interface DiffMessageDeleteEvent {
    readonly thread: DiffThread;
    readonly message: DiffMessage;
}

/** Payload of `(threadResolve)`: `state` is what the thread should become. */
export interface DiffThreadResolveEvent {
    readonly thread: DiffThread;
    readonly state: DiffThreadState;
}

/** Payload of `(suggestionAccept)`: `text` is the whole new text with the suggestion applied (`applySuggestion`). */
export interface DiffSuggestionAcceptEvent {
    readonly thread: DiffThread;
    readonly message: DiffMessage;
    readonly text: string;
}

/** Payload of `(suggestionDecline)`. */
export interface DiffSuggestionDeclineEvent {
    readonly thread: DiffThread;
    readonly message: DiffMessage;
}

/**
 * Payload of `(agentReplyRequest)`: run `agent` and add its reply to `[threads]`. `thread` is
 * the thread replied in, or `undefined` for a new thread (then `anchor` says where it points;
 * the thread arrives with `(threadCreate)`). Give the reply a `replyTo` to tie it to the message
 * it answers.
 */
export interface DiffAgentReplyRequest {
    readonly thread: DiffThread | undefined;
    readonly anchor: DiffAnchor;
    readonly message: DiffNewMessage;
    readonly agent: DiffAuthor;
}

/** Which threads the viewer shows and navigates. */
export type DiffThreadFilter = 'all' | 'open' | 'resolved' | 'outdated' | DiffSeverity | 'people' | 'agents';

/**
 * Why a suggestion cannot be accepted: the viewer was given a precomputed `[diff]` rather than
 * the texts (`no-text`: no exact text to patch), the thread is on the old side (`old-side`), or
 * the anchored lines no longer read as written (`stale`).
 */
export type DiffAcceptBlock = 'no-text' | 'old-side' | 'stale';

/** Options of a reply. */
export interface DiffReplyOptions {
    /** The message this one answers. */
    readonly replyTo?: string;
    /** Ids of the agents mentioned with `@`. */
    readonly mentions?: readonly string[];
}

/**
 * Everything a thread shows and can do, as the default thread uses it (and a projected thread
 * template will). Every action only emits: nothing changes until the app passes new `[threads]`.
 */
export interface DiffThreadContext {
    readonly $implicit: DiffThread;
    readonly thread: DiffThread;
    /** The agents in the thread: those who wrote in it or were mentioned (`threadAgents`). */
    readonly agents: readonly DiffAuthor[];
    /** The message with the actionable suggestion, if any (`activeSuggestion`). */
    readonly suggestion: DiffMessage | undefined;
    /** The whole new text with that suggestion applied, or `undefined` when it cannot apply. */
    readonly suggestedText: string | undefined;
    /** Why Accept cannot apply the suggestion, or `null` when it can (or there is none). */
    readonly acceptBlock: DiffAcceptBlock | null;
    /** The reader may write: the viewer is `commentable` and has a `currentUser`. */
    readonly canWrite: boolean;
    readonly currentUser: DiffAuthor | undefined;
    /** The agents the reader may mention with `@` in a reply (`[agents]`); none when they may not write. */
    readonly mentionable: readonly DiffAuthor[];
    reply(body: string, options?: DiffReplyOptions): void;
    resolve(): void;
    reopen(): void;
    /**
     * Rewrite the reader's own `message` (blank edges dropped; an empty body is ignored). Without `mentions`
     * the agents the body names are read from it. An agent the edit brings into the thread is asked to answer.
     */
    edit(message: DiffMessage, body: string, options?: Pick<DiffReplyOptions, 'mentions'>): void;
    remove(message: DiffMessage): void;
    accept(): void;
    decline(): void;
}


/**
 * Context of the `<ng-template>` inside a projected `<ui-diff-viewer-header>`:
 * `let-summary` reads the line totals, the rest by name.
 */
export interface DiffViewerHeaderContext {
    readonly $implicit: DiffSummary;
    readonly summary: DiffSummary;
    /** The mode actually rendered (split falls back to unified on narrow hosts). */
    readonly mode: DiffViewerMode;
    readonly degraded: boolean;
    /** The focused change, 0-based, or -1 before any navigation. */
    readonly changeIndex: number;
    readonly nextChange: () => void;
    readonly previousChange: () => void;
    /** Long lines wrap (`true`) or the body scrolls them sideways (`false`). */
    readonly wrap: boolean;
    /** Switch between wrapping and sideways scrolling, as the default header's toggle does. */
    readonly toggleWrap: () => void;
    /** The file is marked viewed. */
    readonly reviewed: boolean;
    /** Mark the file viewed (which folds it) or not (which unfolds it), as the default header's checkbox does. */
    readonly setReviewed: (reviewed: boolean) => void;
    /** The body is folded away. */
    readonly collapsed: boolean;
    /** Fold or unfold the body, as the default header's chevron does; "Viewed" is left as it is. */
    readonly toggleCollapsed: () => void;
    /** Copy the original text, the modified text, or a unified patch, as the default header's buttons do. */
    readonly copy: (target: DiffCopyTarget) => void;
    /** Open the find bar, as the default header's search button and Ctrl/⌘+F do. */
    readonly openFind: () => void;
    /** Which threads show and navigation visits. */
    readonly threadFilter: DiffThreadFilter;
    /** A thread shows to go to (and the body is not folded): when not, the default header disables its thread buttons. */
    readonly threadsNavigable: boolean;
    /** The thread navigation last went to among the shown ones, 0-based; -1 before any, or once it is hidden. */
    readonly threadIndex: number;
    /** How many threads show. */
    readonly threadTotal: number;
    /** Show other threads, as the default header's filter does. */
    readonly setThreadFilter: (filter: DiffThreadFilter) => void;
    /** Focus and announce the next shown thread, as the default header's button does. */
    readonly nextThread: () => void;
    /** Focus and announce the previous shown thread. */
    readonly previousThread: () => void;
}

/** What a projected header reads from its viewer. */
export interface DiffViewerHost {
    readonly headerContext: Signal<DiffViewerHeaderContext>;
}

/** Provided by `ui-diff-viewer` to its projected header. */
export const DIFF_VIEWER = new InjectionToken<DiffViewerHost>('DIFF_VIEWER');
