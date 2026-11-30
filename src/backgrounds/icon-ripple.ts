// Floating icons: the subject's icons bob on still water with reflections, among spreading ripples.
// Layouts: a pond where each dip rings, rain rocking whatever it passes, or a current carrying lanes.

import { hostSize } from './frame-loop.js';
import { facingOf, iconBase, type IconOptions } from './icon-scene.js';
import { TAU } from './stage.js';

/** n rings spread from x, y one GAP apart, the first at radius r, until it reaches max. */
const newRing = (x: number, y: number, max: number, n: number, a: number, r: number) => ({ x, y, r, max, n, a });

const SPRITE = 80;     // largest drawn edge in CSS px
const FLAT = 0.32;     // the water is seen at a slant: a ring's height over its width
const GAP = 11;        // px between the rings of one ripple
const SPREAD = 34;     // px/s a ring grows
const SINK = 0.16;     // share of an icon below the waterline

/** Per variant: floats made, fewest shown, host area per float, edge px far to near, wander
 * px/s, current px/s, raindrops per second per megapixel, dips that ring per bob, alpha. */
const STYLES = [
  // 0 pond: a few large icons wandering slowly, each dip sending out rings.
  { max: 12, min: 5, per: 70000, size: [64, 104], drift: 5, current: 0, rain: 0.6, dip: 0.5, alpha: [0.4, 0.68] },
  // 1 rain: more, smaller icons, rocked by the rings of the rain falling round them.
  { max: 20, min: 7, per: 42000, size: [46, 74], drift: 2.5, current: 0, rain: 9, dip: 0, alpha: [0.36, 0.64] },
  // 2 current: lanes carried along at staggered speeds, rings trailing behind.
  { max: 18, min: 6, per: 52000, size: [54, 88], drift: 0, current: 16, rain: 0.4, dip: 0.3, alpha: [0.38, 0.66] },
];

/** @param u 0..1 */
const lerp = (r: number[], u: number): number => r[0] + (r[1] - r[0]) * u;

