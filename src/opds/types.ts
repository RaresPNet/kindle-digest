/**
 * One entry in `index/documents.json` (DESIGN.md §5) — published metadata,
 * the source catalog generation reads from. Never pruned.
 */
export interface PublishedDocument {
  doc_id: string;
  slug: string;
  title: string;
  subtitle?: string;
  summary: string;
  topic_tags: string[];
  published_at: string; // ISO 8601, when finalize succeeded
  words: number;
  est_minutes: number;
}
