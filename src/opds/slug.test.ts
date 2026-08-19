import { describe, it, expect } from "vitest";
import { deriveSlug } from "./slug";
import type { PublishedDocument } from "./types";

function doc(overrides: Partial<PublishedDocument> = {}): PublishedDocument {
  return {
    doc_id: "doc-1",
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

const DATE = new Date("2026-08-19T00:00:00Z");

describe("deriveSlug", () => {
  it("derives a fresh slug from title and date for a doc_id not yet in the index", () => {
    const slug = deriveSlug([], "doc-1", "A Short History of Ink", DATE);
    expect(slug).toBe("a-short-history-of-ink-20260819");
  });

  it("reuses the existing slug for a doc_id already in the index — re-finalizing is a no-op slug-wise", () => {
    const existing = [doc({ doc_id: "doc-1", slug: "a-short-history-of-ink-20260819" })];
    const slug = deriveSlug(existing, "doc-1", "A Short History of Ink", DATE);
    expect(slug).toBe("a-short-history-of-ink-20260819");
  });

  it("reuses the same slug even if the title has since changed in the draft", () => {
    const existing = [doc({ doc_id: "doc-1", slug: "a-short-history-of-ink-20260819" })];
    const slug = deriveSlug(existing, "doc-1", "A Totally Different Title", DATE);
    expect(slug).toBe("a-short-history-of-ink-20260819");
  });

  it("bumps the slug on collision with a different document's slug", () => {
    const existing = [doc({ doc_id: "doc-1", slug: "a-short-history-of-ink-20260819" })];
    const slug = deriveSlug(existing, "doc-2", "A Short History of Ink", DATE);
    expect(slug).toBe("a-short-history-of-ink-20260819-2");
  });

  it("does not bump on collision with the same document's own existing slug", () => {
    const existing = [doc({ doc_id: "doc-1", slug: "a-short-history-of-ink-20260819" })];
    const slug = deriveSlug(existing, "doc-1", "A Short History of Ink", DATE);
    expect(slug).toBe("a-short-history-of-ink-20260819");
  });
});
