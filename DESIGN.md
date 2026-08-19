# DESIGN.md

**This file is the contract.** Every implementation step reads it before writing
code and does not deviate from it silently. If something here is wrong or
underspecified, say so and stop — do not improvise an alternative shape.

---

## 1. What the system is

A single Cloudflare Worker serving two roles from one deployment:

| Role | Path | Consumer |
|---|---|---|
| MCP server | `/mcp/<secret>` | Claude, via a custom connector |
| OPDS catalog | `/opds/<secret>/*` | KOReader on a jailbroken Kindle |

Claude researches a topic in conversation with the user, drafts a complete
essay, then publishes it through three MCP tool calls. The Worker assembles an
EPUB 3, stores it in R2, and regenerates the catalog. The Kindle browses that
catalog over Wi-Fi and downloads what the user picks.

**The Kindle is never pushed to.** There is no inbound connection to the device,
no SSH, no email. This is what makes the system work from any network.

### Non-goals

- No Calibre integration. Delivery is cloud-pull only.
- No diagrams or generated graphics. Photographs and illustrations only, fetched
  from URLs supplied at authoring time.
- No multi-user support. One user, one client, two shared secrets.
- No read-state tracking, no pruning. The catalog is a permanent library.

---

## 2. Repo layout

```
/
├── DESIGN.md              this file
├── IMPLEMENTATION_PLAN.md step sequence and handoffs
├── PROGRESS.md            append-only log, one entry per completed step
├── wrangler.toml
├── package.json
└── src/
    ├── index.ts           route dispatch, auth
    ├── mcp/               MCP transport and tool definitions
    ├── store/             draft lifecycle in R2
    ├── epub/              XHTML generation, zip assembly
    ├── images/            figure fetching
    ├── validate/          structural checks
    └── opds/              catalog generation
```

---

## 3. Data schemas

All ids are author-supplied strings unless stated otherwise. The Worker does not
interpret them beyond uniqueness and reference resolution.

### 3.1 Document metadata (`begin_document`)

```ts
{
  title: string,            // required
  subtitle?: string,
  summary: string,          // required, one-line, becomes dc:description and
                             // the OPDS catalog entry's blurb (§10)
  topic_tags: string[],     // required, 1–6, lowercase, used for catalog facets
  target_minutes?: number,  // 3–60
  target_pages?: number,    // mutually exclusive with target_minutes
}
```

Returns `{ doc_id: string }`. `doc_id` is Worker-generated, opaque, and used for
every subsequent call on that document.

### 3.2 Section (`add_section`)

```ts
{
  doc_id: string,
  section_key: string,      // client-supplied idempotency key, unique per doc
  heading: string,
  blocks: Block[],
  figures: Figure[],        // referenced by blocks in this section
  evidence: Evidence[],     // cited by blocks in this section
}
```

Re-sending the same `section_key` **replaces** that section rather than appending
a duplicate. Section order is the order of first submission.

### 3.3 Block

```ts
{ type: "prose",       xhtml: string }
{ type: "interjection", xhtml: string }
{ type: "figure",      figure_id: string }
{ type: "pullquote",   xhtml: string }
```

`xhtml` is a well-formed fragment. Permitted elements: `p`, `em`, `strong`,
`ul`/`ol`/`li`, `blockquote`, `h3`, `a` (noteref only), `sup`. Anything else is
stripped.

Citations appear inside `prose` and `interjection` blocks as:

```html
<a epub:type="noteref" role="doc-noteref" href="#<evidence_id>"><sup>*</sup></a>
```

The `<sup>` content is a placeholder — the Worker replaces it with the assigned
number.

### 3.4 Figure

```ts
{
  id: string,
  url: string,       // must already point at an appropriately sized rendition
  caption: string,
  author: string,
  source: string,    // page the image came from, not the file URL
}
```

All fields required. No license field — author plus source in the caption is
what satisfies attribution in practice.

### 3.5 Evidence

```ts
{
  id: string,
  url: string,
  title: string,
  author?: string,
  retrieved_at: string,   // ISO 8601, when Claude actually fetched it
  supports: string,       // Claude's own description of what was drawn from it
}
```

**No verbatim source text is ever stored or rendered.** `supports` is original
prose describing the contribution, not a quotation.

Evidence ids are document-global. If two sections cite the same source, they use
the same id and it appears once in the Sources chapter.

