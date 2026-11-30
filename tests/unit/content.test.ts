import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { CATEGORIES } from '../../src/catalog.js';

const DIR = new URL('../../src/subjects/', import.meta.url);

function onDiskIds(): string[] {
  return readdirSync(DIR).filter(f => f.endsWith('.ts')).map(f => f.slice(0, -3));
}

/** Load every category module on disk, keyed by category id. */
async function loadAll(): Promise<Map<string,Record<string,string>>> {
  const out: Map<string,Record<string,string>> = new Map();
  for (const id of onDiskIds()) {
    const mod = await import(`../../src/subjects/${id}.ts`);
    out.set(id, mod.WORDS);
  }
  return out;
}

// A listed category with no module is a dead picker option, and per-subject rules pass on an empty file.
// A floor, not an equality, so appending one subject (docs/development.md) never turns this red.
const MIN_SUBJECTS_PER_CATEGORY = 24;

test('every catalog category has a module with a full set of subjects', async () => {
  const mods = await loadAll();
  const problems: string[] = [];
  for (const { id } of CATEGORIES) {
    const words = mods.get(id);
    if (!words) { problems.push(`${id}: listed in CATEGORIES but src/subjects/${id}.ts does not exist`); continue; }
    const n = Object.keys(words).length;
    if (n < MIN_SUBJECTS_PER_CATEGORY) problems.push(`${id}: ${n} subjects, need at least ${MIN_SUBJECTS_PER_CATEGORY}`);
  }
  assert.deepEqual(problems, []);
});

test('every module on disk has a matching entry in CATEGORIES', () => {
  const ids = new Set(CATEGORIES.map(c => c.id));
  for (const id of onDiskIds()) {
    assert.ok(ids.has(id), `${id}.js exists on disk but CATEGORIES has no entry for it`);
  }
});

test('every key in a module is that module\'s category slash a slug', async () => {
  const mods = await loadAll();
  for (const [cat, words] of mods) {
    for (const id of Object.keys(words)) {
      assert.match(id, new RegExp(`^${cat}/[a-z0-9]+(-[a-z0-9]+)*$`), `${id} is not a valid subject id for ${cat}.js`);
    }
  }
});

// Bucket floors, not just a total. A subject with 100 words that are all seven
// letters long passes a word count and still cannot deal a board.
const FLOORS = [
  { min: 3, max: 4, need: 6 },
  { min: 3, max: 5, need: 8 },
  { min: 5, max: 6, need: 8 },
  { min: 6, max: 8, need: 8 },
  { min: 7, max: 9, need: 8 },
  { min: 9, max: 12, need: 8 },
];

test('every subject meets the word contract', async () => {
  const mods = await loadAll();
  for (const [cat, words] of mods) {
    for (const [id, raw] of Object.entries(words)) {
      const list = raw.split(',');
      // 40 is enough for every 12-word deal to differ; no code assumes a pool size.
      assert.ok(list.length >= 40, `${id}: ${list.length} words, need 40`);
      assert.equal(new Set(list).size, list.length, `${id}: duplicate word`);
      for (const w of list) {
        assert.match(w, /^[A-Z]+$/, `${id}: "${w}" is not bare uppercase A-Z`);
        assert.ok(w.length >= 3 && w.length <= 12, `${id}: "${w}" is ${w.length} letters`);
      }
      for (const f of FLOORS) {
        const n = list.filter(w => w.length >= f.min && w.length <= f.max).length;
        assert.ok(n >= f.need, `${id}: ${n} words of ${f.min}-${f.max} letters, need ${f.need} (${cat})`);
      }
    }
  }
});

/** How many subjects use each word, keyed however `key` groups them. */
function subjectsByWord(mods: Map<string,Record<string,string>>, key: (cat: string,subjectId: string) => string): Map<string,Map<string,Set<string>>> {
  const out: Map<string,Map<string,Set<string>>> = new Map();
  for (const [cat, words] of mods) {
    for (const [subjectId, raw] of Object.entries(words)) {
      const k = key(cat, subjectId);
      if (!out.has(k)) out.set(k, new Map());
      const group = out.get(k)!;
      for (const word of raw.split(',')) {
        if (!group.has(word)) group.set(word, new Set());
        group.get(word)!.add(subjectId);
      }
    }
  }
  return out;
}

