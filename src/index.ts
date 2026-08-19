import type { Env } from "./types";
import { constantTimeEqual } from "./auth";

/**
 * A wrong path secret must be indistinguishable from a nonexistent path —
 * always 404, never 401/403/405. Otherwise a probe can learn "secret is
 * right, method/route is wrong" one bit at a time. See DESIGN.md §6.
 */
function notFound(): Response {
  return new Response("Not found", { status: 404 });
}

async function handleHealth(env: Env): Promise<Response> {
  try {
    // head() on a near-certainly-absent key: succeeds with null rather than
    // throwing, so this confirms the binding resolves without depending on
    // any object actually existing in the bucket.
    await env.DIGESTS.head("__healthcheck__");
    return Response.json({ ok: true, r2: "ok" });
  } catch {
    return Response.json({ ok: false, r2: "error" }, { status: 500 });
  }
}

async function handleMcp(_request: Request, _env: Env): Promise<Response> {
  // Transport and tools land in Step 8. This step only proves that auth
  // and dispatch reach here.
  return Response.json({ ok: true, stub: "mcp" });
}

async function handleOpds(_subpath: string, _env: Env): Promise<Response> {
  // Catalog generation lands in Step 7. This step only proves that auth
  // and dispatch reach here.
  return Response.json({ ok: true, stub: "opds" });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    if (request.method === "GET" && pathname === "/health") {
      return handleHealth(env);
    }

    const mcpMatch = pathname.match(/^\/mcp\/([^/]+)$/);
    if (mcpMatch) {
      const secret = mcpMatch[1] as string;
      if (!constantTimeEqual(secret, env.MCP_PATH_SECRET)) return notFound();
      if (request.method !== "POST") return notFound();
      return handleMcp(request, env);
    }

    const opdsMatch = pathname.match(/^\/opds\/([^/]+)(\/.*)?$/);
    if (opdsMatch) {
      const secret = opdsMatch[1] as string;
      if (!constantTimeEqual(secret, env.OPDS_PATH_SECRET)) return notFound();
      if (request.method !== "GET") return notFound();
      return handleOpds(opdsMatch[2] ?? "/", env);
    }

    return notFound();
  },
} satisfies ExportedHandler<Env>;
