import type { Section, Evidence } from "../store/schema";

const NOTEREF_RE =
  /<a\s+epub:type="noteref"\s+role="doc-noteref"\s+href="#([^"]+)"><sup>[^<]*<\/sup><\/a>/g;

/**
 * Assigns each cited evidence id a sequential number in document-wide
 * first-citation order (DESIGN.md §8.1: "numbered in first-citation
 * order"). Only `prose`/`interjection` blocks carry citations.
 */
export function assignCitationNumbers(sections: Section[]): Map<string, number> {
  const numbers = new Map<string, number>();
  for (const section of sections) {
    for (const block of section.blocks) {
      if (block.type !== "prose" && block.type !== "interjection") continue;
      for (const match of block.xhtml.matchAll(NOTEREF_RE)) {
        const id = match[1] as string;
        if (!numbers.has(id)) numbers.set(id, numbers.size + 1);
      }
    }
  }
  return numbers;
}

/**
 * Merges every section's `evidence[]` into one document-global lookup.
 * DESIGN.md §3.5: evidence ids are document-global, so the same id cited
 * from two sections is the same source. First definition wins.
 */
export function collectEvidence(sections: Section[]): Map<string, Evidence> {
  const evidence = new Map<string, Evidence>();
  for (const section of sections) {
    for (const e of section.evidence) {
      if (!evidence.has(e.id)) evidence.set(e.id, e);
    }
  }
  return evidence;
}

export { NOTEREF_RE };