// Repeats within a category are what a player notices; 6 is the content's measured maximum,
// with no headroom below it.
const WITHIN_CATEGORY_CEILING = 6;

test('no word fills more than a quarter of its own category', async () => {
  const mods = await loadAll();
  const violations: string[] = [];
  for (const [cat, group] of subjectsByWord(mods, c => c)) {
    for (const [word, subjects] of group) {
      if (subjects.size > WITHIN_CATEGORY_CEILING) {
        violations.push(`${cat}: ${word} in ${subjects.size} subjects -- ${[...subjects].sort().join(', ')}`);
      }
    }
  }
  violations.sort();
  assert.equal(violations.length, 0,
    `${violations.length} word(s) over the within-category ceiling of ${WITHIN_CATEGORY_CEILING}. Replace each with a `
      + `word of the SAME LENGTH -- the bucket floors above are counted by length, so deleting drops the subject below `
      + `them:\n${violations.join('\n')}`);
});

// Corpus-wide reuse is mostly polysemy (SCALE), so this is a regression guard above the whole corpus,
// not a quality bar. Re-measure with `npm run words`.
const CORPUS_CEILING = 40;

test('no word is sprayed across the whole corpus', async () => {
  const mods = await loadAll();
  const all = subjectsByWord(mods, () => 'all').get('all') ?? new Map();
  const violations: string[] = [];
  for (const [word, subjects] of all) {
    if (subjects.size > CORPUS_CEILING) violations.push(`${word} appears in ${subjects.size} subjects`);
  }
  violations.sort();
  assert.equal(violations.length, 0,
    `${violations.length} word(s) over the corpus ceiling of ${CORPUS_CEILING}:\n${violations.join('\n')}`);
});

// The placement rules on every real subject at both presets: parallels never touch, all eight
// directions appear, none past its even share.
test('every subject lays out under the placement rules at both presets', async () => {
  const { buildPuzzle } = await import('../../src/puzzle.js');
  const { makeRng } = await import('../../src/rng.js');
  const { PRESETS, mixFor } = await import('../../src/layout.js');
  const { readdirSync } = await import('node:fs');
  const dir = new URL('../../src/subjects/', import.meta.url);
  for (const f of readdirSync(dir)) {
    const { WORDS } = await import(new URL(f, dir).href) as { WORDS: Record<string, string> };
    // Every difficulty's word mix, one seed each: Hard (more long words) is where the rules
    // would first give way, and a 7-long-word Hard did, on thousands of boards.
    for (const [id, list] of Object.entries(WORDS)) for (const [name, p] of Object.entries(PRESETS)) for (const [seed, level] of ([[1, 'easy'], [2, 'normal'], [3, 'hard']] as const)) {
      const pz = buildPuzzle({ name: id, pool: list.split(','), rng: makeRng(seed), size: p.size, count: p.count, mix: mixFor(p, level) });
      const per: Record<string,number> = {};
      for (const pl of pz.placements) per[pl.dx + ',' + pl.dy] = (per[pl.dx + ',' + pl.dy] || 0) + 1;
      assert.equal(Object.keys(per).length, 8, `${name} ${id} seed ${seed}: not all eight directions`);
      assert.ok(Math.max(...Object.values(per)) <= Math.ceil(p.count / 8), `${name} ${id} seed ${seed}: over the even share`);
      const own = new Map();
      pz.placements.forEach((pl, i) => { for (let j = 0; j < pl.word.length; j++) own.set((pl.y0 + pl.dy * j) * p.size + pl.x0 + pl.dx * j, [...(own.get((pl.y0 + pl.dy * j) * p.size + pl.x0 + pl.dx * j) || []), i]); });
      pz.placements.forEach((pl, i) => {
        for (let j = 0; j < pl.word.length; j++) for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
          const x = pl.x0 + pl.dx * j + ox, y = pl.y0 + pl.dy * j + oy;
          if (x < 0 || y < 0 || x >= p.size || y >= p.size) continue;
          for (const k of own.get(y * p.size + x) || []) {
            const q = pz.placements[k];
            const parallel = k !== i && ((q.dx === pl.dx && q.dy === pl.dy) || (q.dx === -pl.dx && q.dy === -pl.dy));
            assert.ok(!parallel, `${name} ${id} seed ${seed}: ${pl.word} touches ${q.word}`);
          }
        }
      });
    }
  }
});
