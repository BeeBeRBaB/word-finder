import { test } from 'vitest';
import assert from 'node:assert/strict';
import { parseProgress, chooseSubject, makeProgress } from '../../src/progress.js';
import { memStore, throwingStore } from './helpers.js';

const POOL = ['AAA', 'BBB', 'CCC', 'DDD', 'EEE', 'FFF', 'GGG', 'HHH'];

test('an absent key or an unparseable blob yields a usable default record', () => {
  for (const raw of [null, '{not json', 'null', '[]', '"a string"']) {
    assert.deepEqual(parseProgress(raw), { v: 1, puzzles: 0, favourLeastSeen: true, bags: {}, sizes: {} }, String(raw));
  }
});

test('validation is merge-tolerant: one bad field never costs the others', () => {
  const p = parseProgress(JSON.stringify({
    v: 1, puzzles: 'not a number', favourLeastSeen: 'yes',
    bags: { 'a/b': { n: 8, c: 1, d: 'AA==' } }, sizes: { a: 24 },
  }));
  assert.equal(p.puzzles, 0, 'the bad counter falls back');
  assert.equal(p.favourLeastSeen, true, 'the bad flag falls back');
  assert.deepEqual(p.sizes, { a: 24 }, 'the good fields survive');
  assert.equal(p.bags['a/b'].n, 8, 'the bag survives a bad sibling field');
});

test('an individual bad bag is dropped and the rest survive', () => {
  const p = parseProgress(JSON.stringify({
    v: 1, bags: {
      'good/one': { n: 8, c: 0, d: 'AA==' },
      'bad/n': { n: -3, c: 0, d: 'AA==' },
      'bad/zero': { n: 0, c: 0, d: 'AA==' },
      'bad/d': { n: 8, c: 0, d: 42 },
      'bad/c': { n: 8, c: 'x', d: 'AA==' },
      'bad/shape': 'not an object',
    },
  }));
  assert.ok(p.bags['good/one'], 'the valid bag survives');
  for (const k of ['bad/n', 'bad/zero', 'bad/d', 'bad/c', 'bad/shape']) {
    assert.equal(p.bags[k], undefined, `${k} should have been dropped`);
  }
});

test('a non-object bags or sizes field falls back without throwing', () => {
  assert.deepEqual(parseProgress(JSON.stringify({ bags: 'nope' })).bags, {});
  assert.deepEqual(parseProgress(JSON.stringify({ sizes: [1, 2] })).sizes, {});
  assert.deepEqual(parseProgress(JSON.stringify({ sizes: { a: -1, b: 'x', c: 3 } })).sizes, { c: 3 });
});

test('a subject never played has the whole pool in its bag and no coverage', () => {
  const p = makeProgress(memStore());
  assert.equal(p.coverage('a/b'), 0);
  assert.deepEqual([...p.bagFor('a/b', POOL)].sort(), [...POOL].sort());
});

test('noteDraw removes drawn words from the bag', () => {
  const p = makeProgress(memStore());
  p.noteDraw('a/b', POOL, ['AAA', 'BBB']);
  assert.deepEqual([...p.bagFor('a/b', POOL)].sort(), ['CCC', 'DDD', 'EEE', 'FFF', 'GGG', 'HHH']);
});

test('noteDraw ignores a word that is not in the pool', () => {
  const p = makeProgress(memStore());
  p.noteDraw('a/b', POOL, ['AAA', 'NOTINPOOL']);
  assert.equal(p.bagFor('a/b', POOL).size, POOL.length - 1);
});

test('emptying the bag increments the cycle and refills', () => {
  const p = makeProgress(memStore());
  p.noteDraw('a/b', POOL, POOL.slice(0, 4));
  assert.equal(p.coverage('a/b'), 0.5);
  p.noteDraw('a/b', POOL, POOL.slice(4));
  assert.equal(p.get().bags['a/b'].c, 1, 'a full pass increments the cycle');
  assert.equal(p.coverage('a/b'), 1, 'coverage is 1 once a cycle completes');
  assert.deepEqual([...p.bagFor('a/b', POOL)].sort(), [...POOL].sort(), 'the bag refilled');
});

test('pool drift discards only that subject bag', () => {
  const p = makeProgress(memStore());
  p.noteDraw('a/b', POOL, ['AAA', 'BBB']);
  p.noteDraw('c/d', POOL, ['AAA']);
  const grown = [...POOL, 'III'];
  assert.deepEqual([...p.bagFor('a/b', grown)].sort(), [...grown].sort(),
    'a changed pool length starts a fresh cycle');
  assert.equal(p.bagFor('c/d', POOL).has('AAA'), false, 'the other bag is untouched');
});

