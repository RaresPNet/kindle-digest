import type { Env } from "../types";
import type { Draft, DocumentMetadata, SectionInput, Section } from "./schema";

/** Thrown when input doesn't match the shape DESIGN.md §3 requires. */
export class ValidationError extends Error {}

/** Thrown by `addSection`/`getDraft` when `doc_id` doesn't resolve to a draft. */
export class DraftNotFoundError extends Error {}

function draftKey(doc_id: string): string {
  return `drafts/${doc_id}.json`;
}

function validateMetadata(metadata: DocumentMetadata): void {
  if (!metadata.title || !metadata.title.trim()) {
    throw new ValidationError("title is required and must be non-empty");
  }
  if (!metadata.summary || !metadata.summary.trim()) {
    throw new ValidationError("summary is required and must be non-empty");
  }
  if (
    !Array.isArray(metadata.topic_tags) ||
    metadata.topic_tags.length < 1 ||
    metadata.topic_tags.length > 6
  ) {
    throw new ValidationError("topic_tags is required and must have 1-6 entries");
  }
  if (metadata.target_minutes !== undefined && metadata.target_pages !== undefined) {
    throw new ValidationError("target_minutes and target_pages are mutually exclusive");
  }
  if (
    metadata.target_minutes !== undefined &&
    (metadata.target_minutes < 3 || metadata.target_minutes > 60)
  ) {
    throw new ValidationError("target_minutes must be between 3 and 60");
  }
  if (metadata.target_pages !== undefined && metadata.target_pages <= 0) {
    throw new ValidationError("target_pages must be positive");
  }
}

function validateSection(input: SectionInput): void {
  if (!input.doc_id) throw new ValidationError("doc_id is required");
  if (!input.section_key || !input.section_key.trim()) {
    throw new ValidationError("section_key is required and must be non-empty");
  }
  if (!input.heading || !input.heading.trim()) {
    throw new ValidationError("heading is required and must be non-empty");
  }
  if (!Array.isArray(input.blocks)) throw new ValidationError("blocks must be an array");
  if (!Array.isArray(input.figures)) throw new ValidationError("figures must be an array");
  if (!Array.isArray(input.evidence)) throw new ValidationError("evidence must be an array");
}

/** Creates a draft in R2 and returns its `doc_id`. DESIGN.md §3.1, §7. */
export async function createDraft(
  env: Env,
  metadata: DocumentMetadata
): Promise<{ doc_id: string }> {
  validateMetadata(metadata);
  const doc_id = crypto.randomUUID();
  const draft: Draft = {
    doc_id,
    created_at: new Date().toISOString(),
    metadata,
    sections: [],
  };
  await env.DIGESTS.put(draftKey(doc_id), JSON.stringify(draft));
  return { doc_id };
}

/**
 * Adds a section to a draft, or replaces it in place if `section_key`
 * already exists — idempotent on retry, per DESIGN.md §3.2. Section order
 * is the order of first submission; a replace does not move it.
 */
export async function addSection(env: Env, input: SectionInput): Promise<void> {
  validateSection(input);
  const draft = await getDraft(env, input.doc_id);
  if (!draft) {
    throw new DraftNotFoundError(
      `No draft found for doc_id "${input.doc_id}". It may have expired ` +
        "(drafts are garbage after 24h) or never existed."
    );
  }

  const { doc_id: _doc_id, ...section } = input;
  const existingIndex = draft.sections.findIndex(
    (s) => s.section_key === section.section_key
  );
  if (existingIndex === -1) {
    draft.sections.push(section as Section);
  } else {
    draft.sections[existingIndex] = section as Section;
  }

  await env.DIGESTS.put(draftKey(input.doc_id), JSON.stringify(draft));
}

/** Reads back the accumulated draft, or `null` if `doc_id` doesn't resolve. */
export async function getDraft(env: Env, doc_id: string): Promise<Draft | null> {
  const obj = await env.DIGESTS.get(draftKey(doc_id));
  if (!obj) return null;
  return await obj.json<Draft>();
}
