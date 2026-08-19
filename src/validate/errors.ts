import type { Issue } from "./types";

/**
 * Thrown by `validateDraft` when any hard failure is found. Carries every
 * hard failure at once — DESIGN.md §7: errors must be actionable in one
 * read, since the calling Claude has to fix and retry without a
 * conversation, not discover problems one `finalize` call at a time.
 */
export class BuildRejectedError extends Error {
  constructor(public readonly errors: Issue[]) {
    super(
      `Build rejected (${errors.length} issue${errors.length === 1 ? "" : "s"}): ` +
        errors.map((e) => `[${e.code}] ${e.message}`).join(" | ")
    );
    this.name = "BuildRejectedError";
  }
}
