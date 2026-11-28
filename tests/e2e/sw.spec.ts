import { test, expect } from '@playwright/test';
import { openBoard, controlled, lazyChunkPath } from './helpers.js';

import type { Page } from '@playwright/test';

// The Workbox worker (src/sw.ts) against the build, as GitHub Pages serves it (tests/server.mjs).
// Each test has a fresh context: no worker and no caches until it registers one.

/** Every cached request's URL, by cache name. */
const cached = (page: Page): Promise<Record<string, string[]>> => page.evaluate(async () => {
  const out: Record<string, string[]> = {};
  for (const k of await caches.keys()) out[k] = (await (await caches.open(k)).keys()).map((r) => r.url);
  return out;
});
const stats = async (baseURL?: string): Promise<Record<string, number>> => (await fetch(`${baseURL}/__stats`)).json();

// A word pool or background is cached when first used, not precached, and a retry's ?retry=N
// (src/importer.ts) names the same file: offline it must find the copy cached without one.
test('a lazy chunk is cached on first use, and loads with the server gone under any ?retry=N', async ({ page, context }) => {
  await openBoard(page, '/?subject=nature/birds');
  expect(await page.evaluate(controlled)).toBe(true);
  // A pool the page has not loaded, so its first load goes through the worker.
  const url = lazyChunkPath('subjects', 'space');
  expect(await page.evaluate((u) => import(u).then((m) => Object.keys(m.WORDS).length), url)).toBeGreaterThan(0);
  const path = (u: string) => new URL(u).pathname;
  await expect.poll(async () => ((await cached(page))['wordfinder-lazy'] ?? []).map(path)).toContain(url);
  await context.route('**/*', (route) => route.abort());
  expect(await page.evaluate((u) => import(`${u}?retry=3`).then((m) => Object.keys(m.WORDS).length), url)).toBeGreaterThan(0);
  expect(await page.evaluate((u) => fetch(`${u}?retry=4`).then((r) => r.status), url)).toBe(200);
  // One entry for the file, whatever query asked for it.
  expect(((await cached(page))['wordfinder-lazy']).filter((u) => path(u) === url)).toHaveLength(1);
});

// Every navigation is the one page: a ?subject= link offline gets the precached index.html, and
// no query ever makes an entry of its own.
test('the shell launches offline after one visit, and a ?subject= navigation is the precached page', async ({ page, context }) => {
  await openBoard(page, '/?subject=nature/birds');
  expect(await page.evaluate(controlled)).toBe(true);
  // Offline for the worker as well, so nothing it answers can have come from the server.
  await context.route('**/*', (route) => route.abort());
  await openBoard(page, '/?subject=nature/trees&seed=5');
  await expect(page.locator('#subject')).toHaveText('Trees');
  await openBoard(page, '/');
  await expect(page.locator('#subject')).not.toHaveText(/^(Offline|Unavailable|Loading…)$/);
  const urls = Object.values(await cached(page)).flat();
  expect(urls.filter((u) => /[?&](subject|seed)=/.test(u))).toEqual([]);
  expect(urls.filter((u) => new URL(u).pathname === '/index.html')).toHaveLength(1);
});

// Firebase's REST calls (src/cloud.ts) and any other host are the network's: a cached sign-in or
// level read would answer with another moment's account.
test('cross-origin requests are left to the network and never cached', async ({ page, context }) => {
  const hosts = ['https://firestore.googleapis.com', 'https://identitytoolkit.googleapis.com', 'https://other.example'];
  const hits: Record<string, number> = {};
  await context.route(/^https:\/\/(firestore\.googleapis\.com|identitytoolkit\.googleapis\.com|other\.example)\//, (route) => {
    const o = new URL(route.request().url()).origin;
    hits[o] = (hits[o] ?? 0) + 1;
    return route.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'max-age=600' }, body: 'ok' });
  });
  await openBoard(page, '/?subject=nature/birds');
  expect(await page.evaluate(controlled)).toBe(true);
  for (let i = 0; i < 2; i++) {
    expect(await page.evaluate((hs) => Promise.all(hs.map((h) => fetch(`${h}/v1/x?key=k`).then((r) => r.text()))), hosts)).toEqual(['ok', 'ok', 'ok']);
  }
  expect(hits).toEqual(Object.fromEntries(hosts.map((h) => [h, 2])));
  const urls = Object.values(await cached(page)).flat();
  expect(urls.filter((u) => new URL(u).origin !== new URL(page.url()).origin)).toEqual([]);
});

