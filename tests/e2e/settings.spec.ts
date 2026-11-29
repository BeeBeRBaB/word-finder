import { test, expect } from '@playwright/test';
import { findAndDrag, skipAhead, openBoard, ENTRY, lazyChunk } from './helpers.js';

import type { Page } from '@playwright/test';

// Theme tests read the resolved tokens, so a precached entry chunk must not stand in for
// the one under test. Same reasoning as appearance.spec.ts.
test.use({ serviceWorkers: 'block' });

const bgOf = (page: Page): Promise<string> => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--bg').trim());

/** Open Settings if it is closed, then the Theme page, and pick a theme in one flavour. */
async function pickLook(page: Page, theme: string, mode: 'light'|'dark' = 'dark') {
  if (!(await page.locator('#settings').isVisible())) await page.locator('#appearance').click();
  if (!(await page.locator('#settings-themepage').isVisible())) await page.locator('#settings-theme').click();
  await page.locator(`.half[data-look="${theme}/${mode}"]`).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  await expect(page.locator('html')).toHaveAttribute('data-appearance', mode);
}

async function solve(page: Page): Promise<void> {
  await page.locator('.cell').first().waitFor();   // the deal lands after load
  for (const w of await page.locator('.w').allTextContents()) await findAndDrag(page, w.toUpperCase());
  await expect(page.locator('#win')).toBeVisible();
}

// Both panes say aria-modal; Tab used to walk out of them onto the board's controls behind.
test('Tab stays inside Settings, New game and Levels while they are open', async ({ page }) => {
  await page.goto('/?seed=1&subject=nature/birds');
  for (const opener of ['#appearance', '#catbtn', '#levelbtn']) {
    await page.locator(opener).click();
    for (let i = 0; i < 30; i++) {
      await page.keyboard.press('Tab');
      expect(await page.evaluate(() => !!document.activeElement?.closest('#app, #win, #toast')), `${opener} tab ${i}`).toBe(false);
    }
    await page.keyboard.press('Escape');
    await expect(page.locator(opener)).toBeFocused();
  }
  await expect(page.locator('#pickercard')).toHaveAttribute('role', 'dialog');
});

test('the header button opens Settings, and Escape closes it with focus returned', async ({ page }) => {
  await page.goto('/?seed=1&subject=nature/birds');
  const btn = page.locator('#appearance');
  await expect(btn).toHaveAttribute('aria-expanded', 'false');
  await btn.click();
  await expect(page.locator('#settings')).toBeVisible();
  await expect(btn).toHaveAttribute('aria-expanded', 'true');
  // The title, not a select: focusing a select from a tap opens it at once on an iPhone.
  await expect(page.locator('#settings-title')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('#settings')).toBeHidden();
  await expect(btn).toBeFocused();
});

test('every theme repaints in both flavours, and no two looks share a background', async ({ page }) => {
  await page.goto('/?seed=1&subject=nature/birds');
  await page.locator('#appearance').click();
  const themes = await page.locator('.swatch').evaluateAll(gs => gs.map(g => (g as HTMLElement).dataset.swatch));
  expect(themes.length).toBeGreaterThanOrEqual(14);
  const seen: Set<string> = new Set();
  for (const mode of (['dark', 'light'] as const)) {
    for (const t of themes) {
      await pickLook(page, (t as string), mode);
      const bg = await bgOf(page);
      expect(seen.has(bg), `${t}/${mode} repeats background ${bg}`).toBe(false);
      seen.add(bg);
    }
  }
});

test('a chosen theme is applied at first paint, before any module runs', async ({ page }) => {
  await page.goto('/?seed=1&subject=nature/birds');
  await pickLook(page, 'grove');
  const groveBg = await bgOf(page);
  await page.route(ENTRY, route => route.abort());
  await page.reload();
  await expect(page.locator('.cell')).toHaveCount(0);   // the module really did not run
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'grove');
  expect(await bgOf(page)).toBe(groveBg);
});

test('an unknown stored theme falls back to the default at first paint', async ({ page }) => {
  await page.addInitScript(() => { window.localStorage.setItem('wordfinder-theme', 'banana'); });
  await page.route(ENTRY, route => route.abort());
  await page.goto('/?seed=1&subject=nature/birds');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'phosphor');
  expect(await bgOf(page)).toBe('#100a05');
});

