import { describe, it, expect, vi, afterEach } from "vitest";
import { validateDraft, assertValid, BuildRejectedError } from "./index";
import type { Draft, DocumentMetadata, Section, Evidence, Figure } from "../store/schema";

afterEach(() => {
  vi.unstubAllGlobals();
});

function okHead(): Response {
  return new Response(null, { status: 200 });
}

function metadata(overrides: Partial<DocumentMetadata> = {}): DocumentMetadata {
  return {
    title: "T",
    summary: "A one-line summary.",
    topic_tags: ["x"],
    target_minutes: 10,
    ...overrides,
  };
}

function evidence(overrides: Partial<Evidence> = {}): Evidence {
  return {
    id: "e1",
    url: "https://example.com/e1",
    title: "A Source",
    retrieved_at: "2026-08-01T00:00:00Z",
    supports: "Background info.",
    ...overrides,
  };
}

function figure(overrides: Partial<Figure> = {}): Figure {
  return {
    id: "fig1",
    url: "https://example.com/fig1.jpg",
    caption: "A picture",
    author: "Someone",
    source: "https://example.com",
    ...overrides,
  };
}

function draft(sections: Section[], metadataOverrides: Partial<DocumentMetadata> = {}): Draft {
  return {
    doc_id: "doc-1",
    created_at: "2026-08-19T00:00:00Z",
    metadata: metadata(metadataOverrides),
    sections,
  };
}

function citedProseSection(overrides: Partial<Section> = {}): Section {
  return {
    section_key: "intro",
    heading: "Intro",
    blocks: [
      {
        type: "prose",
        xhtml:
          '<p>Ink is old<a epub:type="noteref" role="doc-noteref" href="#e1"><sup>*</sup></a>.</p>',
      },
    ],
    figures: [],
    evidence: [evidence()],
    ...overrides,
  };
}

describe("validateDraft — hard failures", () => {
  it("E_EMPTY_DOCUMENT: no sections at all", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(okHead()));
    const { errors } = await validateDraft(draft([]));
    expect(errors.map((e) => e.code)).toContain("E_EMPTY_DOCUMENT");
  });

  it("E_EMPTY_DOCUMENT: sections exist but none has a prose block", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(okHead()));
    const section: Section = {
      section_key: "s1",
      heading: "H",
      blocks: [{ type: "pullquote", xhtml: "<p>Quote.</p>" }],
      figures: [],
      evidence: [],
    };
    const { errors } = await validateDraft(draft([section]));
    expect(errors.map((e) => e.code)).toContain("E_EMPTY_DOCUMENT");
  });

  it("E_DANGLING_NOTEREF: cites an evidence id that doesn't exist", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(okHead()));
    const section: Section = {
      section_key: "s1",
      heading: "H",
      blocks: [
        {
          type: "prose",
          xhtml:
            '<p>Claim<a epub:type="noteref" role="doc-noteref" href="#ghost"><sup>*</sup></a>.</p>',
        },
      ],
      figures: [],
      evidence: [],
    };
    const { errors } = await validateDraft(draft([section]));
    expect(errors.map((e) => e.code)).toContain("E_DANGLING_NOTEREF");
  });

  it("E_DEAD_SOURCE: an evidence URL fails a HEAD request", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(null, { status: 404 }))
    );
    const { errors } = await validateDraft(draft([citedProseSection()]));
    expect(errors.map((e) => e.code)).toContain("E_DEAD_SOURCE");
  });

  it("E_FIGURE_MISSING_FIELD: a figure with an empty field", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(okHead()));
    const section = citedProseSection({
      figures: [figure({ caption: "" })],
    });
    const { errors } = await validateDraft(draft([section]));
    expect(errors.map((e) => e.code)).toContain("E_FIGURE_MISSING_FIELD");
  });

  it("E_TOO_MANY_FIGURES: more than 12 figures", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(okHead()));
    const section = citedProseSection({
      blocks: [
        ...citedProseSection().blocks,
        ...Array.from({ length: 13 }, (_, i) => ({
          type: "figure" as const,
          figure_id: `fig${i}`,
        })),
      ],
      figures: Array.from({ length: 13 }, (_, i) => figure({ id: `fig${i}` })),
    });
    const { errors } = await validateDraft(draft([section]));
    expect(errors.map((e) => e.code)).toContain("E_TOO_MANY_FIGURES");
  });

  it("E_TOO_MANY_SOURCES: more than 30 evidence entries", async () => {
    const fetchMock = vi.fn().mockResolvedValue(okHead());
    vi.stubGlobal("fetch", fetchMock);
    const section = citedProseSection({
      evidence: Array.from({ length: 31 }, (_, i) => evidence({ id: `e${i}` })),
    });
    const { errors } = await validateDraft(draft([section]));
    expect(errors.map((e) => e.code)).toContain("E_TOO_MANY_SOURCES");
    // Skips the HEAD-check pass entirely once the cap has already fired.
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("E_UNKNOWN_FIGURE_REF: a figure block referencing a nonexistent figure id", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(okHead()));
    const section = citedProseSection({
      blocks: [...citedProseSection().blocks, { type: "figure", figure_id: "does-not-exist" }],
      figures: [],
    });
    const { errors } = await validateDraft(draft([section]));
    expect(errors.map((e) => e.code)).toContain("E_UNKNOWN_FIGURE_REF");
  });
});

