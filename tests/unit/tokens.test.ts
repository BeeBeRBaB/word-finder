import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../../src/styles.css', import.meta.url), 'utf8');

// Parity ignores which block is the default. DEFAULT_DARK also matches bare `:root`;
// LIGHT_ONLY only matches with the attribute set.
const DEFAULT_DARK = ':root, :root[data-appearance="dark"]';
const LIGHT_ONLY = ':root[data-appearance="light"]';
// The appearance-independent type token (--display) lives in one bare `:root` block, kept first
// in styles.css so this lookup finds it rather than the dark palette's `:root, ...` block.
const TYPE = ':root';

/** The custom-property names declared inside the block that `selector` opens. */
function tokensIn(selector: string): Set<string> {
  const at = css.indexOf(selector);
  assert.notEqual(at, -1, `no \`${selector}\` block in styles.css`);
  const open = css.indexOf('{', at), close = css.indexOf('}', open);
  return new Set([...css.slice(open, close).matchAll(/(--[\w-]+)\s*:/g)].map(m => m[1]));
}

// Declared only in the base blocks: the same in every look (GLOBAL) or in every look of a flavour (FLAVOUR).
const GLOBAL = ['--win-bar', '--hairline', '--key'];
const FLAVOUR = ['--pill-miss', '--miss-bar', '--pill-edge'];
// A theme's shape, the same in both its flavours: declared in dark blocks only. Anything else is a colour.
const SHAPE = ['--float-r', '--float-r2', '--radius-ctl', '--radius-pill', '--card-edge', '--reach-t', '--reach-r', '--reach-b',
  '--board-outline', '--board-outline-offset', '--board-texture', '--tex', '--board-margin', '--band-texture', '--col-rule',
  '--thread', '--fab-r', '--fab-shadow'];

test('the light palette declares the dark one\'s colours; shape and shared tokens sit in the dark block only', () => {
  const dark = tokensIn(DEFAULT_DARK), light = tokensIn(LIGHT_ONLY);
  assert.deepEqual([...light].filter(t => !dark.has(t)), [], 'declared only in the light palette');
  assert.deepEqual([...dark].filter(t => !light.has(t)).sort(), [...SHAPE, ...GLOBAL].sort(),
    'the dark palette alone may declare only shape and global tokens: a colour needs a light value too');
  for (const t of FLAVOUR) assert.ok(dark.has(t), `${t} missing from the dark palette`);
  for (const t of FLAVOUR) assert.ok(light.has(t), `${t} missing from the light palette`);
  assert.ok(light.size >= 25, `only ${light.size} tokens — did the palette blocks move?`);
});

