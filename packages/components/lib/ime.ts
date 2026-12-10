/** `KeyboardEvent.keyCode` an IME reports while it owns the key. */
const IME_KEY_CODE = 229;

/**
 * `true` when this keydown belongs to an IME (a Japanese or Chinese candidate
 * being picked, confirmed or cancelled), not to the field's own key handling.
 *
 * `isComposing` covers every browser mid-composition. Safari alone fires the
 * keydown that *ends* a composition (the Enter that confirms, the Escape that
 * cancels) after `compositionend`, with `isComposing` already `false`; its
 * `keyCode` of 229 is the only signal left on that event, and no
 * non-deprecated property carries it. Every Enter/Escape handler on a text
 * field returns early on this, or confirming a candidate also commits a row
 * and cancelling one also closes the dialog.
 */
export function isImeKey(event: KeyboardEvent): boolean {
    return event.isComposing || event.keyCode === IME_KEY_CODE;
}
