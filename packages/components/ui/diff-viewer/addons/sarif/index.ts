/**
 * SARIF 2.1.0 import for `ui-diff-viewer`: static-analysis results as review
 * threads written by the tool. An app imports it only when it shows SARIF:
 * `sarifFormat().read(log, { path, newText }).threads`.
 */
export * from '../../../../lib/diff-review-sarif';
