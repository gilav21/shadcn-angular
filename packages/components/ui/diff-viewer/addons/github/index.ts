/**
 * The GitHub review format for `ui-diff-viewer`: GitHub's pull request review
 * comments (REST, plus GraphQL review threads for resolved state) to
 * `DiffThread`s and back. `GITHUB_REVIEW_FORMAT.read(json, { path, oldText,
 * newText }).threads` goes to the viewer's `[threads]`.
 */
export {
    GITHUB_MENTION,
    GITHUB_REVIEW_FORMAT,
    githubReviewFormat,
    hunkLines,
    type GitHubFormatOptions,
    type GitHubReview,
    type GitHubReviewComment,
    type GitHubReviewThread,
    type GitHubSide,
    type GitHubUser,
} from '../../../../lib/diff-review-github';