---

## 4. Length model

- Reading speed: **230 words/minute**.
- `target_minutes` is the primary unit. Default **15** when neither field is set.
- `target_pages` converts at **300 words/page** and is labelled *approximate* in
  the colophon — page counts on an e-reader shift with font size and margins.
- Word count is computed on rendered text content, excluding captions, the
  Sources chapter and the colophon.

---

## 5. R2 key layout

Single bucket, binding name `DIGESTS`.

```
drafts/<doc_id>.json          in-flight document state
index/documents.json          published metadata, source for catalog generation
books/<slug>.epub             published EPUB
catalog/root.xml              navigation feed
catalog/all.xml               acquisition feed, every document
catalog/recent.xml            acquisition feed, 20 most recent
catalog/topic/<tag>.xml       acquisition feed per topic tag
```

`slug` is derived from the title: lowercased, non-alphanumerics collapsed to
hyphens, suffixed with `-YYYYMMDD`. On collision, append `-2`, `-3`.

Drafts older than 24 hours are dead weight. Do not build cleanup yet.

---

## 6. Route table

| Method | Path | Auth | Response |
|---|---|---|---|
| GET | `/health` | none | `200` JSON, confirms R2 binding resolves |
| POST | `/mcp/<secret>` | path secret | MCP streamable HTTP |
| GET | `/opds/<secret>/catalog.xml` | path secret | `application/atom+xml`, nav feed |
| GET | `/opds/<secret>/all.xml` | path secret | `application/atom+xml` |
| GET | `/opds/<secret>/recent.xml` | path secret | `application/atom+xml` |
| GET | `/opds/<secret>/topic/<tag>.xml` | path secret | `application/atom+xml` |
| GET | `/opds/<secret>/books/<slug>.epub` | path secret | `application/epub+zip` |

### Auth

Two independent 128-bit secrets as URL path segments: `MCP_PATH_SECRET` and
`OPDS_PATH_SECRET`, injected via `wrangler secret put`.

- Compare in **constant time**.
- On mismatch return **404, not 401** — a wrong secret should be
  indistinguishable from a nonexistent path.
- Never log full request paths.

Rationale: single user, single client. OAuth would be ceremony for an audience
of one. The trade-off is that the URL *is* the credential — treat it accordingly.

---

## 7. MCP tools

Exactly three. Errors must be actionable in one read, since the calling Claude
has to fix and retry without a conversation.

| Tool | Purpose |
|---|---|
| `begin_document` | Create a draft, return `doc_id` |
| `add_section` | Add or replace one section of the draft |
| `finalize` | Validate, assemble, publish, regenerate catalog |

`finalize(doc_id)` returns:

```ts
{
  slug: string,
  url: string,
  words: number,
  est_minutes: number,
  target_minutes: number,
  figures: number,
  sources: number,
  warnings: Warning[],
}
```

### Authoring discipline (enforced by convention, not code)

Claude drafts the **entire essay in the conversation first**, then transports it.
Sections are not composed as research proceeds — that produces disjointed prose.
The builder pattern exists for payload size and partial-failure recovery, not as
a write-as-you-go workflow.

---

## 8. EPUB structure

```
mimetype                          FIRST ENTRY, STORED (uncompressed)
META-INF/container.xml
OEBPS/content.opf
OEBPS/nav.xhtml
OEBPS/style.css
OEBPS/text/ch01.xhtml … chNN.xhtml
OEBPS/text/sources.xhtml
OEBPS/text/colophon.xhtml
OEBPS/images/fig01.<ext> …
```

The `mimetype` entry being first and stored is the single most common cause of
an EPUB that validates nowhere. Store already-compressed images uncompressed
too — it saves CPU and gains nothing.

### 8.1 Citations render twice

**Inline**, in the same XHTML file as the reference, as an `<aside>` placed
immediately after the referencing paragraph:

```html
<aside epub:type="footnote" role="doc-footnote" id="e7">
  <p>7. Author, <em>Title</em>. Retrieved 2026-08-19. https://…</p>
</aside>
```

Notes collected into a separate file break popup rendering in KOReader — this
placement is not stylistic.

**And again** as a full Sources chapter at the end, numbered in first-citation
order, each entry including `supports`.

### 8.2 Interjections

Claude's own opinions render as:

