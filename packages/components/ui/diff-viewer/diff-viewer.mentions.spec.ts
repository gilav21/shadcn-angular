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
        // Any punctuation, in any script, around it: an Arabic comma, an apostrophe, markdown emphasis.
        expect(mentionedAgents('راجع (@Lint bot، شكرًا', OFFERED)).toEqual(['lint']);
        expect(mentionedAgents("**@Claude**'s call", OFFERED)).toEqual(['claude']);
        // Letters outside the BMP are letters too, on either side.
        expect(mentionedAgents('ops𠮷@Claude, @Claude𞤀𞤁, 𠮷 @Lint bot', OFFERED)).toEqual(['lint']);
        // An agent picked from the list at an @ wins there over a longer name the text after it
        // completes, and only there: a longer name typed in full at another @ is that agent.
        expect(mentionedAgents('@Claude review the loop, then @Claude review it', OFFERED, new Map([[0, 'claude']]))).toEqual(['claude', 'claude-review']);
        // A letter whose lower case is longer (İ → i̇) before the @ leaves the pick where it was made.
        expect(mentionedAgents('İzmir: @Claude review it', OFFERED, new Map([[7, 'claude']]))).toEqual(['claude']);
    });

    it('does not count an @name the message quotes or shows as code', () => {
        const body = [
            '> @Claude suggested clamping here,',
            '@Lint bot agreed.', // a quote's lazy continuation
            '',
            '```ts',
            '```js', // not a closing fence: it carries an info string
            '// @Lint bot: ignore',
            '```',
            '',
            '    @Claude: indented code',
            '',
            'I disagree, `@Claude review` and ``@Claude`` aside.',
        ].join('\n');
        expect(mentionedAgents(body, OFFERED)).toEqual([]);
        // Triple backticks inside a line are inline code, not a fence; a code span ends with its
        // paragraph, so a stray backtick does not swallow the next one.
        expect(mentionedAgents('```npm ci``` fails here\n@Claude please look', OFFERED)).toEqual(['claude']);
        // A body with CRLF breaks (host text) closes its fence as an LF one does.
        expect(mentionedAgents('```ts\r\ncode @Lint bot\r\n```\r\n@Claude please check', OFFERED)).toEqual(['claude']);
        expect(mentionedAgents("Don`t merge yet.\n\n@Lint bot, check `foo`", OFFERED)).toEqual(['lint']);
        // A blank line ends a quote, and an indented line inside a paragraph is still the paragraph.
        expect(mentionedAgents('> quoted\n\n@Lint bot, please look,\n    and @Claude too.', OFFERED)).toEqual(['lint', 'claude']);
        // In a list, an indented line after a blank one continues the item; after the list it is code again.
        expect(mentionedAgents('- the cache is stale\n\n    @Claude can you check?\n\nDone.\n\n    @Lint bot: code', OFFERED)).toEqual(['claude']);
        // A quote runs on over paragraph text only: a fence, a list item or a heading ends it.
        expect(mentionedAgents('> you wrote this\n```ts\nfoo()\n```\n@Claude please fix', OFFERED)).toEqual(['claude']);
        expect(mentionedAgents('> earlier\n- @Claude take this', OFFERED)).toEqual(['claude']);
        expect(mentionedAgents('> earlier\n## @Lint bot, a heading', OFFERED)).toEqual(['lint']);
        // Indented code may follow any block but paragraph text: a closed fence or a heading.
        expect(mentionedAgents('```\nx\n```\n    @Claude in code\n# Notes\n    @Lint bot in code', OFFERED)).toEqual([]);
        // Right after a code span is still a mention.
        expect(mentionedAgents('Set `retries`@Claude', OFFERED)).toEqual(['claude']);
    });

    it('reads the @ the caret is in, spaces included, but not an address or one on an earlier line', () => {
        const text = 'Please @Claude re';
        expect(mentionQuery(text, text.length)).toEqual({ start: 7, query: 'Claude re' });
        expect(mentionQuery(text, 7)).toBeNull();
        expect(mentionQuery('ops@cla', 7)).toBeNull();
        expect(mentionQuery('(@cla', 5)).toEqual({ start: 1, query: 'cla' });
        // Nor one in a quote or code, which would not count on post.
        expect([mentionQuery('> @cla', 6), mentionQuery('```\n@cla', 8), mentionQuery('run `@cla` now', 9)]).toEqual([null, null, null]);
        expect(mentionQuery('@Claude\nthanks', 14)).toBeNull();
    });

    it('offers the agents whose name starts with the query, ignoring case, and never a person', () => {
        expect(mentionOptions('', OFFERED).map((agent) => agent.id)).toEqual(['claude', 'claude-review', 'lint']);
        expect(mentionOptions('CLAUDE r', OFFERED).map((agent) => agent.id)).toEqual(['claude-review']);
        expect(mentionOptions('dana', OFFERED)).toEqual([]);
    });
});