// The shell is precached and the fonts outside it are cached on first use, so none of them is
// asked of the server again (Pages' max-age=600 would otherwise expire them every ten minutes).
test('icons, the entry chunk and fonts come from cache without reaching the server again', async ({ page, baseURL }) => {
  await openBoard(page, '/?subject=nature/birds');
  expect(await page.evaluate(controlled)).toBe(true);
  const sw = await (await fetch(`${baseURL}/sw.js`)).text();
  const precached = [...sw.matchAll(/"url":"([^"]+)"/g)].map((m) => `/${m[1]}`);
  const entry = precached.find((u) => /^\/assets\/index-[\w-]{8}\.js$/.test(u));
  const latin = precached.find((u) => u.endsWith('.woff2'));
  // A Latin Extended font: not precached, so its first fetch is the one that caches it.
  const ext = await page.evaluate(() => [...document.styleSheets].flatMap((s) => [...s.cssRules].map((r) => {
    const u = /url\("?([^")]*-latin-ext-[^")]*\.woff2)/.exec(r.cssText)?.[1];
    return u && new URL(u, s.href ?? location.href).pathname;   // relative to the stylesheet
  })).find(Boolean));
  expect(entry && latin && ext).toBeTruthy();
  const extPath = ext as string;
  const get = (u: string) => page.evaluate((u) => fetch(u).then((r) => r.arrayBuffer()).then((b) => b.byteLength), u);
  await get(extPath);
  await expect.poll(async () => ((await cached(page))['wordfinder-fonts'] ?? []).map((u) => new URL(u).pathname)).toContain(extPath);
  const before = await stats(baseURL);
  for (const u of ['/icon-192.png', '/icon-512.png', entry as string, latin as string, extPath]) expect(await get(u), u).toBeGreaterThan(0);
  await page.waitForTimeout(500);
  const after = await stats(baseURL);
  for (const u of ['/icon-192.png', '/icon-512.png', entry as string, latin as string, extPath]) expect(after[u] ?? 0, u).toBe(before[u] ?? 0);
});

// Both directions. A file the page loads that is missing from the precache works online and breaks
// only offline; a precached path the server lacks fails the whole install, and offline with it.
test('every same-origin file the app loads is precached or lazy, and every precached file exists', async ({ page, baseURL }) => {
  await page.goto('/?subject=nature/birds', { waitUntil: 'networkidle' });
  await page.locator('.cell').first().waitFor();
  const sw = await (await fetch(`${baseURL}/sw.js`)).text();
  const precached = new Set([...sw.matchAll(/"url":"([^"]+)"/g)].map((m) => `/${m[1]}`));
  expect(precached.has('/index.html')).toBe(true);
  const origin = new URL(page.url()).origin;
  const loaded: string[] = await page.evaluate(() => performance.getEntriesByType('resource').map((e) => e.name));
  const missing = loaded.map((u) => new URL(u)).filter((u) => u.origin === origin).map((u) => u.pathname)
    // Lazy chunks are cached on first use (sw.spec's first test), like the fonts outside Latin.
    .filter((p) => !p.startsWith('/assets/lazy/') && !(p.endsWith('.woff2') && !/-latin-\d+-normal-/.test(p))
      && !/^\/(sw\.js|__\w+)$/.test(p) && !precached.has(p));
  expect(missing, `loaded but not precached: ${missing.join(', ')}`).toEqual([]);
  // Nothing lazy in the shell: precaching every pool and background would put them in every install.
  expect([...precached].filter((p) => p.startsWith('/assets/lazy/'))).toEqual([]);
  const absent: string[] = [];
  for (const p of precached) if ((await fetch(`${baseURL}${p}`)).status !== 200) absent.push(p);
  expect(absent).toEqual([]);
});

// A deploy changes index.html's revision. Installed with the browser's HTTP cache still holding
// the old page for Pages' ten minutes, the new worker must fetch past it, and its activation must
// leave one precache with only the new revision.
test('a second build replaces the precache, with the new revision fetched past the HTTP cache', async ({ page, baseURL }) => {
  await fetch(`${baseURL}/__reset`);
  try {
    await openBoard(page, '/?subject=nature/birds');
    expect(await page.evaluate(controlled)).toBe(true);
    const pageKeys = async () => Object.entries(await cached(page)).filter(([k]) => k.includes('precache'))
      .map(([k, urls]) => [k, urls.filter((u) => new URL(u).pathname === '/index.html')] as const);
    const [[, [before]]] = await pageKeys();
    expect(before).toContain('__WB_REVISION__=');
    await fetch(`${baseURL}/__variant?name=2`);
    await page.evaluate(async () => {
      const changed = new Promise((r) => navigator.serviceWorker.addEventListener('controllerchange', r, { once: true }));
      await (await navigator.serviceWorker.getRegistration())?.update();
      await changed;
    });
    await expect.poll(async () => {
      const now = await pageKeys();
      return now.length === 1 && now[0][1].length === 1 && now[0][1][0] !== before;
    }).toBe(true);
    const body = await page.evaluate(async () => (await caches.match('index.html', { ignoreSearch: true }))?.text());
    expect(body).toContain('<!-- build 2 -->');
  } finally {
    await fetch(`${baseURL}/__reset`);
  }
});
