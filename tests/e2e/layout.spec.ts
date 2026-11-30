import { test, expect } from '@playwright/test';

import type { Page } from '@playwright/test';

import { DEVICES, OTHER_SHAPES, applyInsets, edges, frames, measure } from '../viewport.js';
import { openBoard, findAndDrag } from './helpers.js';
import { buildPuzzle, spanOf } from '../../src/puzzle.js';
import { makeRng } from '../../src/rng.js';
import { PRESETS } from '../../src/layout.js';
import { WORDS } from '../../src/subjects/nature.js';

for (const d of DEVICES) {
  test.describe(`${d.name} (${d.w}x${d.h})`, () => {
    // Set here, not with setViewportSize() inside the test: the preset is resolved
    // during boot, and a viewport applied after goto() would measure every phone
    // against a desktop board.
    test.use({ viewport: { width: d.w, height: d.h } });

    test('layout fits', async ({ page }) => {
      // Pinned so the shape under test is the only variable: a random deal would vary
      // the longest word and the subject-name length, both of which move the layout.
      await applyInsets(page, d);
      await openBoard(page, '/?subject=nature/birds');
      const m = await measure(page);

      expect(m.offscreenWords, `words off screen: ${m.offscreenWords.join(', ')}`).toHaveLength(0);
      // All four edges. The left one is checked nowhere else and cannot be scrolled
      // to -- a centring change once put a board's whole first column out there and
      // every one of these tests still passed.
      expect(m.offscreenCells, 'grid cells off screen').toBe(0);
      expect(m.overlap, 'the board runs over the title card, the words or the dock').toBe(0);
      expect(m.cardOverlap, 'the title card, the words and the dock run into one another').toBe(0);
      expect(m.offscreenKeys, `off screen: ${m.offscreenKeys.join(', ')}`).toHaveLength(0);
      expect(m.wordsOutside, `words out of their band: ${m.wordsOutside.join(', ')}`).toHaveLength(0);
      expect(m.underKey, `words under New game: ${m.underKey.join(', ')}`).toHaveLength(0);
      expect(m.gridOverflowY, 'grid extends below the viewport').toBeLessThanOrEqual(0);
      expect(m.gridOverflowX, 'grid extends past the right edge').toBeLessThanOrEqual(0);
      expect(m.clippedY, 'content clipped vertically by #app').toBe(0);
      expect(m.clippedX, 'content clipped horizontally by #app').toBe(0);
    });

    // Edge to edge (owner 2026-11-30: "make sure all devices have it edge to edge"): no background shows
    // between the pieces and the screen's edges, or between pieces past their 4px seam, with the
    // shape's safe areas set (Chromium; WebKit checks the shape without them). A long name, which
    // takes the rail's title card to two lines, moves nothing. And nothing is cut off (owner, same day:
    // "the edges of borders are cutoff"): no edge runs off the screen, nothing sits past the display's
    // rounded corners, under an inset or on the home indicator. Every theme: frames-themes.mjs.
    test('edge to edge', async ({ page }) => {
      await applyInsets(page, d);
      for (const subject of ['nature/birds', 'history/industrial-revolution']) {
        await openBoard(page, `/?seed=1&subject=${subject}`);
        await page.evaluate(() => document.fonts.ready);
        const off = Object.entries((await edges(page)).gaps).filter(([, v]) => Math.abs(v) > 0.5);
        expect(off.map(([k, v]) => `${k}: ${v}px`), `${subject}: background showing`).toEqual([]);
        expect(await frames(page, d), `${subject}: cut off or clipped`).toEqual([]);
      }
    });

    // New game rises out of the dock: the Undo toast, just above the dock, stays clear of it and its ring.
    test('the Undo toast clears New game', async ({ page }) => {
      await openBoard(page, '/?subject=nature/birds');
      const gap = await page.evaluate(() => {
        const toast = document.getElementById('toast') as HTMLElement;
        toast.hidden = false;
        (document.getElementById('toast-msg') as HTMLElement).textContent = 'New puzzle';
        return (document.querySelector('#newbtn .ico') as HTMLElement).getBoundingClientRect().top - 4 - toast.getBoundingClientRect().bottom;
      });
      expect(gap, 'the toast covers New game').toBeGreaterThanOrEqual(0);
    });

    // A long subject name takes a second line and makes the header taller; New game stays where a
    // short name leaves it rather than riding down with the centre.
    test('New game stays put whatever the subject name\'s length', async ({ page }) => {
      const at = async (subject: string) => {
        await openBoard(page, `/?seed=1&subject=${subject}`);
        await page.evaluate(() => document.fonts.ready);
        return page.locator('#newbtn').evaluate(el => el.getBoundingClientRect().top);
      };
      const short = await at('animals/frogs'), long = await at('tech/artificial-intelligence');
      expect(long).toBeCloseTo(short, 0);
    });

    // A name is set no larger than its column holds: whole on one line, or where the rail lets it
    // wrap, its longest word, which a two-line clamp would otherwise cut mid-letter (WebKit) or
    // ellipsize. The column is narrowest at a full count and during a level, so both are on.
    test('the subject name is never cut, with the count at 12/12 and a level tag', async ({ page }) => {
      for (const subject of ['places/neighborhoods', 'jobs/photographers', 'music/woodwind-instruments']) {
        await openBoard(page, `/?seed=1&subject=${subject}`);
        await page.evaluate(() => document.fonts.ready);
        const cut = await page.evaluate(() => {
          const count = document.getElementById('count') as HTMLElement, tag = document.getElementById('leveltag') as HTMLElement;
          count.textContent = '12/12'; tag.textContent = 'Level 1288'; tag.hidden = false;
          const el = document.getElementById('subject') as HTMLElement, box = el.getBoundingClientRect(), text = el.firstChild as Text;
          const name = text.data, range = document.createRange();
          return [...name.matchAll(/\S+/g)].filter((m) => {
            range.setStart(text, m.index); range.setEnd(text, m.index + m[0].length);
            const rects = [...range.getClientRects()].filter((r) => r.width > 0);
            return rects.length !== 1 || rects[0].right > box.right + 0.5 || rects[0].bottom > box.bottom + 0.5;
          }).map((m) => m[0]);
        });
        expect(cut, `${subject}: cut ${cut.join(', ')}`).toHaveLength(0);
      }
    });

    // One 13x13 board of 12 words on every device (owner 2026-11-30). Asserted per device because
    // "the layout fits" passes just as well when the wrong board is on screen.
    test('deals the one board every device gets', async ({ page }) => {
      await page.goto('/?subject=nature/birds');   // pinned; see the note on the test above
      await expect(page.locator('.cell')).toHaveCount(169);
      await expect(page.locator('.w')).toHaveCount(12);
    });
  });
}

