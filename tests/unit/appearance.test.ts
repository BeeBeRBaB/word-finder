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
  assert.deepEqual([...THEMES], ['phosphor', 'arcade', 'scratchpad', 'graphite', 'broadsheet', 'poster',
    'drafting', 'atlas', 'sticker', 'comic', 'papercraft', 'grove', 'chalkboard', 'cardtable']);
  assert.equal(new Set(THEMES).size, THEMES.length);
  assert.equal(normalizeTheme('grove'), 'grove');
  assert.equal(normalizeTheme('banana'), 'phosphor');
  assert.equal(normalizeTheme(null), 'phosphor');
  assert.equal(normalizeTheme('constructor'), 'phosphor', 'an inherited key is no retired theme');
  assert.equal(normalizeTheme('__proto__'), 'phosphor');
  assert.equal(themeName('sticker'), 'Sticker');
  assert.equal(themeName('cardtable'), 'Card table', 'a name with a space is spelled out');
  assert.equal(themeName('retired'), 'Phosphor');
});

test('every retired theme is the nearest theme now, and the old seven come back as themselves', () => {
  assert.deepEqual({ ...RETIRED_THEMES }, {
    tangerine: 'phosphor', slate: 'graphite', sunny: 'broadsheet', cobalt: 'drafting',
    berry: 'sticker', meadow: 'grove', lagoon: 'arcade', plum: 'papercraft',
  });
  for (const [old, now] of Object.entries(RETIRED_THEMES)) {
    assert.equal(normalizeTheme(old), now, old);
    assert.ok(THEMES.includes(now), `${old} goes to ${now}, which is no theme`);
    assert.ok(!THEMES.includes(old), `${old} is retired and listed`);
  }
  // The ids the seven had before 2026-11-29, which that build migrated to the colour names, are
  // themes again and stay as they are.
  for (const t of ['phosphor', 'graphite', 'broadsheet', 'drafting', 'sticker', 'grove']) assert.equal(normalizeTheme(t), t);
  assert.equal(normalizeTheme('Grove'), 'phosphor', 'exact names only, as the inline resolver');
});

test('a stored retired theme opens as its successor, in the stored flavour', () => {
  const store = memStore();
  store.setItem(THEME_KEY, 'tangerine');
  store.setItem(PREF_KEY, 'light');
  const root = fakeRoot();
  const a = makeAppearance({ store, root });
  a.start();
  assert.deepEqual(root.dataset, { appearance: 'light', theme: 'phosphor' });
  assert.equal(a.getTheme(), 'phosphor');
});

test('start() applies the default look when nothing is stored', () => {
  const root = fakeRoot();
  const seen: [string,string][] = [];
  makeAppearance({ store: memStore(), root, onApply: (m, t) => seen.push([m, t]) }).start();
  assert.deepEqual(root.dataset, { appearance: 'dark', theme: 'phosphor' });
  assert.deepEqual(seen, [['dark', 'phosphor']]);
});

test('setTheme and setDark each change one thing, setLook both at once, and all are read back', () => {
  const store = memStore();
  const root = fakeRoot();
  const seen: [string,string][] = [];
  const a = makeAppearance({ store, root, onApply: (m, t) => seen.push([m, t]) });
  a.start();
  a.setTheme('grove');
  assert.deepEqual(root.dataset, { appearance: 'dark', theme: 'grove' }, 'a theme keeps the flavour');
  a.setDark(false);
  assert.deepEqual(root.dataset, { appearance: 'light', theme: 'grove' }, 'dark mode keeps the theme');
  a.setLook('comic', 'dark');
  assert.deepEqual(root.dataset, { appearance: 'dark', theme: 'comic' }, 'a half picks both');
  assert.deepEqual(seen, [['dark', 'phosphor'], ['dark', 'grove'], ['light', 'grove'], ['dark', 'comic']], 'one apply per change');
  assert.equal(store.getItem(THEME_KEY), 'comic');
  assert.equal(store.getItem(PREF_KEY), 'dark');
  a.setLook('cobalt', 'sepia');
  assert.deepEqual(root.dataset, { appearance: 'dark', theme: 'drafting' }, 'a look is normalized like the rest');
  a.setLook('grove', 'light');
  const b = makeAppearance({ store, root: fakeRoot() });
  assert.equal(b.getTheme(), 'grove');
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
  assert.deepEqual(root.dataset, { appearance: 'dark', theme: 'phosphor' });
  a.setTheme('banana');
  assert.deepEqual(root.dataset, { appearance: 'dark', theme: 'phosphor' });
  assert.equal(store.getItem(THEME_KEY), 'phosphor');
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
  assert.equal(a.getTheme(), 'phosphor');
  assert.doesNotThrow(() => { a.setTheme('arcade'); a.setDark(false); });
  assert.deepEqual(root.dataset, { appearance: 'light', theme: 'arcade' });
});

test('a null store is accepted and simply does not persist', () => {
  const root = fakeRoot();
  const a = makeAppearance({ store: null, root });
  a.start();
  a.setTheme('sticker');
  a.setDark(false);
  assert.equal(a.get(), 'light');
  assert.equal(a.getTheme(), 'sticker');
  assert.deepEqual(root.dataset, { appearance: 'light', theme: 'sticker' });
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
