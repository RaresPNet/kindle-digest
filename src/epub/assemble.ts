import { strToU8, zipSync, type Zippable } from "fflate";
import type { Draft } from "../store/schema";
import { assignCitationNumbers, collectEvidence } from "./citations";
import { indexFigures, figureFilename } from "./figures";
import { renderChapter, type FetchedImage } from "./render";
import { renderSourcesChapter } from "./sources";
import { renderColophon } from "./colophon";
import { renderNav } from "./nav";
import { renderOpf } from "./opf";
import { CONTAINER_XML, MIMETYPE, STYLE_CSS } from "./container";
import { chapterFilename } from "./filenames";
import { countWords } from "./wordcount";
import { WORDS_PER_MINUTE, targetMinutesOf } from "./length";

export interface AssembleInput {
  draft: Draft;
  model: string;
  generatedAt: Date;
  /** Every figure referenced by a figure block, keyed by `figureKey()`. */
  images: Map<string, FetchedImage>;
}

export interface AssembleResult {
  epub: Uint8Array;
  words: number;
  estMinutes: number;
  figureCount: number;
  sourceCount: number;
}

/**
 * Turns a completed draft into a valid EPUB 3, in memory. Assumes the draft
 * has already passed Step 6's structural validation — this function is not
 * defensive against dangling refs or missing images beyond throwing a clear
 * error if it hits one. DESIGN.md §8.
 */
export function assembleEpub(input: AssembleInput): AssembleResult {
  const { draft } = input;
  const sections = draft.sections;

  const numberOf = assignCitationNumbers(sections);
  const evidenceById = collectEvidence(sections);
  const figureIndex = indexFigures(sections);
  const ctx = { numberOf, evidenceById, figureIndex, images: input.images };

  const words = countWords(sections);
  const estMinutes = Math.round(words / WORDS_PER_MINUTE);
  const targetIsApproximate = draft.metadata.target_pages !== undefined;
  const targetMinutes = targetMinutesOf(draft.metadata);

  const files: Zippable = {
    mimetype: [strToU8(MIMETYPE), { level: 0 }],
    "META-INF/container.xml": strToU8(CONTAINER_XML),
    "OEBPS/style.css": strToU8(STYLE_CSS),
    "OEBPS/nav.xhtml": strToU8(renderNav(sections, draft.metadata.title)),
  };

  sections.forEach((section, i) => {
    files[`OEBPS/text/${chapterFilename(i)}`] = [
      strToU8(renderChapter(section, ctx)),
      { level: 2 },
    ];
  });

  files["OEBPS/text/sources.xhtml"] = [
    strToU8(renderSourcesChapter(numberOf, evidenceById)),
    { level: 2 },
  ];

  files["OEBPS/text/colophon.xhtml"] = [
    strToU8(
      renderColophon({
        model: input.model,
        generatedAt: input.generatedAt,
        targetMinutes,
        targetIsApproximate,
        actualMinutes: estMinutes,
        words,
        figureCount: figureIndex.size,
        sourceCount: numberOf.size,
      })
    ),
    { level: 2 },
  ];

  for (const [key, indexed] of figureIndex) {
    const image = input.images.get(key);
    if (!image) {
      throw new Error(
        `No fetched image bytes supplied for figure "${indexed.figure.id}" ` +
          `in section "${indexed.sectionKey}".`
      );
    }
    const filename = figureFilename(indexed.number, image.contentType);
    // Already-compressed image formats gain nothing from deflate and cost
    // CPU we don't have — store them, per DESIGN.md §8.
    files[`OEBPS/images/${filename}`] = [image.bytes, { level: 0 }];
  }

  files["OEBPS/content.opf"] = strToU8(
    renderOpf({
      uuid: crypto.randomUUID(),
      metadata: draft.metadata,
      model: input.model,
      chapterCount: sections.length,
      generatedAt: input.generatedAt,
      figures: figureIndex,
      images: input.images,
    })
  );

  const epub = zipSync(files, { mtime: input.generatedAt });

  return {
    epub,
    words,
    estMinutes,
    figureCount: figureIndex.size,
    // Cited sources, not merely declared ones (Group 2, ROUND2.md) — a
    // healthy-looking count shouldn't be possible while nothing is
    // actually referenced in the text.
    sourceCount: numberOf.size,
  };
}
