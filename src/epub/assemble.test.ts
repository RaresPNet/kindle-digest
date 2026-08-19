import { describe, it, expect } from "vitest";
import { unzipSync } from "fflate";
import { assembleEpub } from "./assemble";
import { figureKey } from "./figures";
import type { Draft } from "../store/schema";

// 1x1 transparent PNG, well-formed enough for byte-level tests. Real
// fetched image bytes arrive from Step 5; this just proves embedding works.
const PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

function pngBytes(): Uint8Array {
  const binary = atob(PNG_BASE64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function fixtureDraft(): Draft {
  return {
    doc_id: "doc-1",
    created_at: "2026-08-19T00:00:00Z",
    metadata: {
      title: "A Short History of Ink",
      subtitle: "How writing survived a thousand bad ideas",
      summary:
        "A short essay on how iron gall ink's instability shaped what survives from the historical record.",
      topic_tags: ["history", "writing"],
      target_minutes: 12,
    },
    sections: [
      {
        section_key: "intro",
        heading: "Introduction",
        blocks: [
          {
            type: "prose",
            xhtml:
              '<p>Ink is old<a epub:type="noteref" role="doc-noteref" href="#e1"><sup>*</sup></a> ' +
              'and stubborn<a epub:type="noteref" role="doc-noteref" href="#e1"><sup>*</sup></a>.</p>' +
              '<p>It also spread<a epub:type="noteref" role="doc-noteref" href="#e2"><sup>*</sup></a>.</p>',
          },
          {
            type: "interjection",
            xhtml:
              '<p>Honestly, ink history is underrated' +
              '<a epub:type="noteref" role="doc-noteref" href="#e1"><sup>*</sup></a>.</p>',
          },
          { type: "figure", figure_id: "fig1" },
        ],
        figures: [
          {
            id: "fig1",
            url: "https://example.com/ink.png",
            caption: "An inkwell",
            author: "Jane Doe",
            source: "https://example.com/gallery",
          },
        ],
        evidence: [
          {
            id: "e1",
            url: "https://example.com/e1",
            title: "The Origins of Ink",
            author: "A. Historian",
            retrieved_at: "2026-08-01T00:00:00Z",
            supports: "General background on early ink formulations.",
          },
          {
            id: "e2",
            url: "https://example.com/e2",
            title: "Ink Trade Routes",
            retrieved_at: "2026-08-02T00:00:00Z",
            supports: "How ink recipes spread along trade routes.",
          },
        ],
      },
      {
        section_key: "conclusion",
        heading: "Conclusion",
        blocks: [{ type: "pullquote", xhtml: "<p>Ink outlives its writers.</p>" }],
        figures: [],
        evidence: [],
      },
    ],
  };
}

function assembleFixture() {
  const images = new Map([
    [figureKey("intro", "fig1"), { bytes: pngBytes(), contentType: "image/png" }],
  ]);
  return assembleEpub({
    draft: fixtureDraft(),
    model: "Claude",
    generatedAt: new Date("2026-08-19T12:00:00Z"),
    images,
  });
}

describe("assembleEpub", () => {
  it("puts mimetype first in the zip, uncompressed", () => {
    const { epub } = assembleFixture();
    expect(epub[0]).toBe(0x50); // local file header signature "PK\x03\x04"
    expect(epub[1]).toBe(0x4b);
    expect(epub[2]).toBe(0x03);
    expect(epub[3]).toBe(0x04);

    const compressionMethod = epub[8]! | (epub[9]! << 8);
    expect(compressionMethod).toBe(0); // STORED

    const filenameLength = epub[26]! | (epub[27]! << 8);
    const filename = new TextDecoder().decode(epub.slice(30, 30 + filenameLength));
    expect(filename).toBe("mimetype");

    const content = new TextDecoder().decode(epub.slice(30 + filenameLength, 30 + filenameLength + 20));
    expect(content).toBe("application/epub+zip");
  });

  it("produces a zip Calibre/KOReader can open, with all required parts", () => {
    const { epub } = assembleFixture();
    const files = unzipSync(epub);

    expect(Object.keys(files)).toEqual(
      expect.arrayContaining([
        "mimetype",
        "META-INF/container.xml",
        "OEBPS/content.opf",
        "OEBPS/nav.xhtml",
        "OEBPS/style.css",
        "OEBPS/text/ch01.xhtml",
        "OEBPS/text/ch02.xhtml",
        "OEBPS/text/sources.xhtml",
        "OEBPS/text/colophon.xhtml",
        "OEBPS/images/fig01.png",
      ])
    );
  });

  it("assigns citation numbers in first-citation order and reuses them", () => {
    const { epub } = assembleFixture();
    const files = unzipSync(epub);
    const ch01 = new TextDecoder().decode(files["OEBPS/text/ch01.xhtml"]);

    // e1 cited first (twice in the same paragraph) -> "1"; e2 second -> "2".
    expect(ch01).toContain("<sup>1</sup>");
    expect(ch01).toContain("<sup>2</sup>");
    expect(ch01).not.toContain("<sup>3</sup>");
  });

  it("places the footnote immediately after the referencing paragraph, once per chapter", () => {
    const { epub } = assembleFixture();
    const files = unzipSync(epub);
    const ch01 = new TextDecoder().decode(files["OEBPS/text/ch01.xhtml"]);

    const firstParagraphEnd = ch01.indexOf("</p>");
    const firstFootnote = ch01.indexOf('<aside epub:type="footnote"');
    expect(firstFootnote).toBeGreaterThan(firstParagraphEnd);
    expect(firstFootnote).toBeLessThan(ch01.indexOf("<p>It also spread"));

    // e1 is cited three times in this chapter (twice in prose, once in the
    // interjection) but should only get one footnote aside.
    const e1FootnoteCount = ch01.split('id="e1"').length - 1;
    expect(e1FootnoteCount).toBe(1);
  });

  it("sets dc:description from metadata.summary", () => {
    const { epub } = assembleFixture();
    const files = unzipSync(epub);
    const opf = new TextDecoder().decode(files["OEBPS/content.opf"]);
    expect(opf).toContain(
      "<dc:description>A short essay on how iron gall ink&apos;s instability shaped what survives from the historical record.</dc:description>"
    );
  });

  it("omits dc:creator, sets dc:contributor to the model, and formats dc:title with topic and date", () => {
    const { epub } = assembleFixture();
    const files = unzipSync(epub);
    const opf = new TextDecoder().decode(files["OEBPS/content.opf"]);
    expect(opf).not.toContain("dc:creator");
    expect(opf).toContain("<dc:contributor>Claude</dc:contributor>");
    expect(opf).toContain(
      "<dc:title>A Short History of Ink — history — 2026-08-19</dc:title>"
    );
  });

  it("wraps interjections structurally with a byline, not colour", () => {
    const { epub } = assembleFixture();
    const files = unzipSync(epub);
    const ch01 = new TextDecoder().decode(files["OEBPS/text/ch01.xhtml"]);
    expect(ch01).toContain('<aside epub:type="sidebar" class="interjection">');
    expect(ch01).toContain('<p class="byline">— Claude</p>');
  });

  it("embeds the figure with caption, author and source", () => {
    const { epub } = assembleFixture();
    const files = unzipSync(epub);
    const ch01 = new TextDecoder().decode(files["OEBPS/text/ch01.xhtml"]);
    expect(ch01).toContain('<img src="../images/fig01.png"');
    expect(ch01).toContain("An inkwell");
    expect(ch01).toContain("Jane Doe");

    const png = files["OEBPS/images/fig01.png"];
    expect(png).toEqual(pngBytes());
  });

  it("stores the sources chapter numbered in first-citation order with supports text", () => {
    const { epub } = assembleFixture();
    const files = unzipSync(epub);
    const sources = new TextDecoder().decode(files["OEBPS/text/sources.xhtml"]);
    expect(sources.indexOf("The Origins of Ink")).toBeLessThan(sources.indexOf("Ink Trade Routes"));
    expect(sources).toContain("General background on early ink formulations.");
  });

  it("writes a colophon with model, dates, and figure/source counts", () => {
    const { epub, words, estMinutes, figureCount, sourceCount } = assembleFixture();
    const files = unzipSync(epub);
    const colophon = new TextDecoder().decode(files["OEBPS/text/colophon.xhtml"]);
    expect(colophon).toContain("Claude");
    expect(colophon).toContain("2026-08-19");
    expect(colophon).toContain("AI language model");
    expect(colophon).toContain(`${figureCount}`);
    expect(colophon).toContain(`${sourceCount}`);
    expect(words).toBeGreaterThan(0);
    expect(estMinutes).toBeGreaterThanOrEqual(0);
  });

  it("throws a clear error if a referenced figure has no supplied image bytes", () => {
    expect(() =>
      assembleEpub({
        draft: fixtureDraft(),
        model: "Claude",
        generatedAt: new Date(),
        images: new Map(),
      })
    ).toThrow(/fig1/);
  });

  it("excludes captions, Sources and colophon text from the word count", () => {
    const { words } = assembleFixture();
    // Only the prose/interjection/pullquote text should count: roughly
    // "Ink is old and stubborn. It also spread." (7) + interjection (6) +
    // pullquote (4) = ~17 words, nowhere near counting captions/sources too.
    expect(words).toBeLessThan(30);
  });
});