export function start(host: HTMLElement, opts: IconOptions): () => void {
  const kit = iconBase(host, opts);
  if (!kit) return () => {};
  const { cv, ctx, reduced, layout, ids, rng, sprites, load, hue } = kit;
  const facing = ids.map(facingOf);
  const st = STYLES[layout];
  const water = hue(0);
  // The current flows one way for the whole deal, by seed.
  const side = rng.sign();
  /** x, y is where it meets the water in CSS px (x a share of the width until the first measure); d its
   * depth, 0 far to 1 near; kick a bob a passing ring gave it, dying away; cyc counts its bobs, each a dip. */
  const floats = Array.from({ length: st.max }, (_, i) => {
    // A low-discrepancy spread, so the still frame has no clumps or holes.
    const u = (i + 0.5) * 0.7548777 % 1, v = (i + 0.5) * 0.5698403 % 1;
    const lane = st.current ? 0.6 + 0.8 * rng.random() : 1;
    const ang = rng.random() * TAU;
    return { k: i % ids.length, d: v, base: lerp(st.size, v) * (0.9 + rng.random() * 0.2), size: 0,
      x: u + (rng.random() - 0.5) * 0.08, y: 0, ph: rng.random() * TAU, bobF: 0.25 + rng.random() * 0.2,
      vx: st.current ? side * st.current * lane * (0.6 + 0.6 * v) : Math.cos(ang) * st.drift,
      vy: st.current ? 0 : Math.sin(ang) * st.drift * FLAT, kick: 0, alpha: lerp(st.alpha, v), cyc: 0, shown: false };
  });
  let rings: ReturnType<typeof newRing>[] = [];
  let W = 0, H = 0, dpr = 1, t = 0, rainDue = 0, made = false;

  function ring(x: number, y: number, max: number, n: number, a: number, r = 0): void {
    if (rings.length < 60) rings.push(newRing(x, y, max, n, a, r));
  }

  function resize(): void {
    const [w, h] = hostSize(host);
    const d = Math.min(3, devicePixelRatio || 1);
    if (w === W && h === H && d === dpr && made) return;
    const fresh = !made, remake = d !== dpr || fresh;
    const sx = W ? w / W : 1, sy = H ? h / H : 1;
    for (const p of floats) { p.x *= sx; p.y *= sy; }
    for (const r of rings) { r.x *= sx; r.y *= sy; }
    W = w; H = h; dpr = d;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    made = true;
    // A narrow rail or a strip under the board gets smaller icons, never below the smallest.
    const fit = Math.max(0.72, Math.min(1, Math.min(W, H) / 520));
    const n = Math.max(st.min, Math.min(st.max, Math.round(W * H / st.per)));
    floats.forEach((p, i) => {
      p.size = 30 + (p.base - 30) * fit;
      p.shown = Math.floor((i + 1) * n / st.max) > Math.floor(i * n / st.max);
      // Depth runs down the host: near ones sit lower, and the top edge keeps room for an icon.
      if (fresh) { p.x *= W; p.y = p.size + p.d * (H - p.size * 1.4); }
    });
    if (fresh) {
      // The still frame already has ripples spreading, as if it had been raining a while.
      for (const p of floats) {
        if (p.shown && (st.dip || st.current)) ring(p.x, p.y, p.size * 2.2, 3, 0.7, rng.random() * p.size * 1.6);
      }
      for (let i = 0, m = Math.round(st.rain * W * H / 1e6 * 2); i < m; i++)
        ring(rng.random() * W, rng.random() * H, 40 + rng.random() * 50, 2, 0.4, rng.random() * 40);
    }
    if (remake) load(SPRITE * dpr, draw, i => hue(1 + i)); else draw();
  }

  /** Advances dt seconds and draws. */
  function step(dt: number): void {
    t += dt;
    for (const r of rings) r.r += SPREAD * dt * (1 - 0.5 * r.r / (r.max + GAP * r.n));
    rings = rings.filter(r => r.r - GAP * (r.n - 1) < r.max);
    if (st.current) for (const r of rings) r.x += side * st.current * 0.4 * dt;
    // Rain: drops at random, each a ring that rocks the floats it reaches.
    rainDue -= dt;
    if (st.rain && rainDue <= 0) {
      rainDue = -Math.log(1 - rng.random()) / (st.rain * W * H / 1e6);
      ring(rng.random() * W, rng.random() * H, 36 + rng.random() * 54, 2 + rng.int(2), 0.45);
    }
    for (const p of floats) {
      if (!p.shown) continue;
      // Each bob ends at the bottom of a dip, and some of the dips ring.
      const cyc = Math.floor(t * p.bobF + p.ph / TAU + 0.25);
      if (cyc !== p.cyc) {
        if (p.cyc && rng.random() < st.dip) ring(p.x, p.y, p.size * 2.2, 3, 0.7);
        p.cyc = cyc;
      }
      p.kick *= Math.exp(-1.6 * dt);
      for (const r of rings) {
        const dist = Math.hypot(p.x - r.x, (p.y - r.y) / FLAT);
        if (Math.abs(dist - r.r) >= SPREAD * dt * 1.2 || dist <= p.size * 0.4) continue;
        p.kick = Math.min(1, p.kick + 0.5 * (1 - r.r / r.max));
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (st.current) {
        const m = p.size;
        if (p.x > W + m) p.x -= W + 2 * m; else if (p.x < -m) p.x += W + 2 * m;
      } else {
        // Wanderers turn back at the banks and drift apart from each other.
        if (p.x < p.size * 0.5 && p.vx < 0 || p.x > W - p.size * 0.5 && p.vx > 0) p.vx = -p.vx;
        if (p.y < p.size && p.vy < 0 || p.y > H - p.size * 0.3 && p.vy > 0) p.vy = -p.vy;
        for (const q of floats) {
          if (q === p || !q.shown) continue;
          const dx = p.x - q.x, dy = (p.y - q.y) / FLAT, dd = Math.hypot(dx, dy), near = (p.size + q.size) * 0.6;
          if (dd > 0 && dd < near) { p.x += dx / dd * 6 * dt; p.y += dy / dd * 6 * FLAT * dt; }
        }
      }
    }
    draw();
  }

  function draw(): void {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.strokeStyle = water;
    ctx.lineWidth = 1.8 * dpr;
    for (const r of rings) {
      for (let j = 0; j < r.n; j++) {
        const rad = r.r - j * GAP;
        if (rad <= 1 || rad > r.max) continue;
        ctx.globalAlpha = r.a * (1 - rad / r.max) ** 1.4 * (j ? 0.7 : 1);
        ctx.beginPath();
        ctx.ellipse(r.x * dpr, r.y * dpr, rad * dpr, rad * FLAT * dpr, 0, 0, TAU);
        ctx.stroke();
      }
    }
    // Far ones first, so nearer icons and their reflections lie over them.
    for (const p of floats.filter(f => f.shown).sort((a, b) => a.y - b.y)) {
      const spr = sprites[p.k];
      if (!spr) continue;
      const s = p.size, sw = spr.width, cut = sw * (1 - SINK);
      const bob = Math.sin(t * p.bobF * TAU + p.ph);
      const kick = p.kick * Math.sin(t * 9 + p.ph);
      const y = p.y + bob * 2.2 + kick * 3;
      const rock = bob * 0.05 + kick * 0.12;
      const flip = facing[p.k] && facing[p.k] !== (Math.sign(p.vx) || 1) ? -1 : 1;
      const cos = Math.cos(rock) * dpr, sin = Math.sin(rock) * dpr;
      // The reflection (upside down under the waterline, squashed, faint and wavering), then the icon
      // itself, its bottom hidden below the waterline.
      const wav = Math.sin(t * 2.3 + p.ph) * 0.08;
      for (const [c, d, a] of [[wav * dpr, -0.55 * dpr, 0.28], [-sin, cos, 1]]) {
        ctx.setTransform(cos * flip, sin * flip, c, d, p.x * dpr, y * dpr);
        ctx.globalAlpha = p.alpha * a;
        ctx.drawImage(spr, 0, 0, sw, cut, -s / 2, -s * (1 - SINK), s, s * (1 - SINK));
      }
      // A thin waterline ring hugging it.
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = p.alpha * 0.5;
      ctx.beginPath();
      ctx.ellipse(p.x * dpr, y * dpr, s * 0.46 * dpr, s * 0.46 * FLAT * dpr, 0, 0, TAU);
      ctx.stroke();
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
  }

  resize();
  if (!reduced) t = rng.random() * 10;
  return kit.run(resize, step);
}
