import { test, expect } from '@playwright/test';
import { findAndDrag, leaveHidden, dragCells, openBoard, skipAhead, blockServiceWorker, lazyChunk, controlled, painted, goOnline, setHidden, controlledBoard } from './helpers.js';
import { buildPuzzle, runKey, spanOf } from '../../src/puzzle.js';
import { makeRng } from '../../src/rng.js';
import { PRESETS } from '../../src/layout.js';
import { WORDS } from '../../src/subjects/home.js';

// Winning shows the card on a 700ms timer. A new game dealt inside that window, here through the
// picker, must not get the stale card dropped over its grid, where it would swallow every pointer event.
test('starting a new game during the win delay leaves the board playable', async ({ page }) => {
  await page.clock.install();
  await openBoard(page, '/?seed=1&subject=nature/birds');
  const [last] = await leaveHidden(page);
  // Time stands still from here, so the new game really does start inside the 700ms window.
  await page.clock.pauseAt(Date.now() + 1000);
  await findAndDrag(page, last);   // the winning find

  await page.locator('#catbtn').click();   // inside the 700ms window
  await page.locator('#picker-select').selectOption('nature');
  await page.locator('#picker-start').click();
  await skipAhead(page, 1200);             // let any stale timer fire

  const total = await page.locator('.w').count();
  await expect(page.locator('#win')).toBeHidden();
  await expect(page.locator('#count')).toContainText(`0 of ${total} found`);

  // The symptom is a dead board, so prove it still accepts input.
  const any = (await page.locator('.w').first().textContent() as string);
  await findAndDrag(page, any.toUpperCase());
  await expect(page.locator('#count')).toContainText(`1 of ${total} found`);
});

// A save naming a subject the catalog no longer has, or a board no size can rebuild, is dropped for
// a new deal rather than showing "Unavailable" on every launch.
for (const [what, save] of ([
  ['a retired subject', { seed: 1, subjectId: 'nature/retired-subject', size: 10, count: 8, found: [] }],
  ['an impossible board', { seed: 1, subjectId: 'nature/birds', size: 0, count: 12, found: [] }],
] as [string, object][])) test(`a save naming ${what} gives way to a new deal`, async ({ page }) => {
  await page.addInitScript((s) => localStorage.setItem('wordfinder-save-v1', JSON.stringify(s)), save);
  await page.goto('/');
  await expect(page.locator('.cell').first()).toBeVisible();
  await expect(page.locator('#subject')).not.toHaveText(/^(Offline|Unavailable|Loading…)$/);
});

// A diagonal drag selects the cells it crosses, not its Euclidean length: a k-cell diagonal spans
// k*sqrt(2).
test('a diagonal drag selects exactly the cells under the pointer', async ({ page }) => {
  // Pinned: this only exercises grid geometry.
  await openBoard(page, '/?subject=nature/birds');
  const len = await page.evaluate(() => {
    const gb = document.getElementById('gridbox');
    if (!gb) throw new Error('missing #gridbox');
    const r = (document.getElementById('letters') as HTMLElement).getBoundingClientRect();
    const n = Math.round(Math.sqrt(document.querySelectorAll('.cell').length));
    const cell = r.width / n;
    const pt = (x: number, y: number): { x: number; y: number; } => ({ x: r.left + (x + 0.5) * cell, y: r.top + (y + 0.5) * cell });
    const a = pt(0, 0), b = pt(3, 3);
    const ev = (t: string, p: { x: number; y: number; }): boolean => gb.dispatchEvent(new PointerEvent(t, {
      clientX: p.x, clientY: p.y, bubbles: true, pointerId: 1, isPrimary: true,
    }));
    ev('pointerdown', a);
    ev('pointermove', b);
    // The live selection pill spans (cells-1)*cell + height. Recover the cell count.
    const pill = (document.querySelector('#pills .pill') as HTMLElement | null);
    if (!pill) throw new Error('missing .pill');
    // Computed: styles.css sizes a pill from its run in cells.
    const h = parseFloat(getComputedStyle(pill).height);
    const w = parseFloat(getComputedStyle(pill).width);
    ev('pointerup', b);
    return Math.round((w - h) / (cell * Math.SQRT2)) + 1;
  });
  expect(len).toBe(4);   // (0,0)..(3,3) inclusive
});

// Offline, a missing script fails as a network error, never as index.html: only the NavigationRoute
// serves the page. Offline, since a 404 would be a response, which never reaches a fallback.
test('the service worker only falls back to index.html for navigations', async ({ page, context }) => {
  await page.goto('/');
  // Without control the offline fetch below rejects natively and proves nothing about the worker.
  expect(await page.evaluate(controlled)).toBe(true);

  await context.setOffline(true);
  let result: { rejected: false; text: string; }|{ rejected: true; message: string; };
  try {
    result = await page.evaluate(async () => {
      try {
        const res = await fetch('./definitely-not-here.js');
        return { rejected: false, text: (await res.text()).slice(0, 40) };
      } catch (err) {
        return { rejected: true, message: String(err) };
      }
    });
  } finally {
    await context.setOffline(false);
  }

  // Unmatched by any route, the request goes to the network and rejects offline. With a catch
  // handler serving the page, it would resolve with the precached index.html instead.
  const cameBackAsIndexHtml = !result.rejected && result.text.includes('<!DOCTYPE html>');
  expect(cameBackAsIndexHtml).toBe(false);
  expect(result.rejected).toBe(true);
});

