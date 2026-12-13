import type { DiffAuthor } from '../../lib/diff-review';

/** The `@` the caret is in: where the `@` is, and what was typed after it. */
export interface DiffMentionQuery {
    readonly start: number;
    readonly query: string;
}

/** A mention starts a word: `a@b` is an address, not a mention. */
const BEFORE = /\s/;
/** A mention ends where its name does, at a space, a line end or punctuation. */
const AFTER = /[\s.,:;!?)\]}]/;

/**
 * The `@` being typed before `caret`, or `null` when the caret is not in one. The query may hold
 * spaces (agent names do), so whether it still names an agent is the picker's question.
 */
export function mentionQuery(text: string, caret: number): DiffMentionQuery | null {
    const before = text.slice(0, caret);
    const start = before.lastIndexOf('@');
    if (start < 0 || (start > 0 && !BEFORE.test(before[start - 1]))) return null;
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
 * Where one agent's name starts another's, the longer name that fits wins. People are never
 * mentioned agents, even when listed.
 */
export function mentionedAgents(body: string, agents: readonly DiffAuthor[]): string[] {
    const named = agents.filter((agent) => agent.kind === 'agent').sort((a, b) => b.name.length - a.name.length);
    const text = body.toLowerCase();
    const found = new Set<string>();
    for (let at = text.indexOf('@'); at >= 0; at = text.indexOf('@', at + 1)) {
        if (at > 0 && !BEFORE.test(text[at - 1])) continue;
        const agent = named.find((candidate) => namedAt(text, at + 1, candidate.name.toLowerCase()));
        if (agent) found.add(agent.id);
    }
    return [...found];
}

/** `text` holds the whole of `name` at `from`. */
function namedAt(text: string, from: number, name: string): boolean {
    const end = from + name.length;
    return text.startsWith(name, from) && (end === text.length || AFTER.test(text[end]));
}
