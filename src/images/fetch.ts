import type { Section } from "../store/schema";
import { indexFigures } from "../epub/figures";
import type { FetchedImage } from "../epub/render";
import { FigureFetchError, TooManyFiguresError } from "./errors";
import { OUTBOUND_USER_AGENT } from "../userAgent";

// DESIGN.md §11: 12 figures + 30 HEAD checks (Step 6) = 42 subrequests,
// deliberately under the free plan's 50-per-request limit.
export const MAX_FIGURES_PER_DOCUMENT = 12;

// Not specified in DESIGN.md — figure URLs are expected to already be an
// appropriately sized rendition (e.g. Wikimedia's 800px thumb form), so a
// well-formed request should land far under this. It exists purely as a
// backstop against a misbehaving or malicious URL, chosen to comfortably
// fit inside a Worker's memory budget for one request.
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

const ALLOWED_CONTENT_TYPES = new Set(["image/jpeg", "image/png", "image/gif", "image/webp"]);

function normalizeContentType(header: string | null): string {
  return (header ?? "").split(";")[0]!.trim().toLowerCase();
}

async function readCapped(body: ReadableStream<Uint8Array>, maxBytes: number): Promise<Uint8Array> {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new Error(`exceeds the ${maxBytes}-byte cap`);
    }
    chunks.push(value);
  }
  const result = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  return result;
}

/**
 * Fetches one figure image, verifying content type and enforcing the size
 * cap. Does not resize — DESIGN.md/IMPLEMENTATION_PLAN.md Step 5: there is
 * no image library available and the CPU budget is 10ms, so the URL must
 * already point at an appropriately sized rendition.
 */
async function fetchOneImage(url: string): Promise<FetchedImage> {
  let response: Response;
  try {
    response = await fetch(url, { headers: { "user-agent": OUTBOUND_USER_AGENT } });
  } catch (err) {
    throw new Error(`network error (${(err as Error).message})`);
  }
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }

  const contentType = normalizeContentType(response.headers.get("content-type"));
  if (!ALLOWED_CONTENT_TYPES.has(contentType)) {
    throw new Error(`unsupported content-type "${contentType || "(missing)"}"`);
  }

  const declaredLength = response.headers.get("content-length");
  if (declaredLength && Number(declaredLength) > MAX_IMAGE_BYTES) {
    throw new Error(`declared size ${declaredLength} exceeds the ${MAX_IMAGE_BYTES}-byte cap`);
  }
  if (!response.body) {
    throw new Error("empty response body");
  }

  const bytes = await readCapped(response.body, MAX_IMAGE_BYTES);
  return { bytes, contentType };
}

/**
 * Fetches every figure referenced by a figure block across the whole
 * document, keyed the same way `assembleEpub()` expects
 * (`figureKey(section_key, figure_id)`). Any single failure — cap exceeded,
 * bad status, wrong content type — aborts the whole document: DESIGN.md §9,
 * a figure fetch failure is a hard error, never a silent omission.
 */
export async function fetchDocumentFigures(sections: Section[]): Promise<Map<string, FetchedImage>> {
  const indexed = indexFigures(sections);
  if (indexed.size > MAX_FIGURES_PER_DOCUMENT) {
    throw new TooManyFiguresError(indexed.size, MAX_FIGURES_PER_DOCUMENT);
  }

  const entries = await Promise.all(
    [...indexed.entries()].map(async ([key, indexedFigure]) => {
      // By the time this runs, commons_title figures have already been
      // resolved to a url (src/images/resolve.ts); a still-missing url here
      // means the figure was malformed before it ever reached validation.
      const url = indexedFigure.figure.url ?? "";
      try {
        if (!url) throw new Error("no url or resolvable commons_title");
        return [key, await fetchOneImage(url)] as const;
      } catch (err) {
        throw new FigureFetchError(
          indexedFigure.sectionKey,
          indexedFigure.figure.id,
          url,
          (err as Error).message
        );
      }
    })
  );

  return new Map(entries);
}