// A first visit deals before the worker controls the page, and the next launch offline still has
// that board's word pool and its background.
test('the board and background from a first visit come back offline', async ({ page, context }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('wordfinder-settings-v1')) localStorage.setItem('wordfinder-settings-v1', JSON.stringify({ art: 'drift' }));
  });
  await openBoard(page, '/');
  const letters = await page.locator('#letters').textContent();
  const drawn = page.locator('#bg canvas');
  await expect(drawn).not.toHaveCount(0);
  expect(await page.evaluate(controlled)).toBe(true);
  await expect.poll(() => page.evaluate(async () => {
    const paths: string[] = [];
    for (const r of await (await caches.open('wordfinder-lazy')).keys()) paths.push(new URL(r.url).pathname);
    return paths.some(p => p.startsWith('/assets/lazy/backgrounds/drifting-icons-')) && paths.some(p => p.startsWith('/assets/lazy/icons/'))
      && paths.some(p => p.startsWith('/assets/lazy/subjects/'));
  })).toBe(true);
  // Offline for the worker as well: once the page reloads, context.setOffline no longer holds back
  // the worker's own requests.
  await context.route('**/*', (route) => route.abort());
  await page.reload();
  await page.locator('.cell').first().waitFor();
  expect(await page.locator('#letters').textContent()).toBe(letters);
  await expect(drawn).not.toHaveCount(0);
  // Its icons too, not only an empty canvas.
  await expect.poll(() => painted(page)).toBe(true);
});

// Each category's drawings are one file, so any subject of a category played online shows its
// icons offline.
test('another subject of a category played online shows its icons offline', async ({ page, context }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('wordfinder-settings-v1')) localStorage.setItem('wordfinder-settings-v1', JSON.stringify({ bgmode: 'manual', art: 'drift' }));
  });
  await controlledBoard(page, '/?subject=animals/dogs');
  await expect.poll(() => painted(page)).toBe(true);
  await context.route('**/*', (route) => route.abort());
  await page.goto('/?subject=animals/bats');
  await expect(page.locator('#subject')).toHaveText('Bats');
  await expect.poll(() => painted(page)).toBe(true);
});

// An update leaves an open page on the old build's modules, which can lack a background, so the page
// reloads when next hidden: not before an update, and not over Settings or an Undo offer.
test('a page an update took over reloads when next hidden, keeping its board', async ({ page }) => {
  await controlledBoard(page);
  const letters = await page.locator('#letters').textContent();
  /** Hidden and shown again; whether the page is still the one marked. */
  const stays = async () => {
    await setHidden(page, true);
    await page.waitForTimeout(500);   // a reload, had one started, would have begun
    const same = await page.evaluate(() => (window as any).mark === 1);
    await setHidden(page, false);
    return same;
  };
  await page.evaluate(() => { (window as any).mark = 1; });
  expect(await stays(), 'no update yet').toBe(true);
  // A deploy's new worker: another script URL installs even with the same bytes.
  await page.evaluate(async () => {
    const changed = new Promise(r => navigator.serviceWorker.addEventListener('controllerchange', r, { once: true }));
    await navigator.serviceWorker.register('./sw.js?update=1');
    await changed;
  });
  await page.click('#appearance');
  expect(await stays(), 'Settings is open').toBe(true);
  await page.keyboard.press('Escape');
  // A one-click deal over a find keeps the board only in memory, for Undo.
  await findAndDrag(page, (await page.locator('.w').first().textContent() as string).toUpperCase());
  await page.locator('#newbtn').click();
  await expect(page.locator('#toast-undo')).toBeVisible();
  expect(await stays(), 'Undo is offered').toBe(true);
  await page.locator('#toast-undo').click();
  await expect(page.locator('#toast')).toBeHidden();
  const reloaded = page.waitForEvent('load');
  await setHidden(page, true);
  await reloaded;
  await page.locator('.cell').first().waitFor();
  expect(await page.evaluate(() => (window as any).mark)).toBeUndefined();
  expect(new URL(page.url()).search, 'a pinned subject would deal over the save').toBe('');
  expect(await page.locator('#letters').textContent()).toBe(letters);
  await expect(page.locator('.w.done')).toHaveCount(1);
});

