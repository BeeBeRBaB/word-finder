import { test } from 'vitest';
import assert from 'node:assert/strict';
import { makeSettings, normalizeSettings, pickStyle, savedStyle, DEFAULTS, CHOICES, RETIRED_STYLES, SETTINGS_KEY, STYLES } from '../../src/settings.js';
import { memStore } from './helpers.js';

test('a first visit gets the defaults', () => {
  assert.deepEqual(makeSettings({ store: memStore() }).get(), { ...DEFAULTS });
  assert.equal(DEFAULTS.art, 'drift');
  assert.equal(DEFAULTS.difficulty, 'normal');
  assert.equal(DEFAULTS.bgmode, 'theme', 'each theme brings its own background');
});

test('the background is chosen by theme, at random or by hand, and the choice is remembered', () => {
  assert.deepEqual(CHOICES.bgmode, ['theme', 'random', 'manual']);
  const store = memStore();
  makeSettings({ store }).set('bgmode', 'random');
  assert.equal(makeSettings({ store }).get().bgmode, 'random');
  assert.equal(normalizeSettings({ bgmode: 'daily', art: 'drift' }).bgmode, 'manual');
  assert.equal(normalizeSettings({ bgmode: 'daily' }).bgmode, 'theme');
});

test('a record from before the mode keeps a background the player picked', () => {
  const from = (rec: object) => { const store = memStore(); store.setItem(SETTINGS_KEY, JSON.stringify(rec)); return makeSettings({ store }).get(); };
  assert.deepEqual([from({ art: 'snow', area: 'list' }).bgmode, from({ art: 'snow' }).art], ['manual', 'snow']);
  assert.equal(from({ art: 'drift' }).bgmode, 'manual', 'today\'s default was a pick then');
  assert.equal(from({ art: 'illustrated', area: 'list' }).bgmode, 'theme', 'the old default is no pick');
  assert.equal(from({ art: 'none' }).bgmode, 'theme', 'nor is a still one, gone since');
  assert.equal(from({ art: 'gone' }).bgmode, 'theme', 'nor is one this build does not have');
  assert.equal(from({ sound: false }).bgmode, 'theme');
  // A stored mode stands, whatever the art.
  assert.equal(from({ art: 'snow', bgmode: 'theme' }).bgmode, 'theme');
  assert.equal(from({ art: 'koi', bgmode: 'manual' }).bgmode, 'manual');
  // The retired Background area is dropped, whichever it was, and nothing else with it.
  const old = from({ bgmode: 'manual', art: 'snow', area: 'list', sound: false });
  assert.equal('area' in old, false);
  assert.deepEqual([old.bgmode, old.art, old.sound], ['manual', 'snow', false]);
});

test('the retired New game side (Random | Levels) loads harmlessly and is dropped', () => {
  const store = memStore();
  store.setItem(SETTINGS_KEY, JSON.stringify({ play: 'levels', sound: false }));
  const got = makeSettings({ store }).get();
  assert.equal('play' in got, false);
  assert.equal(got.sound, false, 'the rest of the record stands');
  assert.equal('play' in CHOICES, false);
});

// The Icons switch is gone (icons are always in their own colours): a record from before it drops
// the key and keeps the rest.
test('a saved icon style from the old Icons switch is dropped', () => {
  const out = normalizeSettings({ icons: 'mono', style: 'glass' });
  assert.equal('icons' in out, false);
  assert.equal(out.style, 'glass');
  assert.equal('icons' in DEFAULTS, false);
});

test('a change persists and is read back', () => {
  const store = memStore();
  const s = makeSettings({ store });
  s.set('letters', 'large');
  s.set('sound', false);
  s.set('difficulty', 'easy');
  const again = makeSettings({ store }).get();
  assert.equal(again.letters, 'large');
  assert.equal(again.sound, false);
  assert.equal(again.difficulty, 'easy');
});

test('an invalid value is ignored, never stored', () => {
  const store = memStore();
  const s = makeSettings({ store });
  s.set('letters', 'large');
  s.set('sound', false);
  s.set('letters', ('huge' as never));
  s.set('sound', ('yes' as never));
  assert.deepEqual([s.get().letters, s.get().sound], ['large', false], 'the choice before it stands');
  assert.deepEqual([makeSettings({ store }).get().letters, makeSettings({ store }).get().sound], ['large', false]);
});

test('one bad field never costs the others', () => {
  const n = normalizeSettings({ difficulty: 'hard', letters: 'giant', vibrate: false, motion: 'reduce', extra: 1 });
  assert.equal(n.difficulty, 'hard');
  assert.equal(n.letters, 'normal');
  assert.equal(n.vibrate, false);
  assert.equal(n.motion, 'reduce');
  assert.equal((n as any).extra, undefined);
  assert.deepEqual(normalizeSettings(null), { ...DEFAULTS });
  assert.deepEqual(normalizeSettings('nope'), { ...DEFAULTS });
});

