import { OUTBOUND_USER_AGENT } from "../userAgent";

/**
 * Server-side Wikimedia Commons resolution (ROUND2.md Group 3). From
 * Claude's own side, `web_fetch` refuses commons.wikimedia.org and image
 * search doesn't expose the underlying `/thumb/…/800px-…` URLs the figure
 * contract requires — so the model can't verify a figure URL before
 * submitting it. The Worker's own `fetch()` isn't restricted and already
 * sends a proper User-Agent, so image resolution moves here.
 */
const COMMONS_API = "https://commons.wikimedia.org/w/api.php";

export interface CommonsCandidate {
  commons_title: string;
  thumb_url: string;
  author: string;
  source: string;
  width: number;
  height: number;
  description: string;
}

interface CommonsImageInfo {
  url?: string;
  descriptionurl?: string;
  thumburl?: string;
  thumbwidth?: number;
  thumbheight?: number;
  width?: number;
  height?: number;
  extmetadata?: {
    Artist?: { value?: string };
    ImageDescription?: { value?: string };
  };
}

interface CommonsPage {
  title: string;
  missing?: boolean;
  imageinfo?: CommonsImageInfo[];
}

interface CommonsApiResponse {
  query?: { pages?: CommonsPage[] };
}

function stripHtml(value: string | undefined): string {
  return (value ?? "").replace(/<[^>]*>/g, "").trim();
}

async function commonsApiRequest(params: Record<string, string>): Promise<CommonsApiResponse> {
  const url = new URL(COMMONS_API);
  url.searchParams.set("format", "json");
  url.searchParams.set("formatversion", "2");
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);

  let response: Response;
  try {
    response = await fetch(url.toString(), { headers: { "user-agent": OUTBOUND_USER_AGENT } });
  } catch (err) {
    throw new Error(`network error contacting Wikimedia Commons (${(err as Error).message})`);
  }
  if (!response.ok) {
    throw new Error(`Wikimedia Commons API returned HTTP ${response.status}`);
  }
  return (await response.json()) as CommonsApiResponse;
}

function pageToCandidate(page: CommonsPage): CommonsCandidate | null {
  const info = page.imageinfo?.[0];
  if (!info || page.missing) return null;
  const meta = info.extmetadata ?? {};
  const thumbUrl = info.thumburl ?? info.url;
  if (!thumbUrl) return null;
  return {
    commons_title: page.title,
    thumb_url: thumbUrl,
    author: stripHtml(meta.Artist?.value) || "Unknown",
    source:
      info.descriptionurl ?? `https://commons.wikimedia.org/wiki/${encodeURIComponent(page.title)}`,
    width: info.thumbwidth ?? info.width ?? 0,
    height: info.thumbheight ?? info.height ?? 0,
    description: stripHtml(meta.ImageDescription?.value),
  };
}

/**
 * Searches Wikimedia Commons for candidate photographs/illustrations. This
 * is the `find_images` MCP tool's implementation — run from the Worker,
 * where outbound network access isn't restricted the way Claude's own
 * tools are.
 */
export async function findImages(query: string, limit: number): Promise<CommonsCandidate[]> {
  const data = await commonsApiRequest({
    action: "query",
    generator: "search",
    gsrsearch: `filetype:bitmap ${query}`,
    gsrnamespace: "6",
    gsrlimit: String(limit),
    prop: "imageinfo",
    iiprop: "url|extmetadata|size",
    iiurlwidth: "800",
  });
  const pages = data.query?.pages ?? [];
  const candidates: CommonsCandidate[] = [];
  for (const page of pages) {
    const candidate = pageToCandidate(page);
    if (candidate) candidates.push(candidate);
  }
  return candidates;
}

/**
 * Resolves one already-known Commons file title to its thumbnail url,
 * author and source page — what `Figure.commons_title` needs at build
 * time. Throws if the title doesn't resolve to an actual file.
 */
export async function resolveCommonsImage(
  commonsTitle: string
): Promise<{ thumb_url: string; author: string; source: string }> {
  const data = await commonsApiRequest({
    action: "query",
    titles: commonsTitle,
    prop: "imageinfo",
    iiprop: "url|extmetadata|size",
    iiurlwidth: "800",
  });
  const page = data.query?.pages?.[0];
  const candidate = page ? pageToCandidate(page) : null;
  if (!candidate) {
    throw new Error(`Commons title "${commonsTitle}" could not be resolved to an image.`);
  }
  return { thumb_url: candidate.thumb_url, author: candidate.author, source: candidate.source };
}
