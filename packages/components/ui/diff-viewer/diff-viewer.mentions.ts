import type { DiffAuthor } from '../../lib/diff-review';

/** The `@` the caret is in: where the `@` is, and what was typed after it. */
export interface DiffMentionQuery {
    readonly start: number;
    readonly query: string;
}

/** A letter, digit or `_` in any script. */
const WORD = /[\p{L}\p{N}_]/u;
/** A line opening or closing a fenced code block: its fence. */
const FENCE = /^ {0,3}(`{3,}|~{3,})/;
/** A quoted line. */
const QUOTE = /^ {0,3}>/;
/** An inline code span. */
const CODE_SPAN = /`[^`\n]*`/g;

/**
 * The `@` being typed before `caret`, or `null` when the caret is not in one. The query may hold
 * spaces (agent names do), so whether it still names an agent is the picker's question.
 */
export function mentionQuery(text: string, caret: number): DiffMentionQuery | null {
    const before = text.slice(0, caret);
    const start = before.lastIndexOf('@');
    if (start < 0 || (start > 0 && WORD.test(before[start - 1]))) return null;
    const query = before.slice(start + 1);
    return query.includes('\n') ? null : { start, query };
}

/** The agents among `agents` whose name starts with `query`, ignoring case. */
export function mentionOptions(query: string, agents: readonly DiffAuthor[]): DiffAuthor[] {
    const typed = query.toLowerCase();
    return agents.filter((agent) => agent.kind === 'agent' && agent.name.toLowerCase().startsWith(typed));
}

/**
 * Ids of the agents `body` mentions as `@<name>`, ignoring case, in the order first mentioned.
 * An `@` after a letter or digit is an address; a name ends where a letter or digit does not
 * follow it, in any script (`@Claude،`, `@Claude's`). Where one agent's name starts another's,
 * the longer name that fits wins. Quoted lines and code do not count, and people are never
 * mentioned agents, even when listed.
 */
export function mentionedAgents(body: string, agents: readonly DiffAuthor[]): string[] {
    const named = agents.filter((agent) => agent.kind === 'agent').sort((a, b) => b.name.length - a.name.length);
    const text = said(body).toLowerCase();
    const found = new Set<string>();
    for (let at = text.indexOf('@'); at >= 0; at = text.indexOf('@', at + 1)) {
        if (at > 0 && WORD.test(text[at - 1])) continue;
        const agent = named.find((candidate) => namedAt(text, at + 1, candidate.name.toLowerCase()));
        if (agent) found.add(agent.id);
    }
    return [...found];
}

/** `text` holds the whole of `name` at `from`. */
function namedAt(text: string, from: number, name: string): boolean {
    const end = from + name.length;
    return text.startsWith(name, from) && (end === text.length || !WORD.test(text[end]));
}

/**
 * What `body` says in its own words: fenced code, quoted lines and inline code show or quote text,
 * so an `@name` there is not a new mention. Each is blanked to a space, so the words around it stay apart.
 */
function said(body: string): string {
    let fence: string | null = null;
    const lines = body.split('\n').map((line) => {
        const marker = FENCE.exec(line)?.[1];
        if (fence !== null) {
            if (marker?.[0] === fence[0] && marker.length >= fence.length) fence = null;
            return ' ';
        }
        if (marker) {
            fence = marker;
            return ' ';
        }
        return QUOTE.test(line) ? ' ' : line;
    });
    return lines.join('\n').replaceAll(CODE_SPAN, ' ');
}
