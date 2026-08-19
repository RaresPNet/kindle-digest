# PROGRESS.md

Append-only log, one entry per completed step. Do not rewrite or reorganise
existing entries.

---

## Template

```markdown
## [YYYY-MM-DD] Step N — <name>

**Built:** what now exists that didn't before
**Files:** paths added or changed
**Decisions:** choices made that DESIGN.md left open
**Deviations:** anything that contradicts DESIGN.md, and why
**Next step needs to know:** the one or two things that would otherwise be
rediscovered the hard way
**Open questions:** for Rareș, if any
**Suggested commit:** the subject line proposed at the end of the step
```

---

## [2026-08-19] Step 2 — Worker skeleton, routing, auth

**Built:** A deployable Cloudflare Worker with route dispatch for `/health`,
`/mcp/<secret>` (POST only), and `/opds/<secret>/*` (GET only). Capability-URL
auth compares the path secret in constant time and returns 404 on any
mismatch — wrong secret, wrong method, or wrong route are all
indistinguishable. `/health` confirms the R2 binding resolves via a harmless
`head()` call on a near-certainly-absent key.

**Files:**
- `wrangler.toml` — Worker entry point, `DIGESTS` R2 binding. Secrets are
  intentionally not declared here (see Decisions).
- `package.json`, `tsconfig.json` — TypeScript build, no framework.
- `src/types.ts` — `Env` interface (`DIGESTS`, `MCP_PATH_SECRET`,
  `OPDS_PATH_SECRET`).
- `src/auth.ts` — `constantTimeEqual`.
- `src/index.ts` — fetch handler, route dispatch, stub `handleMcp` /
  `handleOpds` bodies for Steps 7–8 to fill in.
- `.gitignore` — added `node_modules/` and `dist/`; the original `.*` rule
  only matched dotfiles, so `node_modules` would otherwise have been
  committed on first `npm install`.
- `PROGRESS.md` — created (Step 0 specified it but it wasn't committed; see
  Deviations).

**Decisions:**
- No routing framework (Hono etc.) — three routes and a regex match don't
  need one, and DESIGN.md's `finalize` CPU budget makes every dependency
  worth questioning.
- `MCP_PATH_SECRET`/`OPDS_PATH_SECRET` are not declared in `wrangler.toml`.
  Secrets injected via `wrangler secret put` don't need a `[vars]` entry —
  declaring one there would just be dead documentation that could drift
  from the real value. They're typed once, in `src/types.ts`.
- `constantTimeEqual` treats unequal length as an immediate `false` rather
  than padding to a fixed width first. Both secrets are fixed 32-char hex
  strings by construction (`openssl rand -hex 16`), so length is not
  itself a secret worth protecting — this mirrors Node's own
  `crypto.timingSafeEqual`, which throws on length mismatch instead of
  comparing.
- `handleMcp`/`handleOpds` return a trivial `{ ok: true, stub: "..." }`
  JSON body once auth passes, rather than 501. Nothing in DESIGN.md asks
  for a particular stub shape; this just proves dispatch reached the
  handler. Steps 7 and 8 replace both bodies entirely.

**Deviations:** None from DESIGN.md itself. `PROGRESS.md` had to be created
in this step because it didn't exist yet, which was Step 0's job per
IMPLEMENTATION_PLAN.md — noted here rather than silently fixed, since Rareș
should know Step 0's "done when" (both documents committed) wasn't actually
met before this step started.

**Next step needs to know:**
- Local dev: create `.dev.vars` (gitignored) with `MCP_PATH_SECRET=` and
  `OPDS_PATH_SECRET=` test values before running `npm run dev` — without it
  `env.MCP_PATH_SECRET`/`OPDS_PATH_SECRET` are `undefined` and every
  authed route 500s instead of 404ing.
- Installed wrangler (3.114.x, latest 3.x at install time) warns that
  `compatibility_date = "2025-08-01"` exceeds what the local Miniflare
  runtime supports and falls back to `2025-07-18` for `wrangler dev` only;
  this does not affect the real deployment target. Upgrading to wrangler 4
  would remove the warning but wasn't done here to keep this step's diff
  boring, per the step's own instruction.
- `handleMcp`/`handleOpds` in `src/index.ts` are the exact seams Steps 7/8
  replace — no need to touch `index.ts`'s routing/auth logic itself.

**Open questions:** None.

**Suggested commit:** `feat: worker skeleton with routing and capability-url auth`

---

## [2026-08-19] Step 3 — Draft document store

**Built:** The in-flight draft store that `begin_document`/`add_section`/
`finalize` (Step 8) will sit on top of. Drafts live in R2 as JSON under
`drafts/<doc_id>.json`, keyed by a Worker-generated `doc_id`. `createDraft`
writes a new empty draft; `addSection` appends a section or, if its
`section_key` already exists, replaces it in place without moving its
position; `getDraft` reads the accumulated document back. No KV, no Durable
Objects, per DESIGN.md §5.

