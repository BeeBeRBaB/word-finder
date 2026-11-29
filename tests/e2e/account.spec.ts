import { test, expect } from '@playwright/test';
import { openBoard, DEV } from './helpers.js';

import type { Page } from '@playwright/test';

// account.ts on its own: each test mounts it in a host in an open dialog, the Levels side under the
// New game dialog's heading and the sign-in form in the Settings card, against a stand-in for
// levelplay.ts that records what it was asked. Every test is DEV: it imports /src/account.ts into the
// page, which only the dev server serves.
test.use({ serviceWorkers: 'block' });

/** @param what 'levels' or 'signin' */
async function mount(page: Page, status: object, what: string, progress: object|null = null) {
  await page.goto('/?seed=1&subject=nature/birds');
  await page.click(what === 'levels' ? '#catbtn' : '#appearance');
  await page.evaluate(async ({ status, what, progress }) => {
    const url = '/src/account.ts';
    const m = await import(url);
    const w = (window as any);
    w.calls = [];
    let s: any = status, p: any = progress;
    w.next = null;   // the error the next sign-in throws, or null to succeed
    w.gate = null;   // a promise the next sign-in waits on
    const attempt = (kind: string) => async (u: string, pw: string) => {
      w.calls.push([kind, u, pw]);
      if (w.gate) await w.gate;
      if (w.next) { const e = Object.assign(new Error(w.next.message), { code: w.next.code }); throw e; }
      return { uid: 'uid-1', username: u };
    };
    // As levelplay.ts: no progress without a session, though the device keeps its copy.
    const play = {
      status: () => s, progress: () => (s.signedIn ? p : null),
      signIn: attempt('signIn'), signUp: attempt('signUp'),
      signOut: () => { w.calls.push(['signOut']); s = { ...s, signedIn: false }; },
    };
    const host = document.createElement(what === 'levels' ? 'div' : 'section');
    host.id = 'acct-host';
    if (what === 'levels') document.querySelector('#pickercard h2')?.after(host);
    else document.getElementById('settings-body')?.prepend(host);
    // Drawn again, as a sync landing does, optionally with a new status and progress.
    w.redraw = (next: any, nextProgress: any) => {
      if (next) s = next;
      if (nextProgress !== undefined) p = nextProgress;
      w.result = m.renderLevels(host, play, { difficulty: 'easy', onSignIn: () => w.calls.push(['onSignIn']),
        onRetry: () => w.calls.push(['onRetry']), onSignOut: () => w.calls.push(['onSignOut']) });
    };
    if (what === 'levels') w.redraw();
    else m.renderSignIn(host, play, { onDone: (a: any) => w.calls.push(['onDone', a.username]) });
  }, { status, what, progress });
}

const calls = (page: Page) => page.evaluate(() => (window as any).calls);
const result = (page: Page) => page.evaluate(() => (window as any).result);
const OUT = { signedIn: false, username: null, level: 0, points: 0, pending: false, error: null };
const IN = { signedIn: true, username: 'ana_reads', level: 12, points: 4210, pending: false, error: null };
const PROGRESS = { seed: 7, level: 12, points: 4210, history: [], current: null };

test('signed out, Levels pitches them and offers Sign in as its accent key, with nothing to start', DEV, async ({ page }) => {
  await mount(page, OUT, 'levels', PROGRESS);
  const host = page.locator('#acct-host');
  await expect(host).toContainText('Numbered puzzles that get harder as you go. Your level and points follow you to any device.');
  await expect(host.locator('.acct-lvl')).toHaveCount(0);
  await expect(host.locator('.acct-go')).toHaveText('Sign in');
  expect(await result(page)).toEqual({ ready: false, start: '' });
  await host.getByRole('button', { name: 'Sign in' }).click();
  expect(await calls(page)).toEqual([['onSignIn']]);
});

