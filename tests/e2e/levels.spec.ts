import { test, expect } from '@playwright/test';
import { findAndDrag, quickDrag, skipAhead, lazyChunk, setHidden, goOnline, fakeFirebase, signedInAs, EMAIL_DOMAIN } from './helpers.js';

import type { Page } from '@playwright/test';
import type { FakeFirebase } from './helpers.js';

// Levels as a player meets them, against a stand-in for Firebase. The service worker is blocked so
// every request reaches page.route.
test.use({ serviceWorkers: 'block' });

const PROGRESS = { v: 1, seed: 4242, level: 3, points: 420, history: [], current: null };
/** PROGRESS once another device has finished its level 3. */
const FINISHED = { ...PROGRESS, level: 4, points: 900, history: [{ level: 3, subject: 'x/y', difficulty: 'normal', score: 480, ms: 60000, reveals: 0, at: 1 }] };
const MOVED = 'Another device carried on with this level on another board.';
const SIGNED_OUT = "You've been signed out, so this game no longer counts as a level.";

/** ana_reads, signed in on this device with PROGRESS in the cloud, on a board of nature/birds. */
async function returning(page: Page): Promise<{ fb: FakeFirebase; uid: string; }> {
  const fb = fakeFirebase();
  const uid = fb.add('ana_reads', 'hunter22');
  fb.put(uid, PROGRESS);
  await fb.install(page);
  await signedInAs(page, uid, 'ana_reads');
  await page.goto('/?subject=nature/birds');
  return { fb, uid };
}

/** The dock's Levels key: the dialog on the account and its level. */
async function levelsSide(page: Page) {
  await page.click('#levelbtn');
  await expect(page.locator('#picker-level')).toBeVisible();
}

/** Levels' Start, from the board: PROGRESS's level 3. */
async function playLevel3(page: Page) {
  await levelsSide(page);
  await page.click('#picker-start');
  await expect(page.locator('#leveltag')).toHaveText('Level 3');
}

/** The words on the list, as the grid spells them. */
const listWords = async (page: Page) => (await page.locator('#list .w').allTextContents()).map(w => w.trim().toUpperCase());

/** Find every word still on the list, each with a real drag (in one move: see quickDrag), so the
 * level is played and timed as a player plays it. */
async function findTheRest(page: Page) {
  for (const w of await page.locator('#list .w:not(.done):not(.glow)').allTextContents()) await findAndDrag(page, w.trim().toUpperCase(), quickDrag);
}

/** Every word on the list but the last, found; returns the list. */
async function findAllButOne(page: Page): Promise<string[]> {
  const words = await listWords(page);
  for (const w of words.slice(0, -1)) await findAndDrag(page, w, quickDrag);
  return words;
}

/** The first word on the list still to find, found. */
async function findFirst(page: Page): Promise<string> {
  const word = ((await page.locator('#list .w:not(.done):not(.glow)').first().textContent()) ?? '').trim().toUpperCase();
  await findAndDrag(page, word, quickDrag);
  return word;
}

/** This device's copy of the account's levels. */
const levelsSave = (page: Page): Promise<any> => page.evaluate(() => JSON.parse(localStorage.getItem('wordfinder-levels-v1') ?? 'null'));
/** This device's stored session, or null once signed out. */
const session = (page: Page) => page.evaluate(() => localStorage.getItem('wordfinder-session-v1'));
/** The puzzles this device has solved. */
const solves = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('wordfinder-progress-v1') ?? '{}').puzzles ?? 0);
/** How many finds the cloud holds for the level in progress. */
const cloudFinds = (fb: FakeFirebase, uid: string) => () => fb.progress(uid)?.current?.events?.length;

/** Another device's finds of `words` on the level in progress, saved to the cloud. */
function foundElsewhere(fb: FakeFirebase, uid: string, words: string[]) {
  const p = fb.progress(uid);
  fb.put(uid, { ...p, current: { ...p.current, events: [...p.current.events, ...words.map((word, i) => ({ word, at: p.current.elapsedMs + 1 + i, revealed: false }))] } });
}

/** From the Levels dialog signed out: Sign in as ana_reads, which comes back to Levels. */
async function signInAgain(page: Page) {
  await page.locator('#picker-level').getByRole('button', { name: 'Sign in' }).click();
  await page.getByLabel('Username').fill('ana_reads');
  await page.getByLabel('Password').fill('hunter22');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.locator('#picker-level .acct-name')).toHaveText('ana_reads');
}

