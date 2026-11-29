import { test, expect } from '@playwright/test';
import { findWordInGrid, findAndDrag, dragCells, blockServiceWorker, openBoard, skipAhead, lazyChunk, DEV } from './helpers.js';
import { CATEGORIES } from '../../src/catalog.js';

test('New game opens the picker, and Cancel leaves the board alone', async ({ page }) => {
  await openBoard(page, '/?seed=1&subject=nature/birds');
  const before = await page.locator('.cell').allTextContents();
  await page.locator('#catbtn').click();
  await expect(page.locator('#picker')).toBeVisible();
  await page.locator('#picker-cancel').click();
  await expect(page.locator('#picker')).toBeHidden();
  expect((await page.locator('.cell').allTextContents()).join('')).toBe(before.join(''));
});

// Cancel has to mean cancel even while a deal is in flight. `onStart` is async, so on a
// slow connection the dialog sits open with every control live for as long as the module
// fetch takes; before the busy guard, Cancel closed over the pending deal, which landed
// seconds later and replaced the board -- and persist() then overwrote the save of the
// game the player had just chosen to keep, past recovering by reload.
test('Cancel during a slow deal leaves the board alone, and Start cannot deal twice', async ({ page }) => {
  await blockServiceWorker(page);
  let release: () => void = (): void => {};
  const held: Promise<void> = new Promise((r) => { release = () => r(); });
  await page.route(lazyChunk('subjects', 'food'), async (route) => { await held; await route.continue(); });

  await openBoard(page, '/?seed=1&subject=nature/birds');
  const before = (await page.locator('.cell').allTextContents()).join('');

  await page.locator('#catbtn').click();
  await page.locator('#picker-select').selectOption('food');
  await page.locator('#picker-start').click();

  // Mid-flight: both controls are disabled, so neither a second Start nor a Cancel can
  // reach the handler, and the dialog refuses to close on a promise it cannot recall.
  await expect(page.locator('#picker-start')).toBeDisabled();
  await expect(page.locator('#picker-cancel')).toBeDisabled();
  await page.locator('#picker-cancel').click({ force: true });
  await expect(page.locator('#picker')).toBeVisible();
  expect((await page.locator('.cell').allTextContents()).join('')).toBe(before);
  // Choosing again meanwhile does not bring Start back for a click the dialog would ignore.
  await page.locator('#picker-select').selectOption('sports');
  await expect(page.locator('#picker-start')).toBeDisabled();

  // Once it lands the dialog closes itself, having dealt exactly one puzzle.
  release();
  await expect(page.locator('#picker')).toBeHidden();
  await expect(page.locator('#category')).toHaveText('Food & Drink');
});

test('the picker lists every category behind a placeholder, with Start held back', async ({ page }) => {
  await page.goto('/?seed=1&subject=nature/birds');
  await page.locator('#catbtn').click();
  const opts = await page.locator('#picker-select option').allTextContents();
  expect(opts[0]).toBe('Choose a category…');
  expect(opts).toContain('Nature');
  expect(opts).toContain('Food & Drink');
  expect(opts).toHaveLength(CATEGORIES.length + 1);
  // Random is the header's one-click New game, so the list holds only choosable things
  // and Start has nothing to start until one is picked.
  await expect(page.locator('#picker-start')).toBeDisabled();
  await expect(page.locator('#picker-surprise')).toHaveCount(0);
  await page.locator('#picker-select').selectOption('food');
  await expect(page.locator('#picker-start')).toBeEnabled();
});

test('choosing a category deals a subject from it', async ({ page }) => {
  await page.goto('/?seed=1&subject=nature/birds');
  await page.locator('#catbtn').click();
  await page.locator('#picker-select').selectOption('food');
  await page.locator('#picker-start').click();
  await expect(page.locator('#picker')).toBeHidden();
  await expect(page.locator('#category')).toHaveText('Food & Drink');
});

