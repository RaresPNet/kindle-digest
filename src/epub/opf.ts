import type { DocumentMetadata } from "../store/schema";
import { escapeXml } from "./xml";
import { chapterFilename } from "./filenames";
import type { IndexedFigure } from "./figures";
import { figureFilename } from "./figures";
import type { FetchedImage } from "./render";

export interface OpfInput {
  uuid: string;
  metadata: DocumentMetadata;
  model: string;
  chapterCount: number;
  generatedAt: Date;
  figures: Map<string, IndexedFigure>; // keyed by figureKey(), value carries the assigned number
  images: Map<string, FetchedImage>; // same keys, carries content-type for the manifest entry
}

/** `OEBPS/content.opf` — package document. DESIGN.md §8.4. */
export function renderOpf(input: OpfInput): string {
  const { metadata } = input;
  const modified = input.generatedAt.toISOString().replace(/\.\d+Z$/, "Z");

  const subjects = metadata.topic_tags
    .map((tag) => `<dc:subject>${escapeXml(tag)}</dc:subject>`)
    .join("\n");
  const description = `<dc:description>${escapeXml(metadata.summary)}</dc:description>`;

  // dc:title carries the on-device disambiguation that dc:creator used to
  // (ROUND2.md Group 4) — omitting dc:creator drops the " - Claude" suffix
  // KOReader appends to every title, which was noise on a single-author shelf.
  const dateStr = input.generatedAt.toISOString().slice(0, 10);
  const topic = metadata.topic_tags[0];
  const displayTitle = topic ? `${metadata.title} — ${topic} — ${dateStr}` : metadata.title;

  const chapterManifest: string[] = [];
  const chapterSpine: string[] = [];
  for (let i = 0; i < input.chapterCount; i++) {
    const id = `ch${i + 1}`;
    chapterManifest.push(
      `<item id="${id}" href="text/${chapterFilename(i)}" media-type="application/xhtml+xml"/>`
    );
    chapterSpine.push(`<itemref idref="${id}"/>`);
  }

  const imageManifest: string[] = [];
  for (const [key, indexed] of input.figures) {
    const image = input.images.get(key);
    if (!image) continue; // caller is expected to have supplied every referenced figure
    const filename = figureFilename(indexed.number, image.contentType);
    imageManifest.push(
      `<item id="img${indexed.number}" href="images/${filename}" media-type="${image.contentType}"/>`
    );
  }

  return (
    `<?xml version="1.0" encoding="utf-8"?>\n` +
    `<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="pub-id">\n` +
    `<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">\n` +
    `<dc:identifier id="pub-id">urn:uuid:${input.uuid}</dc:identifier>\n` +
    `<dc:title>${escapeXml(displayTitle)}</dc:title>\n` +
    `<dc:contributor>${escapeXml(input.model)}</dc:contributor>\n` +
    `<dc:language>en</dc:language>\n` +
    `${description}\n` +
    `${subjects}\n` +
    `<dc:date>${input.generatedAt.toISOString()}</dc:date>\n` +
    `<meta property="dcterms:modified">${modified}</meta>\n` +
    `</metadata>\n` +
    `<manifest>\n` +
    `<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>\n` +
    `<item id="style" href="style.css" media-type="text/css"/>\n` +
    `<item id="sources" href="text/sources.xhtml" media-type="application/xhtml+xml"/>\n` +
    `<item id="colophon" href="text/colophon.xhtml" media-type="application/xhtml+xml"/>\n` +
    `${chapterManifest.join("\n")}\n` +
    `${imageManifest.join("\n")}\n` +
    `</manifest>\n` +
    `<spine>\n${chapterSpine.join("\n")}\n<itemref idref="sources"/>\n<itemref idref="colophon"/>\n</spine>\n` +
    `</package>\n`
  );
}
