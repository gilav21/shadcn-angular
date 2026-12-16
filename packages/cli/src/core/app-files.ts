import path from 'node:path';
import fs from 'fs-extra';

/** Never the app's own source. `.history` is where an editor keeps old copies of it. */
const APP_SKIP_DIRS: ReadonlySet<string> = new Set([
    'node_modules', 'dist', '.git', '.angular', 'coverage', '.vscode', '.history',
]);

/**
 * Whether `pointer`, a nested `.git`, is a worktree's: a file naming a folder under a repository's
 * `worktrees`. A clone's is a directory and a submodule's names a folder under `modules`.
 */
async function isWorktree(pointer: string): Promise<boolean> {
    try {
        return /[\\/]worktrees[\\/][^\\/]+$/.test((await fs.readFile(pointer, 'utf-8')).trim());
    } catch {
        return false;
    }
}

/**
 * Every file under `root` whose name `accept` takes. A git worktree below it is a second copy of a
 * repository, not this app's to read or rewrite.
 */
export async function walkAppFiles(
    root: string, accept: (name: string) => boolean, skip: (dir: string) => boolean = () => false,
): Promise<string[]> {
    const out: string[] = [];
    const walk = async (dir: string): Promise<void> => {
        let entries: fs.Dirent[];
        try {
            entries = await fs.readdir(dir, { withFileTypes: true });
        } catch {
            return; // unreadable dir — skip
        }
        const nestedGit = dir !== root && entries.some((entry) => entry.name === '.git');
        if (nestedGit && await isWorktree(path.join(dir, '.git'))) return;
        for (const entry of entries) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) {
                if (!APP_SKIP_DIRS.has(entry.name) && !skip(full)) await walk(full);
            } else if (accept(entry.name)) {
                out.push(full);
            }
        }
    };
    await walk(root);
    return out;
}