test('signing up from Levels comes back to it, and a level plays through to its score card and is saved online', async ({ page }) => {
  const fb = fakeFirebase();
  await fb.install(page);
  await page.goto('/?subject=nature/birds');
  await expect(page.locator('#levelbtn')).toHaveAccessibleName('Levels');
  await levelsSide(page);
  await expect(page.locator('#picker-title')).toHaveText('Levels');
  await expect(page.locator('#levelbtn')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#catbtn')).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#picker-level')).toContainText('Numbered puzzles that get harder as you go.');
  // No level to deal, so no Start: Sign in is the accent key.
  await expect(page.locator('#picker-start')).toBeHidden();
  await expect(page.locator('#picker-level .acct-go')).toHaveText('Sign in');
  await page.locator('#picker-level').getByRole('button', { name: 'Sign in' }).click();
  // Settings, at its Sign in page, ready to type.
  await expect(page.locator('#settings-signinpage')).toBeVisible();
  await expect(page.getByLabel('Username')).toBeFocused();
  // Back goes back to Levels, not to the rest of Settings.
  await page.click('#signin-back');
  await expect(page.locator('#settings')).toBeHidden();
  await expect(page.locator('#picker-title')).toHaveText('Levels');
  await page.locator('#picker-level').getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByLabel('Username')).toBeFocused();
  await page.getByRole('button', { name: 'Create an account' }).click();
  await page.getByLabel('Username').fill('ana_reads');
  await page.getByLabel('Password').fill('hunter22');
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  // Back in Levels, with the profile over level 1 to play.
  await expect(page.locator('#settings')).toBeHidden();
  await expect(page.locator('#picker')).toBeVisible();
  await expect(page.locator('#picker-title')).toHaveText('Levels');
  await expect(page.locator('#picker-level .acct-avatar')).toHaveText('A');
  await expect(page.locator('#picker-level .acct-name')).toHaveText('ana_reads');
  await expect(page.locator('#picker-level .acct-line')).toHaveText(/^0 points · /);
  await expect(page.locator('#picker-level .acct-lvl')).toHaveText('Level 1');
  await expect(page.locator('#picker-level .acct-lvl-line')).toHaveText('Normal difficulty');
  await expect(page.locator('#picker-start')).toHaveText('Play level 1');
  await expect(page.locator('#levelbtn')).toHaveAccessibleName('Level 1');
  await page.click('#picker-start');
  await expect(page.locator('#picker')).toBeHidden();
  // The title card keeps the category, with the level's tag after it.
  await expect(page.locator('#leveltag')).toHaveText('Level 1');
  await expect(page.locator('#category')).toHaveText(/^(?!Level)\S/);
  const uid = fb.users.get(`ana_reads@${EMAIL_DOMAIN}`)?.uid ?? '';
  await findTheRest(page);
  // The level's score card, not the plain one.
  const card = page.locator('#wincard');
  await expect(card.locator('h2')).toHaveText('Level 1 complete');
  await expect(page.locator('#winbtn')).toBeHidden();
  await expect(page.locator('#solved')).toBeHidden();
  await card.getByRole('button', { name: 'Skip' }).click();
  await expect(card.locator('.sc-all')).toHaveText(/^[\d,]+ points in all$/);
  await expect.poll(() => fb.progress(uid)?.level).toBe(2);
  const saved = fb.progress(uid);
  expect(saved.points).toBeGreaterThan(0);
  expect(saved.history).toHaveLength(1);
  await expect(card.locator('.sc-all')).toHaveText(`${saved.points.toLocaleString('en-US')} points in all`);
  await expect(card.getByRole('button', { name: 'Next level' })).toBeFocused();
  // Next level deals level 2.
  await card.getByRole('button', { name: 'Next level' }).click();
  await expect(page.locator('#win')).toBeHidden();
  await expect(page.locator('#leveltag')).toHaveText('Level 2');
  await expect(card.locator('h2')).toHaveText('Puzzle solved!');
});

// Every device deals 13x13 since 2026-11-30. A phone's game of a level on the 10x10 board it dealt
// before then is still the level on every device (of two games of one level, the smaller board's
// wins), and plays out at 10x10, through a reload, to its end; the level after it is 13x13.
test('a level begun on the old 10x10 board plays out at 10x10 on any device, and the next level is 13x13', async ({ page }) => {
  const { fb, uid } = await returning(page);
  await playLevel3(page);
  await expect(page.locator('#letters .cell')).toHaveCount(169);
  await findFirst(page);
  const { subject } = (await levelsSave(page)).current;
  // A phone's game of the level on its 10x10 board, from before. Dealt again, the level hears of it
  // from the save on the way out, and lets this board go.
  fb.put(uid, { ...PROGRESS, current: { level: 3, subject, difficulty: 'normal', size: 10, elapsedMs: 50000, events: [] } });
  await levelsSide(page);
  await page.click('#picker-start');
  await expect(page.locator('#toast-msg')).toHaveText(MOVED);
  await expect(page.locator('#leveltag')).not.toHaveText('Level 3');
  await playLevel3(page);
  await expect(page.locator('#letters .cell')).toHaveCount(100);
  await expect(page.locator('#list .w')).toHaveCount(8);
  const board = await page.locator('#letters').textContent();
  await findFirst(page);
  await page.goto('/');
  await expect(page.locator('#leveltag')).toHaveText('Level 3');
  await expect(page.locator('#letters')).toHaveText(board ?? '');
  await expect(page.locator('#list .w.done')).toHaveCount(1);
  await findTheRest(page);
  const card = page.locator('#wincard');
  await expect(card.locator('h2')).toHaveText('Level 3 complete');
  await card.getByRole('button', { name: 'Next level' }).click();
  await expect(page.locator('#leveltag')).toHaveText('Level 4');
  await expect(page.locator('#letters .cell')).toHaveCount(169);
  await expect(page.locator('#list .w')).toHaveCount(12);
});

// The fixture closes only its own context; a second device's would run on into later tests.
const devices: import('@playwright/test').BrowserContext[] = [];
test.afterEach(async () => { await Promise.all(devices.splice(0).map(c => c.close())); });

