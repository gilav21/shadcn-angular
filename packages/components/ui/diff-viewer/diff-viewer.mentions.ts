import type { DiffAuthor } from '../../lib/diff-review';

/** The `@` the caret is in: where the `@` is, and what was typed after it. */
export interface DiffMentionQuery {
    readonly start: number;
    readonly query: string;
}

/** A letter, digit or `_` in any script. */
const WORD = /^[\p{L}\p{N}_]$/u;
/** A line opening a fenced code block: its fence. A backtick fence's info string holds no backtick (that is inline code). */
const FENCE_OPEN = /^ {0,3}(`{3,}(?=[^`]*$)|~{3,})/;
/** A blank line, which ends a paragraph and so any code span in it. */
const PARAGRAPH_BREAK = /(\n[ \t]*\n)/;
/** A line that can close a fenced code block: a bare fence. */
const FENCE_CLOSE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;
/** A line starting a quote. */
const QUOTE = /^ {0,3}>/;
/** A line indented as code. */
const INDENTED = /^(?: {4}|\t)/;
/** A line starting a list item, as `parseMentions` reads lists. */
const LIST_ITEM = /^ {0,3}(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$)/;
/** An ATX heading, or a thematic break: a line that is a block of its own, never paragraph text. */
const OWN_BLOCK = /^ {0,3}(?:#{1,6}(?:[ \t]|$)|([-*_])(?:[ \t]*\1){2,}[ \t]*$)/;

/**
 * The `@` being typed before `caret`, or `null` when the caret is not in one. The query may hold
 * spaces (agent names do), so whether it still names an agent is the picker's question. An `@`
 * in code or a quote is no mention, as on post.
 */
export function mentionQuery(text: string, caret: number): DiffMentionQuery | null {
    // The whole text: a code span closed after the caret still holds it.
    const before = said(text).slice(0, caret);
    const start = before.lastIndexOf('@');
    if (start < 0 || wordBefore(before, start)) return null;
    const query = text.slice(start + 1, caret);
    return query.includes('\n') ? null : { start, query };
}

/** The agents among `agents` whose name starts with `query`, ignoring case. */
export function mentionOptions(query: string, agents: readonly DiffAuthor[]): DiffAuthor[] {
    const typed = query.toLowerCase();
    return agents.filter((agent) => agent.kind === 'agent' && agent.name.toLowerCase().startsWith(typed));
}

/**
 * Ids of the agents `body` mentions as `@<name>`, ignoring case, in the order first mentioned.
 * An `@` after a letter or digit is an address; a name ends where no letter or digit (any
 * script) follows it (`@Claude،`, `@Claude's`). Where several names fit one `@`, the agent
 * the reader picked from the list at that `@` (`picks`: offset to agent id) wins, then the
 * longest name. Code and quotes do not count, and people are never mentioned agents, even when listed.
 */
export function mentionedAgents(body: string, agents: readonly DiffAuthor[], picks: ReadonlyMap<number, string> = new Map()): string[] {
    const named = agents.filter((agent) => agent.kind === 'agent').sort((a, b) => b.name.length - a.name.length);
    // Not lowercased as a whole: a letter whose lower case is longer (İ) would move every offset after it.
    const text = said(body);
    const found = new Set<string>();
    for (let at = text.indexOf('@'); at >= 0; at = text.indexOf('@', at + 1)) {
        if (wordBefore(text, at)) continue;
        const fits = (candidate: DiffAuthor): boolean => namedAt(text, at + 1, candidate.name);
        const agent = named.find((candidate) => candidate.id === picks.get(at) && fits(candidate)) ?? named.find(fits);
        if (agent) found.add(agent.id);
    }
    return [...found];
}

/** `text` holds the whole of `name` at `from`, ignoring case. */
function namedAt(text: string, from: number, name: string): boolean {
    return text.slice(from, from + name.length).toLowerCase() === name.toLowerCase() && !wordAt(text, from + name.length);
}

/** A letter or digit starts at `at`, read as a whole code point. */
function wordAt(text: string, at: number): boolean {
    const point = text.codePointAt(at);
    return point !== undefined && WORD.test(String.fromCodePoint(point));
}

/** A letter or digit ends right before `at`, read as a whole code point (a surrogate pair too). */
function wordBefore(text: string, at: number): boolean {
    if (at === 0) return false;
    const low = text.codePointAt(at - 1) ?? 0;
    const pair = at > 1 && low >= 0xdc00 && low <= 0xdfff;
    return wordAt(text, pair ? at - 2 : at - 1);
}

/** Where a line walk stands: inside a fence (its marker), a quote, or indented code, and after a blank line. */
interface Walk {
    fence: string | null;
    quote: boolean;
    code: boolean;
    blank: boolean;
    /** Inside a list, where an indented line after a blank one continues the item (CommonMark 4.4). */
    list: boolean;
    /** After paragraph text, which an indented line continues rather than starting code (CommonMark 4.4). */
    paragraph: boolean;
}

/**
 * What `body` says in its own words, at the same offsets: fenced and indented code, quotes (with
 * their lazy continuation lines) and code spans are blanked to spaces, since an `@name` there
 * shows or quotes text rather than calls anyone.
 */
function said(body: string): string {
    const walk: Walk = { fence: null, quote: false, code: false, blank: true, list: false, paragraph: false };
    // A CR becomes a space, not nothing, so a CRLF body keeps its offsets and its fences still close.
    const lines = body.replaceAll('\r', ' ').split('\n').map((line) => {
        const blank = line.trim() === '';
        const own = ownLine(line, blank, walk);
        walk.blank = blank;
        return own ? line : ' '.repeat(line.length);
    });
    return lines.join('\n').split(PARAGRAPH_BREAK).map(blankCodeSpans).join('');
}

/** Whether `line` is the message's own words; moves `walk` past it. */
function ownLine(line: string, blank: boolean, walk: Walk): boolean {
    if (walk.fence !== null) {
        const close = FENCE_CLOSE.exec(line)?.[1];
        if (close?.[0] === walk.fence[0] && close.length >= walk.fence.length) walk.fence = null;
        return false;
    }
    const open = FENCE_OPEN.exec(line)?.[1];
    // A fence, like a blank line, ends a quote, indented code and a paragraph.
    if (open || blank) {
        walk.fence = open ?? null;
        walk.quote = false;
        walk.code = false;
        walk.paragraph = false;
        return !open;
    }
    return ownTextLine(line, walk);
}

/** Whether a line that is neither blank nor a fence is the message's own words; moves `walk` past it. */
function ownTextLine(line: string, walk: Walk): boolean {
    const indented = INDENTED.test(line);
    // Indented code cannot interrupt a paragraph, starts only outside a list, and runs while its lines stay indented.
    walk.code = indented && (!walk.paragraph || walk.code) && !walk.quote && !walk.list;
    const item = !indented && LIST_ITEM.test(line);
    const ownBlock = !indented && OWN_BLOCK.test(line);
    // A list item starts a list; a paragraph after a blank line, not indented, ends it.
    if (!indented) walk.list = item || (walk.list && !walk.blank);
    // A quote runs on lazily over paragraph text only: a list item, heading or break ends it.
    walk.quote = QUOTE.test(line) || (walk.quote && !item && !ownBlock);
    walk.paragraph = !walk.code && !ownBlock;
    return !walk.code && !walk.quote;
}

/** Blank each code span: a run of backticks up to the next run of the same length. */
function blankCodeSpans(text: string): string {
    let out = '';
    let at = 0;
    for (let open = text.indexOf('`'); open >= 0; open = text.indexOf('`', at)) {
        const run = runAt(text, open);
        const close = closingRun(text, open + run, run);
        if (close < 0) {
            out += text.slice(at, open + run);
            at = open + run;
        } else {
            out += text.slice(at, open) + ' '.repeat(close + run - open);
            at = close + run;
        }
    }
    return out + text.slice(at);
}

/** How many backticks run from `from`. */
function runAt(text: string, from: number): number {
    let end = from;
    while (text[end] === '`') end++;
    return end - from;
}

/** Where the next run of exactly `run` backticks from `from` starts, or -1. */
function closingRun(text: string, from: number, run: number): number {
    let at = text.indexOf('`', from);
    while (at >= 0) {
        const length = runAt(text, at);
        if (length === run) return at;
        at = text.indexOf('`', at + length);
    }
    return -1;
}
