import { describe, expect, it } from 'vitest';
import type { DiffThread } from './diff-review';
import { buildAuthor, checkReviewFormat } from './diff-review-format';
import { CART_CTX, CART_LINES, reviewTime } from './diff-review-fixtures';
import { sarifFormat, type SarifLog, type SarifResult, type SarifRule } from './diff-review-sarif';

const FORMAT = sarifFormat({ createdAt: reviewTime(30) });
const LABEL_LINE = CART_LINES[19];
/** The `'€ 🛒 '` literal on line 20: 7 UTF-16 code units, 6 code points. */
const LITERAL = LABEL_LINE.indexOf("'");

/** A real-shaped log: an ESLint run in UTF-16 columns, a CodeQL run in code points. */
const LOG: SarifLog = {
    version: '2.1.0',
    $schema: 'https://docs.oasis-open.org/sarif/sarif/v2.1.0/errata01/os/schemas/sarif-schema-2.1.0.json',
    runs: [
        {
            tool: { driver: { name: 'ESLint', version: '9.17.0', informationUri: 'https://eslint.org', rules: [{ id: 'no-unused-vars', helpUri: 'https://eslint.org/docs/latest/rules/no-unused-vars' }] } },
            columnKind: 'utf16CodeUnits',
            invocations: [{ startTimeUtc: '2026-12-11T09:58:02Z', endTimeUtc: '2026-12-11T09:58:12Z' }],
            results: [
                {
                    ruleId: 'no-unused-vars',
                    ruleIndex: 0,
                    level: 'warning',
                    message: { text: "'label' is assigned a value but never used." },
                    locations: [{ physicalLocation: { artifactLocation: { uri: 'src/app/cart.service.ts', uriBaseId: '%SRCROOT%' }, region: { startLine: 20, startColumn: 15, endLine: 20, endColumn: 20 } } }],
                    fixes: [
                        {
                            description: { text: 'Rename and inline' },
                            artifactChanges: [
                                {
                                    artifactLocation: { uri: 'src/app/cart.service.ts' },
                                    replacements: [
                                        { deletedRegion: { startLine: 20, startColumn: 15, endColumn: 20 }, insertedContent: { text: 'item' } },
                                        { deletedRegion: { startLine: 20, startColumn: 17, endColumn: 25 }, insertedContent: { text: 'x' } },
                                    ],
                                },
                            ],
                        },
                        { description: { text: 'Remove the unused variable' }, artifactChanges: [{ artifactLocation: { uri: 'src/app/cart.service.ts' }, replacements: [{ deletedRegion: { startLine: 20, startColumn: 1, endLine: 21, endColumn: 1 } }] }] }],
                },
                {
                    ruleId: 'prefer-readonly',
                    level: 'note',
                    message: { text: 'Mark `count` readonly.' },
                    locations: [{ physicalLocation: { artifactLocation: { uri: 'file:///home/ci/work/shop/src/app/cart.service.ts' }, region: { startLine: 13 } } }],
                    suppressions: [{ kind: 'inSource' }],
                },
                { ruleId: 'no-console', level: 'warning', message: { text: 'Unexpected console statement.' }, locations: [{ physicalLocation: { artifactLocation: { uri: 'src/app/product.ts' }, region: { startLine: 3 } } }] },
                { ruleId: 'max-len', level: 'warning', message: { text: 'Line too long.' }, locations: [{ physicalLocation: { artifactLocation: { uri: 'src/app/cart.service.ts' }, region: { startLine: 400 } } }] },
                {
                    ruleId: 'lines-between-class-members',
                    level: 'warning',
                    message: { text: 'Expected a blank line after the class body.' },
                    locations: [{ physicalLocation: { artifactLocation: { uri: 'src/app/cart.service.ts' }, region: { startLine: 22, startColumn: 1, endColumn: 6 } } }],
                    fixes: [
                        { artifactChanges: [{ artifactLocation: { uri: 'src/app/cart.service.ts' }, replacements: [{ deletedRegion: { startLine: 22, startColumn: 1, endLine: 24, endColumn: 1 }, insertedContent: { text: '    }\n\n}\n' } }] }] },
                        { artifactChanges: [{ artifactLocation: { uri: 'src/app/cart.service.ts' }, replacements: [{ deletedRegion: { startLine: 22, startColumn: 6, endColumn: 6 }, insertedContent: { text: '\n' } }] }] },
                    ],
                },
                { ruleId: 'no-var', kind: 'pass', message: { text: 'No var.' }, locations: [{ physicalLocation: { artifactLocation: { uri: 'src/app/cart.service.ts' }, region: { startLine: 11 } } }] },
                // Another package's file of the same name, in a monorepo.
                { ruleId: 'max-len', level: 'warning', message: { text: 'Line too long.' }, locations: [{ physicalLocation: { artifactLocation: { uri: 'packages/admin/src/app/cart.service.ts' }, region: { startLine: 3 } } }] },
                { ruleId: 'no-debugger', level: 'error', message: { text: 'Unexpected debugger.' }, locations: [{ physicalLocation: { artifactLocation: { uri: 'src/app/cart.service.ts' }, region: { charOffset: 120, charLength: 8 } } }] },
                { ruleId: 'no-undef', level: 'error', locations: [{ physicalLocation: { artifactLocation: { uri: 'src/app/cart.service.ts' }, region: { startLine: 3 } } }] } as unknown as SarifResult,
            ],
        },
        {
            tool: {
                driver: {
                    name: 'CodeQL',
                    semanticVersion: '2.20.1',
                    rules: [
                        { id: 'js/string-concat', defaultConfiguration: { level: 'note' }, messageStrings: { default: { text: 'Legacy concatenation check.' } } },
                        {
                            id: 'js/string-concat',
                            helpUri: 'https://codeql.github.com/codeql-query-help/javascript/js-string-concat',
                            defaultConfiguration: { level: 'error' },
                            messageStrings: { default: { text: 'String concatenation with {0}; use a template, not {{0}}.' } },
                        },
                    ],
                },
            },
            columnKind: 'unicodeCodePoints',
            // §3.4.4: the artifact sits under SRC, which sits under REPO.
            originalUriBaseIds: { REPO: { uri: 'file:///home/ci/work/shop' }, SRC: { uri: 'src/', uriBaseId: 'REPO' } },
            artifacts: [{ location: { uri: 'app/cart.service.ts', uriBaseId: 'SRC' } }],
            results: [
                {
                    ruleId: 'js/string-concat',
                    rule: { id: 'js/string-concat', index: 1 },
                    guid: '5d1c3f8e-9a51-4b0e-8f3c-2a7d64b1e9c0',
                    message: { id: 'default', arguments: ['`sku`'] },
                    locations: [{ physicalLocation: { artifactLocation: { index: 0 }, region: { startLine: 20, startColumn: LITERAL + 1, endColumn: LITERAL + 7 } } }],
                    fixes: [
                        {
                            artifactChanges: [
                                { artifactLocation: { index: 0 }, replacements: [{ deletedRegion: { startLine: 20, startColumn: LITERAL + 1, endColumn: LITERAL + 13 }, insertedContent: { text: '`€ 🛒 ${sku}`' } }] },
                            ],
                        },
                    ],
                },
                {
                    ruleId: 'js/float-money',
                    kind: 'review',
                    baselineState: 'absent',
                    message: { markdown: 'Money as **floating point**.', text: 'Money as floating point.' },
                    locations: [{ physicalLocation: { artifactLocation: { index: 0 }, region: { startLine: 16, startColumn: 44, endColumn: 62 } } }],
                    fixes: [{ artifactChanges: [{ artifactLocation: { index: 0 }, replacements: [{ deletedRegion: { charOffset: 410, charLength: 5 }, insertedContent: { text: 'cents' } }] }] }],
                },
                {
                    rule: { id: 'js/unused-import' },
                    level: 'warning',
                    message: { text: 'Unused import `signal`.' },
                    locations: [{ physicalLocation: { artifactLocation: { index: 0 }, region: { startLine: 1, startColumn: 32, endColumn: 38 } } }],
                    fixes: [{ artifactChanges: [{ artifactLocation: { uri: 'src/app/product.ts' }, replacements: [{ deletedRegion: { startLine: 1 } }] }] }],
                },
            ],
        },
    ],
};

