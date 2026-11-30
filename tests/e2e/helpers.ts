import { expect, type Page, type Route } from '@playwright/test';
import { readdirSync } from 'node:fs';
import type { Selection } from '../../src/puzzle.js';
import type { LazyGroup } from '../../src/lazy.js';
import type { SaveData } from '../../src/storage.js';

/** Waits for the board: the deal lands after `load`, so a navigation alone does not mean one. */
const dealt = (page: Page): Promise<void> => page.locator('.cell').first().waitFor();

/** Grid origin, cell size and board size, read from the live DOM. Every deal is 13x13, but a
 * save or level from before 2026-11-30 can hold a phone's 10x10, so nothing here may assume a size — `.cell` count
 * is the source of truth, and it is a perfect square by construction. */
async function gridGeometry(page: Page): Promise<{ left: number; top: number; cell: number; pad: number; n: number; }> {
  await dealt(page);
  return page.evaluate(() => {
    const gb = document.getElementById('gridbox');
    if (!gb) throw new Error('missing #gridbox');
    const n = Math.round(Math.sqrt(document.querySelectorAll('.cell').length));
    if (!n) throw new Error('grid has not rendered yet');
    // Inside the board's border, where the cells are placed from: the cells' square as laid out.
    const r = gb.getBoundingClientRect(), c = (document.getElementById('letters') as HTMLElement).getBoundingClientRect();
    const left = r.left + gb.clientLeft;
    return { left, top: c.top - (c.left - left), cell: c.width / n, pad: c.left - left, n };
  });
}

/**
 * Every run in the rendered grid that reads `word`, by brute force over all 8 directions.
 * Pass a word to search for that one, or omit to scan every word in the list.
 *
 * More than one run can read the same word: its letters also appear inside longer words
 * (WOOD inside HARDWOOD) and, for short words, by chance in the filler. Only one of them
 * is the word's actual placement, and the DOM does not say which — so callers try them in
 * turn. Before matchWord keyed on the cell run, dragging ANY of these "found" the word,
 * which is the bug `findAndDrag` now guards. */
export async function findRunsInGrid(page: Page, word?: string): Promise<{ word: string; x0: number; y0: number; x1: number; y1: number; }[]> {
  await dealt(page);
  const runs = await page.evaluate((target) => {
    const letters = [...document.querySelectorAll('.cell')].map(e => e.textContent);
    const N = Math.round(Math.sqrt(letters.length));
    const words = target
      ? [target]
      // Every `.w` chip's textContent is set from a word string in view.ts, so it is
      // never actually null; the cast avoids widening this to a defensive `?? ''`
      // that would silently hide a real regression instead of throwing on one.
      : [...document.querySelectorAll('.w')].map(e => (e.textContent as string).toUpperCase());
    const DIRS = [[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,-1],[1,-1],[-1,1]];
    const out: { word: string; x0: number; y0: number; x1: number; y1: number; }[] = [];
    for (const w of words) {
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        for (const [dx, dy] of DIRS) {
          const ex = x + dx * (w.length - 1), ey = y + dy * (w.length - 1);
          if (ex < 0 || ex >= N || ey < 0 || ey >= N) continue;
          let ok = true;
          for (let i = 0; i < w.length; i++) {
            if (letters[(y + dy * i) * N + (x + dx * i)] !== w[i]) { ok = false; break; }
          }
          if (ok) out.push({ word: w, x0: x, y0: y, x1: ex, y1: ey });
        }
      }
    }
    return out;
  }, word);
  if (!runs.length) throw new Error(`could not locate ${word || 'any word'} in the grid`);
  return runs;
}

/**
 * The first run that reads the word. Only safe where the caller does not need the word to
 * actually register — asserting a miss, or reading geometry. To find a word for real,
 * use `findAndDrag`, which tries runs until one is accepted. */
export async function findWordInGrid(page: Page, word?: string): Promise<{ word: string; x0: number; y0: number; x1: number; y1: number; }> {
  return (await findRunsInGrid(page, word))[0];
}

/** Drag runs until the word actually crosses out, and return the run that worked.
 *
 * A word can read at several runs but is placed at exactly one, so a single drag at the
 * first match is a coin flip on any board where the word's letters recur.
 * @param drag how to drag a run */
export async function findAndDrag(page: Page, word: string, drag: typeof dragCells = dragCells): Promise<{ word: string; x0: number; y0: number; x1: number; y1: number; }> {
  const runs = await findRunsInGrid(page, word);
  for (const run of runs) {
    await drag(page, run);
    const done = await page.locator('.w.done, .w.glow').allTextContents();
    if (done.some(t => t.trim().toUpperCase() === word.toUpperCase())) return run;
  }
  throw new Error(`no run for ${word} registered as found — ${runs.length} tried`);
}

