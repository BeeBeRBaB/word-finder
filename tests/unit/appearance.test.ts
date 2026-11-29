import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  PREFS, PREF_KEY, THEMES, THEME_KEY, RETIRED_THEMES, normalizePref, normalizeTheme, themeName, prefName, makeAppearance,
} from '../../src/appearance.js';
import { memStore } from './helpers.js';

const fakeRoot = (): { dataset: Record<string,string>; } => ({ dataset: {} });

test('a theme comes in two flavours, light and dark', () => {
  assert.deepEqual([...PREFS], ['light', 'dark']);
  assert.equal(prefName('light'), 'Light');
  assert.equal(prefName('dark'), 'Dark');
  assert.equal(prefName('sepia'), 'Dark', 'an unknown flavour is named as what it resolves to');
});

test('normalizePref falls back to dark, which is also the migration off the old system setting', () => {
  assert.equal(normalizePref('light'), 'light');
  assert.equal(normalizePref('dark'), 'dark');
  assert.equal(normalizePref('system'), 'dark');
  assert.equal(normalizePref(null), 'dark');
  assert.equal(normalizePref(''), 'dark');
  assert.equal(normalizePref('sepia'), 'dark');
});

test('themes: default first, each listed once, and anything unknown is the default', () => {
  assert.deepEqual([...THEMES], ['tangerine', 'lagoon', 'meadow', 'berry', 'cobalt', 'sunny', 'slate']);
  assert.equal(new Set(THEMES).size, THEMES.length);
  assert.equal(normalizeTheme('meadow'), 'meadow');
  assert.equal(normalizeTheme('banana'), 'tangerine');
  assert.equal(normalizeTheme(null), 'tangerine');
  assert.equal(normalizeTheme('constructor'), 'tangerine', 'an inherited key is no retired theme');
  assert.equal(normalizeTheme('__proto__'), 'tangerine');
  assert.equal(themeName('berry'), 'Berry');
  assert.equal(themeName('retired'), 'Tangerine');
});

test('every retired theme is its successor, and each successor took over one', () => {
  assert.deepEqual({ ...RETIRED_THEMES }, {
    phosphor: 'tangerine', graphite: 'slate', broadsheet: 'sunny', drafting: 'cobalt',
    sticker: 'berry', plum: 'lagoon', grove: 'meadow',
  });
  for (const [old, now] of Object.entries(RETIRED_THEMES)) assert.equal(normalizeTheme(old), now, old);
  assert.deepEqual(Object.values(RETIRED_THEMES).sort(), [...THEMES].sort());
  assert.equal(normalizeTheme('Grove'), 'tangerine', 'exact names only, as the inline resolver');
});

test('a stored retired theme opens as its successor, in the stored flavour', () => {
  const store = memStore();
  store.setItem(THEME_KEY, 'plum');
  store.setItem(PREF_KEY, 'light');
  const root = fakeRoot();
  const a = makeAppearance({ store, root });
  a.start();
  assert.deepEqual(root.dataset, { appearance: 'light', theme: 'lagoon' });
  assert.equal(a.getTheme(), 'lagoon');
});

test('start() applies the default look when nothing is stored', () => {
  const root = fakeRoot();
  const seen: [string,string][] = [];
  makeAppearance({ store: memStore(), root, onApply: (m, t) => seen.push([m, t]) }).start();
  assert.deepEqual(root.dataset, { appearance: 'dark', theme: 'tangerine' });
  assert.deepEqual(seen, [['dark', 'tangerine']]);
});

