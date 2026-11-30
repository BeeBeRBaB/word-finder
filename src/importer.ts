// A dynamic import that can be tried again. A page remembers a failed dynamic import for its whole
// life, so a retry of the same URL fails at once, back online or not: each retry names a URL the
// page has not failed on (`?retry=N`, a counter, since each one is poisoned in turn). The service
// worker ignores the query, so every retry reads the one cached copy. Only the module
// itself gets a fresh URL: one it imports that failed stays failed until the next launch.

/** @param load imports `key`'s module with `query` ('' the first time) on its URL. */
export function retryingImport<T>(load: (key: string,query: string) => Promise<T>): (key: string) => Promise<T> {
  const failures: Map<string,number> = new Map();
  return (key) => {
    const n = failures.get(key) ?? 0;
    return load(key, n ? `?retry=${n}` : '').catch((err) => { failures.set(key, Math.max(failures.get(key) ?? 0, n + 1)); throw err; });
  };
}
