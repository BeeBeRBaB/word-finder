import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { BACKGROUNDS, findBackground, makeBackdrop, importBackground, resolveBackground, RANDOM_POOL, THEME_BACKGROUNDS, LOOKS, LOOK_OF, lookOf } from '../../src/backgrounds.js';

const OPTS = { colors: ['#111111', '#222222'], dark: true, reducedMotion: false, subject: 'space/jupiter', seed: 1 };
const host = (id: string) => (({ id } as unknown) as HTMLElement);

/** A fake module loader that records starts and stops, and can be made to fail or stall. */
function fakeImports() {
  const log: string[] = [];
  const gates: Map<string,() => void> = new Map();
  let fail = false;
  const importFn = async (file: string) => {
    if (gates.has(file)) await new Promise(r => gates.set(file, (r as () => void)));
    if (fail) throw new Error('offline');
    return { start: (h: HTMLElement) => { log.push(`start ${file} ${h.id}`); return () => log.push(`stop ${file}`); } };
  };
  return { log, importFn, gates, failNext: (v: boolean) => { fail = v; } };
}

test('every background names a module that exists, and ids are unique', () => {
  const files = readdirSync(new URL('../../src/backgrounds/', import.meta.url)).map(f => f.replace(/\.ts$/, ''));
  for (const b of BACKGROUNDS) {
    assert.ok(files.includes(b.file), `${b.id}: no src/backgrounds/${b.file}.js`);
    assert.ok(b.glyph.length > 20, `${b.id}: no picker picture`);
  }
  assert.equal(new Set(BACKGROUNDS.map(b => b.id)).size, BACKGROUNDS.length);
  assert.equal(findBackground('nope').id, BACKGROUNDS[0].id);
  assert.equal(findBackground('snow').file, 'snowfall');
});

test('the settings choices are exactly the background ids, default first', async () => {
  const { CHOICES, DEFAULTS } = await import('../../src/settings.js');
  assert.deepEqual([...CHOICES.art], BACKGROUNDS.map(b => b.id));
  assert.equal(DEFAULTS.art, BACKGROUNDS[0].id);
});

test('one background runs at a time', async () => {
  const f = fakeImports();
  const bd = makeBackdrop({ importFn: f.importFn });
  assert.equal(await bd.show('snow', host('side'), OPTS), true);
  assert.equal(await bd.show('snow', host('side'), OPTS), true, 'same choice: left running');
  assert.equal(await bd.show('galaxy', host('side'), OPTS), true);
  assert.equal(bd.running(), 'galaxy');
  assert.deepEqual(f.log, ['start snowfall side', 'stop snowfall', 'start galaxy side']);
});

test('a new host, mode or motion setting restarts it', async () => {
  const f = fakeImports();
  const bd = makeBackdrop({ importFn: f.importFn });
  await bd.show('bokeh', host('side'), OPTS);
  await bd.show('bokeh', host('bg'), OPTS);
  await bd.show('bokeh', host('bg'), { ...OPTS, dark: false });
  await bd.show('bokeh', host('bg'), { ...OPTS, dark: false, reducedMotion: true });
  assert.equal(f.log.filter(l => l.startsWith('start')).length, 4);
  assert.equal(f.log.filter(l => l.startsWith('stop')).length, 3);
});

test('a new palette restarts it, and a new deal restarts only a perDeal background', async () => {
  const f = fakeImports();
  const bd = makeBackdrop({ importFn: f.importFn });
  await bd.show('snow', host('bg'), OPTS);
  await bd.show('snow', host('bg'), { ...OPTS, subject: 'food/fruit', seed: 2 });
  assert.equal(f.log.length, 1, 'a deal leaves an ordinary background running');
  await bd.show('snow', host('bg'), { ...OPTS, subject: 'food/fruit', seed: 2, colors: ['#333333'] });
  assert.deepEqual(f.log, ['start snowfall bg', 'stop snowfall', 'start snowfall bg']);

  const g = fakeImports();
  const sd = makeBackdrop({ importFn: g.importFn });
  await sd.show('drift', host('bg'), OPTS);
  await sd.show('drift', host('bg'), OPTS);
  await sd.show('drift', host('bg'), { ...OPTS, seed: 3 });
  await sd.show('drift', host('bg'), { ...OPTS, seed: 3, subject: 'food/fruit' });
  assert.deepEqual(g.log, ['start drifting-icons bg', 'stop drifting-icons', 'start drifting-icons bg', 'stop drifting-icons',
    'start drifting-icons bg']);
});

test('a show overtaken while its module loads never starts', async () => {
  const f = fakeImports();
  f.gates.set('galaxy', () => {});
  const bd = makeBackdrop({ importFn: f.importFn });
  const slow = bd.show('galaxy', host('side'), OPTS);
  const fast = bd.show('rain', host('side'), OPTS);
  (f.gates.get('galaxy') as () => void)();
  assert.equal(await slow, false);
  assert.equal(await fast, true);
  assert.deepEqual(f.log, ['start rain side']);
  bd.stop();
  assert.equal(bd.running(), '');
});

test('a module that fails to load leaves nothing running, and is retried next time', async () => {
  const f = fakeImports();
  const bd = makeBackdrop({ importFn: f.importFn });
  f.failNext(true);
  assert.equal(await bd.show('constellation', host('side'), OPTS), false);
  assert.equal(bd.running(), '');
  f.failNext(false);
  assert.equal(await bd.show('constellation', host('side'), OPTS), true);
  assert.deepEqual(f.log, ['start constellation side']);
});

