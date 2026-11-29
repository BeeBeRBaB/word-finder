import { test, expect } from '@playwright/test';
import { findWordInGrid, dragCells, ENTRY } from './helpers.js';
import { STYLES } from '../../src/settings.js';

import type { Page } from '@playwright/test';

// No service worker for this file. It answers the entry chunk from its precache without
// touching the network, which would silently defeat the `page.route(ENTRY).abort()` in the
// module-blocked tests below, and let them pass while proving nothing. The appearance tests are
// about the inline resolver and the colours, never about caching; `regressions.spec.ts`
// owns the service worker's behaviour and keeps its own workers.
test.use({ serviceWorkers: 'block' });

/** Flip light/dark the way a player does: the Dark mode switch on the Theme page. */
async function switchMode(page: Page, to?: 'light'|'dark'): Promise<void> {
  const { appearance } = await page.evaluate(() => ({ ...document.documentElement.dataset }));
  await page.locator('#appearance').click();
  await page.locator('#settings-theme').click();
  await page.locator('#theme-dark').setChecked((to ?? (appearance === 'light' ? 'dark' : 'light')) === 'dark');
  await page.keyboard.press('Escape');
  await expect(page.locator('#settings')).toBeHidden();
}


// The pill colours moved out of view.ts's PAL and into the palette. A found word that paints
// nothing means the class/variable wiring broke, which no other test would notice: they all
// assert on the word list, not the grid. Each style paints it its own way: Beads as a gradient of
// beads, Glass as a solid bar, the others as their own strokes, each drawn differently from every
// other. The styles that set the letters on the word's colour ink them in the found text colour;
// the line styles leave them in the strongest ink, on the board.
test('a found word paints its colour from the stylesheet, in every style', async ({ page }) => {
  await page.goto('/?seed=1&subject=nature/birds');
  const first = (await page.locator('.w').first().textContent() as string).toUpperCase();
  await dragCells(page, await findWordInGrid(page, first));
  const pill = page.locator('#pills .pill').first();
  await expect(pill).toHaveClass(/\bp1\b/);
  const paint = (style: string) => page.evaluate((style) => {
    document.documentElement.dataset.style = style;
    const probe = document.createElement('i');
    document.body.append(probe);
    const colour = (c: string) => { probe.style.color = c; return getComputedStyle(probe).color; };
    const want = colour('var(--pill-1)'), found = colour('var(--found-text)'), strong = colour('var(--text-strong)');
    probe.remove();
    const el = (document.querySelector('#pills .pill.p1') as Element);
    const parts = [getComputedStyle(el), getComputedStyle(el, '::before'), getComputedStyle(el, '::after')];
    const look = parts.map(p => [p.content, p.backgroundImage, p.backgroundColor, p.borderTopStyle, p.borderTopWidth, p.borderTopColor, p.boxShadow, p.clipPath, p.borderTopLeftRadius].join('|')).join('/');
    const painted = parts.some(p => p.backgroundImage !== 'none' || p.backgroundColor !== 'rgba(0, 0, 0, 0)' || (p.borderTopStyle !== 'none' && parseFloat(p.borderTopWidth) > 0));
    const letter = getComputedStyle((document.querySelector('#letters .cell.found') as Element)).color;
    return { want, look, painted, letter, found, strong, image: parts[0].backgroundImage, bg: parts[0].backgroundColor };
  }, style);
  const beads = await paint('beads');
  expect(beads.want).not.toBe('rgba(0, 0, 0, 0)');
  expect(beads.image).toContain('radial-gradient');
  expect(beads.image).toContain(beads.want);
  const glass = await paint('glass');
  expect(glass.bg).toBe(glass.want);
  expect(glass.image).toBe('none');
  const looks = new Set<string>();
  const onColour = ['beads', 'glass', 'highlighter', 'ribbon'];
  for (const style of STYLES) {
    const p = await paint(style);
    expect(p.painted, style).toBe(true);
    expect(p.letter, style).toBe(onColour.includes(style) ? p.found : p.strong);
    looks.add(p.look);
  }
  expect(looks.size, 'every style draws a found word its own way').toBe(STYLES.length);
});

