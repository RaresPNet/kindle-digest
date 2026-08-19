# Kindle Research Digests — Implementation Plan

## What this is

A Cloudflare Worker that does two jobs from one deployment:

1. **`/mcp`** — an MCP server exposing three tools (`begin_document`,
   `add_section`, `finalize`) that Claude calls to publish a researched essay.
2. **`/opds/*`** — an OPDS catalog that KOReader on a jailbroken Kindle browses
   and pulls EPUBs from.

Files live in R2. The Kindle always pulls; nothing is ever pushed to it.

## How to run these steps

Each numbered step is a self-contained handoff. Steps run **in order** — they
are not parallel, and several depend on the contract established in Step 1.

Every step assigned to Claude begins with the same three instructions:

> 1. Read `DESIGN.md` and `PROGRESS.md` in the repo root before writing any code.
>    `DESIGN.md` is the contract — do not silently deviate from it. If you
>    believe it is wrong, say so and stop rather than improvising a different
>    shape.
> 2. Do the work described in your step, and only that step.
> 3. When finished, **append** a dated entry to `PROGRESS.md` using the template
>    at the bottom of that file. Do not rewrite or reorganise existing entries.
> 4. End your final message with a proposed commit message — a conventional-commits
>    subject line under 72 characters, plus a short body listing what changed and
>    any deviation from `DESIGN.md`. Do not commit anything yourself.

---

## Step 0 — Account and repo prep — **Rareș**

Nothing to code. Produce the things later steps assume exist.

- Create a GitHub repo, e.g. `kindle-digests`.
- Cloudflare: create an R2 bucket (`digests`).
- Generate two independent 128-bit secrets:
  - `MCP_PATH_SECRET` — the unguessable segment in the MCP endpoint URL
  - `OPDS_PATH_SECRET` — the unguessable segment in the catalog URL

  `openssl rand -hex 16` twice. Keep them out of the repo; they go in via
  `wrangler secret put`.
- Install and authenticate Wrangler locally.

Then commit the two documents that later steps depend on:

- `DESIGN.md` — already written; the contract every step reads.
- `PROGRESS.md` — create it empty apart from the template at the bottom of this
  file.

**Done when:** the bucket exists, both secrets are recorded somewhere safe,
`wrangler whoami` succeeds, and both documents are committed.

---

## Step 2 — Worker skeleton, routing, auth — **Claude**

- `wrangler.toml` with the R2 binding and secret declarations.
- Route dispatch for `/mcp/<secret>` and `/opds/<secret>/*`.
- Capability-URL auth: constant-time comparison against the secret, 404 (not
  401) on mismatch so the endpoint is indistinguishable from a typo.
- A health route that confirms the R2 binding resolves.

No document logic. Ship something deployable and boring.

**Done when:** deployed, health route returns OK, wrong secret returns 404.

---

## Step 3 — Draft document store — **Claude**

In-flight document state between `begin_document` and `finalize`.

- Store drafts as JSON objects in R2 under a `drafts/` prefix keyed by `doc_id`.
  No KV, no Durable Objects — R2 alone keeps this inside the free tier and
  avoids a second binding.
- `begin_document` creates the draft and returns `doc_id`.
- `add_section` appends a section to the draft, idempotent on a client-supplied
  section key so a retry doesn't duplicate content.
- Drafts older than 24h are ignorable garbage; do not build a cleanup cron yet.

**Done when:** a draft can be created, sections appended, and the accumulated
document read back intact.

---

## Step 4 — EPUB assembler — **Claude**

Turn a completed draft into a valid EPUB 3 in memory.

- XHTML generation per section, with block types rendered distinctly:
  - `interjection` → `<aside epub:type="sidebar" class="interjection">` with a
    rule above and below and a `— Claude` byline. E-ink has no colour, so the
    marking must be structural.
- **Citations render twice**: inline as
  `<a epub:type="noteref" role="doc-noteref" href="#eN"><sup>N</sup></a>` with a
  matching `<aside epub:type="footnote" role="doc-footnote">` **in the same
  XHTML file, immediately after the referencing paragraph** (notes collected
  into a separate file break popup rendering), and again as a full Sources
  chapter at the end.
- A colophon page: model, generation date, target vs. actual read time, and a
  plain statement that the text was AI-generated.
- Metadata: author `Claude`, subject tags, unique identifier.
- Zip with `fflate`. **The `mimetype` entry must be first and STORED
  (uncompressed)** — this is the single most common cause of an EPUB that
  validates nowhere. Store already-compressed images (JPEG/PNG) uncompressed
  too; it saves CPU and gains nothing.

**Done when:** a fixture document produces an EPUB that opens in Calibre with
working TOC, and footnotes pop up in KOReader on the actual device.

