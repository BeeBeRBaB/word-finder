import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
import { importLazy } from '../../src/lazy.js';
import { drawingsFor, iconsFor } from '../../src/backgrounds/icon-scene.js';
import { CATEGORY_ICONS } from '../../src/backgrounds/subject-icons.js';

test('icon backgrounds load the drawing of every icon a subject shows', async () => {
  for (const subject of ['animals/frogs', 'sports/golf', 'nosuch/thing']) {
    const drawings = await drawingsFor(subject);
    for (const id of iconsFor(subject)) assert.equal(typeof drawings[id], 'string', `${subject}: ${id}`);
  }
});

test('every category with icons has a drawings chunk under its own name', async () => {
  for (const cat of Object.keys(CATEGORY_ICONS)) {
    const m = await importLazy<{ ICONS: Record<string, string> }>('icons', cat, '');
    assert.ok(Object.keys(m.ICONS).length > 0, cat);
  }
});

test('a module the build does not have is an error naming it', async () => {
  await assert.rejects(importLazy('icons', 'flat/animals', ''), /No icons module named flat\/animals/);
});

test('in a page the URL map is asked for at once, and a failed load is tried again', async () => {
  vi.resetModules();
  vi.stubGlobal('window', {});
  let calls = 0;
  vi.doMock('virtual:lazy-chunks', () => {
    if (++calls === 1) throw new Error('offline');
    return { default: { backgrounds: {}, icons: {}, subjects: {} } };
  });
  try {
    const fresh = await import('../../src/lazy.js');
    await vi.waitFor(() => assert.equal(calls, 1));
    await assert.rejects(fresh.importLazy('subjects', 'animals', ''), /No subjects module named animals/);
    assert.equal(calls, 2);
  } finally {
    vi.doUnmock('virtual:lazy-chunks');
    vi.unstubAllGlobals();
    vi.resetModules();
  }
});
