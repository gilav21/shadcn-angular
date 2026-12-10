import { componentFileHash } from './baseline.js';
import { fileStatus, type Manifest } from './manifest.js';
import { COMPONENT_BASELINES } from '../registry/component-baselines.js';

const PUBLISHED_COMPONENT_FILES: ReadonlySet<string> = new Set(COMPONENT_BASELINES);

/** True when `content` is a version of a component file we published: ours, and unedited. */
export function isPublishedComponentFile(content: string, prefix: string, utilsAlias: string): boolean {
    return PUBLISHED_COMPONENT_FILES.has(componentFileHash(content, prefix, utilsAlias));
}

/**
 * True when a file on disk holds nothing of the person's: it matches the lockfile or, with no
 * record of it, a version we published (an install that predates the lockfile).
 */
export function isUnedited(
    manifest: Manifest, file: string, content: string, prefix: string, utilsAlias: string,
): boolean {
    const status = fileStatus(manifest, file, content);
    return status === 'clean' || (status === 'untracked' && isPublishedComponentFile(content, prefix, utilsAlias));
}