// Off the target list the square cannot fill both ways, so its glass fills the rest: still no background
// between the pieces and the screen's edges, and nothing off screen or overlapping.
for (const d of OTHER_SHAPES) {
  test(`no background showing at ${d.name} (${d.w}x${d.h}), off the target list`, async ({ page }) => {
    await page.setViewportSize({ width: d.w, height: d.h });
    await applyInsets(page, d);
    await openBoard(page, '/?seed=1&subject=history/industrial-revolution');
    await page.evaluate(() => document.fonts.ready);
    const e = await edges(page);
    const off = Object.entries(e.gaps).filter(([k, v]) => !e.cells.includes(k) && Math.abs(v) > 0.5);
    expect(off.map(([k, v]) => `${k}: ${v}px`), 'background showing').toEqual([]);
    const m = await measure(page);
    expect(m.offscreenCells + m.offscreenWords.length + m.wordsOutside.length + m.underKey.length + m.overlap + m.cardOverlap,
      JSON.stringify(m)).toBe(0);
  });
}

// The layout is styles.css alone, so turning a phone re-fits the board with no script: the cells on
// screen are still the ones dealt, and nothing on the board carries a size of its own.
test('a turn re-fits the board with no script', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await openBoard(page, '/?subject=nature/birds');
  const before = await page.locator('#gridbox').boundingBox();
  expect(before?.x, 'upright, the board is the full width').toBe(0);
  expect(before?.width).toBe(390);
  await page.locator('.cell').first().evaluate(el => el.setAttribute('data-dealt', ''));
  await page.setViewportSize({ width: 844, height: 390 });
  const m = await measure(page);
  expect(m.offscreenWords, `words off screen: ${m.offscreenWords.join(', ')}`).toHaveLength(0);
  expect(m.offscreenCells, 'grid cells off screen').toBe(0);
  expect(m.clippedY + m.clippedX, 'content clipped by #app').toBe(0);
  expect(m.overlap, 'the board runs over the rail').toBe(0);
  // Landscape: the board is the phone's full height but the 4px seams above and below it, beside the rail.
  expect(m.grid).toBe(390 - 8);
  expect((await page.locator('#gridbox').boundingBox())?.y).toBe(4);
  expect(before?.y).toBeGreaterThan(0);
  await expect(page.locator('.cell[data-dealt]')).toHaveCount(1);
  expect(await page.locator('#gridbox, #letters, .cell').evaluateAll(els => els.filter(e => e.getAttribute('style')).length)).toBe(0);
});

