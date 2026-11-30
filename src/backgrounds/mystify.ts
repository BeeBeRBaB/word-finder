// Mystify: bouncing polygons trailing fading echoes, colours easing round the look's. Layouts: two
// quadrilaterals with sparse echoes; one pentagon with long ribbons of echoes; a grid of framed panes.

import { stage, TAU, clamp, mix, smoothstep } from './stage.js';
import { rgbOf } from './paint.js';

export function start(host: HTMLElement, opts: import('./stage.js').StageOptions): () => void {
  return stage(host, opts, (s) => {
    const { rng, layout } = s;
    const rgb = s.colors.map(rgbOf);
    const nc = rgb.length;
    // Corners per polygon, echoes kept and seconds between them.
    const [SIDES, KEEP, GAP] = layout === 1 ? [5, 26, 0.07] : layout === 2 ? [4, 5, 0.2] : [4, 6, 0.22];
    const CYCLE = 14; // seconds for a colour to ease into the next
    /** Boxes the polygons bounce in, CSS px: [x, y, w, h]. */
    let boxes: number[][] = [];
    let speed = 80, warmed = 0;
    const base = rng.int(nc);
    /** A snapshot of the corners and colour mix. */
    const echo = () => ({ xs: new Float32Array(SIDES), ys: new Float32Array(SIDES), u: 0 });

    /** Corners at x, y 0..1 across box `box`, v in px/s; the echoes newest first. */
    function poly(box: number, c: number) {
      const corners = Array.from({ length: SIDES }, () => {
        const a = rng.random() * TAU, k = 0.75 + rng.random() * 0.5;
        // Keep both components well off zero so no corner slides along an edge.
        const firm = (v: number) => Math.sign(v || 1) * Math.max(0.35, Math.abs(v)) * k;
        return { x: rng.random(), y: rng.random(), vx: firm(Math.cos(a)), vy: firm(Math.sin(a)) };
      });
      return { box, corners, echoes: [] as ReturnType<typeof echo>[], c, ph: rng.random(), since: 0 };
    }
    let polys: ReturnType<typeof poly>[] = [];

    /** Colour c of the look at mix `u` (0..1 through one palette step), with alpha. */
    function tint(c: number, u: number, a: number) {
      const i = Math.floor(u * nc) % nc, f = u * nc - Math.floor(u * nc);
      const A = rgb[(c + i) % nc], B = rgb[(c + i + 1) % nc];
      // An eased hold-then-blend, so each colour stays a while before it turns.
      const w = smoothstep(clamp((f - 0.6) / 0.4, 0, 1));
      const r = mix(A[0], B[0], w), g = mix(A[1], B[1], w), b = mix(A[2], B[2], w);
      return `rgba(${r | 0},${g | 0},${b | 0},${a.toFixed(3)})`;
    }

    /** u folded back into 0..1 off whichever edge it crossed. */
    const fold = (u: number) => u < 0 ? -u : u > 1 ? 2 - u : u;

    function step(dt: number) {
      for (const p of polys) {
        const [, , bw, bh] = boxes[p.box];
        for (const k of p.corners) {
          k.x += k.vx * speed * dt / bw;
          k.y += k.vy * speed * dt / bh;
          // Off an edge: back inside, the speed turned inward.
          k.vx = k.x < 0 ? Math.abs(k.vx) : k.x > 1 ? -Math.abs(k.vx) : k.vx;
          k.vy = k.y < 0 ? Math.abs(k.vy) : k.y > 1 ? -Math.abs(k.vy) : k.vy;
          k.x = fold(k.x);
          k.y = fold(k.y);
        }
        p.ph = (p.ph + dt / (CYCLE * nc)) % 1;
        p.since += dt;
        if (p.since >= GAP) {
          p.since -= GAP;
          const e = p.echoes.length >= KEEP ? p.echoes.pop()! : echo();
          p.corners.forEach((k, i) => { e.xs[i] = k.x; e.ys[i] = k.y; });
          e.u = p.ph;
          p.echoes.unshift(e);
        }
      }
    }

    /** Strokes one closed outline in box b. */
    function outline(b: number[], xs: ArrayLike<number>, ys: ArrayLike<number>) {
      const { ctx } = s;
      ctx.beginPath();
      ctx.moveTo(b[0] + xs[0] * b[2], b[1] + ys[0] * b[3]);
      for (let i = 1; i < SIDES; i++) ctx.lineTo(b[0] + xs[i] * b[2], b[1] + ys[i] * b[3]);
      ctx.closePath();
      ctx.stroke();
    }

    return {
      lay() {
        const m = Math.min(s.W, s.H);
        speed = clamp(m * 0.16, 55, 125);
        if (layout === 2) {
          // Panes: the grid follows the host's shape; a pane is never far off square.
          const cols = clamp(Math.round(s.W / Math.max(240, m * 0.42)), 1, 4);
          const rows = clamp(Math.round(s.H / Math.max(240, m * 0.42)), 1, 4);
          const gap = clamp(m * 0.035, 10, 28), pad = clamp(m * 0.02, 8, 18);
          const pw = (s.W - gap * (cols + 1)) / cols, ph = (s.H - gap * (rows + 1)) / rows;
          boxes = [];
          for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
            boxes.push([gap + c * (pw + gap) + pad, gap + r * (ph + gap) + pad, pw - pad * 2, ph - pad * 2]);
          }
          speed *= 0.6;
        } else {
          boxes = [[2, 2, s.W - 4, s.H - 4]];
        }
        const want = layout === 2 ? boxes.length : layout === 1 ? 1 : 2;
        while (polys.length < want) {
          polys.push(poly(layout === 2 ? polys.length : 0, (base + polys.length * (layout === 2 ? 1 : 2)) % nc));
        }
        polys.length = want;
        // First lay: run a few seconds so a still frame already has its echoes.
        for (; warmed < 120; warmed++) step(1 / 30);
      },
      step,
      draw() {
        const { ctx } = s;
        ctx.lineJoin = 'round';
        if (layout === 2) {
          // Faint pane frames, a little outside each box.
          ctx.strokeStyle = s.ink;
          ctx.globalAlpha = s.dark ? 0.16 : 0.2;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          for (const b of boxes) ctx.rect(b[0] - 6, b[1] - 6, b[2] + 12, b[3] + 12);
          ctx.stroke();
          ctx.globalAlpha = 1;
        }
        const top = s.dark ? 0.62 : 0.58, low = 0.08;
        for (const p of polys) {
          const b = boxes[p.box];
          ctx.lineWidth = layout === 1 ? 1.3 : 1.7;
          // Oldest first, so the newest outline lies on top.
          for (let i = p.echoes.length - 1; i >= 0; i--) {
            const e = p.echoes[i], f = 1 - (i + 1) / (KEEP + 1);
            ctx.strokeStyle = tint(p.c, e.u, low + (top - low) * 0.8 * f * f);
            outline(b, e.xs, e.ys);
          }
          ctx.lineWidth = 2;
          ctx.strokeStyle = tint(p.c, p.ph, top);
          outline(b, p.corners.map((k) => k.x), p.corners.map((k) => k.y));
        }
      },
    };
  });
}
