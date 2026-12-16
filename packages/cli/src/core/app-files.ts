import path from 'node:path';
import fs from 'fs-extra';

/** Never the app's own source. `.history` is where an editor keeps old copies of it. */
const APP_SKIP_DIRS: ReadonlySet<string> = new Set([
    'node_modules', 'dist', '.git', '.angular', 'coverage', '.vscode', '.history',
]);

/**
 * Every file under `root` whose name `accept` takes. A directory below it with a `.git` of its own
 * is another checkout (a worktree, a submodule): not this app's to read or rewrite.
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
        if (dir !== root && entries.some((entry) => entry.name === '.git')) return;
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