// The default look's dark palette, value for value: the literals styles.css ships for Phosphor
// (restored as the default 2026-11-29), read back through the token layer. The build's
// minifier respells colours (rgba(255,255,255,.25) as #ffffff40), so both sides are compared
// as the colour a `color` property computes them to.
test('the dark palette still resolves to the colours the game shipped with', async ({ page }) => {
  await page.goto('/?seed=1&subject=nature/birds');
  await page.evaluate(() => { document.documentElement.dataset.appearance = 'dark'; });
  const want = {
    bg: '#100a05', surface: '#241a15', border: '#3d2b21',
    text: '#f0e0d2', textStrong: '#fdf4ea', muted: '#bfa694',
    label: '#e0913f', hint: '#bfa694',
    accent: '#ff8c3a', accentText: '#ffa869', accentInk: '#2b1508',
    pill1: '#ffb74d', pillEdge: 'rgba(255,255,255,.22)',
  };
  const { seen, shipped } = await page.evaluate((want) => {
    const cs = getComputedStyle(document.documentElement);
    const probe = document.body.appendChild(document.createElement('i'));
    const colour = (c: string) => { probe.style.color = c; return getComputedStyle(probe).color; };
    const name = (k: string) => '--' + k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase()).replace(/(\d)/, '-$1');
    const keys = Object.keys(want) as (keyof typeof want)[];
    const out = {
      seen: Object.fromEntries(keys.map((k) => [k, colour(cs.getPropertyValue(name(k)).trim())])),
      shipped: Object.fromEntries(keys.map((k) => [k, colour(want[k])])),
    };
    probe.remove();
    return out;
  }, want);
  expect(seen).toEqual(shipped);
});

// The inline <head> script (see its comment in index.html) sets data-appearance on every
// normal load. The guarantee it has to uphold is that a visitor for whom the resolver
// genuinely cannot run still gets the dark palette this game has always shipped with,
// never an unstyled/white page. The localStorage read has its own inner try, so a
// throwing getItem no longer counts as "the resolver cannot run" -- it falls through to
// the default and DOES set data-appearance. The test blocks the entry chunk (main.ts) from loading, to
// rule out the module papering over the inline script.
test('a throwing localStorage.getItem resolves dark, it does not abort the resolver', async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.getItem = () => { throw new Error('blocked'); };
  });
  await page.route(ENTRY, route => route.abort());
  await page.goto('/?seed=1&subject=nature/birds');
  expect(await page.evaluate(() => document.documentElement.getAttribute('data-appearance'))).toBe('dark');
  const seen = await page.evaluate(() => {
    const cs = getComputedStyle(document.documentElement);
    return { bg: cs.getPropertyValue('--bg').trim(), surface: cs.getPropertyValue('--surface').trim() };
  });
  expect(seen).toEqual({ bg: '#100a05', surface: '#241a15' });
  // The computed rule, not just the declared tokens — proves something is actually
  // consuming --bg rather than it merely sitting on the attribute unused.
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(16, 10, 5)');
});

// Replaces a test that broke matchMedia to reach the "resolver cannot run" branch. The
// resolver no longer calls matchMedia at all, so that test could no longer fail. What is
// worth pinning instead is the absence itself: an OS query here would reintroduce the
// third setting through the back door, and would make first paint depend on something the
// player never chose.
test('the inline resolver contains no OS colour-scheme query', async ({ page }) => {
  await page.goto('/?seed=1&subject=nature/birds');
  const html = await page.content();
  expect(html).not.toContain('prefers-color-scheme');
  expect(html).not.toContain('matchMedia(\'(prefers-color-scheme');
});

const modeOf = (page: Page) => page.evaluate(() => document.documentElement.dataset.appearance);
/** The stored flavour, as a first visit (nothing stored) resolves it. */
const prefOf = (page: Page) => page.evaluate(() => localStorage.getItem('wordfinder-appearance') ?? 'dark');
const bgOf = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
// The page background alone would still pass if a token were declared in only one
// palette; sampling a grid letter too covers the content, not just the canvas.
const inkOf = (page: Page) => page.locator('.cell').first().evaluate(el => getComputedStyle(el).color);