// Every [data-theme] block, found by selector rather than listed, so a theme added to the
// stylesheet is covered without touching this file.
const THEME_BLOCKS = [...css.matchAll(/^(:root\[data-theme="[\w-]+"\][^{]*)\{/gm)].map(m => m[1].trim());

test('every theme\'s light block declares the colours, and its dark block the colours and shape tokens', () => {
  const dark = tokensIn(DEFAULT_DARK), light = tokensIn(LIGHT_ONLY);
  const colours = [...light].filter(t => !FLAVOUR.includes(t));
  assert.ok(THEME_BLOCKS.length >= 2, 'no theme blocks found — did the selector shape change?');
  for (const sel of THEME_BLOCKS) {
    const want = sel.endsWith('[data-appearance="light"]') ? colours : [...colours, ...SHAPE];
    assert.deepEqual([...tokensIn(sel)].sort(), want.sort(), `${sel} declares the wrong tokens`);
  }
});

test('every theme has both a dark and a light block, and appearance.js lists exactly those themes', async () => {
  const { THEMES } = await import('../../src/appearance.js');
  const inCss = [...new Set(THEME_BLOCKS.map(s => (s.match(/data-theme="([\w-]+)"/) as RegExpMatchArray)[1]))];
  for (const k of inCss) {
    assert.ok(THEME_BLOCKS.some(s => s.startsWith(`:root[data-theme="${k}"], `)), `${k} has no dark block`);
    assert.ok(THEME_BLOCKS.includes(`:root[data-theme="${k}"][data-appearance="light"]`), `${k} has no light block`);
  }
  // The default theme rides on the base blocks and has no block of its own.
  assert.deepEqual([...inCss].sort(), THEMES.filter(t => t !== THEMES[0]).slice().sort());
});

test('the type block is first, so it is what a bare `:root` lookup finds', () => {
  const type = tokensIn(TYPE);
  assert.deepEqual([...type].sort(), ['--display'],
    'the first `:root` block in styles.css is not the type block — did the palettes move above it?');
});

test('every var() the stylesheet references is declared in the palettes, the type block or a layout rule', () => {
  // Layout properties are declared on the rule that sizes something (#app's --min-board, #gridbox's
  // --cell) rather than in a palette. One that main.ts or view.ts sets is read with a fallback.
  const layout = [...css.matchAll(/[{;\s](--[\w-]+)\s*:/g)].map(m => m[1]);
  const declared = new Set([...tokensIn(DEFAULT_DARK), ...tokensIn(TYPE), ...layout]);
  const used = new Set([...css.matchAll(/var\((--[\w-]+)\)/g)].map(m => m[1]));
  assert.deepEqual([...used].filter(t => !declared.has(t)), [], 'referenced but never declared');
});

// main.ts reads these names by template (`--confetti-${i}`), so no var() appears
// in the stylesheet for the parity test above to catch a missing one.
test('all six confetti slots exist in both palettes', () => {
  for (const block of [DEFAULT_DARK, LIGHT_ONLY]) {
    const t = tokensIn(block);
    for (let i = 1; i <= 6; i++) assert.ok(t.has(`--confetti-${i}`), `${block} is missing --confetti-${i}`);
  }
});

// Numbers written in both a module and the stylesheet. A drift renders wrong without throwing
// (a drag picks the wrong cell, a bar drains at the wrong pace).
const read = (p: string): string => readFileSync(new URL(p, import.meta.url), 'utf8');
const num = (src: string, re: RegExp, what: string): number => {
  const m = src.match(re);
  assert.ok(m, `could not find ${what} — did it get renamed?`);
  return Number(m[1]);
};

test('the numbers shared between a module and the stylesheet agree', () => {
  // Hit-testing reads the cells' square as laid out (#letters), so it can never hit-test at another
  // inset than the stylesheet places the cells, whatever --pad's expression.
  assert.match(read('../../src/main.ts'), /els\.letters\.getBoundingClientRect\(\)/,
    "main.ts no longer hit-tests from the cells' own square, so it can pick a cell beside the one under the finger");
  assert.equal(
    num(read('../../src/main.ts'), /const GLOW_MS = (\d+)/, 'GLOW_MS in main.js'),
    num(css, /\.w\.glow\{[^}]*animation:foundGlow ([\d.]+)s/, "the foundGlow duration") * 1000,
    'main.js strikes a word through at a different moment than the glow ends');
  // The rail has no cap, so past the header's wrap breakpoint the widest of the 600 names (284px at 26px)
  // fits on one line beside the buttons and padding.
  assert.ok(
    num(css, /@container hdr \(max-width:(\d+)px\)\{\s*#subject\{white-space:normal/, "the header's wrap breakpoint") >= 284 + 210,
    'a rail just past the wrap breakpoint shrinks the longest subject name rather than wrapping it');
  const main = read('../../src/main.ts');
  assert.equal(
    num(main, /const AUTO_NEXT_MS = (\d+)/, 'AUTO_NEXT_MS in main.js'),
    num(css, /#winnext\.run #winbar i\{animation:drain ([\d.]+)s/, 'the drain duration') * 1000,
    'the next-puzzle bar empties at a different moment than the deal');
});

test('main.js places panes at the same breakpoints the stylesheet lays them out at', () => {
  const main = read('../../src/main.ts');
  const page = (main.match(/const SETTINGS_PAGE = '([^']+)'/) as RegExpMatchArray);
  assert.ok(page, 'could not find SETTINGS_PAGE in main.js');
  assert.ok(css.includes(`@media ${page[1]}{\n  #settings{`), `no \`@media ${page[1]}\` block styles #settings as a page`);
  assert.equal(
    num(main, /innerWidth < (\d+)/, "anchorPane's width cut-off"),
    num(css, /@media \(min-width:(\d+)px\)\{\s*#picker,#settings\{/, 'the pane card breakpoint'),
    'anchorPane anchors a card the stylesheet draws as a full-width sheet, or the reverse');
  assert.equal(
    num(main, /innerHeight > (\d+)/, "anchorPane's height cut-off"),
    num(css, /@media \(max-height:(\d+)px\)\{\s*#picker,#settings\{padding-top/, 'the short-screen pane breakpoint'),
    'anchorPane drops a pane under the header on a screen the stylesheet pins it to the top');
});

// The category list is laid out as a fixed number of rows so it fills by column. Adding a
// category without updating it would spill into a third, implicit column off the list.
test('the category list rows match the catalog', async () => {
  const { CATEGORIES } = await import('../../src/catalog.js');
  const m = css.match(/#picker-select:open::picker\(select\)\{[^}]*grid-template-rows:repeat\((\d+),auto\)/);
  assert.ok(m, 'could not find the category list row count in styles.css');
  assert.equal(Number(m[1]), Math.ceil((CATEGORIES.length + 1) / 2));
});

// A bare colour literal outside the palette blocks cannot follow the appearance setting. Scans from
// the end of whichever palette block ends last, so block order does not matter.
test('no bare colour literal survives outside the palette blocks', () => {
  const closeOf = (selector: string) => {
    const at = css.indexOf(selector);
    const open = css.indexOf('{', at);
    return css.indexOf('}', open);
  };
  const lastClose = Math.max(closeOf(DEFAULT_DARK), closeOf(LIGHT_ONLY), ...THEME_BLOCKS.map(closeOf));
  const body = css.slice(lastClose + 1);
  assert.ok(body.length > 100, 'suspiciously little CSS left after the palette blocks — did the slice point go wrong?');
  assert.deepEqual(body.match(/#[0-9a-fA-F]{3,8}\b/g) ?? [], [], 'hex');
  assert.deepEqual(body.match(/\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\([^)]*\)/g) ?? [], [], 'colour functions');
});

// An installed app opens in the manifest's colours, then the page's meta tag takes over: any
// difference flips the title bar on every launch.
test('the manifest and the first-paint meta tag use the default look\'s --bg', () => {
  const at = css.indexOf(DEFAULT_DARK), open = css.indexOf('{', at), close = css.indexOf('}', open);
  const bg = /--bg:\s*([^;]+);/.exec(css.slice(open, close))?.[1].trim();
  const manifest = JSON.parse(readFileSync(new URL('../../public/manifest.webmanifest', import.meta.url), 'utf8'));
  const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
  assert.equal(manifest.theme_color, bg);
  assert.equal(manifest.background_color, bg);
  assert.equal(/<meta name="theme-color" content="([^"]+)">/.exec(html)?.[1], bg);
});
