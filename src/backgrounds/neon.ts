// Neon: glass tubes light end to end behind a bright point, breathe (never flicker) and fade. Layouts:
// a wall of small signs on their own clocks; nested frames lighting outward; rows of looping script.

import { stage, TAU, clamp } from './stage.js';
import { offscreen, softDot } from './paint.js';

/** Points of a curve x(t), y(t) for t in 0..1; f also gets the angle a = t * TAU. */
function curve(f: (t: number, a: number) => number[], n: number): number[] {
  const out = [];
  for (let i = 0; i <= n; i++) out.push(...f(i / n, i / n * TAU));
  return out;
}

/** The point at angle a, r from the origin. */
const polar = (a: number, r: number) => [Math.cos(a) * r, Math.sin(a) * r];

/** The small signs, in a unit box about the origin, y down. Each is one or more strokes. */
const SHAPES = [
  // heart
  () => [curve((_, a) => [Math.sin(a) ** 3 * 0.95,
    -(13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) / 17 - 0.1], 72)],
  // star
  () => [curve((t) => {
    const k = Math.round(t * 10) % 10, a = k / 10 * TAU - Math.PI / 2, r = k % 2 ? 0.42 : 1;
    return [Math.cos(a) * r, Math.sin(a) * r + 0.08];
  }, 10)],
  // crescent moon
  () => [[...curve((t) => polar((0.3 + 1.4 * t) * Math.PI, 1), 48),
    ...curve((t) => { const a = (1.5 - t) * Math.PI; return [0.6 + Math.cos(a) * 0.81, Math.sin(a) * 0.81]; }, 36)]],
  // lightning bolt
  () => [[0.25, -1, -0.45, 0.12, -0.02, 0.12, -0.25, 1, 0.5, -0.18, 0.06, -0.18, 0.4, -1, 0.25, -1]],
  // music note: head, stem, flag
  () => [curve((_, a) => [-0.35 + Math.cos(a) * 0.3, 0.65 + Math.sin(a) * 0.22], 30), [-0.05, 0.62, -0.05, -0.95],
    curve((t) => [-0.05 + t * 0.55, -0.95 + Math.sin(t * Math.PI * 0.9) * 0.25 + t * 0.55], 16)],
  // cocktail glass
  () => [[-0.85, -0.8, 0.85, -0.8, 0, 0.15, -0.85, -0.8], [0, 0.15, 0, 0.85], [-0.45, 0.88, 0.45, 0.88],
    curve((_, a) => [0.45 + Math.cos(a) * 0.18, -0.95 + Math.sin(a) * 0.18], 20)],
  // spiral
  () => [curve((t) => polar(t * 3.2 * TAU, 0.08 + t * 0.92), 120)],
  // cloud
  () => [curve((_, a) => {
    const bumps = 0.12 * Math.max(0, Math.sin(a * 5));
    return [Math.cos(a) * (0.95 + bumps), Math.sin(a) * (0.55 + bumps) - (Math.sin(a) < 0 ? 0.1 : 0)];
  }, 90)],
  // arrow, bent
  () => [curve((t) => [-0.95 + t * 1.75, 0.35 - Math.sin(t * Math.PI) * 0.5 + t * 0.1], 30),
    [0.45, 0.1, 0.82, 0.45, 0.35, 0.68]],
  // eye
  () => [curve((_, a) => [Math.cos(a), Math.sin(a) * 0.48 * Math.abs(Math.sin(a)) ** 0.2], 60),
    curve((_, a) => polar(a, 0.28), 24)],
];

/** Builds a tube from strokes, measuring it: cum[k][i] is the length along it to point i of stroke k. */
function tube(strokes: number[][]) {
  const lines = strokes.map((p) => new Float32Array(p));
  let len = 0;
  const cum = lines.map((p) => {
    const c = new Float32Array(p.length / 2);
    for (let i = 1; i < c.length; i++) {
      len += Math.hypot(p[i * 2] - p[i * 2 - 2], p[i * 2 + 1] - p[i * 2 - 1]);
      c[i] = len;
    }
    if (c.length) c[0] = c.length > 1 ? c[1] - Math.hypot(p[2] - p[0], p[3] - p[1]) : len;
    return c;
  });
  return { lines, cum, len };
}

