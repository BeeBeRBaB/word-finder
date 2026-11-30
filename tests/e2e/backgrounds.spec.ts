import { test, expect } from '@playwright/test';
import { openBoard, handPickedBackground, findAndDrag, pickBackground, lazyChunk, lazyChunkPath } from './helpers.js';
import { BACKGROUNDS, findBackground, resolveBackground } from '../../src/backgrounds.js';
import { MOTIONS } from '../../src/backgrounds/subject-motion.js';
import { GLASS_SHARES } from '../../src/glass-shares.js';
import { STYLES } from '../../src/settings.js';
import { motionFor } from '../../src/backgrounds/icon-scene.js';

import type { Page } from '@playwright/test';

// The animated modules load on first use; a cached copy must not stand in for the one under test.
test.use({ serviceWorkers: 'block' });

/** Whether the canvas in `sel` has anything drawn on it. */
const painted = (page: Page, sel: string) => page.locator(sel).evaluate(c => {
  const cv = (c as HTMLCanvasElement);
  return !!cv.getContext('2d')?.getImageData(0, 0, cv.width, cv.height).data.some((v, i) => i % 4 === 3 && v > 0);
});

async function openPage(page: Page) {
  await page.locator('#appearance').click();
  await page.locator('#settings-bg').click();
  await expect(page.locator('#settings-bgpage')).toBeVisible();
}
/** A theme in a flavour (`theme/flavour`), through that half of its swatch on the Theme page,
 * whether or not the page is showing. */
const wearLook = (page: Page, look: string) => page.evaluate((look) => {
  (document.querySelector(`#theme-tiles input[value="${look}"]`) as HTMLInputElement).click();
}, look);
const setMode = (page: Page, mode: string) => page.locator('#settings-bgmode').selectOption(mode);
/** The background showing, as the Settings row names it. */
const checked = async (page: Page): Promise<string> => {
  const name = await page.locator('#settings-bg-now .bgname').textContent();
  return BACKGROUNDS.find(b => b.name === name)?.id ?? '';
};
/** Whether the page draws a background. */
const drawn = (page: Page) => page.evaluate(() => !!document.querySelector('#bg > *'));
/** @returns the saved board */
const saved = (page: Page): Promise<{ seed: number; bg?: string; }> => page.evaluate(() => JSON.parse(localStorage.getItem('wordfinder-save-v1') ?? '{}'));
/** Rewrite the saved board's Random pick; undefined drops it, as a save from before it had one. */
const resave = (page: Page, bg: string|undefined) => page.evaluate((bg) => {
  const save = JSON.parse(localStorage.getItem('wordfinder-save-v1') ?? '{}');
  localStorage.setItem('wordfinder-save-v1', JSON.stringify({ ...save, bg }));
}, bg);
test('the Background page has the mode, and under Manual a dropdown of every background', async ({ page }) => {
  await page.goto('/?seed=1&subject=space/jupiter');
  await openPage(page);
  await expect(page.locator('#settings-body')).toBeHidden();
  // Focus lands on the title, not the mode's select, which an iPhone would open at once.
  await expect(page.locator('#bg-title')).toBeFocused();
  // A new player: each theme's own background, and no dropdown.
  const mode = page.getByRole('combobox', { name: 'Choose' });
  await expect(mode.locator('option')).toHaveText(['Theme', 'Random', 'Manual']);
  await expect(mode).toHaveValue('theme');
  await expect(page.locator('#bgmode-note')).toHaveText('Each theme comes with its own background. Now: Galaxy.');
  // No switches on the page: no Area row, no Icons, the whole page always.
  await expect(page.locator('#settings-bgpage .seg')).toHaveCount(0);
  await expect(page.locator('#bg-manual')).toBeHidden();
  await mode.selectOption('manual');
  await expect(page.locator('#bgmode-note')).toHaveText('The one you pick shows with every game.');
  // Manual shows its stored pick, the default Drifting icons, and no Still choice or radio.
  await expect(page.getByRole('radio', { name: 'Still', exact: true })).toHaveCount(0);
  const drop = page.getByRole('button', { name: 'Background Drifting icons' });
  await expect(drop).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#settings-bg-now .bgname')).toHaveText('Drifting icons');
  // One menu with every registry entry, its pick checked and focused on opening.
  await drop.click();
  const menu = page.getByRole('radiogroup', { name: 'Background' });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('radio')).toHaveCount(BACKGROUNDS.length);
  await expect(page.locator('.bgtile')).toHaveCount(BACKGROUNDS.length);
  await expect(menu.getByRole('radio', { name: 'Drifting icons' })).toBeChecked();
  await expect(menu.getByRole('radio', { name: 'Drifting icons' })).toBeFocused();
  // The arrows move the pick within the menu and leave it open; Enter closes it on the dropdown.
  await page.keyboard.press('ArrowRight');
  const next = BACKGROUNDS[1];
  await expect(menu.getByRole('radio', { name: next.name, exact: true })).toBeChecked();
  await expect(menu).toBeVisible();
  await expect(page.locator('#settings-bg-now .bgname')).toHaveText(next.name);
  await page.keyboard.press('Enter');
  await expect(menu).toBeHidden();
  await expect(page.getByRole('button', { name: `Background ${next.name}` })).toBeFocused();
  // Escape closes the menu and not the pane.
  await page.keyboard.press('Enter');
  await expect(menu).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(page.locator('#settings-bgpage')).toBeVisible();
  // Every option, the dropdown and the select are 44px targets.
  await page.locator('#bgdrop').click();
  const heights = await page.locator('#bgmenu .bgtile, #settings-bgpage .bgdrop, #settings-bgpage select')
    .evaluateAll(ts => ts.map(t => t.getBoundingClientRect().height));
  expect(heights).toHaveLength(BACKGROUNDS.length + 2);
  for (const h of heights) expect(h).toBeGreaterThanOrEqual(44);
  // Each name shows whole, none cut short.
  expect(await page.locator('#bgmenu .bgname').evaluateAll(ns => ns.filter(n => n.scrollWidth > n.clientWidth).map(n => n.textContent))).toEqual([]);
});