test('garbled or throwing storage degrades to the defaults', () => {
  const garbled = memStore(); garbled.setItem(SETTINGS_KEY, '{not json');
  assert.deepEqual(makeSettings({ store: garbled }).get(), { ...DEFAULTS });
  const bad = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  const s = makeSettings({ store: bad });
  assert.deepEqual(s.get(), { ...DEFAULTS });
  assert.equal(s.set('sound', false).sound, false, 'applies for the session even though it cannot be stored');
  assert.equal(makeSettings({ store: null }).set('reveal', false).reveal, false);
});

test('the auto-start setting shipped before this record is carried over', () => {
  const store = memStore(); store.setItem('wordfinder-autonext', 'off');
  assert.equal(makeSettings({ store }).get().autoNext, false);
});

test('get() is a copy', () => {
  const s = makeSettings({ store: memStore() });
  const g = s.get(); g.sound = false;
  assert.equal(s.get().sound, true);
  for (const [k, list] of Object.entries(CHOICES)) assert.equal((DEFAULTS as any)[k], list[0], `${k}: default is not first`);
});

// The still backgrounds are gone (2026-10-20): a Manual pick of one shows the theme's own, and the
// record drops the two picks Manual used to keep.
test('a still pick falls back to the theme\'s background, and the Still and Animated picks are dropped', () => {
  for (const art of ['illustrated', 'scene', 'none']) {
    const s = normalizeSettings({ bgmode: 'manual', art, still: art, moving: 'koi' });
    assert.deepEqual([s.bgmode, s.art], ['theme', DEFAULTS.art], art);
    assert.equal('still' in s || 'moving' in s, false);
  }
  // Under Theme or Random a still Manual pick only resets the pick.
  assert.equal(normalizeSettings({ bgmode: 'random', art: 'scene' }).bgmode, 'random');
  const s = makeSettings({ store: memStore() });
  s.set('art', 'bokeh');
  s.set('art', ('scene' as never));
  assert.equal(s.get().art, 'bokeh', 'a still id is no pick');
});

test('the style is Beads unless chosen; Random picks one per deal by its seed, never the last', () => {
  assert.equal(DEFAULTS.style, 'beads');
  assert.deepEqual(CHOICES.style, [...STYLES, 'random']);
  assert.equal(pickStyle('glass', 1, 'glass'), 'glass', 'a chosen style is shown whatever the last one was');
  assert.equal(pickStyle('nope', 1), 'beads');
  const seen = new Set();
  for (let seed = 0; seed < 200; seed++) {
    const prev = STYLES[seed % STYLES.length], s = pickStyle('random', seed, prev);
    assert.notEqual(s, prev);
    assert.equal(pickStyle('random', seed, prev), s, 'the same deal picks the same style');
    seen.add(s);
  }
  assert.deepEqual([...seen].sort(), [...STYLES].sort(), 'Random reaches every style');
  assert.ok(STYLES.includes(pickStyle('random', 7)), 'a first deal picks from all of them');
});

test('Tiles is gone: a stored or saved tiles is drawn as Beads, and there are eight styles or more besides', () => {
  assert.ok(!STYLES.includes('tiles'));
  assert.ok(STYLES.length >= 10, 'Beads, Glass and at least eight more');
  assert.equal(normalizeSettings({ style: 'tiles' }).style, 'beads');
  assert.equal(savedStyle('tiles'), 'beads');
  assert.equal(savedStyle('neon'), 'neon');
  assert.equal(savedStyle('random'), undefined, 'a board keeps a style, never Random');
  assert.equal(savedStyle(undefined), undefined);
});

test('the retired line and bar styles are gone: stored or saved, each is drawn as Beads', () => {
  for (const s of ['outline', 'stamp', 'brackets', 'chain', 'dots', 'underline', 'highlighter', 'tape', 'gradient', 'glow']) {
    assert.ok(RETIRED_STYLES.includes(s) && !STYLES.includes(s), s);
    assert.equal(normalizeSettings({ style: s }).style, 'beads', s);
    assert.equal(savedStyle(s), 'beads', s);
  }
  for (const s of ['blocks', 'hexes', 'diamonds', 'stars', 'wave', 'cloud', 'neon', 'brush', 'arrow', 'ribbon']) assert.ok(STYLES.includes(s), s);
});

// Every device deals one board since 2026-11-30: a Board choice stored before then is dropped quietly,
// and the rest of the record stands.
test('a stored board setting is dropped', () => {
  const store = memStore();
  store.setItem(SETTINGS_KEY, JSON.stringify({ board: 'compact', sound: false }));
  const s = makeSettings({ store });
  assert.equal('board' in s.get(), false);
  assert.equal(s.get().sound, false);
  assert.equal('board' in DEFAULTS, false);
});
