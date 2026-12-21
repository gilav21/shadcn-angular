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
        // A package's scope names no one, even one that starts as an agent's name.
        expect(mentionedAgents('Bump @claude-ai/sdk and @claude/sdk', OFFERED)).toEqual([]);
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
        // A list item holds its own blocks: a fence indented to its content is code there.
        const nested = '- the fix:\n\n    ```ts\n    // @Claude: not a call\n    ```\n\n  @Lint bot, please check.';
        expect(mentionedAgents(nested, OFFERED)).toEqual(['lint']);
        // Content five spaces past the marker is indented code in the item; an empty item's content
        // is one column past its marker, but a blank line ends it while it is empty; a tab only
        // partly inside the item indents its text.
        expect(mentionedAgents('-     @Claude in code', OFFERED)).toEqual([]);
        expect(mentionedAgents('-\n     @Claude please look', OFFERED)).toEqual(['claude']);
        expect(mentionedAgents('-\n\n    @Claude in code', OFFERED)).toEqual([]);
        expect(mentionedAgents('- a\n\n\t  @Claude in code\n\n\t@Lint bot in text', OFFERED)).toEqual(['lint']);
        // HTML comments and raw HTML blocks render nothing or code, up to their end; text after it renders.
        // That text is raw HTML, where backticks make no code span; in a quote it is quoted still.
        const html = 'Done <!-- @Claude -->.\n\n<pre>\n@Claude\n</pre>\n\n<!-- @Claude\nlater --> `@Lint bot`, after it.';
        expect(mentionedAgents(html, OFFERED)).toEqual(['lint']);
        // `<!-->` is a whole comment, and inline the one that opens first holds: a backtick in a comment opens no span.
        expect(mentionedAgents('> <!-- note\n> --> @Claude please', OFFERED)).toEqual([]);
        // A comment left open in that raw HTML runs to the line's end: the block ended, so the next line is markdown.
        expect(mentionedAgents('<!-- a --> <!-- @Claude\n@Lint bot', OFFERED)).toEqual(['lint']);
        expect(mentionedAgents('<!-->\n@Claude', OFFERED)).toEqual(['claude']);
        // The other HTML blocks: a processing instruction renders nothing; a block a blank line ends
        // (`<div>`, `<details>`) is raw HTML, read as text, with no fence or span in it.
        expect(mentionedAgents('<?php @Claude ?>', OFFERED)).toEqual([]);
        expect(mentionedAgents('<details>\n<summary>@Claude, `see`</summary>\n```\n</details>\n\n```\n@Lint bot\n```', OFFERED)).toEqual(['claude']);
        // A comment in such a block runs over its lines to its end; a lone tag cannot interrupt quoted
        // text, so it and the line after it are lazy; a block tag can. `<br/>` is a lone tag, so the
        // backticks after it are raw text.
        expect(mentionedAgents('<details>\n<!--\n@Claude internal\n-->\n@Lint bot, look\n</details>', OFFERED)).toEqual(['lint']);
        // A tag renders nothing: an @ in its attributes is no mention, in raw HTML or in prose.
        expect(mentionedAgents('<div>\n<img alt="@Claude"> by @Lint bot\n</div>', OFFERED)).toEqual(['lint']);
        expect(mentionedAgents('Look: <img src="a.png"\nalt=\'@Claude\'> by @Lint bot', OFFERED)).toEqual(['lint']);
        expect(mentionedAgents('> I think so\n<br>\n@Claude, thoughts?', OFFERED)).toEqual([]);
        expect(mentionedAgents('> I think so\n<div>\n@Claude, thoughts?', OFFERED)).toEqual(['claude']);
        expect(mentionedAgents('<br/>\nUse `@Claude` here', OFFERED)).toEqual(['claude']);
        // A URL names no one; an @ after a slash in prose still does.
        expect(mentionedAgents('See https://x.com/search?q=@Claude', OFFERED)).toEqual([]);
        expect(mentionedAgents('|https://ci.example.com/run/42|@Claude|', OFFERED)).toEqual(['claude']);
        expect(mentionedAgents('@Claude/@Lint bot', OFFERED)).toEqual(['claude', 'lint']);
        // A backslash-escaped backtick opens no span.
        expect(mentionedAgents('Use \\` as a literal; @Claude please check `retries`', OFFERED)).toEqual(['claude']);
        expect(mentionedAgents('See <!-- a ` b --> @Claude and ` here', OFFERED)).toEqual(['claude']);
        // A body nesting past 100 quotes and items is not read past that line, so any body reads in linear time.
        expect(mentionedAgents('- '.repeat(99) + '- @Claude', OFFERED)).toEqual(['claude']);
        expect(mentionedAgents('- '.repeat(100) + '- x\n@Claude', OFFERED)).toEqual([]);
        expect(mentionedAgents('- '.repeat(20000) + '@Claude', OFFERED)).toEqual([]);
        // A code span ends with its paragraph: a list item or a setext underline ends that too.
        expect(mentionedAgents('Use `retries\n- @Claude, then` too', OFFERED)).toEqual(['claude']);
        expect(mentionedAgents('Use `retries\n===\n@Lint bot, then` too', OFFERED)).toEqual(['lint']);
        // An ordinal other than 1 does not interrupt paragraph text, so the span runs on into it.
        expect(mentionedAgents('Ships in `v2\n2. @Lint bot` then @Claude', OFFERED)).toEqual(['claude']);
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
        // A code span over a line break in a list item keeps every later offset in place.
        const item = '- see `v2\n  2. x` and @cla';
        expect(mentionQuery(item, item.length)).toEqual({ start: item.length - 4, query: 'cla' });
    });

    it('offers the agents whose name starts with the query, ignoring case, and never a person', () => {
        expect(mentionOptions('', OFFERED).map((agent) => agent.id)).toEqual(['claude', 'claude-review', 'lint']);
        expect(mentionOptions('CLAUDE r', OFFERED).map((agent) => agent.id)).toEqual(['claude-review']);
        expect(mentionOptions('dana', OFFERED)).toEqual([]);
    });
});