test('New game deals a random game in one click, without opening the picker', async ({ page }) => {
  // Truly random: content.test.ts guarantees all 25 categories have a module, so the
  // draw can be what it says it is rather than a pinned Math.random.
  await openBoard(page, '/?seed=1&subject=nature/birds');
  const before = await page.locator('#letters').textContent();
  await page.locator('#newbtn').click();
  await expect(page.locator('#picker')).toBeHidden();
  await expect.poll(() => page.locator('#letters').textContent()).not.toBe(before);
  await expect(page.locator('#count')).toContainText('0 of');
  await expect(page.locator('#toast')).toBeHidden();   // nothing was in progress, so nothing to undo
});

test('a one-click deal over a board in progress offers Undo, which brings it back', async ({ page }) => {
  await page.goto('/?seed=1&subject=nature/birds');
  const first = (await page.locator('.w').first().textContent() as string).toUpperCase();
  await dragCells(page, await findWordInGrid(page, first));
  const board = await page.locator('#letters').textContent();
  await page.locator('#newbtn').click();
  await expect(page.locator('#toast')).toBeVisible();
  await expect(page.locator('#toast-msg')).toHaveText('New game dealt.');
  await page.locator('#toast-undo').click();
  await expect(page.locator('#toast')).toBeHidden();
  await expect.poll(() => page.locator('#letters').textContent()).toBe(board);
  await expect(page.locator('.w.done')).toHaveCount(1);
  await expect(page.locator('#subject')).toHaveText('Birds');
});

test('the Undo offer goes away on its own, waits while the pointer is on it, and goes on the first move', async ({ page }) => {
  await page.clock.install();
  await openBoard(page, '/?seed=1&subject=nature/birds');
  const toast = page.locator('#toast');
  const dealOverAFind = async () => {
    await findAndDrag(page, (await page.locator('.w').first().textContent() as string).toUpperCase());
    await page.locator('#newbtn').click();
    await expect(toast).toBeVisible();
  };
  await dealOverAFind();
  // On Undo itself: the rest of the toast lets the pointer through to the board.
  const box = (await page.locator('#toast-undo').boundingBox() as {x:number, y:number, width:number, height:number});
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await skipAhead(page, 7000);
  await expect(toast).toBeVisible();
  await page.mouse.move(5, 5);
  await skipAhead(page, 7000);
  await expect(toast).toBeHidden();
  await dealOverAFind();
  await page.locator('#gridbox').click({ position: { x: 30, y: 30 } });
  await expect(toast).toBeHidden();
});

test('the category chevron opens the pane and reports it', async ({ page }) => {
  await page.goto('/?seed=1&subject=nature/birds');
  const chev = page.locator('#catbtn');
  await expect(chev).toHaveAttribute('aria-expanded', 'false');
  await chev.click();
  await expect(page.locator('#picker')).toBeVisible();
  await expect(chev).toHaveAttribute('aria-expanded', 'true');
  // The title, not the select: focusing a select from a tap opens it at once on an iPhone.
  await expect(page.locator('#picker-title')).toBeFocused();
  await page.locator('#picker-cancel').click();
  await expect(chev).toHaveAttribute('aria-expanded', 'false');
  await expect(chev).toBeFocused();
});

// The dialog replaces the old confirm, so the warning it absorbed has to survive:
// an accidental tap mid-board must still say what it is about to cost.
test('the warning shows only when a board is in progress', async ({ page }) => {
  await page.goto('/?seed=1&subject=nature/birds');
  await page.locator('#catbtn').click();
  await expect(page.locator('#picker-warning')).toBeHidden();
  await page.locator('#picker-cancel').click();

  const first = (await page.locator('.w').first().textContent() as string).toUpperCase();
  await dragCells(page, await findWordInGrid(page, first));
  await page.locator('#catbtn').click();
  await expect(page.locator('#picker-warning')).toBeVisible();
  await expect(page.locator('#picker-warning')).toHaveText('Start a new game? Your progress will be lost.');
});

