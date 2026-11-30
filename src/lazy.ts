// The built URL of each lazy module (tools/vite/lazy-chunks.ts). Imported dynamically here so modules
// naming it still import under Node, where no bundler resolves it.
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
/** The one loader of drawings files, for the badge and the icon backgrounds alike: one retry counter
 * per file, so no caller is handed a `?retry=N` URL another already failed on. */
export const importIcons: (file: string) => Promise<IconFile> = retryingImport((file, query) => importLazy<IconFile>('icons', file, query));
