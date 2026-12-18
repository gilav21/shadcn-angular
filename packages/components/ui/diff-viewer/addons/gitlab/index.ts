/**
 * The GitLab review format for `ui-diff-viewer`: merge request discussions to
 * `DiffThread`s and back. `GITLAB_REVIEW_FORMAT.read(discussions, { path,
 * oldText, newText }).threads` goes to the viewer's `[threads]`.
 */
export {
    GITLAB_REVIEW_FORMAT,
    gitlabReviewFormat,
    type GitLabDiscussion,
    type GitLabFormatOptions,
    type GitLabLinePoint,
    type GitLabNote,
    type GitLabPosition,
    type GitLabSuggestion,
    type GitLabUser,
} from '../../../../lib/diff-review-gitlab';
