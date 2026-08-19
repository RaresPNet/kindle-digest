# Round 2 — changes from the first real run

Hand this to one session. Read `DESIGN.md` and `PROGRESS.md` first. Work through
the changes in order; they're grouped so each group is one commit. Append one
`PROGRESS.md` entry per group, and propose a commit message for each.

Context: the first end-to-end publish produced three EPUBs instead of one, zero
figures, and a bibliography with no inline citations. All three are design
failures, not implementation bugs — plus a fourth: the uploaded `SKILL.md` never
documented the citation markup, so the authoring model couldn't have got it
right. Groups 1–6 fix the system; Group 7 rewrites the skill against the result.

---

## Group 1 — `finalize` must be idempotent (the three-files bug)

**What happened:** `finalize` mints a new slug on every call. Called three times
on one document, it published three books. There is also no way to validate a
build without shipping it, so the only way to test a guess was to publish it.

**Changes:**

1. **Slug is derived from `doc_id`, not from call time.** Re-calling `finalize`
   on the same `doc_id` overwrites the same `books/<slug>.epub` and replaces that
   document's entry in the index rather than appending a second one. Publishing
   twice is now a no-op, not a duplicate.
2. **Add `dry_run: boolean` to `finalize`.** When true: run every validation,
   fetch every figure, assemble the EPUB in memory, return the full result shape
   including `words`/`est_minutes`/`warnings` — and write nothing to R2. This is
   the missing piece that made guessing expensive.
3. Slug collision handling (`-2`, `-3`) now only applies to *different* documents
   that derive the same slug, never to re-publishing the same one.

Update `DESIGN.md` §5 and §7 accordingly.

---

## Group 2 — citations become blocking

**What happened:** an uncited document is only a warning, so a build with zero
inline citations shipped cleanly. Claim-level attribution is the entire point of
this system; shipping without it is not a warning-level outcome.

**Changes:**

1. **New hard failure `E_NO_CITATIONS`:** a document where no `noteref` appears
   anywhere in any block. Reject the build.
2. `W_UNCITED_SECTION` stays a warning — an individual section without citations
   is sometimes legitimate.
3. The `finalize` result's `sources` count should report **cited** sources, not
   declared ones, so the number can't look healthy while nothing is referenced.

---

## Group 3 — figures the model can actually supply

**What happened:** zero figures, and the agent was right to drop them rather than
guess. From Claude's side, `web_fetch` refuses `commons.wikimedia.org` and image
search doesn't expose the underlying `/thumb/…/800px-…` URLs the contract
requires. So the model cannot verify a figure URL before submitting it, and an
unverifiable URL is a hard build failure. The requirement was unsatisfiable.

**Fix: move image resolution server-side, where the network isn't restricted.**

1. **New MCP tool `find_images(query, limit)`.** Queries the Wikimedia Commons
   API from the Worker and returns candidates as
   `{ commons_title, thumb_url, author, source, width, height, description }`.
   The Worker already sends a proper User-Agent, so this works where the model's
   own fetch doesn't.
2. **`Figure` accepts `commons_title` as an alternative to `url`.** When present,
   the Worker resolves the thumbnail URL, author and source page itself, and the
   model supplies only `id` and `caption`. Explicit `url` still works for
   non-Commons images.
3. Keep the existing hard failure for a URL that doesn't resolve — it's now
   avoidable rather than unavoidable.

This is the change most likely to make the next digest actually good. Prioritise
it.

---

## Group 4 — catalog and naming

**What happened:** topic facets are unnecessary at this volume, and every book
shows on the Kindle as `Title - Claude`, which is noise on a shelf where every
book has the same author.

**Changes:**

1. **Drop the per-topic acquisition feeds.** Delete `catalog/topic/<tag>.xml`,
   its route, and the topic entries in the root nav. Root becomes a single
   acquisition feed, newest first. `catalog/recent.xml` also goes — with no
   facets there's nothing for it to be distinct from.
2. **Keep `topic_tags` as metadata** — it feeds the title format below and costs
   nothing. It is no longer a catalog facet.
3. **Omit `dc:creator`.** EPUB 3 doesn't require it, and it's what produces the
   ` - Claude` suffix in KOReader's list. The AI-generated marking stays where it
   belongs: the colophon, plus a `dc:contributor` entry for anything that reads
   metadata.
4. **`dc:title` format becomes `title — topic — YYYY-MM-DD`**, where topic is
   `topic_tags[0]`. This is what shows on the device, so it carries the
   disambiguation the author line used to.

