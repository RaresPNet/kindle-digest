// DESIGN.md §9. E_FIGURE_FETCH is not produced here — src/images/fetch.ts
// (Step 5) already enforces it, and doing so requires a network fetch this
// module deliberately doesn't perform. finalize (Step 8) is expected to
// merge issues from both modules into one response. E_TOO_MANY_FIGURES
// *is* re-checked here too (cheap, no network) so this module's output is
// complete against DESIGN.md §9 even if a caller runs it before fetching.
export type ErrorCode =
  | "E_EMPTY_DOCUMENT"
  | "E_NO_CITATIONS"
  | "E_DANGLING_NOTEREF"
  | "E_DEAD_SOURCE"
  | "E_FIGURE_MISSING_FIELD"
  | "E_TOO_MANY_FIGURES"
  | "E_TOO_MANY_SOURCES"
  | "E_UNKNOWN_FIGURE_REF";

export type WarningCode = "W_UNCITED_EVIDENCE" | "W_LENGTH_DEVIATION" | "W_UNCITED_SECTION";

export interface Issue {
  code: ErrorCode | WarningCode;
  message: string;
}

export interface ValidationOutcome {
  errors: Issue[];
  warnings: Issue[];
}
