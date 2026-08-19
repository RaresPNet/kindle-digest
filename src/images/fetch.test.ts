import { describe, it, expect, vi, afterEach } from "vitest";
import { fetchDocumentFigures, MAX_IMAGE_BYTES } from "./fetch";
import { FigureFetchError, TooManyFiguresError } from "./errors";
import type { Section } from "../store/schema";

afterEach(() => {
  vi.unstubAllGlobals();
});

function sectionWithFigure(overrides: {
  sectionKey?: string;
  figureId?: string;
  url?: string;
}): Section {
  const figureId = overrides.figureId ?? "fig1";
  return {
    section_key: overrides.sectionKey ?? "intro",
    heading: "Intro",
    blocks: [{ type: "figure", figure_id: figureId }],
    figures: [
      {
        id: figureId,
        url: overrides.url ?? "https://example.com/img.jpg",
        caption: "A picture",
        author: "Someone",
        source: "https://example.com",
      },
    ],
    evidence: [],
  };
}

function jpegResponse(bytes: Uint8Array, headers: Record<string, string> = {}): Response {
  return new Response(bytes, {
    status: 200,
    headers: { "content-type": "image/jpeg", ...headers },
  });
}

describe("fetchDocumentFigures", () => {
  it("fetches an image, verifying content type and returning its bytes", async () => {
    const bytes = new Uint8Array([1, 2, 3, 4]);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jpegResponse(bytes)));

    const result = await fetchDocumentFigures([sectionWithFigure({})]);
    const image = result.get("intro::fig1");
    expect(image?.contentType).toBe("image/jpeg");
    expect(image?.bytes).toEqual(bytes);
  });

  it("throws FigureFetchError on a non-OK HTTP status", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("nope", { status: 404 }))
    );

    await expect(fetchDocumentFigures([sectionWithFigure({})])).rejects.toThrow(FigureFetchError);
  });

  it("throws FigureFetchError on an unsupported content type", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response("<svg/>", { status: 200, headers: { "content-type": "image/svg+xml" } })
      )
    );

    await expect(fetchDocumentFigures([sectionWithFigure({})])).rejects.toThrow(FigureFetchError);
  });

  it("rejects an image whose declared Content-Length exceeds the cap", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jpegResponse(new Uint8Array([1]), { "content-length": String(MAX_IMAGE_BYTES + 1) })
      )
    );

    await expect(fetchDocumentFigures([sectionWithFigure({})])).rejects.toThrow(FigureFetchError);
  });

  it("rejects an image that exceeds the cap while streaming, even with no Content-Length", async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(MAX_IMAGE_BYTES));
        controller.enqueue(new Uint8Array(1)); // pushes it over the cap
        controller.close();
      },
    });
    const response = new Response(stream, {
      status: 200,
      headers: { "content-type": "image/jpeg" },
    });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response));

    await expect(fetchDocumentFigures([sectionWithFigure({})])).rejects.toThrow(FigureFetchError);
  });

  it("throws TooManyFiguresError past the 12-figure cap, without fetching anything", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const sections: Section[] = Array.from({ length: 13 }, (_, i) =>
      sectionWithFigure({ sectionKey: `s${i}`, figureId: `fig${i}` })
    );

    await expect(fetchDocumentFigures(sections)).rejects.toThrow(TooManyFiguresError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("fetches multiple figures across sections and keys them independently", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async () => jpegResponse(new Uint8Array([9])))
    );

    const sections = [
      sectionWithFigure({ sectionKey: "intro", figureId: "fig1" }),
      sectionWithFigure({ sectionKey: "body", figureId: "fig1" }), // same id, different section
    ];

    const result = await fetchDocumentFigures(sections);
    expect(result.has("intro::fig1")).toBe(true);
    expect(result.has("body::fig1")).toBe(true);
    expect(result.size).toBe(2);
  });
});
