// Minimal in-memory stand-in for R2Bucket, implementing only what the
// project actually calls (put/get/head). Good enough to test store/OPDS
// logic without spinning up Miniflare; real R2 semantics for the subset
// used here (put-then-get by key) are simple enough not to diverge.
//
// Stores bytes, not strings, so it round-trips both JSON drafts (Step 3)
// and binary EPUBs (Step 7's `books/<slug>.epub`) the same way real R2 does.

type PutValue = string | ArrayBuffer | ArrayBufferView;

function toBytes(value: PutValue): Uint8Array {
  if (typeof value === "string") return new TextEncoder().encode(value);
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
}

export function createTestR2Bucket(): R2Bucket {
  const objects = new Map<string, Uint8Array>();

  const bucket: Partial<R2Bucket> = {
    async put(key: string, value: PutValue) {
      objects.set(key, toBytes(value));
      return null as unknown as R2Object;
    },
    async get(key: string) {
      const bytes = objects.get(key);
      if (bytes === undefined) return null;
      return {
        body: new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(bytes);
            controller.close();
          },
        }),
        async json<T>() {
          return JSON.parse(new TextDecoder().decode(bytes)) as T;
        },
        async text() {
          return new TextDecoder().decode(bytes);
        },
        async arrayBuffer() {
          return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
        },
      } as unknown as R2ObjectBody;
    },
    async head(key: string) {
      return objects.has(key) ? ({} as R2Object) : null;
    },
    async delete(key: string | string[]) {
      for (const k of Array.isArray(key) ? key : [key]) objects.delete(k);
    },
  };

  return bucket as R2Bucket;
}
