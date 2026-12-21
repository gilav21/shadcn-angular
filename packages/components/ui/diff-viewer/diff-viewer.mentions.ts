import { proseOf, type DiffAuthor } from '../../lib/diff-review';

/** The `@` the caret is in: where the `@` is, and what was typed after it. */
export interface DiffMentionQuery {
    readonly start: number;
    readonly query: string;
}

/** A letter, digit or `_` in any script. */
const WORD = /^[\p{L}\p{N}_]$/u;
/**
 * The `@` being typed before `caret`, or `null` when the caret is not in one. The query may hold
 * spaces (agent names do), so whether it still names an agent is the picker's question. An `@`
 * in code or a quote is no mention, as on post.
 */
export function mentionQuery(text: string, caret: number): DiffMentionQuery | null {
    // The whole text: a code span closed after the caret still holds it.
    const before = proseOf(text).slice(0, caret);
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
    const text = proseOf(body);
    const found = new Set<string>();
    for (let at = text.indexOf('@'); at >= 0; at = text.indexOf('@', at + 1)) {
        if (wordBefore(text, at)) continue;
        const fits = (candidate: DiffAuthor): boolean => namedAt(text, at + 1, candidate.name);
        const agent = named.find((candidate) => candidate.id === picks.get(at) && fits(candidate)) ?? named.find(fits);
        if (agent) found.add(agent.id);
    }
    return [...found];
}

/** A name going on to a `/`: a package's scope (`@claude-ai/sdk`), which names no one. Bounded: no scope is longer. */
const SCOPE_REST = /[\w.-]{0,200}\/\w/y;

/** `text` holds the whole of `name` at `from`, ignoring case. */
function namedAt(text: string, from: number, name: string): boolean {
    const end = from + name.length;
    if (text.slice(from, end).toLowerCase() !== name.toLowerCase() || wordAt(text, end)) return false;
    SCOPE_REST.lastIndex = end;
    return !SCOPE_REST.test(text);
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
