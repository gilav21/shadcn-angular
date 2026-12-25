// Asks `packages/cli/scripts/affected.ts` which specs and stories the diff can
// reach. It runs under tsx, the gate scripts under plain node, hence the hop.
import { execFileSync } from 'node:child_process';

/**
 * @param {string | null} since base ref, or null for the staged set
 * @returns {{ tests: string[] | 'all', stories: string[] | 'all' }}
 */
export function affectedBy(since) {
  const args = ['node_modules/tsx/dist/cli.mjs', 'packages/cli/scripts/affected.ts'];
  if (since) args.push('--since', since);
  return JSON.parse(execFileSync(process.execPath, args, { encoding: 'utf8' }));
}
