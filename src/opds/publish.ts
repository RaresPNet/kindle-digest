import type { Env } from "../types";
import type { PublishedDocument } from "./types";
import { generateCatalogs } from "./catalog";

const DOCUMENTS_INDEX_KEY = "index/documents.json";

export async function readDocumentIndex(env: Env): Promise<PublishedDocument[]> {
  const obj = await env.DIGESTS.get(DOCUMENTS_INDEX_KEY);
  if (!obj) return [];
  return await obj.json<PublishedDocument[]>();
}

async function writeIndexAndCatalogs(env: Env, documents: PublishedDocument[]): Promise<void> {
  const { root } = generateCatalogs(documents, new Date());
  await Promise.all([
    env.DIGESTS.put(DOCUMENTS_INDEX_KEY, JSON.stringify(documents)),
    env.DIGESTS.put("catalog/root.xml", root),
  ]);
}

/**
 * Upserts one published document by `doc_id` and regenerates every catalog
 * object in R2 from the full index — DESIGN.md §10: on every successful
 * `finalize`, never pruned, never built by listing the bucket. Re-publishing
 * a `doc_id` that's already in the index replaces its entry in place rather
 * than appending a second one (DESIGN.md §5 — finalize is idempotent). Call
 * this only after the EPUB itself has been written to `books/<slug>.epub`.
 */
export async function publishDocument(env: Env, doc: PublishedDocument): Promise<void> {
  const documents = await readDocumentIndex(env);
  const existingIndex = documents.findIndex((d) => d.doc_id === doc.doc_id);
  const updated =
    existingIndex === -1
      ? [...documents, doc]
      : documents.map((d, i) => (i === existingIndex ? doc : d));
  await writeIndexAndCatalogs(env, updated);
}

/**
 * Removes a published document by slug: deletes `books/<slug>.epub`, drops
 * its index entry, and regenerates the catalog. Returns the removed entry,
 * or `null` if no document has that slug. Permanent and unconfirmed at this
 * layer (DESIGN.md/ROUND2.md Group 5) — the calling model is expected to
 * state what it's about to delete and get the user's go-ahead first.
 */
export async function deleteDocument(env: Env, slug: string): Promise<PublishedDocument | null> {
  const documents = await readDocumentIndex(env);
  const index = documents.findIndex((d) => d.slug === slug);
  if (index === -1) return null;

  const [removed] = documents.splice(index, 1);
  await env.DIGESTS.delete(`books/${slug}.epub`);
  await writeIndexAndCatalogs(env, documents);
  return removed as PublishedDocument;
}

/** Lists every published document — slug, title, publish date. */
export async function listDocuments(
  env: Env
): Promise<Pick<PublishedDocument, "slug" | "title" | "published_at">[]> {
  const documents = await readDocumentIndex(env);
  return documents.map(({ slug, title, published_at }) => ({ slug, title, published_at }));
}