test('Theme mode shows each theme\'s own background, in either flavour, and follows a change of theme', async ({ page }) => {
  await page.goto('/?seed=1&subject=space/jupiter');
  await expect(page.locator('#bg canvas')).toHaveCount(1);   // Phosphor's Galaxy, on the whole page
  await page.locator('#appearance').click();
  await expect(page.locator('#settings-bg')).toHaveAccessibleName('Background Galaxy Theme');
  await page.locator('#settings-theme').click();
  // Broadsheet's is Halftone.
  const halftone = page.waitForRequest(lazyChunk('backgrounds', 'halftone'));
  await wearLook(page, 'broadsheet/light');
  await halftone;
  await expect(page.locator('#bg canvas')).toHaveCount(1);
  const loaded = page.waitForRequest(lazyChunk('backgrounds', 'constellation'));
  await wearLook(page, 'graphite/dark');
  await loaded;
  await expect(page.locator('#bg canvas')).toHaveCount(1);
  await wearLook(page, 'graphite/light');
  await page.locator('#theme-back').click();
  await expect(page.locator('#settings-bg')).toHaveAccessibleName('Background Constellation Theme');
  await page.locator('#settings-bg').click();
  await expect(page.locator('#bgmode-note')).toHaveText('Each theme comes with its own background. Now: Constellation.');
});

test('a pick in the menu shows and closes it, and outlasts a new theme, Theme mode and a reload', async ({ page }) => {
  await page.goto('/?seed=1&subject=space/jupiter');
  await openPage(page);
  await setMode(page, 'manual');
  await pickBackground(page, 'snow');
  await expect(page.getByRole('radiogroup', { name: 'Background' })).toBeHidden();   // a pick by pointer closes the menu
  await expect(page.locator('#bg canvas')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Background Snowfall' })).toBeVisible();
  await page.locator('#bg-back').click();
  await expect(page.locator('#settings-bg')).toHaveAccessibleName('Background Snowfall');
  // A new theme leaves a Manual pick alone.
  await page.locator('#settings-theme').click();
  await wearLook(page, 'broadsheet/light');
  await page.locator('#theme-back').click();
  await expect(page.locator('#settings-bg')).toHaveAccessibleName('Background Snowfall');
  await expect(page.locator('#bg canvas')).toHaveCount(1);
  // Theme again shows the theme's own, and Manual keeps its pick for later.
  await page.locator('#settings-bg').click();
  await setMode(page, 'theme');
  await expect(page.locator('#bgmode-note')).toHaveText('Each theme comes with its own background. Now: Halftone.');
  await setMode(page, 'manual');
  await expect(page.getByRole('button', { name: 'Background Snowfall' })).toBeVisible();
  await pickBackground(page, 'constellation');
  await page.reload();
  await page.locator('#appearance').click();
  await expect(page.locator('#settings-bg')).toHaveAccessibleName('Background Constellation');
  await page.locator('#settings-bg').click();
  await expect(page.getByRole('button', { name: 'Background Constellation' })).toBeVisible();
});

// A player who had picked a still background before they were removed gets the theme's own.
test('a saved still pick shows the theme\'s own background', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('wordfinder-settings-v1',
    JSON.stringify({ bgmode: 'manual', art: 'illustrated', still: 'illustrated', moving: 'koi' })));
  await page.goto('/?seed=1&subject=space/jupiter');
  await expect(page.locator('#bg canvas')).toHaveCount(1);
  await page.locator('#appearance').click();
  await expect(page.locator('#settings-bg')).toHaveAccessibleName('Background Galaxy Theme');
});