test('a win counts down and deals the next puzzle on its own', async ({ page }) => {
  await openBoard(page, '/?seed=1&subject=nature/birds');
  const before = await page.locator('#letters').textContent();
  await solve(page);
  await expect(page.locator('#winnext')).toBeVisible();
  await expect(page.locator('#winstats')).toContainText('Next puzzle in 5 seconds');
  await expect(page.locator('#win')).toBeHidden({ timeout: 8000 });
  await expect(page.locator('.w.done')).toHaveCount(0);
  await expect(page.locator('#newbtn')).toBeFocused();   // not dropped to <body> with the card
  expect(await page.locator('#letters').textContent()).not.toBe(before);
});

for (const [how, act] of ([
  ['Stay here', (p) => p.locator('#winstay').click()],
  ['the close button', (p) => p.locator('#winclose').click()],
  ['Escape', (p) => p.keyboard.press('Escape')],
] as [string, (p: Page) => Promise<void>][])) {
  test(`${how} cancels the countdown and keeps the solved board`, async ({ page }) => {
    await page.clock.install();
    await page.goto('/?seed=1&subject=nature/birds');
    await solve(page);
    const letters = await page.locator('#letters').textContent();
    await act(page);
    await expect(page.locator('#winnext')).toBeHidden();
    await skipAhead(page, 6000);
    expect(await page.locator('#letters').textContent()).toBe(letters);
    await expect(page.locator('.w.done')).toHaveCount(await page.locator('.w').count());
  });
}

test('with auto-start turned off, a win waits for the player', async ({ page }) => {
  await page.clock.install();
  await page.goto('/?seed=1&subject=nature/birds');
  await page.locator('#appearance').click();
  await page.locator('#settings-auto-box').uncheck();
  await page.keyboard.press('Escape');
  await page.reload();   // and the choice is remembered
  await solve(page);
  await expect(page.locator('#winnext')).toBeHidden();
  await expect(page.locator('#winstats')).not.toContainText('Next puzzle');
  await skipAhead(page, 6000);
  await expect(page.locator('#win')).toBeVisible();
});

test('opening Settings mid-countdown stops it, and closing Settings does not restart it', async ({ page }) => {
  await page.clock.install();
  await page.goto('/?seed=1&subject=nature/birds');
  await solve(page);
  const letters = await page.locator('#letters').textContent();
  // Keyboard reaches the header behind the card; this is that path, driven directly.
  await page.evaluate(() => (document.getElementById('appearance') as HTMLElement).click());
  await expect(page.locator('#winnext')).toBeHidden();
  await page.locator('#settings-close').click();
  await skipAhead(page, 6000);
  expect(await page.locator('#letters').textContent()).toBe(letters);
});

test('a slow win-card deal the player walked away from never replaces their next board', async ({ page }) => {
  // Every pool except the one the player picks is held until they have started a board of
  // their own, so the win card's random draw is still in flight when they walk away from it.
  let release = () => {};
  const held = new Promise((r) => { release = () => r(undefined); });
  const late: Promise<void>[] = [];
  await page.route(lazyChunk('subjects'), (route) => {
    if (lazyChunk('subjects', 'nature').test(route.request().url())) return route.continue();
    const done = held.then(() => route.continue());
    late.push(done);
    return done;
  });
  await page.goto('/?seed=1&subject=nature/birds');
  await solve(page);
  // The draw must not land on Nature, whose pool is loaded already: that deal would not be slow.
  await page.evaluate(() => { Math.random = () => 0.99; });
  await page.locator('#winbtn').click();          // starts the slow random deal
  await expect.poll(() => late.length).toBe(1);
  await page.keyboard.press('Escape');            // ...and walks away from it
  await page.locator('#catbtn').click();
  await page.locator('#picker-select').selectOption('nature');
  await page.locator('#picker-start').click();
  await expect(page.locator('#picker')).toBeHidden();
  const subject = await page.locator('#subject').textContent();
  release();                                      // the abandoned deal resolves now
  await Promise.all(late);
  await page.waitForTimeout(500);
  await expect(page.locator('#subject')).toHaveText((subject as string));
  await expect(page.locator('#category')).toHaveText('Nature');
});

