import type { Evidence } from "../store/schema";
import { escapeXml } from "./xml";

const NOTEREF_RE =
  /<a\s+epub:type="noteref"\s+role="doc-noteref"\s+href="#([^"]+)"><sup>[^<]*<\/sup><\/a>/g;

// Top-level elements permitted by DESIGN.md §3.3. None of these nest inside
// one another in authored fragments, so matching up to the first matching
// close tag is safe — no need for a full parser over this small grammar.
const TOP_LEVEL_RE = /<(p|ul|ol|blockquote|h3)\b[^>]*>[\s\S]*?<\/\1>/g;

function renderFootnote(number: number, evidence: Evidence): string {
  const author = evidence.author ? `${escapeXml(evidence.author)}, ` : "";
  const retrieved = evidence.retrieved_at.slice(0, 10); // date portion only
  return (
    `<aside epub:type="footnote" role="doc-footnote" id="${escapeXml(evidence.id)}">` +
    `<p>${number}. ${author}<em>${escapeXml(evidence.title)}</em>. ` +
    `Retrieved ${retrieved}. ${escapeXml(evidence.url)}</p></aside>`
  );
}

/**
 * Renders a `prose`/`interjection` block's xhtml with noteref `<sup>`
 * placeholders replaced by their assigned number, and a footnote `<aside>`
 * injected immediately after each top-level element that cites it —
 * DESIGN.md §8.1: notes live in the same file, right after the referencing
 * paragraph, not collected into a separate file.
 *
 * `footnotedInChapter` tracks which evidence ids already have an `<aside>`
 * elsewhere in the *same chapter file* — XHTML ids must be unique per
 * document, so if the same source is cited twice in one chapter, only the
 * first citation gets the footnote; later ones just link back to it via
 * the shared `id`. Callers share one Set across every block in a chapter.
 */
export function renderWithFootnotes(
  xhtml: string,
  numberOf: Map<string, number>,
  evidenceById: Map<string, Evidence>,
  footnotedInChapter: Set<string>
): string {
  let out = "";
  let cursor = 0;
  let matched = false;

  for (const match of xhtml.matchAll(TOP_LEVEL_RE)) {
    matched = true;
    const chunk = match[0];
    const start = match.index ?? 0;
    out += xhtml.slice(cursor, start); // preserve any inter-tag whitespace
    cursor = start + chunk.length;

    const citedIds: string[] = [];
    const rendered = chunk.replace(NOTEREF_RE, (full, id: string) => {
      const number = numberOf.get(id);
      if (number === undefined) return full; // unknown ref: leave placeholder, Step 6 flags it
      if (!citedIds.includes(id)) citedIds.push(id);
      return full.replace(/<sup>[^<]*<\/sup>/, `<sup>${number}</sup>`);
    });
    out += rendered;

    for (const id of citedIds) {
      if (footnotedInChapter.has(id)) continue; // already footnoted earlier in this file
      const evidence = evidenceById.get(id);
      const number = numberOf.get(id);
      if (!evidence || number === undefined) continue; // Step 6 rejects this build anyway
      out += renderFootnote(number, evidence);
      footnotedInChapter.add(id);
    }
  }

  if (!matched) return xhtml; // no top-level elements recognised; pass through untouched
  out += xhtml.slice(cursor);
  return out;
}
