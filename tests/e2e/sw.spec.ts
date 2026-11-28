import { test, expect } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';
import { openBoard, controlled, lazyChunkPath, ENTRY, precacheManifest } from './helpers.js';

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
  const precached = precacheManifest(sw).map((p) => `/${p}`);
  const entry = precached.find((u) => ENTRY.test(u));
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

// Both directions. A file the page loads that is missing from the manifest works online and breaks
// only offline; a listed path the server lacks fails the whole install (or, for a lazy chunk, the
// fallback a renamed chunk gets), and offline with it.
test('every same-origin file the app loads is precached or lazy, and every listed file exists', async ({ page, baseURL }) => {
  await page.goto('/?subject=nature/birds', { waitUntil: 'networkidle' });
  await page.locator('.cell').first().waitFor();
  const sw = await (await fetch(`${baseURL}/sw.js`)).text();
  // Lazy chunks are listed too, so the worker knows this build's name for each, but only the shell
  // is precached.
  const listed = precacheManifest(sw).map((p) => `/${p}`);
  const isLazy = (p: string) => p.startsWith('/assets/lazy/');
  const shell = new Set(listed.filter((p) => !isLazy(p)));
  expect(shell.has('/index.html')).toBe(true);
  const origin = new URL(page.url()).origin;
  const loaded: string[] = await page.evaluate(() => performance.getEntriesByType('resource').map((e) => e.name));
  const paths = loaded.map((u) => new URL(u)).filter((u) => u.origin === origin).map((u) => u.pathname);
  const missing = paths
    // Lazy chunks are cached on first use (sw.spec's first test), like the fonts outside Latin.
    .filter((p) => !isLazy(p) && !(p.endsWith('.woff2') && !/-latin-\d+-normal-/.test(p))
      && !/^\/(sw\.js|__\w+)$/.test(p) && !shell.has(p));
  expect(missing, `loaded but not precached: ${missing.join(', ')}`).toEqual([]);
  const unlisted = paths.filter((p) => isLazy(p) && !listed.includes(p));
  expect(unlisted, `lazy chunks missing from the manifest: ${unlisted.join(', ')}`).toEqual([]);
  // Nothing lazy in the precache: precaching every pool and background would put them in every
  // install.
  await page.evaluate(() => navigator.serviceWorker.ready);
  const precached = Object.entries(await cached(page)).filter(([k]) => k.includes('precache')).flatMap(([, urls]) => urls);
  expect(precached.map((u) => new URL(u).pathname)).toContain('/index.html');
  expect(precached.filter((u) => new URL(u).pathname.startsWith('/assets/lazy/'))).toEqual([]);
  const absent: string[] = [];
  for (const p of listed) if ((await fetch(`${baseURL}${p}`)).status !== 200) absent.push(p);
  expect(absent).toEqual([]);
});

/** Puts `entries` (cache name to URL path and body) into the origin's caches from a page no worker
 * controls yet: a file in scope, where no script registers one. */
async function seedCaches(page: Page, entries: Record<string, Record<string, string>>): Promise<void> {
  await page.goto('/icon-192.png');
  await page.evaluate(async (entries) => {
    for (const [name, files] of Object.entries(entries)) {
      const c = await caches.open(name);
      for (const [path, body] of Object.entries(files)) {
        await c.put(location.origin + path, new Response(body, { headers: { 'Content-Type': 'text/javascript' } }));
      }
    }
  }, entries);
}
const LEGACY = {
  'wordfinder-v31': { '/src/x.js': 'export const x = 1;' },
  'wordfinder-subjects': { '/src/subjects/x.js': 'export const WORDS = {};' },
  'other-site-v1': { '/other/': 'theirs' },
};
const legacyLeft = (page: Page) => page.evaluate(async () => (await caches.keys())
  .filter((k) => ['wordfinder-v31', 'wordfinder-subjects', 'other-site-v1'].includes(k)).sort());

// The hand-written worker's caches go once this build's worker controls the page, and only
// Word Finder's: every Pages site on the account shares the origin.
test('the pre-Vite caches go once this build controls the only page, and other sites\' stay', async ({ page }) => {
  await seedCaches(page, LEGACY);
  expect(await legacyLeft(page)).toEqual(['other-site-v1', 'wordfinder-subjects', 'wordfinder-v31']);
  await openBoard(page, '/?subject=nature/birds');
  expect(await page.evaluate(controlled)).toBe(true);
  await expect.poll(() => legacyLeft(page)).toEqual(['other-site-v1']);
});

