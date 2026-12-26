/**
 * Prints, as JSON, the specs and stories a diff can reach (`affected-lib.ts`).
 *
 *   tsx packages/cli/scripts/affected.ts --since <ref>   # what the branch adds
 *   tsx packages/cli/scripts/affected.ts                 # the staged set
 */
import { execFileSync } from 'node:child_process';
import { selectAffected } from './affected-lib';

const since = process.argv[process.argv.indexOf('--since') + 1];
const range = process.argv.includes('--since') ? [`${since}...HEAD`] : ['--cached'];
// Deletions count: a removed file is exactly what the import graph cannot follow.
const changed = execFileSync('git', ['diff', '--name-only', '--no-renames', ...range], { encoding: 'utf8' })
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean);

process.stdout.write(JSON.stringify(selectAffected(changed, process.cwd())));
