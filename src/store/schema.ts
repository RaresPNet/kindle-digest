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
  url: string;
  caption: string;
  author: string;
  source: string;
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
