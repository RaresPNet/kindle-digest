import type { Evidence } from "../store/schema";
import type { Issue } from "./types";
import { OUTBOUND_USER_AGENT } from "../userAgent";

/**
 * HEAD-checks every evidence URL. DESIGN.md §9: this is the check that
 * catches fabricated URLs — the most common citation failure — and
 * nothing more; it says nothing about whether the source actually
 * supports the claim attached to it.
 *
 * Runs all HEAD requests in parallel and collects every dead source, not
 * just the first, so the result is actionable in one read (DESIGN.md §7)
 * instead of a fix-one-retry-find-the-next loop.
 */
export async function checkSourcesAlive(evidenceIterable: Iterable<Evidence>): Promise<Issue[]> {
  const evidence = [...evidenceIterable];
  const results = await Promise.allSettled(
    evidence.map(async (e) => {
      let response: Response;
      try {
        response = await fetch(e.url, {
          method: "HEAD",
          headers: { "user-agent": OUTBOUND_USER_AGENT },
        });
      } catch (err) {
        throw new Error(`network error (${(err as Error).message})`);
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return e;
    })
  );

  const issues: Issue[] = [];
  results.forEach((result, i) => {
    if (result.status === "rejected") {
      const e = evidence[i] as Evidence;
      issues.push({
        code: "E_DEAD_SOURCE",
        message: `Evidence "${e.id}" (${e.url}) failed a HEAD request: ${(result.reason as Error).message}`,
      });
    }
  });
  return issues;
}
