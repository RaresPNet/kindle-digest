import type { DocumentMetadata } from "../store/schema";

// DESIGN.md §4 length model.
export const WORDS_PER_MINUTE = 230;
export const WORDS_PER_PAGE = 300;
export const DEFAULT_TARGET_MINUTES = 15;

/** DESIGN.md §4: `target_minutes` is primary; `target_pages` converts at 300 wpp; default 15. */
export function targetMinutesOf(metadata: DocumentMetadata): number {
  if (metadata.target_minutes !== undefined) return metadata.target_minutes;
  if (metadata.target_pages !== undefined) {
    return Math.round((metadata.target_pages * WORDS_PER_PAGE) / WORDS_PER_MINUTE);
  }
  return DEFAULT_TARGET_MINUTES;
}
