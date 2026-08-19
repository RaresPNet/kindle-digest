import type { Section } from "../store/schema";

/**
 * DESIGN.md §4: word count is computed on rendered text content, excluding
 * captions, the Sources chapter and the colophon. Footnotes are likewise
 * excluded here — they're citation apparatus injected at render time, not
 * text an author wrote to be read (see PROGRESS.md for this call).
 */
export function countWords(sections: Section[]): number {
  let total = 0;
  for (const section of sections) {
    for (const block of section.blocks) {
      if (block.type !== "prose" && block.type !== "interjection" && block.type !== "pullquote") {
        continue;
      }
      const text = block.xhtml.replace(/<[^>]+>/g, " ");
      const words = text.split(/\s+/).filter(Boolean);
      total += words.length;
    }
  }
  return total;
}