test('Random picks again for every new game, and Undo and a reload keep the board\'s own pick', async ({ page }) => {
  await openBoard(page, '/');   // no ?seed=, so a reload puts the saved board back
  await openPage(page);
  await setMode(page, 'random');
  await expect(page.locator('#bgmode-note')).toHaveText(/^A new background with every game\. Now: /);
  const first = await checked(page);
  await expect.poll(() => drawn(page)).toBe(true);
  await page.locator('#bg-back').click();
  await expect(page.locator('#settings-bg')).toHaveAccessibleName(new RegExp(` Random$`));
  // Not a new theme or a resize: only a new game picks again.
  await page.locator('#settings-theme').click();
  await wearLook(page, 'arcade/light');
  await page.locator('#theme-back').click();
  await page.locator('#settings-bg').click();
  await page.setViewportSize({ width: 1100, height: 760 });
  expect(await checked(page)).toBe(first);
  await page.keyboard.press('Escape');

  const subject = await page.locator('#subject').textContent();
  await page.locator('#reveal').click();   // a board with a find is kept for Undo
  await expect(page.locator('#pills .pill')).toHaveCount(1);
  await page.locator('#newbtn').click();
  await expect(page.locator('#subject')).not.toHaveText(subject ?? '');
  const second = await checked(page);
  expect(second).not.toBe(first);
  await expect.poll(() => drawn(page)).toBe(true);
  expect((await saved(page)).bg).toBe(second);   // the pick is saved with its board
  await page.locator('#toast-undo').click();
  await expect(page.locator('#subject')).toHaveText(subject ?? '');
  expect(await checked(page)).toBe(first);
  expect((await saved(page)).bg).toBe(first);
  await page.reload();
  await page.locator('.cell').first().waitFor();
  await expect(page.locator('#subject')).toHaveText(subject ?? '');
  expect(await checked(page)).toBe(first);
  await expect.poll(() => drawn(page)).toBe(true);

  // A reload shows the pick the save holds; a save from before it was kept picks by its seed alone.
  const other = first === 'koi' ? 'rain' : 'koi';
  await resave(page, other);
  await page.reload();
  await page.locator('.cell').first().waitFor();
  expect(await checked(page)).toBe(other);
  await resave(page, undefined);
  await page.reload();
  await page.locator('.cell').first().waitFor();
  expect(await checked(page)).toBe(resolveBackground('random', '', '', (await saved(page)).seed));
});

test('a background runs behind the whole page and takes no clicks', async ({ page }) => {
  await page.goto('/?seed=1&subject=space/jupiter');
  await openPage(page);
  await pickBackground(page, 'snow');
  await expect(page.locator('#bg canvas')).toHaveCount(1);
  // Under the page: it takes no clicks, and the board still paints over it.
  await page.keyboard.press('Escape');
  expect(await page.locator('#bg').evaluate(el => getComputedStyle(el).pointerEvents)).toBe('none');
  const top = await page.evaluate(() => {
    const r = (document.getElementById('gridbox') as HTMLElement).getBoundingClientRect();
    // Mid-edge rather than a corner, which the board's corner radius rounds off and hit testing follows.
    return document.elementFromPoint(r.x + r.width / 2, r.y + 5)?.closest('#gridbox') !== null;
  });
  expect(top).toBe(true);
});

// The board and the words are clear glass, a light blur under the look's own share of the surface
// (tools/sims/backgrounds/glass.mjs measures those shares); the title card and the dock, whose text
// is small, stay frosted (tools/palettes/check.mjs bounds them), in every style.
test('the board and the words are clear glass over the background, the title card and the dock frosted', async ({ page }) => {
  await page.goto('/?seed=1&subject=space/jupiter');
  /** The alpha of an element's background colour, its backdrop blur and its background image. */
  const card = (sel: string) => page.locator(sel).first().evaluate(el => {
    const cs = getComputedStyle(el), m = cs.backgroundColor.match(/[\d.]+/g) ?? [];
    return { a: m.length > 3 ? Number(m[3]) : 1, blur: cs.backdropFilter.match(/blur\(([\d.]+)px\)/)?.[1] ?? '', image: cs.backgroundImage };
  });
  /** A look's share token and the background's own share, as fractions (1 when unset). */
  const share = (name: string) => page.evaluate(n => [n, n.replace('glass', 'clear')].map(k => {
    const v = parseFloat(getComputedStyle(document.documentElement).getPropertyValue(k));
    return Number.isNaN(v) ? 1 : v / 100;
  }), name);
  await page.locator('#list .w').first().waitFor();
  for (const look of ['sticker/dark', 'grove/light']) {
    const [theme, flavour] = look.split('/');
    await page.evaluate(([t, f]) => { document.documentElement.dataset.theme = t; document.documentElement.dataset.appearance = f; }, [theme, flavour]);
    const [board, ownBoard] = await share('--glass-board'), [list, ownList] = await share('--glass-list');
    expect(board, look).toBeGreaterThan(0.3);
    expect(list, look).toBeGreaterThan(0.3);
    for (const style of STYLES) {
      await page.evaluate((s) => { document.documentElement.dataset.style = s; }, style);
      const b = await card('#gridbox'), hdr = await card('#hdr'), side = await card('#side'), dock = await card('#dock');
      // The lesser of the look's share and the background's own.
      expect(b.a, `${look} ${style}`).toBeCloseTo(Math.min(board, ownBoard), 2);
      expect([b.blur, side.blur, hdr.blur, dock.blur], `${look} ${style}`).toEqual(['3', '3', '18', '18']);
      expect(hdr.a, `${look} ${style}`).toBeCloseTo(0.88, 2);
      expect(dock.a, `${look} ${style}`).toBeCloseTo(0.88, 2);
      // The words' band is one glass, the lesser of the look's share and the background's own.
      expect(side.a, `${look} ${style}`).toBeCloseTo(Math.min(list, ownList), 2);
      expect(side.image, `${look} ${style}`).toBe('none');
    }
  }
  // Words are plain text on the card, never tiles of their own.
  expect((await card('#list .w')).a).toBe(0);
});

