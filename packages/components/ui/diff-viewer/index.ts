export * from './diff-viewer.component';
export * from './diff-viewer.types';
export * from './diff-viewer.locales';
export * from './sub/diff-viewer-header.component';
export { formatPatch, type DiffPatchOptions } from './diff-viewer.copy';
export { findMatches, MAX_FIND_MATCHES, type DiffFindMatch, type DiffFindOptions, type DiffFindResult } from './diff-viewer.find';
export { computeTextDiff, computeHunks, diffWords, DEFAULT_MAX_COST } from '../../lib/text-diff';