test('no host means nothing starts', async () => {
  const bd = makeBackdrop({ importFn: fakeImports().importFn });
  assert.equal(await bd.show('snow', null, OPTS), false);
});

test('the default loader finds every registry module, and each exports start()', async () => {
  for (const b of BACKGROUNDS) assert.equal(typeof (await importBackground(b.file)).start, 'function', b.file);
});

test('a module whose start() throws leaves nothing running, like a failed load', async () => {
  // No DOM here, so the real module's start() throws.
  const bd = makeBackdrop();
  assert.equal(await bd.show('snow', host('side'), OPTS), false);
  assert.equal(bd.running(), '');
});

test('every theme has its own background, a real one, the same in both flavours', async () => {
  const { THEMES } = await import('../../src/appearance.js');
  assert.deepEqual(Object.keys(THEME_BACKGROUNDS).sort(), [...THEMES].sort());
  for (const t of THEMES) {
    const id = resolveBackground('theme', 'koi', t, 1);
    assert.equal(findBackground(id).id, id, `${t}: ${id} is not in the registry`);
    // The flavour is no input at all, and the Manual pick, seed and last pick change nothing.
    assert.equal(resolveBackground('theme', 'rain', t, 2, id), id, t);
  }
  assert.deepEqual(THEMES.map(t => resolveBackground('theme', '', t, 0)),
    ['galaxy', 'invaders', 'paper-planes', 'constellation', 'halftone', 'tangram', 'blueprint', 'contours',
      'motion', 'fireworks', 'hills', 'leaves', 'chalkboard', 'card-cascade']);
  assert.equal(resolveBackground('theme', '', 'retired', 0), 'galaxy', 'an unknown theme is the default one');
  // The six themes restored after 2026-11-29 have the backgrounds they had before it, and the
  // colour-named ones that stood in for them come back to them, backgrounds and all.
  assert.deepEqual(['phosphor', 'graphite', 'broadsheet', 'drafting', 'sticker', 'grove'].map(t => resolveBackground('theme', '', t, 0)),
    ['galaxy', 'constellation', 'halftone', 'blueprint', 'motion', 'leaves']);
  assert.deepEqual(['tangerine', 'slate', 'sunny', 'cobalt', 'berry', 'meadow'].map(t => resolveBackground('theme', '', t, 0)),
    ['galaxy', 'constellation', 'halftone', 'blueprint', 'motion', 'leaves']);
  assert.equal(new Set(Object.values(THEME_BACKGROUNDS)).size, THEMES.length, 'no two themes share one');
});

test('Manual shows the pick, and an unknown pick the default', () => {
  assert.equal(resolveBackground('manual', 'koi', 'arcade', 5, 'koi'), 'koi');
  assert.equal(resolveBackground('manual', 'gone', 'grove', 5), BACKGROUNDS[0].id);
});

test('Random picks by the seed from every background, and never the last pick', () => {
  assert.deepEqual([...RANDOM_POOL], BACKGROUNDS.map(b => b.id));
  const count: Record<string,number> = Object.fromEntries(RANDOM_POOL.map(id => [id, 0]));
  let prev = '';
  const deals = 100 * RANDOM_POOL.length;
  for (let seed = 0; seed < deals; seed++) {
    const id = resolveBackground('random', 'rain', 'arcade', seed, prev);
    assert.notEqual(id, prev, `seed ${seed} repeated ${prev}`);
    assert.equal(resolveBackground('random', 'koi', 'grove', seed, prev), id, 'the seed and last pick decide it, nothing else');
    count[id]++;
    prev = id;
  }
  // 100 each on average: every one comes up, and none far from its share.
  for (const [id, n] of Object.entries(count)) assert.ok(n > 60 && n < 140, `${id}: ${n} of ${deals}`);
  // Clock seeds, as New game deals them, spread over the pool too.
  const clock = new Set(Array.from({ length: 20 * RANDOM_POOL.length }, (_, i) => resolveBackground('random', '', '', (1759536000000 + i * 977) >>> 0)));
  assert.equal(clock.size, RANDOM_POOL.length);
  assert.equal(resolveBackground('random', '', '', 9, 'solo', ['solo']), 'solo', 'a pool of one has nothing else to pick');
  assert.equal(resolveBackground('random', '', '', 9, 'a', ['a', 'b']), 'b');
});

test('every background wears exactly one look, and every look is whole', () => {
  const listed = Object.values(LOOK_OF).flat();
  const ids = BACKGROUNDS.map(b => b.id);
  assert.deepEqual(listed.slice().sort(), ids.slice().sort(), 'each background once, and no stale ids');
  assert.deepEqual(Object.keys(LOOK_OF).sort(), Object.keys(LOOKS).sort());
  for (const [name, family] of Object.entries(LOOKS)) {
    // A dark ground for dark themes and a light one for light themes.
    assert.deepEqual(Object.keys(family).sort(), ['dark', 'light'], name);
    for (const [pref, look] of Object.entries(family)) {
      assert.equal(look.colors.length, 6, `${name} ${pref}`);
      for (const c of look.colors) assert.match(c, /^#[0-9a-f]{6}$/, `${name} ${pref} ${c}`);
      assert.equal(look.dark, pref === 'dark', `${name} ${pref}`);
      assert.match(look.ground, /gradient\(/, `${name} ${pref}`);
    }
  }
  assert.equal(lookOf('koi'), LOOKS.ocean.dark);
  assert.equal(lookOf('koi', 'dark'), LOOKS.ocean.dark);
  assert.equal(lookOf('koi', 'light'), LOOKS.ocean.light);
});
