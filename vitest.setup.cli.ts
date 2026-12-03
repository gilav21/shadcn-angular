/**
 * Drops every inherited `GIT_*` variable before any CLI spec runs.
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
 * Specs that read the real repository still find it from their `cwd`.
 */
for (const key of Object.keys(process.env)) {
    if (key.startsWith('GIT_')) {
        delete process.env[key];
    }
}
