// Shared half of the three `gen-*-baselines.mjs` generators: mining git history
// and folding the result into a generated file. The generators supply only the
// runtime's own canonical hash (from the built CLI) and the file header.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const UI = 'packages/components/ui/';
const LIB = 'packages/components/lib/';
const UTILS_TEMPLATE_PATH = 'packages/cli/src/templates/utils.ts';

const git = (repoRoot, args, input) =>
    execFileSync('git', ['-C', repoRoot, ...args], { input, maxBuffer: 1 << 30 });

/**
 * `<blob> <path>` for every file version that a commit reachable from `HEAD`
 * introduced. Other branches are not read: content that never shipped must not
 * read as library-authored. A hash is kept for good, so run the generators on a
 * commit whose history is the one that ships.
 *
 * One log over the whole history, filtered here. Walking path by path lets git
 * simplify history, which hid a released version behind a merge.
 */
function historicalVersions(repoRoot, isWanted) {
    const log = git(repoRoot, [
        '-c', 'core.quotePath=false',
        'log', 'HEAD', '--root', '--raw', '--no-abbrev', '--no-renames',
        '--diff-merges=separate', '--pretty=format:',
    ]).toString('utf-8');

    const versions = new Set();
    for (const line of log.split('\n')) {
        if (!line.startsWith(':')) continue;
        const [meta, path] = line.split('\t');
        const [, newMode, , blob] = meta.split(' ');
        // Regular files only: a deletion has mode 000000, a submodule no blob.
        if (newMode.startsWith('100') && isWanted(path)) versions.add(`${blob} ${path}`);
    }
    return [...versions].map((version) => {
        const space = version.indexOf(' ');
        return { blob: version.slice(0, space), path: version.slice(space + 1) };
    });
}

/** Contents of many blobs through one `git cat-file --batch` process. */
function readBlobs(repoRoot, blobs) {
    const contents = new Map();
    if (blobs.length === 0) return contents;
    const out = git(repoRoot, ['cat-file', '--batch'], `${blobs.join('\n')}\n`);
    let at = 0;
    for (const blob of blobs) {
        const eol = out.indexOf('\n', at);
        const header = out.subarray(at, eol).toString('utf-8');
        const [, type, size] = header.split(' ');
        if (type !== 'blob') throw new Error(`git cat-file could not read a blob: ${header}`);
        const end = eol + 1 + Number(size);
        contents.set(blob, out.subarray(eol + 1, end).toString('utf-8'));
        at = end + 1;
    }
    return contents;
}

/** Few enough that one batch of file contents stays far below the process buffer. */
const BLOBS_PER_BATCH = 500;

/** Every distinct historical `{ path, content }` of the files `isWanted` accepts. */
function* historicalFiles(repoRoot, isWanted) {
    const versions = historicalVersions(repoRoot, isWanted);
    for (let at = 0; at < versions.length; at += BLOBS_PER_BATCH) {
        const batch = versions.slice(at, at + BLOBS_PER_BATCH);
        const contents = readBlobs(repoRoot, [...new Set(batch.map((v) => v.blob))]);
        for (const { blob, path } of batch) yield { path, content: contents.get(blob) };
    }
}

const sortedUnique = (hashes) => [...new Set(hashes)].sort((a, b) => a.localeCompare(b));

function addHash(map, key, hash) {
    map[key] ??= [];
    map[key].push(hash);
}

/** A version left without a baseline is said out loud: silence would read as complete. */
const reportSkipped = (path, why) => console.warn(`No baseline for a version of ${path}: ${why}`);

const isComponentSource = (path) =>
    path.startsWith(UI) && /\.(ts|html|css)$/.test(path) && !/\.(spec|stories)\.ts$/.test(path);

/** Hashes of every historical component source file under `ui/`. */
export function mineComponentBaselines(repoRoot, hash) {
    const hashes = [];
    for (const { path, content } of historicalFiles(repoRoot, isComponentSource)) {
        try {
            hashes.push(hash(content));
        } catch (error) {
            // No baseline, so the runtime protects an installed copy as customized.
            reportSkipped(path, error.message);
        }
    }
    return sortedUnique(hashes);
}

