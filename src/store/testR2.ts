// Minimal in-memory stand-in for R2Bucket, implementing only what
// src/store/drafts.ts actually calls (put/get). Good enough to test the
// store logic without spinning up Miniflare; real R2 semantics for the
// subset used here (put-then-get by key) are simple enough not to diverge.

export function createTestR2Bucket(): R2Bucket {
  const objects = new Map<string, string>();

  const bucket: Partial<R2Bucket> = {
    async put(key: string, value: string) {
      objects.set(key, value);
      return null as unknown as R2Object;
    },
    async get(key: string) {
      const value = objects.get(key);
      if (value === undefined) return null;
      return {
        async json<T>() {
          return JSON.parse(value) as T;
        },
        async text() {
          return value;
        },
      } as unknown as R2ObjectBody;
    },
    async head(key: string) {
      return objects.has(key) ? ({} as R2Object) : null;
    },
  };

  return bucket as R2Bucket;
}