test('Escape closes the picker', async ({ page }) => {
  await page.goto('/?seed=1&subject=nature/birds');
  await page.locator('#catbtn').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('#picker')).toBeHidden();
});

// The win card deliberately bypasses the dialog: a winning streak should not be
// interrupted by a form.
test('the win card deals a game without opening the picker', async ({ page }) => {
  await openBoard(page, '/?seed=1&subject=nature/birds');
  for (const el of await page.locator('.w').all()) {
    const w = (await el.textContent() as string).toUpperCase();
    await dragCells(page, await findWordInGrid(page, w));
  }
  await expect(page.locator('#win')).toBeVisible();
  await page.locator('#winbtn').click();
  await expect(page.locator('#picker')).toBeHidden();
  await expect(page.locator('#win')).toBeHidden();
});

// A category whose module cannot be fetched is the offline case, forced here with
// page.route rather than by naming a category that happens to lack a file — so this
// stays honest now that every category has one.
test('a category that fails to load stays open, reports the failure inline, and disables the option', async ({ page }) => {
  await blockServiceWorker(page);
  await page.goto('/?seed=1&subject=nature/birds');
  await page.route(lazyChunk('subjects', 'food'), route => route.abort());

  await page.locator('#catbtn').click();
  await page.locator('#picker-select').selectOption('food');
  await page.locator('#picker-start').click();

  await expect(page.locator('#picker')).toBeVisible();
  await expect(page.locator('#picker-error')).toBeVisible();
  await expect(page.locator('#picker-error')).toHaveText("Food & Drink isn't available offline yet. Try another category.");
  // Reset to the placeholder rather than left pointing at the option that just failed.
  await expect(page.locator('#picker-select')).toHaveValue('');
  await expect(page.locator('#picker-select option[value="food"]')).toBeDisabled();
  // Focus stays in the dialog, not on the page the dialog covers.
  await expect(page.locator('#picker-title')).toBeFocused();

  // The dialog is still usable: a different, working category still deals, closing it.
  await page.locator('#picker-select').selectOption('nature');
  await page.locator('#picker-start').click();
  await expect(page.locator('#picker')).toBeHidden();
  await expect(page.locator('#category')).toHaveText('Nature');
});

// A failed deal clears the category that failed, not one chosen while it was loading.
test('a category chosen while a failing deal loads is kept, ready to start', async ({ page }) => {
  await blockServiceWorker(page);
  await openBoard(page, '/?seed=1&subject=nature/birds');
  let fail: () => void = (): void => {};
  const held = new Promise((r) => { fail = () => r(undefined); });
  await page.route(lazyChunk('subjects', 'food'), async (route) => { await held; await route.abort(); });
  await page.locator('#catbtn').click();
  await page.locator('#picker-select').selectOption('food');
  await page.locator('#picker-start').click();
  await page.locator('#picker-select').selectOption('sports');
  fail();
  await expect(page.locator('#picker-error')).toBeVisible();
  await expect(page.locator('#picker-select')).toHaveValue('sports');
  await expect(page.locator('#picker-start')).toBeEnabled();
});

// Undo used to regenerate the old board from its save. A deal steered by the coverage bag
// does not regenerate identically, so Undo brought back different words. Five ordinary
// deals of one subject leave its bag partly drawn, which is the case that broke.
test('Undo brings back the exact board, even one the coverage bag steered', async ({ page }) => {
  for (let i = 0; i < 5; i++) await page.goto('/?subject=nature/birds');
  await page.waitForSelector('#letters .cell');
  const first = (await page.locator('.w').first().textContent() as string).toUpperCase();
  await dragCells(page, await findWordInGrid(page, first));
  const words = await page.locator('.w').allTextContents();
  const board = await page.locator('#letters').textContent();
  await page.locator('#newbtn').click();
  await expect(page.locator('#toast')).toBeVisible();
  await page.locator('#toast-undo').click();
  await expect.poll(() => page.locator('#letters').textContent()).toBe(board);
  expect(await page.locator('.w').allTextContents()).toEqual(words);
  await expect(page.locator('.w.done')).toHaveCount(1);
  await expect(page.locator('#newbtn')).toBeFocused();
});

