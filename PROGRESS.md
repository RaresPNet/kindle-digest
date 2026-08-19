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

---

## [2026-08-19] Amendment — `summary` field on `begin_document`

Requested by Rareș in response to Step 4's open question about
`dc:description`: he wants a proper one-line description, not one silently
derived from `subtitle`.

**Built:** `DocumentMetadata` (DESIGN.md §3.1) now has a required
`summary: string` field. It replaces `subtitle` as the source of
`dc:description` (§8.4). `summary` shows up wherever the reader app
surfaces a book's blurb — Calibre's "Comments" field, KOReader's book-info
screen — and will later feed the OPDS catalog entry's `<summary>` in
Step 7.

**Files:** `DESIGN.md` §3.1, §8.4; `src/store/schema.ts` (`summary` on
`DocumentMetadata`); `src/store/drafts.ts` (validates non-empty, same as
`title`); `src/epub/opf.ts` (`dc:description` unconditionally from
`metadata.summary`); test fixtures in `src/store/drafts.test.ts` and
`src/epub/assemble.test.ts` updated to supply it.

**Decisions:** `summary` is required, not optional like `subtitle` — this
was an explicit ask ("a proper summary"), not a nice-to-have.

**Deviations:** This changes DESIGN.md itself (with Rareș's sign-off in
conversation, not silently). `subtitle` still exists and is still
independently useful (e.g. as a secondary title line), it's just no longer
what backs `dc:description`.