test('signed in, Levels shows the profile over the level to play next, at the difficulty setting', DEV, async ({ page }) => {
  await mount(page, IN, 'levels', PROGRESS);
  const host = page.locator('#acct-host');
  await expect(host.locator('.acct-avatar')).toHaveText('A');
  await expect(host.locator('.acct-avatar')).toHaveAttribute('aria-hidden', 'true');
  await expect(host.locator('.acct-name')).toHaveText('ana_reads');
  await expect(host.locator('.acct-line')).toHaveText('4,210 points · saved');
  await expect(host.locator('.acct-lvl')).toHaveText('Level 12');
  await expect(host.locator('.acct-lvl-line')).toHaveText('Easy difficulty');
  expect(await result(page)).toEqual({ ready: true, start: 'Play level 12' });
  // Sign out is the one button, and a surface key: Start is the dialog's accent key.
  await expect(host.getByRole('button')).toHaveCount(1);
  await expect(host.locator('.acct-go')).toHaveCount(0);
  await host.getByRole('button', { name: 'Sign out' }).click();
  expect(await calls(page)).toEqual([['signOut'], ['onSignOut']]);
});

test('a level already started is continued at its own difficulty, and one point is singular', DEV, async ({ page }) => {
  const current = { level: 3, subject: 'nature/birds', difficulty: 'hard', events: [], elapsedMs: 0 };
  await mount(page, { ...IN, points: 1 }, 'levels', { ...PROGRESS, level: 3, points: 1, current });
  await expect(page.locator('#acct-host .acct-line')).toHaveText('1 point · saved');
  await expect(page.locator('#acct-host .acct-lvl-line')).toHaveText('Hard difficulty');
  expect(await result(page)).toEqual({ ready: true, start: 'Continue level 3' });
});

test('a 20-character username is cut short rather than running under Sign out', DEV, async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await mount(page, { ...IN, username: 'mmmmmmmmmmmmmmmmmmmm', pending: true }, 'levels', PROGRESS);
  await page.locator('#acct-host').getByRole('button', { name: 'Sign out' }).click();   // the wider "Sign out anyway"
  // Text overflowing its box does not move the box, so clipping is what keeps it off the button.
  const m = await page.evaluate(() => {
    const name = (document.querySelector('#acct-host .acct-name') as HTMLElement);
    const btn = (document.querySelector('#acct-host .acct-seg button') as HTMLElement);
    return { right: name.getBoundingClientRect().right, left: btn.getBoundingClientRect().left, btnRight: btn.getBoundingClientRect().right,
      contained: name.scrollWidth <= name.clientWidth || getComputedStyle(name).overflowX === 'hidden' };
  });
  expect(m.right).toBeLessThanOrEqual(m.left);
  expect(m.contained).toBe(true);
  expect(m.btnRight).toBeLessThanOrEqual(320);
});

test('signing out with progress not saved online asks once more', DEV, async ({ page }) => {
  await mount(page, { ...IN, pending: true, error: 'offline' }, 'levels', PROGRESS);
  const host = page.locator('#acct-host');
  await expect(host.locator('.acct-line')).toHaveText('4,210 points · offline, saved here');
  await host.getByRole('button', { name: 'Sign out' }).click();
  await expect(host.getByRole('alert')).toHaveText("Your latest progress isn't saved online yet. Signing out here loses it.");
  expect(await calls(page)).toEqual([]);
  // A sync landing meanwhile redraws the side: the question stands, and the rest moves on.
  await page.evaluate(({ st, p }) => (window as any).redraw(st, p), { st: { ...IN, level: 13, points: 4300, pending: true, error: 'offline' }, p: { ...PROGRESS, level: 13, points: 4300 } });
  await expect(host.locator('.acct-line')).toHaveText('4,300 points · offline, saved here');
  await expect(host.locator('.acct-lvl')).toHaveText('Level 13');
  await expect(host.locator('.acct-warn')).toBeVisible();
  await host.getByRole('button', { name: 'Sign out anyway' }).click();
  expect(await calls(page)).toEqual([['signOut'], ['onSignOut']]);
});