test('pressing New game twice keeps the Undo for the board that had progress', async ({ page }) => {
  await page.goto('/?seed=1&subject=nature/birds');
  const first = (await page.locator('.w').first().textContent() as string).toUpperCase();
  await dragCells(page, await findWordInGrid(page, first));
  const board = await page.locator('#letters').textContent();
  await page.locator('#newbtn').click();
  await expect(page.locator('#toast')).toBeVisible();
  const second = await page.locator('#letters').textContent();
  await page.locator('#newbtn').click();
  await expect.poll(() => page.locator('#letters').textContent()).not.toBe(second);
  await expect(page.locator('#toast')).toBeVisible();
  await page.locator('#toast-undo').click();
  await expect.poll(() => page.locator('#letters').textContent()).toBe(board);
  await expect(page.locator('#subject')).toHaveText('Birds');
});

test('Escape does not cancel a one-click deal that is still loading', async ({ page }) => {
  await page.route(lazyChunk('subjects'), async (route) => {
    if (!lazyChunk('subjects', 'nature').test(route.request().url())) await new Promise(r => setTimeout(r, 1200));
    await route.continue();
  });
  await openBoard(page, '/?seed=1&subject=nature/birds');
  const board = await page.locator('#letters').textContent();
  await page.evaluate(() => { Math.random = () => 0.99; });   // draw a category other than nature
  await page.locator('#newbtn').click();
  await page.keyboard.press('Escape');
  await expect.poll(() => page.locator('#letters').textContent(), { timeout: 5000 }).not.toBe(board);
});

// The Undo a second press takes over is for the board that had finds, which nothing else keeps:
// a second deal that fails must hand it back, not drop it.
test('a second New game that fails keeps the Undo for the board that had progress', async ({ page }) => {
  await blockServiceWorker(page);
  await page.route(lazyChunk('subjects', 'garden'), (route) => route.abort());
  await openBoard(page, '/?seed=1&subject=nature/birds');
  const first = (await page.locator('.w').first().textContent() as string).toUpperCase();
  await dragCells(page, await findWordInGrid(page, first));
  const board = await page.locator('#letters').textContent();
  await page.evaluate(() => { Math.random = () => 0.04; });   // the second category: Food & Drink
  await page.locator('#newbtn').click();
  await expect(page.locator('#category')).toHaveText('Food & Drink');
  await page.evaluate(() => { Math.random = () => 0.99; });   // the last: Garden, which fails
  await page.locator('#newbtn').click();
  await expect(page.locator('#toast-msg')).toHaveText("Couldn't load a new game. Check your connection.");
  await page.locator('#toast-undo').click();
  await expect.poll(() => page.locator('#letters').textContent()).toBe(board);
});

test('New game works at once after the pane supersedes a one-click deal still loading', async ({ page }) => {
  await blockServiceWorker(page);
  await page.route(lazyChunk('subjects', 'garden'), () => {});   // never answered
  await openBoard(page, '/?seed=1&subject=nature/birds');
  await page.evaluate(() => { Math.random = () => 0.99; });   // Garden
  await page.locator('#newbtn').click();
  await page.locator('#catbtn').click();
  await page.locator('#picker-cancel').click();
  await page.evaluate(() => { Math.random = () => 0.04; });   // Food & Drink
  await page.locator('#newbtn').click();
  await expect(page.locator('#category')).toHaveText('Food & Drink');
});

/** The real dialog, rebuilt by a second makePicker with a stand-in Levels side, so picker.ts
 * is tested in the page's own markup and CSS. The dock's Category and Levels keys are its openers.
 * Its tests are DEV, for /src/picker.ts. */
