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
export type Device = {name:string, w:number, h:number};

export const DEVICES: Device[] = [
  { name: 'iPhone portrait', w: 393, h: 659 },
  { name: 'iPhone portrait PWA', w: 393, h: 852 },
  { name: 'iPhone landscape', w: 852, h: 340 },
  { name: 'iPhone landscape PWA', w: 852, h: 393 },
  { name: 'iPhone Pro Max portrait', w: 440, h: 760 },
  { name: 'iPhone Pro Max landscape', w: 956, h: 360 },
  { name: 'iPhone Pro Max landscape PWA', w: 956, h: 440 },
  { name: 'iPad Mini portrait', w: 744, h: 1053 },
  { name: 'iPad Mini landscape', w: 1133, h: 664 },
  { name: 'iPad 13 portrait', w: 1032, h: 1290 },
  { name: 'iPad 13 landscape PWA', w: 1376, h: 1032 },
  { name: 'Laptop 720p', w: 1280, h: 720 },
  { name: 'Desktop', w: 1440, h: 900 },
  { name: 'Laptop 1080p', w: 1920, h: 1080 },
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
wordsOutside: (string|null)[]; cell: number; grid: number; list: number;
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
      cell: Math.round(document.querySelector('.cell')?.getBoundingClientRect().width ?? 0),
      grid: Math.round(gb.width),
      list: Math.round(q('list').getBoundingClientRect().width),
    };
  });
}
