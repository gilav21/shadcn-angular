import { registry, getComponentNames } from '../registry/index.js';
import type { InstallResult } from './install.js';

/**
 * Components an install left, wholly or partly, at their old version: failed, unchecked, declined,
 * or with a source file kept for lack of a merge baseline. Their API has not changed, so nothing
 * that assumes it did (such as rewriting the consumer's templates) may run for them.
 */
export function componentsLeftBehind(
    result: Pick<InstallResult, 'failures' | 'unchecked' | 'declined' | 'mergeReport'>,
): ReadonlySet<string> {
    const behind = new Set<string>(result.declined);
    for (const failure of result.failures) {
        if (failure.component) behind.add(failure.component);
    }
    for (const unchecked of result.unchecked) behind.add(unchecked.name);
    const kept = new Set(result.mergeReport.fellBack);
    for (const name of getComponentNames()) {
        if (registry[name].files.some(file => kept.has(file))) behind.add(name);
    }
    return behind;
}
