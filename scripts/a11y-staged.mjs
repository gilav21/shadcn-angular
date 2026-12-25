// Scoped a11y gate — runs the axe (a11y) Storybook pass over ONLY the
// components the diff touches. The pre-push hook runs it with `--since
// <merge-base>`; run it by hand without arguments to audit the staged set.
//
// Why scoped: the full pass is minutes of browser time on top of the Storybook
// boot. Paying that on every push is the fastest known route to
// `git push --no-verify` becoming muscle memory.
//
// Which stories run is decided by the imports (`affected.ts`): a shared lib
// file audits the stories that load it, not every story. Stylesheets, the
// Storybook config and anything imports cannot trace run the full pass.
//
// The axe assertion itself is never weakened — this only selects WHICH stories
// are audited. See .storybook/test-runner.ts.
import { spawnSync } from 'node:child_process';
import { basename } from 'node:path';
import { affectedBy } from './affected-selection.mjs';

const RUNNER = 'scripts/test-storybook.mjs';
/** Past this the patterns no longer fit a Windows command line. */
const MAX_SCOPED_STORIES = 100;

function escapeRegex(value) {
  return value.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Jest `testPathPattern` regexes selecting `stories` by file name —
 * ONE pattern per story file, because jest ORs its positional patterns together.
 *
 * Deliberately not a single `(a|b|c)` alternation: `@storybook/test-runner`
 * re-invokes jest through a shell, so on Windows cmd.exe reads the `|` as a PIPE
 * and the run dies with "The system cannot find the path specified" / "'b.stories.ts)$'
 * is not recognized as an internal or external command". Quoting cannot save it
 * (the arg is re-expanded a second time), so the patterns are kept free of cmd
 * metacharacters instead. Both path separators are accepted so one pattern works
 * on every platform.
 */
const storyPatterns = (stories) => stories.map((story) => `[/\\\\]${escapeRegex(basename(story))}$`);

function runAxe(runnerArgs, label) {
  console.log(`[a11y-staged] ${label}`);
  const started = Date.now();
  const result = spawnSync(process.execPath, [RUNNER, ...runnerArgs], {
    stdio: 'inherit',
    env: { ...process.env, STORYBOOK_A11Y: '1' },
  });
  console.log(`[a11y-staged] axe finished in ${Math.round((Date.now() - started) / 1000)}s.`);
  return result.status ?? 1;
}

const sinceIndex = process.argv.indexOf('--since');
const { stories } = affectedBy(sinceIndex === -1 ? null : process.argv[sinceIndex + 1]);

if (stories === 'all' || stories.length > MAX_SCOPED_STORIES) {
  process.exit(runAxe([], 'the diff reaches too much to scope — running the FULL axe pass.'));
}

if (stories.length === 0) {
  console.log('[a11y-staged] the diff reaches no story — axe skipped.');
  process.exit(0);
}

process.exit(runAxe(storyPatterns(stories), `axe for ${stories.length} story file(s).`));
