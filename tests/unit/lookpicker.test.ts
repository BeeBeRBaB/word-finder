import { test } from 'vitest';
import assert from 'node:assert/strict';
import { THEMES } from '../../src/appearance.js';
import { chipMarkup, tilesMarkup, summaryMarkup, varsOf, readLooks } from '../../src/lookpicker.js';

/** A computed style whose tokens name the look `root` is in. */
const styleOf = (root: { dataset: Record<string,string>; }) => ({ getPropertyValue: (k: string) => ` ${root.dataset.theme}.${root.dataset.appearance}${k} ` } as any);

test('a swatch per theme in order, each a radio named for its theme', () => {
  const html = tilesMarkup();
  assert.equal((html.match(/<input type="radio" name="theme"/g) ?? []).length, THEMES.length);
  const order = [...html.matchAll(/value="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(order, [...THEMES]);
  // The name is the label's only text, so it is the radio's accessible name.
  assert.match(html, /<label class="swatch" data-swatch="lagoon"><input type="radio" name="theme" value="lagoon"><span class="swatchchip" aria-hidden="true">[^]*?<\/span><\/span><span class="swatchname">Lagoon<\/span><\/label>/);
});

test('a chip is uncoloured until it is given its colours, and is hidden from assistive tech', () => {
  assert.doesNotMatch(chipMarkup(), /style=/);
  assert.match(chipMarkup('--look-light-bg:#000'), /^<span class="swatchchip" aria-hidden="true" style="--look-light-bg:#000">/);
  assert.equal((chipMarkup().match(/<i><\/i>/g) ?? []).length, 4, 'four pill dots');
  assert.equal((chipMarkup().match(/class="swatchbead"/g) ?? []).length, 1);
});

test('the row summary names the theme and shows its chip', () => {
  const html = summaryMarkup('meadow', '--look-light-bg:#123456');
  assert.match(html, /style="--look-light-bg:#123456"/);
  assert.match(html, /<span class="lookname">Meadow<\/span>$/);
});

test('varsOf reads each swatch token for the flavour, trimmed', () => {
  const vars = varsOf(styleOf({ dataset: { theme: 'berry', appearance: 'light' } }), 'light');
  assert.match(vars, /^--look-light-bg:berry\.light--bg;--look-light-accent:berry\.light--accent;/);
  assert.match(vars, /--look-light-pill-4:berry\.light--pill-4$/);
});

test('readLooks reads both flavours of every theme and puts the root back as it was', () => {
  const root = { dataset: ({ theme: 'lagoon', appearance: 'light', motion: 'reduce' } as Record<string,string>) };
  const looks = readLooks(root, styleOf);
  assert.deepEqual([...looks.keys()], [...THEMES]);
  const meadow = looks.get('meadow') ?? '';
  assert.match(meadow, /^--look-light-bg:meadow\.light--bg;/);
  assert.match(meadow, /;--look-dark-bg:meadow\.dark--bg;/);
  assert.match(meadow, /--look-dark-pill-4:meadow\.dark--pill-4$/);
  assert.deepEqual(root.dataset, { theme: 'lagoon', appearance: 'light', motion: 'reduce' });
  // Absent before (the inline resolver never ran), absent after; and restored on a throw too.
  const bare = { dataset: ({} as Record<string,string>) };
  readLooks(bare, styleOf, ['meadow'], ['dark']);
  assert.deepEqual(bare.dataset, {});
  assert.throws(() => readLooks(root, () => { throw new Error('no style'); }), /no style/);
  assert.deepEqual(root.dataset, { theme: 'lagoon', appearance: 'light', motion: 'reduce' });
});
