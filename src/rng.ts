// Seeding. Pure — the query string arrives as an argument, not read from `location`.
// `?seed=N` pins the sequence and `?subject=`/`?category=` pin what is dealt; with
// neither, the clock seeds it. This is the shipped path, not a test-only branch.

export type Rng = {random:()=>number, int:(n:number)=>number, shuffle:<T>(a:T[])=>T[]};

/** Small fast PRNG. Same seed, same sequence — the basis of reproducible puzzles. */
function mulberry32(a: number): () => number {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

export function makeRng(seed: number): Rng {
  const random = mulberry32(seed);
  return {
    random,
    int: (n) => Math.floor(random() * n),
    shuffle<T>(arr: T[]): T[] {
      const a = arr.slice();
      for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
      }
      return a;
    },
  };
}

/** A string's hash, for a pick that follows the string rather than its place in a list, so
 * reordering the catalog does not reshuffle it (a subject's hue).
 * @returns unsigned 32-bit */
export function stringHash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}

/** FNV-1a over UTF-16 code units: better mixed than stringHash, for seeding an rng.
 * @returns unsigned 32-bit */
export function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/** `?seed=N` when present and numeric, else the clock. */
export function resolveSeed(search: string): number {
  const v = new URLSearchParams(search).get('seed');
  if (v === null) return Date.now();
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : 0;
}

export type CategoryRef = {id:string, name:string};
export type Target = {subject:string|null, category:string};

/**
 * What to deal, from the URL. `?subject=` is accepted on shape alone; whether the slug
 * exists is only knowable once the module loads, and loadSubject reports that. The
 * pinned branches must NOT touch `rng`, or one `?seed=` would deal different grids with
 * and without the parameter. An unknown id falls through to a random pick. */
export function resolveTarget(search: string, categories: CategoryRef[], rng: Rng): Target {
  const p = new URLSearchParams(search);
  const ids = new Set(categories.map(c => c.id));

  const subject = p.get('subject');
  if (subject !== null) {
    const slash = subject.indexOf('/');
    if (slash > 0) {
      const category = subject.slice(0, slash);
      const slug = subject.slice(slash + 1);
      if (slug.length > 0 && ids.has(category)) return { subject, category };
    }
  }

  const category = p.get('category');
  if (category !== null && ids.has(category)) return { subject: null, category };

  return { subject: null, category: categories[rng.int(categories.length)].id };
}
