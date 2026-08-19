import type { PublishedDocument } from "./types";

function slugifyTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function dateSuffix(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}${m}${d}`;
}

/**
 * DESIGN.md §5: lowercased title, non-alphanumerics collapsed to hyphens,
 * suffixed `-YYYYMMDD`; on collision, append `-2`, `-3`. Collision handling
 * only ever applies across *different* documents deriving the same base
 * slug — re-finalizing the same `doc_id` always returns that document's
 * already-assigned slug (if it has one), so publishing twice overwrites
 * `books/<slug>.epub` and its index entry rather than minting a new one.
 * Pure and synchronous: takes the current index rather than reading R2
 * itself, so a `dry_run` finalize can preview a slug with no side effects.
 */
export function deriveSlug(
  existing: PublishedDocument[],
  docId: string,
  title: string,
  date: Date
): string {
  const own = existing.find((d) => d.doc_id === docId);
  if (own) return own.slug;

  const base = `${slugifyTitle(title)}-${dateSuffix(date)}`;
  const takenByOthers = new Set(
    existing.filter((d) => d.doc_id !== docId).map((d) => d.slug)
  );
  let candidate = base;
  let attempt = 2;
  while (takenByOthers.has(candidate)) {
    candidate = `${base}-${attempt}`;
    attempt++;
  }
  return candidate;
}
