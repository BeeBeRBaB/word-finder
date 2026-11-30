// The shapes this app is judged against, and the one measurement that decides whether
// it fits at them. Shared by playwright.config.ts, layout.spec.ts and npm run shots —
// separate copies had already drifted, letting cells sit off the unscrollable left edge
// while the suite stayed green.
//
// Heights are real Safari innerHeight, chrome already subtracted: an iPhone 16 is 393px
// tall in landscape on paper and ~340px in a browser, and that gap is where layout
// breaks. A PWA has no chrome, which is why these bugs are browser-only.
//
// The owner's targets and nothing else (2026-11-29: "We only adjust for devices and
// orientation"): current iPhones and iPads in both orientations, in Safari and as a Home
// Screen app, and laptops from 1280x720 to 1920x1080. styles.css has no rule for any other shape.

import type { Page } from '@playwright/test';
/** Safe-area insets, as iOS reports them to a page with viewport-fit=cover. */
export type Insets = {top:number, right:number, bottom:number, left:number};
export type Device = {name:string, w:number, h:number, insets?:Insets};

export const DEVICES: Device[] = [
  { name: 'iPhone portrait', w: 393, h: 659 },
  { name: 'iPhone portrait PWA', w: 393, h: 852, insets: { top: 59, right: 0, bottom: 34, left: 0 } },
  { name: 'iPhone landscape', w: 852, h: 340, insets: { top: 0, right: 59, bottom: 0, left: 59 } },
  { name: 'iPhone landscape PWA', w: 852, h: 393, insets: { top: 0, right: 59, bottom: 21, left: 59 } },
  { name: 'iPhone Pro Max portrait', w: 440, h: 760 },
  { name: 'iPhone Pro Max landscape', w: 956, h: 360, insets: { top: 0, right: 62, bottom: 0, left: 62 } },
  { name: 'iPhone Pro Max landscape PWA', w: 956, h: 440, insets: { top: 0, right: 62, bottom: 21, left: 62 } },
  { name: 'iPad Mini portrait', w: 744, h: 1053 },
  { name: 'iPad Mini landscape', w: 1133, h: 664 },
  { name: 'iPad 11 portrait PWA', w: 820, h: 1180, insets: { top: 24, right: 0, bottom: 20, left: 0 } },
  { name: 'iPad 11 landscape PWA', w: 1180, h: 820, insets: { top: 24, right: 0, bottom: 20, left: 0 } },
  { name: 'iPad 13 portrait', w: 1032, h: 1290 },
  { name: 'iPad 13 landscape PWA', w: 1376, h: 1032, insets: { top: 24, right: 0, bottom: 20, left: 0 } },
  { name: 'Laptop 720p', w: 1280, h: 720 },
  { name: 'Desktop', w: 1440, h: 900 },
  { name: 'Laptop 1080p', w: 1920, h: 1080 },
];

/** Shapes outside the targets, which get whichever target's rules their size selects: checked only for
 * bare background, since the cells cannot span both ways there (glass fills the rest). A 10.2-inch
 * iPad's Home Screen app (home button: a status bar and no home indicator), an iPhone SE in Safari, and
 * a desktop window taller than it is wide past the rail, and one a 1440p monitor maximises. */
export const OTHER_SHAPES: Device[] = [
  { name: 'iPad 10.2 landscape PWA', w: 1080, h: 810, insets: { top: 20, right: 0, bottom: 0, left: 0 } },
  { name: 'iPad 10.2 portrait PWA', w: 810, h: 1080, insets: { top: 20, right: 0, bottom: 0, left: 0 } },
  { name: 'iPhone SE portrait', w: 375, h: 548 },
  { name: 'Desktop window', w: 1200, h: 1000 },
  { name: 'Monitor 1440p', w: 2560, h: 1300 },
];

export function device(name: string): Device {
  const d = DEVICES.find((x) => x.name === name);
  if (!d) throw new Error(`unknown device ${name}; known: ${DEVICES.map((x) => x.name).join(', ')}`);
  return d;
}

/**
 * Everything either consumer needs to decide "does the board fit here". */
