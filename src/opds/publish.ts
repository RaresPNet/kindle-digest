import type { Env } from "../types";
import type { PublishedDocument } from "./types";
import { generateCatalogs } from "./catalog";

const DOCUMENTS_INDEX_KEY = "index/documents.json";

async function readDocumentIndex(env: Env): Promise<PublishedDocument[]> {
  const obj = await env.DIGESTS.get(DOCUMENTS_INDEX_KEY);
  if (!obj) return [];
  return await obj.json<PublishedDocument[]>();
}

/**
 * Appends one published document to the permanent index and regenerates
 * every catalog object in R2 from the full index — DESIGN.md §10: on
 * every successful `finalize`, never pruned, never built by listing the
 * bucket. Call this only after the EPUB itself has been written to
 * `books/<slug>.epub`.
 */
export async function publishDocument(env: Env, doc: PublishedDocument): Promise<void> {
  const documents = [...(await readDocumentIndex(env)), doc];
  const catalogs = generateCatalogs(documents, new Date());

  await Promise.all([
    env.DIGESTS.put(DOCUMENTS_INDEX_KEY, JSON.stringify(documents)),
    env.DIGESTS.put("catalog/root.xml", catalogs.root),
    env.DIGESTS.put("catalog/all.xml", catalogs.all),
    env.DIGESTS.put("catalog/recent.xml", catalogs.recent),
    ...[...catalogs.topics.entries()].map(([encodedTag, xml]) =>
      env.DIGESTS.put(`catalog/topic/${encodedTag}.xml`, xml)
    ),
  ]);
}
