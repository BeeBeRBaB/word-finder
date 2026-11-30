#!/usr/bin/env node
// Hashes every background's pixels at set frames under a stepped clock and a seeded Math.random,
// so a refactor can prove it draws exactly what it drew before. Exits 1 on any frame that differs
// from --base, and with --shots saves the differing frames as PNGs.
//
// Usage (from the repo root):
//   npx tsx tools/sims/backgrounds/frames.mjs --out=before.json            every registry background
//   npx tsx tools/sims/backgrounds/frames.mjs --base=before.json [--shots=dir] [file ...]
//   WORKERS=3 (default)

import { chromium } from '@playwright/test';
import fs from 'node:fs';
import { BACKGROUNDS, lookOf } from '../../../src/backgrounds.js';
import { dev } from '../site.mjs';

const args = process.argv.slice(2);
const value = (k) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? '';
const names = args.filter((a) => !a.startsWith('--'));
const list = names.length ? BACKGROUNDS.filter((b) => names.includes(b.file)) : BACKGROUNDS;
const base = value('base') ? JSON.parse(fs.readFileSync(value('base'), 'utf8')) : null;
const shots = value('shots');
const WORKERS = Number(process.env.WORKERS) || 3;

const SHAPES = [[480, 320], [320, 480]];
const SEEDS = [0, 1, 2];          // layouts 0..2
const SUBJECT = 'animals/dogs';
// Frames 1..40 at 30fps, then 120 more 0.1s apart (the loop's largest step) to reach later events.
const SLOW = 40, FAST = 120, HASHED = new Set([0, 1, 2, 10, 40, 80, 160]);

/** Runs before any page script: a rAF the sim steps by hand, and a seeded Math.random. */
function clock() {
  const w = /** @type {any} */ (window), queue = new Map();
  let id = 0, s = 1;
  w.requestAnimationFrame = (cb) => { queue.set(++id, cb); return id; };
  w.cancelAnimationFrame = (i) => queue.delete(i);
  w.__frame = (ts) => { const due = [...queue.values()]; queue.clear(); due.forEach((cb) => cb(ts)); };
  w.__seed = (n) => { s = n; };
  Math.random = () => {   // mulberry32
    s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  // Images the icon backgrounds are still decoding, so a run starts once every sprite has landed.
  w.__pending = 0;
  const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
  Object.defineProperty(HTMLImageElement.prototype, 'src', { ...src, set(v) {
    w.__pending++;
    const done = () => { w.__pending--; };
    this.addEventListener('load', done, { once: true });
    this.addEventListener('error', done, { once: true });
    src?.set?.call(this, v);
  } });
}

/** In the page: starts one background, steps it and returns a hash per hashed frame. */
async function run({ file, opts, wait, slow, fast, hashed, png }) {
  const w = /** @type {any} */ (window);
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;inset:0';
  document.body.appendChild(host);
  const mod = await import(`/src/backgrounds/${file}.ts`);
  w.__seed(opts.seed + 1);
  const stop = mod.start(host, opts);
  if (wait) {
    // Quiet for 300ms: no image decoding, no new resource fetched.
    let last = '', still = 0;
    while (still < 6) {
      await new Promise((r) => setTimeout(r, 50));
      const sig = `${w.__pending}:${performance.getEntriesByType('resource').length}`;
      still = sig === last && w.__pending === 0 ? still + 1 : 0;
      last = sig;
    }
  }
  const out = {}, pics = {};
  const snap = async (n) => {
    const parts = [host.style.background];
    for (const cv of host.querySelectorAll('canvas')) {
      const d = cv.getContext('2d')?.getImageData(0, 0, cv.width, cv.height).data;
      const h = d ? await crypto.subtle.digest('SHA-1', d) : new ArrayBuffer(0);
      parts.push(`${cv.width}x${cv.height}:` + [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join(''));
      if (png) pics[n] = cv.toDataURL();
    }
    out[n] = parts.join('|');
  };
  await snap(0);
  let ts = 1000;
  for (let i = 1; i <= slow + fast; i++) {
    ts += i <= slow ? 1000 / 30 : 100;
    w.__frame(ts);
    if (hashed.includes(i)) await snap(i);
  }
  stop();
  host.remove();
  return { out, pics };
}

const server = await dev();
const browser = await chromium.launch();
const result = {}, diffs = [];
const jobs = [...list];
await Promise.all(Array.from({ length: WORKERS }, async () => {
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  await page.addInitScript(clock);
  await page.route('**/__frames.html', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><body style="margin:0">' }));
  await page.goto(`${server.url}/__frames.html`);
  for (let b = jobs.shift(); b; b = jobs.shift()) {
    for (const [W, H] of SHAPES) {
      await page.setViewportSize({ width: W, height: H });
      for (const flavour of ['dark', 'light']) {
        const look = lookOf(b.id, flavour);
        for (const seed of SEEDS) {
          const key = `${b.file} ${W}x${H} ${flavour} ${seed}`;
          const opts = { colors: [...look.colors], dark: look.dark, reducedMotion: false, subject: SUBJECT, seed,
            ground: look.ground };
          const was = base?.[key];
          const { out } = await page.evaluate(run, { file: b.file, opts, wait: !!b.perDeal, slow: SLOW, fast: FAST, hashed: [...HASHED], png: false });
          result[key] = out;
          if (!was) continue;
          const bad = Object.keys(out).filter((n) => out[n] !== was[n]);
          if (!bad.length) continue;
          diffs.push(`${key}: frames ${bad.join(',')}`);
          if (shots) {
            fs.mkdirSync(shots, { recursive: true });
            const { pics } = await page.evaluate(run, { file: b.file, opts, wait: !!b.perDeal, slow: SLOW, fast: FAST, hashed: [...HASHED], png: true });
            for (const n of bad) if (pics[n]) fs.writeFileSync(`${shots}/${key.replace(/ /g, '_')}_f${n}.png`, Buffer.from(pics[n].split(',')[1], 'base64'));
          }
        }
      }
    }
    process.stdout.write('.');
  }
  await page.close();
}));
await browser.close();
await server.close();
console.log();
if (value('out')) fs.writeFileSync(value('out'), JSON.stringify(result, null, 0));
if (base) {
  console.log(diffs.length ? diffs.join('\n') : `all ${Object.keys(result).length} runs draw the same frames`);
  process.exit(diffs.length ? 1 : 0);
}
console.log(`${Object.keys(result).length} runs hashed`);
