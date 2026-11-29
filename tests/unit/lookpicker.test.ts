import { test } from 'vitest';
import assert from 'node:assert/strict';
import { THEMES } from '../../src/appearance.js';
import { KEYS, lookId, miniMarkup, tilesMarkup, summaryMarkup, varsOf, readLooks } from '../../src/lookpicker.js';

/** A computed style whose tokens name the look `root` is in. */
const styleOf = (root: { dataset: Record<string,string>; }) => ({ getPropertyValue: (k: string) => ` ${root.dataset.theme}.${root.dataset.appearance}${k} ` } as any);

test('a swatch per theme in order, each two radios, its light half then its dark half', () => {
  const html = tilesMarkup();
  assert.equal((html.match(/<div class="swatch" /g) ?? []).length, THEMES.length);
  assert.equal((html.match(/<input type="radio" name="look"/g) ?? []).length, THEMES.length * 2);
  const order = [...html.matchAll(/value="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(order, THEMES.flatMap(t => [lookId(t, 'light'), lookId(t, 'dark')]));
  // Each half's only text is its name for a screen reader, so that is the radio's accessible name;
  // the name under the swatch is for the eye alone.
  assert.match(html, /<label class="half" data-look="cardtable\/dark"><input type="radio" name="look" value="cardtable\/dark"><span class="mini" aria-hidden="true">[^]*?<span class="sr">Card table Dark<\/span><\/label>/);
  assert.match(html, /<span class="swatchname" aria-hidden="true">Card table<\/span><\/div>$/);
});

test('a miniature is a board of 16 letters with two found words and a strip of the band, hidden from assistive tech', () => {
  const html = miniMarkup();
  assert.doesNotMatch(html, /style=/, 'drawn in the page look until it is filled');
  assert.match(miniMarkup('--bg:#000'), /^<span class="mini" aria-hidden="true" style="--bg:#000">/);
  assert.equal((html.match(/<b[ >]/g) ?? []).length, 16);
  assert.equal([...html.matchAll(/<b(?: class="f")?>(\w)<\/b>/g)].map(m => m[1]).join(''), 'SEEKWORDAFINPLAY');
  // WORD across and SWAP down are found: their letters wear the found ink.
  const found = [...html.matchAll(/<b class="f">(\w)<\/b>/g)].map(m => m[1]).join('');
  assert.equal(found, 'SWORDAP');
  assert.equal((html.match(/class="minipill /g) ?? []).length, 2);
  assert.match(html, /<span class="miniband">/);
});

test('the row summary shows both halves small and names the theme', () => {
  const html = summaryMarkup('grove', '--bg:#123456', '--bg:#654321');
  assert.match(html, /^<span class="lookchip"><span class="mini" aria-hidden="true" style="--bg:#123456">[^]*<span class="mini" aria-hidden="true" style="--bg:#654321">/);
  assert.match(html, /<span class="lookname">Grove<\/span>$/);
});

test('varsOf reads every miniature token under its own name, trimmed', () => {
  const vars = varsOf(styleOf({ dataset: { theme: 'sticker', appearance: 'light' } }));
  assert.match(vars, /^--bg:sticker\.light--bg;--surface:sticker\.light--surface;/);
  assert.equal(vars.split(';').length, KEYS.length);
  for (const k of ['card-edge', 'card-shadow', 'float-r', 'radius-pill', 'board-texture', 'tex', 'board-outline', 'band-texture']) {
    assert.match(vars, new RegExp(`--${k}:sticker\\.light--${k}(;|$)`), k);
  }
});

test('readLooks reads every look, theme by theme, and puts the root back as it was', () => {
  const root = { dataset: ({ theme: 'arcade', appearance: 'light', motion: 'reduce' } as Record<string,string>) };
  const looks = readLooks(root, styleOf);
  assert.deepEqual([...looks.keys()], THEMES.flatMap(t => [`${t}/light`, `${t}/dark`]));
  assert.match(looks.get('grove/dark') ?? '', /^--bg:grove\.dark--bg;/);
  assert.match(looks.get('grove/light') ?? '', /--thread:grove\.light--thread$/);
  assert.deepEqual(root.dataset, { theme: 'arcade', appearance: 'light', motion: 'reduce' });
  // Absent before (the inline resolver never ran), absent after; and restored on a throw too.
  const bare = { dataset: ({} as Record<string,string>) };
  readLooks(bare, styleOf, ['grove'], ['dark']);
  assert.deepEqual(bare.dataset, {});
  assert.throws(() => readLooks(root, () => { throw new Error('no style'); }), /no style/);
  assert.deepEqual(root.dataset, { theme: 'arcade', appearance: 'light', motion: 'reduce' });
});

test('every token a miniature reads is declared in the default palette', async () => {
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(new URL('../../src/styles.css', import.meta.url), 'utf8');
  const at = css.indexOf(':root, :root[data-appearance="dark"]{');
  const block = css.slice(at, css.indexOf('}', at));
  for (const k of KEYS) assert.match(block, new RegExp(`--${k}:`), k);
});
