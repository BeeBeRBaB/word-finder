// Word coverage: each subject keeps a bag of words not yet drawn this cycle, so no word repeats
// until all have been drawn. Merged field by field, so one bad counter never costs every bag.
import { safeStore, isRecord } from './storage.js';

export const KEY = 'wordfinder-progress-v1';

/** n: pool length the bag was built for (drift guard); c: completed cycles;
 * d: base64 bitmask of words drawn this cycle, by pool position. */
export type Bag = {n:number, c:number, d:string};
export type Progress = {v:number, puzzles:number, favourLeastSeen:boolean,
           bags:Record<string,Bag>, sizes:Record<string,number>};
export type ProgressStore = Pick<Storage,'getItem'|'setItem'>;

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

const empty = (): Progress => ({ v: 1, puzzles: 0, favourLeastSeen: true, bags: {}, sizes: {} });

const isCount = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;

/** Bytes to base64. Hand-rolled because this module runs in the browser, where `Buffer`
 * does not exist and `btoa` would need a binary string built first anyway. */
function toB64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i], b = bytes[i + 1], c = bytes[i + 2];
    out += B64[a >> 2];
    out += B64[((a & 3) << 4) | ((b === undefined ? 0 : b) >> 4)];
    out += b === undefined ? '=' : B64[((b & 15) << 2) | ((c === undefined ? 0 : c) >> 6)];
    out += c === undefined ? '=' : B64[c & 63];
  }
  return out;
}

/** Base64 to bytes, sized for `bits` regardless of what the string actually held — a
 * truncated or padded value yields a short mask rather than an exception. */
function fromB64(s: string, bits: number): Uint8Array {
  const out = new Uint8Array(Math.ceil(bits / 8));
  let acc = 0, n = 0, o = 0;
  for (const ch of s) {
    const v = B64.indexOf(ch);
    if (v < 0) continue;                 // '=' padding, and anything unexpected
    acc = (acc << 6) | v; n += 6;
    if (n >= 8) { n -= 8; if (o < out.length) out[o++] = (acc >> n) & 255; }
  }
  return out;
}

const getBit = (b: Uint8Array, i: number): boolean => !!(b[i >> 3] & (1 << (i & 7)));

const setBit = (b: Uint8Array, i: number): void => { b[i >> 3] |= 1 << (i & 7); };

function popcount(b: Uint8Array, bits: number): number {
  let n = 0;
  for (let i = 0; i < bits; i++) if (getBit(b, i)) n++;
  return n;
}

/** Merge what survived the read onto the defaults; never null. An unusable bag is dropped on its
 * own, so the others survive it. */
export function parseProgress(raw: string|null): Progress {
  const out = empty();
  if (!raw) return out;
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return out; }
  if (!isRecord(parsed)) return out;

  if (isCount(parsed.puzzles)) out.puzzles = parsed.puzzles;
  if (typeof parsed.favourLeastSeen === 'boolean') out.favourLeastSeen = parsed.favourLeastSeen;
  if (isRecord(parsed.sizes)) {
    for (const [k, v] of Object.entries(parsed.sizes)) if (isCount(v) && v > 0) out.sizes[k] = v;
  }
  if (isRecord(parsed.bags)) {
    for (const [k, v] of Object.entries(parsed.bags)) {
      if (!isRecord(v)) continue;
      if (!isCount(v.n) || v.n <= 0) continue;
      if (!isCount(v.c)) continue;
      if (typeof v.d !== 'string') continue;
      out.bags[k] = { n: v.n, c: v.c, d: v.d };
    }
  }
  return out;
}

/** The next subject: among the least-covered with `favourLeastSeen`, else any. `current` is dropped
 * only if something else remains, so this never empties the pool. */
export function chooseSubject(subjectIds: string[], seen: Map<string,number>, current: string|null, favourLeastSeen: boolean, rand: () => number): string {
  let pool = subjectIds;
  if (favourLeastSeen) {
    let lowest = Infinity;
    for (const id of pool) lowest = Math.min(lowest, seen.get(id) ?? 0);
    pool = pool.filter(id => (seen.get(id) ?? 0) === lowest);
  }
  const fresh = pool.filter(id => id !== current);
  if (fresh.length) pool = fresh;
  return pool[Math.floor(rand() * pool.length)];
}

export function makeProgress(store?: ProgressStore|null) {
  const kv = safeStore(store);
  let data = parseProgress(kv.get(KEY));

  const flush = (): void => kv.set(KEY, JSON.stringify(data));

  /** A subject's bag, discarded when the pool length changed. A same-length substitution is accepted;
   * it self-corrects at the next refill. */
  function bagOf(id: string, n: number): Bag {
    const b = data.bags[id];
    if (!b || b.n !== n) data.bags[id] = { n, c: 0, d: '' };
    return data.bags[id];
  }

  return {
    get: (): Progress => ({
      ...data,
      bags: Object.fromEntries(Object.entries(data.bags).map(([k, v]) => [k, { ...v }])),
      sizes: { ...data.sizes },
    }),

    /** Words not yet drawn this cycle; the whole pool when there is no usable bag. */
    bagFor(id: string, pool: string[]): Set<string> {
      const b = bagOf(id, pool.length);
      const bits = fromB64(b.d, pool.length);
      return new Set(pool.filter((_, i) => !getBit(bits, i)));
    },

    /** Mark words drawn. When that empties the bag, the cycle count rises and it refills. */
    noteDraw(id: string, pool: string[], words: string[]): void {
      const b = bagOf(id, pool.length);
      const bits = fromB64(b.d, pool.length);
      for (const w of words) {
        const i = pool.indexOf(w);
        if (i >= 0) setBit(bits, i);
      }
      if (popcount(bits, pool.length) >= pool.length) { b.c += 1; b.d = ''; }
      else b.d = toB64(bits);
      flush();
    },

    addSolve(): void { data.puzzles += 1; flush(); },

    noteSize(catId: string, n: number): void { if (isCount(n) && n > 0) { data.sizes[catId] = n; flush(); } },

    /** 0..1 within the current cycle; 1 once a full cycle has completed. */
    coverage(id: string): number {
      const b = data.bags[id];
      if (!b) return 0;
      if (b.c > 0) return 1;
      return popcount(fromB64(b.d, b.n), b.n) / b.n;
    },

    setFavourLeastSeen(on: boolean): void { data.favourLeastSeen = !!on; flush(); },

    /** Every subject in the category through at least one cycle, counted from the persisted bags and
     * sizes (subject ids exist only once a category loads). False when the size is unknown. */
    isComplete(catId: string): boolean {
      const n = data.sizes[catId];
      if (!n) return false;
      const prefix = catId + '/';
      let done = 0;
      for (const [id, b] of Object.entries(data.bags)) if (id.startsWith(prefix) && b.c > 0) done++;
      return done >= n;
    },
  };
}