// Finding 1: the inline resolver used to write any non-'system' stored value straight
// into data-appearance, unvalidated. A garbage value under a light OS made that
// concrete: painted dark (data-appearance="banana" matches no CSS selector, so
// styles.css's bare :root — dark — took over), then main.ts's own normalizePref
// coerced 'banana' to 'system' and repainted light. A visible flip on load, which is
// the exact bug class this feature exists to prevent. This must fail against the
// pre-fix inline script and pass after it allowlists to only 'light'/'dark'. The stored
// value 'system' now takes the same path — it is exactly "a value this build does not
// recognise" — so this doubles as the migration guard.
test('an invalid stored preference resolves through the allowlist, never verbatim', async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem('wordfinder-appearance', 'banana');
  });

  // Isolate what the pre-paint inline script alone produces, with the deferred
  // module blocked so nothing else can set the attribute.
  await page.route(ENTRY, route => route.abort());
  await page.goto('/?seed=1&subject=nature/birds');
  const painted = await modeOf(page);
  expect(painted).toBe('dark');                       // never 'banana' verbatim
  const paintedBg = await bgOf(page);

  // Now let the module run for real and hydrate. It must agree with what was
  // already painted — disagreement here is exactly the load-time flip.
  await page.unroute(ENTRY);
  await page.reload();
  await expect.poll(() => modeOf(page)).toBe(painted);
  expect(await bgOf(page)).toBe(paintedBg);
});

// Same bug class as the allowlist test above, reached through a different door: the
// inline resolver used to sit entirely inside one try, so a throwing
// localStorage.getItem (iOS Safari's "Block All Cookies", Chrome with site data
// blocked -- storage.test.ts's "Safari private mode" case) aborted the whole thing
// before data-appearance was ever set. Unlike the tests above, this leaves main.ts
// unblocked: a `readystatechange` listener installed before the document is parsed
// captures data-appearance the instant `document.readyState` becomes 'interactive',
// which per the HTML spec happens after parsing (so after the inline <head> script has
// run) but before deferred/module scripts execute -- i.e. exactly the pre-hydration
// paint, without having to fake the module's absence.
//
// It used to assert a fall-through to the OS. There is no OS to fall through to now, so
// what it pins is the property that actually matters and always did: whatever the inline
// script paints, hydration must agree with, so the player never sees a flip.
test('a throwing localStorage resolves dark, and does not flip on hydration', async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.getItem = () => { throw new Error('blocked'); };
    document.addEventListener('readystatechange', () => {
      if (document.readyState === 'interactive') {
        (window as any).__prePaint = document.documentElement.dataset.appearance;
      }
    });
  });
  await page.goto('/?seed=1&subject=nature/birds');
  await expect(page.locator('.cell').first()).toBeVisible(); // main.ts really did hydrate

  const prePaint = await page.evaluate(() => (window as any).__prePaint);
  const hydrated = await modeOf(page);
  expect(prePaint).toBe(hydrated);   // no flip between what was painted and what hydration settled on
  expect(hydrated).toBe('dark');
});

// One pass over both flavours, asserting the stored pref, the resolved mode and the repaint
// (background AND a grid letter: the page background alone would still pass if a token were
// declared in only one block) at each step.
test('the Dark mode switch flips the flavour, repainting each step', async ({ page }) => {
  await page.goto('/?seed=1&subject=nature/birds');
  const darkPaint: Record<string,string> = { bg: await bgOf(page), ink: await inkOf(page) };
  for (const [i, mode] of ['dark', 'light', 'dark'].entries()) {
    expect(await prefOf(page), `step ${i} pref`).toBe(mode);
    expect(await modeOf(page), `step ${i} mode`).toBe(mode);
    await expect(page.locator('#appearance svg')).toBeVisible();
    const paint = { bg: await bgOf(page), ink: await inkOf(page) };
    if (mode === 'dark') expect(paint, `step ${i} paint`).toEqual(darkPaint);
    else expect(paint, `step ${i} paint`).not.toEqual(darkPaint);
    await switchMode(page);
  }
});

