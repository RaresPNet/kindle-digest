import { describe, it, expect } from "vitest";
import type { Env } from "../types";
import { createDraft, addSection, getDraft, ValidationError, DraftNotFoundError } from "./drafts";
import { createTestR2Bucket } from "./testR2";
import type { DocumentMetadata, SectionInput } from "./schema";

function testEnv(): Env {
  return {
    DIGESTS: createTestR2Bucket(),
    MCP_PATH_SECRET: "test",
    OPDS_PATH_SECRET: "test",
  };
}

function metadata(overrides: Partial<DocumentMetadata> = {}): DocumentMetadata {
  return {
    title: "T",
    summary: "A one-line summary.",
    topic_tags: ["x"],
    ...overrides,
  };
}

function section(overrides: Partial<SectionInput> = {}): SectionInput {
  return {
    doc_id: "",
    section_key: "intro",
    heading: "Introduction",
    blocks: [{ type: "prose", xhtml: "<p>Hello.</p>" }],
    figures: [],
    evidence: [],
    ...overrides,
  };
}

describe("createDraft", () => {
  it("creates a draft and returns an opaque doc_id", async () => {
    const env = testEnv();
    const { doc_id } = await createDraft(
      env,
      metadata({ title: "A Short History of Ink", topic_tags: ["history"], target_minutes: 15 })
    );
    expect(doc_id).toBeTruthy();

    const draft = await getDraft(env, doc_id);
    expect(draft).not.toBeNull();
    expect(draft?.metadata.title).toBe("A Short History of Ink");
    expect(draft?.sections).toEqual([]);
  });

  it("rejects missing title", async () => {
    const env = testEnv();
    await expect(createDraft(env, metadata({ title: "" }))).rejects.toThrow(ValidationError);
  });

  it("rejects missing summary", async () => {
    const env = testEnv();
    await expect(createDraft(env, metadata({ summary: "" }))).rejects.toThrow(ValidationError);
  });

  it("rejects target_minutes and target_pages together", async () => {
    const env = testEnv();
    await expect(
      createDraft(env, metadata({ target_minutes: 10, target_pages: 5 }))
    ).rejects.toThrow(ValidationError);
  });

  it("rejects more than 6 topic_tags", async () => {
    const env = testEnv();
    await expect(
      createDraft(env, metadata({ topic_tags: ["a", "b", "c", "d", "e", "f", "g"] }))
    ).rejects.toThrow(ValidationError);
  });
});

describe("addSection", () => {
  it("appends sections in submission order", async () => {
    const env = testEnv();
    const { doc_id } = await createDraft(env, metadata());

    await addSection(env, section({ doc_id, section_key: "intro", heading: "Intro" }));
    await addSection(env, section({ doc_id, section_key: "body", heading: "Body" }));

    const draft = await getDraft(env, doc_id);
    expect(draft?.sections.map((s) => s.section_key)).toEqual(["intro", "body"]);
  });

  it("is idempotent on section_key: a retry replaces, not duplicates", async () => {
    const env = testEnv();
    const { doc_id } = await createDraft(env, metadata());

    await addSection(env, section({ doc_id, section_key: "intro", heading: "Intro v1" }));
    await addSection(env, section({ doc_id, section_key: "intro", heading: "Intro v2" }));

    const draft = await getDraft(env, doc_id);
    expect(draft?.sections).toHaveLength(1);
    expect(draft?.sections[0]?.heading).toBe("Intro v2");
  });

  it("keeps original position when a section is replaced", async () => {
    const env = testEnv();
    const { doc_id } = await createDraft(env, metadata());

    await addSection(env, section({ doc_id, section_key: "a", heading: "A" }));
    await addSection(env, section({ doc_id, section_key: "b", heading: "B" }));
    await addSection(env, section({ doc_id, section_key: "a", heading: "A revised" }));

    const draft = await getDraft(env, doc_id);
    expect(draft?.sections.map((s) => s.section_key)).toEqual(["a", "b"]);
    expect(draft?.sections[0]?.heading).toBe("A revised");
  });

  it("throws DraftNotFoundError for an unknown doc_id", async () => {
    const env = testEnv();
    await expect(
      addSection(env, section({ doc_id: "does-not-exist" }))
    ).rejects.toThrow(DraftNotFoundError);
  });

  it("rejects a missing section_key", async () => {
    const env = testEnv();
    const { doc_id } = await createDraft(env, metadata());
    await expect(
      addSection(env, section({ doc_id, section_key: "" }))
    ).rejects.toThrow(ValidationError);
  });
});

describe("getDraft", () => {
  it("reads the accumulated document back intact, including figures and evidence", async () => {
    const env = testEnv();
    const { doc_id } = await createDraft(env, metadata({ target_minutes: 10 }));

    await addSection(
      env,
      section({
        doc_id,
        section_key: "intro",
        heading: "Intro",
        blocks: [
          { type: "prose", xhtml: '<p>See<a href="#e1"><sup>*</sup></a>.</p>' },
          { type: "figure", figure_id: "fig1" },
        ],
        figures: [
          {
            id: "fig1",
            url: "https://example.com/img.jpg",
            caption: "A picture",
            author: "Someone",
            source: "https://example.com",
          },
        ],
        evidence: [
          {
            id: "e1",
            url: "https://example.com/source",
            title: "A Source",
            retrieved_at: "2026-08-19T00:00:00Z",
            supports: "Background on the topic.",
          },
        ],
      })
    );

    const draft = await getDraft(env, doc_id);
    expect(draft?.sections[0]?.figures[0]?.id).toBe("fig1");
    expect(draft?.sections[0]?.evidence[0]?.id).toBe("e1");
    expect(draft?.sections[0]?.blocks).toHaveLength(2);
  });

  it("returns null for an unknown doc_id", async () => {
    const env = testEnv();
    expect(await getDraft(env, "nope")).toBeNull();
  });
});