test('once the progress is saved, a redraw drops the warning and Sign out signs out', DEV, async ({ page }) => {
  await mount(page, { ...IN, pending: true, error: 'offline' }, 'levels', PROGRESS);
  const host = page.locator('#acct-host');
  await host.getByRole('button', { name: 'Sign out' }).click();
  await page.evaluate((st) => (window as any).redraw(st), IN);
  await expect(host.locator('.acct-warn')).toBeHidden();
  await host.getByRole('button', { name: 'Sign out', exact: true }).click();
  expect(await calls(page)).toEqual([['signOut'], ['onSignOut']]);
});

test('signed in with no progress to deal from, it says so and offers to try again as its accent key', DEV, async ({ page }) => {
  await mount(page, IN, 'levels', null);
  const host = page.locator('#acct-host');
  await expect(host.locator('.acct-line')).toHaveText("Your levels haven't loaded yet.");
  // An alert, so the line is read out again each time a Try again fails and draws it anew.
  await expect(host.getByRole('alert')).toHaveText('Check your connection, then try again.');
  expect(await result(page)).toEqual({ ready: false, start: '' });
  await expect(host.locator('.acct-go')).toHaveText('Try again');
  await host.getByRole('button', { name: 'Try again' }).click();
  expect(await calls(page)).toEqual([['onRetry']]);
  const b = await host.getByRole('button', { name: 'Try again' }).boundingBox();
  expect(b && b.height).toBeGreaterThanOrEqual(44);
  await expect(host.getByRole('button', { name: 'Sign out' })).toBeVisible();
});

test('the form signs in with what was typed, and Enter submits it', DEV, async ({ page }) => {
  await mount(page, OUT, 'signin');
  await page.getByLabel('Username').fill('Ana_Reads');
  await page.getByLabel('Password').fill('hunter22');
  await page.getByLabel('Password').press('Enter');
  await expect.poll(() => calls(page)).toEqual([['signIn', 'Ana_Reads', 'hunter22'], ['onDone', 'Ana_Reads']]);
  await expect(page.getByLabel('Password')).toHaveValue('');
  await expect(page.getByLabel('Password')).toHaveAttribute('autocomplete', 'current-password');
});

test('a refused attempt shows why, keeps the username, and focuses the field to fix', DEV, async ({ page }) => {
  await mount(page, OUT, 'signin');
  await page.evaluate(() => { (window as any).next = { code: 'credentials', message: 'Wrong username or password.' }; });
  await page.getByLabel('Username').fill('ana');
  await page.getByLabel('Password').fill('nope12');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText('Wrong username or password.');
  await expect(page.getByLabel('Password')).toBeFocused();
  await expect(page.getByLabel('Username')).toHaveValue('ana');
  await page.evaluate(() => { (window as any).next = { code: 'invalid', message: 'Usernames are 3–20 letters, numbers or underscores.' }; });
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText('Usernames are 3–20 letters, numbers or underscores.');
  await expect(page.getByLabel('Username')).toBeFocused();
});

