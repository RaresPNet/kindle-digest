import type { Draft } from "../store/schema";
import { collectEvidence } from "../epub/citations";
import { runStructuralChecks } from "./structural";
import { checkSourcesAlive } from "./sources";
import { BuildRejectedError } from "./errors";
import type { Issue, ValidationOutcome } from "./types";

export type { ErrorCode, WarningCode, Issue, ValidationOutcome } from "./types";
export { BuildRejectedError } from "./errors";

const MAX_SOURCES_TO_HEAD_CHECK = 30; // matches structural.ts's E_TOO_MANY_SOURCES cap

/**
 * Runs every check DESIGN.md §9 assigns to `finalize`, except
 * `E_FIGURE_FETCH` (src/images/fetch.ts, Step 5 — needs the actual image
 * bytes, which this module never touches). Structural checks run first;
 * the HEAD-request pass over evidence URLs is skipped once
 * `E_TOO_MANY_SOURCES` has already fired, so a document with 40 fake
 * sources doesn't also spend 40 HEAD requests failing them individually.
 */
export async function validateDraft(draft: Draft): Promise<ValidationOutcome> {
  const structural = runStructuralChecks(draft.sections, draft.metadata);
  const errors: Issue[] = [...structural.errors];
  const warnings: Issue[] = [...structural.warnings];

  const tooManySources = errors.some((e) => e.code === "E_TOO_MANY_SOURCES");
  if (!tooManySources) {
    const evidence = collectEvidence(draft.sections);
    if (evidence.size <= MAX_SOURCES_TO_HEAD_CHECK) {
      const deadSourceIssues = await checkSourcesAlive(evidence.values());
      errors.push(...deadSourceIssues);
    }
  }

  return { errors, warnings };
}

/**
 * Convenience wrapper for `finalize`: throws `BuildRejectedError` carrying
 * every hard failure if there are any, otherwise returns the warnings to
 * surface in the successful result.
 */
export async function assertValid(draft: Draft): Promise<Issue[]> {
  const { errors, warnings } = await validateDraft(draft);
  if (errors.length > 0) throw new BuildRejectedError(errors);
  return warnings;
}
