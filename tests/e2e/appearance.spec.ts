import { test, expect } from '@playwright/test';
import { findWordInGrid, dragCells, ENTRY } from './helpers.js';
import { STYLES } from '../../src/settings.js';

import type { Page } from '@playwright/test';

// No service worker: it answers the entry chunk from its precache, which would defeat the
// `page.route(ENTRY).abort()` below. regressions.spec.ts owns the worker's behaviour.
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


// A found word paints from the palette, each style its own way. Letters set on the word's colour take
// the found text colour; Neon, the one line, leaves them in the strongest ink, on the board.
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
    const look = parts.map(p => [p.content, p.backgroundImage, p.backgroundColor, p.borderTopStyle, p.borderTopWidth, p.borderTopColor, p.boxShadow, p.clipPath, p.borderTopLeftRadius, p.filter, p.width, p.maskImage || p.webkitMaskImage].join('|')).join('/');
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
  for (const style of STYLES) {
    const p = await paint(style);
    expect(p.painted, style).toBe(true);
    expect(p.letter, style).toBe(style === 'neon' ? p.strong : p.found);
    looks.add(p.look);
  }
  expect(looks.size, 'every style draws a found word its own way').toBe(STYLES.length);
});

// Phosphor's dark palette, value for value, through the token layer. Both sides are compared as a
// computed `color`, since the minifier respells colours (rgba(255,255,255,.25) as #ffffff40).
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

// A throwing getItem falls through to the default, so the inline resolver still paints dark, never an
// unstyled page. The entry chunk is blocked, so main.ts cannot paper over the inline script.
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

// No OS query in the inline resolver: it would bring back a third setting, and make first paint
// depend on something the player never chose.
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

// The inline resolver allowlists 'light' and 'dark': any other stored value paints the default, and
// hydration agrees with what was painted, so nothing flips on load.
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

// With main.ts running, hydration agrees with what a throwing getItem painted. 'interactive' comes after
// the inline <head> script and before any module, so `readystatechange` reads the pre-hydration paint.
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

// Both flavours in one pass: the stored pref, the resolved mode and the repaint at each step, read on
// the background and a grid letter (see inkOf).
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

// A stored value either way, and a first visit, are right in the markup the browser first paints:
// main.ts is blocked, so only the inline resolver can have done it.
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

// The inline <head> script applies a stored preference before any module runs, so no white flash on
// load; blocking the module proves that, which a plain reload cannot.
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

// A stored 'system', the retired third setting, lands on dark at first paint with no OS query:
// normalizePref's fallback is the whole migration.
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
