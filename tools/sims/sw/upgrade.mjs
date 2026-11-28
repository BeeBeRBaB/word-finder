// Upgrade sim: a player on OLD (the hand-written service worker, before Vite) gets NEW (the Vite
// build and its Workbox worker) on the same origin, under Pages' /word-finder/ path.
//   node tools/sims/sw/upgrade.mjs [old=2a61639]        (ENGINES=chromium,webkit, NEW=<built dir>)
// It checks that the open old page keeps working once the new worker takes it over, that it
// reloads into the new build when hidden with its board and settings intact, that only Word
// Finder's old caches go, and that the new build then launches offline. Exits 1 on a failure.
import { chromium, webkit } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { serve, checkout, REPO } from '../site.mjs';

const [oldRef = '2a61639'] = process.argv.slice(2);
const oldDir = checkout(oldRef);
// NEW=<dir> takes a build made elsewhere (a planted bug, say); else this tree is built into a dir
// of its own, so a test run building dist/ meanwhile is left alone.
const newDir = process.env.NEW || fs.mkdtempSync(path.join(os.tmpdir(), 'wf-new-'));
if (!process.env.NEW) execFileSync('npx', ['vite', 'build', '--logLevel', 'error', '--outDir', newDir, '--emptyOutDir'], { cwd: REPO, stdio: 'inherit' });

// Both builds under /word-finder/, as Pages serves them; the root swaps when the deploy lands.
let root = /** @type {string | null} */ (oldDir);
const site = await serve(() => root, { cacheControl: 'max-age=600', prefix: '/word-finder' });
const base = `${site.url}/word-finder/`;
const engines = (process.env.ENGINES || 'chromium,webkit').split(',');
let failed = 0;
const check = (ok, what) => { console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };

for (const name of engines) {
  console.log(name);
  root = oldDir;
  const browser = await { chromium, webkit }[name].launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  // 1. A player on the old build, its worker installed, a board in progress and a setting changed.
  await page.goto(base);
  await page.locator('.cell').first().waitFor();
  await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 20000 });
  await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('wordfinder-settings-v1') || '{}');
    localStorage.setItem('wordfinder-settings-v1', JSON.stringify({ ...s, letters: 'large' }));
    localStorage.setItem('wordfinder-theme', 'grove');
  });
  await page.reload();
  await page.locator('.cell').first().waitFor();
  await page.evaluate(() => caches.open('other-site-v1').then((c) => c.put('/other/', new Response('x'))));
  const before = await page.evaluate(() => ({
    subject: document.querySelector('#subject')?.textContent,
    save: localStorage.getItem('wordfinder-save-v1'),
    bg: [...performance.getEntriesByType('resource')].map((e) => e.name).find((u) => u.includes('/src/backgrounds/')),
  }));
  check(!!before.save && !!before.bg, `old build saved a board (${before.subject}) and loaded a background`);

  // 2. The deploy lands; the old page checks for an update, and the new worker takes it over.
  root = newDir;
  await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r?.update()));
  await page.waitForFunction(async () => {
    const r = await navigator.serviceWorker.getRegistration();
    return !!r?.active && (await caches.keys()).some((k) => k.includes('precache'));
  }, null, { timeout: 30000 });
  await page.waitForTimeout(500);
  // The old page still runs its own modules: a background it had loaded imports again.
  const again = await page.evaluate((u) => import(`${u}?again`).then((m) => typeof m.start, (e) => String(e)), before.bg);
  check(again === 'function', `the old page can still import its background after the takeover (${again})`);

  // 3. Hidden, the old page reloads into the new build.
  const nav = page.waitForNavigation({ timeout: 15000 }).then(() => true, () => false);
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  check(await nav, 'the old page reloads when hidden');
  await page.locator('.cell').first().waitFor();
  const after = await page.evaluate(async () => ({
    entry: document.querySelector('script[type="module"]')?.getAttribute('src'),
    subject: document.querySelector('#subject')?.textContent,
    save: localStorage.getItem('wordfinder-save-v1'),
    large: JSON.parse(localStorage.getItem('wordfinder-settings-v1') || '{}').letters,
    theme: document.documentElement.dataset.theme,
    caches: await caches.keys(),
  }));
  check(/assets\/index-/.test(after.entry ?? ''), `the page runs the new build (${after.entry})`);
  check(after.subject === before.subject, `the board in progress came back (${after.subject})`);
  check(after.large === 'large' && after.theme === 'grove', 'settings and theme survived');
  await page.waitForTimeout(500);
  const left = await page.evaluate(() => caches.keys());
  check(!left.some((k) => /^wordfinder-(v\d+|subjects)$/.test(k)), `the old worker's caches are gone (${left.join(', ')})`);
  check(left.includes('other-site-v1'), "another site's cache is left alone");

  // 4. The new build launches offline. The server drops every connection rather than
  // setOffline, which WebKit's worker ignores (the old build fails it the same way).
  root = null;
  await page.reload();
  const offline = await page.locator('.cell').first().waitFor({ timeout: 15000 }).then(() => true, () => false);
  check(offline && (await page.locator('#subject').textContent()) === before.subject, 'the new build launches offline with the same board');
  root = newDir;
  check(errors.length === 0, `no page errors${errors.length ? `: ${errors.join(' | ')}` : ''}`);
  await browser.close();
}
site.close();
for (const d of process.env.NEW ? [oldDir] : [oldDir, newDir]) fs.rmSync(d, { recursive: true, force: true });
console.log(failed ? `${failed} check(s) failed` : 'all checks passed');
process.exit(failed ? 1 : 0);