**Next step needs to know:** Step 8 (`begin_document`'s JSON schema) must
mark `summary` required, matching `title` and `topic_tags`.

**Open questions:** None.

**Suggested commit:** `feat: add required summary field for dc:description`

---

## [2026-08-19] Step 5 — Image fetching

**Built:** `fetchDocumentFigures(sections)` — fetches every figure a
document's blocks reference, validates content type, enforces a per-image
byte cap (checked against a declared `Content-Length` up front, and again
by counting bytes while streaming, so a URL that lies about its size still
gets cut off), and enforces the 12-figure document cap before firing any
requests. Returns a `Map` keyed by `figureKey(section_key, figure_id)` —
exactly the shape `assembleEpub()` (Step 4) already expects for its
`images` input, so the two steps plug together with no adapter needed.

**Files:**
- `src/images/errors.ts` — `FigureFetchError` (carries section/figure/url
  for an actionable message) and `TooManyFiguresError`.
- `src/images/fetch.ts` — `fetchOneImage` (one URL → validated bytes) and
  `fetchDocumentFigures` (whole-document orchestration), plus the
  `MAX_FIGURES_PER_DOCUMENT` (12, per DESIGN.md §11's subrequest budget)
  and `MAX_IMAGE_BYTES` (5 MB) constants.
- `src/images/index.ts` — barrel export.
- `src/images/fetch.test.ts` — 7 vitest cases against a stubbed global
  `fetch`: success, non-OK status, wrong content type, oversized declared
  `Content-Length`, oversized actual stream with no `Content-Length` at
  all, the 12-figure cap short-circuiting before any fetch happens, and
  multiple figures across sections keyed independently (including the
  same figure id reused in two different sections, per Step 4's
  `figureKey` design).

**Decisions:**
- **5 MB per-image cap.** DESIGN.md and IMPLEMENTATION_PLAN.md both say
  "cap per-image size" without a number. Figure URLs are expected to
  already be an appropriately sized rendition (Wikimedia's 800px thumb
  form etc.), so a well-formed request should land far under this — 5 MB
  is a backstop against a misbehaving URL, not a target. Flagged below;
  easy to tune, it's one exported constant.
- **No resizing, per DESIGN.md/IMPLEMENTATION_PLAN.md Step 5 explicitly** —
  there's no image library available and the 10ms CPU budget doesn't allow
  for one. This module purely fetches and validates.
- **Does not check figure fields (`caption`/`author`/`source` non-empty) or
  do the HEAD-based source-URL check.** Those are Step 6's
  `E_FIGURE_MISSING_FIELD`/dead-source validation, not fetching — kept out
  of this module deliberately, same boundary as Step 4's citation
  validation.
- **All figures fetched in parallel** (`Promise.all`), not sequentially.
  With a 12-figure cap this stays well inside the 50-subrequest limit, and
  DESIGN.md's hard-failure model means one bad figure fails the whole
  build regardless of fetch order, so there's no benefit to serializing.
- **The 12-figure cap is enforced here, before any network call**, even
  though DESIGN.md formally assigns `E_TOO_MANY_FIGURES` to Step 6's
  validation layer. Checking it first avoids burning subrequests on a
  build that's going to be rejected anyway. `TooManyFiguresError` is a
  distinct exported type so Step 6/8 can catch it and map it to the
  `E_TOO_MANY_FIGURES` code without re-deriving the check.

**Deviations:** None from DESIGN.md's explicit requirements. The 5 MB cap
is a value DESIGN.md left unspecified, not a deviation from something it
stated.

**Next step needs to know:**
- Step 6/8's `finalize` flow should call `fetchDocumentFigures(draft.sections)`
  and pass the resulting `Map` straight through to `assembleEpub()`'s
  `images` input — no reshaping needed.
- Catch `FigureFetchError` and `TooManyFiguresError` specifically (both
  exported from `src/images`) to produce the `E_FIGURE_FETCH` /
  `E_TOO_MANY_FIGURES` messages DESIGN.md §9 wants; anything else escaping
  this module is a bug, not a validation failure.
- This module makes real outbound `fetch()` calls and was only verified
  against a stubbed `fetch` in tests — it hasn't been run against a real
  image URL from this environment. Worth a smoke test against an actual
  Wikimedia thumb URL once Step 8 wires `finalize` end to end.

**Open questions:**
- Is 5 MB the right per-image cap, or should it be tighter given the
  Kindle's e-ink display and the 10ms CPU budget for `finalize`?

**Suggested commit:** `feat: fetch and validate figure images`

---

## [2026-08-19] Step 6 — Validation

**Built:** `validateDraft(draft)` and `assertValid(draft)` — the structural
checks DESIGN.md §9 assigns to `finalize`, run before anything would be
written to `books/`/`catalog/`. `validateDraft` returns every error and
warning found (never stops at the first one); `assertValid` is the
`finalize`-facing wrapper — it throws `BuildRejectedError` carrying every
hard failure at once if any exist, otherwise returns the warnings for a
successful result.

**Files:**
- `src/validate/types.ts` — `ErrorCode`, `WarningCode`, `Issue`,
  `ValidationOutcome`.
- `src/validate/structural.ts` — the six checks that need no network:
  `E_EMPTY_DOCUMENT`, `E_DANGLING_NOTEREF`, `E_FIGURE_MISSING_FIELD`,
  `E_TOO_MANY_FIGURES`, `E_TOO_MANY_SOURCES`, `E_UNKNOWN_FIGURE_REF`, plus
  all three warnings (`W_UNCITED_EVIDENCE`, `W_LENGTH_DEVIATION`,
  `W_UNCITED_SECTION`).
- `src/validate/sources.ts` — `checkSourcesAlive`, the HEAD-request pass
  behind `E_DEAD_SOURCE`. Runs every check in parallel via
  `Promise.allSettled` and reports every dead source, not just the first.
- `src/validate/errors.ts` — `BuildRejectedError`, carrying the full
  `Issue[]` list in one thrown error.
- `src/validate/index.ts` — `validateDraft`/`assertValid`, wiring
  structural + source checks together; skips the HEAD-check pass entirely
  once `E_TOO_MANY_SOURCES` has already fired, so a document with 40 fake
  sources doesn't also spend 40 HEAD requests failing individually.
- `src/validate/validate.test.ts` — 14 vitest cases: one per hard-failure
  code (`E_EMPTY_DOCUMENT` covered twice — no sections, and sections with
  no prose), one per warning, a fully clean document producing neither,
  and `assertValid`'s throw/return behavior.

**Decisions:**
- **`E_FIGURE_FETCH` is not implemented here.** It requires actually
  fetching the image, which `src/images/fetch.ts` (Step 5) already does
  and already treats as a hard failure (`FigureFetchError`). Re-fetching
  images just to validate them a second time would double the subrequest
  cost for no benefit — `finalize` (Step 8) is expected to run both
  modules and merge their issues into one response.
- **`E_TOO_MANY_FIGURES` *is* re-implemented here**, unlike
  `E_FIGURE_FETCH` — it's a synchronous count check (`indexFigures(...).size`
  vs. the same 12-figure constant Step 5 uses), so duplicating it costs
  nothing and keeps this module's output complete against DESIGN.md §9 on
  its own, even if a caller runs `validateDraft` before ever calling
  `fetchDocumentFigures`.
- **Collect-all, not fail-fast**, throughout — both within a single check
  (e.g. every dead source, not just the first) and across checks (a
  document can hit `E_EMPTY_DOCUMENT` and `E_DANGLING_NOTEREF` in the same
  call and get both back at once). This is what DESIGN.md §7's "actionable
  in one read" actually requires — Claude fixing one error, calling
  `finalize` again, and hitting the next one is exactly the retry loop
  that requirement exists to avoid.
- **`W_UNCITED_SECTION` fires only for sections that contain a `prose`
  block** with zero citations anywhere in their prose/interjection blocks.
  DESIGN.md says "a section containing factual prose with no citations at
  all" — a section that's pure pullquote/figure with no prose doesn't
  trigger it, since there's no prose claim to back up.
- DESIGN.md §9 already states the "structure, not accuracy" caveat this
  step's instructions asked to note honestly — no edit to DESIGN.md was
  needed here, it predates this step.

**Deviations:** None from DESIGN.md.

**Next step needs to know:**
- `finalize` (Step 8) should call `assertValid(draft)` and
  `fetchDocumentFigures(draft.sections)` (Step 5) — order doesn't matter
  for correctness, but running `assertValid` first avoids spending
  subrequests fetching images for a document that's going to be rejected
  on structural grounds anyway. On success, merge `assertValid`'s returned
  warnings with anything from the images step, then call `assembleEpub`.
- Catch `BuildRejectedError` (exported from `src/validate`) to turn its
  `.errors` (an `Issue[]`, each with `.code`/`.message`) into the
  `finalize` tool's error response — the message is already formatted as
  one line per issue if you just want `.message`.
- Like Step 5, the HEAD-request logic here (`sources.ts`) has only been
  exercised against a stubbed `fetch`, never a real URL.

**Open questions:** None.

**Suggested commit:** `feat: structural validation for finalize`

---

## [2026-08-19] Step 7 — OPDS catalog generation

**Built:** `publishDocument(env, doc)` appends one document to the
permanent `index/documents.json` and regenerates every catalog object in
R2 from the full index — root nav feed, the `all`/`recent` acquisition
feeds, and one acquisition feed per topic tag. `serveOpds(subpath, env)`
replaces the Step 2 stub in `src/index.ts`'s `/opds/<secret>/*` handler: it
only ever streams a stored R2 object by key, never lists the bucket, per
DESIGN.md §10.

**Files:**
- `src/opds/types.ts` — `PublishedDocument`, the `index/documents.json`
  entry shape (DESIGN.md didn't define one explicitly; see Decisions).
- `src/opds/feed.ts` — low-level Atom/OPDS XML builders: `renderFeed`,
  `renderNavigationEntry` (a link to another feed), `renderAcquisitionEntry`
  (one downloadable digest).
- `src/opds/catalog.ts` — `generateCatalogs(documents, generatedAt)`,
  producing `root`/`all`/`recent` strings plus a `topics` map keyed by
  URI-encoded tag.
- `src/opds/publish.ts` — `publishDocument`, the only thing that touches
  R2 in this module: read index, append, write index + every catalog
  object.
- `src/opds/serve.ts` — `serveOpds`, routing `/opds/<secret>/*` subpaths to
  the matching stored object (`catalog/root.xml`, `catalog/all.xml`,
  `catalog/recent.xml`, `catalog/topic/<tag>.xml`, `books/<slug>.epub`),
  404 on anything else.
- `src/opds/index.ts` — barrel export.
- `src/index.ts` — `handleOpds` now calls `serveOpds` instead of returning
  the Step 2 stub.
- `src/store/testR2.ts` — **rewritten** to store bytes (`Uint8Array`)
  instead of strings, and to return a real `.body` `ReadableStream` from
  `get()`, not just `.json()`/`.text()`. Step 3's mock only ever needed to
  round-trip JSON drafts as strings; serving a binary EPUB back out
  through `serveOpds` needed the same mock to hold and stream bytes. Step
  3's own tests (`src/store/drafts.test.ts`) still pass unchanged against
  the new implementation.
- `src/opds/catalog.test.ts` — 8 cases: root's nav entries, `all.xml`
  newest-first with no cap, `recent.xml`'s 20-item cap, per-topic
  filtering, the directory-depth-correct relative `books/` href
  (`topic/<tag>.xml` is one level deeper than `catalog.xml`, so its
  acquisition links climb back out with `../books/`), tag URI-encoding,
  empty-index feeds, and XML escaping.
- `src/opds/publish.test.ts` — 5 cases: index accumulates across calls
  (never replaced), every catalog object exists after a publish, a second
  publish's `all.xml` reflects both documents, `serveOpds` serves every
  route type end to end, and 404s for an unpublished slug/unknown
  topic/unrecognised path.

**Decisions:**
- **Root nav is flat, not two-level.** DESIGN.md §10 says root offers
  "three sub-catalogs: All, Recent, and By topic (which itself lists one
  entry per tag)" — read in isolation this could mean a separate
  intermediate "by topic" navigation feed. But neither the R2 key table
  (§5) nor the route table (§6) has a slot for that intermediate resource
  — only `catalog/root.xml`/`all.xml`/`recent.xml`/`topic/<tag>.xml` exist
  anywhere in the contract. So `catalog/root.xml` itself carries the "one
  entry per tag" directly, alongside All and Recent, with no extra R2 key
  or route needed. If a genuine two-level nav was intended, that's a real
  gap in §5/§6, not something this step should invent a new key for
  unilaterally — flagged below.
- **`PublishedDocument` shape is new** — DESIGN.md §5 names
  `index/documents.json` but never defines its schema. Built it from what
  the catalog actually needs to render: `slug`, `title`, `subtitle?`,
  `summary`, `topic_tags`, `published_at`, `words`, `est_minutes`. The
  last two aren't used in the rendered feeds today but are cheap to keep
  now rather than re-deriving from the EPUB later if a future step wants
  them (e.g. showing read time in the catalog).
- **Topic tags are URI-encoded** for both the R2 storage key
  (`catalog/topic/<encoded>.xml`) and the href, and the two are always
  derived from the same `encodeURIComponent(tag)` call so they can never
  drift apart. DESIGN.md says tags are lowercase but doesn't constrain
  their character set further; this is a defensive measure, not a
  deviation.
- **Regeneration always rebuilds every catalog object from the full
  index**, not just the newly-published document's own tags. Simpler than
  tracking which objects are stale, and DESIGN.md's "regenerated on every
  successful finalize" already implies a full rebuild rather than an
  incremental patch.
- Entry `id`s use a stable `urn:digest:<slug>` scheme (documents) /
  `urn:digest:catalog:...` (feeds themselves) rather than random UUIDs —
  regenerating a catalog shouldn't change a document's identity from an
  OPDS client's point of view.

**Deviations:** None from DESIGN.md's explicit route/key tables. The
flat-root reading above is the one place §10's prose and §5/§6's tables
could be read two ways; went with what the tables actually support.

**Next step needs to know:**
- `finalize` (Step 8) is expected to: write the EPUB to
  `books/<slug>.epub` first, *then* call `publishDocument(env, doc)` —
  `publishDocument` doesn't write the EPUB itself, only the index and
  catalog objects, and assumes the book it's cataloguing already exists.
- `doc.slug` must match the slug the EPUB was actually stored under
  (DESIGN.md §5's slug derivation: lowercased title, non-alphanumerics to
  hyphens, `-YYYYMMDD` suffix, `-2`/`-3` on collision) — `publishDocument`
  does not compute or validate the slug itself, it just trusts what it's
  given.
- `src/store/testR2.ts` changed shape (now byte-based) — any new test
  written against it should still work unchanged via `.json()`/`.text()`,
  but a test wanting the actual stored bytes back can now also read
  `.arrayBuffer()` or `.body`.

**Open questions:**
- Is the flat single-level root nav (All / Recent / one entry per tag, all
  in `catalog/root.xml`) what you intended, or did you picture root
  linking to a separate "By topic" page that itself lists the tags? The
  current R2 key table has no room for that second page as written.

**Suggested commit:** `feat: OPDS catalog generation and serving`

---

## [2026-08-19] Step 8 — MCP server layer

**Built:** A Streamable HTTP MCP transport on `/mcp/<secret>`, replacing
the Step 2 stub, exposing exactly `begin_document`, `add_section`, and
`finalize` and wiring each straight into the modules Steps 3–7 already
built. Verified against the current spec (fetched
modelcontextprotocol.io/specification/2025-06-18 live rather than working
from memory, per this step's own instruction) and against a real running
Worker via `wrangler dev` — not just vitest mocks.

**Files:**
- `src/mcp/protocol.ts` — minimal JSON-RPC 2.0 types for the subset this
  Worker implements: `RpcError`, `JsonRpcErrorCode`, `isNotification`.
- `src/mcp/tools.ts` — the three tools' JSON Schemas, mirroring DESIGN.md
  §3/§7 field-for-field (`begin_document`'s `summary` included, per the
  amendment above).
- `src/mcp/result.ts` — `CallToolResult` shape, `okResult`/`errorResult`
  helpers (the latter is where "actionable in one read" actually happens —
  see Decisions).
- `src/mcp/handlers.ts` — the three tool bodies. `finalize` is the real
  orchestration: `getDraft` → `assertValid` (Step 6) → `fetchDocumentFigures`
  (Step 5) → `assembleEpub` (Step 4) → `deriveSlug` + write
  `books/<slug>.epub` → `publishDocument` (Step 7) → return the DESIGN.md
  §7 result shape.
- `src/mcp/server.ts` — `handleMcpMessage`, the JSON-RPC dispatcher:
  `initialize`, `ping`, `tools/list`, `tools/call`, plus notification
  handling (202, no body) and protocol-level error responses.
- `src/mcp/index.ts` — barrel export.
- `src/index.ts` — `handleMcp` now calls `handleMcpMessage` instead of
  returning the Step 2 stub.
- `src/epub/length.ts` — added `targetMinutesOf(metadata)`, extracted from
  three near-identical copies of the same "target_minutes ?? pages-derived
  ?? default 15" calculation that had accumulated in `assemble.ts`,
  `structural.ts`, and now `handlers.ts`. Behavior unchanged, just no
  longer duplicated a fourth time.
- **`src/userAgent.ts` (new) + `src/images/fetch.ts` + `src/validate/sources.ts`
  (both edited)** — see the User-Agent finding below; this is the one
  substantive change to earlier steps' code in this step.
- `src/mcp/server.test.ts` — 11 vitest cases: protocol version negotiation
  (requested-and-supported, and fallback for an unrecognised one),
  notifications get 202/no-body, `tools/list` returns exactly the three
  tools, unknown method/tool produce the right JSON-RPC/tool-level errors,
  `begin_document` success and validation-failure paths, `finalize` on an
  unknown `doc_id`, `finalize` surfacing every `BuildRejectedError` issue
  in one message, and a full `begin_document` → `add_section` → `finalize`
  publish that checks the EPUB and catalog actually landed in R2.

**A real bug, found by actually running it — not a design decision:**
Ran the whole flow against `wrangler dev` with a real Wikipedia evidence
URL and a real Wikimedia figure URL (the exact kind DESIGN.md §5 names as
the expected figure source). `finalize` failed both the HEAD check and the
image fetch with `403`. Cause: Cloudflare Workers' `fetch()` sends no
`User-Agent` by default, and Wikipedia/Wikimedia reject unidentified
requests. This would have silently broken the single most likely citation
source for this tool's actual use case. Fixed by adding
`src/userAgent.ts` (one exported constant) and sending it as the
`User-Agent` header on both outbound fetch call sites — `fetchOneImage`
(Step 5) and `checkSourcesAlive` (Step 6). Confirmed fixed: re-ran against
`wrangler dev`, the HEAD check passed. This is why the step instructions
say to verify against the real thing instead of trusting mocks — none of
the 68 vitest cases (which all stub `fetch`) could have caught this.

**Decisions:**
- **Stateless: no `Mcp-Session-Id`.** The spec makes session IDs optional.
  Every tool call already carries all the state that matters (`doc_id`),
  so there's nothing a session would scope. Simpler, and a better fit for
  a Worker with no persistent connections.
- **No GET/SSE support on `/mcp/<secret>`.** The route layer (Step 2)
  already returns 404 for any non-POST request there, as a deliberate
  capability-URL auth property ("wrong secret, wrong method, wrong route
  are all indistinguishable"). This doubles as "no GET support." The spec
  technically wants 405 for an unsupported GET, not 404 — flagged below,
  since it's a real (minor) spec deviation, not an oversight.
- **Every response is a single JSON object, never SSE.** The spec requires
  clients to support both `Content-Type: application/json` and
  `text/event-stream`; our tool calls are fast enough that streaming buys
  nothing.
- **No JSON-RPC batching.** Removed in the current spec version anyway;
  each POST is one message, matching the spec's actual requirement.
- **Tool execution errors (`isError: true`) vs. JSON-RPC protocol
  errors** are used exactly per the spec's own distinction: a malformed
  request or unknown tool/method is a protocol error; anything about the
  *document* (validation failure, dead source, missing draft) is a tool
  result with `isError: true` and a plain-text message. `errorResult()`
  just does `err.message` — every error type this step catches
  (`ValidationError`, `DraftNotFoundError`, `BuildRejectedError`,
  `FigureFetchError`, `TooManyFiguresError`) already produces a
  one-message, actionable string at the source, so there's no
  reformatting to do here.
- **`model` in the colophon is hardcoded `"Claude"`**, not derived from
  the MCP client's `clientInfo` sent during `initialize`. This session's
  `handleMcpMessage` is stateless per-request (no session storage), so
  `clientInfo` from `initialize` isn't available by the time `finalize` is
  called — plumbing it through would mean adding session state solely for
  a colophon string. Answers Step 4's open question, but not the way
  originally guessed (a specific model version) — flagged below in case
  that's not the answer Rareș wanted.
- **Origin header validation (spec's DNS-rebinding guidance) skipped
  deliberately.** That guidance protects locally-bound servers a browser
  page could reach; this Worker runs on the public internet behind a
  capability URL, which is DESIGN.md's actual chosen security model (§6).

**Deviations:**
- `/mcp/<secret>` returns 404 instead of 405 for GET, per the capability-URL
  auth decision above — a real, if minor, divergence from the Streamable
  HTTP spec's letter, kept deliberately for the security property Step 2
  already established.
- `src/images/fetch.ts` and `src/validate/sources.ts` now send a
  `User-Agent` header neither DESIGN.md nor earlier steps mentioned —
  necessary fix, not a deviation from anything DESIGN.md specified.

**Next step needs to know:**
- **This has not been tested against the real Claude MCP client**, only
  against the spec's documented request/response shapes and a local
  `wrangler dev` instance driven by hand-built JSON-RPC over `curl`. Step
  9's "add as a custom connector" is the first time this meets an actual
  MCP client implementation — if something about real-client behavior
  doesn't match what's implemented here (e.g. it insists on GET/SSE, or
  sends batched requests), that's the first place to look.
- During manual testing, a real Wikimedia image URL intermittently
  returned `429` specifically when fetched *through* `wrangler dev`
  (Miniflare/workerd), while the identical URL succeeded every time via
  direct `curl`/Node `fetch` from the same machine. Never reproduced
  against a non-Wikimedia host. Most likely a local-dev-only artifact
  (shared/sandboxed egress IP, or workerd's HTTP client fingerprint being
  flagged by Wikimedia's bot detection independent of `User-Agent`) rather
  than a bug in this code — but worth watching for on the real deployed
  Worker (which egresses from Cloudflare's own network, not a local
  sandbox) before assuming it's resolved.
- `handleFinalize` calls `deriveSlug` then immediately writes
  `books/<slug>.epub`, then `publishDocument` — in that order, matching
  what Step 7's PROGRESS entry said it would assume.

**Open questions:**
- Is hardcoded `"Claude"` an acceptable answer for the colophon's "model"
  field, or does surfacing the actual client/model identity matter enough
  to add session state for it?
- Is returning 404 instead of the spec's 405 for GET on `/mcp/<secret>`
  fine to keep permanently, or should Rareș confirm the actual Claude
  connector never needs GET before treating this as settled?

**Suggested commit:** `feat: MCP server (Streamable HTTP), three tools wired end to end`

---

## [2026-08-19] Step 10 — House style Skill

**Built:** `skill/kindle-digest/SKILL.md`, a portable Claude Skill covering
the editorial rules DESIGN.md §12 deliberately keeps out of the Worker: the
single pre-build confirmation (title/angle/scope/length, then no further
questions), drafting the whole essay before any tool call, section sizing
against the 230 wpm / target-minutes math, when an interjection is
warranted and how it's voiced, citation discipline (sources fetched live in
the conversation, `supports` original prose not quotation, no citing from
training memory), the photographs-only figure rule, and a short "Tool
mechanics" section translating DESIGN.md §3/§7's schemas and retry
semantics into plain instructions. Discussed the target surface with Rareș
first rather than assuming.

**Files:**
- `skill/kindle-digest/SKILL.md` — the whole skill, single file (no
  reference docs split out; the editorial rules aren't long enough to
  warrant it).

**Decisions:**
- **Written as a portable, single-file Skill meant to be uploaded/attached
  at the Claude account level**, not a `.claude/skills/` entry in this repo.
  Confirmed with Rareș: he wants it usable from desktop, web, and mobile,
  and the MCP connector itself is added in Claude's app settings (Step 9),
  not inside this repo — so the skill needs to live wherever the connector
  is used, not wherever the connector's server code happens to be checked
  in. A repo-local Claude Code skill would only fire in Claude Code
  sessions against this repo, which is never where a digest is actually
  authored.
- **Length is advisory, not enforced by the skill.** Confirmed with Rareș:
  the skill flags extreme requests (under 5 / over 45 minutes) once during
  the confirmation exchange but builds whatever the user confirms.
  `begin_document`'s JSON schema already hard-clamps 3–60 minutes
  server-side (DESIGN.md §3.1), so the skill doesn't need to duplicate that
  enforcement — it only needed to decide its own conversational behavior
  within that range.
- **Interjection cap stated as "one or two at most, zero is fine"** — not
  in DESIGN.md, which only says how interjections render, not how often
  they should appear. Left unenforced by the Worker (and unenforceable by
  it, short of counting `interjection` blocks), so it has to live here or
  nowhere.
- Repeats a few DESIGN.md facts verbatim in places (230 wpm, the 12-figure
  cap, `retrieved_at`/`supports` semantics) rather than only pointing at
  the contract. The skill has to be self-contained for whoever's authoring
  a digest in a plain chat with no access to this repo — pointing at
  DESIGN.md would be a dead reference outside this checkout.

**Deviations:** None from DESIGN.md. This step's own instructions ("a Skill
*or* project instructions") left the format choice open; went with a
portable Skill per the conversation above rather than assuming.

**Next step needs to know:**
- Nothing downstream depends on this file structurally — it's not imported
  by any code path. Uploading `skill/kindle-digest/SKILL.md` to the Claude
  account (or re-uploading after an edit) is a manual step for Rareș, not
  something a future implementation step needs to wire up.
- If the editorial rules change later, only this file needs editing and
  re-uploading — no redeploy, per the whole point of DESIGN.md §12.

**Open questions:** None — the two open format questions (surface, length
enforcement) were resolved in conversation before writing the file, not
left as flagged assumptions.

**Suggested commit:** `docs: add kindle-digest house style Skill`
