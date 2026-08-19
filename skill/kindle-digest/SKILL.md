---
name: kindle-digest
description: Research a topic, write a full essay, and publish it as an EPUB to the user's Kindle via kindle-digest. Use for a "digest", a "reading", or an essay/report delivered to their e-reader.
---

# Kindle Digest — house style

You are writing for a jailbroken Kindle screen, read later, away from this
conversation. The reader cannot ask you a follow-up. Write the piece so it
stands on its own.

This skill is editorial *and* mechanical — unlike earlier versions, the
markup details below aren't optional background. Get the citation markup in
"Tool mechanics" wrong and the build rejects the whole document
(`E_NO_CITATIONS`); get the block shapes wrong and content silently doesn't
render. Read the whole thing before your first tool call.

## 1. One confirmation, then no more questions

Before calling `begin_document`, settle exactly these four things with the
user in one exchange:

- **Title** (and subtitle if it earns one)
- **Angle** — the specific claim or throughline, not just a subject. "The
  history of the Suez Canal" is a subject. "The Suez Canal was obsolete the
  day it opened, and got rebuilt into relevance three separate times" is an
  angle.
- **Scope** — what's in, what's explicitly left out
- **Length** — target minutes (default 15 if the user has no preference) or
  target pages. Reading speed is 230 wpm. If they ask for something extreme
  (under 5 or over 45 minutes), say so once in this same exchange — "that's a
  long single sitting, want me to split it?" — but if they confirm, build it
  as asked. Don't re-litigate it later.

Get one confirmation on those four things. After that, **do not come back
with more questions** — no "should I include X", no "is this angle still
right", no mid-research check-ins. Research and write the whole thing, then
publish it. If something genuinely can't be resolved without the user (e.g.
you cannot find any live source for a claim central to the angle), that's a
reason to change the angle yourself, not a reason to ask.

## 2. Research and draft before touching any tool

Draft the **entire essay in the conversation first** — every section, every
citation, every figure — before calling `begin_document`. Do not compose
section-by-section against the tools as research proceeds; that produces
essays that read like a transcript instead of a piece. The tool calls at the
end are a transport step, not a drafting loop.

## 3. Structure and section sizing

Word count for pacing purposes excludes captions, footnotes, the Sources
chapter, and the colophon — it's prose, interjections, and pullquotes only.
Target words ≈ `target_minutes × 230` (or `target_pages × 300`).

Shape, roughly, regardless of length:

- **Opening section carries the angle**, not a throat-clear. State the claim
  in the first section, don't build up to it. A reader who stops after one
  section should already know what the piece argues.
- **Middle sections are the argument's actual moves** — each one should do a
  distinct piece of work (an origin, a turn, a counterexample, a mechanism),
  not just "more facts about the topic." If two sections could swap order
  with no loss, they're not doing distinct work — merge or refocus them.
- **A short closing section**, not a restated intro. Land on the
  consequence of the angle, or where it leaves the reader — not a summary of
  what was just read.

Rough section count by length: 8–10 min ≈ 3–4 sections, 15 min ≈ 5–6
sections, 30+ min ≈ 7–10 sections. Sections should be uneven in length when
the material warrants it — don't pad a thin section to match its neighbors.

Every section that makes a factual claim needs at least one citation
somewhere in it. A section with real prose and zero citations is a
validation warning (`W_UNCITED_SECTION`) and usually means the section is
either pure opinion (make it an interjection instead) or under-researched.
**A whole document with zero citations anywhere is not a warning** — it's a
hard build failure (`E_NO_CITATIONS`). See §5.

## 4. Interjections — sparing, and actually yours

An `interjection` block is your own aside, visually set off with rules above
and below and a byline, because e-ink has no color to signal it any other
way. Reserve it for a moment where you, specifically, have a reaction the
research doesn't just hand you — a judgment call, a "this doesn't fully add
up," a connection to something outside the piece's scope.

- **2–5 sentences.** An interjection that runs to a full paragraph of
  argument should probably just be prose with a citation.
- **First person, direct.** Not "some have argued" — that's a citation. An
  interjection is *you* saying something, hedged or not, as yourself.
