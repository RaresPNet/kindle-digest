import type { Block, Evidence, Section } from "../store/schema";
import { renderWithFootnotes } from "./footnotes";
import { figureFilename, figureKey, type IndexedFigure } from "./figures";
import { escapeXml } from "./xml";

export interface FetchedImage {
  bytes: Uint8Array;
  contentType: string;
}

export interface RenderContext {
  numberOf: Map<string, number>;
  evidenceById: Map<string, Evidence>;
  figureIndex: Map<string, IndexedFigure>;
  images: Map<string, FetchedImage>;
}

function renderBlock(
  block: Block,
  sectionKey: string,
  ctx: RenderContext,
  footnotedInChapter: Set<string>
): string {
  switch (block.type) {
    case "prose":
      return renderWithFootnotes(block.xhtml, ctx.numberOf, ctx.evidenceById, footnotedInChapter);

    case "interjection": {
      const body = renderWithFootnotes(
        block.xhtml,
        ctx.numberOf,
        ctx.evidenceById,
        footnotedInChapter
      );
      return (
        `<aside epub:type="sidebar" class="interjection">${body}` +
        `<p class="byline">— Claude</p></aside>`
      );
    }

    case "pullquote":
      return `<blockquote class="pullquote">${block.xhtml}</blockquote>`;

    case "figure": {
      const key = figureKey(sectionKey, block.figure_id);
      const indexed = ctx.figureIndex.get(key);
      if (!indexed) {
        throw new Error(
          `Section "${sectionKey}" has a figure block referencing unknown figure ` +
            `id "${block.figure_id}". This should have been caught by validation ` +
            "before assemble() ran."
        );
      }
      const image = ctx.images.get(key);
      if (!image) {
        throw new Error(
          `No fetched image bytes supplied for figure "${block.figure_id}" in ` +
            `section "${sectionKey}". assemble() does not fetch images itself — ` +
            "the caller must provide bytes for every figure block."
        );
      }
      const filename = figureFilename(indexed.number, image.contentType);
      const { figure } = indexed;
      // author/source are optional on the authored Figure type (the
      // commons_title path leaves them for server-side resolution), but by
      // the time assemble() runs, resolveDraftFigures() + validation have
      // already guaranteed both are non-empty strings.
      const author = figure.author ?? "";
      const source = figure.source ?? "";
      return (
        `<figure><img src="../images/${filename}" alt="${escapeXml(figure.caption)}"/>` +
        `<figcaption>${escapeXml(figure.caption)} — ${escapeXml(author)}, ` +
        `<a href="${escapeXml(source)}">${escapeXml(source)}</a></figcaption>` +
        `</figure>`
      );
    }
  }
}

/** Renders one section's full XHTML chapter document (DESIGN.md §8, §8.1, §8.2). */
export function renderChapter(section: Section, ctx: RenderContext): string {
  const footnotedInChapter = new Set<string>();
  const body = section.blocks
    .map((b) => renderBlock(b, section.section_key, ctx, footnotedInChapter))
    .join("\n");
  return (
    `<?xml version="1.0" encoding="utf-8"?>\n` +
    `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">\n` +
    `<head><title>${escapeXml(section.heading)}</title>` +
    `<link rel="stylesheet" type="text/css" href="../style.css"/></head>\n` +
    `<body>\n<h2>${escapeXml(section.heading)}</h2>\n${body}\n</body>\n</html>\n`
  );
}