**Files:**
- `src/store/schema.ts` — `Draft`, `DocumentMetadata`, `SectionInput`,
  `Section`, `Block`, `Figure`, `Evidence` types, mirroring DESIGN.md §3
  field-for-field.
- `src/store/drafts.ts` — `createDraft`, `addSection`, `getDraft`, plus
  `ValidationError` and `DraftNotFoundError`.
- `src/store/index.ts` — barrel export for the module.
- `src/store/testR2.ts` — an in-memory stand-in for `R2Bucket` implementing
  only `put`/`get`/`head`, used by tests instead of Miniflare.
- `src/store/drafts.test.ts` — 11 vitest cases covering creation, append
  order, idempotent replace-in-place, unknown `doc_id`, and round-tripping
  figures/evidence intact.
- `vitest.config.ts`, `package.json` (`test` script, `vitest` devDependency).

**Decisions:**
- Validation is intentionally shallow here: required fields present,
  `topic_tags` length 1–6, `target_minutes`/`target_pages` mutually
  exclusive and in-range. This is boundary-of-the-store validation (can't
  persist a document with no title), not Step 6's structural validation
  (danging noterefs, dead source URLs) — that stays out of this module and
  runs inside `finalize` instead, per DESIGN.md §9.
- Tested with a hand-written in-memory `R2Bucket` mock rather than
  `@cloudflare/vitest-pool-workers`. The store only calls `put`/`get`, whose
  semantics are simple enough not to diverge from real R2 for this purpose,
  and it avoids pulling in the heavier Miniflare-backed test runner for one
  module. Step 6 (which needs HEAD requests and more integration-shaped
  tests) may want to revisit this.
- Idempotent replace keeps the section's **original** position rather than
  moving it to the end on retry — DESIGN.md says order is "order of first
  submission," which only makes sense if a later retry doesn't reorder
  things.