/** A second device signed in to the account: a phone, with its own storage. */
async function phoneOf(browser: import('@playwright/test').Browser, baseURL: string|undefined, fb: FakeFirebase, uid: string): Promise<Page> {
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  devices.push(context);
  const phone = await context.newPage();
  await fb.install(phone);
  await signedInAs(phone, uid, 'ana_reads');
  await phone.goto('/?subject=nature/birds');
  return phone;
}

// Every device deals the level on one board, so a phone picks up a laptop's game of it, finds and
// all, and the laptop's game hears the phone's finds rather than letting the level go.
test('a phone picks up a level begun on a laptop on the same board, finds and all', async ({ page, browser, baseURL }) => {
  const { fb, uid } = await returning(page);
  await playLevel3(page);
  await expect(page.locator('#letters .cell')).toHaveCount(169);
  const board = await page.locator('#letters').textContent();
  const found = [await findFirst(page)];
  await setHidden(page, true);
  await expect.poll(cloudFinds(fb, uid)).toBe(1);
  const phone = await phoneOf(browser, baseURL, fb, uid);
  await levelsSide(phone);
  await phone.click('#picker-start');
  await expect(phone.locator('#leveltag')).toHaveText('Level 3');
  await expect(phone.locator('#letters')).toHaveText(board ?? '');
  await expect(phone.locator('#list .w.done')).toHaveCount(1);
  found.push(await findFirst(phone));
  await setHidden(phone, true);
  await expect.poll(cloudFinds(fb, uid)).toBe(2);
  expect(fb.progress(uid).current.size).toBe(13);
  await setHidden(page, false);
  await expect(page.locator('#leveltag')).toHaveText('Level 3');
  await expect(page.locator('#toast-msg')).not.toHaveText(MOVED);
  // The phone's game survives a reload, with both finds.
  await phone.goto('/');
  await expect(phone.locator('#leveltag')).toHaveText('Level 3');
  await expect.poll(async () => (await phone.locator('#list .w.done').allTextContents()).map(w => w.trim().toUpperCase()).sort())
    .toEqual([...found].sort());
});

test('Undo does not take back a level another device carried on with on a smaller board', async ({ page }) => {
  const { fb, uid } = await returning(page);
  await playLevel3(page);
  const subject = await page.locator('#subject').textContent();
  await findFirst(page);
  /** @returns this device's copy of the level in progress */
  const local = async (): Promise<any> => (await levelsSave(page)).current;
  const phone = { level: 3, subject: (await local()).subject, difficulty: 'normal', size: 10, elapsedMs: 50000,
    events: [{ word: 'NOVA', at: 1, revealed: false }] };
  fb.put(uid, { ...PROGRESS, current: phone });
  await page.click('#newbtn');   // leaving the level saves it, and that sync takes the phone's game
  await expect(page.locator('#toast-undo')).toBeVisible();
  await expect.poll(local).toEqual(phone);
  await page.click('#toast-undo');
  await expect(page.locator('#subject')).toHaveText(subject ?? '');
  await expect(page.locator('#leveltag')).not.toHaveText('Level 3');
  expect(await local()).toEqual(phone);
});

test('a level in progress survives a reload with its finds, then scores as the same level', async ({ page }) => {
  const { fb, uid } = await returning(page);
  await levelsSide(page);
  await expect(page.locator('#picker-level .acct-lvl')).toHaveText('Level 3');
  await expect(page.locator('#picker-level .acct-lvl-line')).toHaveText('Normal difficulty');
  await page.click('#picker-start');
  await expect(page.locator('#leveltag')).toHaveText('Level 3');
  for (const w of (await listWords(page)).slice(0, 2)) await findAndDrag(page, w, quickDrag);
  const before = await page.locator('#letters').textContent();
  // A plain visit, as a reload of one would be: ?subject= in the URL deals that subject afresh.
  await page.goto('/');
  await expect(page.locator('#leveltag')).toHaveText('Level 3');
  await expect(page.locator('#letters')).toHaveText(before ?? '');
  await expect(page.locator('#list .w.done')).toHaveCount(2);
  // Kept, so New game does not warn that it is lost.
  await levelsSide(page);
  await expect(page.locator('#picker-warning')).toBeHidden();
  await page.click('#picker-cancel');
  await findTheRest(page);
  await expect(page.locator('#wincard h2')).toHaveText('Level 3 complete');
  await expect.poll(() => fb.progress(uid)?.level).toBe(4);
  const saved = fb.progress(uid);
  expect(saved.history[0].level).toBe(3);
  expect(saved.points).toBeGreaterThan(420);
});

// Saves from before boards were stored hold only the seed, and a level's board is not the
// random deal's: it is rebuilt at the level's own difficulty, or its finds miss the words.
test('a level saved without its board is rebuilt as the level, at its difficulty', async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('wordfinder-settings-v1')) localStorage.setItem('wordfinder-settings-v1', JSON.stringify({ difficulty: 'hard' }));
  });
  await returning(page);
  await playLevel3(page);
  await findFirst(page);
  const before = await page.locator('#letters').textContent();
  await page.evaluate(() => {
    const { cells, placements, ...rest } = JSON.parse(localStorage.getItem('wordfinder-save-v1') ?? '{}');
    localStorage.setItem('wordfinder-save-v1', JSON.stringify(rest));
  });
  await page.goto('/');
  await expect(page.locator('#leveltag')).toHaveText('Level 3');
  await expect(page.locator('#letters')).toHaveText(before ?? '');
  await expect(page.locator('#list .w.done')).toHaveCount(1);
});

