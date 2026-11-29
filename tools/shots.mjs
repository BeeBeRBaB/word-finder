#!/usr/bin/env node
// Renders the app at every shape in tests/viewport.ts, one PNG each, so "how does this
// look in landscape?" is one command. Builds this tree with Vite into a temp dir and serves
// that (tools/sims/site.mjs), so it shows what visitors get and leaves dist/ alone. Dev tool only:
// nothing under src/ imports it and it adds no dependency.
//
// Usage:
//   npm run shots                      Every shape.
//   npm run shots -- landscape         Only shapes whose name matches (case-insensitive).
//   npm run shots -- --subject=sports/golf
//   npm run shots -- --dark            Render the dark flavour instead of light.
//   npm run shots -- --measure         Also print grid/list geometry per shape.
//   npm run shots -- --style=glass     Draw the board in that style (settings.ts STYLES).
//
// The default subject is pinned so runs are comparable: the same board every time,
// and a deliberately LONG name, because a short one hides header-wrapping bugs (the
// suite pins nature/birds and missed exactly that).

import { chromium } from '@playwright/test';
import { mkdirSync, rmSync } from 'node:fs';
import { DEVICES, measure } from '../tests/viewport.js';
import { serve, NAME_SHIM } from './sims/site.mjs';

const OUT = new URL('../.shots/', import.meta.url);
const DEFAULT_SUBJECT = 'history/industrial-revolution';

const args = process.argv.slice(2);
const dark = args.includes('--dark');
const withGeometry = args.includes('--measure');
const style = args.find((a) => a.startsWith('--style='))?.slice('--style='.length);
const subject = args.find((a) => a.startsWith('--subject='))?.slice('--subject='.length) ?? DEFAULT_SUBJECT;
const filters = args.filter((a) => !a.startsWith('--')).map((a) => a.toLowerCase());
const shapes = filters.length
  ? DEVICES.filter((d) => filters.some((f) => d.name.toLowerCase().includes(f)))
  : DEVICES;

if (!shapes.length) {
  console.error(`No shape matches ${filters.join(', ')}. Known shapes:`);
  for (const d of DEVICES) console.error(`  ${d.name}`);
  process.exit(1);
}

// A free port, so a fresh origin: no service worker from another run can answer.
const server = await serve();
const base = server.url;

// Only wipe when rendering everything. A filtered run used to delete the other shots
// too, so `npm run shots -- landscape` cost a full re-run to get them back — exactly
// the iteration this tool exists to make cheap.
if (!filters.length) rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

const url = `${base}/index.html?seed=1&subject=${subject}`;
const browser = await chromium.launch();

for (const d of shapes) {
  const ctx = await browser.newContext({ viewport: { width: d.w, height: d.h } });
  await ctx.addInitScript(NAME_SHIM);
  const page = await ctx.newPage();
  // Set the stored flavour before any script runs — index.html's inline resolver reads it
  // before first paint. Light is set too, as an unset one resolves to dark.
  await page.addInitScript((p) => localStorage.setItem('wordfinder-appearance', p), dark ? 'dark' : 'light');
  if (style) await page.addInitScript((s) => localStorage.setItem('wordfinder-settings-v1', JSON.stringify({ style: s })), style);
  await page.goto(url);
  await page.waitForSelector('#letters .cell');
  const file = new URL(`${d.name.replace(/\s+/g, '-').toLowerCase()}.png`, OUT);
  await page.screenshot({ path: file.pathname });

  let note = '';
  if (withGeometry) {
    const m = await measure(page);
    note = `  cell=${m.cell}px grid=${m.grid} list=${m.list} ratio=1:${(m.list / m.grid).toFixed(2)}`
      + `${m.offscreenCells ? `  ** ${m.offscreenCells} CELLS OFF-SCREEN **` : ''}`
      + `${m.offscreenWords.length ? `  ** ${m.offscreenWords.length} WORDS OFF-SCREEN **` : ''}`
      + `${m.overlap ? `  ** BOARD OVERLAPS A CARD BY ${m.overlap}px **` : ''}`
      + `${m.cardOverlap ? `  ** CARDS OVERLAP BY ${m.cardOverlap}px **` : ''}`
      + `${m.offscreenKeys.length ? `  ** OFF-SCREEN: ${m.offscreenKeys.join(', ')} **` : ''}`
      + `${m.wordsOutside.length ? `  ** ${m.wordsOutside.length} WORDS OUT OF THE BAND **` : ''}`
      + `${m.clippedX || m.clippedY ? `  ** #app SCROLLS ${m.clippedX}x${m.clippedY} **` : ''}`;
  }
  console.log(`${d.name.padEnd(26)} ${String(d.w).padStart(4)}x${String(d.h).padEnd(4)}${note}`);
  await ctx.close();
}

await browser.close();
server.close();
console.log(`\n${shapes.length} shot(s) -> ${OUT.pathname}`);