- `addSection` strips `doc_id` off the stored `Section` (it's redundant once
  the section lives inside that document's draft) but still requires it on
  the input, since that's how the caller (Step 8) addresses the draft.

**Deviations:** None from DESIGN.md.

**Next step needs to know:**
- `src/store/index.ts` is the intended import surface for Step 8
  (`import { createDraft, addSection, getDraft } from "../store"`). Errors
  thrown are `ValidationError` and `DraftNotFoundError` — Step 8 should
  catch these specifically to produce actionable MCP tool errors rather
  than letting them surface as generic 500s.
- The 24h draft-garbage rule from DESIGN.md §5 is still unimplemented by
  design (Step 3 explicitly excludes it) — `getDraft` will happily return a
  week-old draft. Nothing currently prunes `drafts/`.
- `npm test` now exists and runs vitest; it's fast (~2s) and has no Workers
  runtime dependency, so it's cheap to run again in every later step that
  touches `src/store`.

**Open questions:** None.

**Suggested commit:** `feat: draft document store in R2`

---

## [2026-08-19] Step 4 — EPUB assembler

**Built:** `assembleEpub()` turns a completed `Draft` (Step 3's output) into
a valid EPUB 3 zip in memory: XHTML chapters, a Sources chapter, a
colophon, `nav.xhtml`, `content.opf`, `container.xml`, and `style.css`,
zipped with `fflate` — `mimetype` first and STORED, images STORED too.
It does not fetch images itself; it takes already-fetched bytes keyed by a
figure key, which is the seam Step 5 plugs into.

**Files (all new, under `src/epub/`):**
- `schema.ts` types were already in `src/store/schema.ts` (Step 3); this
  step only reads them.
- `citations.ts` — assigns each evidence id a document-wide sequential
  number in first-citation order; merges every section's `evidence[]` into
  one global lookup by id.
- `footnotes.ts` — splits a `prose`/`interjection` block's xhtml into its
  top-level elements (`p`/`ul`/`ol`/`blockquote`/`h3` — the only elements
  DESIGN.md §3.3 permits, and none of them nest in authored fragments, so
  regex splitting is safe without a real parser), replaces each `<sup>*</sup>`
  placeholder with the assigned number, and injects a footnote `<aside>`
  right after the paragraph that first cites it.
- `figures.ts` — figures are section-scoped (not stated document-global,
  unlike evidence), so figures are addressed by a composite
  `figureKey(section_key, figure_id)`. Assigns each figure a document-wide
  sequential number in the order its block first appears, and derives
  `figNN.<ext>` filenames from content-type.
- `render.ts` — renders one section into a full chapter XHTML document;
  `wordcount.ts` — DESIGN.md §4's word count, over prose/interjection/
  pullquote text only; `sources.ts`, `colophon.ts`, `nav.ts`, `opf.ts`,
  `container.ts` (container.xml + STYLE_CSS + the mimetype constant),
  `filenames.ts` (`ch01.xhtml`… naming), `length.ts` (230 wpm / 300 wpp /
  15 min default constants), `xml.ts` (escaping).
- `assemble.ts` — orchestrates all of the above and zips with `fflate`.
- `index.ts` — barrel export (`assembleEpub`, `AssembleInput`,
  `AssembleResult`, `FetchedImage`, `figureKey`).
- `assemble.test.ts` — 10 vitest cases against a two-section fixture:
  byte-level check that `mimetype` is the first zip entry and STORED,
  citation numbering, footnote placement and per-chapter dedup, interjection
  structure, figure embedding, Sources chapter ordering, colophon content,
  a clear throw when image bytes are missing, and word-count exclusions.

**Decisions:**
- **Footnote id collision, resolved by per-chapter dedup.** DESIGN.md §8.1's
  example places a footnote `<aside id="e7">` right after the referencing
  paragraph — but if the same evidence is cited from two different
  paragraphs in the *same chapter file*, XHTML forbids two elements sharing
  that id. Only the first citation of a given evidence id within a chapter
  gets a footnote `<aside>`; later citations in that same file still get
  their `<sup>` number, they just link back to the earlier aside. Citations
  of the same evidence in a *different* chapter file get their own footnote
  — ids only need to be unique per file, not per book. Covered by the
  "once per chapter" test.
- **Word count excludes footnotes**, in addition to the captions/Sources/
  colophon DESIGN.md §4 explicitly excludes. Footnotes are citation
  apparatus synthesized at render time from evidence metadata, not authored
  prose — counting them would inflate the read-time estimate with text the
  reader didn't write. Flagged below since DESIGN.md doesn't say either way.
- **`dc:description`** (DESIGN.md §8.4 wants "a one-line summary") is filled
  from `metadata.subtitle` when present, omitted otherwise. §3.1's
  `DocumentMetadata` has no dedicated summary field, so subtitle is the
  closest fit. Flagged below.
- **"Model" in the colophon** (§8.3) is a plain string parameter to
  `assembleEpub()`, not derived from anything in the `Draft`. Neither
  `begin_document` nor `finalize` in §3/§7 carries a model-identity field,
  so Step 8 will need to decide what string to pass — literal `"Claude"`
  is the obvious default and matches `dc:creator`.
- `assembleEpub()` is synchronous and does no I/O. It assumes the draft
  already passed Step 6's structural validation and throws a plain `Error`
  (not a typed validation error) if it hits something that shouldn't be
  possible post-validation (unknown figure ref, missing image bytes) —
  these are defensive checks, not the validation layer itself.
- No NCX, nav-only TOC (EPUB3 doesn't require one; DESIGN.md doesn't ask
  for one either).
- Nav (`nav.xhtml`) is in the manifest with `properties="nav"` but not in
  the spine — standard EPUB3 practice, not called out in DESIGN.md.

**Deviations:** None from DESIGN.md's explicit requirements. The two
underspecified points above (`dc:description` source, "model" identity)
are filled with a reasonable default, not a deviation from something
DESIGN.md stated.

**Next step needs to know:**
- Step 5 (image fetching) must key its fetched-image map with
  `figureKey(section_key, figure_id)` (exported from `src/epub`) and pass
  `{ bytes, contentType }` — `assembleEpub()` throws immediately, naming
  the figure, if any figure block's key is missing from that map.
- Only `image/jpeg`, `image/png`, `image/gif`, `image/webp` are recognised
  content-types (`figures.ts`); anything else throws
  `Unsupported image content-type`. Step 5 should treat a fetch returning
  any other content-type as `E_FIGURE_FETCH` before it ever reaches
  `assembleEpub()`.
- This step could not verify the actual "Done when" criteria from
  IMPLEMENTATION_PLAN.md — opening the fixture in Calibre and confirming
  footnote popups on a real Kindle in KOReader — since neither tool is
  available in this environment. Everything verified here is structural
  (byte-level zip layout, unzip-and-inspect XHTML/OPF content via vitest).
  Rareș should run the fixture through Calibre/KOReader before trusting
  this end-to-end; if either surfaces a rendering problem, it's likely in
  `render.ts`/`opf.ts`/`nav.ts`, not in the store or citation logic.

**Open questions:**
- Is excluding footnote text from the word count the right call, or should
  DESIGN.md's exclusion list (captions/Sources/colophon) be read as
  exhaustive, meaning footnotes should count?
- Is `subtitle` the right source for `dc:description`, or should DESIGN.md
  gain an explicit one-line-summary field on `begin_document`?
- What should "model" in the colophon actually say — hardcoded `"Claude"`,
  or something Step 8 derives from the MCP client/session?

**Suggested commit:** `feat: EPUB 3 assembler with footnotes, sources, colophon`
