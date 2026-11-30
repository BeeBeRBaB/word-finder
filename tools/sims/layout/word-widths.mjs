// Does the widest word of every subject fit its column, in every theme and on every target? #list sizes
// its type so the deal's longest word fits (--fit in src/styles.css), from an estimate of a word's
// text's width in em: --ch a letter and --ch0 over all, after the mark's room (--mark, --mark-x), and a
// landscape phone's rail is as wide as that estimate at the type's floor, until main.ts measures the
// deal's words (--wide). Two passes:
//   1. every word of every pool, unfound and found, in a word of the real list in every theme, at type
//      sizes across the list's range (a face's widths in em shift by a percent or so with the size),
//      against the estimate for its letter count (a word wider than it can be cut off where the type is
//      fitted);
//   2. on every target shape (tests/viewport.ts DEVICES, with its insets), in every theme, the widest
//      word of each length in every word of the list, the deal's longest set to that length, against
//      the column it is in (where the type is at its floor, the estimate does not hold it): sized by the
//      estimate, and by the width measured as main.ts fitWords() measures it (--wide), mirrored here.
// Fails any word past its estimate or its column. Prints the tightest per theme and per shape.
//   node --import tsx tools/sims/layout/word-widths.mjs [--webkit]
import fs from 'node:fs';
import { chromium, webkit } from '@playwright/test';
import { serve, REPO, NAME_SHIM } from '../site.mjs';
import { THEMES } from '../../../src/appearance.ts';
import { DEVICES, applyInsets } from '../../../tests/viewport.ts';

const dir = `${REPO}/src/subjects/`;
const words = new Set();
for (const f of fs.readdirSync(dir)) {
  const { WORDS } = await import(dir + f);
  for (const v of Object.values(WORDS)) for (const w of v.split(',')) words.add(w);
}
const engine = process.argv.includes('--webkit') ? webkit : chromium;
const site = await serve();
const browser = await engine.launch();
const URL_ = `${site.url}/?seed=1&subject=history/industrial-revolution`;
let bad = 0;

/** Sets the theme on the root, as the Theme page does. Runs in the page. */
const theme = async ([t]) => { document.documentElement.dataset.theme = t; await document.fonts.ready; };

// 1. Every word against the estimate, per theme. The widths are the theme's, not the flavour's.
const widest = {};
{
  const page = await browser.newPage({ viewport: { width: 393, height: 852 } });
  await page.goto(URL_);
  await page.waitForSelector('#list .w .t');
  await page.evaluate(() => document.fonts.ready);
  for (const t of THEMES) {
    await page.evaluate(theme, [t]);
    const r = await page.evaluate((words) => {
      const w = document.querySelector('#list .w'), t = w.querySelector('.t'), app = getComputedStyle(document.getElementById('app'));
      const ch = parseFloat(app.getPropertyValue('--ch')), ch0 = parseFloat(app.getPropertyValue('--ch0'));
      const lead = parseFloat(app.getPropertyValue('--mark')) + parseFloat(app.getPropertyValue('--mark-x'));
      const list = document.getElementById('list');
      const cap = (s) => s[0] + s.slice(1).toLowerCase();
      const keep = [w.className, t.textContent, list.style.fontSize];
      let worst = { slack: Infinity }; const over = [], top = {};
      // Every word at the floor; past it only the words within .3em of the estimate, as a size moves a
      // width by a percent or so.
      let pool = words;
      for (const px of [19, 20, 21, 22, 23, 24]) for (const cls of ['w', 'w done p1']) {
        w.className = cls; list.style.fontSize = `${px}px`;
        const wf = parseFloat(getComputedStyle(list).fontSize), near = [];
        for (const word of pool) {
          t.textContent = cap(word);
          const em = (t.getBoundingClientRect().right - w.getBoundingClientRect().left - lead) / wf;
          const slack = ch * word.length + ch0 - em;
          if (slack < .3) near.push(word);
          if (slack < worst.slack) worst = { slack, word, px };
          if (slack < 0) over.push(`${word}${cls === 'w' ? '' : ' (found)'} ${em.toFixed(3)}em at ${px}px`);
          if (!top[word.length] || top[word.length][1] < em) top[word.length] = [word, em];
        }
        if (pool === words) pool = near;
      }
      [w.className, t.textContent, list.style.fontSize] = keep;
      return { worst, over, top, ch, ch0 };
    }, [...words]);
    widest[t] = Object.fromEntries(Object.entries(r.top).map(([L, [word]]) => [L, word]));
    bad += r.over.length;
    console.log(`${r.over.length ? 'FAIL' : 'ok  '} ${t.padEnd(11)} --ch ${r.ch} --ch0 ${r.ch0}  tightest ${r.worst.word} at ${r.worst.px}px ${r.worst.slack.toFixed(3)}em spare${r.over.length ? `; over: ${r.over.slice(0, 4).join(', ')}` : ''}`);
  }
  await page.close();
}

