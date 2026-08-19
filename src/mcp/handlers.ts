import type { Env } from "../types";
import { createDraft, addSection, getDraft } from "../store";
import type { DocumentMetadata, SectionInput } from "../store/schema";
import { assertValid } from "../validate";
import { fetchDocumentFigures, findImages, resolveDraftFigures } from "../images";
import { assembleEpub } from "../epub";
import { targetMinutesOf } from "../epub/length";
import { deriveSlug, publishDocument, readDocumentIndex, deleteDocument, listDocuments } from "../opds";
import { okResult, errorResult, type CallToolResult } from "./result";

const MODEL_NAME = "Claude";

export async function handleBeginDocument(env: Env, args: unknown): Promise<CallToolResult> {
  try {
    const { doc_id } = await createDraft(env, args as DocumentMetadata);
    return okResult({ doc_id });
  } catch (err) {
    return errorResult(err);
  }
}

const DEFAULT_FIND_IMAGES_LIMIT = 8;

export async function handleFindImages(_env: Env, args: unknown): Promise<CallToolResult> {
  try {
    const { query, limit } = args as { query: string; limit?: number };
    if (!query || !query.trim()) throw new Error("query is required");
    const candidates = await findImages(query, limit ?? DEFAULT_FIND_IMAGES_LIMIT);
    return okResult({ candidates });
  } catch (err) {
    return errorResult(err);
  }
}

export async function handleAddSection(env: Env, args: unknown): Promise<CallToolResult> {
  try {
    const input = args as SectionInput;
    await addSection(env, input);
    return okResult({ doc_id: input.doc_id, section_key: input.section_key });
  } catch (err) {
    return errorResult(err);
  }
}

/**
 * DESIGN.md §7: validate, assemble, publish, regenerate catalog. Each step
 * can fail for a different documented reason (`BuildRejectedError`,
 * `FigureFetchError`/`TooManyFiguresError`) — `errorResult` below turns
 * whichever one fires into the single-read message DESIGN.md §7 asks for,
 * without this function needing to know the difference.
 */
export async function handleFinalize(
  env: Env,
  args: unknown,
  origin: string
): Promise<CallToolResult> {
  try {
    const { doc_id, dry_run } = args as { doc_id: string; dry_run?: boolean };
    if (!doc_id) throw new Error("doc_id is required");

    let draft = await getDraft(env, doc_id);
    if (!draft) {
      throw new Error(
        `No draft found for doc_id "${doc_id}". It may have expired (drafts are garbage ` +
          "after 24h) or never existed — call begin_document again."
      );
    }

    // Resolve commons_title figures to url/author/source before anything
    // else sees them, so validation and assembly only ever deal with
    // fully-populated figures (ROUND2.md Group 3).
    draft = await resolveDraftFigures(draft);

    const warnings = await assertValid(draft);
    const images = await fetchDocumentFigures(draft.sections);

    const generatedAt = new Date();
    const model = draft.metadata.model ?? MODEL_NAME;
    const { epub, words, estMinutes, figureCount, sourceCount } = assembleEpub({
      draft,
      model,
      generatedAt,
      images,
    });

    // Idempotency (DESIGN.md §5): the slug is derived from doc_id against
    // the current index, not minted fresh on every call, so re-finalizing
    // the same document always resolves back to its own slug.
    const existingDocuments = await readDocumentIndex(env);
    const slug = deriveSlug(existingDocuments, doc_id, draft.metadata.title, generatedAt);
    const url = `${origin}/opds/${env.OPDS_PATH_SECRET}/books/${slug}.epub`;

    if (!dry_run) {
      await env.DIGESTS.put(`books/${slug}.epub`, epub);
      await publishDocument(env, {
        doc_id,
        slug,
        title: draft.metadata.title,
        subtitle: draft.metadata.subtitle,
        summary: draft.metadata.summary,
        topic_tags: draft.metadata.topic_tags,
        published_at: generatedAt.toISOString(),
        words,
        est_minutes: estMinutes,
      });
    }

    return okResult({
      slug,
      url,
      words,
      est_minutes: estMinutes,
      target_minutes: targetMinutesOf(draft.metadata),
      figures: figureCount,
      sources: sourceCount,
      warnings,
      dry_run: Boolean(dry_run),
    });
  } catch (err) {
    return errorResult(err);
  }
}

export async function handleListDocuments(env: Env, _args: unknown): Promise<CallToolResult> {
  try {
    const documents = await listDocuments(env);
    return okResult({ documents });
  } catch (err) {
    return errorResult(err);
  }
}

/**
 * Permanent and unconfirmed at this layer (ROUND2.md Group 5) — the
 * calling model is expected to state what it's about to delete and get the
 * user's go-ahead in conversation before ever calling this.
 */
export async function handleDeleteDocument(env: Env, args: unknown): Promise<CallToolResult> {
  try {
    const { slug } = args as { slug: string };
    if (!slug) throw new Error("slug is required");
    const removed = await deleteDocument(env, slug);
    if (!removed) {
      throw new Error(`No published document has slug "${slug}". Call list_documents to see what exists.`);
    }
    return okResult({ deleted: removed });
  } catch (err) {
    return errorResult(err);
  }
}
