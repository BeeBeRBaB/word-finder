// A retryable dynamic import. A page remembers a failed import URL for life, so each retry uses a fresh
// `?retry=N` (the worker ignores the query). Only the module itself gets one; a failed dependency stays failed.

/** @param load imports `key`'s module with `query` ('' the first time) on its URL. */
export function retryingImport<T>(load: (key: string,query: string) => Promise<T>): (key: string) => Promise<T> {
  const failures: Map<string,number> = new Map();
  return (key) => {
    const n = failures.get(key) ?? 0;
    return load(key, n ? `?retry=${n}` : '').catch((err) => { failures.set(key, Math.max(failures.get(key) ?? 0, n + 1)); throw err; });
  };
}
