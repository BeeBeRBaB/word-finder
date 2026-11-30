// Gears: spur gears mesh and turn at matched pitch-line speeds. Layouts: one sprawling train;
// clockwork, each axle's pinion driving the next; planetary sets beside a spur train.

import { stage, TAU, clamp } from './stage.js';
import { makeRng, type Rng } from '../rng.js';

/** A circle about cx, cy of radius d, and the angle a + w·t round it. */
type Orbit = Record<'cx' | 'cy' | 'd' | 'a' | 'w', number>;
/** Pitch radius r, N teeth, angle ph + w·t (rad, rad/s), web and rim outlines in local px; plane 0 sits behind
 * plane 1. An orbiting planet's centre runs round orb. */
type Gear = Record<'x' | 'y' | 'r' | 'N' | 'ph' | 'w' | 'c' | 'plane', number> & {path:Path2D, rim:Path2D, orb?:Orbit};

export function start(host: HTMLElement, opts: import('./stage.js').StageOptions): () => void {
  return stage(host, opts, (s) => {
    const { layout } = s;
    const nc = s.colors.length;
    let gears: Gear[] = [];
    let carriers: (Orbit & Record<'k' | 'c', number>)[] = [];
    let pitch = 14, v = 12;

    /** Toothed outline: roots at rRoot, tips at rTip (inward when rTip < rRoot). Adds to `p`. */
    function teeth(p: Path2D, N: number, rRoot: number, rTip: number): void {
      const st = TAU / N, hr = st * 0.29, ht = st * 0.16;
      p.moveTo(Math.cos(-hr) * rRoot, Math.sin(-hr) * rRoot);
      for (let k = 0; k < N; k++) {
        const a = k * st;
        // Straight segments only: stroking arcs costs several times as much.
        p.lineTo(Math.cos(a - ht) * rTip, Math.sin(a - ht) * rTip);
        p.lineTo(Math.cos(a + ht) * rTip, Math.sin(a + ht) * rTip);
        p.lineTo(Math.cos(a + hr) * rRoot, Math.sin(a + hr) * rRoot);
        p.lineTo(Math.cos(a + st - hr) * rRoot, Math.sin(a + st - hr) * rRoot);
      }
      p.closePath();
    }

    /** A spur gear's outline as two fills that never overlap: the toothed rim, stronger, and the web inside
     * it with its bore and, when big enough, spoked windows. @param p tooth pitch */
    function spur(N: number, r: number, p: number, spokes: number) {
      const rim = new Path2D(), path = new Path2D(), band = r - p * 0.36 - clamp(p * 0.35, 3, 8);
      teeth(rim, N, r - p * 0.36, r + p * 0.3);
      rim.moveTo(band, 0);
      rim.arc(0, 0, band, 0, TAU);
      path.moveTo(band, 0);
      path.arc(0, 0, band, 0, TAU);
      const bore = clamp(r * 0.13, 2.5, 10);
      path.moveTo(bore, 0);
      path.arc(0, 0, bore, 0, TAU);
      const ro = r - p * 0.95, ri = Math.max(bore * 2.2, r * 0.32);
      if (ro - ri > 10) {
        const sw = clamp(r * 0.1, 4, 14);
        for (let i = 0; i < spokes; i++) {
          const a0 = i * TAU / spokes, a1 = (i + 1) * TAU / spokes;
          path.moveTo(Math.cos(a0 + sw / 2 / ro) * ro, Math.sin(a0 + sw / 2 / ro) * ro);
          path.arc(0, 0, ro, a0 + sw / 2 / ro, a1 - sw / 2 / ro);
          path.arc(0, 0, ri, a1 - sw / 2 / ri, a0 + sw / 2 / ri, true);
          path.closePath();
        }
      } else if (ro - bore > 8) {
        path.moveTo(ro * 0.55 + 2, 0);
        path.arc(0, 0, ro * 0.55 + 2, 0, TAU);
      }
      return { path, rim };
    }

    /** Whether a gear at x, y with tip radius ro has room, meshing with `skip` only. */
    function free(x: number, y: number, ro: number, plane: number, skip: Gear|null): boolean {
      for (const g of gears) {
        if (g === skip) continue;
        const o = g.orb, dist = Math.hypot(x - (o ? o.cx : g.x), y - (o ? o.cy : g.y));
        // Other planes may overlap, but never cover an axle.
        const room = g.plane !== plane ? Math.max(ro * 0.3, g.r * 0.3) + 6 : ro + (o ? o.d + g.r : g.r) + pitch * 0.9;
        if (dist < room) return false;
      }
      return true;
    }

    /** Is a gear at (x, y) with tip radius ro worth having: mostly on screen. */
    const onScreen = (x: number, y: number, ro: number): boolean =>
      x > -ro * 0.5 && x < s.W + ro * 0.5 && y > -ro * 0.5 && y < s.H + ro * 0.5;

    /** A gear meshing with `g` at bearing `a` from it. */
    function meshed(g: Gear, a: number, N: number, plane: number, rng: Rng): Gear {
      const r = N * pitch / TAU, d = g.r + r;
      // Interleave the teeth: where g has a tooth at bearing a, this one has a gap.
      const ph = a + Math.PI + Math.PI / N - (g.ph - a) * g.N / N;
      return { x: g.x + Math.cos(a) * d, y: g.y + Math.sin(a) * d, r, N, ph, w: -g.w * g.N / N,
        ...spur(N, r, pitch, 4 + rng.int(3)), c: rng.int(nc), plane };
    }

    /** Clockwork: a pinion in front of `g` on its axle, on the other plane. */
    function pinion(g: Gear, rng: Rng): Gear|null {
      const N = clamp(Math.round(g.N * (0.28 + rng.random() * 0.12)), 8, 16), r = N * pitch / TAU;
      if (!free(g.x, g.y, r + pitch * 0.3, 1 - g.plane, null)) return null;
      return { x: g.x, y: g.y, r, N, ph: rng.random() * TAU, w: g.w, ...spur(N, r, pitch, 0),
        c: (g.c + 1) % nc, plane: 1 - g.plane };
    }

    /** Grows trains from roots until `cover` of the screen is gear. */
    function grow(rng: Rng, cover: number): void {
      let area = 0;
      const target = s.W * s.H * cover;
      const ends: Gear[] = [];
      for (let tries = 0; tries < 900 && area < target && gears.length < 60; tries++) {
        let made: Gear;
        if (ends.length && tries % 25 !== 24) {
          const g = ends[rng.int(ends.length)];
          made = meshed(g, rng.random() * TAU, layout === 1 ? 28 + rng.int(36) : 10 + rng.int(42), g.plane, rng);
          if (!onScreen(made.x, made.y, made.r) || !free(made.x, made.y, made.r + pitch * 0.3, made.plane, g)) continue;
        } else {
          // A fresh root where there is room.
          const N = 18 + rng.int(36), r = N * pitch / TAU;
          const x = rng.random() * s.W, y = rng.random() * s.H;
          if (!free(x, y, r + pitch * 0.3, 0, null)) continue;
          made = { x, y, r, N, ph: rng.random() * TAU, w: (rng.random() < 0.5 ? 1 : -1) * v / r,
            ...spur(N, r, pitch, 4 + rng.int(3)), c: rng.int(nc), plane: 0 };
        }
        // Clockwork: each axle is this big gear and a pinion on the other plane, which drives the next.
        const end = layout === 1 ? pinion(made, rng) : made;
        if (!end) continue;
        gears.push(made);
        if (end !== made) gears.push(end);
        ends.push(end);
        area += Math.PI * made.r * made.r * (layout === 1 ? 0.6 : 1);
      }
    }

    /** One planetary set: sun, planets on a turning carrier, a fixed ring gear.
     * @param R ring pitch radius */
    function planetary(cx: number, cy: number, R: number, rng: Rng): void {
      // Tooth counts where K planets fit evenly: (Ns + Nr) divisible by K, Nr = Ns + 2·Np.
      const sets = [[18, 12, 3], [24, 12, 4], [20, 10, 3], [16, 16, 4], [30, 15, 3], [12, 18, 3]];
      const [Ns, Np, K] = sets[rng.int(sets.length)];
      const Nr = Ns + 2 * Np, p = TAU * R / Nr;
      const rs = Ns * p / TAU, rp = Np * p / TAU;
      const wc = (rng.random() < 0.5 ? 1 : -1) * 0.06, ws = wc * (Ns + Nr) / Ns, wp = wc * (1 - Nr / Np);
      const c0 = rng.random() * TAU, sph = rng.random() * TAU;
      const c = rng.int(nc);
      /** A planet's angle at bearing a from the sun, meshing with it. */
      const phOf = (a: number) => a + Math.PI + Math.PI / Np - (sph - a) * Ns / Np;
      gears.push({ x: cx, y: cy, r: rs, N: Ns, ph: sph, w: ws, ...spur(Ns, rs, p, 5), c, plane: 0 });
      for (let k = 0; k < K; k++) {
        const a = c0 + k * TAU / K;
        gears.push({ x: 0, y: 0, r: rp, N: Np, ph: phOf(a), w: wp, ...spur(Np, rp, p, 4), c: (c + 1) % nc, plane: 0,
          orb: { cx, cy, d: rs + rp, a, w: wc } });
      }
      // The ring: internal teeth inside a plain rim, drawn as all rim round an empty web.
      const rim = new Path2D(), r = R + p * 0.36 + clamp(R * 0.09, 8, 24);
      teeth(rim, Nr, R + p * 0.36, R - p * 0.3);
      rim.moveTo(r, 0);
      rim.arc(0, 0, r, 0, TAU);
      gears.push({ x: cx, y: cy, r, N: Nr, ph: c0 + Math.PI / Nr + (phOf(c0) - c0) * Np / Nr, w: 0,
        path: new Path2D(), rim, c: (c + 2) % nc, plane: 0 });
      carriers.push({ cx, cy, d: rs + rp, a: c0, w: wc, k: K, c: (c + 1) % nc });
    }

    /** Where gear g's centre is now. */
    const place = (g: Gear): number[] => {
      if (!g.orb) return [g.x, g.y];
      const a = g.orb.a + g.orb.w * s.t;
      return [g.orb.cx + Math.cos(a) * g.orb.d, g.orb.cy + Math.sin(a) * g.orb.d];
    };

    return {
      lay() {
        // The same arrangement for the same size: a fresh rng from the seed each time.
        const rng = makeRng(s.seed * 7919 + 17);
        const m = Math.min(s.W, s.H);
        pitch = clamp(m * 0.032, 10, 20);
        v = pitch * 0.9;
        gears = []; carriers = [];
        if (layout === 2) {
          const two = s.W > s.H * 1.3 && s.W * s.H > 600000;
          const R = clamp(m * (two ? 0.3 : 0.34), 80, 300);
          if (two) { planetary(s.W * 0.28, s.H * 0.5, R, rng); planetary(s.W * 0.74, s.H * 0.42, R * 0.8, rng); }
          else planetary(s.W * 0.5, s.H * (s.H > s.W ? 0.38 : 0.5), R, rng);
        }
        grow(rng, layout === 2 ? 0.45 : layout === 1 ? 0.7 : 0.62);
        gears.sort((a, b) => a.plane - b.plane);
      },
      step() {},
      draw() {
        const { ctx, dpr } = s;
        const fillA = s.dark ? 0.16 : 0.18, rimA = s.dark ? 0.42 : 0.38, lineA = s.dark ? 0.55 : 0.6;
        for (const g of gears) {
          const [x, y] = place(g), a = g.ph + g.w * s.t, cos = dpr * Math.cos(a), sin = dpr * Math.sin(a);
          const k = g.plane === 0 && layout === 1 ? 0.65 : 1;
          ctx.setTransform(cos, sin, -sin, cos, dpr * x, dpr * y);
          ctx.fillStyle = ctx.strokeStyle = s.colors[g.c];
          // Fills only: stroking these outlines cost several times as much as filling them.
          ctx.globalAlpha = fillA * k;
          ctx.fill(g.path, 'evenodd');
          ctx.globalAlpha = rimA * k;
          ctx.fill(g.rim, 'evenodd');
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        // Carrier arms over the planets, and an axle on every gear.
        ctx.lineCap = 'round';
        for (const c of carriers) {
          ctx.strokeStyle = s.colors[c.c];
          ctx.globalAlpha = lineA * 0.7;
          ctx.lineWidth = clamp(c.d * 0.1, 4, 12);
          ctx.beginPath();
          for (let k = 0; k < c.k; k++) {
            const a = c.a + c.w * s.t + k * TAU / c.k;
            ctx.moveTo(c.cx, c.cy);
            ctx.lineTo(c.cx + Math.cos(a) * c.d, c.cy + Math.sin(a) * c.d);
          }
          ctx.stroke();
        }
        ctx.globalAlpha = lineA;
        ctx.fillStyle = s.ink;
        ctx.beginPath();
        for (const g of gears) {
          if (g.w === 0) continue;
          const [x, y] = place(g), r = clamp(g.r * 0.07, 1.5, 5);
          ctx.moveTo(x + r, y);
          ctx.arc(x, y, r, 0, TAU);
        }
        ctx.fill();
      },
    };
  });
}
