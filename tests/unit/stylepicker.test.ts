import { test } from 'vitest';
import assert from 'node:assert/strict';
import { CHOICES, STYLES } from '../../src/settings.js';
import { tilesMarkup, pictureMarkup, summaryMarkup, styleName, RANDOM_MIX } from '../../src/stylepicker.js';

test('a card per choice in order, Random last, each a radio named by its text', () => {
  const html = tilesMarkup();
  const order = [...html.matchAll(/<input type="radio" name="style" value="([^"]+)">/g)].map(m => m[1]);
  assert.deepEqual(order, [...CHOICES.style]);
  assert.equal(order.at(-1), 'random');
  // The picture is hidden from assistive tech, so the name is the radio's accessible name.
  assert.match(html, /<label class="tile styletile" data-pick="glass"><input type="radio" name="style" value="glass"><span class="tilepic stylepic"><span class="stylestrip" aria-hidden="true">[^]*?<\/span><\/span><span class="tilename">Glass<\/span><\/label>/);
  assert.equal(styleName('diamonds'), 'Diamonds');
});

test('a picture is WORD in its own style\'s scope, one pill across four letters', () => {
  for (const s of STYLES) {
    const html = pictureMarkup(s, 3);
    assert.equal((html.match(/class="stylemini" data-style="/g) ?? []).length, 1, s);
    assert.match(html, new RegExp(`data-style="${s}" style="--n:4"><i class="pill p3" style="--len:3;--steps:3"></i><b>W</b><b>O</b><b>R</b><b>D</b>`), s);
    assert.doesNotMatch(html, /class="cell/, 'never a board letter, which the board\'s tests count');
  }
  assert.match(pictureMarkup('nonsense'), /data-style="beads"/);
});

test('Random\'s picture is a letter in each of four styles and colours', () => {
  const html = pictureMarkup('random');
  const minis = [...html.matchAll(/data-style="(\w+)" style="--n:1"><i class="pill p(\d)" style="--len:0;--steps:1;--step:var\(--cell\)"><\/i><b>(\w)<\/b>/g)];
  assert.deepEqual(minis.map(m => m[1]), [...RANDOM_MIX]);
  assert.deepEqual(minis.map(m => m[2]), ['1', '2', '3', '4']);
  assert.equal(minis.map(m => m[3]).join(''), 'WORD');
});

test('the row shows the board\'s style, tagged Random under Random', () => {
  assert.match(summaryMarkup('hexes', 'glass'), /data-style="hexes"[^]*<span class="bgname">Hexes<\/span><\/span>$/);
  const r = summaryMarkup('random', 'glass');
  assert.match(r, /data-style="glass"/);
  assert.match(r, /<span class="bgname">Glass<\/span><span class="bgtag">Random<\/span>/);
});