// The three first-paint cases. A stored value in each direction, and a first-ever visit,
// must all be correct in the markup the browser first paints — not after hydration.
// main.ts is blocked so only the inline resolver can have done it.
for (const [name, stored, expected] of ([
  ['a stored dark preference', 'dark', 'dark'],
  ['a stored light preference', 'light', 'light'],
  ['a first-ever visit', null, 'dark'],
] as [string, string|null, string][])) {
  test(`${name} is already correct at first paint`, async ({ page }) => {
    await page.addInitScript((v) => {
      try {
        if (v === null) window.localStorage.removeItem('wordfinder-appearance');
        else window.localStorage.setItem('wordfinder-appearance', v);
      } catch (e) { /* ignore */ }
    }, stored);
    await page.route(ENTRY, route => route.abort());
    await page.goto('/?seed=1&subject=nature/birds');
    await expect(page.locator('.cell')).toHaveCount(0);   // the module really did not run
    expect(await modeOf(page)).toBe(expected);
  });
}

// The inline <head> script is the whole reason a dark-mode player doesn't see a
// white flash on every load. Blocking the module proves the resolution happened
// before any deferred script ran, which a plain reload assertion cannot.
test('a stored preference applies with the module blocked entirely', async ({ page }) => {
  await page.goto('/');
  await switchMode(page, 'light');                           // stores 'light'
  expect(await modeOf(page)).toBe('light');

  await page.route(ENTRY, route => route.abort());
  await page.reload();
  await expect(page.locator('.cell')).toHaveCount(0);         // the module really did not run
  expect(await modeOf(page)).toBe('light');
});

test('the status bar colour tracks the page background', async ({ page }) => {
  await page.goto('/');
  const meta = page.locator('meta[name="theme-color"]');
  await expect(meta).toHaveAttribute('content', '#100a05');
  await switchMode(page, 'light');
  await expect(meta).toHaveAttribute('content', '#f2e3d5');
});

// The migration off the third setting. Anyone holding 'system' when this shipped must
// land on dark, at first paint, with no OS query involved. normalizePref's fallback is
// the whole migration -- there is no migration code to test, only its effect.
test('a stored "system" preference migrates to dark at first paint', async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem('wordfinder-appearance', 'system');
  });
  await page.route(ENTRY, route => route.abort());
  await page.goto('/?seed=1&subject=nature/birds');
  await expect(page.locator('.cell')).toHaveCount(0);
  expect(await modeOf(page)).toBe('dark');
});

// A look is a theme in one flavour, picked by tapping that half of its swatch, and the <head> resolver applies both before
// any module runs, so a stored look never flashes the default colours first.
test('a look recolours the page, is remembered, and is applied at first paint', async ({ page }) => {
  await page.goto('/?seed=1&subject=nature/birds');
  await page.waitForSelector('#letters .cell');
  const bg = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--bg').trim());
  const phosphor = await bg();
  await page.locator('#appearance').click();
  await page.locator('#settings-theme').click();
  await page.locator('.half[data-look="grove/light"]').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'grove');
  await expect(page.locator('html')).toHaveAttribute('data-appearance', 'light');
  expect(await bg()).toBe('#bfe3bd');
  expect(await page.locator('meta[name="theme-color"]').getAttribute('content')).toBe('#bfe3bd');
  expect(phosphor).not.toBe('#bfe3bd');
  await page.route(ENTRY, route => route.abort());
  await page.reload();
  await expect(page.locator('.cell')).toHaveCount(0);   // only the inline resolver ran
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'grove');
  await expect(page.locator('html')).toHaveAttribute('data-appearance', 'light');
  expect(await bg()).toBe('#bfe3bd');
});

// Retired themes are stored under the same key: each opens as its successor at first paint, in
// the stored flavour, with no module run. Plum went to Lagoon, which is retired in turn.
test('a retired stored theme paints as its successor at first paint', async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem('wordfinder-theme', 'plum');
    window.localStorage.setItem('wordfinder-appearance', 'light');
  });
  await page.route(ENTRY, route => route.abort());
  await page.goto('/?seed=1&subject=nature/birds');
  await expect(page.locator('.cell')).toHaveCount(0);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'papercraft');
  await expect(page.locator('html')).toHaveAttribute('data-appearance', 'light');
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--bg').trim())).toBe('#f5d3d8');
});
