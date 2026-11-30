import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
import { frameLoop } from '../../src/backgrounds/frame-loop.js';
import { stubFrames } from './helpers.js';

test('frameLoop skips ticks while a primary pointer is down and resyncs dt after', () => {
  const { fire, frame } = stubFrames();
  const dts: number[] = [];
  const stop = frameLoop({} as HTMLElement, () => {}, dt => dts.push(dt), false);
  frame(0); frame(40);
  assert.equal(dts.length, 2);
  fire('pointerdown', { isPrimary: false });
  frame(80);
  assert.equal(dts.length, 3);
  fire('pointerdown', { isPrimary: true });
  frame(120); frame(160);
  assert.equal(dts.length, 3);
  fire('pointerup', { isPrimary: true });
  frame(200);
  assert.equal(dts.length, 4);
  assert.equal(dts[3], 0);
  stop();
  vi.unstubAllGlobals();
});

test('frameLoop stop() removes every listener it added', () => {
  const { listeners } = stubFrames();
  const stop = frameLoop({} as HTMLElement, () => {}, () => {}, false);
  assert.ok([...listeners.values()].some(s => s.size));
  stop();
  assert.deepEqual([...listeners.values()].map(s => s.size).filter(Boolean), []);
  vi.unstubAllGlobals();
});
