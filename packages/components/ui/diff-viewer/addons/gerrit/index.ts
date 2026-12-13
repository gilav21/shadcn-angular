/**
 * The Gerrit review format for `ui-diff-viewer`: change comments to
 * `DiffThread`s and back. An app imports it only when it shows Gerrit
 * reviews: `gerritFormat().read(json, { path, oldText, newText }).threads`.
 */
export * from '../../../../lib/diff-review-gerrit';
