// Does each background re-lay when its window grows? An iPad Home Screen app's window grows just
// after launch (main.ts reveal(), IPAD_APP) and a rotation resizes too, so a background that sizes
// itself from the window once, when it starts, stays at the launch size: zoomed in, or cropped.
// For every registry background this starts one page at FROM and resizes it to TO, starts another
// at TO, and compares the two backgrounds alone (#app hidden), with Math.random seeded and motion
// reduced. Two numbers, since a scene may rightly place things differently after a resize: `scale`,
// the grown frame's edge density over the fresh one's (under 1: bigger shapes, as when zoomed), and
// `crop`, the share of edges outside the launch box, grown over fresh (near 0: the scene stops at
// the old edge). stage.ts scenes should match exactly (1.00, 1.00); the icon backgrounds keep their
// places through a resize, so a sparse one can stray on one seed: look at the pair before trusting
// a flag. Exits 1 when any is flagged.
//   node tools/sims/backgrounds/resize.mjs
//   ONLY=cells,kites SEED=2 FROM=700x500 TO=1180x820 SCALE=0.8 SHOT=1 node tools/sims/backgrounds/resize.mjs
// SHOT=1 writes each flagged pair to .shots/sims/resize/ (OUT= overrides).
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { serve, REPO } from '../site.mjs';

const BG = fs.readFileSync(path.join(REPO, 'src/backgrounds.ts'), 'utf8');
const ALL = [...BG.matchAll(/\{ id: '([\w-]+)', file: '/g)].map(m => m[1]);
const IDS = process.env.ONLY ? process.env.ONLY.split(',') : ALL;
const size = (s) => s.split('x').map(Number);
const FROM = size(process.env.FROM || '700x500');
const TO = size(process.env.TO || '1180x820');
const SEED = process.env.SEED || 1;
const SUBJECT = process.env.SUBJECT || 'history/industrial-revolution';
const WORKERS = Number(process.env.WORKERS || 4);
const OUT = process.env.OUT || path.join(REPO, '.shots/sims/resize');
const SETTLE = Number(process.env.SETTLE || 900);

/** A seeded Math.random (mulberry32), so both pages draw the same scene. Runs in the page. */
function seedRandom() {
  let a = 0x9e3779b9;
  Math.random = () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const site = await serve();
const browser = await chromium.launch();

/** The background `id` alone, as a PNG, in a page started at `start` and then resized to TO. */
async function frame(id, start) {
  const ctx = await browser.newContext({ viewport: { width: start[0], height: start[1] }, serviceWorkers: 'block', reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  await page.addInitScript(seedRandom);
  await page.addInitScript((s) => localStorage.setItem('wordfinder-settings-v1', s), JSON.stringify({ bgmode: 'manual', art: id }));
  await page.goto(`${site.url}/?seed=${SEED}&subject=${SUBJECT}`);
  await page.waitForSelector('#bg > *', { state: 'attached', timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(SETTLE);
  if (start[0] !== TO[0] || start[1] !== TO[1]) {
    await page.setViewportSize({ width: TO[0], height: TO[1] });
    await page.waitForTimeout(SETTLE);
  }
  await page.addStyleTag({ content: '#app,#settings,#toast,#picker{visibility:hidden!important}' });
  await page.waitForTimeout(50);
  const png = await page.screenshot();
  await ctx.close();
  return png;
}

const math = await (await browser.newContext()).newPage();
/** Edge density of a PNG (share of pixels whose luma gradient passes 24), over the part inside
 * the FROM box and the part outside it. Run in the page. */
const edges = (png) => math.evaluate(async ([b64, fw, fh]) => {
  const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode();
  const c = new OffscreenCanvas(img.width, img.height), x = c.getContext('2d');
  x.drawImage(img, 0, 0);
  const { data: d, width: w, height: h } = x.getImageData(0, 0, img.width, img.height);
  const Y = (i) => 0.3 * d[i * 4] + 0.59 * d[i * 4 + 1] + 0.11 * d[i * 4 + 2];
  let inE = 0, inN = 0, outE = 0, outN = 0;
  for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) {
    const i = y * w + x, g = Math.abs(Y(i + 1) - Y(i)) + Math.abs(Y(i + w) - Y(i));
    const inside = x < fw && y < fh;
    if (inside) { inN++; if (g > 24) inE++; } else { outN++; if (g > 24) outE++; }
  }
  return { all: (inE + outE) / (inN + outN), inside: inE / inN, outside: outE / Math.max(1, outN) };
}, [png.toString('base64'), FROM[0], FROM[1]]);

/** How far the grown frame is from the fresh one: `scale` is the grown frame's edge density over
 * the fresh one's (under 1: bigger shapes, as when zoomed in), `crop` the share of edges outside
 * the launch box, grown over fresh (under 1: the scene stops at the launch size). */
async function compare(grown, fresh) {
  const [g, f] = [await edges(grown), await edges(fresh)];
  const ratio = (a, b) => (a + 1e-4) / (b + 1e-4);
  return { scale: ratio(g.all, f.all), crop: ratio(g.outside / (g.inside + 1e-4), f.outside / (f.inside + 1e-4)), still: f.all < 1e-3 };
}
const SCALE = Number(process.env.SCALE || 0.8);
const bad = (r) => !r.still && (r.scale < SCALE || r.scale > 1 / SCALE || r.crop < 0.6);

const rows = [];
const queue = [...IDS];
await Promise.all(Array.from({ length: WORKERS }, async () => {
  for (let id; (id = queue.shift());) {
    const grown = await frame(id, FROM);
    const fresh = await frame(id, TO);
    const r = { id, ...await compare(grown, fresh) };
    rows.push(r);
    if (bad(r) && process.env.SHOT) {
      fs.mkdirSync(OUT, { recursive: true });
      fs.writeFileSync(path.join(OUT, `${id}-grown.png`), grown);
      fs.writeFileSync(path.join(OUT, `${id}-fresh.png`), fresh);
    }
  }
}));
await browser.close();
site.close?.();

rows.sort((a, b) => Math.min(a.scale, 1 / a.scale, a.crop) - Math.min(b.scale, 1 / b.scale, b.crop));
for (const r of rows) console.log(`${bad(r) ? 'FAIL' : 'ok  '} scale ${r.scale.toFixed(2)} crop ${r.crop.toFixed(2)}${r.still ? ' (blank)' : ''} ${r.id}`);
const failed = rows.filter(bad);
console.log(`${failed.length} of ${rows.length} look zoomed or cropped after ${FROM.join('x')} -> ${TO.join('x')}`);
process.exit(failed.length ? 1 : 0);
