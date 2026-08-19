import { describe, it, expect, vi, afterEach } from "vitest";
import { handleMcpMessage } from "./server";
import { createTestR2Bucket } from "../store/testR2";
import type { Env } from "../types";

afterEach(() => {
  vi.unstubAllGlobals();
});

function testEnv(): Env {
  return {
    DIGESTS: createTestR2Bucket(),
    MCP_PATH_SECRET: "test",
    OPDS_PATH_SECRET: "opds-secret",
  };
}

function rpc(method: string, params?: unknown, id: string | number = 1) {
  return JSON.stringify({ jsonrpc: "2.0", id, method, params });
}

function jpegResponse(): Response {
  return new Response(new Uint8Array([1, 2, 3]), {
    status: 200,
    headers: { "content-type": "image/jpeg" },
  });
}

const ORIGIN = "https://digests.example.workers.dev";

describe("handleMcpMessage — protocol basics", () => {
  it("initialize negotiates the requested protocol version when supported", async () => {
    const { status, body } = await handleMcpMessage(
      rpc("initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: {} }),
      testEnv(),
      ORIGIN
    );
    expect(status).toBe(200);
    const parsed = JSON.parse(body!);
    expect(parsed.result.protocolVersion).toBe("2025-03-26");
    expect(parsed.result.capabilities).toEqual({ tools: {} });
    expect(parsed.result.serverInfo.name).toBeTruthy();
  });

  it("initialize falls back to the latest supported version for an unknown one", async () => {
    const { body } = await handleMcpMessage(
      rpc("initialize", { protocolVersion: "1999-01-01" }),
      testEnv(),
      ORIGIN
    );
    expect(JSON.parse(body!).result.protocolVersion).toBe("2025-06-18");
  });

  it("a notification (no id) gets 202 with no body, not a JSON-RPC response", async () => {
    const result = await handleMcpMessage(
      JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
      testEnv(),
      ORIGIN
    );
    expect(result.status).toBe(202);
    expect(result.body).toBeUndefined();
  });

  it("tools/list exposes exactly the three DESIGN.md §7 tools", async () => {
    const { body } = await handleMcpMessage(rpc("tools/list"), testEnv(), ORIGIN);
    const tools = JSON.parse(body!).result.tools;
    expect(tools.map((t: { name: string }) => t.name)).toEqual([
      "begin_document",
      "add_section",
      "finalize",
    ]);
    for (const tool of tools) {
      expect(tool.inputSchema).toBeTruthy();
    }
  });

  it("an unknown method is a JSON-RPC MethodNotFound error", async () => {
    const { body } = await handleMcpMessage(rpc("not/a/method"), testEnv(), ORIGIN);
    const parsed = JSON.parse(body!);
    expect(parsed.error.code).toBe(-32601);
  });

  it("invalid JSON is a JSON-RPC ParseError", async () => {
    const { body } = await handleMcpMessage("{not json", testEnv(), ORIGIN);
    const parsed = JSON.parse(body!);
    expect(parsed.error.code).toBe(-32700);
    expect(parsed.id).toBeNull();
  });

  it("tools/call with an unknown tool name is InvalidParams", async () => {
    const { body } = await handleMcpMessage(
      rpc("tools/call", { name: "nonexistent_tool", arguments: {} }),
      testEnv(),
      ORIGIN
    );
    const parsed = JSON.parse(body!);
    expect(parsed.error.code).toBe(-32602);
  });
});

describe("handleMcpMessage — tool bodies", () => {
  it("begin_document returns a doc_id, and reports a validation error in one read", async () => {
    const env = testEnv();
    const ok = await handleMcpMessage(
      rpc("tools/call", {
        name: "begin_document",
        arguments: { title: "T", summary: "S", topic_tags: ["x"] },
      }),
      env,
      ORIGIN
    );
    const okResult = JSON.parse(ok.body!).result;
    expect(okResult.isError).toBeFalsy();
    expect(okResult.structuredContent.doc_id).toBeTruthy();

    const bad = await handleMcpMessage(
      rpc("tools/call", { name: "begin_document", arguments: { title: "", summary: "S", topic_tags: ["x"] } }),
      env,
      ORIGIN
    );
    const badResult = JSON.parse(bad.body!).result;
    expect(badResult.isError).toBe(true);
    expect(badResult.content[0].text).toMatch(/title/i);
  });

  it("finalize on an unknown doc_id is a readable tool error, not a protocol error", async () => {
    const { body } = await handleMcpMessage(
      rpc("tools/call", { name: "finalize", arguments: { doc_id: "ghost" } }),
      testEnv(),
      ORIGIN
    );
    const parsed = JSON.parse(body!);
    expect(parsed.error).toBeUndefined(); // not a JSON-RPC protocol error
    expect(parsed.result.isError).toBe(true);
    expect(parsed.result.content[0].text).toMatch(/ghost/);
  });

  it("finalize rejects a structurally invalid draft with every issue in one message", async () => {
    const env = testEnv();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jpegResponse()));

    const begin = JSON.parse(
      (
        await handleMcpMessage(
          rpc("tools/call", {
            name: "begin_document",
            arguments: { title: "Empty", summary: "S", topic_tags: ["x"] },
          }),
          env,
          ORIGIN
        )
      ).body!
    );
    const doc_id = begin.result.structuredContent.doc_id;

    // No sections added at all -> E_EMPTY_DOCUMENT.
    const { body } = await handleMcpMessage(
      rpc("tools/call", { name: "finalize", arguments: { doc_id } }),
      env,
      ORIGIN
    );
    const parsed = JSON.parse(body!);
    expect(parsed.result.isError).toBe(true);
    expect(parsed.result.content[0].text).toContain("E_EMPTY_DOCUMENT");
  });

  it("publishes a trivial document end to end: begin -> add_section -> finalize", async () => {
    const env = testEnv();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jpegResponse()));

    const begin = JSON.parse(
      (
        await handleMcpMessage(
          rpc("tools/call", {
            name: "begin_document",
            arguments: {
              title: "A Trivial Digest",
              summary: "A minimal end-to-end fixture.",
              topic_tags: ["test"],
              target_minutes: 3,
            },
          }),
          env,
          ORIGIN
        )
      ).body!
    );
    const doc_id = begin.result.structuredContent.doc_id;

    const addSectionResult = JSON.parse(
      (
        await handleMcpMessage(
          rpc("tools/call", {
            name: "add_section",
            arguments: {
              doc_id,
              section_key: "intro",
              heading: "Intro",
              blocks: [
                {
                  type: "prose",
                  xhtml:
                    '<p>' +
                    Array.from({ length: 400 }, () => "word").join(" ") +
                    '<a epub:type="noteref" role="doc-noteref" href="#e1"><sup>*</sup></a>.</p>',
                },
              ],
              figures: [],
              evidence: [
                {
                  id: "e1",
                  url: "https://example.com/e1",
                  title: "A Source",
                  retrieved_at: "2026-08-01T00:00:00Z",
                  supports: "Background.",
                },
              ],
            },
          }),
          env,
          ORIGIN
        )
      ).body!
    );
    expect(addSectionResult.result.isError).toBeFalsy();

    const finalize = JSON.parse(
      (
        await handleMcpMessage(
          rpc("tools/call", { name: "finalize", arguments: { doc_id } }),
          env,
          ORIGIN
        )
      ).body!
    );

    expect(finalize.result.isError).toBeFalsy();
    const result = finalize.result.structuredContent;
    expect(result.slug).toContain("a-trivial-digest");
    expect(result.url).toBe(`${ORIGIN}/opds/opds-secret/books/${result.slug}.epub`);
    expect(result.words).toBeGreaterThan(0);
    expect(Array.isArray(result.warnings)).toBe(true);

    // The EPUB and catalog were actually written to R2.
    const epubObj = await env.DIGESTS.get(`books/${result.slug}.epub`);
    expect(epubObj).not.toBeNull();
    const catalogObj = await env.DIGESTS.get("catalog/all.xml");
    const catalog = await catalogObj!.text();
    expect(catalog).toContain(`${result.slug}.epub`);
  });
});