test('a bitmask round-trips through storage', () => {
  const store = memStore();
  const a = makeProgress(store);
  a.noteDraw('a/b', POOL, ['AAA', 'CCC', 'HHH']);
  const reloaded = makeProgress(store);
  assert.deepEqual([...reloaded.bagFor('a/b', POOL)].sort(), ['BBB', 'DDD', 'EEE', 'FFF', 'GGG']);
});

test('a long pool round-trips, covering multi-byte masks', () => {
  const long = Array.from({ length: 105 }, (_, i) => `W${i}`);
  const store = memStore();
  const a = makeProgress(store);
  const drawn = long.filter((_, i) => i % 3 === 0);
  a.noteDraw('a/long', long, drawn);
  const back = makeProgress(store).bagFor('a/long', long);
  assert.equal(back.size, long.length - drawn.length);
  for (const w of drawn) assert.equal(back.has(w), false, `${w} should be drawn`);
});

test('addSolve counts puzzles and persists', () => {
  const store = memStore();
  const p = makeProgress(store);
  p.addSolve();
  p.addSolve();
  assert.equal(p.get().puzzles, 2);
  assert.equal(makeProgress(store).get().puzzles, 2, 'it survives a reload');
});

test('noteSize records a category size and setFavourLeastSeen persists', () => {
  const store = memStore();
  const p = makeProgress(store);
  p.noteSize('nature', 24);
  p.noteSize('bad', 0);
  p.setFavourLeastSeen(false);
  const reloaded = makeProgress(store).get();
  assert.equal(reloaded.sizes.nature, 24);
  assert.equal(reloaded.sizes.bad, undefined, 'a non-positive size is not recorded');
  assert.equal(reloaded.favourLeastSeen, false);
});

test('isComplete needs the category\'s size and each of its own subjects through a full cycle', () => {
  const p = makeProgress(memStore());
  p.noteDraw('a/one', POOL, POOL);
  assert.equal(p.isComplete('a'), false, 'never guess from an unknown size');
  p.noteSize('a', 2);
  p.noteDraw('b/two', POOL, POOL);
  assert.equal(p.isComplete('a'), false, 'a sibling category must not count toward this one');
  p.noteDraw('a/two', POOL, POOL.slice(0, 2));
  assert.equal(p.isComplete('a'), false, 'a subject started but not finished');
  p.noteDraw('a/two', POOL, POOL.slice(2));
  assert.equal(p.isComplete('a'), true);
});

test('get() returns a copy that cannot mutate the record', () => {
  const p = makeProgress(memStore());
  p.noteSize('nature', 24);
  p.noteDraw('a/b', POOL, ['AAA']);
  const snap = p.get();
  snap.sizes.nature = 999;
  snap.puzzles = 999;
  snap.bags['a/b'].c = 999;
  assert.equal(p.get().sizes.nature, 24);
  assert.equal(p.get().puzzles, 0);
  assert.equal(p.get().bags['a/b'].c, 0);
});

test('chooseSubject draws the least seen, not the current one while another exists, and always something', () => {
  const one = 'a/one', two = 'a/two', three = 'a/three';
  for (const [what, ids, seen, current, favour, draws, want] of [
    ['least seen first', [one, two, three], [[one, 1], [two, 0.25], [three, 0]], null, true, [0], [three]],
    ['unrecorded is unseen', [one, two], [[one, 0.5]], null, true, [0], [two]],
    ['a plain draw with the preference off', [one, two], [[one, 1], [two, 0]], null, false, [0], [one]],
    ['not the current one', [one, two], [[one, 0], [two, 0]], one, true, [0, 0.99], [two]],
    ['the only one, even if current', [one], [], one, true, [0], [one]],
    ['a fully covered category', [one, two], [[one, 1], [two, 1]], null, true, [0, 0.5, 0.99], [one, two]],
  ] as [string, string[], [string, number][], string|null, boolean, number[], string[]][]) {
    for (const r of draws) assert.ok(want.includes(chooseSubject(ids, new Map(seen), current, favour, () => r)), `${what} at ${r}`);
  }
});

test('a throwing store degrades silently', () => {
  let p!: ReturnType<typeof makeProgress>;
  assert.doesNotThrow(() => { p = makeProgress(throwingStore()); });
  assert.doesNotThrow(() => p.addSolve());
  assert.doesNotThrow(() => p.noteDraw('a/b', POOL, ['AAA']));
  assert.doesNotThrow(() => p.noteSize('a', 24));
  assert.doesNotThrow(() => p.setFavourLeastSeen(false));
  assert.equal(p.get().puzzles, 1, 'it still works for this session');
});

test('a null store is accepted and simply does not persist', () => {
  const p = makeProgress(null);
  p.addSolve();
  p.noteDraw('a/b', POOL, ['AAA']);
  assert.equal(p.get().puzzles, 1);
  assert.equal(p.bagFor('a/b', POOL).has('AAA'), false, 'in-memory state still works');
});
