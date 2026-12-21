import { describe, expect, it } from 'vitest';
import { applySuggestion } from './diff-review';
import { checkReviewFormat } from './diff-review-format';
import { GITLAB_REVIEW_FORMAT, gitlabReviewFormat, type GitLabDiscussion, type GitLabNote, type GitLabPosition, type GitLabUser } from './diff-review-gitlab';
import { CART, CART_CTX, CART_PATH, CENTS, OLD_CART, VIEWER_THREADS, at, byThread } from './diff-review-host-fixtures';

const DANA: GitLabUser = { id: 4521, username: 'dana', name: 'Dana Levi', avatar_url: 'https://gitlab.example.com/uploads/-/system/user/avatar/4521/avatar.png' };
const BOT: GitLabUser = { id: 9001, username: 'project_42_bot_3f1c', name: 'Review bot', avatar_url: null, bot: true };

const SHAS = { base_sha: 'b5d6e7b1613fca24d250fa8e5bc7bcc3dd6002ef', start_sha: '7c9c2ead8a320fb7ba0b4e234bd9529a2614e306', head_sha: '4803c71e6b1833ca72b8b26ef2ecd5adc8a38031' };
const PATHS = { position_type: 'text' as const, old_path: CART_PATH, new_path: CART_PATH };
const FILE_HASH = '588440f66559714280628a4f9799f0c4eb880a4a';

/** An unchanged line has both numbers; an added one only `new_line`, a removed one only `old_line`. */
const unchanged = (line: number): GitLabPosition => ({ ...SHAS, ...PATHS, old_line: line, new_line: line });
const removed = (line: number): GitLabPosition => ({ ...SHAS, ...PATHS, old_line: line, new_line: null });
const range = (start: number, end: number): GitLabPosition => ({
    ...SHAS,
    ...PATHS,
    old_line: end,
    new_line: end,
    line_range: {
        start: { line_code: `${FILE_HASH}_${start}_${start}`, type: 'new', old_line: start, new_line: start },
        end: { line_code: `${FILE_HASH}_${end}_${end}`, type: 'new', old_line: end, new_line: end },
    },
});

const note = (fields: Partial<GitLabNote> & Pick<GitLabNote, 'id' | 'body' | 'author' | 'created_at'>): GitLabNote => ({
    type: 'DiffNote',
    system: false,
    resolvable: true,
    resolved: false,
    ...fields,
});

