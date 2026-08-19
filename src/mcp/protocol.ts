// Minimal JSON-RPC 2.0 types for the pieces of MCP this Worker actually
// implements. See src/mcp/server.ts for what's deliberately not here
// (batching, SSE, sessions).

export interface JsonRpcRequest {
  jsonrpc: "2.0";
  id: string | number;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcNotification {
  jsonrpc: "2.0";
  method: string;
  params?: Record<string, unknown>;
}

export const JsonRpcErrorCode = {
  ParseError: -32700,
  InvalidRequest: -32600,
  MethodNotFound: -32601,
  InvalidParams: -32602,
  InternalError: -32603,
} as const;

/** Thrown by a method handler to produce a JSON-RPC protocol-level error response. */
export class RpcError extends Error {
  constructor(
    public readonly code: number,
    message: string
  ) {
    super(message);
    this.name = "RpcError";
  }
}

/** A parsed message has an `id` (request) or doesn't (notification) — per the JSON-RPC spec. */
export function isNotification(msg: Record<string, unknown>): boolean {
  return !("id" in msg);
}