---

## Step 5 — Image fetching — **Claude**

- Fetch each `figure.url` server-side, verify content type, cap per-image size.
- **Do not resize in the Worker.** There is no image library available and the
  CPU budget is 10ms. Instead, require that figure URLs already point at an
  appropriately sized rendition — Wikimedia's `/thumb/.../800px-` form does this
  natively, and choosing the right URL is Claude's job at authoring time.
- Cap figures per document (start at 12). The free plan limits subrequests, and
  each image is one.
- Render caption, author and source beneath each figure.
- A figure whose fetch fails is a hard error, not a silent omission.

**Done when:** a document with several remote images builds with all of them
embedded and captioned.

---

## Step 6 — Validation — **Claude**

Runs inside `finalize`, before anything is written to the published prefix.

Hard failures (reject the build):
- A `noteref` pointing at an evidence id that doesn't exist
- A source URL that fails a HEAD request — catches fabricated URLs, the most
  common citation failure
- A figure missing `source`, or whose fetch failed

Warnings (build succeeds, returned in the result):
- Evidence entries never cited in the text
- Actual read time deviating more than ~25% from target
- A section containing factual prose with no citations at all

Note honestly in `DESIGN.md`: this validates **structure, not accuracy**. It
cannot detect that a source doesn't support the claim attached to it.

**Done when:** each failure mode is covered by a test that fails the build, and
each warning appears in a successful result.

---

## Step 7 — OPDS catalog generation — **Claude**

- Regenerate catalog objects on every successful `finalize` and store them in
  R2. **Never list the bucket per request** — the Worker only streams stored
  objects, which is what keeps it inside the 10ms CPU budget.
- Root is a navigation feed offering **All**, **By topic**, and **Recent**
  sub-catalogs. Flat lists become unusable past a hundred items, and adding
  this later means rewriting the generator.
- Acquisition entries carry
  `rel="http://opds-spec.org/acquisition"`, `type="application/epub+zip"`.
- Serve as `application/atom+xml`. Some KOReader builds are picky.
- No pruning. The catalog is a permanent library.

**Done when:** the catalog is browsable on the Kindle and a real digest
downloads and opens.

---

## Step 8 — MCP server layer — **Claude**

- Implement streamable HTTP MCP transport on `/mcp/<secret>`.
- Expose exactly three tools with strict JSON schemas matching `DESIGN.md`.
- `finalize` returns `{ words, est_minutes, slug, url, warnings[] }`.
- Errors must be actionable in one read — the calling Claude has to fix and
  retry without a conversation.

**Highest-risk step.** Check the current MCP spec version rather than working
from memory, and verify the transport against the actual Claude client before
building out the tool bodies.

**Done when:** the connector lists three tools and a trivial document publishes
end to end.

---

## Step 9 — Deploy and connect — **Rareș**

- Wire the repo to Cloudflare (Workers Builds on push, or `wrangler deploy`).
- `wrangler secret put` both secrets.
- Add `https://<worker>/mcp/<MCP_PATH_SECRET>` as a custom connector in Claude
  settings.
- Add `https://<worker>/opds/<OPDS_PATH_SECRET>/catalog.xml` in KOReader:
  file browser → magnifying glass → OPDS catalog → `+`.
- Full end-to-end run: conversation → publish → pull on the Kindle → read.

---

## Step 10 — House style Skill — **Claude**

The editorial rules live outside the Worker so they can change without a
redeploy. Write a Skill (or project instructions) covering:

- Essay structure and section sizing for the target read time
- When to use an `interjection` and how opinions are framed
- Citation discipline: sources must be actually fetched during this
  conversation, never footnoted retroactively from memory
- No diagrams — photographs and illustrations only
- One confirmation of title, angle, scope and length before building; no
  further questions after that

**Done when:** a full digest can be produced from a normal conversation with no
manual argument-writing.

---

## `PROGRESS.md` template

Create this file in Step 1 with the following at the bottom:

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

## Notes on this plan

**Sequential, not parallel.** Steps 3–8 each depend on the one before. Handing
them to different Claude instances is fine, but run them in order.

**`DESIGN.md` was written before the plan, not by an instance.** Instances that
don't share the conversation behind this project will invent incompatible
schemas if left room to. The contract is settled up front precisely so no step
has to negotiate it.

**Deploy at Step 2, not Step 9.** A deployable no-op early means every later
step can be verified against the real environment instead of everything
integrating at once at the end.

**Step 8 is where surprises live.** The MCP transport is the piece most likely
to differ from any instance's training data. Treat it as a spike first.

**Calibre is no longer in the design.** Delivery moved to the cloud and the
Kindle pulls; if a local archive still matters, it's a separate scheduled sync
from R2, not part of this system.