// The header stays in reach of the keyboard behind the win card. New game pressed there while the
// card's own deal loads is the deal the player asked for: the card's gives way, not lands first.
test('New game pressed behind the win card while its deal loads deals once', async ({ page }) => {
  const release: Record<string,() => void> = {};
  for (const id of ['garden', 'food']) {
    const held = new Promise((r) => { release[id] = () => r(undefined); });
    await page.route(lazyChunk('subjects', id), async (route) => { await held; await route.continue(); });
  }
  await page.goto('/?seed=1&subject=nature/birds');
  await solve(page);
  await page.evaluate(() => { Math.random = () => 0.99; });   // the last category: Garden
  await page.locator('#winbtn').click();
  await page.evaluate(() => { Math.random = () => 0.04; });   // the second: Food & Drink
  await page.evaluate(() => (document.getElementById('newbtn') as HTMLElement).click());
  release.garden();
  await page.waitForTimeout(500);
  await expect(page.locator('#category')).toHaveText('Nature');
  release.food();
  await expect(page.locator('#category')).toHaveText('Food & Drink');
  await expect(page.locator('#win')).toBeHidden();
});

test('a New game that fails behind the win card leaves Play working', async ({ page }) => {
  await page.route(lazyChunk('subjects', 'garden'), () => {});           // the card's deal: never answered
  await page.route(lazyChunk('subjects', 'food'), (route) => route.abort());
  await page.goto('/?seed=1&subject=nature/birds');
  await solve(page);
  await page.evaluate(() => { Math.random = () => 0.99; });   // Garden
  await page.locator('#winbtn').click();
  await page.evaluate(() => { Math.random = () => 0.04; });   // Food & Drink, which fails
  await page.evaluate(() => (document.getElementById('newbtn') as HTMLElement).click());
  await expect(page.locator('#toast-msg')).toHaveText("Couldn't load a new game. Check your connection.");
  await expect(page.locator('#win')).toBeVisible();
  await page.evaluate(() => { Math.random = () => 0.06; });   // with Food struck off the draw: Sports & Games
  await page.locator('#winbtn').click();
  await expect(page.locator('#category')).toHaveText('Sports & Games');
  await expect(page.locator('#win')).toBeHidden();
});

// A themed dropdown's list is part of the page, so Escape reaches the app's own handler.
// It must close the list and leave the pane around it open.
test('Escape in an open themed dropdown closes the list, not the pane', async ({ page }) => {
  await page.goto('/?seed=1&subject=nature/birds');
  await page.locator('#catbtn').click();
  await page.locator('#picker-select').click();
  const open = await page.locator('#picker-select').evaluate(s => { try { return s.matches(':open'); } catch { return null; } });
  test.skip(!open, 'a touch screen, or an engine that draws a native popup, which never reaches the page');
  await page.keyboard.press('Escape');
  await expect(page.locator('#picker')).toBeVisible();
  expect(await page.locator('#picker-select').evaluate(s => s.matches(':open'))).toBe(false);
  await page.keyboard.press('Escape');
  await expect(page.locator('#picker')).toBeHidden();
});

/** Open Settings and press one option of a segmented setting. */
async function pick(page: Page, key: string, value: string) {
  if (!(await page.locator('#settings').isVisible())) await page.locator('#appearance').click();
  await page.locator(`.seg[data-setting="${key}"] button[data-value="${value}"]`).click();
  await expect(page.locator(`.seg[data-setting="${key}"] button[data-value="${value}"]`)).toHaveAttribute('aria-pressed', 'true');
}

// Board used to wait for the next deal, so changing it seemed to do nothing.
test('Board deals the subject again at the new size at once, with Undo for its finds, is remembered, and is hidden on a phone', async ({ page }) => {
  await openBoard(page, '/?seed=1&subject=nature/birds');
  await expect(page.locator('.cell')).toHaveCount(169);        // desktop's own board
  await findAndDrag(page, ((await page.locator('.w').first().textContent()) as string).toUpperCase());
  await pick(page, 'board', 'compact');
  await expect(page.locator('.cell')).toHaveCount(100);        // at once, not from the next game
  await expect(page.locator('#subject')).toHaveText('Birds');
  await expect(page.locator('#count')).toContainText('0 of');
  // The size already showing deals nothing.
  const letters = await page.locator('#letters').textContent();
  await pick(page, 'board', 'compact');
  await page.keyboard.press('Escape');
  expect(await page.locator('#letters').textContent()).toBe(letters);
  // The finds on the board it replaced come back with Undo.
  await page.locator('#toast-undo').click();
  await expect(page.locator('.cell')).toHaveCount(169);
  await expect(page.locator('#count')).toContainText('1 of');
  await page.reload();
  await page.locator('#newbtn').click();
  await expect(page.locator('.cell')).toHaveCount(100);

  await page.setViewportSize({ width: 390, height: 844 });
  await openBoard(page, '/?seed=1&subject=nature/birds');
  await page.locator('#appearance').click();
  await expect(page.locator('#settings-title')).toBeVisible();
  await expect(page.locator('#lbl-board')).toBeHidden();
  await expect(page.locator('#note-board')).toBeHidden();
});

