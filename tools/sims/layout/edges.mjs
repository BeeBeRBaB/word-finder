// Edge to edge: for every target shape, with its safe-area insets (Chromium, through CDP), prints the bare
// background between each piece and the screen's edges, and between pieces (tests/viewport.ts edges()),
// and whatever is cut off or clipped (frames()), and saves a PNG per shape to OUT (default .shots/edges/).
// Any gap over 0.5px either way is flagged.
//   node --import tsx tools/sims/layout/edges.mjs [shape filter...] [--other] [--webkit] [--dark] [--theme=<id>]
import { chromium, webkit } from '@playwright/test';
import fs from 'node:fs';
import { serve, REPO, NAME_SHIM } from '../site.mjs';
import { DEVICES, OTHER_SHAPES, applyInsets, edges, frames, measure } from '../../../tests/viewport.ts';

const args = process.argv.slice(2);
const engine = args.includes('--webkit') ? webkit : chromium;
const filters = args.filter((a) => !a.startsWith('--')).map((a) => a.toLowerCase());
// --other adds the shapes off the target list, where only the glass must reach (the cells cannot span both ways).
const all = args.includes('--other') ? [...DEVICES, ...OTHER_SHAPES] : DEVICES;
const shapes = filters.length ? all.filter((d) => filters.some((f) => d.name.toLowerCase().includes(f))) : all;
const OUT = process.env.OUT || REPO + '.shots/edges/';
fs.mkdirSync(OUT, { recursive: true });
const site = await serve();
const browser = await engine.launch();
let bad = 0;
for (const d of shapes) {
  const ctx = await browser.newContext({ viewport: { width: d.w, height: d.h }, serviceWorkers: 'block', reducedMotion: 'reduce' });
  await ctx.addInitScript(NAME_SHIM);
  await ctx.addInitScript((p) => localStorage.setItem('wordfinder-appearance', p), args.includes('--dark') ? 'dark' : 'light');
  const theme = args.find((a) => a.startsWith('--theme='))?.slice(8);
  if (theme) await ctx.addInitScript((t) => localStorage.setItem('wordfinder-theme', t), theme);
  const page = await ctx.newPage();
  await applyInsets(page, d);
  await page.goto(site.url + '/?seed=1&subject=history/industrial-revolution');
  await page.waitForSelector('#letters .cell');
  await page.evaluate(() => document.fonts.ready);
  const e = await edges(page);
  const m = await measure(page);
  const other = OTHER_SHAPES.includes(d);
  const off = Object.entries(e.gaps).filter(([k, v]) => !(other && e.cells.includes(k)) && Math.abs(v) > 0.5);
  // And what layout.spec.ts holds every shape to: nothing off screen, under another piece or clipped.
  for (const [k, v] of Object.entries({ offscreenWords: m.offscreenWords.length, offscreenCells: m.offscreenCells,
    offscreenKeys: m.offscreenKeys.length, overlap: m.overlap, cardOverlap: m.cardOverlap, wordsOutside: m.wordsOutside.length,
    underKey: m.underKey.length, clippedX: m.clippedX, clippedY: m.clippedY })) if (v) off.push([k, v]);
  // And nothing cut off or clipped: no edge running off the screen, nothing past the display's corners,
  // under an inset or on the home indicator (tests/viewport.ts frames()).
  for (const f of await frames(page, d)) off.push([f, '']);
  bad += off.length;
  const ins = Object.values(e.insets).join('/');
  const wf = await page.$eval('#list', (el) => [getComputedStyle(el).fontSize, getComputedStyle(el).getPropertyValue('--row-h')].join(' in '));
  console.log(`${d.name.padEnd(30)} ${d.w}x${d.h} insets ${ins}  cell ${m.cell}  words ${wf}${off.length ? '' : '  edge to edge'}`);
  for (const [k, v] of off) console.log(v === '' ? `    ${k}` : `    ${k}: ${v}px`);
  await page.screenshot({ path: `${OUT}${d.name.replace(/\s+/g, '-').toLowerCase()}.png` });
  await ctx.close();
}
await browser.close();
site.close();
console.log(bad ? `\n${bad} gap(s)` : '\nno gaps');
process.exitCode = bad ? 1 : 0;