test('a one-click New game leaves a level with its finds kept, and Undo or Levels brings it back', async ({ page }) => {
  const { fb, uid } = await returning(page);
  await playLevel3(page);
  const first = await findFirst(page);
  const board = await page.locator('#letters').textContent();
  await page.click('#newbtn');
  await expect(page.locator('#toast-undo')).toBeVisible();
  await expect(page.locator('#leveltag')).not.toHaveText('Level 3');
  // Saved online as the level in progress, with its find.
  await expect.poll(() => fb.progress(uid)?.current?.events?.map((e: any) => e.word)).toEqual([first]);
  await page.click('#toast-undo');
  await expect(page.locator('#leveltag')).toHaveText('Level 3');
  await expect(page.locator('#letters')).toHaveText(board ?? '');
  await expect(page.locator('#list .w.done')).toHaveCount(1);
  // And from the Levels key, after a random game: the level already started is continued.
  await page.click('#newbtn');
  await expect(page.locator('#leveltag')).not.toHaveText('Level 3');
  await levelsSide(page);
  await expect(page.locator('#picker-start')).toHaveText('Continue level 3');
  await page.click('#picker-start');
  await expect(page.locator('#leveltag')).toHaveText('Level 3');
  await expect(page.locator('#letters')).toHaveText(board ?? '');
  await expect(page.locator('#list .w.done')).toHaveCount(1);
});

test('leaving the page holds a level score card\'s countdown, as it cancels the plain card\'s, and Next level still deals', async ({ page }) => {
  await page.clock.install();
  await returning(page);
  await playLevel3(page);
  await findTheRest(page);
  const card = page.locator('#wincard');
  await card.getByRole('button', { name: 'Skip' }).click();
  await expect(card.locator('.sc-line')).toBeVisible();
  await setHidden(page, true);
  await setHidden(page, false);
  await expect(card.locator('.sc-line')).toBeHidden();
  await skipAhead(page, 11000);   // past the countdown it no longer has
  await expect(page.locator('#leveltag')).toHaveText('Level 3');
  await card.getByRole('button', { name: 'Next level' }).click();
  await expect(page.locator('#leveltag')).toHaveText('Level 4');
});

test('closing a level\'s score card stops its countdown', async ({ page }) => {
  await page.clock.install();
  await returning(page);
  await playLevel3(page);
  await findTheRest(page);
  const card = page.locator('#wincard');
  await card.getByRole('button', { name: 'Skip' }).click();
  await expect(card.locator('.sc-line')).toBeVisible();
  await page.click('#winclose');
  await skipAhead(page, 11000);   // past the countdown
  await expect(page.locator('#leveltag')).toHaveText('Level 3');
});

test('Levels shows the account, Settings no longer does, and signing out leaves an ordinary board', async ({ page }) => {
  await returning(page);
  await expect(page.locator('#levelbtn')).toHaveAccessibleName('Level 3');
  await expect(page.locator('#levelbtn .keylabel')).toHaveText('Level 3');
  await levelsSide(page);
  await page.click('#picker-start');
  await expect(page.locator('#leveltag')).toHaveText('Level 3');
  await page.click('#appearance');
  await expect(page.locator('#settings')).not.toContainText('ana_reads');
  await expect(page.locator('#settings')).not.toContainText('Sign out');
  await page.click('#settings-close');
  await levelsSide(page);
  const lv = page.locator('#picker-level');
  await expect(lv.locator('.acct-name')).toHaveText('ana_reads');
  await expect(lv.locator('.acct-line')).toHaveText('420 points · saved');
  await expect(page.locator('#picker-start')).toHaveText('Continue level 3');
  await lv.getByRole('button', { name: 'Sign out' }).click();
  await expect(lv.getByRole('button', { name: 'Sign in' })).toBeFocused();
  await expect(lv).toContainText('Numbered puzzles');
  await expect(page.locator('#picker-start')).toBeHidden();
  await expect(page.locator('#leveltag')).toBeHidden();
  await expect(page.locator('#levelbtn')).toHaveAccessibleName('Levels');
  // Closed, focus goes back to the key that opened it.
  await page.click('#picker-cancel');
  await expect(page.locator('#levelbtn')).toBeFocused();
  await expect(page.locator('#levelbtn')).toHaveAttribute('aria-expanded', 'false');
});

test('a level finished on another device lets go of this board when the account syncs', async ({ page }) => {
  const { fb, uid } = await returning(page);
  await playLevel3(page);
  fb.put(uid, FINISHED);
  await goOnline(page);
  await expect(page.locator('#toast-msg')).toHaveText('This level was finished on another device.');
  await expect(page.locator('#leveltag')).not.toHaveText('Level 3');
  await levelsSide(page);
  await expect(page.locator('#picker-start')).toHaveText('Play level 4');
});

