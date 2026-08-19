import type { Env } from "../types";
import { JsonRpcErrorCode, RpcError, isNotification } from "./protocol";
import { TOOLS } from "./tools";
import {
  handleBeginDocument,
  handleAddSection,
  handleFinalize,
  handleFindImages,
  handleListDocuments,
  handleDeleteDocument,
} from "./handlers";

// The latest version this server speaks. DESIGN.md/IMPLEMENTATION_PLAN.md
// Step 8 called this the highest-risk step and said to check the current
// spec rather than work from memory — checked against
// modelcontextprotocol.io/specification/2025-06-18 while writing this.
const LATEST_PROTOCOL_VERSION = "2025-06-18";
const SUPPORTED_PROTOCOL_VERSIONS = new Set([
  "2025-06-18",
  "2025-03-26",
  "2024-11-05",
]);

const SERVER_INFO = { name: "kindle-digest", version: "0.1.0" };

export interface McpHttpResult {
  status: number;
  body?: string;
}

/**
 * Handles one HTTP POST body as Streamable HTTP transport (MCP spec
 * "Streamable HTTP"). Deliberately does not implement:
 *  - GET/SSE server-initiated streams — nothing this server does needs to
 *    push to the client unprompted, and the route layer in src/index.ts
 *    already 404s any non-POST request to `/mcp/<secret>` for capability-URL
 *    auth reasons (see DESIGN.md §6), which doubles as "no GET support".
 *  - Session management (`Mcp-Session-Id`) — every tool call is
 *    self-contained (`doc_id` carries all the state that matters), so there's
 *    nothing to scope to a session.
 *  - JSON-RPC batching — removed in the current spec version; each POST is
 *    one message.
 * Every response is a single JSON object (`Content-Type: application/json`),
 * never an SSE stream — the spec requires clients to support both, and our
 * tool calls are fast enough not to need streaming.
 */
export async function handleMcpMessage(
  rawBody: string,
  env: Env,
  origin: string
): Promise<McpHttpResult> {
  let msg: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(rawBody);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      throw new Error("not a JSON object");
    }
    msg = parsed as Record<string, unknown>;
  } catch {
    return jsonRpcErrorResult(null, JsonRpcErrorCode.ParseError, "Invalid JSON-RPC message");
  }

  if (msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
    const id = typeof msg.id === "string" || typeof msg.id === "number" ? msg.id : null;
    return jsonRpcErrorResult(id, JsonRpcErrorCode.InvalidRequest, "Invalid JSON-RPC request");
  }

  if (isNotification(msg)) {
    // Nothing here is stateful enough to need to act on e.g.
    // notifications/initialized or notifications/cancelled.
    return { status: 202 };
  }

  const id = msg.id as string | number;
  const method = msg.method;
  const params = (msg.params ?? {}) as Record<string, unknown>;

  try {
    const result = await dispatch(method, params, env, origin);
    return { status: 200, body: JSON.stringify({ jsonrpc: "2.0", id, result }) };
  } catch (err) {
    if (err instanceof RpcError) {
      return jsonRpcErrorResult(id, err.code, err.message);
    }
    throw err;
  }
}

function jsonRpcErrorResult(
  id: string | number | null,
  code: number,
  message: string
): McpHttpResult {
  return {
    status: 200,
    body: JSON.stringify({ jsonrpc: "2.0", id, error: { code, message } }),
  };
}

async function dispatch(
  method: string,
  params: Record<string, unknown>,
  env: Env,
  origin: string
): Promise<unknown> {
  switch (method) {
    case "initialize": {
      const requested = params.protocolVersion;
      const protocolVersion =
        typeof requested === "string" && SUPPORTED_PROTOCOL_VERSIONS.has(requested)
          ? requested
          : LATEST_PROTOCOL_VERSION;
      return {
        protocolVersion,
        capabilities: { tools: {} },
        serverInfo: SERVER_INFO,
      };
    }

    case "ping":
      return {};

    case "tools/list":
      return { tools: TOOLS };

    case "tools/call": {
      const name = params.name;
      const args = params.arguments ?? {};
      switch (name) {
        case "find_images":
          return handleFindImages(env, args);
        case "begin_document":
          return handleBeginDocument(env, args);
        case "add_section":
          return handleAddSection(env, args);
        case "finalize":
          return handleFinalize(env, args, origin);
        case "list_documents":
          return handleListDocuments(env, args);
        case "delete_document":
          return handleDeleteDocument(env, args);
        default:
          throw new RpcError(JsonRpcErrorCode.InvalidParams, `Unknown tool: ${String(name)}`);
      }
    }

    default:
      throw new RpcError(JsonRpcErrorCode.MethodNotFound, `Unknown method: ${method}`);
  }
}
