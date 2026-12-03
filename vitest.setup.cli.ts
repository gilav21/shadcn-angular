import { execFileSync } from 'node:child_process';

/**
 * Drops the repository-locating `GIT_*` variables before any CLI spec runs.
 *
 * Git exports `GIT_DIR` (and friends) to the hooks it runs, and `pre-push` runs
 * this whole suite. A spec that spawns `git init` in a temp directory with that
 * environment does not create a fixture: it re-initialises the repository
 * `GIT_DIR` names. From a worktree that is `.git/worktrees/<name>`, and the
 * re-init writes `core.bare = true` into the shared `.git/config`, breaking the
 * main checkout and every worktree. Enforced here for every spec, so no spec
 * has to remember it.
 *
 * The list is git's own (`rev-parse --local-env-vars`): GIT_DIR, GIT_WORK_TREE,
 * GIT_INDEX_FILE, GIT_COMMON_DIR, and the environment-injected config
 * (GIT_CONFIG_PARAMETERS, GIT_CONFIG_COUNT), which a hook passes on as well.
 * Identity and transport variables (GIT_AUTHOR_*, GIT_SSH_COMMAND,
 * GIT_CONFIG_GLOBAL) are left alone. Specs that read the real repository still
 * find it from their `cwd`.
 *
 * `CLI_GIT_ENV_STRIPPED` lets repo-hygiene.spec prove this file ran.
 */
if (Object.keys(process.env).some((key) => key.startsWith('GIT_'))) {
    const localEnvVars = execFileSync('git', ['rev-parse', '--local-env-vars'], { encoding: 'utf8' })
        .split(/\r?\n/)
        .filter(Boolean);
    for (const key of localEnvVars) {
        delete process.env[key];
    }
}
process.env['CLI_GIT_ENV_STRIPPED'] = '1';