test('Easy deals shorter words than Hard, in every direction', async ({ page }) => {
  await page.goto('/?seed=1&subject=nature/birds');
  await page.waitForSelector('#letters .cell');
  const play = async (level: string): Promise<{ len: number; dirs: Set<string>; }> => {
    await pick(page, 'difficulty', level);
    await page.keyboard.press('Escape');
    let len = 0, n = 0; const dirs = new Set<string>();
    for (let i = 0; i < 6; i++) {
      const before = await page.evaluate(() => JSON.parse(localStorage.getItem('wordfinder-save-v1') || '{}').seed);
      await page.locator('#newbtn').click();
      await page.waitForFunction((s) => JSON.parse(localStorage.getItem('wordfinder-save-v1') || '{}').seed !== s, before);
      const pl = await page.evaluate(() => JSON.parse(localStorage.getItem('wordfinder-save-v1') || '{}').placements);
      for (const p of pl) { len += p.word.length; n++; dirs.add(`${p.dx},${p.dy}`); }
    }
    return { len: len / n, dirs };
  };
  const easy = await play('easy'), hard = await play('hard');
  expect(easy.len).toBeLessThan(hard.len - 1);
  expect(easy.dirs.size, 'difficulty is the words, never the directions').toBe(8);
  expect(hard.dirs.size).toBe(8);
});

test('Large letters enlarge the board letters without changing the board', async ({ page }) => {
  await page.goto('/?seed=1&subject=nature/birds');
  await page.waitForSelector('#letters .cell');
  const size = () => page.locator('.cell').first().evaluate(el => parseFloat(getComputedStyle(el).fontSize));
  const box = () => page.locator('#gridbox').boundingBox();
  const [f0, b0] = [await size(), await box()];
  await pick(page, 'letters', 'large');
  expect(await size()).toBeGreaterThan(f0 * 1.2);
  expect(await box()).toEqual(b0);
});

test('Reveal, sound, vibrate and motion toggles take effect and persist', async ({ page }) => {
  await page.goto('/?seed=1&subject=nature/birds');
  await page.waitForSelector('#letters .cell');
  await page.locator('#appearance').click();
  await page.locator('#settings-reveal-box').uncheck();
  await expect(page.locator('#reveal')).toBeHidden();
  await page.locator('#settings-motion-box').check();
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduce');
  await page.locator('#settings-sound-box').uncheck();
  await page.reload();
  await page.waitForSelector('#letters .cell');
  await expect(page.locator('#reveal')).toBeHidden();
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduce');
  await page.locator('#appearance').click();
  await expect(page.locator('#settings-sound-box')).not.toBeChecked();
  await expect(page.locator('#settings-motion-box')).toBeChecked();
});

test('the Settings button is a gear, and Settings has Look, Game and Feedback sections (the account is in Levels)', async ({ page }) => {
  await page.goto('/?seed=1&subject=nature/birds');
  await page.waitForSelector('#letters .cell');
  await expect(page.locator('#appearance svg')).toBeVisible();
  await page.locator('#appearance').click();
  await expect(page.locator('#settings .panesection:visible')).toHaveText(['Look', 'Game', 'Feedback']);
});

