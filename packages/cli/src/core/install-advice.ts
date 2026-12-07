/**
 * The advice an install warning ends with when it points at `--overwrite`. Shared so that
 * `doctor`, which never writes over an edit, rewrites the very text the install emits instead of
 * a copy of it that could drift.
 */
export const FELL_BACK_ADVICE = ' — your changes are kept. Re-running with --overwrite would replace them with the upstream version.';

export const LIB_DIFFERS_ADVICE = ' (run doctor_fix or update --overwrite to refresh)';
