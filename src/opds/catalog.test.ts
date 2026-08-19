import { describe, it, expect } from "vitest";
import { generateCatalogs } from "./catalog";
import type { PublishedDocument } from "./types";

function doc(overrides: Partial<PublishedDocument> = {}): PublishedDocument {
  return {
    doc_id: overrides.slug ?? "doc-1",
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
  it("root is a single acquisition feed listing every document", () => {
    const { root } = generateCatalogs(
      [doc({ slug: "s1", topic_tags: ["history"] }), doc({ slug: "s2", topic_tags: ["writing"] })],
      new Date("2026-08-19T00:00:00Z")
    );
    expect(root).toContain('href="books/s1.epub"');
    expect(root).toContain('href="books/s2.epub"');
    expect(root).toContain('type="application/epub+zip"');
    expect(root).toContain('rel="http://opds-spec.org/acquisition"');
  });

  it("lists every document newest first, uncapped", () => {
    const older = doc({ slug: "older", published_at: "2026-08-01T00:00:00Z" });
    const newer = doc({ slug: "newer", published_at: "2026-08-19T00:00:00Z" });
    const { root } = generateCatalogs([older, newer], new Date());

    expect(root.indexOf("newer.epub")).toBeLessThan(root.indexOf("older.epub"));
  });

  it("is never capped, unlike the old recent.xml", () => {
    const documents = Array.from({ length: 25 }, (_, i) => doc({ slug: `doc-${i}` }));
    const { root } = generateCatalogs(documents, new Date());
    expect((root.match(/<entry>/g) ?? []).length).toBe(25);
  });

  it("produces an empty-but-valid feed for an empty document index", () => {
    const { root } = generateCatalogs([], new Date());
    expect(root).toContain("<feed");
    expect(root).not.toContain("<entry>");
  });

  it("serves atom+xml-valid feeds with escaped titles and summaries", () => {
    const { root } = generateCatalogs(
      [doc({ title: 'Ink & "Permanence"', summary: "A <tricky> summary." })],
      new Date()
    );
    expect(root).toContain("Ink &amp; &quot;Permanence&quot;");
    expect(root).toContain("A &lt;tricky&gt; summary.");
  });
});
