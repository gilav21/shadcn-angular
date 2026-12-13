/**
 * The Gitea and Forgejo review formats for `ui-diff-viewer`: pull request
 * review comments to `DiffThread`s and back. Forgejo keeps Gitea's API and
 * adds ranges, so `FORGEJO_REVIEW_FORMAT` writes a range that
 * `GITEA_REVIEW_FORMAT` cannot.
 */
export {
    FORGEJO_REVIEW_FORMAT,
    GITEA_REVIEW_FORMAT,
    giteaReviewFormat,
    type GiteaFormatOptions,
    type GiteaReviewComment,
    type GiteaUser,
} from '../../../../lib/diff-review-gitea';
