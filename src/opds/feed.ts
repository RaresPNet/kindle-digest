import { escapeXml } from "../epub/xml";

const NAV_TYPE = "application/atom+xml;profile=opds-catalog;kind=navigation";
const ACQUISITION_TYPE = "application/atom+xml;profile=opds-catalog;kind=acquisition";

export interface FeedInput {
  id: string;
  title: string;
  updated: Date;
  selfHref: string;
  selfIsNavigation: boolean;
  entries: string[];
}

/** Wraps rendered `<entry>` xml in a valid OPDS/Atom `<feed>`. DESIGN.md §10. */
export function renderFeed(input: FeedInput): string {
  const selfType = input.selfIsNavigation ? NAV_TYPE : ACQUISITION_TYPE;
  return (
    `<?xml version="1.0" encoding="utf-8"?>\n` +
    `<feed xmlns="http://www.w3.org/2005/Atom">\n` +
    `<id>${escapeXml(input.id)}</id>\n` +
    `<title>${escapeXml(input.title)}</title>\n` +
    `<updated>${input.updated.toISOString()}</updated>\n` +
    `<link rel="self" href="${escapeXml(input.selfHref)}" type="${selfType}"/>\n` +
    `${input.entries.join("\n")}\n` +
    `</feed>\n`
  );
}

/** A navigation entry — a link to another feed, not a downloadable book. */
export function renderNavigationEntry(input: {
  id: string;
  title: string;
  updated: Date;
  href: string;
  content: string;
}): string {
  return (
    `<entry>\n` +
    `<title>${escapeXml(input.title)}</title>\n` +
    `<id>${escapeXml(input.id)}</id>\n` +
    `<updated>${input.updated.toISOString()}</updated>\n` +
    `<link rel="subsection" href="${escapeXml(input.href)}" type="${ACQUISITION_TYPE}"/>\n` +
    `<content type="text">${escapeXml(input.content)}</content>\n` +
    `</entry>`
  );
}

/** An acquisition entry — one published digest, downloadable as an EPUB. */
export function renderAcquisitionEntry(input: {
  id: string;
  title: string;
  updated: Date;
  summary: string;
  topicTags: string[];
  epubHref: string;
}): string {
  const categories = input.topicTags
    .map((tag) => `<category term="${escapeXml(tag)}"/>`)
    .join("\n");
  return (
    `<entry>\n` +
    `<title>${escapeXml(input.title)}</title>\n` +
    `<id>${escapeXml(input.id)}</id>\n` +
    `<updated>${input.updated.toISOString()}</updated>\n` +
    `<author><name>Claude</name></author>\n` +
    `<summary>${escapeXml(input.summary)}</summary>\n` +
    `${categories}\n` +
    `<link rel="http://opds-spec.org/acquisition" href="${escapeXml(input.epubHref)}" ` +
    `type="application/epub+zip"/>\n` +
    `</entry>`
  );
}