async function levelsPicker(page: import('@playwright/test').Page, o: { enabled?: boolean; side?: string; ready?: boolean; fail?: boolean; atStake?: boolean; } = {}) {
  await openBoard(page, '/?seed=1&subject=nature/birds');
  await page.evaluate(async ({ enabled = true, side = 'levels', ready = true, fail = false, atStake = false }) => {
    const url = '/src/picker.ts';
    const { makePicker } = await import(url);
    const old = (document.getElementById('picker') as HTMLElement);
    const root = (old.cloneNode(true) as HTMLElement);
    root.querySelector('#picker-level')?.remove();
    old.replaceWith(root);
    const w = (window as any);
    Object.assign(w, { log: [], ready, fail, enabled });
    const q = (id: string) => root.querySelector('#' + id);
    w.p2 = makePicker({ root, heading: q('picker-title'), select: q('picker-select'), warning: q('picker-warning'),
      error: q('picker-error'), start: q('picker-start'), cancel: q('picker-cancel'),
      categories: [{ id: 'nature', name: 'Nature' }], isUnavailable: () => false, isComplete: () => false,
      onStart: async (id: string) => { w.log.push(['random', id]); },
      opener: document.getElementById('catbtn'),
      levels: {
        enabled: () => w.enabled, opener: document.getElementById('levelbtn'),
        render: (host: HTMLElement) => {
          host.textContent = 'Level 12';
          if (!w.ready && !w.noButton) {
            const b = document.createElement('button');
            b.type = 'button'; b.className = 'acct-go'; b.dataset.act = 'retry'; b.textContent = 'Try again';
            host.append(b);
          }
          return { ready: w.ready, start: w.ready ? 'Play level 12' : '' };
        },
        onLevel: async () => { w.log.push(['level']); if (w.fail) throw new Error('offline'); },
      } });
    w.p2.open(atStake, side);
  }, o);
}
const picks = (page: import('@playwright/test').Page) => page.evaluate(() => (window as any).log);

