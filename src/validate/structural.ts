import type { Section, DocumentMetadata } from "../store/schema";
import { assignCitationNumbers, collectEvidence, NOTEREF_RE } from "../epub/citations";
import { indexFigures } from "../epub/figures";
import { countWords } from "../epub/wordcount";
import { WORDS_PER_MINUTE, targetMinutesOf } from "../epub/length";
import type { Issue } from "./types";

const MAX_SOURCES = 30;
const LENGTH_DEVIATION_THRESHOLD = 0.25;

/**
 * Every check here is pure and synchronous — no network. `E_FIGURE_FETCH`
 * and `E_TOO_MANY_FIGURES` are deliberately absent: src/images/fetch.ts
 * already covers both. `E_DEAD_SOURCE` is absent too, since it needs a
 * HEAD request per source — see `src/validate/sources.ts`.
 */
export function runStructuralChecks(
  sections: Section[],
  metadata: DocumentMetadata
): { errors: Issue[]; warnings: Issue[] } {
  const errors: Issue[] = [];
  const warnings: Issue[] = [];

  const hasProse = sections.some((s) => s.blocks.some((b) => b.type === "prose"));
  if (sections.length === 0 || !hasProse) {
    errors.push({
      code: "E_EMPTY_DOCUMENT",
      message:
        sections.length === 0
          ? "The document has no sections."
          : "The document has no prose blocks anywhere — it can't be an essay.",
    });
  }

  const anyCitation = sections.some((s) =>
    s.blocks.some(
      (b) =>
        (b.type === "prose" || b.type === "interjection") &&
        !b.xhtml.matchAll(NOTEREF_RE).next().done
    )
  );
  if (!anyCitation) {
    errors.push({
      code: "E_NO_CITATIONS",
      message:
        "The document has no inline citations anywhere — no <a epub:type=\"noteref\"> appears " +
        "in any block. Claim-level attribution is the point of this system; a build with zero " +
        "citations is rejected, not just warned about.",
    });
  }

  const evidenceById = collectEvidence(sections);
  if (evidenceById.size > MAX_SOURCES) {
    errors.push({
      code: "E_TOO_MANY_SOURCES",
      message: `Document has ${evidenceById.size} evidence entries, more than the ${MAX_SOURCES}-source cap.`,
    });
  }

  for (const section of sections) {
    const declaredFigureIds = new Set(section.figures.map((f) => f.id));

    for (const figure of section.figures) {
      const missing = (["id", "url", "caption", "author", "source"] as const).filter(
        (field) => !figure[field] || !figure[field].trim()
      );
      if (missing.length > 0) {
        errors.push({
          code: "E_FIGURE_MISSING_FIELD",
          message: `Section "${section.section_key}" has a figure with empty field(s) ${missing.join(", ")} (figure id "${figure.id || "(empty)"}").`,
        });
      }
    }

    for (const block of section.blocks) {
      if (block.type === "figure" && !declaredFigureIds.has(block.figure_id)) {
        errors.push({
          code: "E_UNKNOWN_FIGURE_REF",
          message: `Section "${section.section_key}" has a figure block referencing figure id "${block.figure_id}", which isn't declared in this section's figures[].`,
        });
      }
    }

    let sectionHasCitation = false;
    let sectionHasProse = false;
    for (const block of section.blocks) {
      if (block.type !== "prose" && block.type !== "interjection") continue;
      if (block.type === "prose") sectionHasProse = true;
      for (const match of block.xhtml.matchAll(NOTEREF_RE)) {
        sectionHasCitation = true;
        const id = match[1] as string;
        if (!evidenceById.has(id)) {
          errors.push({
            code: "E_DANGLING_NOTEREF",
            message: `Section "${section.section_key}" cites evidence id "${id}", which isn't declared anywhere in the document.`,
          });
        }
      }
    }
    if (sectionHasProse && !sectionHasCitation) {
      warnings.push({
        code: "W_UNCITED_SECTION",
        message: `Section "${section.section_key}" has prose but no citations.`,
      });
    }
  }

  // Figure count: also checked (and enforced before any fetch) by
  // src/images/fetch.ts. Re-checking here is cheap and keeps this module's
  // output complete against DESIGN.md §9's table even if a caller runs
  // validation before fetching.
  const figureCount = indexFigures(sections).size;
  const MAX_FIGURES = 12;
  if (figureCount > MAX_FIGURES) {
    errors.push({
      code: "E_TOO_MANY_FIGURES",
      message: `Document has ${figureCount} figures, more than the ${MAX_FIGURES}-figure cap.`,
    });
  }

  const numberOf = assignCitationNumbers(sections);
  for (const id of evidenceById.keys()) {
    if (!numberOf.has(id)) {
      warnings.push({
        code: "W_UNCITED_EVIDENCE",
        message: `Evidence id "${id}" is never cited in the text.`,
      });
    }
  }

  const words = countWords(sections);
  const actualMinutes = words / WORDS_PER_MINUTE;
  const targetMinutes = targetMinutesOf(metadata);
  const deviation = Math.abs(actualMinutes - targetMinutes) / targetMinutes;
  if (deviation > LENGTH_DEVIATION_THRESHOLD) {
    warnings.push({
      code: "W_LENGTH_DEVIATION",
      message: `Actual read time is ~${Math.round(actualMinutes)} min against a ${targetMinutes} min target (${Math.round(deviation * 100)}% off).`,
    });
  }

  return { errors, warnings };
}