test('Create an account switches the same form to sign-up', DEV, async ({ page }) => {
  await mount(page, OUT, 'signin');
  await page.getByRole('button', { name: 'Create an account' }).click();
  await expect(page.getByLabel('Password')).toHaveAttribute('autocomplete', 'new-password');
  await page.getByLabel('Username').fill('bo');
  await page.getByLabel('Password').fill('secret1');
  await page.evaluate(() => { (window as any).next = { code: 'taken', message: 'That username is taken.' }; });
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText('That username is taken.');
  await expect(page.getByLabel('Username')).toBeFocused();
  // Switching back clears the message and offers Sign in again.
  await page.getByRole('button', { name: 'Sign in instead' }).click();
  await expect(page.getByRole('alert')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
  expect((await calls(page)).map((c: string[]) => c[0])).toEqual(['signUp']);
});

test('while an attempt is in flight the form is busy, and a second submit sends nothing', DEV, async ({ page }) => {
  await mount(page, OUT, 'signin');
  await page.evaluate(() => { const w = (window as any); w.gate = new Promise(r => { w.release = r; }); });
  await page.getByLabel('Username').fill('ana');
  await page.getByLabel('Password').fill('hunter22');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.locator('.acct-form')).toHaveAttribute('aria-busy', 'true');
  await expect(page.getByRole('button', { name: 'Signing in…', exact: true })).toBeDisabled();
  // Said by its label, not by dimming, which took some looks' text under 3:1.
  for (const b of await page.locator('.acct-form button').all()) await expect(b).toHaveCSS('opacity', '1');
  await page.evaluate(() => document.querySelector('.acct-form')?.dispatchEvent(new Event('submit', { cancelable: true })));
  await page.evaluate(() => (window as any).release());
  await expect.poll(() => calls(page)).toEqual([['signIn', 'ana', 'hunter22'], ['onDone', 'ana']]);
  await expect(page.locator('.acct-form')).toHaveAttribute('aria-busy', 'false');
  await expect(page.locator('.acct-submit')).toHaveText('Sign in');
});

test('every control is a 44px touch target, and the fields are 16px so iOS does not zoom', DEV, async ({ page }) => {
  await mount(page, OUT, 'signin');
  const sizes = await page.evaluate(() => [...document.querySelectorAll('#acct-host input, #acct-host button')].map(el => {
    const r = el.getBoundingClientRect();
    return { h: Math.round(r.height), w: Math.round(r.width), font: getComputedStyle(el).fontSize, tag: el.tagName };
  }));
  expect(sizes.length).toBe(4);
  for (const s of sizes) {
    expect(s.h).toBeGreaterThanOrEqual(44);
    expect(s.w).toBeGreaterThanOrEqual(44);
    if (s.tag === 'INPUT') expect(s.font).toBe('16px');
  }
  // The board's html,body rule turns both off; a field without them back cannot be typed in on iOS.
  for (const f of await page.evaluate(() => [...document.querySelectorAll('#acct-host input')].map(el => [getComputedStyle(el).touchAction, getComputedStyle(el).userSelect]))) {
    expect(f).toEqual(['manipulation', 'text']);
  }
});

test('the score card footnote is the account\'s new total', DEV, async ({ page }) => {
  await openBoard(page, '/?seed=1&subject=nature/birds');
  const lines = await page.evaluate(async () => {
    const url = '/src/account.ts';
    const m = await import(url);
    const card = (document.getElementById('wincard') as HTMLElement);
    return [5644, 1].map((points) => {
      m.showLevelWin(card, card.querySelector('h2'), 12, { breakdown: { lines: [], total: 0 }, progress: { points } },
        { reduceMotion: true, countdownMs: 0, onNext() {} }).cancel();
      return card.querySelector('.sc-all')?.textContent;
    });
  });
  expect(lines).toEqual(['5,644 points in all', '1 point in all']);
});

/** The real win card, showing, with a level's score card in it. */
async function levelWin(page: Page, opts: object = {}) {
  // The board first: its deal clears the win card, so one landing late would take this one.
  await openBoard(page, '/?seed=1&subject=nature/birds');
  await page.evaluate(async (opts) => {
    const url = '/src/account.ts', scoring = '/src/scoring.ts';
    const m = await import(url);
    const { scoreLevel } = await import(scoring);
    const W = ['ROBIN', 'WREN', 'OWL', 'HERON', 'FINCH', 'CRANE', 'EAGLE', 'SWIFT'];
    const breakdown = scoreLevel({ events: W.map((w, i) => ({ word: w, at: 9000 * (i + 1), revealed: i === 7 })), elapsedMs: 96000, difficulty: 'normal', wordCount: 8 });
    const w = (window as any);
    w.calls = [];
    w.m = m;
    w.card = document.getElementById('wincard');
    w.title = w.card.querySelector('h2');
    (document.getElementById('win') as HTMLElement).style.display = 'flex';
    w.pb = m.showLevelWin(w.card, w.title, 12, { breakdown, progress: { points: 5644 } },
      { onNext: () => w.calls.push('next'), ...opts });
  }, opts);
}