/** A real-shaped review: a conversation with a system note, an agent's suggestions (one applied, one that does not fit), a resolved removed line, a range from a removed line to an unchanged one, and four discussions that cannot be read. */
const DISCUSSIONS: GitLabDiscussion[] = [
    {
        id: '6a9c1750b37d513a43987b574953fceb50b03ce7',
        individual_note: false,
        notes: [
            note({ id: 1126, position: unchanged(19), body: 'Should `remove` also clear the discount? @project_42_bot_3f1c', author: DANA, created_at: at(1) }),
            note({ id: 1127, position: unchanged(19), body: 'Yes: a line can carry a discount.', author: BOT, created_at: at(4) }),
            note({ id: 1128, position: unchanged(19), body: 'changed this line in [version 2 of the diff](#note_1128)', author: DANA, created_at: at(6), system: true, resolvable: false }),
        ],
    },
    {
        id: '87805b7c09016a7058e91bdbe7b29d1f284a39e6',
        individual_note: false,
        notes: [
            note({ id: 1130, position: range(15, 16), body: 'Floating-point money.\n\n```suggestion:-1+0\n' + CENTS + '\n```', author: BOT, created_at: at(2), suggestions: [{ id: 51, from_line: 15, to_line: 16, appliable: true, applied: false }] }),
            note({ id: 1131, position: range(15, 16), body: 'Or through the closing paren:\n```suggestion:-1+1\n' + CENTS + '\n    );\n```', author: DANA, created_at: at(5), suggestions: [{ id: 52, from_line: 15, to_line: 17, appliable: true, applied: false }] }),
            note({ id: 1132, position: range(15, 16), body: 'Revised, @dana:\n\n```suggestion:-1+0\n' + CART[14] + '\n        sumCents(this.lines()),\n```', author: BOT, created_at: at(7), suggestions: [{ id: 53, from_line: 15, to_line: 16, appliable: false, applied: true }] }),
        ],
    },
    {
        id: '3f2e44b0a6dd0e3c3fd4d0d2ec1b9c3c8cd5bd25',
        notes: [note({ id: 1140, position: removed(6), body: '`qty` is unclear.', author: DANA, created_at: at(3), resolved: true })],
    },
    {
        id: '0d1e5c3a9b7f4e2d8c6a1b3f5e7d9c0a2b4f6e8d',
        notes: [
            // From the removed line down to the unchanged one below it: the old side holds both.
            note({
                id: 1141,
                position: { ...SHAS, ...PATHS, old_line: 7, new_line: 7, line_range: { start: { type: 'old', old_line: 6, new_line: null }, end: { type: 'old', old_line: 7, new_line: 7 } } },
                body: 'Rename it in the closing brace comment too.',
                author: null,
                created_at: at(4),
            }),
        ],
    },
    { id: 'aa01', individual_note: true, notes: [note({ id: 1150, type: null, body: 'Looks good overall.', author: DANA, created_at: at(8) })] },
    { id: 'aa02', notes: [note({ id: 1151, position: { ...SHAS, ...PATHS, old_line: null, new_line: null }, body: 'No line.', author: DANA, created_at: at(8) })] },
    { id: 'aa05', notes: [note({ id: 1154, position: unchanged(19), body: 'Half a discussion.', author: DANA, created_at: at(8) }), null as unknown as GitLabNote] },
    { id: 'aa03', notes: [note({ id: 1152, position: unchanged(400), body: 'Past the end.', author: BOT, created_at: at(8) })] },
    {
        id: 'aa04',
        notes: [
            note({
                id: 1153,
                // From the removed line 6 to its replacement, the added line 6.
                position: { ...SHAS, ...PATHS, old_line: null, new_line: 6, line_range: { start: { type: 'old', old_line: 6, new_line: null }, end: { type: 'new', old_line: null, new_line: 6 } } },
                body: 'Across both sides.',
                author: DANA,
                created_at: at(8),
            }),
        ],
    },
];

