import { test, expect } from '@playwright/test';

import type { Page } from '@playwright/test';

// The miniatures are read off the live stylesheet; a cached copy must not stand in for it.
test.use({ serviceWorkers: 'block' });

async function openPage(page: Page) {
  await page.locator('#appearance').click();
  await page.locator('#settings-theme').click();
  await expect(page.locator('#settings-themepage')).toBeVisible();
}

/** The root's tokens a miniature is drawn with, in the look the page is in. */
const rootTokens = (page: Page, keys: string[]): Promise<Record<string,string>> => page.evaluate((keys) => {
  const cs = getComputedStyle(document.documentElement);
  return Object.fromEntries(keys.map(k => [k, cs.getPropertyValue(`--${k}`).trim()]));
}, keys);

test('Dark mode is on the Theme page alone, over a swatch per theme of two halves, the current one focused', async ({ page }) => {
  await page.goto('/?seed=1&subject=space/jupiter');
  await page.locator('#appearance').click();
  await expect(page.locator('#settings .darkswitch')).toHaveCount(1);
  await expect(page.locator('#settings-body .darkswitch')).toHaveCount(0);
  await page.locator('#settings-theme').click();
  await expect(page.locator('#settings-body')).toBeHidden();
  await expect(page.locator('#theme-dark')).toHaveAccessibleName('Dark mode');
  await expect(page.locator('#theme-dark')).toHaveRole('switch');
  await expect(page.locator('#theme-dark')).toBeChecked();
  await expect(page.locator('#theme-tiles')).toHaveRole('radiogroup');
  await expect(page.locator('#theme-tiles .swatch')).toHaveCount(14);
  await expect(page.locator('#theme-tiles input[type="radio"]')).toHaveCount(28);
  await expect(page.locator('.half[data-look="cardtable/light"] input')).toHaveAccessibleName('Card table Light');
  await expect(page.locator('.swatch[data-swatch="cardtable"] .swatchname')).toHaveText('Card table');
  await expect(page.locator('.half[data-look="phosphor/dark"] input')).toBeFocused();
  await expect(page.locator('.half[data-look="phosphor/dark"] input')).toBeChecked();
  // Wide enough that each half is a picture, both halves side by side, two swatches to a row.
  const halves = await page.locator('.half').evaluateAll(hs => hs.map(h => h.getBoundingClientRect()).map(r => ({ x: r.x, y: r.y, w: r.width, h: r.height })));
  for (const r of halves) {
    expect(r.w).toBeGreaterThanOrEqual(70);
    expect(r.h).toBeGreaterThanOrEqual(90);
  }
  expect(halves[1].x).toBeGreaterThan(halves[0].x);
  expect(halves[1].y).toBe(halves[0].y);
  expect(halves[2].y, 'the second theme shares the first row').toBe(halves[0].y);
  expect(halves[4].y, 'the third starts the second row').toBeGreaterThan(halves[0].y);
  expect((await page.locator('#theme-dark').boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(30);
  expect((await page.locator('.themedark').boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  // Every id in the page once, now that both pages' markup is in.
  const dupes = await page.evaluate(() => {
    const ids = [...document.querySelectorAll('[id]')].map(e => e.id);
    return ids.filter((id, i) => ids.indexOf(id) !== i);
  });
  expect(dupes).toEqual([]);
});

test('a half picks its theme in its flavour, Dark mode keeps the theme, and both are remembered', async ({ page }) => {
  await page.goto('/?seed=1&subject=space/jupiter');
  await openPage(page);
  await page.locator('.half[data-look="grove/light"]').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'grove');
  await expect(page.locator('html')).toHaveAttribute('data-appearance', 'light');
  await expect(page.locator('#theme-dark')).not.toBeChecked();
  await page.locator('.half[data-look="comic/dark"]').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'comic');
  await expect(page.locator('html')).toHaveAttribute('data-appearance', 'dark');
  await expect(page.locator('#theme-dark')).toBeChecked();
  await page.locator('#theme-dark').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'comic');
  await expect(page.locator('html')).toHaveAttribute('data-appearance', 'light');
  await expect(page.locator('.half[data-look="comic/light"] input')).toBeChecked();
  await expect(page.locator('#settings-themepage')).toBeVisible();   // stays, to compare others
  await page.locator('#theme-back').click();
  await expect(page.locator('#settings-theme')).toBeFocused();
  await expect(page.locator('#settings-theme')).toHaveAccessibleName('Theme Comic');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'comic');
  await expect(page.locator('html')).toHaveAttribute('data-appearance', 'light');
  await openPage(page);
  await expect(page.locator('.half[data-look="comic/light"] input')).toBeChecked();
  await expect(page.locator('#theme-dark')).not.toBeChecked();
  await page.keyboard.press('Escape');
  await expect(page.locator('#settings')).toBeHidden();
});

