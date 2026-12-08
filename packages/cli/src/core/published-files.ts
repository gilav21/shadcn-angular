import { componentFileHash } from './baseline.js';
import { COMPONENT_BASELINES } from '../registry/component-baselines.js';

const PUBLISHED_COMPONENT_FILES: ReadonlySet<string> = new Set(COMPONENT_BASELINES);

/** True when `content` is a version of a component file we published: ours, and unedited. */
export function isPublishedComponentFile(content: string, prefix: string, utilsAlias: string): boolean {
    return PUBLISHED_COMPONENT_FILES.has(componentFileHash(content, prefix, utilsAlias));
}
