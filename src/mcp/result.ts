export interface ToolTextContent {
  type: "text";
  text: string;
}

export interface CallToolResult {
  content: ToolTextContent[];
  isError?: boolean;
  structuredContent?: Record<string, unknown>;
}

export function okResult(structured: Record<string, unknown>): CallToolResult {
  return {
    content: [{ type: "text", text: JSON.stringify(structured, null, 2) }],
    structuredContent: structured,
  };
}

/**
 * DESIGN.md §7: errors must be actionable in one read, since the calling
 * Claude has to fix and retry without a conversation. A tool execution
 * error (`isError: true`) rather than a JSON-RPC protocol error — the
 * request itself was well-formed, the *document* is what's wrong.
 */
export function errorResult(err: unknown): CallToolResult {
  const message = err instanceof Error ? err.message : String(err);
  return { content: [{ type: "text", text: message }], isError: true };
}