// Each background brings its own glass in each flavour (src/glass-shares.ts), and the board and
// the words take the lesser of that and the look's: over a calm background they sit on next to
// nothing, over a busy one they keep the look's glass.
test('each background brings its own glass, and the board and the words take the lesser', async ({ page }) => {
  await page.goto('/?seed=1&subject=space/jupiter');
  await page.locator('.cell').first().waitFor();
  const ids = Object.keys(GLASS_SHARES).sort((a, b) => GLASS_SHARES[a].dark[1] - GLASS_SHARES[b].dark[1]);
  const calm = ids[0], busy = (ids.at(-1) as string);
  expect(GLASS_SHARES[calm].dark[1]).toBeLessThan(GLASS_SHARES[busy].dark[1]);
  /** The board's alpha, the words' band's alpha, and the look's tokens. */
  const glass = () => page.evaluate(() => {
    const a = (c: string) => [...c.matchAll(/\/ ([\d.]+)\)/g)].map(m => Number(m[1]));
    const root = getComputedStyle(document.documentElement), pct = (k: string) => parseFloat(root.getPropertyValue(k));
    return { board: a(getComputedStyle((document.querySelector('#gridbox') as Element)).backgroundColor)[0] ?? 1,
      list: a(getComputedStyle((document.querySelector('#side') as Element)).backgroundColor)[0] ?? 1, tokens: [pct('--glass-board'), pct('--glass-list')] };
  });
  await openPage(page);
  for (const look of ['arcade/dark', 'arcade/light']) {
    await wearLook(page, look);
    const flavour = (look.split('/')[1] as 'dark' | 'light');
    for (const id of [calm, busy]) {
      await pickBackground(page, id);
      const g = await glass(), [b, l] = GLASS_SHARES[id][flavour];
      expect(g.board, `${id} ${look}`).toBeCloseTo(Math.min(g.tokens[0], b) / 100, 2);
      expect(g.list, `${id} ${look}`).toBeCloseTo(Math.min(g.tokens[1], l) / 100, 2);
    }
  }
  // Subject motion takes the glass of the background it runs for the subject.
  await pickBackground(page, 'motion');
  const scene = motionFor('space/jupiter'), [b, l] = GLASS_SHARES[scene].light;
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--clear-list'))).toBe(`${l}%`);
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--clear-board'))).toBe(`${b}%`);
});

// Each background has its own ground and colours in two flavours: the dark one under every dark
// theme and the light one under every light theme, whatever the theme's palette.
test('a background wears its own ground for the theme\'s flavour', async ({ page }) => {
  await page.goto('/?seed=1&subject=space/jupiter');
  await page.locator('.cell').first().waitFor();
  await openPage(page);
  await pickBackground(page, 'koi');
  const ground = () => page.locator('#bg').evaluate(el => getComputedStyle(el).backgroundImage);
  const wear = async (look: string) => {
    await wearLook(page, look);
    await expect(page.locator('html')).toHaveAttribute('data-appearance', look.split('/')[1]);
    return ground();
  };
  const dark = await wear('phosphor/dark');
  expect(dark).toContain('gradient');
  expect(await wear('grove/dark')).toBe(dark);
  const light = await wear('grove/light');
  expect(light).toContain('gradient');
  expect(light).not.toBe(dark);
  expect(await wear('broadsheet/light')).toBe(light);
});

test('the choice is remembered, and a new deal keeps the background running', async ({ page }) => {
  await page.goto('/?seed=1&subject=space/jupiter');
  await openPage(page);
  await pickBackground(page, 'galaxy');
  await page.reload();
  await expect(page.locator('#bg canvas')).toHaveCount(1);
  const canvas = await page.locator('#bg canvas').elementHandle();
  await page.locator('#newbtn').click();
  await expect(page.locator('#subject')).not.toHaveText('Jupiter');
  // The same canvas: an ordinary background is not restarted by a deal.
  expect(await page.evaluate(c => c?.isConnected, canvas)).toBe(true);
  await page.locator('#appearance').click();
  await expect(page.locator('#settings-bg')).toHaveAccessibleName('Background Galaxy');
});

