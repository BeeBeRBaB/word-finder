// The built URL of each lazily loaded module (tools/vite/lazy-chunks.ts). The map is a dynamic
// import, so the modules naming it still import under Node, where no bundler resolves it.
export type LazyGroup = 'backgrounds' | 'icons' | 'subjects';

let urls: Promise<Record<LazyGroup, Record<string, string>>> | undefined;
const loadUrls = () => (urls ??= import('virtual:lazy-chunks').then((m) => m.default, (err) => { urls = undefined; throw err; }));
// Asked for with the page, so the first word pool waits on one request rather than two in a row.
if (typeof window !== 'undefined') loadUrls().catch(() => {});

/** Imports `name` from `group`, with `query` on its URL (importer.ts says why). */
export async function importLazy<T>(group: LazyGroup, name: string, query: string): Promise<T> {
  const url = (await loadUrls())[group][name];
  if (!url) throw new Error(`No ${group} module named ${name}`);
  return import(/* @vite-ignore */ url + query) as Promise<T>;
}