test('a level let go under Settings says so once Settings closes, for the toast\'s full time', async ({ page }) => {
  await page.clock.install();
  const { fb, uid } = await returning(page);
  await playLevel3(page);
  await page.click('#appearance');
  fb.put(uid, FINISHED);
  await goOnline(page);
  const toast = page.locator('#toast');
  await expect(page.locator('#toast-msg')).toHaveText('This level was finished on another device.');
  await skipAhead(page, 7000);
  await expect(toast).toBeVisible();   // under Settings, where it cannot be read, it waits
  await page.keyboard.press('Escape');
  await skipAhead(page, 4000);
  await expect(toast).toBeVisible();
  await skipAhead(page, 2500);
  await expect(toast).toBeHidden();
});

test('a level let go under New game is not news once the next level is dealt from it', async ({ page }) => {
  const { fb, uid } = await returning(page);
  await playLevel3(page);
  await levelsSide(page);
  fb.put(uid, FINISHED);
  await goOnline(page);
  await expect(page.locator('#toast-msg')).toHaveText('This level was finished on another device.');
  await expect(page.locator('#picker-start')).toHaveText('Play level 4');
  await page.click('#picker-start');
  await expect(page.locator('#leveltag')).toHaveText('Level 4');
  await expect(page.locator('#toast')).toBeHidden({ timeout: 1000 });
});

// Two devices that each began the account's progress, as when its first save never reached the
// cloud: the cloud's copy wins, and this level number is another board there.
for (const [where, level] of [['at this level', 3], ['further on', 5]]) {
  test(`a level replaced by another device's progress ${where} says so, not that it was finished`, async ({ page }) => {
    const { fb, uid } = await returning(page);
    await playLevel3(page);
    fb.put(uid, { ...PROGRESS, seed: 777, level });
    await goOnline(page);
    await expect(page.locator('#toast-msg')).toHaveText('Your progress from another device replaced this level.');
    await expect(page.locator('#leveltag')).not.toHaveText('Level 3');
  });
}

test('Undo brings a level back as an ordinary board once another device\'s progress replaced it', async ({ page }) => {
  const { fb, uid } = await returning(page);
  await playLevel3(page);
  const subject = await page.locator('#subject').textContent();
  await findFirst(page);
  await page.click('#newbtn');
  await expect(page.locator('#toast-undo')).toBeVisible();
  await expect.poll(cloudFinds(fb, uid)).toBe(1);
  fb.put(uid, { ...PROGRESS, seed: 777 });
  await goOnline(page);
  await expect.poll(async () => (await levelsSave(page)).seed).toBe(777);
  await page.click('#toast-undo');
  await expect(page.locator('#subject')).toHaveText(subject ?? '');
  await expect(page.locator('#leveltag')).not.toHaveText('Level 3');
  await findTheRest(page);
  await expect(page.locator('#wincard h2')).toHaveText('Puzzle solved!');
  expect(fb.progress(uid)).toEqual({ ...PROGRESS, seed: 777 });
});

test('a tab coming back reads the cloud before it saves, so it never writes over a level finished elsewhere', async ({ page }) => {
  const { fb, uid } = await returning(page);
  await playLevel3(page);
  await findFirst(page);
  await setHidden(page, true);
  await expect.poll(cloudFinds(fb, uid)).toBe(1);
  // Meanwhile another device finishes levels 3 and 4.
  const ahead = { ...PROGRESS, level: 5, points: 1500, history: [3, 4].map(level => ({ level, subject: 'x/y', difficulty: 'normal', score: 540, ms: 60000, reveals: 0, at: 1 })) };
  fb.put(uid, ahead);
  await setHidden(page, false);
  await expect(page.locator('#toast-msg')).toHaveText('This level was finished on another device.');
  await setHidden(page, true);
  await page.waitForTimeout(300);
  expect(fb.progress(uid)).toEqual(ahead);
});

test('a reveal stays a reveal across a reload, and the level scores it as one', async ({ page }) => {
  const { fb, uid } = await returning(page);
  await playLevel3(page);
  await page.click('#reveal');
  await expect(page.locator('#list .w.done, #list .w.glow')).toHaveCount(1);
  await page.goto('/');
  await expect(page.locator('#leveltag')).toHaveText('Level 3');
  // Signing out and in again re-links the board from its own save, reveal and all.
  await levelsSide(page);
  await expect(page.locator('#picker-level .acct-line')).toHaveText('420 points · saved');   // the reload's sync saved the reveal
  await page.locator('#picker-level').getByRole('button', { name: 'Sign out' }).click();
  await signInAgain(page);
  await expect(page.locator('#picker-level .acct-name')).toHaveText('ana_reads');
  await page.click('#picker-start');
  await expect(page.locator('#leveltag')).toHaveText('Level 3');
  await findTheRest(page);
  await expect(page.locator('#wincard h2')).toHaveText('Level 3 complete');
  await expect.poll(() => fb.progress(uid)?.level).toBe(4);
  expect(fb.progress(uid).history[0].reveals).toBe(1);
});