// A phone dealt 10x10 before every device dealt 13x13 (2026-11-30): its saved game comes back at
// 10x10, finds and all, and plays to its end there; the next deal is 13x13.
test('a 10x10 board saved before one board for all plays out at 10x10, and the next deal is 13x13', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 659 });
  const { size, count, mix } = PRESETS.compact;
  const puzzle = buildPuzzle({ name: 'birds', pool: WORDS['nature/birds'].split(','), rng: makeRng(7), size, count, mix });
  const first = puzzle.placements[0];
  const save = { seed: 7, subjectId: 'nature/birds', size, count, cells: puzzle.cells.join(''), placements: puzzle.placements,
    found: [{ word: first.word, ...spanOf(first) }] };
  await page.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('wordfinder-save-v1', s); sessionStorage.setItem('seeded', '1'); } }, JSON.stringify(save));
  await openBoard(page, '/');
  await expect(page.locator('.cell')).toHaveCount(100);
  expect((await page.locator('.cell').allTextContents()).join('')).toBe(puzzle.cells.join(''));
  await expect(page.locator('.w')).toHaveCount(8);
  await expect(page.locator('.w.done')).toHaveCount(1);
  // It plays: a drag on it finds a word, and the find survives a reload.
  await findAndDrag(page, puzzle.placements[1].word);
  await expect(page.locator('.w.done')).toHaveCount(2);
  await page.reload();
  await expect(page.locator('.cell')).toHaveCount(100);
  await expect(page.locator('.w.done')).toHaveCount(2);
  const m = await measure(page);
  expect(m.offscreenCells + m.offscreenWords.length + m.clippedY + m.clippedX, 'the old board fits too').toBe(0);
  await page.locator('#newbtn').click();
  await expect(page.locator('.cell')).toHaveCount(169);
  await expect(page.locator('.w')).toHaveCount(12);
});

// An iPad Home Screen app opens in a window still growing to the screen, and iPadOS scales the
// frame on screen until the page lays out again, so a board shown at launch opened zoomed in.
// WebKit only: Chromium's `screen` mirrors the viewport, so it cannot hold a screen apart from it.
test.describe('Home Screen launch', () => {
  test.skip(({ browserName }) => browserName !== 'webkit', 'needs a screen apart from the viewport');
  test.use({ viewport: { width: 590, height: 410 } });

  /** Pretends to be a Home Screen app on an 820x1180 iPad, as iOS reports its screen held either
   * way, and times when the curtain lifts. */
  async function launch(page: Page, screen: { w: number; h: number; } = { w: 820, h: 1180 }): Promise<void> {
    await page.addInitScript((s) => {
      Object.defineProperty(Navigator.prototype, 'standalone', { get: () => true });
      Object.defineProperty(Screen.prototype, 'width', { get: () => s.w });
      Object.defineProperty(Screen.prototype, 'height', { get: () => s.h });
      const w = (window as any);
      new MutationObserver(() => {
        if (!document.documentElement.hasAttribute('data-booting') && !w.liftedAt) {
          w.liftedAt = performance.now();
          w.liftedWidth = innerWidth;
        }
      }).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-booting'] });   // no <html> yet
    }, screen);
    await page.goto('/?subject=nature/birds');
    await page.locator('.cell').first().waitFor({ state: 'attached' });
  }
  const lifted = (page: Page) => page.evaluate(() => (window as any).liftedAt || 0);

  test('shows the board only once the window fills the screen, laid out for it', async ({ page }) => {
    await launch(page);
    expect(await lifted(page), 'curtain lifted while the window was still growing').toBe(0);
    const grownAt = await page.evaluate(() => performance.now());
    await page.setViewportSize({ width: 1180, height: 820 });
    await page.waitForFunction(() => (window as any).liftedAt);
    const at = await page.evaluate(() => ({ t: (window as any).liftedAt, w: (window as any).liftedWidth }));
    expect(at.w).toBe(1180);
    // Well inside the 500ms quiet wait: filling the screen lifts it, not the timer.
    expect(at.t - grownAt).toBeLessThan(200);
    const m = await measure(page);
    expect(m.gridOverflowY, 'grid extends below the viewport').toBeLessThanOrEqual(0);
    expect(m.offscreenCells, 'grid cells off screen').toBe(0);
  });

  test('a window that settles short of the screen still shows', async ({ page }) => {
    await launch(page);
    await page.waitForFunction(() => (window as any).liftedAt, null, { timeout: 1000 });
    const at = await page.evaluate(() => ({ t: (window as any).liftedAt, w: (window as any).liftedWidth }));
    expect(at.w).toBe(590);
    await expect(page.locator('.cell')).toHaveCount(169);   // the iPad's board, so the wait was the iPad's
  });

  test('an iPhone Home Screen app shows its board at once, as before', async ({ page }) => {
    await launch(page, { w: 390, h: 844 });
    expect(await lifted(page), 'curtain still up once the board was dealt').toBeGreaterThan(0);
  });
});