describe('GitLab review format', () => {
    it('reads discussions, ranges, both sides, resolved state, -N+M suggestions and mentions', () => {
        const { threads, skipped } = GITLAB_REVIEW_FORMAT.read(DISCUSSIONS, CART_CTX);
        expect(threads.map((t) => [t.id.slice(0, 4), t.anchor.side, t.anchor.startLine, t.anchor.endLine, t.state])).toEqual([
            ['6a9c', 'new', 19, 19, 'open'],
            ['8780', 'new', 15, 16, 'open'],
            ['3f2e', 'old', 6, 6, 'resolved'],
            ['0d1e', 'old', 6, 7, 'open'],
        ]);
        const [talk, money, qty, brace] = threads;
        // A note from a deleted account reads as GitLab's Ghost User.
        expect([brace.anchor.text, brace.messages[0].author.name]).toEqual([OLD_CART.slice(5, 7).join('\n'), 'Ghost User']);
        // The system note is GitLab's, not a message.
        expect(talk.messages.map((m) => [m.id, m.author.kind, m.replyTo, m.mentions])).toEqual([
            ['1126', 'person', undefined, ['project_42_bot_3f1c']],
            ['1127', 'agent', undefined, undefined],
        ]);
        expect(talk.messages[1].author).toEqual({ id: 'project_42_bot_3f1c', name: 'Review bot', kind: 'agent', agent: { product: 'Review bot' } });
        expect(money.anchor.text).toBe(CART.slice(14, 16).join('\n'));
        expect(money.messages.map((m) => [m.id, m.replyTo, m.body, m.suggestion, m.mentions])).toEqual([
            ['1130', undefined, 'Floating-point money.', { text: CENTS, state: 'open' }, undefined],
            // -1+1 covers 15..17, not the thread's 15..16: kept as text, never applied to other lines.
            ['1131', undefined, 'Or through the closing paren:\n```suggestion:-1+1\n' + CENTS + '\n    );\n```', undefined, undefined],
            ['1132', undefined, 'Revised, @dana:', { text: CART[14] + '\n        sumCents(this.lines()),', state: 'accepted' }, ['dana']],
        ]);
        expect(qty.anchor.text).toBe(OLD_CART[5]);
        expect(skipped.map((s) => [(s.item as GitLabDiscussion).id, s.reason])).toEqual([
            ['aa02', 'the note has no line'],
            ['aa05', 'a note of the discussion is not a note'],
            ['aa03', 'lines 400..400 are not in src/app/cart.service.ts'],
            ['aa04', 'a range from the old side to the new one fits no single-side anchor'],
        ]);
    });

    it('marks a discussion GitLab left on another head outdated, when the app gives the current one', () => {
        const moved = DISCUSSIONS.slice(0, 2);
        const left = { ...moved[1], notes: moved[1].notes.map((n) => ({ ...n, position: { ...n.position, head_sha: '0b1a6f5c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f70' } })) };
        const outdated = (headSha?: string) => gitlabReviewFormat({ headSha }).read([moved[0], left], CART_CTX).threads.map((t) => t.outdated);
        expect(outdated(SHAS.head_sha)).toEqual([undefined, true]);
        expect(outdated()).toEqual([undefined, undefined]);
        // Its suggestion was for lines that are not these any more: there is nothing to accept.
        const [, thread] = gitlabReviewFormat({ headSha: SHAS.head_sha }).read([moved[0], left], CART_CTX).threads;
        expect(applySuggestion(CART_CTX.newText ?? '', { ...thread, messages: thread.messages.slice(0, 1) })).toBeUndefined();
    });

    it('passes the contract checker', () => {
        expect(checkReviewFormat(GITLAB_REVIEW_FORMAT, [{ name: 'cart review', data: DISCUSSIONS, ctx: CART_CTX, threads: 4, skipped: 4 }])).toEqual([]);
        expect(GITLAB_REVIEW_FORMAT.read([...DISCUSSIONS, null] as never, CART_CTX).skipped).toContainEqual({ item: null, reason: 'not a discussion' });
        // A discussion whose notes cannot be told apart is skipped with a reason, never dropped as another file's.
        const half = note({ id: 1155, position: unchanged(19), body: 'Half a discussion.', author: DANA, created_at: at(9) });
        const malformed = [
            { id: 'aa06', notes: [null, half] },
            { id: 'aa07', notes: { 0: half } },
        ];
        expect(GITLAB_REVIEW_FORMAT.read(malformed as never, CART_CTX).skipped.map((skip) => skip.reason)).toEqual([
            'a note of the discussion is not a note',
            'the notes of the discussion are not a list',
        ]);
    });

    it('writes viewer threads, listing what GitLab cannot hold', () => {
        const { data, dropped } = GITLAB_REVIEW_FORMAT.write!(VIEWER_THREADS, CART_CTX);
        // Without both file texts nothing could be anchored on re-reading: refused, not reported all dropped.
        expect(() => GITLAB_REVIEW_FORMAT.write!(VIEWER_THREADS, { path: CART_PATH, newText: CART_CTX.newText })).toThrow(RangeError);
        expect(byThread(dropped)).toEqual({
            't-total': ['anchor.columns', 'severity', 'messages.id', 'messages.author', 'messages.replyTo', 'messages.suggestion'],
            't-qty': ['messages.id', 'messages.body'],
            't-count': ['anchor.text', 'severity', 'outdated', 'messages.id', 'messages.author'],
        });
        const [money, qty] = data;
        expect(money.notes[0]).toMatchObject({
            body: 'Floating-point money. @dana, integer cents?\n\n```suggestion:-1+0\n' + CENTS + '\n```',
            author: { username: 'review-bot', bot: true },
            // Lines 15..16 are unchanged: GitLab needs both numbers for them.
            position: { new_line: 16, old_line: 16, line_range: { start: { type: 'old', new_line: 15, old_line: 15 }, end: { type: 'old', new_line: 16, old_line: 16 } } },
        });
        expect(qty.notes[0]).toMatchObject({ resolved: true, position: { old_line: 6 }, body: '`qty` was unclear; thanks for renaming it.\n\n@review-bot' });
        expect(qty.notes[0].position?.new_line).toBeUndefined();
    });

    it('keeps an agent and its model when the app says which user is which agent', () => {
        const format = gitlabReviewFormat({ agent: (user) => (user.username === 'review-bot' ? { product: 'Claude Code', model: 'Opus 5.5' } : undefined) });
        expect(format.write!(VIEWER_THREADS, CART_CTX).dropped.filter((drop) => drop.field === 'messages.author')).toEqual([]);
    });
});