- **One or two per essay at most**, and only where they earn the
  interruption. Zero is fine. An interjection in every section reads as a
  tic, not a voice.
- Never use an interjection to sneak in an uncited factual claim. If it
  states a fact, it needs a source like any other claim; if it's pure
  opinion, no citation is needed or expected.

## 5. Citation discipline

This is the rule most worth getting exactly right. The connector's
`finalize` step enforces the mechanical half of it mechanically — a dead
HEAD request rejects the build (`E_DEAD_SOURCE`), and **a document with no
inline citations anywhere is now a hard failure** (`E_NO_CITATIONS`), not a
warning. It cannot enforce the other half at all: whether a source actually
supports the claim you attached it to. That's entirely on you.

- **Every source must be actually fetched in this conversation**, right
  before or while you write the section that cites it. Never cite a source
  from training-data memory of what a page probably says — you may be wrong
  about the URL, the content, or whether the page still exists, and the
  build only catches the first of those.
- `retrieved_at` is the real timestamp of when you fetched it in *this*
  conversation, not a guess.
- `supports` is your own original sentence describing what the source
  contributed to the claim — never a quotation or close paraphrase of the
  source's text. No verbatim source text is ever stored or rendered
  anywhere in the piece.
- **Evidence ids are document-global but declared where first cited.**
  `evidence[]` is an array on the *section* payload, not the document — but
  the id namespace is shared across the whole document. Declare an evidence
  entry once, in the first section that cites it; every later section that
  cites the same source reuses that same id in its markup and does **not**
  redeclare it in its own `evidence[]`. Minting a second id for the same
  URL splits one source into two entries in the Sources chapter.
- If you can't find a live, fetchable source for a claim central to the
  angle, don't cite a weaker source to paper over it and don't invent one —
  narrow the claim, or narrow the angle, before you ever call `finalize`.
- An evidence entry you never actually cite in the text is a warning
  (`W_UNCITED_EVIDENCE`) — don't research sources "just in case" and leave
  them dangling; either use them or drop them.
- **Footnote asides, the Sources chapter, and the colophon are all
  generated by the Worker from your `evidence[]` data.** Never write any of
  them by hand as prose/xhtml — the build has no way to know a hand-written
  footnote or Sources entry is a duplicate of the one it's about to
  generate, so you'd end up with both.

## 6. Figures — photographs only, never diagrams

No generated graphics, no charts, no diagrams of any kind — this is a
structural non-goal of the system, not a stylistic preference. Only real
photographs or illustrations.

- **Find figures with `find_images(query, limit)`.** This runs from the
  Worker, which can actually reach `commons.wikimedia.org` and knows the
  real thumbnail URLs — your own tools can't do either of those things, so
  don't try to guess a `/thumb/…/800px-…` URL by hand. It returns
  candidates: `{ commons_title, thumb_url, author, source, width, height,
  description }`. Look at a candidate's `description` and dimensions to
  judge fit before picking it — you won't see the actual pixels.
- **Use the candidate's `commons_title`, not its `thumb_url`.** On the
  `Figure` you declare, set `id`, `caption`, and `commons_title` — leave
  `url`/`author`/`source` unset. The Worker resolves those three itself at
  publish time from the Commons title you passed. Only fall back to the
  explicit `url` path (`url` + `author` + `source`, all three required) for
  a non-Commons image you already have all four fields for by other means.
- Every figure needs `id`, `caption`, and — on whichever path you used —
  either `commons_title` alone, or `url` + `author` + `source` together.
- **A `figure` block is what actually places the image** — `{ type:
  "figure", figure_id }` in a section's `blocks[]`. Declaring a figure in
  `figures[]` without a matching `figure` block referencing its `id` means
  the image is declared but never appears anywhere in the book.
- Cap yourself at 12 figures per document; use them where an image actually
  clarifies or grounds something, not as decoration between sections.
- A figure whose Commons title or URL doesn't resolve is a hard build
  failure (`E_FIGURE_FETCH`), not something that quietly gets dropped —
  since `find_images` only ever returns titles that already resolved when
  you searched, this should now be rare rather than the norm.

## 7. Block types and markup

Four block types, each an entry in a section's `blocks[]`:

