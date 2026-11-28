// Resolves a category or subject id to its words. The only place that knows pools are
// fetched rather than read, and where a network failure becomes actionable.

import { findCategory, categoryOf, subjectName } from './catalog.js';
import { retryingImport } from './importer.js';
import { importLazy } from './lazy.js';

export type CategoryData = {id:string, name:string, subjectIds:string[], words:Record<string,string>};
export type Subject = {id:string, name:string, category:string, categoryName:string, words:string[]};

/** Typed so the header can say "Offline" for a fetch failure and "Unavailable" for an
 * id that is not in the catalog — otherwise both are one rejected promise. */
export class SubjectLoadError extends Error {
  readonly reason: 'unknown'|'unavailable';
  readonly id: string;
  constructor(reason: 'unknown'|'unavailable', id: string) {
    super(`${reason} subject: ${id}`);
    this.name = 'SubjectLoadError';
    this.reason = reason;
    this.id = id;
  }
}

/** The real import, tried again under a new URL after a failure (importer.ts says why). */
const realImport = (): (category: string) => Promise<{ WORDS: Record<string,string>; }> => retryingImport((category, query) => importLazy('subjects', category, query));

/**
 * The importer is injected so a unit test can fail one without a network, and so the
 * memoisation can be observed. The default is the real dynamic import of the category's chunk. */
export function makeSubjectLoader(importFn?: (category: string) => Promise<{ WORDS: Record<string,string>; }>): { loadCategory: (id: string) => Promise<CategoryData>; loadSubject: (id: string) => Promise<Subject>; } {
  const load = importFn ?? realImport();
  const cache: Map<string,Record<string,string>> = new Map();

  /** One import per category, memoised. Failures are not cached, so a player who was
   * offline can retry. */
  async function fetchWords(category: string, idForError: string): Promise<Record<string,string>> {
    const cached = cache.get(category);
    if (cached) return cached;
    const words = await load(category).then(
      (m) => m.WORDS,
      () => { throw new SubjectLoadError('unavailable', idForError); },
    );
    cache.set(category, words);
    return words;
  }

  async function loadCategory(id: string): Promise<CategoryData> {
    const meta = findCategory(id);
    if (!meta) throw new SubjectLoadError('unknown', id);
    const words = await fetchWords(meta.id, id);
    return { id: meta.id, name: meta.name, subjectIds: Object.keys(words), words };
  }

  async function loadSubject(id: string): Promise<Subject> {
    const meta = findCategory(categoryOf(id));
    if (!meta) throw new SubjectLoadError('unknown', id);
    const words = await fetchWords(meta.id, id);
    const raw = words[id];
    // The module not having this key is a content bug that content.test.ts catches
    // before it ships; treat it as unknown rather than crashing the boot.
    if (!raw) throw new SubjectLoadError('unknown', id);
    return { id, name: subjectName(id), category: meta.id, categoryName: meta.name, words: raw.split(',') };
  }

  return { loadCategory, loadSubject };
}

export const { loadCategory, loadSubject } = makeSubjectLoader();
