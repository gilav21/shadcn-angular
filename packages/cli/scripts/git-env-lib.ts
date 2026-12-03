/**
 * The variables git treats as local to one repository, exactly as
 * `git rev-parse --local-env-vars` prints them. A git hook exports these to
 * everything it runs; a child `git` that inherits them works on the hook's
 * repository instead of the one in its `cwd`.
 */
export const REPO_LOCAL_GIT_ENV: readonly string[] = [
    'GIT_ALTERNATE_OBJECT_DIRECTORIES',
    'GIT_CONFIG',
    'GIT_CONFIG_PARAMETERS',
    'GIT_CONFIG_COUNT',
    'GIT_OBJECT_DIRECTORY',
    'GIT_DIR',
    'GIT_WORK_TREE',
    'GIT_IMPLICIT_WORK_TREE',
    'GIT_GRAFT_FILE',
    'GIT_INDEX_FILE',
    'GIT_NO_REPLACE_OBJECTS',
    'GIT_REPLACE_REF_BASE',
    'GIT_PREFIX',
    'GIT_SHALLOW_FILE',
    'GIT_COMMON_DIR',
];

/**
 * Deletes every repository-local git variable from `env` in place. Identity,
 * transport and global-config variables (GIT_AUTHOR_*, GIT_SSH_COMMAND,
 * GIT_CONFIG_GLOBAL) are kept.
 */
export function stripRepoLocalGitEnv(env: NodeJS.ProcessEnv): void {
    for (const key of REPO_LOCAL_GIT_ENV) {
        delete env[key];
    }
}
