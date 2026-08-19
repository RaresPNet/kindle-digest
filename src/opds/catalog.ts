import type { PublishedDocument } from "./types";
import { renderFeed, renderNavigationEntry, renderAcquisitionEntry } from "./feed";

const RECENT_LIMIT = 20; // DESIGN.md §5: "20 most recent"
const CATALOG_TITLE = "Kindle Research Digests";

export interface GeneratedCatalog {
  root: string;
  all: string;
  recent: string;
  /** URI-encoded tag -> catalog/topic/<tag>.xml content, matching href/key exactly. */
  topics: Map<string, string>;
}

function newestFirst(documents: PublishedDocument[]): PublishedDocument[] {
  return [...documents].sort((a, b) => b.published_at.localeCompare(a.published_at));
}

function acquisitionEntry(doc: PublishedDocument, epubHref: string): string {
  return renderAcquisitionEntry({
    id: `urn:digest:${doc.slug}`,
    title: doc.title,
    updated: new Date(doc.published_at),
    summary: doc.summary,
    topicTags: doc.topic_tags,
    epubHref,
  });
}

function acquisitionFeed(
  id: string,
  title: string,
  selfHref: string,
  documents: PublishedDocument[],
  epubHrefPrefix: string,
  generatedAt: Date
): string {
  const sorted = newestFirst(documents);
  return renderFeed({
    id,
    title,
    updated: generatedAt,
    selfHref,
    selfIsNavigation: false,
    entries: sorted.map((doc) => acquisitionEntry(doc, `${epubHrefPrefix}${doc.slug}.epub`)),
  });
}

/**
 * Regenerates every catalog object from the full, ever-growing document
 * index — DESIGN.md §10: regenerated on every successful `finalize`, never
 * pruned, never built by listing the bucket at request time.
 */
export function generateCatalogs(
  documents: PublishedDocument[],
  generatedAt: Date
): GeneratedCatalog {
  const all = acquisitionFeed(
    "urn:digest:catalog:all",
    `${CATALOG_TITLE} — All`,
    "all.xml",
    documents,
    "books/",
    generatedAt
  );

  const recent = acquisitionFeed(
    "urn:digest:catalog:recent",
    `${CATALOG_TITLE} — Recent`,
    "recent.xml",
    newestFirst(documents).slice(0, RECENT_LIMIT),
    "books/",
    generatedAt
  );

  const tags = [...new Set(documents.flatMap((d) => d.topic_tags))].sort();
  const topics = new Map<string, string>();
  for (const tag of tags) {
    const docsForTag = documents.filter((d) => d.topic_tags.includes(tag));
    const encodedTag = encodeURIComponent(tag);
    topics.set(
      encodedTag,
      acquisitionFeed(
        `urn:digest:catalog:topic:${encodedTag}`,
        `${CATALOG_TITLE} — ${tag}`,
        `topic/${encodedTag}.xml`,
        docsForTag,
        "../books/",
        generatedAt
      )
    );
  }

  const rootEntries = [
    renderNavigationEntry({
      id: "urn:digest:catalog:nav:all",
      title: "All",
      updated: generatedAt,
      href: "all.xml",
      content: "Every published digest, newest first.",
    }),
    renderNavigationEntry({
      id: "urn:digest:catalog:nav:recent",
      title: "Recent",
      updated: generatedAt,
      href: "recent.xml",
      content: `The ${RECENT_LIMIT} most recently published digests.`,
    }),
    ...tags.map((tag) =>
      renderNavigationEntry({
        id: `urn:digest:catalog:nav:topic:${encodeURIComponent(tag)}`,
        title: tag,
        updated: generatedAt,
        href: `topic/${encodeURIComponent(tag)}.xml`,
        content: `Digests tagged "${tag}".`,
      })
    ),
  ];

  const root = renderFeed({
    id: "urn:digest:catalog:root",
    title: CATALOG_TITLE,
    updated: generatedAt,
    selfHref: "catalog.xml",
    selfIsNavigation: true,
    entries: rootEntries,
  });

  return { root, all, recent, topics };
}
