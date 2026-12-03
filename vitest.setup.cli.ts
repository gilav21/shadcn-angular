import { execFileSync } from 'node:child_process';

/**
 * Drops the repository-locating `GIT_*` variables before any CLI spec runs.
 *
 * Git exports `GIT_DIR` (and friends) to the hooks it runs, and `pre-push` runs
 * this whole suite. A spec that spawns `git init` in a temp directory with that
 * environment does not create a fixture: it re-initialises the repository
 * `GIT_DIR` names. From a worktree that is `.git/worktrees/<name>`, and the
 * re-init writes `core.bare = true` into the shared `.git/config`, breaking the
 * main checkout and every worktree. It slipped in three times, one spec at a
 * time (tree-hash, migrate-core, release-package-flow), so it is enforced here
 * for every spec rather than remembered per spec.
 *
 * The list is git's own (`rev-parse --local-env-vars`: GIT_DIR, GIT_WORK_TREE,
 * GIT_INDEX_FILE, GIT_COMMON_DIR, GIT_CONFIG_PARAMETERS, …), so a developer's
 * identity, transport and global-config variables are left alone. Specs that
 * read the real repository still find it from their `cwd`.
 */
const localEnvVars = execFileSync('git', ['rev-parse', '--local-env-vars'], { encoding: 'utf8' })
    .split(/\r?\n/)
    .filter(Boolean);

for (const key of localEnvVars) {
    delete process.env[key];
}
