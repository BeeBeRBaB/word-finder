// Clocks: faces whose hands each run at their own, never fast, rate. Layouts: a wall of clocks of many
// sizes; one huge chronograph dial with subdials; a grid whose hands turn together into patterns.

import { stage, TAU, clamp, mix, smoothstep } from './stage.js';
import { disc } from './paint.js';
import { makeRng } from '../rng.js';

/** A clock: centre and radius; it shows t0 + rate·t clock seconds; colour c, hand colour h;
 * numerals or ticks; a ticking second hand steps once a second. */
const clock = (x: number, y: number, r: number, rate: number, t0: number, c: number, h: number,
  num = false, tick = false) => ({ x, y, r, rate, t0, c, h, num, tick });
type Clock = ReturnType<typeof clock>;

export function start(host: HTMLElement, opts: import('./stage.js').StageOptions): () => void {
  return stage(host, opts, (s) => {
    const { layout, ctx } = s;
    const nc = s.colors.length, SEED = s.seed * 7919 + 3;
    let clocks: Clock[] = [];
    /** The chronograph's subdials, as clocks with a single hand. */
    let subs: Clock[] = [];
    let cols = 0, rows = 0, cell = 0, gx = 0, gy = 0;

    /** Packs clocks over the screen, big ones first. */
    function wall(): void {
      // The same clocks for the same size: a fresh rng from the seed each lay.
      const rng = makeRng(SEED), m = Math.min(s.W, s.H);
      const big = clamp(m * 0.2, 56, 190), gap = clamp(m * 0.025, 6, 18);
      const rates = [1, 1, 1, 6, 10, 30, 60, 120, -20, -60];
      clocks = [];
      for (let i = 0; i < 1500 && clocks.length < 40; i++) {
        const r = big * (1 - 0.68 * Math.min(1, i / 900));
        const x = -r * 0.3 + rng.random() * (s.W + r * 0.6), y = -r * 0.3 + rng.random() * (s.H + r * 0.6);
        if (clocks.some((c) => Math.hypot(c.x - x, c.y - y) < c.r + r + gap)) continue;
        clocks.push(clock(x, y, r, rates[rng.int(rates.length)], rng.random() * 43200, rng.int(nc), rng.int(nc),
          r > 70 && rng.random() < 0.5, rng.random() < 0.5));
      }
    }

    /** One huge chronograph dial and its subdials. */
    function chrono(): void {
      const rng = makeRng(SEED), R = Math.max(s.W, s.H) * 0.5, cx = s.W / 2, cy = s.H / 2;
      clocks = [clock(cx, cy, R, 1, rng.random() * 43200, 0, 1 % nc)];
      // Subdials left, right and below, kept on screen, their hands turning once in 1, 5 and 30
      // minutes. A subdial hand turns once per 3600 of its clock seconds.
      const d = Math.min(R * 0.45, s.W * 0.3, s.H * 0.3), sr = Math.min(R * 0.19, d * 0.62);
      subs = [[-d, 0, 60], [d, 0, 300], [0, d, 1800]].map(([dx, dy, turn], i) =>
        clock(cx + dx, cy + dy, sr, 3600 / turn, rng.random() * 3600, (i + 2) % nc, (i + 1) % nc));
    }

    /** The grid for the pattern variant. */
    function grid(): void {
      cell = clamp(Math.min(s.W, s.H) * 0.16, 56, 112);
      cols = Math.ceil(s.W / cell) + 1; rows = Math.ceil(s.H / cell) + 1;
      gx = (s.W - (cols - 1) * cell) / 2; gy = (s.H - (rows - 1) * cell) / 2;
    }

    /** Strokes n ticks at even bearings round (x, y), from r·f0 to r·f1(k), leaving out those `skip` picks. */
    function ticks(x: number, y: number, r: number, n: number, f0: number, f1: (k: number) => number,
      skip?: (k: number) => boolean) {
      ctx.beginPath();
      for (let k = 0; k < n; k++) {
        if (skip?.(k)) continue;
        const a = k * TAU / n;
        ctx.moveTo(x + Math.cos(a) * r * f0, y + Math.sin(a) * r * f0);
        ctx.lineTo(x + Math.cos(a) * r * f1(k), y + Math.sin(a) * r * f1(k));
      }
      ctx.stroke();
    }

    /** A face: rim, hour marks (numerals on some) and minute ticks. */
    function face(c: Clock, A: number): void {
      const { x, y, r } = c;
      ctx.fillStyle = ctx.strokeStyle = s.colors[c.c];
      ctx.globalAlpha = A * 0.12;
      disc(ctx, x, y, r);
      ctx.globalAlpha = A * 0.6;
      ctx.lineWidth = clamp(r * 0.035, 1.5, 4);
      ctx.stroke();
      ctx.lineWidth = clamp(r * 0.03, 1.5, 4);
      ticks(x, y, r, 12, 0.86, (k) => 0.86 - (k % 3 ? 0.1 : 0.16), (k) => c.num && k % 3 === 0);
      if (r > 50) {
        ctx.lineWidth = 1;
        ctx.globalAlpha = A * 0.4;
        ticks(x, y, r, 60, 0.86, () => 0.81, (k) => k % 5 === 0);
      }
      if (c.num) {
        ctx.globalAlpha = A * 0.7;
        ctx.font = `600 ${Math.round(r * 0.2)}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        [12, 3, 6, 9].forEach((n, a) => {
          const ang = a * Math.PI / 2 - Math.PI / 2;
          ctx.fillText(String(n), x + Math.cos(ang) * r * 0.66, y + Math.sin(ang) * r * 0.66);
        });
      }
    }

    /** A hand from the centre at bearing a (0 = twelve o'clock), with a short tail. */
    function hand(x: number, y: number, a: number, len: number, tail: number): void {
      const dx = Math.sin(a), dy = -Math.cos(a);
      ctx.moveTo(x - dx * tail, y - dy * tail);
      ctx.lineTo(x + dx * len, y + dy * len);
    }

    /** Strokes one hand `w` wide. */
    function stroke(w: number, x: number, y: number, a: number, len: number, tail: number): void {
      ctx.lineWidth = w;
      ctx.beginPath();
      hand(x, y, a, len, tail);
      ctx.stroke();
    }

    /** Hands of a clock showing `t` clock seconds. */
    function hands(c: Clock, A: number): void {
      const t = c.t0 + c.rate * s.t, { x, y, r } = c;
      ctx.strokeStyle = s.colors[c.h];
      ctx.lineCap = 'round';
      ctx.globalAlpha = A * 0.65;
      stroke(clamp(r * 0.065, 2.5, 9), x, y, t / 43200 * TAU, r * 0.5, r * 0.08);
      stroke(clamp(r * 0.04, 2, 6), x, y, t / 3600 * TAU, r * 0.76, r * 0.1);
      // A second hand only while it is slow: 6 s a turn or more.
      if (Math.abs(c.rate) <= 10) {
        const sec = c.tick && c.rate === 1 ? Math.floor(t) : t;
        ctx.strokeStyle = s.colors[(c.h + 1) % nc];
        stroke(clamp(r * 0.015, 1.2, 2.5), x, y, sec / 60 * TAU, r * 0.82, r * 0.2);
      }
      ctx.fillStyle = s.colors[c.h];
      ctx.globalAlpha = A * 0.85;
      disc(ctx, x, y, clamp(r * 0.06, 2.5, 8));
    }

    /** The chronograph: tachymeter scale, baton indices, subdials and big hands. */
    function drawChrono(A: number): void {
      const c = clocks[0], { x, y, r } = c;
      ctx.strokeStyle = s.colors[c.c];
      ctx.globalAlpha = A * 0.45;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, r * 0.97, 0, TAU);
      ctx.moveTo(x + r * 0.88, y);
      ctx.arc(x, y, r * 0.88, 0, TAU);
      ctx.stroke();
      // Fine scale between the outer rings, every 1/240 of a turn.
      ctx.lineWidth = 1;
      ctx.globalAlpha = A * 0.35;
      ticks(x, y, r, 240, 0.97, (k) => 0.97 - (k % 4 ? 0.02 : 0.045));
      // Baton hour indices.
      ctx.globalAlpha = A * 0.55;
      ctx.lineWidth = clamp(r * 0.018, 4, 14);
      ctx.lineCap = 'round';
      ticks(x, y, r, 12, 0.82, (k) => k % 3 ? 0.74 : 0.7);
      for (const sd of subs) {
        face(sd, A);
        ctx.strokeStyle = s.colors[sd.h];
        ctx.globalAlpha = A * 0.75;
        stroke(clamp(sd.r * 0.04, 1.5, 4), sd.x, sd.y, (sd.t0 + sd.rate * s.t) / 3600 * TAU, sd.r * 0.8, sd.r * 0.15);
        ctx.fillStyle = s.colors[sd.h];
        disc(ctx, sd.x, sd.y, clamp(sd.r * 0.06, 2, 6));
      }
      // Hour and minute hands at 20x, and a chronograph seconds hand once round a minute.
      const t = c.t0 + 20 * s.t;
      ctx.strokeStyle = s.colors[c.h];
      ctx.globalAlpha = A * 0.42;
      stroke(clamp(r * 0.025, 5, 18), x, y, t / 43200 * TAU, r * 0.5, r * 0.06);
      stroke(clamp(r * 0.016, 4, 12), x, y, t / 3600 * TAU, r * 0.78, r * 0.06);
      ctx.strokeStyle = s.colors[(c.h + 1) % nc];
      ctx.globalAlpha = A * 0.55;
      stroke(2, x, y, s.t / 60 * TAU + c.t0, r * 0.92, r * 0.15);
      ctx.fillStyle = s.colors[c.h];
      ctx.globalAlpha = A * 0.7;
      disc(ctx, x, y, clamp(r * 0.025, 5, 16));
    }

    /** Hand bearings for pattern k at cell (i, j), time t. */
    function pattern(k: number, i: number, j: number, t: number): number[] {
      // Parallel lines, the whole field turning slowly.
      if (k === 0) return [t * 0.12, t * 0.12 + Math.PI];
      // A wave travelling across: hands open and close like wings.
      const p = Math.sin(i * 0.55 - j * 0.3 - t * 0.6) * 1.1;
      if (k === 1) return [Math.PI / 2 + p, -Math.PI / 2 - p];
      // Rings: hands tangent to circles round the middle, turning with them.
      const a = Math.atan2(j - (rows - 1) / 2, i - (cols - 1) / 2) + t * 0.08;
      if (k === 2) return [a, a + Math.PI];
      // Diamonds: hands make a lattice of Vs that shifts with a slow phase.
      const d = (i + j) % 2 ? 1 : -1, q = Math.sin(t * 0.25) * 0.4;
      return [Math.PI * 0.25 * d + q, Math.PI * (1 - 0.25 * d) - q];
    }

    /** The pattern grid: every clock's hands take the current pattern, changes sweeping across. */
    function drawGrid(A: number): void {
      const hold = 9, move = 5, n = Math.floor(s.t / (hold + move)), into = s.t - n * (hold + move);
      const k0 = (n + s.seed) % 4, k1 = (n + 1 + s.seed) % 4, r = cell * 0.44;
      ctx.strokeStyle = s.colors[0];
      ctx.globalAlpha = A * 0.4;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++) {
          ctx.moveTo(gx + i * cell + r, gy + j * cell);
          ctx.arc(gx + i * cell, gy + j * cell, r, 0, TAU);
        }
      }
      ctx.stroke();
      ctx.strokeStyle = s.colors[1 % nc];
      ctx.globalAlpha = A * 0.6;
      ctx.lineWidth = clamp(cell * 0.055, 3, 6);
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++) {
          let a = pattern(k0, i, j, s.t);
          if (into > hold) {
            // Each hand turns forward to its next bearing, the sweep crossing the grid diagonally.
            const lag = (i + j) / (cols + rows) * 0.5, b = pattern(k1, i, j, s.t);
            const e = smoothstep(clamp(((into - hold) / move - lag) / 0.5, 0, 1));
            a = a.map((v, h) => mix(v, v + ((b[h] - v) % TAU + TAU) % TAU, e));
          }
          for (const bearing of a) hand(gx + i * cell, gy + j * cell, bearing, r * 0.82, 0);
        }
      }
      ctx.stroke();
    }

    return {
      lay() {
        if (layout === 0) wall();
        else if (layout === 1) chrono();
        else grid();
      },
      step() {},
      draw() {
        const A = s.dark ? 1 : 1.05;
        if (layout === 0) {
          for (const c of clocks) {
            face(c, A);
            hands(c, A);
          }
        } else if (layout === 1) drawChrono(A);
        else drawGrid(A);
      },
    };
  });
}
