/**
 * reviewdog rdjson / rdjsonl import for `ui-diff-viewer`: linter diagnostics
 * as review threads written by the tool. An app imports it only when it shows
 * reviewdog output: `rdjsonFormat().read(result, { path, newText }).threads`.
 */
export * from '../../../../lib/diff-review-rdjson';
