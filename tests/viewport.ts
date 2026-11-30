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
/** The screen's corner radii a shape's viewport meets, [top left, top right, bottom right, bottom left], in
 * px: where the viewport's corner is the display's own rounded corner (a Home Screen app's four; Safari's
 * bottom two on an iPad, the two by the home indicator on a landscape iPhone), what lies past it is unseen. */
export type Device = {name:string, w:number, h:number, insets?:Insets, corners?:[number, number, number, number]};

// Display corners: about 55px on these iPhones (62 on a Pro Max, to be safe), 18 on an 11- or 13-inch iPad,
// 21.5 on a mini. The owner's 11-inch iPad on iPadOS 26 reports a 32px status bar and a 25px home
// indicator inset in the Home Screen app (measured off their screenshot, 2026-11-30).
const PHONE = 55, MAX = 62, IPAD = 18, MINI = 21.5;
export const DEVICES: Device[] = [
  { name: 'iPhone portrait', w: 393, h: 659 },
  { name: 'iPhone portrait PWA', w: 393, h: 852, insets: { top: 59, right: 0, bottom: 34, left: 0 }, corners: [PHONE, PHONE, PHONE, PHONE] },
  { name: 'iPhone landscape', w: 852, h: 340, insets: { top: 0, right: 59, bottom: 0, left: 59 }, corners: [0, 0, PHONE, PHONE] },
  { name: 'iPhone landscape PWA', w: 852, h: 393, insets: { top: 0, right: 59, bottom: 21, left: 59 }, corners: [PHONE, PHONE, PHONE, PHONE] },
  { name: 'iPhone Pro Max portrait', w: 440, h: 760 },
  { name: 'iPhone Pro Max landscape', w: 956, h: 360, insets: { top: 0, right: 62, bottom: 0, left: 62 }, corners: [0, 0, MAX, MAX] },
  { name: 'iPhone Pro Max landscape PWA', w: 956, h: 440, insets: { top: 0, right: 62, bottom: 21, left: 62 }, corners: [MAX, MAX, MAX, MAX] },
  { name: 'iPad Mini portrait', w: 744, h: 1053, corners: [0, 0, MINI, MINI] },
  { name: 'iPad Mini landscape', w: 1133, h: 664, corners: [0, 0, MINI, MINI] },
  { name: 'iPad 11 portrait PWA', w: 820, h: 1180, insets: { top: 32, right: 0, bottom: 25, left: 0 }, corners: [IPAD, IPAD, IPAD, IPAD] },
  { name: 'iPad 11 landscape PWA', w: 1180, h: 820, insets: { top: 32, right: 0, bottom: 25, left: 0 }, corners: [IPAD, IPAD, IPAD, IPAD] },
  { name: 'iPad 13 portrait', w: 1032, h: 1290, corners: [0, 0, IPAD, IPAD] },
  { name: 'iPad 13 landscape PWA', w: 1376, h: 1032, insets: { top: 24, right: 0, bottom: 20, left: 0 }, corners: [IPAD, IPAD, IPAD, IPAD] },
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
    const W = innerWidth, H = innerHeight, L = ins.left, R = W - ins.right, T = ins.top;
    const portrait = getComputedStyle(document.getElementById('app')!).gridTemplateAreas.includes('"hdr"');
    const reach = (s: string) => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(`--reach-${s}`)) || 0;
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
      // On its side every piece is a whole card a seam from each screen edge (the safe area's beside a
      // notch or under the status bar), and from the bottom edge itself; further where the theme's hard
      // shadow reaches further (--reach-t, -r, -b), so it is never cut.
      'above the board': board.top - Math.max(T, SEAM_, reach('t')), 'left of the board': board.left - Math.max(L, SEAM_),
      'below the board': H - Math.max(SEAM_, reach('b')) - board.bottom,
      'above the title card': hdr.top - Math.max(T, SEAM_, reach('t')), 'below the dock': H - Math.max(SEAM_, reach('b')) - dock.bottom,
      'right of the title card': W - Math.max(ins.right, SEAM_, reach('r')) - hdr.right,
      'right of the words': W - Math.max(ins.right, SEAM_, reach('r')) - side.right,
      'right of the dock': W - Math.max(ins.right, SEAM_, reach('r')) - dock.right,
      'board to title card': hdr.left - board.right - SEAM_, 'board to words': side.left - board.right - SEAM_,
      'board to dock': dock.left - board.right - SEAM_,
      'title card to words': side.top - hdr.bottom - SEAM_, 'words to dock': dock.top - side.bottom - SEAM_,
    };
    // The cells themselves: the full width upright; on its side, the board's full height inside its edge,
    // the same inset below them as above and to their left. Where the other axis bounds the square (no
    // target shape), glass fills the rest and these are over 0.
    const gb = document.getElementById('gridbox')!, top = board.top + gb.clientTop, pad = c0.top - top;
    const c: Record<string, number> = portrait
      ? { 'left of the cells': c0.left - L, 'right of the cells': R - cN.right }
      : { 'cells off the board\'s inset': Math.abs(c0.left - board.left - gb.clientLeft - pad),
        'below the cells': top + gb.clientHeight - pad - cN.bottom };
    for (const k in c) g[k] = c[k];
    for (const k in g) g[k] = Math.round(g[k] * 2) / 2;
    return { insets: ins, portrait, gaps: g, cells: Object.keys(c) };
  }, SEAM);
}

