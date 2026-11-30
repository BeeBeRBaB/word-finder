// Puzzle generation and hit-detection. Pure: given the same rng and inputs this
// module produces the same puzzle anywhere, with no DOM in sight.

import type { Rng } from './rng.js';
export type Placement = {word:string, x0:number, y0:number, dx:number, dy:number};
export type Puzzle = {name:string, cells:string[], words:string[], placements:Placement[]};
export type Selection = {x0:number, y0:number, x1:number, y1:number};

const DIRS = [[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,-1],[1,-1],[-1,1]];
// Every direction, by index into DIRS. Difficulty is carried by word length (layout.ts
// MIXES), never by direction: every board uses all eight.
const ALL_DIRS = DIRS.map((_, i) => i);
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
// Fresh layouts tried as-is, then allowing swaps, before any rule may relax. Real subjects
// never needed more than 7 of the first; only synthetic pools built to defeat it reach the end.
const BOARD_TRIES = 25, SWAP_TRIES = 100;
/** Which of the four lines a direction runs along: a word and its reverse share one. */
const axisOf = (d: number): number => d >> 1;

/** Where a word goes: least-used directions first (ties random), any fitting position equally likely
 * except beside a parallel word on its line (`halo[axis]`). Dropped only when nothing fits at all. */
function choosePlacement(g: (string|null)[][], w: string, size: number, used: number[], rng: Rng, halo: Uint8Array[]): { x0: number; y0: number; d: number; }|null {
  return placeIn(g, w, size, used, rng, halo, true) ?? placeIn(g, w, size, used, rng, halo, false);
}

/** Lay every word. 'strict' fails (null) when a word has no legal spot; 'swap' first trades it for a same-length
 * spare; 'relaxed' lets it touch parallels. Levels need these unchanged (tests/unit/puzzle.test.ts). */
export type Laid = {g:(string|null)[][], placements:Placement[]};
/** @param words swapped in place @param spare likewise */
function lay(words: string[], spare: string[], size: number, rng: Rng, mode: 'strict'|'swap'|'relaxed', name: string): Laid|null {
  const strict = mode !== 'relaxed';
  const g: (string|null)[][] = Array.from({ length: size }, () => new Array(size).fill(null));
  const placements: Placement[] = [];
  let swaps = 0;
  // Words placed so far in each of the eight directions, and per line (axis) the cells
  // within one step of a word on it, which another word on that line may not enter.
  const used = DIRS.map(() => 0);
  const halo = [0, 1, 2, 3].map(() => new Uint8Array(size * size));
  // The even share per direction, the same rule at every board size: 1 for 8 words, 2 for 12.
  const share = Math.ceil(words.length / DIRS.length);
  for (let i = 0; i < words.length; i++) {
    for (;;) {
      const w = words[i];
      const spot = strict
        ? placeIn(g, w, size, used, rng, halo, true, share, words.length - i - 1)
        : choosePlacement(g, w, size, used, rng, halo);
      if (spot) {
        const [dx, dy] = DIRS[spot.d], ring = halo[axisOf(spot.d)];
        for (let j = 0; j < w.length; j++) {
          const x = spot.x0 + dx * j, y = spot.y0 + dy * j;
          g[y][x] = w[j];
          for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
            if (x + ox >= 0 && x + ox < size && y + oy >= 0 && y + oy < size) ring[(y + oy) * size + x + ox] = 1;
          }
        }
        placements.push({ word: w, x0: spot.x0, y0: spot.y0, dx, dy });
        used[spot.d]++;
        break;
      }
      if (mode === 'strict') return null;
      const alt = spare.findIndex(s => s.length === w.length);
      if (alt === -1 || ++swaps > (mode === 'swap' ? MAX_SWAPS / 2 : MAX_SWAPS)) {
        if (mode === 'swap') return null;
        throw new Error(`could not place ${w} in a ${size}x${size} grid for "${name}"`);
      }
      words[i] = spare.splice(alt, 1)[0];
    }
  }
  return { g, placements };
}