// 2. The widest word of each length in its column, on every target shape, in every theme.
for (const d of DEVICES) {
  const ctx = await browser.newContext({ viewport: { width: d.w, height: d.h }, serviceWorkers: 'block', reducedMotion: 'reduce' });
  await ctx.addInitScript(NAME_SHIM);
  const page = await ctx.newPage();
  await applyInsets(page, d);
  await page.goto(URL_);
  await page.waitForSelector('#list .w .t');
  await page.evaluate(() => document.fonts.ready);
  let tight = { spare: Infinity }; const over = [];
  for (const t of THEMES) {
    await page.evaluate(theme, [t]);
    const r = await page.evaluate((top) => {
      const app = document.getElementById('app'), list = document.getElementById('list'), ws = [...list.querySelectorAll('.w')];
      const keep = [app.style.getPropertyValue('--longest'), app.style.getPropertyValue('--wide'), ws.map((w) => [w.className, w.querySelector('.t').textContent])];
      const cap = (s) => s[0] + s.slice(1).toLowerCase();
      let tight = { spare: Infinity }; const over = [];
      for (const [L, word] of Object.entries(top)) for (const how of ['estimate', 'measured']) {
        app.style.setProperty('--longest', L);
        ws.forEach((w, i) => { w.className = i % 2 ? 'w done p1' : 'w'; w.querySelector('.t').textContent = cap(word); });
        app.style.removeProperty('--wide');
        if (how === 'measured') {   // main.ts fitWords()
          const size = parseFloat(getComputedStyle(list).fontSize);
          const wide = Math.max(...ws.map((w) => (w.querySelector('.t').offsetWidth + 1) / size));
          app.style.setProperty('--wide', (wide * 1.02).toFixed(3));
        }
        const cs = getComputedStyle(list), box = list.getBoundingClientRect();
        const cols = Number(cs.columnCount), gap = parseFloat(cs.columnGap);
        const left = box.left + list.clientLeft + parseFloat(cs.paddingLeft);
        const width = list.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
        const colW = (width - (cols - 1) * gap) / cols;
        for (const w of ws) {
          const a = w.getBoundingClientRect(), b = w.querySelector('.t').getBoundingClientRect();
          const col = Math.round((a.left - left) / (colW + gap)), end = left + col * (colW + gap) + colW;
          const spare = end - b.right;
          if (spare < tight.spare) tight = { spare, word, wf: cs.fontSize, how };
          if (spare < -0.5) over.push(`${word} ${(-spare).toFixed(1)}px past its column at ${cs.fontSize}, ${how}`);
        }
      }
      app.style.setProperty('--longest', keep[0]);
      app.style.setProperty('--wide', keep[1]);
      ws.forEach((w, i) => { [w.className, w.querySelector('.t').textContent] = keep[2][i]; });
      return { tight, over: [...new Set(over)] };
    }, widest[t]);
    if (r.tight.spare < tight.spare) tight = { ...r.tight, theme: t };
    over.push(...r.over.map((o) => `${t}: ${o}`));
  }
  bad += over.length;
  console.log(`${over.length ? 'FAIL' : 'ok  '} ${d.name.padEnd(29)} tightest ${tight.word} in ${tight.theme} at ${tight.wf} (${tight.how}), ${tight.spare.toFixed(1)}px spare${over.length ? `\n    ${over.slice(0, 6).join('\n    ')}` : ''}`);
  await ctx.close();
}
await browser.close();
site.close();
console.log(bad ? `\n${bad} word(s) past their estimate or their column` : `\nevery word of ${words.size} fits, in every theme, on every target`);
process.exitCode = bad ? 1 : 0;
