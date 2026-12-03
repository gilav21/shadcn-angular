import { stripRepoLocalGitEnv } from './packages/cli/scripts/git-env-lib';

/**
 * Drops the repository-local `GIT_*` variables before any CLI spec runs.
 *
 * Git exports `GIT_DIR` (and friends) to the hooks it runs, and `pre-push` runs
 * this whole suite. A spec that spawns `git init` in a temp directory with that
 * environment does not create a fixture: it re-initialises the repository
 * `GIT_DIR` names. From a worktree that is `.git/worktrees/<name>`, and the
 * re-init writes `core.bare = true` into the shared `.git/config`, breaking the
 * main checkout and every worktree. Enforced here for every spec, so no spec
 * has to remember it. Specs that read the real repository still find it from
 * their `cwd`.
 *
 * `CLI_GIT_ENV_STRIPPED` lets repo-hygiene.spec prove this file ran.
 */
stripRepoLocalGitEnv(process.env);
process.env['CLI_GIT_ENV_STRIPPED'] = '1';
