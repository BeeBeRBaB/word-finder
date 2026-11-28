// The built URL of each lazily loaded module (tools/vite/lazy-chunks.ts). main.ts imports the map
// statically, so it is in the entry chunk; here the import is dynamic, so the modules naming it
// still import under Node, where no bundler resolves it.
export type LazyGroup = 'backgrounds' | 'icons' | 'subjects';

/** Imports `name` from `group`, with `query` on its URL (importer.ts says why). */
export async function importLazy<T>(group: LazyGroup, name: string, query: string): Promise<T> {
  const url = (await import('virtual:lazy-chunks')).default[group][name];
  if (!url) throw new Error(`No ${group} module named ${name}`);
  return import(/* @vite-ignore */ url + query) as Promise<T>;
}