test('a level\'s win card names the level and plays its score, with the new total under it', DEV, async ({ page }) => {
  await levelWin(page, { reduceMotion: true, focus: true });
  const card = page.locator('#wincard');
  await expect(card.locator('h2')).toHaveText('Level 12 complete');
  await expect(card).toHaveAttribute('data-level', '12');
  // Right under the title, so it reads before the plain card's parts the stylesheet hides.
  expect(await page.evaluate(() => document.querySelector('#wincard h2')?.nextElementSibling?.className)).toBe('sc-host');
  await expect(card.locator('.sc-all')).toHaveText('5,644 points in all');
  await expect(card.getByRole('button', { name: /Next level/ })).toBeFocused();
  await card.getByRole('button', { name: /Next level/ }).click();
  expect(await calls(page)).toEqual(['next']);
});

// A phone in split screen: one row cut the countdown to "Nex…", so Next level goes under it.
for (const [w, h] of [[412, 360], [463, 400]]) test(`at ${w}x${h} the score card's countdown is whole and nothing scrolls`, DEV, async ({ page }) => {
  await page.setViewportSize({ width: w, height: h });
  await levelWin(page, { focus: true });
  await page.evaluate(() => (window as any).pb.skip());
  await page.locator('#wincard').evaluate((e) => Promise.all(e.getAnimations().map(a => a.finished)));
  await expect(page.locator('#wincard .sc-line')).toBeVisible();
  const m = await page.evaluate(() => {
    const win = (document.getElementById('win') as HTMLElement);
    const count = (document.querySelector('.sc-count') as HTMLElement);
    const go = (document.querySelector('.sc-go') as HTMLElement);
    return { scroll: win.scrollHeight - win.clientHeight, clipped: count.scrollWidth > count.clientWidth, goBottom: go.getBoundingClientRect().bottom };
  });
  expect(m.clipped, 'the countdown is cut short').toBe(false);
  expect(m.scroll).toBeLessThanOrEqual(0);
  expect(m.goBottom).toBeLessThanOrEqual(h);
});

test('while the score plays, focus waits on Skip', DEV, async ({ page }) => {
  await levelWin(page, { focus: true });
  await expect(page.locator('#wincard .sc-skip')).toBeFocused();
});

test('clearing it puts the plain card back, and twice is harmless', DEV, async ({ page }) => {
  await levelWin(page, { countdownMs: 0, reduceMotion: true });
  await page.evaluate(() => { const w = (window as any); w.m.clearLevelWin(w.card, w.title); });
  const card = page.locator('#wincard');
  await expect(card.locator('h2')).toHaveText('Puzzle solved!');
  await expect(card).not.toHaveAttribute('data-level');
  await expect(card.locator('.sc-host')).toHaveCount(0);
  await page.evaluate(() => { const w = (window as any); w.m.clearLevelWin(w.card, w.title); });
  await expect(card.locator('h2')).toHaveText('Puzzle solved!');
});

test('showing a second level replaces the first score card rather than stacking it', DEV, async ({ page }) => {
  await levelWin(page, { countdownMs: 0, reduceMotion: true });
  await page.evaluate(() => {
    const w = (window as any);
    w.m.showLevelWin(w.card, w.title, 13, { breakdown: { lines: [], total: 0 }, progress: { points: 1 } },
      { reduceMotion: true, countdownMs: 0, onNext() {} });
  });
  const card = page.locator('#wincard');
  await expect(card.locator('.sc-host')).toHaveCount(1);
  await expect(card.locator('h2')).toHaveText('Level 13 complete');
  await expect(card.locator('.sc-all')).toHaveText('1 point in all');
  await page.evaluate(() => { const w = (window as any); w.m.clearLevelWin(w.card, w.title); });
  await expect(card.locator('h2')).toHaveText('Puzzle solved!', { timeout: 1000 });
});
