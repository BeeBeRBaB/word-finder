import { test } from 'vitest';
import assert from 'node:assert/strict';
import { fillsScreen, pickPreset, PRESETS, MIXES, mixFor } from '../../src/layout.js';

// Where the board goes and how big it is is styles.css's alone now: tests/e2e/layout.spec.ts holds it
// to every shape in tests/viewport.ts, in Chromium and WebKit. What stays here is which board a
// device deals.

// screen, not viewport. A preset that moved when the window did would rebuild the
// board out from under a desktop player dragging their window narrow, and would make
// "which board am I playing" a question about furniture rather than about the device.
const SCREENS = [
  { name: 'iPhone 13',       w: 390,  h: 844,  want: 'compact' },
  { name: 'iPhone Pro Max',  w: 430,  h: 932,  want: 'compact' },
  { name: 'iPad Mini',       w: 744,  h: 1133, want: 'full' },
  { name: 'Desktop',         w: 1440, h: 900,  want: 'full' },
];

test('pickPreset keys on the device screen, both ways round', () => {
  for (const s of SCREENS) {
    const want = PRESETS[(s.want as 'full'|'compact')];
    assert.equal(pickPreset({ screenW: s.w, screenH: s.h }), want, `${s.name} portrait`);
    assert.equal(pickPreset({ screenW: s.h, screenH: s.w }), want, `${s.name} landscape`);
  }
});

// iOS Safari reports a device's portrait screen values whichever way it is held;
// Chrome on Android swaps them. min() is what makes both correct, and this is the
// test that fails if someone "simplifies" it to screenW alone.
// An iPad Home Screen app shows its board once this holds, so a launch window that is smaller or
// held the other way round must fail it, and the full screen must pass whichever way iOS reports it.
test('fillsScreen holds only for the whole screen, held the way the device is', () => {
  const ipad = { screenW: 820, screenH: 1180 };
  assert.ok(fillsScreen({ ...ipad, vw: 1180, vh: 820 }), 'landscape');
  assert.ok(fillsScreen({ ...ipad, vw: 820, vh: 1180 }), 'portrait');
  assert.ok(fillsScreen({ ...ipad, vw: 1180, vh: 820, landscape: true }), 'landscape, said so');
  assert.ok(fillsScreen({ screenW: 1180, screenH: 820, vw: 1180.5, vh: 819.5 }), 'swapped screen, subpixel window');
  assert.ok(!fillsScreen({ ...ipad, vw: 820, vh: 1180, landscape: true }), 'portrait size while held landscape');
  assert.ok(!fillsScreen({ ...ipad, vw: 590, vh: 410 }), 'a window still growing');
  assert.ok(!fillsScreen({ ...ipad, vw: 1180, vh: 790 }), 'one side short');
  assert.ok(!fillsScreen({ ...ipad, vw: 690, vh: 820 }), 'Split View');
});

test('pickPreset is unchanged by rotation', () => {
  assert.equal(pickPreset({ screenW: 390, screenH: 844 }), pickPreset({ screenW: 844, screenH: 390 }));
});

test('the presets are the two shapes the game deals', () => {
  assert.equal(PRESETS.full.size, 13);
  assert.equal(PRESETS.full.count, 12);
  assert.equal(PRESETS.compact.size, 10);
  assert.equal(PRESETS.compact.count, 8);
  for (const p of [PRESETS.full, PRESETS.compact]) {
    assert.equal(p.mix.reduce((n, b) => n + b.take, 0), p.count, 'the mix must add up to count');
    for (const b of p.mix) assert.ok(b.max <= p.size - 1, `${b.max} is too long for ${p.size}x${p.size}`);
  }
});

// Pinned: a level's board is dealt at these, so a change re-deals levels in progress
// (tests/unit/puzzle.test.ts pins the layout itself).
test('the board shapes and difficulty mixes are pinned', () => {
  const shape = (p: import('../../src/layout.js').Preset) => [p.size, p.count,
    ...((['easy', 'normal', 'hard'] as const)).map(d => mixFor(p, d).map(b => [b.min, b.max, b.take]))];
  assert.deepEqual([PRESETS.full, PRESETS.compact].map(shape), [
    [13, 12, [[3, 5, 6], [6, 8, 6]], [[3, 5, 3], [6, 8, 5], [9, 12, 4]], [[3, 5, 2], [6, 8, 5], [9, 12, 5]]],
    [10, 8, [[3, 4, 4], [5, 6, 4]], [[3, 4, 2], [5, 6, 3], [7, 9, 3]], [[3, 4, 1], [5, 6, 3], [7, 9, 4]]],
  ]);
});

test('difficulty picks the word mix: Normal is the preset, Easy leans short, Hard leans long', () => {
  const avg = (mix: import('../../src/puzzle.js').Bucket[]) => mix.reduce((s, b) => s + b.take * (b.min + b.max) / 2, 0) / mix.reduce((s, b) => s + b.take, 0);
  for (const [name, p] of Object.entries(PRESETS)) {
    assert.equal(mixFor(p, 'normal'), p.mix);
    for (const level of (['easy', 'hard'] as const)) {
      const mix = mixFor(p, level);
      assert.equal(mix, MIXES[level][(name as 'full'|'compact')]);
      assert.equal(mix.reduce((s, b) => s + b.take, 0), p.count, `${name} ${level}: must deal ${p.count} words`);
      assert.ok(Math.max(...mix.map(b => b.max)) <= p.size - 1, `${name} ${level}: a word longer than the grid allows`);
    }
    assert.ok(avg(mixFor(p, 'easy')) < avg(p.mix) && avg(p.mix) < avg(mixFor(p, 'hard')), `${name}: easy < normal < hard`);
  }
});