// A launch that could not put its save back offline tries again once the network returns, even
// with New game open; but a board the player deals while it loads is theirs, and stays.
test('a launch that failed offline is tried again online, and gives way to a board the player deals', async ({ page }) => {
  await blockServiceWorker(page);
  await openBoard(page, '/?seed=3&subject=nature/birds');
  const letters = await page.locator('#letters').textContent();
  const pool = lazyChunk('subjects', 'nature');
  await page.route(pool, (route) => route.abort());
  const offlineLaunch = async () => {
    await page.goto('/');
    await expect(page.locator('#subject')).toHaveText('Offline');
    await page.locator('#catbtn').click();
  };
  await offlineLaunch();
  await page.unroute(pool);
  await goOnline(page);
  await page.locator('#picker-cancel').click();
  await expect.poll(() => page.locator('#letters').textContent()).toBe(letters);
  // Again, with the save's pool slow this time, and Food dealt from New game meanwhile.
  await page.route(pool, (route) => route.abort());
  await offlineLaunch();
  await page.unroute(pool);
  let release: () => void = (): void => {};
  const held = new Promise((r) => { release = () => r(undefined); });
  await page.route(pool, async (route) => { await held; await route.continue(); });
  await goOnline(page);
  await page.locator('#picker-select').selectOption('food');
  await page.locator('#picker-start').click();
  await expect(page.locator('#category')).toHaveText('Food & Drink');
  release();
  await page.waitForTimeout(500);
  await expect(page.locator('#category')).toHaveText('Food & Drink');
});

// A save the launch could not put back offline is a game in progress too. New game warns before a
// deal replaces it, and the one-click button, with no board to keep for Undo, asks the same way.
test('a save waiting for the network is warned about before a new deal replaces it', async ({ page }) => {
  await blockServiceWorker(page);
  await openBoard(page, '/?seed=3&subject=nature/birds');
  await findAndDrag(page, String(await page.locator('.w').first().textContent()).toUpperCase());
  await page.route(lazyChunk('subjects', 'nature'), (route) => route.abort());
  await page.goto('/');
  await expect(page.locator('#subject')).toHaveText('Offline');
  for (const button of ['#catbtn', '#newbtn']) {
    await page.locator(button).click();
    await expect(page.locator('#picker')).toBeVisible();
    await expect(page.locator('#picker-warning')).toBeVisible();
    await page.locator('#picker-cancel').click();
  }
  await expect(page.locator('#subject')).toHaveText('Offline');
});

// A run that only spells a word (WOOD in HARDWOOD, or in the filler) finds nothing. The pinned puzzle
// is rebuilt in Node, since the DOM cannot say which of several readable runs is the placement.
test('a run that only spells a word does not find it', async ({ page }) => {
  const SEED = 0, SUBJECT = 'home/carpentry';
  await page.goto(`/?seed=${SEED}&subject=${SUBJECT}`);
  await page.waitForSelector('#letters .cell');

  const size = Math.round(Math.sqrt(await page.locator('.cell').count()));
  const shape = size === PRESETS.compact.size ? PRESETS.compact : PRESETS.full;
  const puzzle = buildPuzzle({
    name: 'carpentry', pool: WORDS[SUBJECT].split(','), rng: makeRng(SEED),
    size: shape.size, count: shape.count, mix: shape.mix,
  });
  // The board the page rendered must be the board we just rebuilt, or the rest is fiction.
  expect((await page.locator('.cell').allTextContents()).join('')).toBe(puzzle.cells.join(''));

  const placed = new Set(puzzle.placements.map((p) => runKey(shape.size, spanOf(p))));
  const ghost = findGhostRun(puzzle, shape.size, placed);
  if (!ghost) {
    // The compact 10x10 board draws 8 shorter words, so a pinned seed that ghosts on the
    // full board need not ghost here. Skipping is honest; asserting nothing would not be.
    test.skip(true, `no off-placement run on this ${shape.size}x${shape.size} board`);
    return;
  }
  const g = ghost;

  // Dragging the run that merely spells the word must do nothing at all.
  await dragCells(page, g);
  const total = await page.locator('.w').count();
  await expect(page.locator('#count')).toContainText(`0 of ${total} found`);
  await expect(page.locator('.w', { hasText: new RegExp(`^${g.word}$`, 'i') })).not.toHaveClass(/\bdone\b/);

  // And the word is still findable at its real placement.
  await findAndDrag(page, g.word);
  await expect(page.locator('#count')).toContainText(`1 of ${total} found`);
});

/** A straight run that reads one of the puzzle's words but is NOT that word's placement, or null.
 * @param placed run keys of the real placements */
function findGhostRun(puzzle: import('../../src/puzzle.js').Puzzle, size: number, placed: Set<string>): { word: string; x0: number; y0: number; x1: number; y1: number; }|null {
  const rev = (s: string) => s.split('').reverse().join('');
  for (const w of puzzle.words) {
    for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const x1 = x + dx * (w.length - 1), y1 = y + dy * (w.length - 1);
          if (x1 < 0 || x1 >= size || y1 < 0 || y1 >= size) continue;
          let s = '';
          for (let i = 0; i < w.length; i++) s += puzzle.cells[(y + dy * i) * size + (x + dx * i)];
          if (s !== w && rev(s) !== w) continue;
          if (!placed.has(runKey(size, { x0: x, y0: y, x1, y1 }))) return { word: w, x0: x, y0: y, x1, y1 };
        }
      }
    }
  }
  return null;
}