test('Settings fits a laptop without scrolling, and is a full-screen page with Back on a phone', async ({ page }) => {
  for (const [w, h] of [[1366, 768], [1440, 900]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.goto('/?seed=1&subject=sports/golf');
    await page.waitForSelector('#letters .cell');
    await page.locator('#appearance').click();
    const card = page.locator('#settingscard');
    await expect(page.locator('#settings-back')).toBeHidden();
    expect(await card.evaluate(c => c.scrollHeight - c.clientHeight), `${w}x${h} scrolls`).toBeLessThanOrEqual(0);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?seed=1&subject=sports/golf');
  await page.waitForSelector('#letters .cell');
  await page.locator('#appearance').click();
  await expect(page.locator('#settings-close')).toBeHidden();
  // Measured once the slide-in has finished, not part-way across.
  await page.locator('#settingscard').evaluate(c => Promise.all(c.getAnimations().map(a => a.finished)));
  const box = await page.locator('#settingscard').boundingBox();
  expect(box).toEqual({ x: 0, y: 0, width: 390, height: 844 });
  await page.locator('#settings-back').click();
  await expect(page.locator('#settings')).toBeHidden();
  await expect(page.locator('#appearance')).toBeFocused();
});

// Safari on iPhone and iPad defines navigator.standalone (false in the browser, true once
// installed); elsewhere it is undefined and the browser offers installing itself.
test('Settings says how to install only in Safari on iPhone and iPad, and only before it is installed', async ({ browser }) => {
  for (const [standalone, shown] of [[undefined, false], [false, true], [true, false]] as const) {
    const page = await browser.newPage();
    if (standalone !== undefined) await page.addInitScript((s) => Object.defineProperty(navigator, 'standalone', { value: s, configurable: true }), standalone);
    await openBoard(page, '/?subject=sports/golf');
    await page.locator('#appearance').click();
    await expect(page.locator('#settings-look')).toBeVisible();
    await expect(page.locator('#settings-install'), `standalone ${standalone}`).toBeVisible({ visible: shown });
    if (shown) await expect(page.locator('#settings-install')).toContainText('Add to Home Screen');
    await page.close();
  }
});


// The Style page is a card per style, each drawn by the board's own .pill rules scoped to the card:
// whatever the board's style, each card shows its own, and none leaks the board's.
test('Style is a page of cards drawn by the board\'s own rules, picked as a radio group, Random too', async ({ page }) => {
  await page.goto('/?seed=1&subject=nature/birds');
  await page.locator('.cell').first().waitFor();
  await page.locator('#appearance').click();
  await page.getByRole('button', { name: 'Style Beads' }).click();
  const group = page.getByRole('radiogroup', { name: 'Style' });
  await expect(group.getByRole('radio')).toHaveCount(13);
  await expect(group.getByRole('radio', { name: 'Beads' })).toBeChecked();
  await expect(group.getByRole('radio', { name: 'Beads' })).toBeFocused();
  // Each card's pill takes its own style, under a board drawn in Neon.
  await page.evaluate(() => { document.documentElement.dataset.style = 'neon'; });
  const looks = await page.locator('#style-tiles .tile:not([data-pick="random"]) .pill').evaluateAll(ps => ps.map(p => {
    const c = getComputedStyle(p);
    return [c.borderTopWidth, c.borderTopLeftRadius, c.backgroundImage, c.clipPath, c.maskImage || c.webkitMaskImage, c.width].join('|');
  }));
  expect(new Set(looks).size, 'every card draws its own way').toBe(12);
  const glass = page.locator('#style-tiles [data-pick="glass"] .pill');
  expect(await glass.evaluate(p => getComputedStyle(p).borderTopStyle), 'the board\'s Neon tube does not leak onto a card').toBe('none');
  // Every card shares one size, the Theme page's, and is a 44px target.
  const boxes = await page.locator('#style-tiles .tile').evaluateAll(ts => ts.map(t => { const b = t.getBoundingClientRect(); return `${b.width}x${b.height}`; }));
  expect(new Set(boxes).size).toBe(1);
  expect(parseFloat(boxes[0].split('x')[1])).toBeGreaterThanOrEqual(44);
  // A pick takes effect at once and is remembered; the arrows pick as they go.
  await group.getByRole('radio', { name: 'Glass' }).check({ force: true });
  await expect(page.locator('html')).toHaveAttribute('data-style', 'glass');
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('html')).toHaveAttribute('data-style', 'arrow');
  await group.getByRole('radio', { name: 'Random' }).check({ force: true });
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('wordfinder-settings-v1') ?? '{}').style)).toBe('random');
  await page.locator('#style-back').click();
  await expect(page.locator('#settings-style-now .bgtag')).toHaveText('Random');
  await expect(page.locator('#settings-style')).toBeFocused();
  // The Theme page's swatches are the same size as the Style page's cards.
  await page.locator('#settings-theme').click();
  const swatch = await page.locator('#theme-tiles .swatch').first().evaluate(t => { const b = t.getBoundingClientRect(); return `${b.width}x${b.height}`; });
  expect(swatch).toBe(boxes[0]);
});