test('setTheme and setDark each change one thing, and both are read back on construction', () => {
  const store = memStore();
  const root = fakeRoot();
  const seen: [string,string][] = [];
  const a = makeAppearance({ store, root, onApply: (m, t) => seen.push([m, t]) });
  a.start();
  a.setTheme('meadow');
  assert.deepEqual(root.dataset, { appearance: 'dark', theme: 'meadow' }, 'a theme keeps the flavour');
  a.setDark(false);
  assert.deepEqual(root.dataset, { appearance: 'light', theme: 'meadow' }, 'dark mode keeps the theme');
  assert.deepEqual(seen, [['dark', 'tangerine'], ['dark', 'meadow'], ['light', 'meadow']], 'one apply per change');
  assert.equal(store.getItem(THEME_KEY), 'meadow');
  assert.equal(store.getItem(PREF_KEY), 'light');
  const b = makeAppearance({ store, root: fakeRoot() });
  assert.equal(b.getTheme(), 'meadow');
  assert.equal(b.get(), 'light');
  b.setDark(true);
  assert.equal(b.get(), 'dark');
  assert.equal(store.getItem(PREF_KEY), 'dark');
});

test('a stored or chosen value it does not know is normalized, never applied verbatim', () => {
  const store = memStore();
  store.setItem(PREF_KEY, 'sepia');
  store.setItem(THEME_KEY, 'retired-theme');
  const root = fakeRoot();
  const a = makeAppearance({ store, root });
  a.start();
  assert.deepEqual(root.dataset, { appearance: 'dark', theme: 'tangerine' });
  a.setTheme('banana');
  assert.deepEqual(root.dataset, { appearance: 'dark', theme: 'tangerine' });
  assert.equal(store.getItem(THEME_KEY), 'tangerine');
});

test('a throwing store degrades to "not remembered", and a choice still applies for the session', () => {
  const bad = {
    getItem() { throw new Error('SecurityError'); },
    setItem() { throw new Error('QuotaExceeded'); },
  };
  const root = fakeRoot();
  let a!: ReturnType<typeof makeAppearance>;
  assert.doesNotThrow(() => { a = makeAppearance({ store: bad, root }); });
  assert.equal(a.get(), 'dark');
  assert.equal(a.getTheme(), 'tangerine');
  assert.doesNotThrow(() => { a.setTheme('lagoon'); a.setDark(false); });
  assert.deepEqual(root.dataset, { appearance: 'light', theme: 'lagoon' });
});

test('a null store is accepted and simply does not persist', () => {
  const root = fakeRoot();
  const a = makeAppearance({ store: null, root });
  a.start();
  a.setTheme('berry');
  a.setDark(false);
  assert.equal(a.get(), 'light');
  assert.equal(a.getTheme(), 'berry');
  assert.deepEqual(root.dataset, { appearance: 'light', theme: 'berry' });
});

// index.html resolves the stored look before any module runs, so it carries its own copy of
// the theme list and the retired themes. A theme missing there paints the default at first
// paint, then switches.
test('the inline first-paint resolver knows every theme and retired theme appearance.js does', () => {
  const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
  const m = /if\((\[[^\]]*\])\.indexOf\(t\)<0\)t='(\w+)'/.exec(html);
  assert.ok(m, 'could not find the theme list in the inline resolver');
  const inline = JSON.parse(m[1].replace(/'/g, '"'));
  // The default theme rides on the base palette blocks, so the resolver need not name it.
  assert.deepEqual(inline, THEMES.slice(1));
  assert.equal(m[2], THEMES[0], 'the resolver falls back to the default by name');
  const r = /var r=(\{[^}]*\});/.exec(html);
  assert.ok(r, 'could not find the retired themes in the inline resolver');
  const retired = JSON.parse(r[1].replace(/(\w+):/g, '"$1":').replace(/'/g, '"'));
  assert.deepEqual(retired, { ...RETIRED_THEMES });
});

test('without a root it writes to the document element', () => {
  const root = fakeRoot();
  const g = globalThis as { document?: unknown };
  const had = g.document;
  g.document = { documentElement: root };
  try {
    makeAppearance({ store: null }).setDark(false);
  } finally {
    if (had === undefined) delete g.document; else g.document = had;
  }
  assert.equal(root.dataset.appearance, 'light');
});
