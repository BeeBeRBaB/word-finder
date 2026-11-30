import { test } from 'vitest';
import assert from 'node:assert/strict';
import { makeRng, resolveSeed, resolveTarget } from '../../src/rng.js';

test('the same seed reproduces the same sequence', () => {
  const a = makeRng(42), b = makeRng(42);
  const seqA = Array.from({ length: 20 }, () => a.random());
  const seqB = Array.from({ length: 20 }, () => b.random());
  assert.deepEqual(seqA, seqB);
});

test('different seeds diverge', () => {
  const a = makeRng(1), b = makeRng(2);
  assert.notEqual(a.random(), b.random());
});

test('random() stays in [0,1)', () => {
  const r = makeRng(7);
  for (let i = 0; i < 1000; i++) {
    const v = r.random();
    assert.ok(v >= 0 && v < 1, `out of range: ${v}`);
  }
});

test('shuffle keeps every element and does not mutate the input', () => {
  const r = makeRng(3);
  const input = [1, 2, 3, 4, 5, 6, 7, 8];
  const out = r.shuffle(input);
  assert.deepEqual(input, [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(out.slice().sort((x, y) => x - y), input);
});

test('resolveSeed honours ?seed= and falls back to the clock', () => {
  assert.equal(resolveSeed('?seed=99'), 99);
  assert.equal(resolveSeed('?seed=abc'), 0);
  assert.ok(resolveSeed('') > 0);
});

const CATS = [
  { id: 'nature', name: 'Nature' },
  { id: 'food', name: 'Food & Drink' },
];

// Pinning must not consume a draw, or one ?seed= would deal different grids with and without it.
test('resolveTarget honours an explicit ?subject= or ?category= without consuming a draw', () => {
  for (const [search, want] of [
    ['?subject=food/candy', { subject: 'food/candy', category: 'food' }],
    ['?category=food', { subject: null, category: 'food' }],
  ] as const) {
    const a = makeRng(5), b = makeRng(5);
    assert.deepEqual(resolveTarget(search, CATS, a), want, search);
    assert.equal(a.int(50), b.int(50), `${search} consumed a draw`);
  }
});

// ?topic=N was the old parameter and is deliberately NOT aliased: indices no longer
// identify anything stable, so honouring one would silently deal the wrong subject.
test('resolveTarget draws a category when none is given, an unknown one is, or the retired ?topic=', () => {
  const drawn = { subject: null, category: CATS[makeRng(1).int(CATS.length)].id };
  for (const search of ['', '?subject=nope/nope', '?subject=food/', '?category=nope', '?topic=0', '?topic=1']) {
    assert.deepEqual(resolveTarget(search, CATS, makeRng(1)), drawn, search);
  }
});

test('sign is -1 or 1 from one draw, below a half -1', () => {
  const a = makeRng(9), b = makeRng(9);
  for (let i = 0; i < 200; i++) assert.equal(a.sign(), b.random() < 0.5 ? -1 : 1);
});
