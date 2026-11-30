import { test, expect } from '@playwright/test';
import { findWordInGrid, findAndDrag, dragCells, blockServiceWorker, openBoard, winNext, lazyChunk, ENTRY } from './helpers.js';
import { CATEGORIES } from '../../src/catalog.js';
import { buildPuzzle } from '../../src/puzzle.js';
import { makeRng } from '../../src/rng.js';
import { PRESETS } from '../../src/layout.js';
import { WORDS as NATURE } from '../../src/subjects/nature.js';

// The win card's draw is pinned to the last category, whose load is aborted. The solved board stays,
// so its header does too: the toast says what happened, as New game's does.
test('a failed deal from the win card tells the player, rather than leaving a stale overlay', async ({ page }) => {
  const target = CATEGORIES[CATEGORIES.length - 1].id;
  await blockServiceWorker(page);
  await page.addInitScript((n) => {
    // Math.floor(r * n) === n - 1 for any r in [(n-1)/n, 1); 1 - 1/(2n) sits safely
    // inside that range regardless of n, so this always picks the LAST category.
    Math.random = () => 1 - 1 / (2 * n);
  }, CATEGORIES.length);
  await page.route(lazyChunk('subjects', target), route => route.abort());

  await openBoard(page, '/?seed=1&subject=nature/birds');
  await winNext(page);

  await page.locator('#winbtn').click();

  await expect(page.locator('#win')).toBeHidden();
  await expect(page.locator('#toast-msg')).toHaveText("Couldn't load a new game. Check your connection.");
  await expect(page.locator('#subject')).toHaveText('Birds');
  await expect(page.locator('#category')).toHaveText('Nature');
});

test('progress and puzzle survive a reload', async ({ page }) => {
  await page.context().clearCookies();
  // Unpinned, with no retry: a visitor's default path, restored from the save on reload. A pinned
  // subject would still be in the URL and deal afresh.
  await page.goto('/');
  await expect(page.locator('#subject')).not.toHaveText(/^(Offline|Unavailable|Loading…)$/);
  const grid1 = await page.locator('.cell').allTextContents();
  const first = (await page.locator('.w').first().textContent() as string).toUpperCase();
  await dragCells(page, await findWordInGrid(page, first));
  await expect(page.locator('.w.done')).toHaveCount(1);
  await page.reload();
  await page.locator('.cell').first().waitFor();
  const grid2 = await page.locator('.cell').allTextContents();
  expect(grid2.join('')).toBe(grid1.join(''));   // same grid (seed restored)
  await expect(page.locator('.w.done')).toHaveCount(1);   // still crossed out
});

// A deal the coverage bag steered differs from its seed's, so a reload brings back the saved board
// itself, find and all; the reload above only restores a first deal, whose bag is full.
test('a board the coverage bag steered comes back identical after a reload', async ({ page }) => {
  await page.goto('/?seed=1&subject=nature/birds');
  // Loading the category saves progress, so a late load would overwrite the fixture below.
  await page.waitForSelector('#letters .cell');
  // 80 of 105 words already drawn this cycle, so the next ordinary deal is steered.
  await page.evaluate(() => localStorage.setItem('wordfinder-progress-v1', JSON.stringify({
    v: 1, puzzles: 0, favourLeastSeen: true,
    bags: { 'nature/birds': { n: 105, c: 0, d: '/////////////w==' } }, sizes: {},
  })));
  await page.goto('/?subject=nature/birds');
  await page.waitForSelector('#letters .cell');
  const board = await page.locator('#letters').textContent();

  // What the seed alone deals. Were it the same board, this test would prove nothing.
  const { seed, size, count } = await page.evaluate(() => JSON.parse(localStorage.getItem('wordfinder-save-v1') || '{}'));
  const shape = size === PRESETS.compact.size ? PRESETS.compact : PRESETS.full;
  const reseeded = buildPuzzle({ name: '', pool: NATURE['nature/birds'].split(','), rng: makeRng(seed), size, count, mix: shape.mix });
  expect(reseeded.cells.join(''), 'the fixture bag must steer this deal').not.toBe(board);

  // Find a word only the steered board has, where there is one: the word a seed-only restore loses.
  const words = (await page.locator('.w').allTextContents()).map(w => w.toUpperCase());
  await findAndDrag(page, words.find(w => !reseeded.words.includes(w)) ?? words[0]);
  await expect(page.locator('.w.done')).toHaveCount(1);

  await page.goto('/');   // not reload(): with ?subject= still in the URL, boot deals afresh
  await page.waitForSelector('#letters .cell');
  expect(await page.locator('#letters').textContent()).toBe(board);
  await expect(page.locator('.w.done')).toHaveCount(1);
});

// No visible "topic" anywhere, and "theme" only in Settings, as its word for a colour scheme: a subject
// is never a theme.
test('the visible copy talks about games and subjects, never topics or themes', async ({ page }) => {
  await page.goto('/?seed=1&subject=nature/birds');
  await expect(page.locator('#newbtn')).toHaveText(/New game/);
  await expect(page.locator('#winbtn')).toHaveText(/New game/);
  await expect(page.locator('#picker-start')).toHaveText('Start');
  await expect(page.locator('#picker-cancel')).toHaveText('Cancel');
  await expect(page.locator('#lbl-theme')).toHaveText('Theme');
  const outsideSettings = await page.evaluate(() => {
    const body = (document.body.cloneNode(true) as HTMLElement);
    body.querySelector('#settings')?.remove();
    return body.textContent ?? '';
  });
  expect(outsideSettings).not.toMatch(/theme/i);
  await expect(page.locator('body')).not.toContainText(/topic/i);
});

// The boot gate holds the first paint until the board is laid out. The inline script's own timeout
// opens it when main.ts never arrives, so a degraded page is never a blank one.
test('the boot gate opens even when the module never loads', async ({ page }) => {
  await blockServiceWorker(page);
  await page.route(ENTRY, route => route.abort());
  await page.goto('/?seed=1&subject=nature/birds');
  await expect(page.locator('#app')).toBeHidden();
  await expect(page.locator('#app')).toBeVisible({ timeout: 8000 });
  await expect(page.locator('#subject')).toHaveText('Loading…');
});

// A failed deal opens the gate from boot()'s finally, so the reason shows at once. The timeout is well
// under the inline script's 3s fallback, which would pass this on its own.
test('the boot gate opens when the deal fails, showing the reason', async ({ page }) => {
  await blockServiceWorker(page);
  await page.route(lazyChunk('subjects', 'nature'), route => route.abort());
  await page.goto('/?seed=1&subject=nature/birds');
  await expect(page.locator('#app')).toBeVisible({ timeout: 1500 });
  await expect(page.locator('#subject')).toHaveText('Offline');
});
