import type { Section } from "../store/schema";
import { escapeXml } from "./xml";
import { chapterFilename } from "./filenames";

/** EPUB3 navigation document — the TOC, per DESIGN.md §8. */
export function renderNav(sections: Section[], title: string): string {
  const chapterItems = sections
    .map(
      (s, i) =>
        `<li><a href="text/${chapterFilename(i)}">${escapeXml(s.heading)}</a></li>`
    )
    .join("\n");

  return (
    `<?xml version="1.0" encoding="utf-8"?>\n` +
    `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">\n` +
    `<head><title>${escapeXml(title)}</title></head>\n` +
    `<body>\n<nav epub:type="toc" id="toc">\n<h1>${escapeXml(title)}</h1>\n<ol>\n` +
    `${chapterItems}\n` +
    `<li><a href="text/sources.xhtml">Sources</a></li>\n` +
    `<li><a href="text/colophon.xhtml">Colophon</a></li>\n` +
    `</ol>\n</nav>\n</body>\n</html>\n`
  );
}
