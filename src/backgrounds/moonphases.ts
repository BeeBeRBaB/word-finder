// Moon phases: moons lit to their phase over faint earthshine. Layouts: a ring orbiting a small
// Earth, each in its phase from there; a calendar, a moon a day; a time-lapse arc over a horizon.

import { stage, TAU, clamp, mix, byArea } from './stage.js';
import { rgbOf, offscreen, radial, disc, type RGB } from './paint.js';

/** Phase steps a moon is drawn at: each moon is repainted only when it moves on one. */
const Q = 120;

export function start(host: HTMLElement, opts: import('./stage.js').StageOptions): () => void {
  return stage(host, opts, (s) => {
    const { rng, ctx, layout: L } = s;
    const cols = s.colors.map(rgbOf), nc = cols.length, c0 = rng.int(nc);
    // The seas and craters, the same on every moon, as the real one always shows one face.
    const face = Array.from({ length: 9 }, (_, i) => {
      const a = rng.random() * TAU, d = Math.sqrt(rng.random()) * (i < 4 ? 0.45 : 0.75);
      const r = i < 4 ? 0.22 + rng.random() * 0.14 : 0.06 + rng.random() * 0.07;
      return { x: Math.cos(a) * d, y: Math.sin(a) * d, r, sea: i < 4 };
    });
    let sprites: HTMLCanvasElement[] = [];
    let spriteR = 0;
    const halo = radial(64, [[0, 'rgba(255,255,255,.8)'], [0.4, 'rgba(255,255,255,.3)'], [1, 'rgba(255,255,255,0)']]);
    const sd = rng.random() < 0.5 ? -1 : 1; // the side the Sun is on
    let cx = 0, cy = 0, rx = 100, ry = 100, mr = 20, n = 8, cell = 60, gx = 0, gy = 0, ncol = 7, nrow = 4;
    /** The time-lapse arc as [x, y] points; stars as [x, y, r, rate, phase], x and y 0..1. */
    let arc: number[][] = [], stars: number[][] = [];
    /** Each place's moon as drawn, kept until its phase moves on a step or its colour changes. */
    const newCache = () => ({ cv: offscreen(Math.ceil((spriteR / s.dpr + 2) * 2 * s.dpr))[0], q: -1, k: -1 });
    let caches: ReturnType<typeof newCache>[] = [];

    /** The moon's face, radius r device px: a pale disc with darker seas and rimmed craters, darker
     * toward the limb. */
    function moonFace(c: RGB, r: number): HTMLCanvasElement {
      const [cv, g] = offscreen(r * 2);
      if (!g) return cv;
      /** The colour taken |u| toward white (u > 0) or dark. */
      const tone = (u: number) => `rgb(${c.map((v) => Math.round(mix(v, u > 0 ? 255 : 30, Math.abs(u)))).join(',')})`;
      g.fillStyle = tone(0.35);
      disc(g, r, r, r);
      g.save();
      g.clip();
      for (const f of face) {
        const x = r + f.x * r, y = r + f.y * r, rr = f.r * r;
        g.globalAlpha = f.sea ? 0.75 : 0.8;
        g.fillStyle = tone(f.sea ? -0.15 : -0.1);
        if (f.sea) {
          g.beginPath(); g.ellipse(x, y, rr, rr * 0.8, f.x * 2, 0, TAU); g.fill();
          continue;
        }
        disc(g, x, y, rr);
        g.strokeStyle = tone(0.6);
        g.lineWidth = Math.max(1, rr * 0.25);
        g.beginPath(); g.arc(x, y, rr, Math.PI * 0.9, Math.PI * 1.9); g.stroke();
      }
      g.restore();
      // Limb darkening.
      const grad = g.createRadialGradient(r, r, r * 0.55, r, r, r);
      grad.addColorStop(0, 'rgba(0,0,0,1)');
      grad.addColorStop(1, 'rgba(0,0,0,.72)');
      g.globalCompositeOperation = 'destination-in';
      g.fillStyle = grad;
      g.fillRect(0, 0, r * 2, r * 2);
      return cv;
    }

    /** Paints a moon of phase step q (of Q) in colour k into a cache. */
    function paintMoon(c: typeof caches[number], q: number, k: number) {
      const g = c.cv.getContext('2d');
      if (!g) return;
      const r = spriteR / s.dpr, o = r + 2, sp = sprites[k], p = q / Q;
      c.q = q; c.k = k;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, c.cv.width, c.cv.height);
      g.setTransform(s.dpr, 0, 0, s.dpr, 0, 0);
      // Earthshine: the whole face, faint, and its rim.
      g.globalAlpha = s.dark ? 0.13 : 0.14;
      g.drawImage(sp, o - r, o - r, r * 2, r * 2);
      g.globalAlpha = s.dark ? 0.22 : 0.26;
      g.strokeStyle = s.colors[k];
      g.lineWidth = 1;
      g.beginPath(); g.arc(o, o, r, 0, TAU); g.stroke();
      if (q === 0) return;
      // The lit part: a half disc on the sunward limb, closed by the terminator's half ellipse; per
      // quarter of the cycle, the limb's start and end angles, then the terminator's.
      const quarter = Math.min(3, Math.floor(p * 4)), T4 = TAU / 4, T34 = TAU * 0.75;
      const [a0, a1, e0, e1] = [[-T4, T4, T4, -T4], [-T4, T4, T4, T34], [T4, T34, -T4, T4],
        [T4, T34, T34, T4]][quarter];
      g.save();
      g.beginPath();
      g.arc(o, o, r, a0, a1);
      g.ellipse(o, o, r * Math.abs(Math.cos(p * TAU)), r, 0, e0, e1, quarter % 3 === 0);
      g.clip();
      g.globalAlpha = s.dark ? 0.6 : 0.62;
      g.drawImage(sp, o - r, o - r, r * 2, r * 2);
      g.restore();
    }

    /** Moon number `slot` at x, y, phase p (0 new, 0.5 full), in colour k, drawn from its cache.
     * @param fade 0..1 */
    function moon(slot: number, x: number, y: number, p: number, k: number, fade: number) {
      p = ((p % 1) + 1) % 1;
      const q = Math.round(p * Q) % Q, lit = 0.5 - 0.5 * Math.cos(p * TAU);
      const c = caches[slot] ??= newCache();
      if (c.q !== q || c.k !== k) paintMoon(c, q, k);
      if (s.dark && L !== 1 && lit > 0.3) {
        ctx.globalAlpha = 0.1 * fade * (lit - 0.3) / 0.7;
        ctx.drawImage(halo, x - mr * 2.4, y - mr * 2.4, mr * 4.8, mr * 4.8);
      }
      ctx.globalAlpha = fade;
      const h = c.cv.width / s.dpr / 2;
      ctx.drawImage(c.cv, x - h, y - h, h * 2, h * 2);
    }

    /** Layout 0: the orbit, Earth with its day side toward the Sun, faint rays, the moons. */
    function drawRing() {
      ctx.strokeStyle = s.ink;
      ctx.lineWidth = 1;
      ctx.globalAlpha = s.dark ? 0.16 : 0.2;
      ctx.setLineDash([3, 6]);
      ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, TAU); ctx.stroke();
      ctx.setLineDash([]);
      // Sunlight arriving from one side.
      ctx.globalAlpha = s.dark ? 0.1 : 0.14;
      ctx.beginPath();
      const x0 = sd < 0 ? 0 : s.W, x1 = sd < 0 ? s.W * 0.12 : s.W * 0.88;
      for (let i = -3; i <= 3; i++) {
        const y = cy + (i / 3.5) * Math.min(ry * 0.9, s.H * 0.4);
        ctx.moveTo(x0, y); ctx.lineTo(x1, y);
        ctx.moveTo(x1, y); ctx.lineTo(x1 + sd * 6, y - 4); ctx.moveTo(x1, y); ctx.lineTo(x1 + sd * 6, y + 4);
      }
      ctx.stroke();
      // Earth: day side toward the Sun.
      ctx.fillStyle = s.colors[(c0 + 1) % nc];
      ctx.globalAlpha = s.dark ? 0.16 : 0.18;
      disc(ctx, cx, cy, mr * 1.25);
      ctx.globalAlpha = s.dark ? 0.45 : 0.5;
      ctx.beginPath();
      ctx.arc(cx, cy, mr * 1.25, sd < 0 ? TAU / 4 : -TAU / 4, sd < 0 ? TAU * 0.75 : TAU / 4);
      ctx.fill();
      // The moons round the orbit, slowly; new where the Sun is behind them, full opposite.
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU + s.t * TAU / 120;
        moon(i, cx + Math.cos(a) * rx, cy + Math.sin(a) * ry, (a - (sd < 0 ? Math.PI : 0)) / TAU, (c0 + i) % nc, 1);
      }
    }

    /** Layout 1: a calendar of moons, a day a cell, the month rolling on a day each two seconds. */
    function drawGrid() {
      ctx.strokeStyle = s.ink;
      ctx.lineWidth = 1;
      ctx.globalAlpha = s.dark ? 0.1 : 0.13;
      ctx.beginPath();
      for (let i = 0; i <= ncol; i++) { ctx.moveTo(gx + i * cell, gy); ctx.lineTo(gx + i * cell, gy + nrow * cell); }
      for (let j = 0; j <= nrow; j++) { ctx.moveTo(gx, gy + j * cell); ctx.lineTo(gx + ncol * cell, gy + j * cell); }
      ctx.stroke();
      for (let d = 0; d < nrow * ncol; d++) {
        const i = d % ncol, j = Math.floor(d / ncol);
        moon(d, gx + (i + 0.5) * cell, gy + (j + 0.5) * cell, (d + s.t / 2) / 29.53, (c0 + j) % nc, 0.85);
      }
    }

    /** Layout 2: a horizon, and moons stepping along the arc over it, new at the ends, full at the peak. */
    function drawArc() {
      ctx.fillStyle = s.colors[(c0 + 2) % nc];
      ctx.globalAlpha = s.dark ? 0.13 : 0.16;
      ctx.beginPath();
      ctx.moveTo(0, s.H);
      for (let x = 0; x <= s.W + 20; x += 20) {
        const u = x / s.W;
        ctx.lineTo(x, s.H * 0.88 - s.H * 0.03 * (Math.sin(u * 7.1 + 1) + 0.6 * Math.sin(u * 17.3)));
      }
      ctx.lineTo(s.W, s.H);
      ctx.closePath();
      ctx.fill();
      // Each moon moves to the next place in eight seconds.
      const shift = (s.t / 8) % 1;
      for (let i = -1; i < n; i++) {
        const u = (i + shift + 0.5) / n;
        if (u < 0 || u > 1) continue;
        const q = u * (arc.length - 1), k = Math.floor(q), f = q - k;
        const [ax, ay] = arc[Math.min(k, arc.length - 1)], [bx, by] = arc[Math.min(k + 1, arc.length - 1)];
        const fade = clamp(Math.min(u, 1 - u) * n * 0.8, 0, 1);
        moon(i + 1, mix(ax, bx, f), mix(ay, by, f), u, (c0 + ((i + n) % 3)) % nc, fade);
      }
    }

    return {
      lay() {
        const m = Math.min(s.W, s.H);
        if (L === 0) {
          cx = s.W / 2; cy = s.H / 2;
          rx = s.W * 0.4; ry = s.H * 0.38;
          const per = Math.PI * Math.sqrt((rx * rx + ry * ry) / 2) * 2;
          n = clamp(Math.round(per / clamp(m * 0.2, 70, 170)), 8, 16);
          mr = clamp(Math.min(per / n * 0.23, m * 0.062), 12, 54);
        } else if (L === 1) {
          cell = Math.max(clamp(m * 0.16, 52, 130), Math.sqrt(s.W * s.H / 72));
          ncol = Math.max(3, Math.floor(s.W / cell)); nrow = Math.max(3, Math.floor(s.H / cell));
          cell = Math.min(s.W / ncol, s.H / nrow);
          gx = (s.W - ncol * cell) / 2; gy = (s.H - nrow * cell) / 2;
          mr = cell * 0.33;
        } else {
          mr = clamp(m * 0.045, 12, 46);
          // A tall arch from low on one side to low on the other, its peak near the top, then re-spaced
          // evenly along its length (acc), so the moons keep an even gap over the top.
          const N = 200, raw = [], acc = [0];
          for (let i = 0; i <= N; i++) {
            raw.push([mix(-mr * 2, s.W + mr * 2, i / N), s.H * 0.86 - Math.sin(Math.PI * (i / N)) * s.H * 0.68]);
            if (i) acc.push(acc[i - 1] + Math.hypot(raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1]));
          }
          arc = [];
          for (let i = 0, k = 0; i <= N; i++) {
            const want = (i / N) * acc[N];
            while (k < N - 1 && acc[k + 1] < want) k++;
            const f = clamp((want - acc[k]) / (acc[k + 1] - acc[k] || 1), 0, 1);
            arc.push([mix(raw[k][0], raw[k + 1][0], f), mix(raw[k][1], raw[k + 1][1], f)]);
          }
          n = clamp(Math.round(acc[N] / (mr * 3.2)), 7, 24);
        }
        // Sprites of the moon's face in each colour, at device pixels for radius mr.
        if (Math.ceil(mr * s.dpr) !== spriteR) {
          spriteR = Math.ceil(mr * s.dpr);
          caches = [];
          sprites = cols.map((c) => moonFace(c, spriteR));
        }
        const ns = byArea(s, 9000, 30, 170);
        if (stars.length !== ns) {
          stars = Array.from({ length: ns }, () => [rng.random(), rng.random(), 0.6 + rng.random() * 0.9,
            0.08 + rng.random() * 0.1, rng.random() * TAU]);
        }
      },
      step() {},
      draw() {
        ctx.fillStyle = s.ink;
        for (const [x, y, r, f, p] of L === 1 ? [] : stars) {
          if (L === 2 && y * s.H > s.H * 0.86) continue;
          ctx.globalAlpha = (s.dark ? 0.2 : 0.22) + 0.16 * Math.sin(s.t * f * TAU + p);
          ctx.fillRect(x * s.W, y * s.H, r * 1.6, r * 1.6);
        }
        if (L === 0) drawRing();
        else if (L === 1) drawGrid();
        else drawArc();
      },
    };
  });
}
