// Drips: paint runs down in slowing drips with glossy beads, pooling at the floor. Layouts: bands
// poured along the top; stripes brushed across, dripping below; splats dripping from their edges.

import { stage, TAU, clamp, mix, byArea, smoothstep } from './stage.js';

const DRY = 6;     // s from a drip stopping to its shine gone
const FADE = 3;    // s old paint takes to fade
const N = 24;      // points along a band or stripe's edge

export function start(host: HTMLElement, opts: import('./stage.js').StageOptions): () => void {
  return stage(host, opts, (s) => {
    const { rng, layout } = s;
    const FILL = s.dark ? 0.42 : 0.46, SHINE = s.dark ? 0.32 : 0.55;
    const nc = s.colors.length;
    let srcs: Source[] = [];
    let m = 400, dw = 8, sp = 60, lastW = 0, lastH = 0, ci = rng.int(nc);

    /** A drip leaving its paint at x, y0 from time at: len how far it has run, v its speed (slowing with
     * time constant tau), stop when it stopped (-1 running), r its bead, pool its puddle's spread (0 none). */
    function drip(x: number, y0: number, at: number) {
      const long = rng.random() < (layout === 0 ? 0.3 : 0.16), w = dw * (0.55 + rng.random() * 0.9);
      return { x, y0, w, len: 0, v: sp * (0.6 + rng.random() * 0.8) * (long ? 1.3 : 1),
        tau: long ? 9 + rng.random() * 6 : 0.8 + rng.random() * 2.6, at, stop: -1, r: w * 0.5, pool: 0 };
    }
    type Drip = ReturnType<typeof drip>;
    type Source = ReturnType<typeof source>;
    /** Drips along a source's edge from a to end, spaced a little irregularly, each starting at at(x). */
    function along(src: Source, a: number, end: number, skip: number, edgeY: typeof bandY, at: (x: number) => number) {
      for (let x = a + rng.random() * dw * 3; x < end; x += dw * (1.6 + rng.random() * 5)) {
        if (rng.random() < skip) continue;
        src.drips.push(drip(x, edgeY(src, x) - dw * 0.3, at(x)));
      }
    }
    /** A band (layout 0: x0..x1 hanging from the top, h deep), a stripe (layout 1: centred on y, h thick,
     * brushed in direction dir) or a splat (layout 2: at cx, cy, about R across) in slot k. */
    function source(k: number, t0: number) {
      ci = (ci + 1 + rng.int(Math.max(1, nc - 1))) % nc;
      // edge: a band or stripe's wavy edge offsets, or a splat's outline radii; blobs its spatters;
      // from t0, pour s to lay down; end when it began to fade (-1 not).
      const src = { x0: 0, x1: s.W, y: 0, h: 0, dir: 1, cx: 0, cy: 0, R: 0, edge: [] as number[], blobs: [] as number[],
        c: ci, t0, pour: 1.2, end: -1, drips: [] as Drip[], k };
      for (let i = 0; i <= N; i++) src.edge.push((rng.random() - 0.5) * 0.5);
      if (layout === 0) {
        const w = s.W / slots();
        src.x0 = Math.max(0, w * k - w * (0.15 + rng.random() * 0.2));
        src.x1 = Math.min(s.W, w * (k + 1) + w * (0.15 + rng.random() * 0.2));
        src.h = clamp(s.H * 0.07, 24, 70) * (0.7 + rng.random() * 0.6);
        along(src, src.x0, src.x1 - dw, 0.25, bandY, () => t0 + src.pour + rng.random() * 2.5);
      } else if (layout === 1) {
        const gap = s.H / slots();
        src.y = gap * (k + 0.5) + (rng.random() - 0.5) * gap * 0.35 - gap * 0.15;
        src.h = clamp(m * 0.05, 16, 46) * (0.7 + rng.random() * 0.5);
        src.dir = rng.random() < 0.5 ? 1 : -1;
        src.pour = s.W / clamp(s.W * 0.25, 140, 420);
        // Drips start once the brush has passed.
        along(src, 0, s.W, 0.3, stripeY,
          (x) => t0 + (src.dir > 0 ? x / s.W : 1 - x / s.W) * src.pour + 0.4 + rng.random() * 2);
      } else {
        src.R = clamp(m * 0.05, 18, 60) * (0.6 + rng.random() * 0.9);
        let best = -1;
        for (let t = 0; t < 12; t++) {
          const x = mix(src.R, s.W - src.R, rng.random()), y = mix(src.R, s.H * 0.8, rng.random());
          let far = s.W + s.H;
          for (const o of srcs) if (o.end < 0) far = Math.min(far, Math.hypot(o.cx - x, o.cy - y) - o.R);
          if (far > best) { best = far; src.cx = x; src.cy = y; }
        }
        src.pour = 0.8;
        src.edge = [];
        for (let i = 9 + rng.int(6); i > 0; i--) src.edge.push(0.72 + rng.random() * 0.45);
        for (let i = 3 + rng.int(5); i > 0; i--) {
          const a = rng.random() * TAU, d = src.R * (1.25 + rng.random() * 0.7);
          src.blobs.push(src.cx + Math.cos(a) * d, src.cy + Math.sin(a) * d, src.R * (0.07 + rng.random() * 0.13));
        }
        for (let i = 1 + rng.int(4); i > 0; i--) {
          const a = Math.PI * (0.15 + rng.random() * 0.7), rr = splatR(src, a) * 0.85;
          src.drips.push(drip(src.cx + Math.cos(a) * rr, src.cy + Math.sin(a) * rr, t0 + 0.5 + rng.random() * 1.5));
        }
      }
      return src;
    }
    /** How many bands, stripes or splats this size takes. */
    function slots(): number {
      return layout === 0 ? clamp(Math.round(s.W / 340), 2, 6) : layout === 1 ? clamp(Math.round(s.H / 210), 2, 5)
        : byArea(s, 140000, 4, 12);
    }
    /** A smooth wobble through the edge offsets, u 0..1. */
    function wob(e: number[], u: number) {
      const f = clamp(u, 0, 1) * N, i = Math.min(N - 1, Math.floor(f));
      return mix(e[i], e[i + 1], smoothstep(f - i));
    }
    /** @returns the band's lower edge at x */
    const bandY = (src: Source, x: number): number => src.h * (1 + wob(src.edge, (x - src.x0) / (src.x1 - src.x0)));
    /** @returns the stripe's lower edge at x */
    const stripeY = (src: Source, x: number): number => src.y + src.h * (0.5 + 0.35 * wob(src.edge, x / s.W));
    /** @returns the splat's radius at angle a */
    function splatR(src: Source, a: number): number {
      const n = src.edge.length, f = ((a / TAU) % 1 + 1) % 1 * n, i = Math.floor(f) % n, t = f - Math.floor(f);
      return src.R * mix(src.edge[i], src.edge[(i + 1) % n], smoothstep(t));
    }

    /** Moves a source's drips on by dt. */
    function run(src: Source, t: number, dt: number) {
      for (const d of src.drips) {
        if (t < d.at) continue;
        if (d.stop < 0) {
          d.v *= Math.exp(-dt / d.tau);
          d.len += d.v * dt;
          d.r = d.w * (0.5 + 0.22 * clamp(d.len / (d.w * 8), 0, 1));
          const floor = s.H - d.r * 0.6;
          if (d.y0 + d.len >= floor) { d.len = floor - d.y0; d.stop = t; d.pool = 0.01; }
          else if (d.v < 1.5) d.stop = t;
        }
        // A pool spreads for a few seconds after a drip lands.
        if (d.pool > 0) d.pool = Math.min(1, d.pool + dt / 3);
      }
    }

    /** Adds a drip's outline, clockwise like its paint: down the right side, round under its bead, up the left. */
    function body(d: Drip) {
      const { ctx } = s, yh = d.y0 + d.len, w = d.w, r = d.r, top = d.y0 - w * 0.4;
      const neck = Math.min(d.len * 0.5, w * 1.4);
      ctx.moveTo(d.x + w * 0.75, top);
      ctx.quadraticCurveTo(d.x + w * 0.36, d.y0 + neck * 0.3, d.x + w * 0.34, d.y0 + neck);
      ctx.lineTo(d.x + w * 0.3, Math.max(d.y0 + neck, yh - r * 0.6));
      ctx.arc(d.x, yh, r, -0.35, Math.PI + 0.35);
      ctx.lineTo(d.x - w * 0.34, d.y0 + neck);
      ctx.quadraticCurveTo(d.x - w * 0.36, d.y0 + neck * 0.3, d.x - w * 0.75, top);
      ctx.closePath();
      if (d.pool > 0) {
        // A puddle where it met the floor.
        const pw = w * (1 + d.pool * 3.5), ph = w * (0.45 + d.pool * 0.3);
        ctx.moveTo(d.x - pw, s.H + 1);
        ctx.quadraticCurveTo(d.x - pw * 0.9, s.H - ph, d.x, s.H - ph);
        ctx.quadraticCurveTo(d.x + pw * 0.9, s.H - ph, d.x + pw, s.H + 1);
        ctx.closePath();
      }
    }

    return {
      lay() {
        if (s.W === lastW && s.H === lastH) return;
        lastW = s.W; lastH = s.H;
        m = Math.min(s.W, s.H);
        dw = clamp(m * 0.02, 6, 16);
        sp = clamp(s.H * 0.1, 30, 110);
        srcs = [];
        // Fresh paint, each source some way through its life, so some is wet and some has dried.
        for (let k = 0, n = slots(); k < n; k++) {
          const src = source(k, s.t - rng.random() * 16);
          for (let t = src.t0; t < s.t; t += 0.1) run(src, t, 0.1);
          srcs.push(src);
        }
      },
      step(dt) {
        for (const src of srcs) {
          run(src, s.t, dt);
          let dry = src.t0 + src.pour;
          for (const d of src.drips) dry = Math.max(dry, d.stop < 0 ? Infinity : d.stop);
          // Dried and held long enough: fresh paint goes on as the old fades.
          if (src.end < 0 && s.t > dry + DRY + 4) {
            src.end = s.t;
            srcs.push(source(src.k, s.t + FADE * 0.5));
          }
        }
        srcs = srcs.filter((q) => q.end < 0 || s.t - q.end < FADE);
      },
      draw() {
        const { ctx } = s;
        for (const src of srcs) {
          const age = s.t - src.t0;
          if (age < 0) continue;
          const pour = clamp(age / src.pour, 0, 1);
          const a = src.end < 0 ? 1 : clamp(1 - (s.t - src.end) / FADE, 0, 1);
          // All of a source's paint in one path, so where its parts meet there is no seam.
          ctx.beginPath();
          if (layout === 0) {
            const k = smoothstep(pour);
            ctx.moveTo(src.x0, -2); ctx.lineTo(src.x1, -2);
            for (let i = N; i >= 0; i--) { const x = mix(src.x0, src.x1, i / N); ctx.lineTo(x, bandY(src, x) * k); }
          } else if (layout === 1) {
            // The brush lays the stripe from one side, its end rounded.
            const reach = pour * (s.W + src.h * 2) - src.h;
            const a0 = src.dir > 0 ? -dw : s.W - reach, a1 = src.dir > 0 ? reach : s.W + dw;
            if (a1 > a0) {
              const top = (x: number) => src.y - src.h * (0.5 + 0.3 * wob(src.edge, 1 - x / s.W));
              for (let i = 0; i <= N; i++) { const x = mix(a0, a1, i / N); ctx.lineTo(x, top(x)); }
              for (let i = N; i >= 0; i--) { const x = mix(a0, a1, i / N); ctx.lineTo(x, stripeY(src, x)); }
            }
          } else {
            const k = 1 - (1 - pour) ** 3;
            for (let i = 0; i <= 48; i++) {
              const t = i / 48 * TAU, r = splatR(src, t) * k;
              ctx.lineTo(src.cx + Math.cos(t) * r, src.cy + Math.sin(t) * r);
            }
            ctx.closePath();
            for (let i = 0; i < src.blobs.length; i += 3) {
              const r = src.blobs[i + 2] * clamp(age / src.pour * 1.5 - 0.3, 0, 1);
              if (r > 0.3) {
                ctx.moveTo(src.blobs[i] + r, src.blobs[i + 1]);
                ctx.arc(src.blobs[i], src.blobs[i + 1], r, 0, TAU);
              }
            }
          }
          for (const d of src.drips) if (s.t >= d.at && d.len > 0.5) body(d);
          ctx.globalAlpha = FILL * a;
          ctx.fillStyle = s.colors[src.c];
          ctx.fill();
          // The shine on wet paint: a streak down each drip and a glint on its bead.
          ctx.fillStyle = ctx.strokeStyle = '#fff';
          ctx.lineWidth = Math.max(1, dw * 0.14);
          ctx.lineCap = 'round';
          for (const d of src.drips) {
            if (s.t < d.at || d.len < d.w) continue;
            const wet = d.stop < 0 ? 1 : clamp(1 - (s.t - d.stop) / DRY, 0, 1);
            if (wet <= 0.02) continue;
            const yh = d.y0 + d.len;
            ctx.globalAlpha = SHINE * wet * a;
            ctx.beginPath();
            ctx.moveTo(d.x - d.w * 0.16, d.y0 + d.w * 1.2);
            ctx.lineTo(d.x - d.w * 0.16, Math.max(d.y0 + d.w * 1.2, yh - d.r * 1.2));
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(d.x - d.r * 0.35, yh - d.r * 0.15, d.r * 0.2, 0, TAU);
            ctx.fill();
          }
        }
      },
    };
  });
}
