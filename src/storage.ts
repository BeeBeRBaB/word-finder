// Persistence over an injected store (default localStorage). Never throws into the game: a
// disabled, full or throwing store just means no persistence.

const KEY = 'wordfinder-save-v1';

export const isRecord = (o: unknown): o is Record<string,unknown> => !!o && typeof o === 'object' && !Array.isArray(o);

import type { Placement } from './puzzle.js';
export type FoundWord = {word:string,x0:number,y0:number,x1:number,y1:number,revealed?:boolean};
/** `cells`/`placements` are the board as dealt (optional: older saves regenerate from the seed);
 * `bg`/`style` its Random picks. */
export type SaveData = {seed:number, subjectId:string, size:number, count:number, found:FoundWord[],
           cells?:string, placements?:Placement[], bg?:string, style?:string};

/** Whether a save's board can be put back as-is: a letter in every square and every placement
 * spelling its word inside the grid. */
function boardHolds({ size, count, cells, placements }: SaveData): boolean {
  if (typeof cells !== 'string' || cells.length !== size * size || !/^[A-Z]+$/.test(cells)) return false;
  if (!Array.isArray(placements) || placements.length !== count) return false;
  return placements.every((p) => {
    if (typeof p?.word !== 'string' || !p.word) return false;
    const { x0, y0, dx, dy } = p;
    if (![x0, y0, dx, dy].every(Number.isInteger) || Math.abs(dx) > 1 || Math.abs(dy) > 1 || !(dx || dy)) return false;
    for (let j = 0; j < p.word.length; j++) {
      const x = x0 + dx * j, y = y0 + dy * j;
      if (x < 0 || y < 0 || x >= size || y >= size || cells[y * size + x] !== p.word[j]) return false;
    }
    return true;
  });
}

/** The real `localStorage`, or `null`. Reading the property itself throws on Safari with "Block All
 * Cookies" and in some private modes, so the access is guarded too. */
function defaultStore(): Storage|null {
  try { return globalThis.localStorage; } catch { return null; }
}

/** `store`'s calls, each guarded, so a missing, full or throwing store reads as empty. Every module
 * using localStorage goes through here; undefined means the real one. */
export function safeStore(store: { getItem(k: string): string|null; setItem(k: string,v: string): void; removeItem?(k: string): void; }|null = defaultStore()) {
  return {
    get(key: string): string|null { try { return store ? store.getItem(key) : null; } catch { return null; } },
    set(key: string, value: string): void { try { store?.setItem(key, value); } catch { /* not remembered */ } },
    remove(key: string): void { try { store?.removeItem?.(key); } catch { /* nothing to forget */ } },
  };
}

export function makeStorage(store?: Pick<Storage,'getItem'|'setItem'>|null) {
  const kv = safeStore(store);
  return {
    save(data: SaveData): void { kv.set(KEY, JSON.stringify(data)); },
    /** All or nothing: a save lacking `size` or `count` cannot be rebuilt, so it is not a save. */
    load(): SaveData|null {
      const s = kv.get(KEY);
      if (!s) return null;
      try {
        const d = (JSON.parse(s) as SaveData);
        if (typeof d?.seed !== 'number') return null;
        if (typeof d.subjectId !== 'string') return null;
        if (typeof d.size !== 'number' || typeof d.count !== 'number') return null;
        if (!Array.isArray(d.found)) return null;
        d.found = d.found.filter((f) => typeof f?.word === 'string');
        // Unlike the fields above, a bad board costs only itself: restore falls back to
        // the seed, as it did before boards were saved.
        if (!boardHolds(d)) { delete d.cells; delete d.placements; }
        return d;
      } catch { return null; }
    },
  };
}

const BADGES_KEY = 'wordfinder-badges-v1';
/** Hero icon markup only (shapes, groups, paint). The origin is shared with other Pages sites and this
 * is painted via innerHTML, so on* attributes, hrefs and script/style/use/image elements are rejected. */
const ICON_TAG = /^(?:g|path|circle|ellipse|rect)$/;
const ICON_ATTR = /^(?:d|fill|fill-rule|clip-rule|transform|opacity|cx|cy|r|rx|ry|x|y|width|height|stroke|stroke-width|stroke-linecap|stroke-linejoin)$/;
/** @returns whether `markup` is only allowlisted tags with allowlisted attributes whose values are
 * numbers, path data, colours or transforms: no text, entities, comments or url() between them. */
export function isIconMarkup(markup: string): boolean {
  if (markup.length > 64_000) return false;
  const token = /\s*<(\/?)([a-z]+)((?:\s+[a-z-]+="[-\w#.,\s()%]*")*)\s*(\/?)>/gy;
  let at = 0;
  for (let m; (m = token.exec(markup)); at = token.lastIndex) {
    if (!ICON_TAG.test(m[2]) || (m[1] && (m[3] || m[4]))) return false;
    for (const [, name, value] of m[3].matchAll(/([a-z-]+)="([^"]*)"/g))
      if (!ICON_ATTR.test(name) || /url|expression|script/i.test(value)) return false;
  }
  return /^\s*$/.test(markup.slice(at));
}
/** Badge markup of the last `max` subjects shown, most recent first, so the badge paints with the card
 * before the category's drawings chunk loads. Anything unreadable or not isIconMarkup reads as nothing. */
export function makeBadgeMemory(store?: Pick<Storage,'getItem'|'setItem'>|null, max: number = 32) {
  const kv = safeStore(store);
  const read = (): [string,string][] => {
    try {
      const v: unknown = JSON.parse(kv.get(BADGES_KEY) ?? '[]');
      return Array.isArray(v) ? v.filter((e): e is [string,string] => Array.isArray(e) && typeof e[0] === 'string' && typeof e[1] === 'string' && isIconMarkup(e[1])) : [];
    } catch { return []; }
  };
  return {
    get(subject: string): string|null { return read().find(([s]) => s === subject)?.[1] ?? null; },
    put(subject: string, markup: string): void {
      kv.set(BADGES_KEY, JSON.stringify([[subject, markup], ...read().filter(([s]) => s !== subject)].slice(0, max)));
    },
  };
}
