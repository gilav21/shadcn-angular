import { describe, expect, it } from 'vitest';
import type { DiffAuthor } from '../../lib/diff-review';
import { mentionedAgents, mentionOptions, mentionQuery } from './diff-viewer.mentions';

const CLAUDE: DiffAuthor = { id: 'claude', name: 'Claude', kind: 'agent', agent: { product: 'Claude Code' } };
const CLAUDE_REVIEW: DiffAuthor = { id: 'claude-review', name: 'Claude review', kind: 'agent', agent: { product: 'Claude Code' } };
const LINT: DiffAuthor = { id: 'lint', name: 'Lint bot', kind: 'agent' };
const DANA: DiffAuthor = { id: 'dana', name: 'Dana Levi', kind: 'person' };
const OFFERED = [CLAUDE, CLAUDE_REVIEW, LINT, DANA];

describe('diff-viewer mentions', () => {
    it('finds the agents a message names with @, longest name first, never an address, a person or a name cut short', () => {
        const body = [
            '@claude review, can this overflow?', // the longer name that fits, ignoring case
            'Mail ops@Lint bot.dev about it.', // an address, not a mention
            'cc @Dana Levi', // a person
            '@Lint bots are noisy.', // the name runs on
            '(see @Claude).', // punctuation ends it
        ].join('\n');
        expect(mentionedAgents(body, OFFERED)).toEqual(['claude-review', 'claude']);
        expect(mentionedAgents('Ask @Lint bot', OFFERED)).toEqual(['lint']);
    });

    it('reads the @ the caret is in, spaces included, but not an address or one on an earlier line', () => {
        const text = 'Please @Claude re';
        expect(mentionQuery(text, text.length)).toEqual({ start: 7, query: 'Claude re' });
        expect(mentionQuery(text, 7)).toBeNull();
        expect(mentionQuery('ops@cla', 7)).toBeNull();
        expect(mentionQuery('@Claude\nthanks', 14)).toBeNull();
    });

    it('offers the agents whose name starts with the query, ignoring case, and never a person', () => {
        expect(mentionOptions('', OFFERED).map((agent) => agent.id)).toEqual(['claude', 'claude-review', 'lint']);
        expect(mentionOptions('CLAUDE r', OFFERED).map((agent) => agent.id)).toEqual(['claude-review']);
        expect(mentionOptions('dana', OFFERED)).toEqual([]);
    });
});
