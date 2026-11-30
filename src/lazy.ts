// The built URL of each lazily loaded module (tools/vite/lazy-chunks.ts). main.ts imports the map
// statically, so it is in the entry chunk; here the import is dynamic, so the modules naming it
// still import under Node, where no bundler resolves it.
import { retryingImport } from './importer.js';

export type LazyGroup = 'backgrounds' | 'icons' | 'subjects';

/** Imports `name` from `group`, with `query` on its URL (importer.ts says why). */
export async function importLazy<T>(group: LazyGroup, name: string, query: string): Promise<T> {
  const url = (await import('virtual:lazy-chunks')).default[group][name];
  if (!url) throw new Error(`No ${group} module named ${name}`);
  return import(/* @vite-ignore */ url + query) as Promise<T>;
}

/** A category's icon drawings file (icons/flat/<category>.ts). */
export type IconFile = { ICONS: Readonly<Record<string,string>>; HEROES: Readonly<Record<string,string>>; };
/** The one loader of drawings files, for the title card's badge and the icon backgrounds alike. Each
 * retry must name a `?retry=N` URL no caller has failed on yet (importer.ts), and two counters for
 * one file handed the second caller a URL the first had already poisoned offline: back online the
 * badge drew and the background never did. */
export const importIcons: (file: string) => Promise<IconFile> = retryingImport((file, query) => importLazy<IconFile>('icons', file, query));
