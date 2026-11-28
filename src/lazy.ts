// The built URL of each lazily loaded module (tools/vite/lazy-chunks.ts). The map is imported on
// first use, so the modules naming it still import under Node, where no bundler resolves it.
type Group = 'backgrounds' | 'icons' | 'subjects';

let urls: Promise<Record<Group, Record<string, string>>> | undefined;

/** Imports `name` from `group`, with `query` on its URL (importer.ts says why). */
export async function importLazy<T>(group: Group, name: string, query: string): Promise<T> {
  urls ??= import('virtual:lazy-chunks').then((m) => m.default, (err) => { urls = undefined; throw err; });
  const url = (await urls)[group][name];
  if (!url) throw new Error(`No ${group} module named ${name}`);
  return import(/* @vite-ignore */ url + query) as Promise<T>;
}