export function start(host: HTMLElement, opts: import('./stage.js').StageOptions): () => void {
  return stage(host, opts, (s) => {
    const { rng, layout } = s;
    const nc = s.colors.length;
    const GAP = layout === 1 ? 0.9 : 1.8;   // s between the nest's or the rows' tubes
    type Sign = ReturnType<typeof sign>;
    let signs: Sign[] = [];
    let w = 2;
    const tip = [0, 0];
    const sparks = s.colors.map((c) => softDot(c, 32, [[0, 1], [0.25, 0.6], [1, 0]]));
    // Glow passes: width times the tube's, and alpha. Kept narrow: wide strokes cost on big hosts.
    const PASSES = s.dark ? [[3.4, 0.14], [1, 0.8], [0.4, 0.4]] : [[3, 0.16], [1, 0.82]];

    /** A sign of `kind`, placed by place(): phase 0 off, 1 lighting (u 0..1), 2 lit, 3 fading, 4 a new tube
     * fading in while off, 5 done (nest and rows wait for the rest); cv, once baked, holds the lit tube over box. */
    const sign = (kind: number) => ({ kind, c: rng.int(nc), phase: 0, wait: 0, u: 0, ph: rng.random() * TAU, x: 0, y: 0,
      co: 1, si: 0, tube: tube([]), cv: null as HTMLCanvasElement | null, box: [0, 0, 0, 0] });

    /** Adds the first `upto` of g's tube to c's path, on the host; leaves the far end in `tip`. */
    function trace(c: Pick<CanvasRenderingContext2D, 'moveTo' | 'lineTo'>, g: Sign, upto: number) {
      const to = (x: number, y: number, move = false) => {
        tip[0] = g.x + x * g.co - y * g.si; tip[1] = g.y + x * g.si + y * g.co;
        if (move) c.moveTo(tip[0], tip[1]); else c.lineTo(tip[0], tip[1]);
      };
      for (let k = 0; k < g.tube.lines.length; k++) {
        const p = g.tube.lines[k], q = g.tube.cum[k];
        if (q[0] > upto) return;
        to(p[0], p[1], true);
        for (let i = 1; i < q.length; i++) {
          if (q[i] <= upto) { to(p[i * 2], p[i * 2 + 1]); continue; }
          const f = (upto - q[i - 1]) / Math.max(1e-6, q[i] - q[i - 1]);
          to(p[i * 2 - 2] + (p[i * 2] - p[i * 2 - 2]) * f, p[i * 2 - 1] + (p[i * 2 + 1] - p[i * 2 - 1]) * f);
          return;
        }
      }
    }

    /** A sign's tube for its kind, in its own units. */
    function build(g: Sign) {
      if (layout === 0) return tube(SHAPES[g.kind]());
      if (layout === 1) {
        // A rounded frame k of the nest, in px about the host's centre, starting top middle.
        const k = g.kind, f = 0.14 + k * 0.155, hw = s.W / 2 * f + w * 6, hh = s.H / 2 * f + w * 6;
        const r = Math.min(hw, hh) * (k % 2 ? 0.2 : 0.5);
        const corners = [[hw - r, -hh + r], [hw - r, hh - r], [-hw + r, hh - r], [-hw + r, -hh + r]];
        return tube([[0, -hh, ...corners.flatMap(([cx, cy], q) => curve((t) => {
          const a = (q - 1) * Math.PI / 2 + t * Math.PI / 2;
          return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
        }, 16)), 0, -hh]]);
      }
      // A row of loops across the host: a trochoid, its loop size and count from the seed.
      const m = Math.min(s.W, s.H), r = clamp(m * 0.07, 22, 70), step = r * (1.5 + rng.random() * 0.7);
      const loops = Math.ceil((s.W + 4 * r) / step);
      return tube([curve((t) => {
        const a = t * loops * TAU;
        const x = -2 * r + t * loops * step - r * Math.sin(a) * 0.9;
        return [g.kind % 2 ? s.W - x : x, r * -Math.cos(a) * 0.9 + Math.sin(t * 5 + g.ph) * r * 0.25];
      }, loops * 28)]);
    }

    /** Puts signs on the host for its size, each keeping the state of the one it replaces. */
    function place(): void {
      const m = Math.min(s.W, s.H);
      w = clamp(m / 260, 1.8, 3.6);
      const out: Sign[] = [];
      const add = (kind: number, x: number, y: number, sc: number, rot: number) => {
        const g = signs[out.length] ?? sign(kind);
        if (layout !== 0) g.kind = kind;
        Object.assign(g, { x, y, co: Math.cos(rot) * sc, si: Math.sin(rot) * sc, cv: null });
        g.tube = build(g);
        out.push(g);
      };
      if (layout === 0) {
        const cell = clamp(m / 3.2, 120, 260);
        const nx = Math.max(2, Math.round(s.W / cell)), ny = Math.max(2, Math.round(s.H / cell));
        const gw = s.W / nx, gh = s.H / ny, sc = Math.min(gw, gh) * 0.3;
        const deck = rng.shuffle([...SHAPES.keys()]);
        for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
          add(deck[(j * nx + i) % deck.length], gw * (i + 0.5 + (rng.random() - 0.5) * 0.3),
            gh * (j + 0.5 + (rng.random() - 0.5) * 0.3), sc * (0.8 + rng.random() * 0.35), (rng.random() - 0.5) * 0.4);
        }
      } else if (layout === 1) {
        for (let k = 0; k < 6; k++) add(k, s.W / 2, s.H / 2, 1, 0);
      } else {
        const rows = clamp(Math.round(s.H / 300), 2, 3);
        for (let k = 0; k < rows; k++) add(k, 0, s.H * (k + 0.5) / rows, 1, 0);
      }
      signs = out;
    }

    /** Starts the cycle over for the nest or the rows, each tube a beat after the last. */
    function relight(): void {
      const c0 = rng.int(nc);
      signs.forEach((g, k) => Object.assign(g, { phase: 4, u: 0, cv: null, wait: 0.2 + k * GAP, c: (c0 + k) % nc,
        ph: rng.random() * TAU }));
      if (layout === 2) for (const g of signs) g.tube = build(g);
    }

    /** Strokes the current path as a lit tube. */
    function glow(c: CanvasRenderingContext2D, col: string, a: number) {
      for (let i = 0; i < PASSES.length; i++) {
        c.globalAlpha = PASSES[i][1] * a;
        c.strokeStyle = i === 2 ? '#fff' : col;
        c.lineWidth = w * PASSES[i][0];
        c.stroke();
      }
    }

    /** Paints a sign's lit tube once into its own canvas, to blit while it holds. */
    function bake(g: Sign): HTMLCanvasElement {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      const grow = (x: number, y: number) => {
        x0 = Math.min(x0, x); x1 = Math.max(x1, x);
        y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      };
      trace({ moveTo: grow, lineTo: grow }, g, Infinity);
      const m = w * 2 + 2, d = s.dpr;
      g.box = [x0 - m, y0 - m, x1 - x0 + 2 * m, y1 - y0 + 2 * m];
      const [cv, c] = offscreen(Math.ceil(g.box[2] * d), Math.ceil(g.box[3] * d));
      g.cv = cv;
      if (!c) return cv;
      c.setTransform(d, 0, 0, d, -g.box[0] * d, -g.box[1] * d);
      c.lineJoin = 'round'; c.lineCap = 'round';
      c.beginPath();
      trace(c, g, Infinity);
      glow(c, s.colors[g.c], 1);
      return cv;
    }

    /** Runs a sign's clock on. @param k its place */
    function tick(g: Sign, dt: number, k: number): void {
      g.wait -= dt;
      if (g.phase === 1) {
        // Light along the tube at a steady pace, whatever its length.
        g.u = Math.min(1, g.u + dt / [2.4, 2.8, 7][layout]);
        if (g.u >= 1) { g.phase = 2; g.wait = layout === 0 ? 5 + rng.random() * 4 : 4 + (signs.length - k) * GAP; }
      } else if (g.wait > 0) return;
      else if (g.phase === 2) { g.phase = 3; g.wait = 1.6; }
      else if (g.phase === 3 && layout !== 0) g.phase = 5;
      else if (g.phase === 3) {
        const kind = (g.kind + 1 + rng.int(SHAPES.length - 1)) % SHAPES.length;
        Object.assign(g, { phase: 4, wait: 1.2, kind, c: rng.int(nc), cv: null });
        g.tube = build(g);
      } else if (g.phase === 4 || g.phase === 0) { g.phase = 1; g.u = 0; }
    }

    return {
      lay() {
        const first = !signs.length;
        place();
        if (!first) return;
        if (layout === 0) {
          // Each sign somewhere in its cycle: some lit, some lighting, a few dark.
          for (const g of signs) {
            const r = rng.random();
            Object.assign(g, r < 0.55 ? { phase: 2, u: 1, wait: rng.random() * 6 }
              : r < 0.85 ? { phase: 1, u: rng.random() } : { phase: 0, wait: rng.random() * 2 });
          }
        } else {
          relight();
          // Warm up so the first tubes are lit and the next mid-way.
          for (let i = 0; i < (layout === 1 ? 70 : 60); i++) signs.forEach((g, k) => tick(g, 0.1, k));
        }
      },
      step(dt) {
        signs.forEach((g, k) => tick(g, dt, k));
        if (layout !== 0 && signs.every((g) => g.phase === 5)) relight();
      },
      draw() {
        const { ctx } = s;
        // Bevel joins: the curves are fine enough to hide them, and round joins cost on big hosts.
        ctx.lineJoin = 'bevel'; ctx.lineCap = 'round';
        for (const g of signs) {
          const glass = g.phase === 4 ? clamp(1 - g.wait / 1.2, 0, 1) : g.phase === 5 ? 0 : 1;
          const off = g.phase === 3 ? Math.max(0, g.wait) / 1.6 : 1;
          // The glass, faint, unless the lit tube hides it.
          if (g.phase !== 2) {
            ctx.beginPath();
            trace(ctx, g, Infinity);
            ctx.globalAlpha = (s.dark ? 0.1 : 0.14) * (g.phase === 3 && layout !== 0 ? off : glass);
            ctx.strokeStyle = s.ink; ctx.lineWidth = w * 1.4; ctx.stroke();
          }
          if (g.phase < 1 || g.phase > 3) continue;
          if (g.phase === 1 || layout === 1) { ctx.beginPath(); trace(ctx, g, g.tube.len * (g.phase === 1 ? g.u : 1)); }
          const breath = g.phase === 1 ? 1 : 0.9 + 0.1 * Math.sin(s.t * TAU / 4.5 + g.ph);
          if (g.phase !== 1 && layout !== 1) {
            // A held tube is blitted from its bake: stroking long glows each frame costs.
            const cv = g.cv ?? bake(g);
            ctx.globalAlpha = breath * off;
            ctx.drawImage(cv, g.box[0], g.box[1], g.box[2], g.box[3]);
          } else glow(ctx, s.colors[g.c], breath * off);
          if (g.phase === 1) {
            // The bright point at the tube's lit end.
            const d = w * 7;
            ctx.globalAlpha = s.dark ? 0.7 : 0.8;
            ctx.drawImage(sparks[g.c], tip[0] - d, tip[1] - d, d * 2, d * 2);
          }
        }
      },
    };
  });
}
