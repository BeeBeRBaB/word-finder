import { test } from 'vitest';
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
