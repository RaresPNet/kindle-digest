import type { Figure, Section } from "../store/schema";

/**
 * Figures are scoped to the section that declares them (DESIGN.md §3.2:
 * "referenced by blocks in this section") — unlike evidence ids, figure
 * ids are not stated to be document-global, so two sections may reuse the
 * same figure id for unrelated images. This composite key is how Step 5
 * (image fetching) and `assemble()` both address a specific figure.
 */
export function figureKey(sectionKey: string, figureId: string): string {
  return `${sectionKey}::${figureId}`;
}

export interface IndexedFigure {
  number: number; // document-wide, order of first appearance in a figure block
  figure: Figure;
  sectionKey: string;
}

/** Assigns each figure a document-wide sequential number, in block order. */
export function indexFigures(sections: Section[]): Map<string, IndexedFigure> {
  const index = new Map<string, IndexedFigure>();
  for (const section of sections) {
    const bySectionId = new Map(section.figures.map((f) => [f.id, f]));
    for (const block of section.blocks) {
      if (block.type !== "figure") continue;
      const key = figureKey(section.section_key, block.figure_id);
      if (index.has(key)) continue;
      const figure = bySectionId.get(block.figure_id);
      if (!figure) continue; // dangling ref: Step 6's E_UNKNOWN_FIGURE_REF catches this upstream
      index.set(key, { number: index.size + 1, figure, sectionKey: section.section_key });
    }
  }
  return index;
}

const EXTENSION_BY_CONTENT_TYPE: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/gif": "gif",
  "image/webp": "webp",
};

export function extensionForContentType(contentType: string): string {
  const ext = EXTENSION_BY_CONTENT_TYPE[contentType.toLowerCase()];
  if (!ext) throw new Error(`Unsupported image content-type: ${contentType}`);
  return ext;
}

export function figureFilename(number: number, contentType: string): string {
  return `fig${String(number).padStart(2, "0")}.${extensionForContentType(contentType)}`;
}
