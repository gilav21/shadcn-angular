/**
 * The Azure DevOps (Repos) review format for `ui-diff-viewer`: pull request
 * threads to `DiffThread`s and back. An app imports it only when it shows
 * Azure DevOps reviews: `azureDevOpsFormat().read(json, { path, oldText, newText }).threads`.
 */
export * from '../../../../lib/diff-review-azure-devops';
