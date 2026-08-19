import { describe, it, expect, vi, afterEach } from "vitest";
import { resolveDraftFigures } from "./resolve";
import type { Draft } from "../store/schema";

afterEach(() => {
  vi.unstubAllGlobals();
});

function commonsApiResponse() {
  return {
    query: {
      pages: [
        {
          title: "File:Inkwell.jpg",
          imageinfo: [
            {
              thumburl: "https://upload.wikimedia.org/800px-inkwell.jpg",
              thumbwidth: 800,
              thumbheight: 600,
              extmetadata: { Artist: { value: "Jane Doe" } },
            },
          ],
        },
      ],
    },
  };
}

function draftWith(figures: Draft["sections"][number]["figures"]): Draft {
  return {
    doc_id: "doc-1",
    created_at: "2026-08-19T00:00:00Z",
    metadata: { title: "T", summary: "S", topic_tags: ["x"] },
    sections: [
      {
        section_key: "intro",
        heading: "Intro",
        blocks: [{ type: "figure", figure_id: "fig1" }],
        figures,
        evidence: [],
      },
    ],
  };
}

describe("resolveDraftFigures", () => {
  it("fills in url/author/source for a commons_title figure", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(JSON.stringify(commonsApiResponse()), { status: 200 }))
    );

    const draft = draftWith([{ id: "fig1", commons_title: "File:Inkwell.jpg", caption: "An inkwell" }]);
    const resolved = await resolveDraftFigures(draft);

    const figure = resolved.sections[0]!.figures[0]!;
    expect(figure.url).toBe("https://upload.wikimedia.org/800px-inkwell.jpg");
    expect(figure.author).toBe("Jane Doe");
    expect(figure.source).toBe("https://commons.wikimedia.org/wiki/File%3AInkwell.jpg");
  });

  it("leaves an explicit-url figure unchanged", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const draft = draftWith([
      { id: "fig1", url: "https://example.com/img.jpg", caption: "C", author: "A", source: "S" },
    ]);
    const resolved = await resolveDraftFigures(draft);

    expect(resolved.sections[0]!.figures[0]).toEqual(draft.sections[0]!.figures[0]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("throws a FigureFetchError-shaped error when the commons_title doesn't resolve", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(JSON.stringify({ query: { pages: [] } }), { status: 200 }))
    );

    const draft = draftWith([{ id: "fig1", commons_title: "File:Ghost.jpg", caption: "An inkwell" }]);
    await expect(resolveDraftFigures(draft)).rejects.toThrow(/fig1/);
  });
});