/**
 * Whatever is cut off or clipped, as one line each; none on a sound layout (owner 2026-11-30: "the edges
 * of borders are cutoff"). For each piece: nothing past the screen; a side without the theme's edge only
 * where the piece runs flush to the screen's edge there, square-cornered, and a drawn edge that runs off
 * the screen only from one screen edge to the other (a full-width divider), never off one end of a card;
 * its edge, outline and hard shadow inside the display's rounded corners. For what is in them, the cells,
 * keys, words and title: inside their piece, the safe area's sides and top, the display's corners, and
 * 13px above the bottom edge where there is a home indicator (it is about 5px tall, 8px up). */
export function frames(page: Page, d: Device): Promise<string[]> {
  return page.evaluate(([corners, hasInsets]) => {
    const bad: string[] = [];
    const probe = document.createElement('div');
    probe.style.cssText = 'position:fixed;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
    document.body.append(probe);
    const pc = getComputedStyle(probe);
    const ins = { top: parseFloat(pc.paddingTop), right: parseFloat(pc.paddingRight), bottom: parseFloat(pc.paddingBottom), left: parseFloat(pc.paddingLeft) };
    probe.remove();
    // WebKit cannot be given a shape's insets, so it lays the pieces out to the screen's edges: the
    // display's corners are only judged where the insets they come with are in place.
    if (hasInsets && !(ins.top || ins.right || ins.bottom || ins.left)) corners = [0, 0, 0, 0];
    const W = innerWidth, H = innerHeight, r1 = (v: number) => Math.round(v * 10) / 10;
    const alpha = (c: string) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return 1; const p = m[1].split(/[ ,/]+/).filter(Boolean); return p.length > 3 ? parseFloat(p[3]) : 1; };
    // Outside the display's rounded corner [tl, tr, br, bl] (radius R), by how far in px; 0 inside.
    const pastCorner = (x: number, y: number) => {
      let worst = 0;
      const cs: [number, number, number][] = [[corners[0], corners[0], corners[0]], [W - corners[1], corners[1], corners[1]],
        [W - corners[2], H - corners[2], corners[2]], [corners[3], H - corners[3], corners[3]]];
      cs.forEach(([cx, cy, R], i) => {
        if (!R) return;
        const inX = i === 0 || i === 3 ? x < cx : x > cx, inY = i < 2 ? y < cy : y > cy;
        if (inX && inY) worst = Math.max(worst, Math.hypot(x - cx, y - cy) - R);
      });
      return worst;
    };
    // The outline of a rect with corner radii [tl, tr, br, bl], sampled every px.
    const outline = (l: number, t: number, rr: number, b: number, rad: number[], on: Record<string, boolean>) => {
      const pts: [number, number][] = [];
      for (let x = l; x <= rr; x++) { if (on.top) pts.push([x, t]); if (on.bottom) pts.push([x, b]); }
      for (let y = t; y <= b; y++) { if (on.left) pts.push([l, y]); if (on.right) pts.push([rr, y]); }
      const cs: [number, number, number, number, number][] = [[l + rad[0], t + rad[0], rad[0], -1, -1], [rr - rad[1], t + rad[1], rad[1], 1, -1],
        [rr - rad[2], b - rad[2], rad[2], 1, 1], [l + rad[3], b - rad[3], rad[3], -1, 1]];
      // Drop the straight runs' points inside a rounded corner's square, then add the arc.
      const keep = pts.filter(([x, y]) => !cs.some(([cx, cy, R, sx, sy]) => R > 0 && (x - cx) * sx > 0 && (y - cy) * sy > 0));
      const arcOn = [on.top && on.left, on.top && on.right, on.bottom && on.right, on.bottom && on.left];
      for (const [i, [cx, cy, R, sx, sy]] of cs.entries()) if (R > 0 && arcOn[i])
        for (let a = 0; a <= 90; a += 3) keep.push([cx + sx * R * Math.cos(a * Math.PI / 180), cy + sy * R * Math.sin(a * Math.PI / 180)]);
      return keep;
    };
    const SIDES = ['top', 'right', 'bottom', 'left'] as const;
    const pieces: [string, string][] = [['gridbox', 'the board'], ['hdr', 'the title card'], ['side', 'the word band'], ['dock', 'the dock']];
    for (const [id, name] of pieces) {
      const el = document.getElementById(id);
      if (!el || !el.getClientRects().length) continue;
      const cs = getComputedStyle(el), r = el.getBoundingClientRect();
      const dist = { top: r.top, right: W - r.right, bottom: H - r.bottom, left: r.left };
      const drawn = Object.fromEntries(SIDES.map((s) => {
        const w = parseFloat(cs.getPropertyValue(`border-${s}-width`)), st = cs.getPropertyValue(`border-${s}-style`);
        return [s, w > 0 && st !== 'none' && st !== 'hidden' && alpha(cs.getPropertyValue(`border-${s}-color`)) > 0];
      })) as Record<typeof SIDES[number], boolean>;
      const flush = (s: typeof SIDES[number]) => Math.abs(dist[s]) <= 0.5;
      for (const s of SIDES) if (dist[s] < -0.5) bad.push(`${name} runs ${r1(-dist[s])}px past the screen's ${s} edge`);
      const any = SIDES.some((s) => drawn[s]);
      const adj = { top: ['left', 'right'], bottom: ['left', 'right'], left: ['top', 'bottom'], right: ['top', 'bottom'] } as const;
      if (any) for (const s of SIDES) {
        if (!drawn[s] && !flush(s)) bad.push(`${name} has no ${s} edge ${r1(dist[s])}px inside the screen's`);
        if (!drawn[s]) continue;
        const [a, b] = adj[s], offA = !drawn[a] && flush(a), offB = !drawn[b] && flush(b);
        if (offA !== offB) bad.push(`${name}'s ${s} edge runs off the screen's ${offA ? a : b} edge`);
      }
      const rad = ['top-left', 'top-right', 'bottom-right', 'bottom-left'].map((c) => parseFloat(cs.getPropertyValue(`border-${c}-radius`)) || 0);
      const cornerSides = [['top', 'left'], ['top', 'right'], ['bottom', 'right'], ['bottom', 'left']] as const;
      // A rounded corner on a side flush to the screen with no edge shows a notch of background.
      cornerSides.forEach(([a, b], i) => {
        if (rad[i] > 0.5 && ((!drawn[a] && flush(a)) || (!drawn[b] && flush(b))))
          bad.push(`${name}'s ${a} ${b} corner is rounded where it meets the screen's edge`);
      });
      if (any) {
        const past = Math.max(0, ...outline(r.left, r.top, r.right, r.bottom, rad, drawn).map(([x, y]) => pastCorner(x, y)));
        if (past > 0.5) bad.push(`${name}'s edge runs ${r1(past)}px past the display's rounded corner`);
      }
      // The outline and any hard shadow are drawn edges too.
      const ow = parseFloat(cs.outlineWidth), os = cs.outlineStyle;
      if (ow > 0 && os !== 'none' && alpha(cs.outlineColor) > 0) {
        const o = parseFloat(cs.outlineOffset) + ow;
        const box = { left: r.left - o, top: r.top - o, right: r.right + o, bottom: r.bottom + o };
        if (box.left < -0.5 || box.top < -0.5 || box.right > W + 0.5 || box.bottom > H + 0.5) bad.push(`${name}'s outline runs off the screen`);
      }
      for (const sh of cs.boxShadow === 'none' ? [] : cs.boxShadow.split(/,(?![^(]*\))/)) {
        const color = sh.match(/rgba?\([^)]*\)|#[0-9a-f]+/i)?.[0] ?? '';
        const nums = sh.replace(color, '').trim().split(/\s+/).filter((t) => t !== 'inset').map(parseFloat);
        const [x, y, blur = 0, spread = 0] = nums;
        if (sh.includes('inset') || blur > 0 || !(alpha(color) > 0)) continue;
        // How far it shows past each side of the piece: cut where that side is on screen and it is not.
        const reach = { top: spread - y, right: spread + x, bottom: spread + y, left: spread - x };
        for (const s of SIDES) if (reach[s] > 0 && dist[s] > 0.5 && dist[s] < reach[s] - 0.5)
          bad.push(`${name}'s hard shadow runs ${r1(reach[s] - dist[s])}px off the screen's ${s} edge`);
      }
    }
    // What is in the pieces.
    const home = ins.bottom > 0 ? 13 : 0;
    const items: [Element, string, Element | null][] = [
      ...[...document.querySelectorAll('#letters .cell')].map((e, i) => [e, `cell ${i}`, document.getElementById('gridbox')] as [Element, string, Element | null]),
      ...[...document.querySelectorAll('#dock > button:not([hidden]) .ico, #dock > button:not([hidden]) .keylabel')].map((e) => [e, `${e.closest('button')!.id} key`, e.closest('#newbtn') && e.classList.contains('ico') ? null : document.getElementById('dock')] as [Element, string, Element | null]),
      ...[...document.querySelectorAll('.w')].map((e) => [e, `word ${e.textContent}`, document.getElementById('side')] as [Element, string, Element | null]),
      ...['badge', 'category', 'subject', 'count'].map((id) => [document.getElementById(id)!, `title ${id}`, document.getElementById('hdr')] as [Element, string, Element | null]),
    ];
    for (const [e, what, host] of items) {
      if (!e || !(e as HTMLElement).getClientRects().length || getComputedStyle(e).visibility === 'hidden') continue;
      const b = e.getBoundingClientRect();
      if (!b.width || !b.height) continue;
      const why: string[] = [];
      if (b.left < ins.left - 0.5) why.push('under the left inset');
      if (b.right > W - ins.right + 0.5) why.push('under the right inset');
      if (b.top < ins.top - 0.5) why.push('under the status bar');
      if (b.bottom > H - home + 0.5) why.push(home ? 'on the home indicator' : 'past the bottom');
      if (Math.max(pastCorner(b.left, b.top), pastCorner(b.right, b.top), pastCorner(b.right, b.bottom), pastCorner(b.left, b.bottom)) > 0.5)
        why.push("in the display's rounded corner");
      if (host) {
        const hr = host.getBoundingClientRect(), hs = getComputedStyle(host);
        const il = hr.left + parseFloat(hs.borderLeftWidth), it = hr.top + parseFloat(hs.borderTopWidth);
        const ir = hr.right - parseFloat(hs.borderRightWidth), ib = hr.bottom - parseFloat(hs.borderBottomWidth);
        if (b.left < il - 0.5 || b.top < it - 0.5 || b.right > ir + 0.5 || b.bottom > ib + 0.5) why.push('outside its piece');
      }
      if (why.length) bad.push(`${what} ${why.join(', ')}`);
    }
    return bad;
  }, [d.corners ?? [0, 0, 0, 0], !!d.insets] as [[number, number, number, number], boolean]);
}