const read = () => FORMAT.read(LOG, CART_CTX);
const thread = (id: string): DiffThread | undefined => read().threads.find((found) => found.id === id);

describe('sarifFormat', () => {
    it('passes the format contract on a real log', () => {
        expect(checkReviewFormat(FORMAT, [{ name: 'eslint + codeql', data: LOG, ctx: CART_CTX, threads: 6, skipped: 8 }])).toEqual([]);
        expect(FORMAT.read(null as never, CART_CTX)).toEqual({ threads: [], skipped: [{ item: null, reason: 'not a SARIF log' }] });
        const [run, ...others] = LOG.runs ?? [];
        const withNull = { ...LOG, runs: [{ ...run, results: [...(run.results ?? []), null] }, ...others] };
        expect(FORMAT.read(withNull as never, CART_CTX).skipped).toContainEqual({ item: null, reason: 'not a result' });
    });

    it('reads a result as an agent thread with the tool, the level, the message and the rule', () => {
        expect(thread('ESLint#1.2')).toEqual({
            id: 'ESLint#1.2',
            anchor: { side: 'new', startLine: 13, endLine: 13, text: CART_LINES[12] },
            severity: 'info',
            state: 'resolved',
            messages: [
                {
                    id: 'ESLint#1.2',
                    author: buildAuthor({ id: 'ESLint', name: 'ESLint', agent: { product: 'ESLint', model: '9.17.0' } }),
                    body: 'Mark `count` readonly.\n\nRule: `prefer-readonly`',
                    createdAt: '2026-12-11T09:58:12Z',
                },
            ],
        });
        expect(thread('5d1c3f8e-9a51-4b0e-8f3c-2a7d64b1e9c0')).toMatchObject({
            severity: 'error',
            messages: [{ body: 'String concatenation with `sku`; use a template, not {0}.\n\nRule: [`js/string-concat`](https://codeql.github.com/codeql-query-help/javascript/js-string-concat)', createdAt: reviewTime(30) }],
        });
        expect(thread('CodeQL#2.2')).toMatchObject({ state: 'resolved', messages: [{ body: 'Money as **floating point**.\n\nRule: `js/float-money`' }] });
        expect(thread('CodeQL#2.2')?.severity).toBeUndefined();
        // One suppression rejected or under review keeps the finding open, whatever the others say.
        const states = [[{ kind: 'inSource' }, { kind: 'external', status: 'rejected' }], [{ status: 'underReview' }], [{ status: 'accepted' }], []].map((suppressions) => {
            const result = { suppressions, message: { text: 'Bad.' }, locations: [{ physicalLocation: { artifactLocation: { uri: 'src/app/cart.service.ts' }, region: { startLine: 3 } } }] };
            return FORMAT.read({ version: '2.1.0', runs: [{ tool: { driver: { name: 'Lint' } }, results: [result as SarifResult] }] }, CART_CTX).threads[0].state;
        });
        expect(states).toEqual(['open', 'open', 'resolved', 'open']);
        expect(thread('CodeQL#2.3')?.messages[0].body).toBe('Unused import `signal`.\n\nRule: `js/unused-import`');
        // An id cannot end its code span, and so cannot add markdown of its own.
        const named = (ruleId: string): string | undefined => {
            const result: SarifResult = { ruleId, message: { text: 'Bad.' }, locations: [{ physicalLocation: { artifactLocation: { uri: 'src/app/cart.service.ts' }, region: { startLine: 3 } } }] };
            return FORMAT.read({ version: '2.1.0', runs: [{ tool: { driver: { name: 'Lint' } }, results: [result] }] }, CART_CTX).threads[0]?.messages[0].body;
        };
        expect(named('x` ![p](https://evil.test/t.png)\n\n`')).toBe('Bad.\n\nRule: `` x` ![p](https://evil.test/t.png) ` ``');
        // Only a web address is linked, with what would end the link early encoded.
        const helped = (helpUri: string): string | undefined => {
            const result: SarifResult = { ruleId: 'x', message: { text: 'Bad.' }, locations: [{ physicalLocation: { artifactLocation: { uri: 'src/app/cart.service.ts' }, region: { startLine: 3 } } }] };
            return FORMAT.read({ version: '2.1.0', runs: [{ tool: { driver: { name: 'Lint', rules: [{ id: 'x', helpUri }] } }, results: [result] }] }, CART_CTX).threads[0]?.messages[0].body;
        };
        expect(helped('javascript:alert(1)')).toBe('Bad.\n\nRule: `x`');
        expect(helped('https://lint.dev/a (b)')).toBe('Bad.\n\nRule: [`x`](https://lint.dev/a%20%28b%29)');
    });

    it('takes a rule from the extension its result names, and never one of another id', () => {
        const rule = (id: string, level: 'note' | 'error'): SarifRule => ({ id, helpUri: `https://rules.dev/${id}`, defaultConfiguration: { level } });
        const at = { locations: [{ physicalLocation: { artifactLocation: { uri: 'src/app/cart.service.ts' }, region: { startLine: 3 } } }], message: { text: 'Bad.' } };
        const results: SarifResult[] = [
            { ...at, ruleId: 'js/xss', rule: { id: 'js/xss', index: 1, toolComponent: { index: 0 } } },
            { ...at, rule: { id: 'js/xss', toolComponent: { name: 'codeql/javascript-queries' } } },
            // The driver's rule at that index is another one: its level and page are not this result's.
            { ...at, ruleId: 'own/unlisted', ruleIndex: 0 },
            { ...at, ruleId: 'own/first/2', ruleIndex: 0 },
            { ...at, ruleId: 'own/first/3' },
            { ...at, ruleId: 'own/first' },
        ];
        const log: SarifLog = {
            version: '2.1.0',
            runs: [{ tool: { driver: { name: 'CodeQL', rules: [rule('own/first', 'note')] }, extensions: [{ name: 'codeql/javascript-queries', rules: [rule('js/sqli', 'note'), rule('js/xss', 'error')] }] }, results }],
        };
        const { threads } = FORMAT.read(log, CART_CTX);
        expect(threads.map((found) => [found.severity, /https:[^)]*/.exec(found.messages[0].body)?.[0]])).toEqual([
            ['error', 'https://rules.dev/js/xss'],
            ['error', 'https://rules.dev/js/xss'],
            ['warning', undefined],
            ['info', 'https://rules.dev/own/first'],
            ['info', 'https://rules.dev/own/first'],
            ['info', 'https://rules.dev/own/first'],
        ]);
        // One long rule text, repeated for every result, would fill the memory.
        const long = { ...rule('long', 'error'), messageStrings: { default: { text: 'x'.repeat(1_000_000) } } };
        const repeated = Array.from({ length: 2_000 }, () => ({ ...at, ruleId: 'long', message: { id: 'default' } }));
        const kept = FORMAT.read({ version: '2.1.0', runs: [{ tool: { driver: { name: 'Lint', rules: [long] } }, results: repeated }] }, CART_CTX);
        expect([kept.threads.length > 10, kept.threads.length < 100]).toEqual([true, true]);
        expect(kept.skipped.at(-1)?.reason).toContain('what came after is left out');
        // Every result under one endless base address: read as one the run does not give, not walked for each.
        const base = { SRC: { uri: `file:///${'a/'.repeat(1_000_000)}` } };
        const elsewhere = Array.from({ length: 20_000 }, () => ({ message: { text: 'Bad.' }, locations: [{ physicalLocation: { artifactLocation: { uri: 'src/app/cart.service.ts', uriBaseId: 'SRC' }, region: { startLine: 3 } } }] }));
        expect(FORMAT.read({ version: '2.1.0', runs: [{ tool: { driver: { name: 'Lint' } }, originalUriBaseIds: base, results: elsewhere }] }, CART_CTX).threads).toHaveLength(20_000);
        // Each result's own placeholders, a hundred times what the log holds.
        const filled = Array.from({ length: 2_000 }, () => ({ ...at, message: { text: '{0}'.repeat(183), arguments: ['x'.repeat(546)] } }));
        const grown = FORMAT.read({ version: '2.1.0', runs: [{ tool: { driver: { name: 'Lint' } }, results: filled }] }, CART_CTX);
        expect([grown.threads.length > 100, grown.threads.length < 600]).toEqual([true, true]);
        // A long chain of bases, put together for every result, even one about another file.
        const chain = Object.fromEntries(Array.from({ length: 8 }, (...[, i]) => [`B${i}`, { uri: 'a/'.repeat(4_000), uriBaseId: `B${i + 1}` }]));
        const chained = Array.from({ length: 50_000 }, () => ({ message: { text: 'Bad.' }, locations: [{ physicalLocation: { artifactLocation: { uri: 'x.ts', uriBaseId: 'B0' }, region: { startLine: 3 } } }] }));
        const far = FORMAT.read({ version: '2.1.0', runs: [{ tool: { driver: { name: 'Lint' } }, originalUriBaseIds: chain, results: chained }] }, CART_CTX);
        expect([far.threads.length, far.skipped.length]).toEqual([0, 1]);
        // As many rules as results, each named by id alone.
        const many = Array.from({ length: 40_000 }, (...[, i]) => `r${i}`);
        const run = { tool: { driver: { name: 'Lint', rules: many.map((id) => rule(id, 'error')) } }, results: many.map((ruleId) => ({ ...at, ruleId })) };
        expect(FORMAT.read({ version: '2.1.0', runs: [run] }, CART_CTX).threads.every((found) => found.severity === 'error')).toBe(true);
    });

    it('shows a plain-text message as written, and its links to log locations as their text', () => {
        const bodyOf = (message: SarifResult['message']): string | undefined => {
            const result: SarifResult = { message, locations: [{ physicalLocation: { artifactLocation: { uri: 'src/app/cart.service.ts' }, region: { startLine: 3 } } }] };
            return FORMAT.read({ version: '2.1.0', runs: [{ tool: { driver: { name: 'CodeQL' } }, results: [result] }] }, CART_CTX).threads[0]?.messages[0].body;
        };
        expect(bodyOf({ text: "Type 'List<String>' of `a<b>` and '__proto__' is unchecked in user_id." })).toBe("Type 'List\\<String>' of `a<b>` and '\\_\\_proto\\_\\_' is unchecked in user_id.");
        expect(bodyOf({ text: 'This depends on a [user-provided value](1), see [the *docs*](https://codeql.github.com/x).' })).toBe(
            'This depends on a user-provided value, see [the \\*docs\\*](https://codeql.github.com/x).',
        );
        // A bracket in a label cannot end it, and an `!` before a link does not make it an image.
        expect(bodyOf({ text: 'See ![a \\[b\\] c](https://codeql.github.com/x)!' })).toBe('See \\![a \\[b\\] c](https://codeql.github.com/x)!');
        // A few placeholders and one long argument would fill the memory.
        expect(bodyOf({ text: '{0}'.repeat(3), arguments: ['x'.repeat(50_000)] })).toBeUndefined();
        expect(bodyOf({ text: '{0}'.repeat(3), arguments: ['ab'] })).toBe('ababab');
        expect(bodyOf({ text: 'Two problems:\n- unused\n1. shadowed\n\n    # not a heading' })).toBe('Two problems:  \n\\- unused  \n1\\. shadowed\n\n   \\# not a heading');
        expect(bodyOf({ markdown: 'A **[value](2)** and [docs](https://codeql.github.com/x).', text: 'plain' })).toBe('A **value** and [docs](https://codeql.github.com/x).');
    });

    it('matches an absolute path under the root given, by its end without one', () => {
        expect(read().threads.map((found) => found.id)).toContain('ESLint#1.2');
        const ids = (root: string) => sarifFormat({ root }).read(LOG, CART_CTX).threads.map((found) => found.id);
        expect(ids('file:///home/ci/work/shop/')).toContain('ESLint#1.2');
        expect(ids('/home/ci/work/shop')).toContain('ESLint#1.2');
        expect(ids('/home/ci/work/shop/packages/admin')).not.toContain('ESLint#1.2');
        expect(ids('/home/ci/work/shop')).toContain('CodeQL#2.2');
    });

    it('converts columns from the run unit, and widens the anchor to hold a fix', () => {
        expect(thread('CodeQL#2.2')?.anchor).toMatchObject({ startLine: 16, startColumn: 43, endColumn: 61 });
        expect(thread('5d1c3f8e-9a51-4b0e-8f3c-2a7d64b1e9c0')).toMatchObject({
            anchor: { side: 'new', startLine: 20, endLine: 20, text: LABEL_LINE },
            messages: [{ suggestion: { state: 'open', text: '        const label = `€ 🛒 ${sku}`;' } }],
        });
        expect(thread('ESLint#1.1')).toMatchObject({ anchor: { startLine: 20, endLine: 20, text: LABEL_LINE }, severity: 'warning', messages: [{ suggestion: { state: 'open', text: '' } }] });
        expect(thread('ESLint#1.1')?.anchor.startColumn).toBeUndefined();
        expect(thread('ESLint#1.5')).toMatchObject({ anchor: { startLine: 22, endLine: 23 }, messages: [{ suggestion: { text: '    }\n\n}' } }] });
    });

    it('keeps the issue columns when no fix needs more, in code points too', () => {
        const codeql = LOG.runs?.[1];
        const concat = codeql?.results?.[0];
        if (!codeql || !concat) throw new Error('the log has a CodeQL run');
        const noFix: SarifLog = { ...LOG, runs: [{ ...codeql, results: [{ ...concat, fixes: [] }] }] };
        expect(FORMAT.read(noFix, CART_CTX).threads[0].anchor).toMatchObject({ startColumn: LITERAL, endColumn: LITERAL + 7 });
        // A fix that changes nothing is skipped as that, not as a fix for another file.
        const emptyFix: SarifLog = { ...LOG, runs: [{ ...codeql, results: [{ ...concat, fixes: [{ description: { text: 'n/a' }, artifactChanges: [] }] }] }] };
        expect(FORMAT.read(emptyFix, CART_CTX).skipped.map((skip) => skip.reason)).toEqual(['fix has no changes']);
        expect(read().skipped.map((skip) => skip.reason)).toEqual([
            'fix for ESLint#1.1 cannot be shown as a suggestion on its lines',
            'result region is not in the file',
            'alternative fix for ESLint#1.5 not shown',
            'a pass result is not a finding',
            'result region is given only by character offsets, which are not read',
            'result has no message',
            'fix region is given only by character offsets, which are not read',
            'fix changes another file',
        ]);
    });
});