const LEGACY_FLAT_RE = /^packages\/components\/ui\/([a-z][a-z0-9-]*)\.component\.ts$/;

/**
 * `{ <name>: hashes }` of every historical flat `ui/<name>.component.ts`.
 * @returns {Record<string, string[]>}
 */
export function mineLegacyBaselines(repoRoot, hash) {
    /** @type {Record<string, string[]>} */
    const out = {};
    for (const { path, content } of historicalFiles(repoRoot, (p) => LEGACY_FLAT_RE.test(p))) {
        addHash(out, LEGACY_FLAT_RE.exec(path)[1], hash(content));
    }
    return out;
}

const isLibSource = (path) => path.startsWith(LIB) && path.endsWith('.ts') && !path.endsWith('.spec.ts');

/**
 * The file a consumer actually gets from the bundled `utils.ts` template: the
 * template stores it inside a string literal, so the raw blob hashes wrongly.
 */
function utilsTemplateOutput(source) {
    // Early CLIs returned the literal from `getUtilsTemplate()` instead of assigning it.
    const opening = /(?:UTILS_TEMPLATE\s*=|getUtilsTemplate\(\)[^{]*\{\s*return)\s*`/.exec(source);
    if (!opening) return undefined;
    // Escapes are consumed in pairs: only an unescaped backtick ends the literal.
    const literal = /^([^`\\]*(?:\\[\s\S][^`\\]*)*)`/;
    const match = literal.exec(source.slice(opening.index + opening[0].length));
    return match ? match[1].replace(/\\([`$\\])/g, '$1') : undefined;
}

/**
 * `{ <libPath>: hashes }` of every historical installable shared lib file.
 * @returns {Record<string, string[]>}
 */
export function mineLibBaselines(repoRoot, hash) {
    /** @type {Record<string, string[]>} */
    const out = {};
    const wanted = (path) => isLibSource(path) || path === UTILS_TEMPLATE_PATH;
    for (const { path, content } of historicalFiles(repoRoot, wanted)) {
        if (path === UTILS_TEMPLATE_PATH) {
            const output = utilsTemplateOutput(content);
            if (output === undefined) reportSkipped(path, 'no template literal found in it');
            else addHash(out, 'utils.ts', hash(output));
        } else {
            addHash(out, path.slice(LIB.length), hash(content));
        }
    }
    return out;
}

/** The value a generated baselines file holds, or `undefined` when there is none yet. */
function readCommitted(file) {
    if (!existsSync(file)) return undefined;
    const match = /=\s*([[{][\s\S]*[\]}])\s+as const;/.exec(readFileSync(file, 'utf-8'));
    if (!match) throw new Error(`${file} exists but is not a generated baselines file; not overwriting it`);
    return JSON.parse(match[1]);
}

function unionByKey(committed, mined) {
    const keys = sortedUnique([...Object.keys(committed), ...Object.keys(mined)]);
    return Object.fromEntries(
        keys.map((key) => [key, sortedUnique([...(committed[key] ?? []), ...(mined[key] ?? [])])]),
    );
}

/**
 * Writes `mined` into the generated file `file`, keeping every hash the file
 * already holds: an installed copy of that content may still be out there, and
 * dropping its hash would turn it into a "customized" file.
 *
 * `header` is everything up to the value, ending in `=`. Returns how many
 * hashes the file now holds and how many of them are new.
 */
export function updateBaselines(file, header, mined) {
    const isList = Array.isArray(mined);
    const committed = readCommitted(file) ?? (isList ? [] : {});
    const value = isList ? sortedUnique([...committed, ...mined]) : unionByKey(committed, mined);
    writeFileSync(file, `${header} ${JSON.stringify(value, null, 2)} as const;\n`);

    const count = (v) => Object.values(v).flat().length;
    return { total: count(value), added: count(value) - count(committed) };
}