test('a background that could not load draws once the device is back online', async ({ page }) => {
  await page.goto('/?seed=1&subject=space/jupiter');
  await page.route(lazyChunk('backgrounds', 'snowfall'), route => route.abort('internetdisconnected'));
  const failed = page.waitForEvent('requestfailed', r => lazyChunk('backgrounds', 'snowfall').test(r.url()));
  await openPage(page);
  await pickBackground(page, 'snow');
  await failed;
  await page.unroute(lazyChunk('backgrounds', 'snowfall'));
  // Again until the failed load has settled: one asked for while it is still failing fails with it.
  await expect.poll(async () => {
    await page.evaluate(() => dispatchEvent(new Event('online')));
    return page.locator('#bg canvas').count();
  }).toBe(1);
});

/** Subject motion on nature/fish with its motion module failing once, then served again. */
async function motionFailsOnce(page: Page) {
  await page.addInitScript(() => localStorage.setItem('wordfinder-settings-v1',
    JSON.stringify({ bgmode: 'manual', art: 'motion' })));
  const file = MOTIONS[(motionFor('nature/fish') as keyof typeof MOTIONS)];
  const url = lazyChunk('backgrounds', file);
  await page.route(url, route => route.abort('internetdisconnected'));
  const failed = page.waitForEvent('requestfailed', r => url.test(r.url()));
  await page.goto('/?seed=1&subject=nature/fish');
  await failed;
  await page.unroute(url);
}

test('Subject motion whose motion could not load draws once the device is back online', async ({ page }) => {
  await motionFailsOnce(page);
  await expect.poll(async () => {
    await page.evaluate(() => dispatchEvent(new Event('online')));
    return page.locator('#bg canvas').count();
  }).toBe(1);
});

test('Subject motion whose motion could not load draws when it next starts', async ({ page }) => {
  await motionFailsOnce(page);
  const subject = await page.locator('#subject').textContent();
  await page.locator('#reveal').click();   // a board with a find is kept for Undo
  await page.locator('#newbtn').click();
  await expect(page.locator('#subject')).not.toHaveText(subject ?? '');
  await page.locator('#toast-undo').click();
  await expect(page.locator('#subject')).toHaveText(subject ?? '');
  await expect(page.locator('#bg canvas')).toHaveCount(1);
});

test('Back returns to Settings and its row; Escape closes the pane from the page', async ({ page }) => {
  await page.goto('/?seed=1&subject=space/jupiter');
  await openPage(page);
  await page.locator('#bg-back').click();
  await expect(page.locator('#settings-bgpage')).toBeHidden();
  await expect(page.locator('#settings-body')).toBeVisible();
  await expect(page.locator('#settings-bg')).toBeFocused();
  await page.locator('#settings-bg').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('#settings')).toBeHidden();
  // Opening again starts on the main page.
  await page.locator('#appearance').click();
  await expect(page.locator('#settings-body')).toBeVisible();
  await expect(page.locator('#settings-bgpage')).toBeHidden();
});

test('on a phone the page is full screen with Back, and the background fills the screen behind it', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await page.goto('/?seed=1&subject=space/jupiter');
  await expect(page.locator('#bg canvas')).toHaveCount(1);
  await openPage(page);
  const card = await page.locator('#settingscard').boundingBox();
  // Read mid-slide, the translate leaves a few millionths of a pixel on the width.
  expect(card?.width).toBeCloseTo(390, 1);
  await expect(page.locator('#bg-back')).toBeVisible();
  await expect(page.locator('#bg-close')).toBeHidden();
  // Nothing on the page is wider than the phone.
  expect(await page.evaluate(() => document.getElementById('settingscard')?.scrollWidth)).toBeLessThanOrEqual(390);
  await page.locator('#bg-back').click();
  await page.locator('#settings-back').click();
  // Fixed to the page, not clipped inside the board.
  expect(await page.locator('#bg').evaluate(el => getComputedStyle(el).position)).toBe('fixed');
  expect(await page.locator('#bg').boundingBox()).toEqual({ x: 0, y: 0, width: 390, height: 664 });
});

test('Drifting icons restarts for every new subject', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/?seed=1&subject=space/jupiter');
  await openPage(page);
  await expect(page.locator('#bgmenu .bgtile[data-bg="drift"]')).toHaveCount(1);
  await pickBackground(page, 'drift');
  await expect(page.locator('#bg > canvas')).toHaveCount(1);
  await expect.poll(() => painted(page, '#bg > canvas')).toBe(true);
  const canvas = await page.locator('#bg canvas').elementHandle();
  await page.keyboard.press('Escape');
  await page.locator('#newbtn').click();
  await expect(page.locator('#subject')).not.toHaveText('Jupiter');
  // Restarted for the new subject, unlike the other animated backgrounds.
  await expect.poll(() => page.evaluate(c => c?.isConnected, canvas)).toBe(false);
  await expect(page.locator('#bg > canvas')).toHaveCount(1);
  await expect.poll(() => painted(page, '#bg > canvas')).toBe(true);
});

