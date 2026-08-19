import { describe, it, expect, vi, afterEach } from "vitest";
import { findImages, resolveCommonsImage } from "./commons";

afterEach(() => {
  vi.unstubAllGlobals();
});

function searchResponse() {
  return {
    query: {
      pages: [
        {
          title: "File:Example One.jpg",
          imageinfo: [
            {
              url: "https://upload.wikimedia.org/example-one-full.jpg",
              descriptionurl: "https://commons.wikimedia.org/wiki/File:Example_One.jpg",
              thumburl: "https://upload.wikimedia.org/800px-example-one.jpg",
              thumbwidth: 800,
              thumbheight: 600,
              width: 4000,
              height: 3000,
              extmetadata: {
                Artist: { value: '<a href="//example.com">Jane Doe</a>' },
                ImageDescription: { value: "<p>A <b>test</b> image.</p>" },
              },
            },
          ],
        },
        {
          title: "File:No Imageinfo.jpg",
        },
      ],
    },
  };
}

describe("findImages", () => {
  it("maps Commons search results into candidates, stripping HTML from metadata", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(JSON.stringify(searchResponse()), { status: 200 }))
    );

    const candidates = await findImages("inkwell", 5);
    expect(candidates).toHaveLength(1);
    expect(candidates[0]).toEqual({
      commons_title: "File:Example One.jpg",
      thumb_url: "https://upload.wikimedia.org/800px-example-one.jpg",
      author: "Jane Doe",
      source: "https://commons.wikimedia.org/wiki/File:Example_One.jpg",
      width: 800,
      height: 600,
      description: "A test image.",
    });
  });

  it("sends a proper User-Agent, unlike the model's own fetch", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ query: {} }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await findImages("inkwell", 5);
    const init = fetchMock.mock.calls[0]?.[1] as { headers: Record<string, string> };
    expect(init.headers["user-agent"]).toMatch(/kindle-digest/);
  });

  it("throws on a non-OK API response", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("nope", { status: 500 })));
    await expect(findImages("inkwell", 5)).rejects.toThrow(/500/);
  });
});

describe("resolveCommonsImage", () => {
  it("resolves a known title to thumb_url/author/source", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(JSON.stringify(searchResponse()), { status: 200 }))
    );
    const resolved = await resolveCommonsImage("File:Example One.jpg");
    expect(resolved.thumb_url).toBe("https://upload.wikimedia.org/800px-example-one.jpg");
    expect(resolved.author).toBe("Jane Doe");
  });

  it("throws when the title doesn't resolve to an image", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ query: { pages: [{ title: "File:Ghost.jpg", missing: true }] } }), {
          status: 200,
        })
      )
    );
    await expect(resolveCommonsImage("File:Ghost.jpg")).rejects.toThrow(/could not be resolved/);
  });
});