test('the arrow keys move through the halves and pick as they go', async ({ page }) => {
  await page.goto('/?seed=1&subject=space/jupiter');
  await openPage(page);
  await expect(page.locator('.half[data-look="phosphor/dark"] input')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.half[data-look="arcade/light"] input')).toBeFocused();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'arcade');
  await expect(page.locator('html')).toHaveAttribute('data-appearance', 'light');
  // The checked half is ringed in the page's accent, and the focused one outlined.
  const mini = page.locator('.half[data-look="arcade/light"] .mini');
  expect(await mini.evaluate(c => getComputedStyle(c).outlineStyle)).toBe('solid');
  expect(await mini.evaluate(c => getComputedStyle(c).boxShadow)).toMatch(/0px 0px 0px 3px inset/);
});

// The miniatures are drawn by the look's own tokens: the half carries them under their own names,
// and they are the root's when the page wears that look.
test('each half wears its look\'s own tokens, so its board shows that theme\'s shape', async ({ page }) => {
  await page.goto('/?seed=1&subject=space/jupiter');
  await openPage(page);
  const before = await page.evaluate(() => ({ ...document.documentElement.dataset }));
  const keys = ['bg', 'surface', 'card-edge', 'card-shadow', 'float-r', 'radius-pill', 'board-texture'];
  const shown = await page.locator('.half').evaluateAll((hs, keys) => hs.map(h => {
    const cs = getComputedStyle(h.querySelector('.mini') as Element);
    return [(h as HTMLElement).dataset.look, Object.fromEntries(keys.map(k => [k, cs.getPropertyValue(`--${k}`).trim()]))];
  }), keys) as [string, Record<string,string>][];
  // Reading them left the page in its own look.
  expect(await page.evaluate(() => ({ ...document.documentElement.dataset }))).toEqual(before);
  expect(new Set(shown.map(([, t]) => JSON.stringify(t))).size, 'every look its own').toBe(shown.length);
  // Shapes, not just colours: the themes' boards differ in corners, edges and shadows.
  expect(new Set(shown.map(([, t]) => t['float-r'])).size).toBeGreaterThanOrEqual(10);
  expect(new Set(shown.map(([, t]) => t['card-edge'].replace(/(#|rgb)[^ ]*$/, ''))).size).toBeGreaterThanOrEqual(6);
  for (const look of ['phosphor/light', 'sticker/dark', 'scratchpad/light', 'cardtable/dark']) {
    await page.locator(`.half[data-look="${look}"]`).click();
    expect(Object.fromEntries(shown)[look], look).toEqual(await rootTokens(page, keys));
  }
  // The board in miniature takes them: a Sticker board has its thick edge and hard shadow.
  const board = await page.locator('.half[data-look="sticker/light"] .miniboard').evaluate(b => {
    const cs = getComputedStyle(b);
    return { edge: cs.borderTopWidth, shadow: cs.boxShadow };
  });
  expect(board.edge).toBe('3px');
  expect(board.shadow).toMatch(/5px 5px 0px/);
});

// Each theme shapes the game, not only its colours: its own corners, edges and texture reach the
// pieces and the board, and Beads take its bead shape. Edge to edge, the pieces are square on every
// shape, so the corners are the Undo toast's over the dock, and the leaf's tighter one the token's.
test('a theme shapes the pieces and the board', async ({ page }) => {
  await page.goto('/?seed=1&subject=space/jupiter');
  await page.locator('.cell').first().waitFor();
  const look = async (t: string) => {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, t);
    return page.evaluate(() => {
      const box = (s: string) => getComputedStyle(document.querySelector(s) as Element);
      return { r: box('#toast').borderTopLeftRadius, r2: box(':root').getPropertyValue('--float-r2').trim(), edge: box('#side').borderTopStyle,
        width: box('#dock').borderTopWidth, texture: box('#gridbox').backgroundImage, shadow: box('#gridbox').boxShadow };
    });
  };
  const poster = await look('poster'), sticker = await look('sticker'), scratch = await look('scratchpad'), grove = await look('grove');
  expect(poster.r).toBe('0px');
  expect(poster.shadow).toMatch(/0px -7px 0px/);
  expect(sticker.r).toBe('28px');
  expect(sticker.width).toBe('3px');
  expect(sticker.shadow).toMatch(/5px 5px 0px/);
  expect(scratch.edge).toBe('dashed');
  expect(scratch.texture).toContain('linear-gradient');
  expect(grove.r).toBe('34px');
  expect(grove.r2, 'a leaf: its other corners tighter').toBe('10px');
});