// Another window may be a page of the old build, still importing modules from those caches.
test('the pre-Vite caches stay while a second page is open, and go once it closes', async ({ page, context }) => {
  // Neither page registers the worker until the test says so, so both are open when it takes over.
  await context.addInitScript(() => {
    const real = ServiceWorkerContainer.prototype.register;
    ServiceWorkerContainer.prototype.register = function (this: ServiceWorkerContainer, ...args: Parameters<typeof real>) {
      return (window as unknown as { allowSW?: boolean }).allowSW ? real.apply(this, args) : new Promise<ServiceWorkerRegistration>(() => {});
    };
  });
  await seedCaches(page, LEGACY);
  await openBoard(page, '/?subject=nature/birds');
  const second = await context.newPage();
  await openBoard(second, '/?subject=nature/trees');
  await page.evaluate(() => { (window as unknown as { allowSW?: boolean }).allowSW = true; });
  expect(await page.evaluate(controlled)).toBe(true);
  await expect.poll(() => second.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  // Both pages have asked by now (each on its controllerchange); give the worker time to act.
  await page.waitForTimeout(1000);
  expect(await legacyLeft(page)).toEqual(['other-site-v1', 'wordfinder-subjects', 'wordfinder-v31']);
  await second.close();
  await page.reload();
  await page.locator('.cell').first().waitFor();
  await expect.poll(() => legacyLeft(page)).toEqual(['other-site-v1']);
});

// The old /src/ route serves pages of the pre-Vite build from its own caches; another site's cache
// on the same origin may hold a file at the same path.
test('the old /src/ route never answers from another site\'s cache', async ({ page }) => {
  await seedCaches(page, { 'other-site-v1': { '/src/foo.js': 'export const owner = "other";' } });
  await openBoard(page, '/?subject=nature/birds');
  expect(await page.evaluate(controlled)).toBe(true);
  const res = await page.evaluate(() => fetch('/src/foo.js').then(async (r) => ({ status: r.status, body: await r.text() })));
  expect(res.body).not.toContain('other');
  expect(res.status).toBe(404);
});

// The navigation route answers the page itself; any other file opened as a page is that file. The
// precached ones (the manifest, the icons) would be anyway, since the precache's route comes
// first; a lazy chunk, an unprecached font or a 404 reaches the navigation route.
test('a navigation to a file other than the page gets that file, not index.html', async ({ page }) => {
  await openBoard(page, '/?subject=nature/birds');
  expect(await page.evaluate(controlled)).toBe(true);
  const manifest = await page.goto('/manifest.webmanifest');
  expect(manifest?.headers()['content-type']).toContain('manifest+json');
  expect(JSON.parse(await manifest?.text() ?? '').name).toBeTruthy();
  const chunk = await page.goto(lazyChunkPath('subjects', 'space'));
  expect(chunk?.headers()['content-type']).toContain('javascript');
  expect(await chunk?.text()).toContain('WORDS');
  const missing = await page.goto('/no-such-file.txt');
  expect(missing?.status()).toBe(404);
  expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
});

/** This build's word pool for space under a name another build could have given it. */
function olderName(): string {
  const now = lazyChunkPath('subjects', 'space');
  const hash = /-([\w-]{8})\.js$/.exec(now)?.[1];
  return now.replace(`-${hash}.js`, `-${hash === 'Zz0_-9aB' ? 'Yy1-_8cD' : 'Zz0_-9aB'}.js`);
}

// A page of an older build asks for a chunk under the name that build gave it; once a deploy has
// renamed it, the server 404s and the worker serves this build's chunk of the same module.
test('a lazy chunk asked for under another build\'s hash loads this build\'s chunk', async ({ page }) => {
  await openBoard(page, '/?subject=nature/birds');
  expect(await page.evaluate(controlled)).toBe(true);
  const old = olderName();
  const load = (u: string) => page.evaluate((u) => import(u).then((m) => Object.keys(m.WORDS).length, (e) => String(e)), u);
  expect(await load(old)).toBeGreaterThan(0);
  // A module this build does not have still fails.
  expect(typeof await load('/assets/lazy/subjects/no-such-pool-Zz0_-9aB.js')).toBe('string');
});

// An older build's copy already in the lazy cache can import shared chunks that left the precache
// with that build, so while online this build's copy wins.
test('an older build\'s cached chunk gives way to this build\'s', async ({ page }) => {
  await openBoard(page, '/?subject=nature/birds');
  expect(await page.evaluate(controlled)).toBe(true);
  const words = await page.evaluate(async (u) => {
    const body = 'export const WORDS = { stale: "OLD" };';
    await (await caches.open('wordfinder-lazy')).put(new URL(u, location.href).href, new Response(body, { headers: { 'content-type': 'text/javascript' } }));
    return import(u).then((m) => Object.keys(m.WORDS));
  }, olderName());
  expect(words).not.toContain('stale');
  expect(words.length).toBeGreaterThan(0);
});

// Offline, an older build's name still finds this build's copy once that is cached.
test('offline, an older build\'s name loads this build\'s cached chunk', async ({ page, context }) => {
  await openBoard(page, '/?subject=nature/birds');
  expect(await page.evaluate(controlled)).toBe(true);
  const url = lazyChunkPath('subjects', 'space');
  await page.evaluate((u) => import(u), url);
  await expect.poll(async () => ((await cached(page))['wordfinder-lazy'] ?? []).map((u) => new URL(u).pathname)).toContain(url);
  await context.route('**/*', (route) => route.abort());
  expect(await page.evaluate((u) => import(u).then((m) => Object.keys(m.WORDS).length, (e) => String(e)), olderName())).toBeGreaterThan(0);
});

// After a deploy an open page keeps its build's code, but the server and the new precache have
// only the new build's. So a shell chunk may load another by name only when the entry already
// loads it with the page; everything else lazy goes through the worker's renamed-chunk route.
test('the shell imports no chunk on demand that the page has not loaded at start', () => {
  const dist = new URL('../../dist/', import.meta.url);
  const html = readFileSync(new URL('index.html', dist), 'utf8');
  const atStart = new Set([...html.matchAll(/(?:src|href)="\.\/(assets\/[^"]+\.js)"/g)].map((m) => m[1]));
  const late: string[] = [];
  for (const f of readdirSync(new URL('assets/', dist)).filter((f) => f.endsWith('.js'))) {
    const code = readFileSync(new URL(`assets/${f}`, dist), 'utf8');
    for (const m of code.matchAll(/import\(\s*["'`]\.\/([^"'`]+\.js)["'`]\s*\)/g)) if (!atStart.has(`assets/${m[1]}`)) late.push(`${f} -> ${m[1]}`);
  }
  expect(atStart.size).toBeGreaterThan(1);
  expect(late).toEqual([]);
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