// Icons are in their own colours, with no switch: a player who had picked One colour gets them too.
test('the subject backgrounds draw their category\'s icons in their own colours, with no Icons switch', async ({ page }) => {
  await handPickedBackground(page, 'drift');
  await page.addInitScript(() => {
    const s = JSON.parse(localStorage.getItem('wordfinder-settings-v1') ?? '{}');
    localStorage.setItem('wordfinder-settings-v1', JSON.stringify({ ...s, icons: 'mono' }));
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  const loaded: string[] = [];
  page.on('requestfinished', r => { const m = lazyChunk('icons', '([a-z]+)').exec(r.url()); if (m) loaded.push(m[1]); });
  await page.goto('/?seed=1&subject=animals/dogs');
  await expect.poll(() => painted(page, '#bg > canvas')).toBe(true);
  // Its category's drawings alone.
  expect(loaded).toEqual(['animals']);
  await openPage(page);
  await expect(page.locator('[data-setting="icons"]')).toHaveCount(0);
  await expect(page.getByText('One colour')).toHaveCount(0);
});

test('icons that failed to load offline draw once the device is back online', async ({ page }) => {
  await handPickedBackground(page, 'drift');
  await page.route(lazyChunk('icons'), (route) => route.abort());
  await page.goto('/?seed=1&subject=animals/dogs');
  await expect(page.locator('#bg > canvas')).toHaveCount(1);
  await page.waitForTimeout(1000);
  expect(await painted(page, '#bg > canvas')).toBe(false);
  await page.unroute(lazyChunk('icons'));
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect.poll(() => painted(page, '#bg > canvas')).toBe(true);
});

// The title card's badge is the subject's hero icon, from the same drawings file: it never holds up
// the deal, shows nothing while the file cannot load, and lands once the device is back online.
test('the title card shows the subject\'s icon once its drawings load, and nothing while offline', async ({ page }) => {
  await page.route(lazyChunk('icons'), (route) => route.abort());
  await page.goto('/?seed=1&subject=animals/dogs');
  await page.locator('.cell').first().waitFor();
  await page.waitForTimeout(500);
  await expect(page.locator('#badge')).toBeEmpty();
  await expect(page.locator('#badge')).toBeHidden();
  await page.unroute(lazyChunk('icons'));
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.locator('#badge svg')).toBeVisible();
  expect(await page.locator('#badge svg').innerHTML()).not.toBe('');
});

// Offline, with nothing remembered, the badge is never shown: an empty disc that then went would
// move the name twice. Watched from before the page's own scripts run, so a flash cannot hide.
test('the title card shows no empty disc while offline with nothing remembered', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'onLine', { get: () => false });
    (window as unknown as { shown: number }).shown = 0;
    new MutationObserver(() => { const b = document.getElementById('badge'); if (b && !b.hidden && getComputedStyle(b).display !== 'none') (window as unknown as { shown: number }).shown++; })
      .observe(document, { subtree: true, childList: true, attributes: true });
  });
  await page.route(lazyChunk('icons'), (route) => route.abort());
  await openBoard(page, '/?seed=1&subject=animals/dogs');
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => (window as unknown as { shown: number }).shown)).toBe(0);
});

// Every Pages site on the account shares the origin, so the remembered icons can be planted: markup
// that is not an icon's is dropped rather than painted, and none of it runs.
test('the title card drops planted badge markup rather than running it', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('wordfinder-badges-v1', JSON.stringify([
    ['animals/dogs', `<image href='data:,' onerror='window.pwned=1'/>`],
    ['animals/cats', `<foreignObject><img src=x onerror='window.pwned=2'></foreignObject>`]])));
  await page.route(lazyChunk('icons'), (route) => route.abort());
  for (const subject of ['animals/dogs', 'animals/cats']) {
    await openBoard(page, `/?seed=1&subject=${subject}`);
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => (window as unknown as { pwned?: number }).pwned ?? 0)).toBe(0);
    await expect(page.locator('#badge')).toBeEmpty();
  }
});

// The owner saw the icon arrive after the card on an iPhone: a subject shown before paints its icon
// with the card, from memory, without waiting on its drawings file at all.
test('the title card paints a remembered subject\'s icon with the card, before its drawings load', async ({ page }) => {
  await page.goto('/?seed=1&subject=animals/dogs');
  await expect(page.locator('#badge svg')).toBeVisible();
  const icon = await page.locator('#badge').innerHTML();
  await page.route(lazyChunk('icons'), (route) => route.abort());
  await page.reload();
  await page.locator('.cell').first().waitFor();
  expect(await page.locator('#badge').innerHTML()).toBe(icon);
  await expect(page.locator('#badge')).toBeVisible();
});

