import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { REPO_LOCAL_GIT_ENV, stripRepoLocalGitEnv } from './git-env-lib.js';

describe('stripRepoLocalGitEnv', () => {
    it('removes what a pre-push hook in a worktree exports and keeps the developer’s own git settings', () => {
        const env: NodeJS.ProcessEnv = {
            GIT_DIR: 'D:/repo/.git/worktrees/agent-x',
            GIT_INDEX_FILE: 'D:/repo/.git/worktrees/agent-x/index',
            GIT_COMMON_DIR: 'D:/repo/.git',
            GIT_WORK_TREE: 'D:/repo/.claude/worktrees/agent-x',
            GIT_CONFIG_PARAMETERS: "'core.autocrlf'='false'",
            GIT_EXEC_PATH: 'C:/Program Files/Git/mingw64/libexec/git-core',
            GIT_AUTHOR_NAME: 'Dev',
            GIT_SSH_COMMAND: 'ssh -i ~/.ssh/key',
            PATH: '/usr/bin',
        };

        stripRepoLocalGitEnv(env);

        expect(env).toEqual({
            GIT_EXEC_PATH: 'C:/Program Files/Git/mingw64/libexec/git-core',
            GIT_AUTHOR_NAME: 'Dev',
            GIT_SSH_COMMAND: 'ssh -i ~/.ssh/key',
            PATH: '/usr/bin',
        });
    });

    it('names exactly the variables this git treats as repository-local', () => {
        const fromGit = execFileSync('git', ['rev-parse', '--local-env-vars'], { encoding: 'utf8' })
            .split(/\r?\n/)
            .filter(Boolean);
        expect(new Set(REPO_LOCAL_GIT_ENV)).toEqual(new Set(fromGit));
    });
});
