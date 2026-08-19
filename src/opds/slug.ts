import type { Env } from "../types";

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
 * suffixed `-YYYYMMDD`; on collision, append `-2`, `-3`. Collision is
 * checked against `books/<slug>.epub` directly — that's the one place a
 * slug's uniqueness actually matters.
 */
export async function deriveSlug(env: Env, title: string, date: Date): Promise<string> {
  const base = `${slugifyTitle(title)}-${dateSuffix(date)}`;
  let candidate = base;
  let attempt = 2;
  while (await env.DIGESTS.head(`books/${candidate}.epub`)) {
    candidate = `${base}-${attempt}`;
    attempt++;
  }
  return candidate;
}
