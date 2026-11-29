import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
import { stage, remakes } from '../../src/backgrounds/stage.js';

/** A host of `size` with stubbed canvas, observer and frames; `resize()` fires the observer. */
function setup(size: [number, number]) {
  let observed: (() => void) | null = null;
  const ctx = new Proxy({}, { get: (_, k) => (k === 'getTransform' ? () => ({}) : () => {}), set: () => true });
  const cv = { getContext: () => ctx, setAttribute() {}, remove() {}, style: {}, width: 0, height: 0 };
  vi.stubGlobal('document', { createElement: () => cv, addEventListener() {}, removeEventListener() {}, hidden: false });
  vi.stubGlobal('ResizeObserver', class { constructor(f: () => void) { observed = f; } observe() {} disconnect() {} });
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.stubGlobal('devicePixelRatio', 1);
  const host = { appendChild() {}, get clientWidth() { return size[0]; }, get clientHeight() { return size[1]; } };
  return { host: host as unknown as HTMLElement, resize: (w: number, h: number) => { size = [w, h]; observed?.(); } };
}

test('remakes past REMAKE on either side, and not within it', () => {
  assert.equal(remakes([1000, 800], [1100, 880]), false);
  assert.equal(remakes([1000, 800], [1000, 940]), true);
  assert.equal(remakes([700, 500], [1180, 820]), true);
  assert.equal(remakes([844, 390], [390, 844]), true);
});

// An iPad Home Screen app's window grows just after launch: a scene that fixed its sizes at the
// launch size kept them. Past REMAKE the scene is made again, as a start at the new size would be.
test('a small resize lays the scene again; a large one makes it again from the seed', () => {
  const { host, resize } = setup([700, 500]);
  const made: { W: number; first: number; lays: number; stopped: boolean }[] = [];
  const stop = stage(host, { colors: ['#fff'], dark: true, reducedMotion: true, seed: 7 }, (s) => {
    const m = { W: s.W, first: s.rng.random(), lays: 0, stopped: false };
    made.push(m);
    s.t = 99;
    return { lay() { m.lays++; }, step() {}, draw() {}, stop() { m.stopped = true; } };
  });
  assert.equal(made.length, 1);
  resize(760, 520);   // under 15% from 700 x 500
  assert.equal(made.length, 1);
  assert.equal(made[0].lays, 2);
  resize(1180, 820);
  assert.equal(made.length, 2);
  assert.ok(made[0].stopped);
  assert.equal(made[1].W, 1180);
  assert.equal(made[1].first, made[0].first, 'the same seeded rng from its start');
  // Measured from the size it was made at, so a slow drag cannot creep past the threshold.
  resize(1180 * 0.9, 820);
  resize(1180 * 0.8, 820);
  assert.equal(made.length, 3);
  stop();
  vi.unstubAllGlobals();
});
