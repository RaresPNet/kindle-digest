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
    url: {
      type: "string",
      description: "Direct image URL, already an appropriately sized rendition. Alternative " +
        "to commons_title — one of the two is required. When used, author and source are also required.",
    },
    commons_title: {
      type: "string",
      description: "A Wikimedia Commons file title from find_images (e.g. \"File:Foo.jpg\"). " +
        "The Worker resolves the thumbnail url, author and source itself — omit author/source " +
        "when using this.",
    },
    caption: { type: "string" },
    author: { type: "string" },
    source: { type: "string", description: "The page the image came from, not the raw file URL." },
  },
  required: ["id", "caption"],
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
    name: "find_images",
    title: "Search Wikimedia Commons for a figure",
    description:
      "Searches Wikimedia Commons for candidate photographs/illustrations matching a query. " +
      "Runs from the Worker, which can reach commons.wikimedia.org and knows the real thumbnail " +
      "URLs — resolve figures this way rather than guessing a /thumb/…/800px-… URL by hand. " +
      "Pick a candidate and pass its commons_title on the Figure. DESIGN.md §3.4.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string" },
        limit: { type: "number", minimum: 1, maximum: 20, description: "Default 8." },
      },
      required: ["query"],
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: {
        candidates: {
          type: "array",
          items: {
            type: "object",
            properties: {
              commons_title: { type: "string" },
              thumb_url: { type: "string" },
              author: { type: "string" },
              source: { type: "string" },
              width: { type: "number" },
              height: { type: "number" },
              description: { type: "string" },
            },
            required: ["commons_title", "thumb_url", "author", "source", "width", "height", "description"],
          },
        },
      },
      required: ["candidates"],
    },
  },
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
        model: {
          type: "string",
          description:
            "The authoring model's own identifier, e.g. \"Claude Opus 5\". Recorded in the " +
            "colophon. Falls back to \"Claude\" when omitted.",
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
      "exactly what to fix; a successful build may still carry warnings. Re-calling on the " +
      "same doc_id replaces the previous publish rather than duplicating it, so a real " +
      "publish is safe to repeat. Pass dry_run: true to run every check and see the result " +
      "shape without publishing anything. DESIGN.md §7, §9.",
    inputSchema: {
      type: "object",
      properties: {
        doc_id: { type: "string" },
        dry_run: {
          type: "boolean",
          description:
            "When true, run every validation and assemble the EPUB in memory but write " +
            "nothing — no book, no catalog change. Use this to check a draft before publishing.",
        },
      },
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
        sources: { type: "number", description: "Cited sources, not merely declared ones." },
        warnings: { type: "array", items: warningSchema },
        dry_run: { type: "boolean" },
      },
      required: [
        "slug",
        "url",
        "words",
        "est_minutes",
        "target_minutes",
        "figures",
        "sources",
        "warnings",
        "dry_run",
      ],
    },
  },
  {
    name: "list_documents",
    title: "List published documents",
    description:
      "Returns slug, title, and publish date for every published document. Call this before " +
      "delete_document — there's no other way to find a slug. DESIGN.md §5, §7.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    outputSchema: {
      type: "object",
      properties: {
        documents: {
          type: "array",
          items: {
            type: "object",
            properties: {
              slug: { type: "string" },
              title: { type: "string" },
              published_at: { type: "string" },
            },
            required: ["slug", "title", "published_at"],
          },
        },
      },
      required: ["documents"],
    },
  },
  {
    name: "delete_document",
    title: "Permanently delete a published document",
    description:
      "Removes a published document: deletes its EPUB, drops it from the catalog index, and " +
      "regenerates the catalog. Deleting on the Kindle only removes the local copy — the " +
      "catalog still lists it until this is called. Permanent and NOT confirmed by this tool " +
      "— state what you're about to delete and get the user's go-ahead in conversation first.",
    inputSchema: {
      type: "object",
      properties: { slug: { type: "string" } },
      required: ["slug"],
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: {
        deleted: {
          type: "object",
          properties: { slug: { type: "string" }, title: { type: "string" } },
          required: ["slug", "title"],
        },
      },
      required: ["deleted"],
    },
  },
] as const;
