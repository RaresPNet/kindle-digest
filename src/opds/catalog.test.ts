import { describe, it, expect } from "vitest";
import { generateCatalogs } from "./catalog";
import type { PublishedDocument } from "./types";

function doc(overrides: Partial<PublishedDocument> = {}): PublishedDocument {
  return {
    slug: "a-short-history-of-ink-20260819",
    title: "A Short History of Ink",
    summary: "How ink chemistry shaped what survives.",
    topic_tags: ["history"],
    published_at: "2026-08-19T00:00:00Z",
    words: 1000,
    est_minutes: 4,
    ...overrides,
  };
}

describe("generateCatalogs", () => {
  it("root feed offers All, Recent, and one entry per topic tag", () => {
    const { root } = generateCatalogs(
      [doc({ topic_tags: ["history"] }), doc({ slug: "s2", topic_tags: ["writing"] })],
      new Date("2026-08-19T00:00:00Z")
    );
    expect(root).toContain('href="all.xml"');
    expect(root).toContain('href="recent.xml"');
    expect(root).toContain('href="topic/history.xml"');
    expect(root).toContain('href="topic/writing.xml"');
    expect(root).toContain("<title>All</title>");
    expect(root).toContain("<title>Recent</title>");
  });

  it("all.xml lists every document, newest first, with a books/ href", () => {
    const older = doc({ slug: "older", published_at: "2026-08-01T00:00:00Z" });
    const newer = doc({ slug: "newer", published_at: "2026-08-19T00:00:00Z" });
    const { all } = generateCatalogs([older, newer], new Date());

    expect(all.indexOf("newer.epub")).toBeLessThan(all.indexOf("older.epub"));
    expect(all).toContain('href="books/newer.epub"');
    expect(all).toContain('type="application/epub+zip"');
    expect(all).toContain('rel="http://opds-spec.org/acquisition"');
  });

  it("recent.xml caps at the 20 most recent documents", () => {
    const documents = Array.from({ length: 25 }, (_, i) =>
      doc({
        slug: `doc-${i}`,
        published_at: new Date(2026, 0, i + 1).toISOString(),
      })
    );
    const { recent } = generateCatalogs(documents, new Date());
    const entryCount = (recent.match(/<entry>/g) ?? []).length;
    expect(entryCount).toBe(20);
    // The 20 most recent means the earliest 5 (day 1-5) are excluded.
    expect(recent).not.toContain("doc-0.epub");
    expect(recent).toContain("doc-24.epub");
  });

  it("all.xml is not capped, unlike recent.xml", () => {
    const documents = Array.from({ length: 25 }, (_, i) => doc({ slug: `doc-${i}` }));
    const { all } = generateCatalogs(documents, new Date());
    expect((all.match(/<entry>/g) ?? []).length).toBe(25);
  });

  it("topic feeds only include documents tagged with that topic", () => {
    const historyDoc = doc({ slug: "h1", topic_tags: ["history"] });
    const writingDoc = doc({ slug: "w1", topic_tags: ["writing"] });
    const both = doc({ slug: "hw1", topic_tags: ["history", "writing"] });
    const { topics } = generateCatalogs([historyDoc, writingDoc, both], new Date());

    const history = topics.get("history");
    expect(history).toContain("h1.epub");
    expect(history).toContain("hw1.epub");
    expect(history).not.toContain("../books/w1.epub");

    // Topic feeds are one directory deeper than catalog.xml/all.xml, so
    // the book link needs to climb back out.
    expect(history).toContain('href="../books/h1.epub"');
  });

  it("URI-encodes tags for both the topic map key and the root href", () => {
    const { root, topics } = generateCatalogs(
      [doc({ topic_tags: ["odd tag"] })],
      new Date()
    );
    const encoded = encodeURIComponent("odd tag");
    expect(topics.has(encoded)).toBe(true);
    expect(root).toContain(`href="topic/${encoded}.xml"`);
  });

  it("produces empty-but-valid feeds for an empty document index", () => {
    const { root, all, recent, topics } = generateCatalogs([], new Date());
    expect(root).toContain("<feed");
    expect(all).toContain("<feed");
    expect(recent).toContain("<feed");
    expect(topics.size).toBe(0);
    expect(all).not.toContain("<entry>");
  });

  it("serves atom+xml-valid feeds with escaped titles and summaries", () => {
    const { all } = generateCatalogs(
      [doc({ title: 'Ink & "Permanence"', summary: "A <tricky> summary." })],
      new Date()
    );
    expect(all).toContain("Ink &amp; &quot;Permanence&quot;");
    expect(all).toContain("A &lt;tricky&gt; summary.");
  });
});
