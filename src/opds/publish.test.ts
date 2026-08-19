import { describe, it, expect } from "vitest";
import type { Env } from "../types";
import { publishDocument } from "./publish";
import { serveOpds } from "./serve";
import { createTestR2Bucket } from "../store/testR2";
import type { PublishedDocument } from "./types";

function testEnv(): Env {
  return {
    DIGESTS: createTestR2Bucket(),
    MCP_PATH_SECRET: "test",
    OPDS_PATH_SECRET: "test",
  };
}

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

describe("publishDocument", () => {
  it("persists the document index across calls, appending, never replacing", async () => {
    const env = testEnv();
    await publishDocument(env, doc({ slug: "first" }));
    await publishDocument(env, doc({ slug: "second" }));

    const indexObj = await env.DIGESTS.get("index/documents.json");
    const index = await indexObj!.json<PublishedDocument[]>();
    expect(index.map((d) => d.slug)).toEqual(["first", "second"]);
  });

  it("regenerates the root catalog after each publish", async () => {
    const env = testEnv();
    await publishDocument(env, doc({ slug: "first", topic_tags: ["history"] }));

    const obj = await env.DIGESTS.get("catalog/root.xml");
    expect(obj, "catalog/root.xml should exist").not.toBeNull();
  });

  it("a second publish's catalog reflects both documents, not just the new one", async () => {
    const env = testEnv();
    await publishDocument(env, doc({ slug: "first" }));
    await publishDocument(env, doc({ slug: "second" }));

    const rootObj = await env.DIGESTS.get("catalog/root.xml");
    const root = await rootObj!.text();
    expect(root).toContain("first.epub");
    expect(root).toContain("second.epub");
  });

  it("re-publishing the same doc_id replaces its index entry instead of appending", async () => {
    const env = testEnv();
    await publishDocument(env, doc({ doc_id: "doc-1", slug: "first" }));
    await publishDocument(env, doc({ doc_id: "doc-2", slug: "other" }));
    await publishDocument(env, doc({ doc_id: "doc-1", slug: "first", words: 2000 }));

    const indexObj = await env.DIGESTS.get("index/documents.json");
    const index = await indexObj!.json<PublishedDocument[]>();
    expect(index.map((d) => d.slug)).toEqual(["first", "other"]);
    expect(index.find((d) => d.doc_id === "doc-1")?.words).toBe(2000);
  });
});

describe("serveOpds", () => {
  it("serves the published root feed and the epub itself", async () => {
    const env = testEnv();
    await publishDocument(env, doc({ slug: "ink", topic_tags: ["history"] }));
    await env.DIGESTS.put("books/ink.epub", new Uint8Array([1, 2, 3]));

    const root = await serveOpds("/catalog.xml", env);
    expect(root.status).toBe(200);
    expect(root.headers.get("content-type")).toBe("application/atom+xml");

    const book = await serveOpds("/books/ink.epub", env);
    expect(book.status).toBe(200);
    expect(book.headers.get("content-type")).toBe("application/epub+zip");
  });

  it("404s for an unpublished slug, the removed topic/all/recent routes, and an unrecognised path", async () => {
    const env = testEnv();
    expect((await serveOpds("/books/does-not-exist.epub", env)).status).toBe(404);
    expect((await serveOpds("/topic/nonexistent.xml", env)).status).toBe(404);
    expect((await serveOpds("/all.xml", env)).status).toBe(404);
    expect((await serveOpds("/recent.xml", env)).status).toBe(404);
    expect((await serveOpds("/nonsense", env)).status).toBe(404);
  });
});