/** Put the board on screen back with every word but `left` already found, as a player who got
 * that far would leave it, and return the words still hidden. The finds go into the save and the
 * page reloads onto it at `/`, since a `?seed=` or `?subject=` URL deals over a save. A restored
 * board is the board as dealt (a seeded deal and a restore both leave the coverage bag alone)
 * and its finds count nothing: only a real find after it can be a solve.
 *
 * For tests about what follows a win rather than about finding words: a dozen real drags are
 * most of a full solve's 12s. gameplay.spec.ts keeps the one solved by hand. */
export async function leaveHidden(page: Page, left: number = 1): Promise<string[]> {
  await dealt(page);
  const hidden = await page.evaluate((left) => {
    const key = 'wordfinder-save-v1';
    const save = JSON.parse(localStorage.getItem(key) as string) as SaveData;
    const placements = save.placements as NonNullable<SaveData['placements']>;
    save.found = placements.slice(0, -left).map(({ word, x0, y0, dx, dy }) =>
      ({ word, x0, y0, x1: x0 + dx * (word.length - 1), y1: y0 + dy * (word.length - 1) }));
    localStorage.setItem(key, JSON.stringify(save));
    return placements.slice(-left).map(p => p.word);
  }, left);
  await page.goto('/');
  await dealt(page);
  await expect(page.locator('.w.done')).toHaveCount(await page.locator('.w').count() - left);
  return hidden;
}

/** Win the board on screen with one real find (see leaveHidden), and wait for the win card. */
export async function winNext(page: Page): Promise<void> {
  const [last] = await leaveHidden(page);
  await findAndDrag(page, last);
  await expect(page.locator('#win')).toBeVisible();
}

/** Same brute-force search, but only accepts a diagonally placed word. */
export async function findDiagonalWord(page: Page): Promise<{ word: string; x0: number; y0: number; x1: number; y1: number; }> {
  await dealt(page);
  const all = await page.locator('.w').allTextContents();
  for (const w of all) {
    // Every run, not just the first: the first match can be a straight ghost of a word
    // that is actually placed diagonally, which would skip a perfectly good candidate.
    for (const hit of await findRunsInGrid(page, w.toUpperCase())) {
      if (hit.x0 !== hit.x1 && hit.y0 !== hit.y1) return hit;
    }
  }
  throw new Error('no diagonally placed word in this puzzle');
}

/** The page coordinates of a cell's centre. */
export async function cellCentre(page: Page, x: number, y: number): Promise<{ x: number; y: number; }> {
  const g = await gridGeometry(page);
  return { x: g.left + g.pad + (x + 0.5) * g.cell, y: g.top + g.pad + (y + 0.5) * g.cell };
}

/** Drag across a selection using real pointer events, with intermediate steps. */
export async function dragCells(page: Page, sel: Selection): Promise<void> {
  const a = await cellCentre(page, sel.x0, sel.y0), b = await cellCentre(page, sel.x1, sel.y1);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 12 });
  await page.mouse.up();
}

/** dragCells in one move: the same real pointer events, without the dozen steps between, each of
 * which waits on a frame of the frosted board. For finds a test needs made rather than watched (a
 * level played to its end, scored from real finds); gameplay.spec.ts drags the whole path. */
export async function quickDrag(page: Page, sel: Selection): Promise<void> {
  const a = await cellCentre(page, sel.x0, sel.y0), b = await cellCentre(page, sel.x1, sel.y1);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y);
  await page.mouse.up();
}

/** dragCells with a finger: touch input through Chromium's DevTools protocol, which the page
 * receives as touch pointers. page.mouse stays a mouse, hasTouch or not. */
export async function touchDrag(page: Page, sel: Selection): Promise<void> {
  const a = await cellCentre(page, sel.x0, sel.y0), b = await cellCentre(page, sel.x1, sel.y1);
  const cdp = await page.context().newCDPSession(page);
  const at = (f: number): { x: number; y: number; }[] => [{ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) });
  for (let i = 1; i <= 12; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(i / 12) });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

/** Open a page and wait for its board. The deal lands after `load`, from a lazily imported
 * word pool, so a read straight after goto() can find no cells at all — and two empty
 * boards compare equal. */
export async function openBoard(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await dealt(page);
}

/** Move the page's clock `ms` ahead at once, firing every timer due in that time, then give
 * whatever they started (a deal's module load, a repaint) real time to land. For checks that
 * nothing happens before a deadline. Needs page.clock.install() before the page loads;
 * until this is called, time runs as normal. */
export async function skipAhead(page: Page, ms: number): Promise<void> {
  await page.clock.fastForward(ms);
  await page.waitForTimeout(500);
}