test('a sign-in from Levels that lands after Settings was closed stays out of the way', async ({ page }) => {
  const fb = fakeFirebase();
  await fb.install(page);
  // Hold Auth's answer until Settings is closed.
  let release: () => void = (): void => {};
  const held = new Promise(r => { release = () => r(undefined); });
  await page.route(/identitytoolkit/, async (route) => { await held; await route.fallback(); });
  await page.goto('/?subject=nature/birds');
  await levelsSide(page);
  await page.locator('#picker-level').getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('button', { name: 'Create an account' }).click();
  await page.getByLabel('Username').fill('ana_reads');
  await page.getByLabel('Password').fill('hunter22');
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(page.locator('#settings')).toBeHidden();
  release();
  await expect.poll(() => fb.users.size).toBe(1);
  await page.waitForTimeout(300);
  await expect(page.locator('#picker')).toBeHidden();
});

test('a session that lapses leaves an ordinary board, and Next level then deals a random game', async ({ page }) => {
  const { fb } = await returning(page);
  await playLevel3(page);
  // The refresh token is refused from here on, and the stored session has run out.
  await fb.refuse(page);
  await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('wordfinder-session-v1') || '{}');
    localStorage.setItem('wordfinder-session-v1', JSON.stringify({ ...s, expiresAt: 0 }));
  });
  await page.goto('/');
  await expect(page.locator('#leveltag')).not.toHaveText('Level 3');
  await expect(page.locator('#letters .cell')).not.toHaveCount(0);
});

test('a session refused mid-level says so when the player is back, and signing in again picks the level up', async ({ page }) => {
  const { fb, uid } = await returning(page);
  await playLevel3(page);
  const words = await listWords(page);
  await findAndDrag(page, words[0]);
  await fb.refuse(page);
  await setHidden(page, true);    // the save on the way out is refused, which signs this device out
  await setHidden(page, false);
  await expect(page.locator('#toast-msg')).toHaveText(SIGNED_OUT);
  await expect(page.locator('#leveltag')).not.toHaveText('Level 3');
  await findAndDrag(page, words[1]);
  // Signing in again: the board is the level it was, with both finds on it.
  await fb.honour(page);
  await levelsSide(page);
  await signInAgain(page);
  await page.keyboard.press('Escape');
  await expect(page.locator('#leveltag')).toHaveText('Level 3');
  await setHidden(page, true);
  await expect.poll(() => fb.progress(uid)?.current?.events?.map((e: any) => e.word)).toEqual(words.slice(0, 2));
});

test('a sign-out raised under Levels is not news once signing in again there picks the level up', async ({ page }) => {
  const { fb } = await returning(page);
  await playLevel3(page);
  await findFirst(page);
  await fb.refuse(page);
  await levelsSide(page);
  // The unsent find's sync, with Levels open, is refused, which signs this device out.
  await goOnline(page);
  await expect(page.locator('#toast-msg')).toHaveText(SIGNED_OUT);
  await expect(page.locator('#picker-level')).toContainText('Numbered puzzles');
  await fb.honour(page);
  await signInAgain(page);
  await expect(page.locator('#leveltag')).toHaveText('Level 3');
  await page.keyboard.press('Escape');
  await expect(page.locator('#toast')).toBeHidden({ timeout: 1000 });
});

test('a level dealt again as the session lapses says so, and signing in again picks it back up', async ({ page }) => {
  const { fb, uid } = await returning(page);
  await playLevel3(page);
  await findFirst(page);
  await fb.refuse(page);
  // Dealt again: leaving the board saves it, which is refused and signs this device out.
  await levelsSide(page);
  await page.click('#picker-start');
  await expect(page.locator('#toast-msg')).toHaveText(SIGNED_OUT);
  await expect(page.locator('#leveltag')).not.toHaveText('Level 3');
  await fb.honour(page);
  await levelsSide(page);
  await signInAgain(page);
  await page.keyboard.press('Escape');
  await expect(page.locator('#leveltag')).toHaveText('Level 3');
  await expect(page.locator('#toast')).toBeHidden();
  await findFirst(page);
  await setHidden(page, true);
  await expect.poll(cloudFinds(fb, uid)).toBe(2);
});

// Level 3 of seed 4242 is in Space, a category this page has not loaded, so its deal waits on
// the network while the session is refused.
test('a session that lapses while Levels deals a level asks to sign in, not about the network', async ({ page }) => {
  const { fb } = await returning(page);
  await levelsSide(page);
  let release: () => void = (): void => {};
  const held = new Promise((r) => { release = () => r(undefined); });
  await page.route(lazyChunk('subjects', 'space'), async (route) => { await held; await route.continue(); });
  await page.click('#picker-start');
  await fb.refuse(page);
  await goOnline(page);   // its sync is refused
  await expect.poll(() => session(page)).toBeNull();
  release();
  await expect(page.locator('#picker-level').getByRole('button', { name: 'Sign in' })).toBeVisible();
  await expect(page.locator('#picker-error')).toBeHidden();
  // Start went with the level, so focus is on the key that stands in for it.
  await expect(page.locator('#picker-start')).toBeHidden();
  await expect(page.locator('#picker-level').getByRole('button', { name: 'Sign in' })).toBeFocused();
  await expect(page.locator('#leveltag')).not.toHaveText(/^Level/);
});

test('Undo brings a level back as an ordinary board once the session has lapsed, and says why', async ({ page }) => {
  const { fb } = await returning(page);
  await playLevel3(page);
  await findFirst(page);
  await fb.refuse(page);
  await page.click('#newbtn');   // the save on the way out is refused, which signs this device out
  await expect.poll(() => session(page)).toBeNull();
  await page.click('#toast-undo');
  await expect(page.locator('#list .w.done')).toHaveCount(1);
  await expect(page.locator('#leveltag')).not.toHaveText('Level 3');
  await expect(page.locator('#toast-msg')).toHaveText(SIGNED_OUT);
});