```html
<aside epub:type="sidebar" class="interjection">
  <p>…</p>
  <p class="byline">— Claude</p>
</aside>
```

Styled with a rule above and below, indented, byline right-aligned. E-ink has no
colour, so the marking must be **structural** — rules, indentation, an explicit
byline. Never rely on tint.

### 8.3 Colophon

Last page. States: generated by Claude, the model, generation date, target vs.
actual read time, whether the target was given in pages (and therefore
approximate), figure count, source count.

### 8.4 Metadata

`dc:creator` = `Claude`. `dc:subject` per topic tag. `dc:description` =
`metadata.summary` (§3.1). Unique identifier = `urn:uuid:` + generated UUID.

---

## 9. Validation

Runs inside `finalize`, before anything is written to `books/` or `catalog/`.

### Hard failures — reject the build

| Code | Condition |
|---|---|
| `E_EMPTY_DOCUMENT` | No sections, or no prose blocks |
| `E_DANGLING_NOTEREF` | A noteref href with no matching evidence id |
| `E_DEAD_SOURCE` | An evidence URL failing a HEAD request |
| `E_FIGURE_FETCH` | A figure URL that could not be fetched, or wrong content type |
| `E_FIGURE_MISSING_FIELD` | Any figure field empty |
| `E_TOO_MANY_FIGURES` | More than 12 figures |
| `E_TOO_MANY_SOURCES` | More than 30 evidence entries |
| `E_UNKNOWN_FIGURE_REF` | A figure block referencing a nonexistent figure id |

A figure that fails to fetch is a hard error, **not** a silent omission.

### Warnings — build succeeds, returned in result

| Code | Condition |
|---|---|
| `W_UNCITED_EVIDENCE` | An evidence entry never referenced in the text |
| `W_LENGTH_DEVIATION` | Actual read time more than 25% from target |
| `W_UNCITED_SECTION` | A section of prose with no citations at all |

### What this does not do

Validation checks **structure, not accuracy**. It cannot detect that a source
fails to support the claim attached to it. The HEAD check catches fabricated
URLs — the most common citation failure — and nothing more. Do not let a
successful build imply more than that.

---

## 10. OPDS catalog

- **Regenerated on every successful `finalize`** and stored as R2 objects. The
  Worker only streams stored objects. **Never list the bucket per request** —
  that is what keeps the request inside the CPU budget.
- Root (`catalog.xml`) is a **navigation feed** offering three sub-catalogs:
  *All*, *Recent*, and *By topic* (which itself lists one entry per tag).
  Flat lists become unusable past a hundred items, and retrofitting facets means
  rewriting the generator.
- Acquisition entries carry
  `rel="http://opds-spec.org/acquisition"` and `type="application/epub+zip"`.
- Serve as `application/atom+xml`. Some KOReader builds reject `text/xml`.
- Entries sorted newest-first.
- No pruning, ever.

---

## 11. Platform constraints

Cloudflare free tier:

| Limit | Value | Relevance |
|---|---|---|
| Worker CPU | 10ms per invocation | `finalize` is the only route at risk |
| Subrequests | 50 per request | 12 figures + 30 HEAD checks = 42, deliberately under |
| Workers requests | 100k/day | Irrelevant at this volume |
| R2 storage | 10 GB | ~200,000 digests |
| R2 Class A ops | 1M/month | Irrelevant |

### Known risk

`finalize` does the only real work: fetching up to 12 images, HEAD-checking up
to 30 URLs, generating XHTML, and zipping. **10ms of CPU is tight.** Network
wait does not count against CPU time, but compression does.

Mitigations, in order:

1. Deflate level 1–2 for text; **store** images and `mimetype` uncompressed.
2. Keep XHTML generation allocation-light — no repeated string concatenation
   over large buffers.
3. If it still exceeds budget, the Workers paid plan is $5/month and raises the
   ceiling to 30 seconds. This is an acceptable outcome, not a design failure.

Measure before optimising. Report actual CPU time in the `finalize` PROGRESS
entry.

---

## 12. Editorial rules — deliberately not here

House style lives in a Skill or project instructions, outside the Worker, so it
can change without a redeploy: essay structure, when to use an interjection,
citation discipline, the single pre-build confirmation of title/angle/scope.

The Worker stays dumb. It receives blocks and publishes them.