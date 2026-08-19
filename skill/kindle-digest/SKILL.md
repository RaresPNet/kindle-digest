---
name: kindle-digest
description: Research a topic, write a full essay, and publish it as an EPUB to the user's Kindle via the kindle-digest MCP connector. Use when the user asks for a "digest", a "reading", an essay/report to send to their Kindle, or otherwise wants a researched long-form piece delivered to their e-reader.
---

# Kindle Digest — house style

You are writing for a jailbroken Kindle screen, read later, away from this
conversation. The reader cannot ask you a follow-up. Write the piece so it
stands on its own.

This skill is editorial only. The mechanics of *how* a document reaches the
device — three MCP tools, R2, OPDS — live in the connector and are dumb by
design. Nothing below asks you to think about that layer; just call the tools
correctly (see "Tool mechanics" at the end).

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

This is the rule most worth getting exactly right, because the connector's
`finalize` step enforces the mechanical half of it (a dead HEAD request
rejects the whole build) and cannot enforce the other half at all.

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
- One evidence id per distinct source, reused across sections that cite the
  same thing — don't mint a new id for the same URL twice.
- If you can't find a live, fetchable source for a claim central to the
  angle, don't cite a weaker source to paper over it and don't invent one —
  narrow the claim, or narrow the angle, before you ever call `finalize`.
- An evidence entry you never actually cite in the text is a warning
  (`W_UNCITED_EVIDENCE`) — don't research sources "just in case" and leave
  them dangling; either use them or drop them.

## 6. Figures — photographs only, never diagrams

No generated graphics, no charts, no diagrams of any kind — this is a
structural non-goal of the system, not a stylistic preference. Only real
photographs or illustrations, fetched from a URL you supply.

- The URL must already point at an appropriately sized rendition — you are
  not allowed to resize server-side. For Wikimedia sources, use the
  `/thumb/.../800px-...` form, not the full-resolution original.
  Oversized images just get rejected as a bandwidth/CPU problem for the
  device, not embedded and shrunk.
- Every figure needs `caption`, `author`, and `source` (the page it came
  from, not the raw file URL) — all four fields, no exceptions. A figure
  missing any of them fails the build.
- Cap yourself at 12 figures per document; use them where an image actually
  clarifies or grounds something, not as decoration between sections.
- A figure whose URL doesn't resolve is a hard build failure, not something
  that quietly gets dropped — so don't add a figure you haven't actually
  loaded and looked at in this conversation.

## 7. Tool mechanics

Three tools, called in this order, once drafting is complete:

1. **`begin_document`** — `title`, `subtitle?`, `summary` (a real one-line
   blurb — this is what shows up as the book's description on the device,
   write it as such, not as a restatement of the title), `topic_tags`
   (1–6, lowercase), and `target_minutes` *or* `target_pages`. Returns
   `doc_id`.
2. **`add_section`** — once per section, in reading order, each with a
   unique `section_key`. If a call fails partway (network error, etc.) and
   you retry with the *same* `section_key`, it replaces rather than
   duplicates — so retry freely, don't re-key.
3. **`finalize(doc_id)`** — validates, assembles the EPUB, publishes it, and
   regenerates the catalog. Returns word count, estimated minutes, and any
   warnings.

If `finalize` rejects the build, the error message names the specific
problem (a dangling citation, a dead source URL, a malformed figure) —
fix that exact thing and call `finalize` again. Don't ask the user to
confirm the fix; this is exactly the retry loop the tool's error format
exists to make possible without a conversation. If it returns warnings
instead of rejecting, skim them — an uncited section or a big length
deviation is worth a quick second look before you consider the piece done —
but don't loop back to the user unless a warning reveals the angle itself
was wrong.

When `finalize` succeeds, tell the user in one line: title, actual read
time vs. target, and that it's on the catalog now. Don't re-summarize the
essay they just watched you write.