// The score card comes up a moment after the last find. A sync landing in that moment used to let
// go of the level, so the card read "Level 3 complete" over a header that no longer said Level 3.
test('a sync between the last find and the score card leaves the level in the header', async ({ page }) => {
  await page.clock.install();   // the card waits on the clock (paused below), so the sync is sure to land first
  await returning(page);
  await playLevel3(page);
  const words = await findAllButOne(page);
  await page.clock.pauseAt(Date.now() + 1000);   // installed, the clock still runs: stop it
  await findAndDrag(page, words[words.length - 1], quickDrag);
  const synced = page.waitForResponse((r) => r.url().startsWith('https://firestore.') && r.request().method() === 'GET');
  await goOnline(page);
  await synced;
  await page.waitForTimeout(300);
  await expect(page.locator('#leveltag')).toHaveText('Level 3');
  await skipAhead(page, 1000);
  await expect(page.locator('#wincard h2')).toHaveText('Level 3 complete');
  await expect(page.locator('#leveltag')).toHaveText('Level 3');
});

test('signing out between the last find and the score card shows the plain win card', async ({ page }) => {
  await page.clock.install();   // the card waits on the clock (paused below)
  await returning(page);
  await playLevel3(page);
  const words = await findAllButOne(page);
  await page.clock.pauseAt(Date.now() + 1000);   // installed, the clock still runs: stop it
  await findAndDrag(page, words[words.length - 1], quickDrag);
  await levelsSide(page);
  await page.locator('#picker-level').getByRole('button', { name: 'Sign out' }).click();
  await page.click('#picker-cancel');
  await skipAhead(page, 1000);
  await expect(page.locator('#win')).toBeVisible();
  await expect(page.locator('#wincard h2')).toHaveText('Puzzle solved!');
  await expect(page.locator('#wincard')).not.toHaveAttribute('data-level');
});

// A level won here was banked at its last find, so a session that lapses afterwards takes nothing.
test('a level finished here goes quietly when the session lapses afterwards', async ({ page }) => {
  const { fb, uid } = await returning(page);
  await playLevel3(page);
  await findTheRest(page);
  await expect(page.locator('#wincard h2')).toHaveText('Level 3 complete');
  await expect.poll(() => fb.progress(uid)?.level).toBe(4);
  await page.locator('#winclose').click();
  await fb.refuse(page);
  await goOnline(page);   // its sync is refused
  await expect.poll(() => session(page)).toBeNull();
  await expect(page.locator('#leveltag')).not.toHaveText(/^Level/);
  await expect(page.locator('#toast')).toBeHidden();
});

test('a session that lapses while a score card shows makes Next level deal a random game', async ({ page }) => {
  const { fb, uid } = await returning(page);
  await playLevel3(page);
  await findTheRest(page);
  const card = page.locator('#wincard');
  await expect(card.locator('h2')).toHaveText('Level 3 complete');
  await expect.poll(() => fb.progress(uid)?.level).toBe(4);
  await fb.refuse(page);
  await goOnline(page);   // its sync is refused
  await card.getByRole('button', { name: 'Skip' }).click();
  await card.getByRole('button', { name: 'Next level' }).click();
  await expect(page.locator('#toast-msg')).toHaveText("You're signed out, so this is a random game.");
  await expect(page.locator('#leveltag')).not.toHaveText(/^Level/);
  await expect(page.locator('#win')).toBeHidden();
});

test('when the finds of two devices together complete a level, the one being looked at shows its score card', async ({ page }) => {
  const { fb, uid } = await returning(page);
  await playLevel3(page);
  const words = await findAllButOne(page);
  await setHidden(page, true);
  await expect.poll(cloudFinds(fb, uid)).toBe(words.length - 1);
  // Meanwhile another device found the last word.
  foundElsewhere(fb, uid, words.slice(-1));
  await setHidden(page, false);
  await expect(page.locator('#wincard h2')).toHaveText('Level 3 complete');
  await expect.poll(() => fb.progress(uid)?.level).toBe(4);
});

test('a level a sync completes while Levels is open ends with the next level there, saved', async ({ page }) => {
  const { fb, uid } = await returning(page);
  await playLevel3(page);
  const words = await findAllButOne(page);
  await setHidden(page, true);
  await expect.poll(cloudFinds(fb, uid)).toBe(words.length - 1);
  await setHidden(page, false);
  await levelsSide(page);
  const line = page.locator('#picker-level .acct-line'), level = page.locator('#picker-level .acct-lvl');
  await expect(line).toHaveText(/ · saved$/);
  await expect(level).toHaveText('Level 3');
  // Another device finds the last word, and this one hears of it with Levels open.
  foundElsewhere(fb, uid, words.slice(-1));
  await goOnline(page);
  await expect.poll(() => fb.progress(uid)?.level).toBe(4);
  await expect(level).toHaveText('Level 4');
  await expect(line).toHaveText(/ · saved$/);
  await expect(page.locator('#picker-start')).toHaveText('Play level 4');
});