test('Subject motion runs the motion its subject is mapped to, and a new subject can change it', async ({ page }) => {
  await handPickedBackground(page, 'motion');
  await page.setViewportSize({ width: 1280, height: 800 });
  const loaded: string[] = [];
  const motions = new Set((Object.values(MOTIONS) as string[]));
  page.on('requestfinished', r => { const m = lazyChunk('backgrounds', '([a-z-]+)').exec(r.url()); if (m && motions.has(m[1])) loaded.push(m[1]); });
  const moduleOf = (subject: string) => MOTIONS[(motionFor(subject) as keyof typeof MOTIONS)];
  expect(moduleOf('nature/fish')).not.toBe(moduleOf('space/rockets'));
  await page.goto('/?seed=1&subject=nature/fish');
  await expect(page.locator('#bg > canvas')).toHaveCount(1);
  await expect.poll(() => painted(page, '#bg > canvas')).toBe(true);
  expect(loaded).toEqual([moduleOf('nature/fish')]);
  await page.goto('/?seed=1&subject=space/rockets');
  await expect(page.locator('#bg > canvas')).toHaveCount(1);
  await expect.poll(() => painted(page, '#bg > canvas')).toBe(true);
  expect(loaded).toEqual([moduleOf('nature/fish'), moduleOf('space/rockets')]);
});

test('the Settings row shows the background in use and how it was chosen', async ({ page }) => {
  await page.goto('/?seed=1&subject=space/jupiter');
  await page.locator('#appearance').click();
  const row = page.locator('#settings-bg');
  await expect(row.locator('.bgname')).toHaveText('Galaxy');
  await expect(row.locator('.bgtag')).toHaveText('Theme');
  await expect(row.locator('svg.bgglyph')).toHaveCount(1);
  await row.click();
  await setMode(page, 'random');
  const name = findBackground(await checked(page)).name;
  await expect(page.locator('#bgmode-note')).toHaveText(`A new background with every game. Now: ${name}.`);
  await page.locator('#bg-back').click();
  await expect(row.locator('.bgname')).toHaveText(name ?? '');
  await expect(row.locator('.bgtag')).toHaveText('Random');
  await row.click();
  await pickBackground(page, 'constellation');
  await page.locator('#bg-back').click();
  await expect(row.locator('.bgname')).toHaveText('Constellation');
  await expect(row.locator('.bgtag')).toHaveCount(0);   // Manual: the player's own pick needs no tag
  // The longest name and its tag fit without being cut short.
  await row.click();
  await setMode(page, 'theme');
  await page.locator('#bg-back').click();
  await page.locator('#settings-theme').click();
  await wearLook(page, 'graphite/dark');
  await page.locator('#theme-back').click();
  await expect(row.locator('.bgname')).toHaveText('Constellation');
  expect(await row.locator('.bgname').evaluate(n => n.scrollWidth <= n.clientWidth)).toBe(true);
});

// The background shows through the board, fainter than around it, with nothing drawn on
// the letters; a pill keeps solid surface under its colour, so a find reads as on a solid board.
test('the background shows through the board but not through its found words', async ({ page }) => {
  await page.goto('/?seed=1&subject=space/jupiter');
  await page.locator('.cell').first().waitFor();
  /** The alpha of a colour. */
  const alpha = (c: string) => { const m = c.match(/[\d.]+/g) ?? []; return m.length > 3 ? Number(m[3]) : 1; };
  await openPage(page);
  await pickBackground(page, 'koi');
  const share = await page.evaluate(() => ['--glass-board', '--clear-board']
    .map(k => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(k)) / 100).reduce((a, b) => Math.min(a, b)));
  expect(share).toBeLessThan(1);
  expect(alpha(await page.locator('#gridbox').evaluate(el => getComputedStyle(el).backgroundColor))).toBeCloseTo(share, 2);
  // The blur is of what is behind the board; its letters stay crisp, with no shadow.
  expect(await page.locator('.cell').first().evaluate(el => getComputedStyle(el).textShadow)).toBe('none');
  await page.keyboard.press('Escape');
  await findAndDrag(page, ((await page.locator('#list .w').first().textContent()) ?? '').trim().toUpperCase());
  // A found word's colour is opaque, so its letters sit on it whatever is behind the board.
  const bead = await page.locator('#pills .p1').evaluate(el => {
    const probe = document.body.appendChild(document.createElement('i'));
    probe.style.color = 'var(--pill-1)';
    const c = getComputedStyle(probe).color;
    probe.remove();
    return { c, image: getComputedStyle(el).backgroundImage };
  });
  expect(alpha(bead.c)).toBe(1);
  expect(bead.image).toContain(bead.c);
});