export function measure(page: Page): Promise<{
gridOverflowY: number; gridOverflowX: number; clippedY: number; clippedX: number;
offscreenWords: (string|null)[]; offscreenCells: number; offscreenKeys: string[]; overlap: number; cardOverlap: number;
wordsOutside: (string|null)[]; underKey: (string|null)[]; cell: number; grid: number; list: number;
}> {
  return page.evaluate(() => {
    const q = (id: string): HTMLElement => {
      const el = document.getElementById(id);
      if (!el) throw new Error(`missing element #${id}`);
      return el;
    };
    const gb = q('gridbox').getBoundingClientRect();
    const app = q('app');
    // Two questions, not one. `.w` carries a deliberate ~2px negative inset to line its
    // text up with the header, so words are judged on bottom/right only. A cell past any
    // edge is a real fault — past the start edge nothing can even scroll to it.
    const past = (r: DOMRect) =>
      r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5;
    const anyEdge = (r: DOMRect) =>
      past(r) || r.left < -0.5 || r.top < -0.5;
    // The board is the largest square its stage holds, and the stage clips nothing: a board
    // larger than the stage runs over the cards beside it while every edge check passes.
    // The deepest the board runs into one, in px.
    const cards = ['hdr', 'side', 'bar'].map((id) => document.getElementById(id)).filter((e) => e)
      .map((e) => (e as HTMLElement).getBoundingClientRect());
    const depth = (a: DOMRect, r: DOMRect) => Math.min(Math.min(a.right, r.right) - Math.max(a.left, r.left),
      Math.min(a.bottom, r.bottom) - Math.max(a.top, r.top));
    const into = (r: DOMRect) => depth(gb, r);
    // The floating pieces run into one another just as silently: the deepest any two meet, in px.
    // The dock's bar includes the room its raised New game key takes above the dock.
    const meets = cards.flatMap((a, i) => cards.slice(i + 1).map((b) => depth(a, b)));
    const side = document.getElementById('side')?.getBoundingClientRect();
    const words = [...document.querySelectorAll('.w')], rects = words.map((e) => e.getBoundingClientRect());
    return {
      gridOverflowY: Math.round(gb.bottom - innerHeight),
      gridOverflowX: Math.round(gb.right - innerWidth),
      clippedY: app.scrollHeight - app.clientHeight,
      clippedX: app.scrollWidth - app.clientWidth,
      offscreenWords: [...document.querySelectorAll('.w')]
        .filter((e) => past(e.getBoundingClientRect())).map((e) => e.textContent),
      offscreenCells: [...document.querySelectorAll('.cell')]
        .filter((e) => anyEdge(e.getBoundingClientRect())).length,
      // Every key in the dock and the title card, on screen on every edge.
      offscreenKeys: [...document.querySelectorAll('#dock > button, #hdr')]
        .filter((e) => (e as HTMLElement).offsetParent && anyEdge(e.getBoundingClientRect()))
        .map((e) => e.id),
      overlap: Math.round(Math.max(0, ...cards.map(into))),
      cardOverlap: Math.round(Math.max(0, ...meets)),
      // A word wider than its column runs out of the band, over the background, or into the word
      // beside it in the next column.
      wordsOutside: side ? words.filter((e, i) => {
        const r = rects[i];
        return r.right > side.right + 0.5 || r.bottom > side.bottom + 0.5 || r.left < side.left - 0.5
          || rects.some((o, j) => j !== i && depth(r, o) > 0.5);
      }).map((e) => e.textContent) : [],
      // New game rises out of the dock over the band's foot: no word may sit under it or its ring.
      underKey: (() => {
        const k = document.querySelector('#newbtn .ico')?.getBoundingClientRect();
        return k ? words.filter((e, i) => depth(rects[i], new DOMRect(k.x - 4, k.y - 4, k.width + 8, k.height + 8)) > 0)
          .map((e) => e.textContent) : [];
      })(),
      cell: Math.round(document.querySelector('.cell')?.getBoundingClientRect().width ?? 0),
      grid: Math.round(gb.width),
      list: Math.round(q('list').getBoundingClientRect().width),
    };
  });
}