describe("validateDraft — warnings", () => {
  it("W_UNCITED_EVIDENCE: an evidence entry never referenced in the text", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(okHead()));
    const section = citedProseSection({
      evidence: [evidence(), evidence({ id: "e2", url: "https://example.com/e2" })],
    });
    const { errors, warnings } = await validateDraft(draft([section]));
    expect(errors).toEqual([]);
    expect(warnings.map((w) => w.code)).toContain("W_UNCITED_EVIDENCE");
  });

  it("W_LENGTH_DEVIATION: actual read time more than 25% off target", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(okHead()));
    const section = citedProseSection();
    section.blocks = [
      {
        type: "prose",
        xhtml:
          '<p>Just a few words here<a epub:type="noteref" role="doc-noteref" href="#e1"><sup>*</sup></a>.</p>',
      },
    ];
    const { errors, warnings } = await validateDraft(draft([section], { target_minutes: 30 }));
    expect(errors).toEqual([]);
    expect(warnings.map((w) => w.code)).toContain("W_LENGTH_DEVIATION");
  });

  it("W_UNCITED_SECTION: prose with no citations at all, elsewhere in a cited document", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(okHead()));
    const uncited: Section = {
      section_key: "s1",
      heading: "H",
      blocks: [{ type: "prose", xhtml: "<p>No citations here.</p>" }],
      figures: [],
      evidence: [],
    };
    const { errors, warnings } = await validateDraft(draft([uncited, citedProseSection()]));
    expect(errors).toEqual([]);
    expect(warnings.map((w) => w.code)).toContain("W_UNCITED_SECTION");
  });

  it("E_NO_CITATIONS: no noteref anywhere in the document, hard failure not a warning", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(okHead()));
    const section: Section = {
      section_key: "s1",
      heading: "H",
      blocks: [{ type: "prose", xhtml: "<p>No citations anywhere in this document.</p>" }],
      figures: [],
      evidence: [],
    };
    const { errors } = await validateDraft(draft([section]));
    expect(errors.map((e) => e.code)).toContain("E_NO_CITATIONS");
  });

  it("a clean document has no errors and no warnings", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(okHead()));
    const section = citedProseSection();
    // Long enough prose to keep W_LENGTH_DEVIATION from firing against a
    // low target_minutes.
    section.blocks = [
      {
        type: "prose",
        xhtml:
          '<p>' +
          Array.from({ length: 230 }, () => "word").join(" ") +
          '<a epub:type="noteref" role="doc-noteref" href="#e1"><sup>*</sup></a>.</p>',
      },
    ];
    const { errors, warnings } = await validateDraft(draft([section], { target_minutes: 1 }));
    expect(errors).toEqual([]);
    expect(warnings).toEqual([]);
  });
});

describe("assertValid", () => {
  it("throws BuildRejectedError carrying every hard failure at once", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(okHead()));
    await expect(assertValid(draft([]))).rejects.toThrow(BuildRejectedError);
  });

  it("returns warnings on a successful build instead of throwing", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(okHead()));
    const section = citedProseSection({
      evidence: [evidence(), evidence({ id: "e2", url: "https://example.com/e2" })],
    });
    const warnings = await assertValid(draft([section]));
    expect(warnings.map((w) => w.code)).toContain("W_UNCITED_EVIDENCE");
  });
});
