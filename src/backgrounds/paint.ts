// Shared by the backgrounds, and not a background itself: colour parsing, soft sprites and paths
// older canvases lack (roundRect: Safari 16, Chrome 99).

export type RGB = [number, number, number];

/** Any CSS colour as [r, g, b], via a canvas's own parser; mid grey without a canvas. */
export function rgbOf(color: string): RGB {
  const g = document.createElement('canvas').getContext('2d');
  if (!g) return [128, 128, 128];
  g.fillStyle = '#888';
  g.fillStyle = color;
  const v = String(g.fillStyle);
  if (v[0] === '#') { const n = parseInt(v.slice(1, 7), 16); return [n >> 16, (n >> 8) & 255, n & 255]; }
  const m = v.match(/[\d.]+/g);
  return m ? [Number(m[0]), Number(m[1]), Number(m[2])] : [128, 128, 128];
}

/** An [r, g, b] as a CSS colour. */
export const css = (c: readonly number[]): string => `rgb(${c[0]},${c[1]},${c[2]})`;

/** The index of the colour whose hue is nearest `deg`, skipping greys and, while any is left, `taken`. */
export function nearestHue(cs: readonly (readonly number[])[], deg: number, taken: readonly number[] = []): number {
  let best = taken.length < cs.length ? cs.findIndex((_, i) => !taken.includes(i)) : 0, bd = Infinity;
  cs.forEach((c, i) => {
    if (taken.includes(i) && taken.length < cs.length) return;
    const [r, g, b] = c.map((v) => v / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    if (d < 0.05) return;
    let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h = (h * 60 + 360) % 360;
    const dist = Math.min(Math.abs(h - deg), 360 - Math.abs(h - deg));
    if (dist < bd) { bd = dist; best = i; }
  });
  return best;
}

/** A fixed pseudo-random 0..1 for `n`. */
export function hash01(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/** A `w` x `h` canvas and its 2d context (null where the browser has none). */
export function offscreen(w: number, h: number = w): [HTMLCanvasElement, CanvasRenderingContext2D|null] {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}

/** A `px`-square sprite of a radial gradient from its centre out through `stops`, [offset, colour]
 * pairs; with `color`, that colour filled solid and the stops' alpha cutting it out. */
export function radial(px: number, stops: readonly (readonly [number, string])[], color?: string): HTMLCanvasElement {
  const [c, g] = offscreen(px);
  if (!g) return c;
  if (color) {
    g.fillStyle = color;
    g.fillRect(0, 0, px, px);
    g.globalCompositeOperation = 'destination-in';
  }
  const r = px / 2, grad = g.createRadialGradient(r, r, 0, r, r, r);
  for (const [o, s] of stops) grad.addColorStop(o, s);
  g.fillStyle = grad;
  g.fillRect(0, 0, px, px);
  return c;
}

/** A soft dot of `color`, `px` square, its alpha falling through `stops`, [offset, alpha] pairs. */
export const softDot = (color: string, px: number, stops: readonly (readonly [number, number])[]): HTMLCanvasElement =>
  radial(px, stops.map(([o, a]) => [o, `rgba(0,0,0,${a})`] as const), color);

/**
 * Adds a rounded rectangle to the current path, as ctx.roundRect(x, y, w, h, r) would.
 * @param r corner radius, clamped to half the shorter side
 */
export function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const k = Math.max(0, Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2));
  ctx.moveTo(x + k, y);
  ctx.arcTo(x + w, y, x + w, y + h, k);
  ctx.arcTo(x + w, y + h, x, y + h, k);
  ctx.arcTo(x, y + h, x, y, k);
  ctx.arcTo(x, y, x + w, y, k);
  ctx.closePath();
}

/** Fills a circle, a path of its own. */
export function disc(g: CanvasRenderingContext2D, x: number, y: number, r: number) {
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
}

/** Fills a rounded rectangle (as roundRect), a path of its own. */
export function fillRoundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  roundRect(g, x, y, w, h, r);
  g.fill();
}
