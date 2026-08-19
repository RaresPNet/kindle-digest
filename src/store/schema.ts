// Draft document schema. Mirrors DESIGN.md §3 exactly — the Worker does not
// interpret ids beyond uniqueness and reference resolution.

export type BlockType = "prose" | "interjection" | "figure" | "pullquote";

export type Block =
  | { type: "prose"; xhtml: string }
  | { type: "interjection"; xhtml: string }
  | { type: "figure"; figure_id: string }
  | { type: "pullquote"; xhtml: string };

export interface Figure {
  id: string;
  /** One of url/commons_title is required. Explicit url path: author and source are required. */
  url?: string;
  /** Alternative to url — a Wikimedia Commons file title (e.g. "File:Foo.jpg"). When present,
   *  the Worker resolves the thumbnail url, author and source page itself; the model supplies
   *  only id and caption. */
  commons_title?: string;
  caption: string;
  /** Required on the explicit-url path; resolved server-side when commons_title is used. */
  author?: string;
  /** The page the image came from, not the file URL. Same requiredness as author. */
  source?: string;
}

export interface Evidence {
  id: string;
  url: string;
  title: string;
  author?: string;
  retrieved_at: string;
  supports: string;
}

export interface DocumentMetadata {
  title: string;
  subtitle?: string;
  /** One-line description. Becomes `dc:description` and the OPDS blurb. */
  summary: string;
  topic_tags: string[];
  target_minutes?: number;
  target_pages?: number;
  /** The authoring model's own identifier, for the colophon. Falls back to "Claude" when absent. */
  model?: string;
}

export interface SectionInput {
  doc_id: string;
  section_key: string;
  heading: string;
  blocks: Block[];
  figures: Figure[];
  evidence: Evidence[];
}

// A section as stored — same shape as the input minus doc_id, which is
// redundant once it lives inside that document's draft.
export type Section = Omit<SectionInput, "doc_id">;

export interface Draft {
  doc_id: string;
  created_at: string; // ISO 8601, for the (not-yet-built) 24h GC sweep
  metadata: DocumentMetadata;
  sections: Section[]; // order = order of first submission
}