test('a level the account\'s finds complete when the page reloads shows its score card, as one solve', async ({ page }) => {
  const { fb, uid } = await returning(page);
  await playLevel3(page);
  const words = await findAllButOne(page);
  await setHidden(page, true);
  await expect.poll(cloudFinds(fb, uid)).toBe(words.length - 1);
  // Another device found the last word, and this one comes back by a reload.
  foundElsewhere(fb, uid, words.slice(-1));
  await page.goto('/');
  await expect(page.locator('#wincard h2')).toHaveText('Level 3 complete');
  await expect(page.locator('#list .w.done')).toHaveCount(words.length);
  await expect.poll(() => fb.progress(uid)?.level).toBe(4);
  expect(await solves(page)).toBe(1);
});

test('a level the account\'s finds completed while another game was on shows its score card when played', async ({ page }) => {
  const { fb, uid } = await returning(page);
  await playLevel3(page);
  const words = await listWords(page);
  await findAndDrag(page, words[0]);
  await page.click('#newbtn');
  await expect(page.locator('#leveltag')).not.toHaveText('Level 3');
  await expect.poll(cloudFinds(fb, uid)).toBe(1);
  // Another device finds the rest, and this one hears of it when the player comes back.
  foundElsewhere(fb, uid, words.slice(1));
  await setHidden(page, true);
  await setHidden(page, false);
  await levelsSide(page);
  await expect(page.locator('#picker-start')).toHaveText('Continue level 3');
  await page.click('#picker-start');
  await expect(page.locator('#wincard h2')).toHaveText('Level 3 complete');
  await expect.poll(() => fb.progress(uid)?.level).toBe(4);
  expect(await solves(page)).toBe(1);
});

test('a level finished while signed out is banked on signing in again, and not counted twice', async ({ page }) => {
  const { fb, uid } = await returning(page);
  await playLevel3(page);
  const words = await listWords(page);
  await findAndDrag(page, words[0]);
  await fb.refuse(page);
  await setHidden(page, true);    // the save on the way out is refused, which signs this device out
  await setHidden(page, false);
  await expect(page.locator('#leveltag')).not.toHaveText('Level 3');
  for (const w of words.slice(1)) await findAndDrag(page, w, quickDrag);
  await expect(page.locator('#win')).toBeVisible();
  expect(await solves(page)).toBe(1);
  await page.click('#winclose');   // the finished board stays, rather than the next game coming
  await fb.honour(page);
  await levelsSide(page);
  await signInAgain(page);
  // Banked as the account signs in, and Levels and its key say so.
  await expect(page.locator('#picker-level .acct-lvl')).toHaveText('Level 4');
  await expect(page.locator('#levelbtn')).toHaveAccessibleName('Level 4');
  await expect.poll(() => fb.progress(uid)?.level).toBe(4);
  expect(await solves(page)).toBe(1);
});

// A landscape iPhone in Safari: both sides of New game and the level's score card have to fit 340px.
for (const [w, h] of [[852, 340]]) {
  test(`New game and a level's score card fit ${w}x${h} without scrolling`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    const { fb, uid } = await returning(page);
    await findFirst(page);
    // A game in progress, so the warning shows too.
    await page.click('#catbtn');
    await expect(page.locator('#picker-warning')).toBeVisible();
    const fits = (card: string) => page.evaluate((sel) => {
      const c = (document.querySelector(sel) as HTMLElement);
      return { scroll: c.scrollHeight - c.clientHeight, bottom: c.getBoundingClientRect().bottom, vh: innerHeight };
    }, card);
    let f = await fits('#pickercard');
    expect(f.scroll, 'Category side').toBeLessThanOrEqual(0);
    await page.click('#picker-cancel');
    await levelsSide(page);
    await expect(page.locator('#picker-warning')).toBeVisible();
    await expect(page.locator('#picker-level .acct-lvl')).toHaveText('Level 3');
    // Measured once the card has risen in, not part-way up.
    await page.locator('#pickercard').evaluate(c => Promise.all(c.getAnimations().map(a => a.finished)));
    f = await fits('#pickercard');
    expect(f.scroll, 'Levels side').toBeLessThanOrEqual(0);
    expect(f.bottom).toBeLessThanOrEqual(f.vh);
    await page.click('#picker-start');
    await expect(page.locator('#leveltag')).toHaveText('Level 3');
    await findTheRest(page);
    const card = page.locator('#wincard');
    await expect(card.locator('h2')).toHaveText('Level 3 complete');
    await card.getByRole('button', { name: 'Skip' }).click();
    await expect(card.locator('.sc-line')).toBeVisible();
    const m = await page.evaluate(() => {
      const win = (document.getElementById('win') as HTMLElement);
      const count = (document.querySelector('.sc-count') as HTMLElement);
      const go = (document.querySelector('.sc-go') as HTMLElement);
      return { scroll: win.scrollHeight - win.clientHeight, goBottom: go.getBoundingClientRect().bottom, vh: innerHeight,
        clipped: count.scrollWidth > count.clientWidth };
    });
    expect(m.scroll, 'the win card scrolls').toBeLessThanOrEqual(0);
    expect(m.goBottom).toBeLessThanOrEqual(m.vh);
    expect(m.clipped, 'the countdown is cut short').toBe(false);
  });
}