/** @param share strict only: no direction past this many words @param left strict only: words still
 * to place; a used direction is allowed only while enough remain to reach every unused one. */
function placeIn(g: (string|null)[][], w: string, size: number, used: number[], rng: Rng, halo: Uint8Array[], apart: boolean, share: number = Infinity, left: number = Infinity): { x0: number; y0: number; d: number; }|null {
  const unused = ALL_DIRS.filter(d => used[d] === 0).length;
  // Stable sort after a shuffle: ties keep their shuffled order.
  const order = rng.shuffle(ALL_DIRS).sort((a, b) => used[a] - used[b]);
  const span = w.length - 1;
  for (const d of order) {
    if (used[d] >= share || (used[d] > 0 && left < unused)) continue;
    const [dx, dy] = DIRS[d];
    const near = halo[axisOf(d)];
    const xmin = dx < 0 ? span : 0, xmax = dx > 0 ? size - 1 - span : size - 1;
    const ymin = dy < 0 ? span : 0, ymax = dy > 0 ? size - 1 - span : size - 1;
    const fits: { x0: number; y0: number; }[] = [];
    for (let y0 = ymin; y0 <= ymax; y0++) for (let x0 = xmin; x0 <= xmax; x0++) {
      let ok = true;
      for (let j = 0; j < w.length && ok; j++) {
        const x = x0 + dx * j, y = y0 + dy * j, c = g[y][x];
        if ((c && c !== w[j]) || (apart && near[y * size + x])) ok = false;
      }
      if (ok) fits.push({ x0, y0 });
    }
    if (!fits.length) continue;
    const pick = fits[rng.int(fits.length)];
    return { x0: pick.x0, y0: pick.y0, d };
  }
  return null;
}


export function cap(s: string): string { return s.charAt(0) + s.slice(1).toLowerCase(); }

export type Bucket = {min:number, max:number, take:number};

/** How far a length sits outside a bucket's range; 0 when inside it. */
function distanceTo(len: number, b: Bucket): number {
  if (len < b.min) return b.min - len;
  if (len > b.max) return len - b.max;
  return 0;
}

/** Move words not seen this cycle to the front, keeping shuffled order within each half. Ordering, not
 * filtering, so a small bag is topped up from seen words. `undefined` returns the list untouched. */
function prefer<T extends string>(shuffled: T[], undrawn: Set<string>|undefined): T[] {
  if (!undrawn) return shuffled;
  return [...shuffled.filter(w => undrawn.has(w)), ...shuffled.filter(w => !undrawn.has(w))];
}

/** Draw `count` words across the length buckets in `mix`, backfilling a short bucket nearest-length-first.
 * `undrawn` only orders each bucket; omitting it reproduces the draw exactly (pinned `?seed=`). */
export function pickWords(pool: string[], rng: import('./rng.js').Rng, { count, mix, undrawn }: { count: number; mix: Bucket[]; undrawn?: Set<string>; }): string[] {
  const lo = Math.min(...mix.map(b => b.min)), hi = Math.max(...mix.map(b => b.max));
  const eligible = pool.filter(w => w.length >= lo && w.length <= hi);
  if (eligible.length < count) {
    throw new Error(`pool has ${eligible.length} eligible words, need ${count}`);
  }
  const used: Set<string> = new Set();
  const out: string[] = [];
  const unfilled: Bucket[] = [];
  for (const b of mix) {
    const cands = prefer(rng.shuffle(eligible.filter(w => !used.has(w) && distanceTo(w.length, b) === 0)), undrawn);
    for (const w of cands.slice(0, b.take)) { used.add(w); out.push(w); }
    if (cands.length < b.take) unfilled.push(b);
  }
  if (out.length < count) {
    // Nearest length first; shuffled before a stable sort so ties stay random behind the bag's order.
    const rest = prefer(rng.shuffle(eligible.filter(w => !used.has(w))), undrawn)
      .sort((a, b2) =>
        Math.min(...unfilled.map(u => distanceTo(a.length, u))) -
        Math.min(...unfilled.map(u => distanceTo(b2.length, u))));
    for (const w of rest.slice(0, count - out.length)) { used.add(w); out.push(w); }
  }
  return out;
}

