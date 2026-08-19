import type { PublishedDocument } from "./types";
import { renderFeed, renderAcquisitionEntry } from "./feed";

const CATALOG_TITLE = "Kindle Research Digests";

export interface GeneratedCatalog {
  root: string;
}

function newestFirst(documents: PublishedDocument[]): PublishedDocument[] {
  return [...documents].sort((a, b) => b.published_at.localeCompare(a.published_at));
}

function acquisitionEntry(doc: PublishedDocument): string {
  return renderAcquisitionEntry({
    id: `urn:digest:${doc.slug}`,
    title: doc.title,
    updated: new Date(doc.published_at),
    summary: doc.summary,
    topicTags: doc.topic_tags,
    epubHref: `books/${doc.slug}.epub`,
  });
}

/**
 * Regenerates the single root catalog feed from the full, ever-growing
 * document index — DESIGN.md §10. No topic facets at this volume (ROUND2.md
 * Group 4): one acquisition feed, newest first, nothing to prune or keep in
 * sync across separate All/Recent/topic feeds.
 */
export function generateCatalogs(
  documents: PublishedDocument[],
  generatedAt: Date
): GeneratedCatalog {
  const root = renderFeed({
    id: "urn:digest:catalog:root",
    title: CATALOG_TITLE,
    updated: generatedAt,
    selfHref: "catalog.xml",
    selfIsNavigation: false,
    entries: newestFirst(documents).map(acquisitionEntry),
  });

  return { root };
}