/** The bare background between two neighbouring pieces, in px: the layout's --gap. */
export const SEAM = 4;

/** Sets a shape's safe-area insets on the page (Chromium only, through CDP; WebKit has no override, so
 * there env() stays 0 and the shape is checked without them). Call before goto(). */
export async function applyInsets(page: Page, d: Device): Promise<void> {
  if (!d.insets || page.context().browser()?.browserType().name() !== 'chromium') return;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride' as any, { insets: d.insets });
}

/**
 * The bare background between the pieces and the screen's edges, in px: every entry is 0 on an edge-to-
 * edge layout. A screen edge is the safe area's (the board and the cards keep out of the notch, the
 * status bar and the home indicator), except where a piece runs under an inset to the screen's own edge:
 * the dock at the bottom, and on its side the board at the start and bottom and the rail at the end.
 * Between two neighbouring pieces, the gap past the layout's seam (SEAM). `cells` names the entries that
 * measure the cells rather than glass: on a target shape they are 0 too. */
export function edges(page: Page): Promise<{insets: Insets, portrait: boolean, gaps: Record<string, number>, cells: string[]}> {
  return page.evaluate((SEAM_) => {
    const probe = document.createElement('div');
    probe.style.cssText = 'position:fixed;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
    document.body.append(probe);
    const cs = getComputedStyle(probe);
    const ins = { top: parseFloat(cs.paddingTop), right: parseFloat(cs.paddingRight), bottom: parseFloat(cs.paddingBottom), left: parseFloat(cs.paddingLeft) };
    probe.remove();
    const r = (s: string) => (document.querySelector(s) as HTMLElement).getBoundingClientRect();
    const hdr = r('#hdr'), board = r('#gridbox'), side = r('#side'), dock = r('#dock');
    const cells = document.querySelectorAll('#letters .cell');
    const c0 = cells[0].getBoundingClientRect(), cN = cells[cells.length - 1].getBoundingClientRect();
    const W = innerWidth, H = innerHeight, L = ins.left, R = W - ins.right, T = ins.top, B = H - ins.bottom;
    const portrait = getComputedStyle(document.getElementById('app')!).gridTemplateAreas.includes('"hdr"');
    // The pieces' glass, edges and seams: bare background wherever one is over 0.
    const g: Record<string, number> = portrait ? {
      'above the title card': hdr.top - T,
      'left of the board': board.left - L, 'right of the board': R - board.right,
      'left of the title card': hdr.left - L, 'right of the title card': R - hdr.right,
      'left of the words': side.left - L, 'right of the words': R - side.right,
      'left of the dock': dock.left, 'right of the dock': W - dock.right, 'below the dock': H - dock.bottom,
      'title card to board': board.top - hdr.bottom - SEAM_, 'board to words': side.top - board.bottom - SEAM_,
      'words to dock': dock.top - side.bottom - SEAM_,
    } : {
      // On its side the board's glass reaches the start and bottom edges.
      'above the board': board.top - T, 'left of the board': board.left, 'below the board': H - board.bottom,
      'above the title card': hdr.top - T, 'below the dock': H - dock.bottom,
      'right of the rail': W - Math.min(hdr.right, side.right, dock.right),
      'board to rail': Math.max(hdr.left, side.left, dock.left) - board.right - SEAM_,
      'title card to words': side.top - hdr.bottom - SEAM_, 'words to dock': dock.top - side.bottom - SEAM_,
    };
    // The cells themselves: the full width upright, the safe area's full height on its side. Where the
    // other axis bounds the square (no target shape), glass fills the rest and these are over 0.
    const c: Record<string, number> = portrait
      ? { 'left of the cells': c0.left - L, 'right of the cells': R - cN.right }
      : { 'left of the cells': c0.left - L, 'below the cells': B - cN.bottom };
    for (const k in c) g[k] = c[k];
    for (const k in g) g[k] = Math.round(g[k] * 2) / 2;
    return { insets: ins, portrait, gaps: g, cells: Object.keys(c) };
  }, SEAM);
}
