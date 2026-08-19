import type { Env } from "../types";
import { createDraft, addSection, getDraft } from "../store";
import type { DocumentMetadata, SectionInput } from "../store/schema";
import { assertValid } from "../validate";
import { fetchDocumentFigures } from "../images";
import { assembleEpub } from "../epub";
import { targetMinutesOf } from "../epub/length";
import { deriveSlug, publishDocument } from "../opds";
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
    const { doc_id } = args as { doc_id: string };
    if (!doc_id) throw new Error("doc_id is required");

    const draft = await getDraft(env, doc_id);
    if (!draft) {
      throw new Error(
        `No draft found for doc_id "${doc_id}". It may have expired (drafts are garbage ` +
          "after 24h) or never existed — call begin_document again."
      );
    }

    const warnings = await assertValid(draft);
    const images = await fetchDocumentFigures(draft.sections);

    const generatedAt = new Date();
    const { epub, words, estMinutes, figureCount, sourceCount } = assembleEpub({
      draft,
      model: MODEL_NAME,
      generatedAt,
      images,
    });

    const slug = await deriveSlug(env, draft.metadata.title, generatedAt);
    await env.DIGESTS.put(`books/${slug}.epub`, epub);

    await publishDocument(env, {
      slug,
      title: draft.metadata.title,
      subtitle: draft.metadata.subtitle,
      summary: draft.metadata.summary,
      topic_tags: draft.metadata.topic_tags,
      published_at: generatedAt.toISOString(),
      words,
      est_minutes: estMinutes,
    });

    return okResult({
      slug,
      url: `${origin}/opds/${env.OPDS_PATH_SECRET}/books/${slug}.epub`,
      words,
      est_minutes: estMinutes,
      target_minutes: targetMinutesOf(draft.metadata),
      figures: figureCount,
      sources: sourceCount,
      warnings,
    });
  } catch (err) {
    return errorResult(err);
  }
}
