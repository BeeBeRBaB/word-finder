// Every theme in both flavours on every target shape (Chromium, with the shapes' safe areas): prints what
// tests/viewport.ts frames() finds cut off or clipped, since each theme draws its own edge, corners,
// outline and shadow, and any gap edges() finds, since a theme's shadow can widen the outer seams. Exits 1 on any.   node --import tsx tools/sims/layout/frames-themes.mjs [shape filter...]
import { chromium } from '@playwright/test';
import { serve, NAME_SHIM } from '../site.mjs';
import { DEVICES, applyInsets, edges, frames } from '../../../tests/viewport.ts';
import { THEMES } from '../../../src/appearance.ts';

const filters = process.argv.slice(2).filter((a) => !a.startsWith('--')).map((a) => a.toLowerCase());
const shapes = filters.length ? DEVICES.filter((d) => filters.some((f) => d.name.toLowerCase().includes(f))) : DEVICES;
const site = await serve();
const browser = await chromium.launch();
let bad = 0;
for (const d of shapes) {
  const ctx = await browser.newContext({ viewport: { width: d.w, height: d.h }, serviceWorkers: 'block', reducedMotion: 'reduce' });
  await ctx.addInitScript(NAME_SHIM);
  const page = await ctx.newPage();
  await applyInsets(page, d);
  await page.goto(site.url + '/?seed=1&subject=history/industrial-revolution');
  await page.waitForSelector('#letters .cell');
  await page.evaluate(() => document.fonts.ready);
  const found = [];
  for (const theme of THEMES) for (const flavour of ['light', 'dark']) {
    await page.evaluate(([t, f]) => { document.documentElement.dataset.theme = t; document.documentElement.dataset.appearance = f; }, [theme, flavour]);
    for (const f of await frames(page, d)) found.push(`${theme} ${flavour}: ${f}`);
    for (const [k, v] of Object.entries((await edges(page)).gaps)) if (Math.abs(v) > 0.5) found.push(`${theme} ${flavour}: ${k}: ${v}px`);
  }
  bad += found.length;
  console.log(`${d.name.padEnd(30)} ${found.length ? found.length + ' found' : 'none cut off, no gaps'}`);
  for (const f of found) console.log('    ' + f);
  await ctx.close();
}
await browser.close();
site.close();
process.exitCode = bad ? 1 : 0;