/** Remove service-worker registration before any page script runs.
 *
 * Needed by any test that intercepts a lazily imported word pool with `page.route`.
 * Once the worker calls `clients.claim()` it controls the page, and a dynamic
 * `import()` is then fetched from inside the worker's context where `page.route`
 * cannot see it — the request simply never reaches the handler and the test's
 * interception silently does nothing. */
export async function blockServiceWorker(page: Page): Promise<void> {
  await page.addInitScript(() => { delete Object.getPrototypeOf(navigator).serviceWorker; });
}

/** Start with `id` picked by hand under Manual. A change the test makes is kept. */
export async function handPickedBackground(page: Page, id: string): Promise<void> {
  await page.addInitScript((id) => {
    if (!localStorage.getItem('wordfinder-settings-v1')) {
      localStorage.setItem('wordfinder-settings-v1', JSON.stringify({ bgmode: 'manual', art: id }));
    }
  }, id);
}

/** Pick a background as a player does on the Background page: Manual, the dropdown, then its
 * option. */
export async function pickBackground(page: Page, id: string) {
  const mode = page.locator('#settings-bgmode');
  if (await mode.inputValue() !== 'manual') await mode.selectOption('manual');
  const drop = page.locator('#bgdrop');
  if (await drop.getAttribute('aria-expanded') !== 'true') await drop.click();
  await page.locator(`#bgmenu .bgtile[data-bg="${id}"]`).click();
}

/** Hide or show the page, as switching tabs does. */
export const setHidden = (page: Page, hidden: boolean): Promise<void> => page.evaluate((h) => {
  Object.defineProperty(document, 'hidden', { value: h, configurable: true });
  document.dispatchEvent(new Event('visibilitychange'));
}, hidden);

/** The browser's `online` event, which makes the page sync and retry what failed offline. */
export const goOnline = (page: Page): Promise<void> => page.evaluate(() => { window.dispatchEvent(new Event('online')); });

/** Whether the canvas `sel` (by default the background's first) has anything drawn on it. */
export const painted = (page: Page, sel = '#bg canvas'): Promise<boolean> => page.locator(sel).first().evaluate(c => {
  const cv = (c as HTMLCanvasElement);
  return !!cv.getContext('2d')?.getImageData(0, 0, cv.width, cv.height).data.some((v, i) => i % 4 === 3 && v > 0);
});

/** Open Settings and its Theme page if they are not showing, and wear `theme` in `mode`. */
export async function wearTheme(page: Page, theme: string, mode: string): Promise<void> {
  if (!(await page.locator('#settings').isVisible())) await page.locator('#appearance').click();
  if (!(await page.locator('#settings-themepage').isVisible())) await page.locator('#settings-theme').click();
  await page.locator(`.half[data-look="${theme}/${mode}"]`).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  await expect(page.locator('html')).toHaveAttribute('data-appearance', mode);
}

const FIREBASE = /^https:\/\/(identitytoolkit|securetoken|firestore)\.googleapis\.com\//;
const SESSION_HOSTS = /^https:\/\/(securetoken|firestore)\.googleapis\.com\//;
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization,content-type',
  'Access-Control-Allow-Methods': 'GET,POST,PATCH,OPTIONS' };