// Each swap re-tries the word against every position, and a board that cannot be filled
// in eight swaps is a broken subject, not an unlucky seed.
const MAX_SWAPS = 8;

/** Generate a puzzle from a resolved pool; `placements` records where each word landed.
 * Knows nothing of the catalog, so it tests against a synthetic pool. */
export function buildPuzzle({ name, pool, rng, size, count, mix, undrawn }: {
name: string; pool: string[]; rng: Rng; size: number; count: number; mix: Bucket[];
undrawn?: Set<string>;
}): Puzzle {
  const fits = pool.filter(w => w.length <= size - 1);
  const chosen = pickWords(fits, rng, { count, mix, undrawn });
  // Longest first: a long word has the fewest legal positions, so placing it into an
  // empty grid and letting short words fill around it fails far less often.
  const words = chosen.slice().sort((a, b) => b.length - a.length);
  const spare = rng.shuffle(fits.filter(w => !chosen.includes(w)));

  // Fresh strict layouts first, then ones that may swap in a same-length spare; only a pool
  // with no spares relaxes.
  let laid = null;
  for (let t = 0; t < BOARD_TRIES && !laid; t++) laid = lay(words, spare, size, rng, 'strict', name);
  for (let t = 0; t < SWAP_TRIES && !laid; t++) laid = lay(words, spare, size, rng, 'swap', name);
  const { g, placements } = laid ?? (lay(words, spare, size, rng, 'relaxed', name) as Laid);

  const cells: string[] = [];
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) cells.push(g[y][x] || ALPHABET[rng.int(26)]);

  return { name, cells, words: placements.map(p => p.word), placements };
}

/** Snap a pointer offset to one of 8 directions and a whole number of cells. Length is the
 * projection onto that direction; raw distance overshoots on diagonals. */
export function snap(sx: number, sy: number, fx: number, fy: number, size: number): { x1: number; y1: number; } {
  const dx = fx - sx, dy = fy - sy;
  if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return { x1: sx, y1: sy };
  const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
  const ux = Math.round(Math.cos(ang)), uy = Math.round(Math.sin(ang));
  let L = Math.round((dx * ux + dy * uy) / (ux * ux + uy * uy));
  while (L > 0 && (sx + ux * L < 0 || sx + ux * L >= size || sy + uy * L < 0 || sy + uy * L >= size)) L--;
  return { x1: sx + ux * L, y1: sy + uy * L };
}

/** Flat `cells` indices under a selection, start to end inclusive: the cells a found
 * word colours. */
export function lineIndices(size: number, sel: Selection): number[] {
  const dx = Math.sign(sel.x1 - sel.x0), dy = Math.sign(sel.y1 - sel.y0);
  const len = Math.max(Math.abs(sel.x1 - sel.x0), Math.abs(sel.y1 - sel.y0)) + 1;
  const out: number[] = [];
  for (let i = 0; i < len; i++) out.push((sel.y0 + dy * i) * size + (sel.x0 + dx * i));
  return out;
}

/** A cell run's key: its two endpoints, unordered, so a word dragged backwards keys the same. */
export function runKey(size: number, sel: Selection): string {
  const a = sel.y0 * size + sel.x0, b = sel.y1 * size + sel.x1;
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}

/** The unfound word whose placement occupies exactly the selected cells. By cell run, not letters:
 * a word can also read inside another word or the filler. */
export function matchWord(placements: Placement[], found: Record<string,unknown>, size: number, sel: Selection): string|null {
  const want = runKey(size, sel);
  for (const p of placements) {
    if (!found[p.word] && runKey(size, spanOf(p)) === want) return p.word;
  }
  return null;
}

/** The selection a placement fills, first letter to last. */
export function spanOf(p: Placement): Selection {
  const last = p.word.length - 1;
  return { x0: p.x0, y0: p.y0, x1: p.x0 + p.dx * last, y1: p.y0 + p.dy * last };
}
