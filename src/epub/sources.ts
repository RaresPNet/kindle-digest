import type { Evidence } from "../store/schema";
import { escapeXml } from "./xml";

/** Full Sources chapter, numbered in first-citation order (DESIGN.md §8.1). */
export function renderSourcesChapter(numberOf: Map<string, number>, evidenceById: Map<string, Evidence>): string {
  const entries = [...numberOf.entries()].sort((a, b) => a[1] - b[1]);
  const items = entries
    .map(([id, number]) => {
      const evidence = evidenceById.get(id);
      if (!evidence) return "";
      const author = evidence.author ? `${escapeXml(evidence.author)}, ` : "";
      const retrieved = evidence.retrieved_at.slice(0, 10);
      return (
        `<li id="src-${number}"><p>${number}. ${author}<em>${escapeXml(evidence.title)}</em>. ` +
        `Retrieved ${retrieved}. ${escapeXml(evidence.url)}</p>` +
        `<p class="supports">${escapeXml(evidence.supports)}</p></li>`
      );
    })
    .join("\n");

  return (
    `<?xml version="1.0" encoding="utf-8"?>\n` +
    `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">\n` +
    `<head><title>Sources</title><link rel="stylesheet" type="text/css" href="../style.css"/></head>\n` +
    `<body>\n<h2>Sources</h2>\n<ol class="sources">\n${items}\n</ol>\n</body>\n</html>\n`
  );
}
