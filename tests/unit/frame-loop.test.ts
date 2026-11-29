import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
import { frameLoop } from '../../src/backgrounds/frame-loop.js';

function setup() {
  const listeners = new Map<string, Set<unknown>>();
  const doc = {
    hidden: false,
    addEventListener: (t: string, f: unknown) => { (listeners.get(t) ?? listeners.set(t, new Set()).get(t)!).add(f); },
    removeEventListener: (t: string, f: unknown) => { listeners.get(t)?.delete(f); },
    fire: (t: string, e: object) => listeners.get(t)?.forEach(f => (f as (e: object) => void)(e)),
  };
  let cb: ((n: number) => void) | null = null;
  vi.stubGlobal('document', doc);
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('requestAnimationFrame', (f: (n: number) => void) => { cb = f; return 1; });
  vi.stubGlobal('cancelAnimationFrame', () => { cb = null; });
  const frame = (t: number) => cb?.(t);
  return { listeners, doc, frame };
}

test('frameLoop skips ticks while a primary pointer is down and resyncs dt after', () => {
  const { doc, frame } = setup();
  const dts: number[] = [];
  const stop = frameLoop({} as HTMLElement, () => {}, dt => dts.push(dt), false);
  frame(0); frame(40);
  assert.equal(dts.length, 2);
  doc.fire('pointerdown', { isPrimary: false });
  frame(80);
  assert.equal(dts.length, 3);
  doc.fire('pointerdown', { isPrimary: true });
  frame(120); frame(160);
  assert.equal(dts.length, 3);
  doc.fire('pointerup', { isPrimary: true });
  frame(200);
  assert.equal(dts.length, 4);
  assert.equal(dts[3], 0);
  stop();
  vi.unstubAllGlobals();
});

test('frameLoop stop() removes every listener it added', () => {
  const { listeners } = setup();
  const stop = frameLoop({} as HTMLElement, () => {}, () => {}, false);
  assert.ok([...listeners.values()].some(s => s.size));
  stop();
  assert.deepEqual([...listeners.values()].map(s => s.size).filter(Boolean), []);
  vi.unstubAllGlobals();
});