test('Subject motion\'s one large school starts beside the board, so a reduced-motion frame shows it', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('wordfinder-settings-v1',
    JSON.stringify({ bgmode: 'manual', art: 'motion', motion: 'reduce' })));
  // Seeds 1 and 4 deal swim's one-school variant; a landscape board takes the left, a portrait one the top.
  for (const [width, height, seed] of [[1280, 800, 1], [390, 844, 4]]) {
    await page.setViewportSize({ width, height });
    await page.goto(`/?seed=${seed}&subject=animals/jellyfish`);
    await expect(page.locator('#bg canvas')).toHaveCount(1);
    const beside = () => page.evaluate(() => {
      const cv = (document.querySelector('#bg canvas') as HTMLCanvasElement);
      const board = (document.getElementById('gridbox') as Element).getBoundingClientRect();
      const k = cv.width / innerWidth, wide = innerWidth > innerHeight;
      const x = wide ? Math.ceil(board.right * k) : 0, y = wide ? 0 : Math.ceil(board.bottom * k);
      const data = cv.getContext('2d')?.getImageData(x, y, cv.width - x, cv.height - y).data ?? [];
      let n = 0;
      for (let i = 3; i < data.length; i += 4) if (data[i]) n++;
      return n;
    });
    await expect.poll(beside, { message: `${width}x${height}` }).toBeGreaterThan(2000);
  }
});

test('flutter\'s flocks never leave a phone\'s screen bare for long', async ({ page }) => {
  await page.goto('/?seed=1&subject=space/jupiter');
  // A minute and a half of the flock variant (seed 1) on a phone-sized host, its frames run by
  // hand and painting nothing: the longest stretch, in ms, with no icon on the host.
  const bare = await page.evaluate(async (mod) => {
    const { start } = await import(mod);
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;left:0;top:0;width:390px;height:844px';
    document.body.append(host);
    let queue: FrameRequestCallback[] = [];
    const raf = window.requestAnimationFrame;
    window.requestAnimationFrame = (cb) => queue.push(cb);
    const stop = start(host, { colors: ['#e33', '#3a3', '#33e'], dark: true, reducedMotion: false, subject: 'tech/drones', seed: 1 });
    const cv = (host.querySelector('canvas') as HTMLCanvasElement);
    const ctx = (cv.getContext('2d') as CanvasRenderingContext2D);
    const frames: [number,number][] = [];
    let now = 0;
    ctx.clearRect = () => { frames.push([now, 0]); };
    ctx.drawImage = (...a: any[]) => {
      const { a: m, b, e, f } = ctx.getTransform(), r = a[3] * Math.hypot(m, b) / 2;
      if (frames.length && e > -r && f > -r && e < cv.width + r && f < cv.height + r) frames[frames.length - 1][1]++;
    };
    const tick = () => { now += 1000 / 60; const due = queue; queue = []; for (const cb of due) cb(now); };
    // The sprites load in their own time; then the clock starts.
    while (!frames.some(([, hits]) => hits)) { tick(); await new Promise(r => setTimeout(r, 20)); }
    frames.length = 0;
    while (now < 90_000) tick();
    stop();
    window.requestAnimationFrame = raf;
    let since = -1, worst = 0;
    for (const [t, hits] of frames) {
      if (hits) since = -1; else if (since < 0) since = t; else worst = Math.max(worst, t - since);
    }
    return worst;
  }, lazyChunkPath('backgrounds', 'icon-flutter'));
  expect(bare).toBeLessThan(2000);
});

// An iPad Home Screen app's window grows just after launch, and a rotation resizes too: a scene
// that fixed its sizes, counts or places at the launch size stayed zoomed in, or stopped at the
// old edge, until a new game. Each of these did; tools/sims/backgrounds/resize.mjs runs them all.
for (const file of ['cells', 'kites', 'cracks', 'automaton', 'sunflower', 'fireworks']) {
  test(`${file} grown from a small window draws what a start at the large one does`, async ({ page }) => {
    await page.goto('/?seed=1&subject=space/jupiter');
    const same = await page.evaluate(async (mod) => {
      const { start } = await import(mod);
      const frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      /** The canvas a still start at `w` x `h` draws, after growing it to 1180 x 820 when it is smaller. */
      const run = async (w: number, h: number) => {
        const host = document.createElement('div');
        host.style.cssText = `position:fixed;left:0;top:0;width:${w}px;height:${h}px`;
        document.body.append(host);
        const stop = start(host, { colors: ['#e33', '#3a3', '#33e', '#ea3', '#3ae', '#a3e'], dark: true, reducedMotion: true, subject: 'space/jupiter', seed: 1 });
        await frame();
        host.style.width = '1180px'; host.style.height = '820px';
        await frame(); await frame();
        const url = (host.querySelector('canvas') as HTMLCanvasElement).toDataURL();
        stop(); host.remove();
        return url;
      };
      return await run(700, 500) === await run(1180, 820);
    }, lazyChunkPath('backgrounds', file));
    expect(same).toBe(true);
  });
}
