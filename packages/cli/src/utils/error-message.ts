/** What to show a person for a thrown value: its message, never the stack. */
export function errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}