test('the Levels key opens the dialog titled Levels, in the category\'s place, and Start plays the level', DEV, async ({ page }) => {
  await levelsPicker(page);
  await expect(page.locator('#picker-title')).toHaveText('Levels');
  await expect(page.locator('#pickercard')).toHaveAccessibleName('Levels');
  await expect(page.locator('#picker-select')).toBeHidden();
  await expect(page.locator('label[for="picker-select"]')).toBeHidden();
  await expect(page.locator('#picker-level')).toHaveText('Level 12');
  await expect(page.locator('#levelbtn')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#catbtn')).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#picker-start')).toHaveText('Play level 12');
  await page.locator('#picker-start').click();
  await expect(page.locator('#picker')).toBeHidden();
  expect(await picks(page)).toEqual([['level']]);
  await expect(page.locator('#levelbtn')).toBeFocused();
  await expect(page.locator('#levelbtn')).toHaveAttribute('aria-expanded', 'false');
});

test('the Category key opens the category list only, titled New game', DEV, async ({ page }) => {
  await levelsPicker(page, { side: 'category' });
  await expect(page.locator('#picker-title')).toHaveText('New game');
  await expect(page.locator('#picker-level')).toBeHidden();
  await expect(page.locator('#picker-select')).toBeVisible();
  await expect(page.locator('#catbtn')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#levelbtn')).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#picker-start')).toHaveText('Start');
  await expect(page.locator('#picker-start')).toBeDisabled();
  await page.locator('#picker-select').selectOption('nature');
  await page.locator('#picker-start').click();
  expect(await picks(page)).toEqual([['random', 'nature']]);
  await expect(page.locator('#catbtn')).toBeFocused();
  // Then the Levels key: the dialog on its other side.
  await page.evaluate(() => (window as any).p2.open(false, 'levels'));
  await expect(page.locator('#picker-title')).toHaveText('Levels');
  await expect(page.locator('#picker-select')).toBeHidden();
});

test('a Levels side with nothing to start has no Start and no warning until it is redrawn ready', DEV, async ({ page }) => {
  await levelsPicker(page, { ready: false, atStake: true });
  await expect(page.locator('#picker-start')).toBeHidden();
  await expect(page.locator('#picker-warning')).toBeHidden();
  await expect(page.locator('#picker-level .acct-go')).toHaveText('Try again');
  await page.evaluate(() => { const w = (window as any); w.ready = true; w.p2.refresh(); });
  await expect(page.locator('#picker-start')).toBeEnabled();
  await expect(page.locator('#picker-start')).toHaveText('Play level 12');
  await expect(page.locator('#picker-warning')).toBeVisible();
});

test('focus inside the Levels pane survives a redraw: to the key that does the same, else to Start, else to the heading', DEV, async ({ page }) => {
  await levelsPicker(page, { ready: false });
  const retry = page.locator('#picker-level').getByRole('button', { name: 'Try again' });
  await retry.focus();
  await page.evaluate(() => (window as any).p2.refresh());
  await expect(retry).toBeFocused();   // the new one
  await page.evaluate(() => { const w = (window as any); w.ready = true; w.p2.refresh(); });
  await expect(page.locator('#picker-start')).toBeFocused();
  // Focus outside the pane is left where it is.
  await page.locator('#picker-cancel').focus();
  await page.evaluate(() => (window as any).p2.refresh());
  await expect(page.locator('#picker-cancel')).toBeFocused();
  // No button and no Start to go to: the heading.
  await page.evaluate(() => { const w = (window as any); w.ready = false; w.p2.refresh(); });
  await retry.focus();
  await page.evaluate(() => { const w = (window as any); w.noButton = true; w.p2.refresh(); });
  await expect(page.locator('#picker-title')).toBeFocused();
});

test('without accounts there is no Levels side, whichever key asked', DEV, async ({ page }) => {
  await levelsPicker(page, { enabled: false, side: 'levels' });
  await expect(page.locator('#picker-title')).toHaveText('New game');
  await expect(page.locator('#picker-level')).toBeHidden();
  await expect(page.locator('#picker-select')).toBeVisible();
  await expect(page.locator('#picker-start')).toHaveText('Start');
});

test('a level that cannot load keeps the dialog open and says so', DEV, async ({ page }) => {
  await levelsPicker(page, { fail: true });
  await page.locator('#picker-start').click();
  await expect(page.locator('#picker-error')).toHaveText("This level isn't available offline yet. Try again once you're back online.");
  await expect(page.locator('#picker')).toBeVisible();
  await expect(page.locator('#picker-start')).toBeEnabled();
  await expect(page.locator('#picker-start')).toBeFocused();   // to try again
  // Opened again, on either side, the message is gone.
  await page.locator('#picker-cancel').click();
  await page.evaluate(() => (window as any).p2.open(false, 'category'));
  await expect(page.locator('#picker-error')).toBeHidden();
});

// A refresh comes after every sync, as when the tab is shown again, so it keeps a message about
// nothing that changed: offline, the level still cannot load.
test('a failed level\'s message stays through a refresh that changes nothing, and goes once online or the level changes', DEV, async ({ page }) => {
  await levelsPicker(page, { fail: true });
  const error = page.locator('#picker-error');
  await page.locator('#picker-start').click();
  await expect(error).toBeVisible();
  await page.evaluate(() => (window as any).p2.refresh());
  await expect(error).toBeVisible();
  await page.evaluate(() => (window as any).p2.refresh(true));
  await expect(error).toBeHidden();
  await page.locator('#picker-start').click();
  await expect(error).toBeVisible();
  await page.evaluate(() => { const w = (window as any); w.ready = false; w.p2.refresh(); });
  await expect(error).toBeHidden();
});