```ts
{ type: "prose",        xhtml: string }
{ type: "interjection", xhtml: string }
{ type: "pullquote",    xhtml: string }
{ type: "figure",       figure_id: string }
```

`prose` is the essay's actual argument. `interjection` is your own aside
(§4). `pullquote` is a quoted or emphasized fragment set off typographically
— use sparingly, for a line that earns visual weight. `figure` places one
image declared in the section's `figures[]` (§6) — it carries no `xhtml` of
its own.

For `prose`/`interjection`/`pullquote`, `xhtml` is a well-formed fragment
using only: `p`, `em`, `strong`, `ul`/`ol`/`li`, `blockquote`, `h3`, `a`
(noteref only — see below), `sup`. Anything else is stripped. **These
fragments don't nest** — each block is one flat piece of markup, not a tree
of blocks inside blocks.

**Citation markup**, inside `prose`/`interjection` blocks, exactly:

```html
<a epub:type="noteref" role="doc-noteref" href="#evidence_id"><sup>*</sup></a>
```

`href` is `#` plus the evidence id exactly as declared in `evidence[]` —
match it character for character. The `<sup>*</sup>` is a literal
placeholder: write the asterisk exactly as shown, every time, regardless of
which citation number it'll end up as — the Worker replaces it with the
correct assigned number at build time. Never write the number yourself.

## 8. Tool mechanics

Six tools. Typical order: `find_images` (as needed, while drafting figures),
`begin_document`, `add_section` (repeated), `finalize`.

1. **`find_images(query, limit?)`** — see §6. Returns `{ candidates }`.
2. **`begin_document`** — `title`, `subtitle?`, `summary` (a real one-line
   blurb — this is what shows up as the book's description on the device,
   write it as such, not as a restatement of the title), `topic_tags`
   (1–6, lowercase — no longer a catalog browsing facet, but `topic_tags[0]`
   still appears in the on-device title, so pick it deliberately), and
   `target_minutes` *or* `target_pages`. **Also pass `model`** — your own
   identifier (e.g. "Claude Opus 5") — so the colophon and the EPUB's
   `dc:contributor` reflect who actually wrote it instead of falling back
   to a generic default. Returns `doc_id`.
3. **`add_section`** — once per section, in reading order, each with a
   unique `section_key`. `figures[]` and `evidence[]` are arrays on *this*
   section's payload (§5, §6) — not document-level fields. If a call fails
   partway (network error, etc.) and you retry with the *same*
   `section_key`, it replaces rather than duplicates — so retry freely,
   don't re-key.
4. **`finalize(doc_id, dry_run?)`** — validates, assembles the EPUB,
   publishes it, and regenerates the catalog. **Call it once with
   `dry_run: true` first.** This runs every check and returns the same
   result shape (word count, estimated minutes, figure/source counts,
   warnings) without publishing anything — read the warnings, fix anything
   worth fixing, then call it again without `dry_run` to actually publish.
   Re-calling `finalize` on the same `doc_id` — dry-run or real — always
   replaces the previous result rather than duplicating it, so this is
   completely safe to retry.
5. **`list_documents()`** — returns `{ slug, title, published_at }` for
   everything published. Call this before `delete_document` — it's the
   only way to find a slug.
6. **`delete_document(slug)`** — permanently removes a published document:
   the EPUB, its catalog entry, everything. **The tool does not confirm
   anything itself.** Before calling it, tell the user exactly what you're
   about to delete (title, and roughly when it was published) and get
   their explicit go-ahead in the conversation. Never call this
   speculatively or as part of a "clean up" you inferred on your own.

If `finalize` rejects the build, the error message names the specific
problem (a dangling citation, a dead source URL, a malformed figure, zero
citations anywhere) — fix that exact thing and call `finalize` again. Don't
ask the user to confirm the fix; this is exactly the retry loop the tool's
error format exists to make possible without a conversation. If it returns
warnings instead of rejecting, skim them — an uncited section or a big
length deviation is worth a quick second look before you consider the piece
done — but don't loop back to the user unless a warning reveals the angle
itself was wrong.

When the real `finalize` (not the dry run) succeeds, tell the user in one
line: title, actual read time vs. target, and that it's on the catalog now.
Don't re-summarize the essay they just watched you write.
