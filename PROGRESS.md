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
