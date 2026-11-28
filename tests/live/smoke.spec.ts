import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';

// Opt-in smoke suite against the REAL deployed site (see playwright.live.config.ts).
// Never run by `npm test` — this needs network and a Pages deploy, and its own
// config has no webServer. Keep this thin: a few checks only. The exhaustive
// SW/regression coverage already lives in tests/e2e/ against localhost; this suite
// exists solely to prove the things localhost cannot: that the real origin serves
// the app, that the SW actually installs and takes control there, and that every
// precached path resolves on the real deploy (a path typo only shows up here).

// `./` (not `/`) matters here: baseURL is `.../word-finder/`, a GitHub Pages
// *project* site living under a path, not at the origin root. A leading `/`
// resolves against the origin (`https://beeberbab.github.io/`, which 404s),
// while `./` resolves relative to baseURL as intended. Playwright's own docs
// warn about exactly this when baseURL has a non-root path.
test('the deployed app boots', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('.cell')).toHaveCount(169);
  await expect(page.locator('.w')).toHaveCount(12);
});

test('the service worker installs, takes control, and launches the shell offline', async ({ page, context }) => {
  await page.goto('./');
  const controlled = await page.evaluate(async () => {
    for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
    for (const k of await caches.keys()) await caches.delete(k);
    await navigator.serviceWorker.register('./sw.js');
    await navigator.serviceWorker.ready;
    for (let i = 0; i < 40 && !navigator.serviceWorker.controller; i++) {
      await new Promise(r => setTimeout(r, 250));
    }
    return !!navigator.serviceWorker.controller;
  });
  expect(controlled).toBe(true);
  // Offline for the worker too: the page, its code and its fonts from the precache under
  // /word-finder/, and the word pool from the lazy cache main.ts refilled once it took control.
  await expect.poll(() => page.evaluate(async () => (await (await caches.open('wordfinder-lazy')).keys()).length)).toBeGreaterThan(0);
  await context.route('**/*', (route) => route.abort());
  await page.reload();
  await expect(page.locator('.cell')).toHaveCount(169);
});

/** The shell the deployed sw.js precaches, as paths relative to the app: its manifest without the
 * lazy chunks, which it lists only to know their names and caches on first use. */
async function precacheList(page: Page): Promise<string[]> {
  const sw = await (await page.request.get('./sw.js', { headers: { 'Cache-Control': 'no-cache' } })).text();
  const list = [...sw.matchAll(/"url":"([^"]+)"/g)].map((m) => m[1]);
  if (!list.includes('index.html')) throw new Error('could not find the precache manifest in sw.js');
  return list.filter((p) => !p.startsWith('assets/lazy/'));
}

// Same guard as tests/e2e/sw.spec.ts's precache test, but run against the live origin: a path
// the deploy lacks fails the worker's install, and offline with it, on the site real users hit.
test('every precached asset is reachable on the live origin', async ({ page }) => {
  await page.goto('./');
  const statuses = await page.evaluate(async (list) => {
    const out: Record<string,number> = {};
    for (const p of list) out[p] = (await fetch(p, { cache: 'reload' })).status;
    return out;
  }, await precacheList(page));
  expect(Object.keys(statuses).length).toBeGreaterThan(0);
  for (const [path, status] of Object.entries(statuses)) {
    expect(status, `${path} is missing from the deployed site`).toBe(200);
  }
});

// The OTHER half of the guard above: a file the app loads that the precache does not list works
// online and 404s offline. Mirrors tests/e2e/sw.spec.ts, on the real deploy under /word-finder/.
test('every same-origin asset the app loads on the live origin is covered by the precache list', async ({ page }) => {
  await page.goto('./', { waitUntil: 'networkidle' });
  await expect(page.locator('.cell')).toHaveCount(169);

  const missing = await page.evaluate(async (list) => {
    const precached = new Set(list);
    // GitHub Pages serves this as a *project* site under /word-finder/, so "relative to the
    // app" means relative to that root path.
    const rootPath = new URL('./', location.href).pathname;
    const out: string[] = [];
    for (const url of performance.getEntriesByType('resource').map((e) => e.name)) {
      const u = new URL(url);
      if (u.origin !== location.origin || !u.pathname.startsWith(rootPath)) continue;
      const rel = u.pathname.slice(rootPath.length);
      // The worker itself; lazy chunks (word pools, backgrounds, icon drawings), cached on first
      // use; and fonts outside the Latin set, which have their own runtime cache.
      if (rel === 'sw.js' || rel.startsWith('assets/lazy/') || (rel.endsWith('.woff2') && !/-latin-\d+-normal-/.test(rel))) continue;
      if (!precached.has(rel)) out.push(rel);
    }
    return out;
  }, await precacheList(page));

  expect(missing, `loaded but not precached by sw.js: ${missing.join(', ')}`).toEqual([]);
});