const send = (route: Route, status: number, body: unknown) =>
  route.fulfill({ status, headers: { ...CORS, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
/** The domain src/cloud.ts gives a username's synthetic email. */
export const EMAIL_DOMAIN = 'users.word-finder.invalid';

/** A stand-in for Firebase, answered in the page's routes so nothing reaches the real project:
 * Auth's sign-up, sign-in and token refresh, and one Firestore document per uid. Block the service
 * worker in a test that uses it, so every request reaches page.route. */
export function fakeFirebase() {
  const users: Map<string,{ password: string; uid: string; }> = new Map();
  const docs: Map<string,Record<string,any>> = new Map();
  let next = 1;
  const tokens = (uid: string) => ({ localId: uid, idToken: `tok-${uid}`, refreshToken: `ref-${uid}`, expiresIn: '3600' });
  const fb = {
    users, docs,
    /** The progress saved for `uid`, parsed. */
    progress: (uid: string) => { const d = docs.get(uid); return d ? JSON.parse(d.data.stringValue) : null; },
    put(uid: string, progress: object) { docs.set(uid, { data: { stringValue: JSON.stringify(progress) } }); },
    /** @returns uid */
    add(username: string, password: string): string { const uid = `uid${next++}`; users.set(`${username}@${EMAIL_DOMAIN}`, { password, uid }); return uid; },
    async install(page: Page) {
      await page.route(FIREBASE, async (route) => {
        const req = route.request();
        if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
        const url = new URL(req.url());
        if (url.hostname === 'identitytoolkit.googleapis.com') {
          const { email, password } = JSON.parse(req.postData() || '{}');
          const known = users.get(email);
          if (url.pathname.endsWith(':signUp')) {
            if (known) return send(route, 400, { error: { message: 'EMAIL_EXISTS' } });
            const uid = `uid${next++}`;
            users.set(email, { password, uid });
            return send(route, 200, tokens(uid));
          }
          if (!known || known.password !== password) return send(route, 400, { error: { message: 'INVALID_LOGIN_CREDENTIALS' } });
          return send(route, 200, tokens(known.uid));
        }
        if (url.hostname === 'securetoken.googleapis.com') {
          const uid = String(new URLSearchParams(req.postData() || '').get('refresh_token')).replace(/^ref-/, '');
          return send(route, 200, { id_token: `tok-${uid}`, refresh_token: `ref-${uid}`, expires_in: '3600' });
        }
        const uid = decodeURIComponent(url.pathname.split('/').pop() || '');
        if (req.headers().authorization !== `Bearer tok-${uid}`) return send(route, 403, { error: { status: 'PERMISSION_DENIED' } });
        if (req.method() === 'GET') {
          const d = docs.get(uid);
          return d ? send(route, 200, { fields: d }) : send(route, 404, { error: { status: 'NOT_FOUND' } });
        }
        const { fields } = JSON.parse(req.postData() || '{}');
        docs.set(uid, fields);
        return send(route, 200, { fields });
      });
    },
    /** Refuse this tab's session from here on: every document request is a 401 and the refresh
     * token has expired, so the next request signs the device out. */
    async refuse(page: Page) {
      await page.route(SESSION_HOSTS, (route) => {
        if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
        const expired = route.request().url().includes('securetoken');
        return send(route, expired ? 400 : 401, { error: expired ? { message: 'TOKEN_EXPIRED' } : { status: 'UNAUTHENTICATED' } });
      });
    },
    /** Answer the session again after refuse(). */
    async honour(page: Page) {
      await page.unroute(SESSION_HOSTS);
      await fb.install(page);
    },
  };
  return fb;
}
export type FakeFirebase = ReturnType<typeof fakeFirebase>;

/** Sign this device in to `uid` before the page loads, as a returning player. Once per tab, so a
 * reload keeps what the game wrote. */
export async function signedInAs(page: Page, uid: string, username: string): Promise<void> {
  await page.addInitScript(({ uid, username }) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('wordfinder-session-v1', JSON.stringify({ uid, username, idToken: `tok-${uid}`, refreshToken: `ref-${uid}`, expiresAt: Date.now() + 3600e3 }));
  }, { uid, username });
}

/** Runs a test in the `dev` project, on the Vite dev server: for a test that imports one of the
 * app's modules into the page from /src/, which the production build has no URL for. */
export const DEV = { tag: '@dev' };

/** The built entry chunk, dist/assets/index-<hash>.js. Blocking it leaves only index.html's
 * inline scripts running. */
export const ENTRY = /\/assets\/index-[\w-]{8}\.js$/;

/** The built URL of the lazily loaded module `name` of `group` (each module in src/backgrounds,
 * src/backgrounds/icons/flat or src/subjects), with or without a retry's query; any of the group's
 * modules without a name. */
export const lazyChunk = (group: LazyGroup, name = '[^/]+'): RegExp =>
  new RegExp(`/assets/lazy/${group}/${name}-[\\w-]{8}\\.js(\\?|$)`);

/** The path of a lazy module's chunk in the build, for importing it into the page. */
export function lazyChunkPath(group: LazyGroup, name: string): string {
  const dir = new URL(`../../dist/assets/lazy/${group}/`, import.meta.url);
  const file = readdirSync(dir).find((f) => lazyChunk(group, name).test(`/assets/lazy/${group}/${f}`));
  if (!file) throw new Error(`no ${group} chunk named ${name} in dist/`);
  return `/assets/lazy/${group}/${file}`;
}

/** Registers the page's own service worker and waits for it to take control; whether it did.
 * Run in the page. */
export async function controlled(): Promise<boolean> {
  await navigator.serviceWorker.register('./sw.js');
  await navigator.serviceWorker.ready;
  for (let i = 0; i < 40 && !navigator.serviceWorker.controller; i++) await new Promise(r => setTimeout(r, 250));
  return !!navigator.serviceWorker.controller;
}

/** Open a board at `url` and wait for this build's service worker to control it. */
export async function controlledBoard(page: Page, url = '/?subject=nature/birds'): Promise<void> {
  await openBoard(page, url);
  expect(await page.evaluate(controlled)).toBe(true);
}

/** The paths a built sw.js's precache manifest lists, relative to the app (`index.html`,
 * `assets/…`), lazy chunks included. Throws when the text holds no manifest. */
export function precacheManifest(sw: string): string[] {
  const list = [...sw.matchAll(/"url":"([^"]+)"/g)].map((m) => m[1]);
  if (!list.includes('index.html')) throw new Error('could not find the precache manifest in sw.js');
  return list;
}
