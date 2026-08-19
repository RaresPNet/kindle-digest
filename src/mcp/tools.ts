// JSON Schemas mirror DESIGN.md §3 field-for-field. They exist so the
// calling Claude can construct valid arguments and see the shape of a
// result up front — actual enforcement happens in src/store (Step 3) and
// src/validate (Step 6), not via schema validation in this Worker.

const blockSchema = {
  type: "object",
  oneOf: [
    {
      properties: { type: { const: "prose" }, xhtml: { type: "string" } },
      required: ["type", "xhtml"],
      additionalProperties: false,
    },
    {
      properties: { type: { const: "interjection" }, xhtml: { type: "string" } },
      required: ["type", "xhtml"],
      additionalProperties: false,
    },
    {
      properties: { type: { const: "figure" }, figure_id: { type: "string" } },
      required: ["type", "figure_id"],
      additionalProperties: false,
    },
    {
      properties: { type: { const: "pullquote" }, xhtml: { type: "string" } },
      required: ["type", "xhtml"],
      additionalProperties: false,
    },
  ],
};

const figureSchema = {
  type: "object",
  properties: {
    id: { type: "string" },
    url: { type: "string" },
    caption: { type: "string" },
    author: { type: "string" },
    source: { type: "string" },
  },
  required: ["id", "url", "caption", "author", "source"],
  additionalProperties: false,
};

const evidenceSchema = {
  type: "object",
  properties: {
    id: { type: "string" },
    url: { type: "string" },
    title: { type: "string" },
    author: { type: "string" },
    retrieved_at: { type: "string", description: "ISO 8601, when this was actually fetched" },
    supports: { type: "string", description: "Original prose describing the contribution — never a quotation" },
  },
  required: ["id", "url", "title", "retrieved_at", "supports"],
  additionalProperties: false,
};

const warningSchema = {
  type: "object",
  properties: { code: { type: "string" }, message: { type: "string" } },
  required: ["code", "message"],
};

export const TOOLS = [
  {
    name: "begin_document",
    title: "Begin a research digest",
    description:
      "Create a new draft document and return its doc_id. Call this once, before drafting " +
      "any sections. DESIGN.md §3.1.",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string" },
        subtitle: { type: "string" },
        summary: {
          type: "string",
          description: "One-line description. Becomes the EPUB's dc:description and the OPDS catalog blurb.",
        },
        topic_tags: {
          type: "array",
          items: { type: "string" },
          minItems: 1,
          maxItems: 6,
          description: "1-6 lowercase tags, used for catalog facets.",
        },
        target_minutes: { type: "number", minimum: 3, maximum: 60 },
        target_pages: {
          type: "number",
          minimum: 1,
          description: "Mutually exclusive with target_minutes.",
        },
      },
      required: ["title", "summary", "topic_tags"],
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: { doc_id: { type: "string" } },
      required: ["doc_id"],
    },
  },
  {
    name: "add_section",
    title: "Add a section to a draft",
    description:
      "Adds one section to a draft, or replaces it in place if section_key was already " +
      "used — safe to retry. Draft the entire essay in conversation first, then transport " +
      "it section by section; this is not a write-as-you-go workflow. DESIGN.md §3.2, §7.",
    inputSchema: {
      type: "object",
      properties: {
        doc_id: { type: "string" },
        section_key: { type: "string", description: "Client-supplied idempotency key, unique per document." },
        heading: { type: "string" },
        blocks: { type: "array", items: blockSchema },
        figures: { type: "array", items: figureSchema, description: "Figures referenced by blocks in this section." },
        evidence: { type: "array", items: evidenceSchema, description: "Evidence cited by blocks in this section." },
      },
      required: ["doc_id", "section_key", "heading", "blocks", "figures", "evidence"],
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: {
        doc_id: { type: "string" },
        section_key: { type: "string" },
      },
      required: ["doc_id", "section_key"],
    },
  },
  {
    name: "finalize",
    title: "Validate, assemble, and publish a digest",
    description:
      "Validates the draft's structure, fetches its figures, assembles an EPUB, and " +
      "publishes it to the Kindle catalog. Hard failures reject the build and describe " +
      "exactly what to fix; a successful build may still carry warnings. DESIGN.md §7, §9.",
    inputSchema: {
      type: "object",
      properties: { doc_id: { type: "string" } },
      required: ["doc_id"],
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: {
        slug: { type: "string" },
        url: { type: "string" },
        words: { type: "number" },
        est_minutes: { type: "number" },
        target_minutes: { type: "number" },
        figures: { type: "number" },
        sources: { type: "number" },
        warnings: { type: "array", items: warningSchema },
      },
      required: ["slug", "url", "words", "est_minutes", "target_minutes", "figures", "sources", "warnings"],
    },
  },
] as const;
