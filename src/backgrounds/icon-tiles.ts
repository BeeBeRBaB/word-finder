// Icon wallpaper: a staggered wallpaper of the subject's icons, the hero on one tile in four, breathing
// on a crossing wave. Layouts: scrolling diagonally, sideways, or up and down.

import { hostSize } from './frame-loop.js';
import { iconBase, type IconOptions } from './icon-scene.js';

const SPRITE = 86;                         // largest drawn edge in CSS px, breath included
const PITCH = Math.sqrt(2 / Math.sqrt(3)); // hex column pitch in cells, so each tile has one cell's area
const ROW = Math.sqrt(3) / 2;              // row pitch in column pitches
const SPEED = 0.08;                        // cells per second, so a small host scrolls as calmly as a big one
const BREATH = 0.04;                       // scale swing either side of 1
const PERIOD = 7;                          // seconds per breath
const WAVE = 6;                            // tiles per wavelength of the breathing wave

export function start(host: HTMLElement, opts: IconOptions): () => void {
  // Two of the four middle colours: a theme's first and sixth can sit near black or white.
  const base = iconBase(host, opts, all => all.length > 4 ? all.slice(1, 5) : all);
  if (!base) return () => {};
  const { cv, ctx, reduced, layout, ids, rng, sprites, load, hue } = base;
  const m = ids.length - 1;
  // 0 drifts on a diagonal, 1 sideways, 2 up or down; which way by seed.
  const deg = layout === 0 ? 90 * rng.int(4) + 30 + rng.random() * 15 : layout === 1 ? 180 * rng.int(2) : 90 + 180 * rng.int(2);
  const vx = Math.cos(deg * Math.PI / 180) * SPEED / PITCH, vy = Math.sin(deg * Math.PI / 180) * SPEED / PITCH;
  // The wave runs roughly across the direction of travel, so it reads as a motion of its own.
  const wa = (deg + 70 + rng.random() * 40) * Math.PI / 180;
  const kx = Math.cos(wa) * 2 * Math.PI / WAVE, ky = Math.sin(wa) * 2 * Math.PI / WAVE;
  // Scroll offset in column pitches from the host's centre: a resize scales the picture, never reshuffles it.
  let ox = rng.random() * 2, oy = rng.random() * 2 * ROW;
  let W = 0, H = 0, dpr = 1, cell = 64, t = 0;

  function resize(): void {
    const [w, h] = hostSize(host);
    const d = Math.min(3, devicePixelRatio || 1);
    if (w === W && h === H && d === dpr) return;
    const remake = d !== dpr || !W;
    W = w; H = h; dpr = d;
    // Cell edge: about 120px on a laptop, never so small a narrow rail gets confetti.
    cell = Math.max(64, Math.min(150, Math.sqrt(W * H / 34), Math.min(W, H) / 1.6));
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    // The hero takes one colour and every other icon the one opposite.
    if (remake) load(SPRITE * dpr, draw, i => hue(i ? 2 : 0)); else draw();
  }

  function draw(): void {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const p = cell * PITCH, edge = cell * 0.3, cx = W / 2, cy = H / 2;
    const ph = t * 2 * Math.PI / PERIOD, amp = reduced ? 0 : BREATH;
    // Tile (c, r) sits (c + r/2, r * ROW) pitches from the origin; every one whose edge reaches the
    // host is drawn, so a row or column slides in from outside instead of popping.
    const r0 = Math.ceil(((-edge - cy) / p + oy) / ROW), r1 = Math.floor(((H + edge - cy) / p + oy) / ROW);
    const xlo = (-edge - cx) / p + ox, xhi = (W + edge - cx) / p + ox;
    for (let pass = 0; pass < 2; pass++) {
      ctx.globalAlpha = pass ? 0.55 : 0.42;
      const base = (pass ? 0.54 : 0.44) * cell;
      for (let r = r0; r <= r1; r++) {
        const Y = r * ROW, y = cy + (Y - oy) * p, rOdd = r & 1;
        for (let c = Math.ceil(xlo - r / 2), c1 = Math.floor(xhi - r / 2); c <= c1; c++) {
          const cOdd = c & 1, heroTile = !cOdd && !rOdd;
          if (heroTile !== !!pass) continue;
          // The others take the hero lattice's three other cosets in turn: no two alike touch.
          const k = heroTile || m < 1 ? 0 : 1 + ((cOdd + 2 * rOdd - 1 + 3 * ((c >> 1) + (r >> 1))) % m + m) % m;
          const spr = sprites[k];
          if (!spr) continue;
          const X = c + r / 2, s = base * (1 + amp * Math.sin(ph - kx * X - ky * Y));
          ctx.drawImage(spr, cx + (X - ox) * p - s / 2, y - s / 2, s, s);
        }
      }
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
  }

  resize();
  t = rng.random() * PERIOD;
  return base.run(resize, (dt) => {
    t += dt;
    ox -= vx * dt; oy -= vy * dt;
    draw();
  });

}
