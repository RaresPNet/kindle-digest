import type { Draft, Figure, Section } from "../store/schema";
import { resolveCommonsImage } from "./commons";
import { FigureFetchError } from "./errors";

async function resolveFigure(sectionKey: string, figure: Figure): Promise<Figure> {
  if (!figure.commons_title) return figure;
  try {
    const resolved = await resolveCommonsImage(figure.commons_title);
    return {
      ...figure,
      url: figure.url ?? resolved.thumb_url,
      author: figure.author ?? resolved.author,
      source: figure.source ?? resolved.source,
    };
  } catch (err) {
    throw new FigureFetchError(
      sectionKey,
      figure.id,
      figure.commons_title,
      (err as Error).message
    );
  }
}

/**
 * Resolves every `commons_title` figure in a draft to its url/author/source
 * before validation or assembly ever sees it (ROUND2.md Group 3). A figure
 * authored with an explicit `url` passes through unchanged. Runs before
 * `assertValid` so a Commons title that doesn't resolve is a hard failure,
 * same as any other unresolvable figure URL — now avoidable rather than
 * unavoidable, since `find_images` lets the model only ever submit titles
 * the Worker has already confirmed exist.
 */
export async function resolveDraftFigures(draft: Draft): Promise<Draft> {
  const sections: Section[] = await Promise.all(
    draft.sections.map(async (section) => ({
      ...section,
      figures: await Promise.all(
        section.figures.map((figure) => resolveFigure(section.section_key, figure))
      ),
    }))
  );
  return { ...draft, sections };
}
