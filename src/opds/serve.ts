import type { Env } from "../types";

const ATOM_XML = "application/atom+xml"; // DESIGN.md §10: some KOReader builds reject text/xml
const EPUB_ZIP = "application/epub+zip";

async function serveStoredObject(env: Env, key: string, contentType: string): Promise<Response> {
  // DESIGN.md §10: the Worker only streams stored objects — never lists
  // the bucket per request, which is what keeps this inside the CPU budget.
  const object = await env.DIGESTS.get(key);
  if (!object) return new Response("Not found", { status: 404 });
  return new Response(object.body, { headers: { "content-type": contentType } });
}

/**
 * Routes everything under `/opds/<secret>/*` (auth already checked by the
 * caller) to a stored R2 object. DESIGN.md §6 route table.
 */
export async function serveOpds(subpath: string, env: Env): Promise<Response> {
  if (subpath === "/catalog.xml") {
    return serveStoredObject(env, "catalog/root.xml", ATOM_XML);
  }
  if (subpath === "/all.xml") {
    return serveStoredObject(env, "catalog/all.xml", ATOM_XML);
  }
  if (subpath === "/recent.xml") {
    return serveStoredObject(env, "catalog/recent.xml", ATOM_XML);
  }

  const topicMatch = subpath.match(/^\/topic\/([^/]+)\.xml$/);
  if (topicMatch) {
    return serveStoredObject(env, `catalog/topic/${topicMatch[1]}.xml`, ATOM_XML);
  }

  const bookMatch = subpath.match(/^\/books\/([^/]+)\.epub$/);
  if (bookMatch) {
    return serveStoredObject(env, `books/${bookMatch[1]}.epub`, EPUB_ZIP);
  }

  return new Response("Not found", { status: 404 });
}