Update `DESIGN.md` §5, §6, §8.4, §10.

---

## Group 5 — deletion

**What happened:** no way to remove a published document. Deleting on the Kindle
only removes the local copy; the catalog still lists it.

**Changes:**

1. **New MCP tool `delete_document(slug)`:** removes `books/<slug>.epub`, drops
   the entry from `index/documents.json`, regenerates the catalog. Returns what
   was deleted.
2. **New MCP tool `list_documents()`:** returns slug, title and publish date for
   everything in the index — otherwise deletion requires guessing the slug.
3. Deletion is permanent and unconfirmed at the tool level; the model must state
   what it's about to delete and get the user's go-ahead in conversation first.

---

## Group 6 — colophon model identity

`model` already exists as an optional field on `begin_document` (§3.1). Confirm
it's wired through the tool's JSON schema and into the colophon, falling back to
`Claude` when absent. The first run showed the fallback, which means either the
field isn't in the schema yet or the skill didn't pass it.

---

## Group 7 — rewrite `SKILL.md`

**Do this last**, once Groups 1–6 have settled the tool surface. The skill is a
single file at `skill/kindle-digest/SKILL.md`; it is uploaded manually to
Claude's account settings and imported by no code path, so it can only be
verified by reading it.

The version currently uploaded caused two of the three problems in the first run.
It documents citation *discipline* (what makes a source valid) but never shows
the *markup*, so the authoring model had no way to connect a claim in prose to an
evidence id — it guessed, and since an uncited build is only a warning, the guess
shipped.

**The skill must gain:**

1. **Block types**, explicitly — `prose`, `interjection`, `pullquote`, `figure`,
   with the permitted XHTML element whitelist for `xhtml` fragments, and the fact
   that fragments don't nest.
2. **The citation markup**, shown as a literal example:
   `<a epub:type="noteref" role="doc-noteref" href="#evidence_id"><sup>*</sup></a>`
   — `href` is `#` plus the evidence id exactly as declared, `<sup>` holds a
   literal `*` placeholder that the Worker replaces with the assigned number.
3. **A statement that footnote asides, the Sources chapter and the colophon are
   generated** — writing any of them by hand produces duplicates.
4. **Section payload shape** — `evidence[]` and `figures[]` are arrays on the
   *section*, not the document; evidence ids are document-global but declared in
   the section that first cites them; reuse the id rather than redeclaring.
5. **A `figure` block is what places an image.** Declaring a figure in
   `figures[]` without emitting a `figure` block means the image never appears.

**And must be updated for Groups 1–6:**

6. **Figures via `find_images`** (Group 3). Replace the current instruction to
   supply a verified `/thumb/…/800px-…` URL — that was unsatisfiable, since the
   model can't fetch Commons to verify one. New flow: call `find_images`, pick
   from the candidates, pass `commons_title` and a caption. Keep the
   photographs-only rule and the 12-figure cap. Keep the direct-`url` path
   documented as the fallback for non-Commons images.
7. **`dry_run` before publishing** (Group 1). The model should call
   `finalize(doc_id, dry_run: true)` first, read the warnings, fix anything worth
   fixing, then publish. Say plainly that re-calling `finalize` on the same
   `doc_id` replaces rather than duplicates, so a real publish is safe to repeat.
8. **Citations are now blocking** (Group 2) — `E_NO_CITATIONS` rejects a document
   with no inline references anywhere. State it as a hard failure, not a warning.
9. **Pass `model`** in `begin_document` — the authoring model's own identifier,
   for the colophon. The first run fell back to the default because the skill
   never passed it.
10. **`delete_document` and `list_documents`** (Group 5). The model must state
    what it is about to delete and get the user's agreement in conversation
    before calling — the tool itself does not confirm.
11. **Drop topic facets from the description of the catalog** (Group 4);
    `topic_tags` still matters because `topic_tags[0]` appears in the on-device
    title.

**Also fix, independent of the above:**

12. The frontmatter `description` currently runs ~290 characters against a
    200-character cap. Trim it.
13. The figure rule says "all four fields" and lists three.

**Done when:** the file describes the tool surface as it exists after Groups 1–6,
and a reader with no access to this repo could author a valid digest from it
alone. Tell Rareș to re-upload it — that step is manual and nothing prompts him.

Run a `dry_run: true` publish end to end and report the actual `finalize` CPU
time in `PROGRESS.md` — this is the first opportunity to measure it against the
10ms budget with real images in play.