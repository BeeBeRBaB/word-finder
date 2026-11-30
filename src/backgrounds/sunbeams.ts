// Sunbeams: breathing shafts of light through haze, dust motes glinting in them. Layouts: a forest
// canopy's gaps; a high window's panes landing as floor patches; rays fanning from a sun behind cloud.

import { stage, TAU, clamp, mix, byArea } from './stage.js';
import { offscreen, softDot } from './paint.js';

/** A shaft from x, y at angle a, w wide and len long, beating at f with phase ph, in colour c; k its pane row. */
type Beam = Record<'x' | 'y' | 'a' | 'w' | 'len' | 'ph' | 'f' | 'c' | 'k', number>;
const FQ = 0.25;   // the fan's prerender scale

export function start(host: HTMLElement, opts: import('./stage.js').StageOptions): () => void {
  return stage(host, opts, (s) => {
    const { rng, layout } = s;
    const C = s.colors.length;
    // Shafts widen a little with distance; the fan's rays start narrow and widen a lot.
    const shafts = s.colors.map((c) => beamSprite(c, [0.7, 0.95, 0.12][layout], layout === 1 ? 0.45 : 0));
    const glints = s.colors.map((c) => softDot(c, 32, [[0, 1], [0.3, 0.7], [1, 0]]));
    const lean = rng.sign() * (0.32 + rng.random() * 0.12);
    const first = rng.int(C);
    // Fixed per-seed shapes, in host fractions, so a resize keeps the same scene.
    const gaps = Array.from({ length: 7 }, (_, i) => ({ u: (i + 0.2 + rng.random() * 0.6) / 7,
      w: 0.5 + rng.random() * 0.9, ph: rng.random() * TAU, f: 0.03 + rng.random() * 0.05 }));
    const trunks = Array.from({ length: 7 },
      (_, i) => ({ u: (i + 0.15 + rng.random() * 0.7) / 7, w: 0.5 + rng.random() * 0.8, d: rng.random() }));
    // Leaf clumps thin out downward and leave a gap where each shaft comes through.
    const leaves: Record<'u' | 'v' | 'r', number>[] = [];
    while (leaves.length < 110) {
      const u = rng.random(), v = rng.random() * rng.random();
      if (gaps.some((g) => Math.abs(g.u - u) < 0.012 * g.w) && v < 0.4) continue;
      leaves.push({ u, v, r: 0.35 + rng.random() * 0.65 });
    }
    const puffs = Array.from({ length: 14 }, (_, i) => ({ u: (i + rng.random()) / 14, v: rng.random(),
      r: 0.6 + rng.random() * 0.6 }));
    let beams: Beam[] = [];
    const motes: Record<'x' | 'y' | 'vx' | 'vy' | 'r' | 'ph' | 'c', number>[] = [];
    let m = 1, sway = 0, shift = 0;
    // The cloud break's rays, prerendered small: the fan only drifts and breathes as a whole.
    let fan: HTMLCanvasElement|null = null;
    // The window: its top-left corner, pane size and grid.
    const win = { x: 0, y: 0, pw: 0, ph: 0, cols: 2, rows: 3 };
    const floorY = () => s.H * 0.9;
    /** A dust mote's coordinate v across n px, wrapped round once it is 4px past either edge. */
    const wrap = (v: number, n: number): number => (v < -4 ? v + (n + 8) : v > n + 4 ? v - (n + 8) : v);

    /** How lit (0..1) the point is by any shaft right now. */
    function lit(x: number, y: number): number {
      let best = 0;
      for (const b of beams) {
        const a = b.a, dx = x - b.x - shift, dy = y - b.y;
        const along = dx * Math.sin(a) + dy * Math.cos(a), across = dx * Math.cos(a) - dy * Math.sin(a);
        if (along <= 0 || along >= b.len) continue;
        const u = along / b.len, hw = b.w * 0.5 * width(b) * (layout === 2 ? 0.12 + 0.88 * u : 0.7 + 0.3 * u);
        const e = 1 - (across / hw) * (across / hw);
        if (e > 0) best = Math.max(best, e * Math.min(1, u * 8, (1 - u) * 3));
      }
      return best;
    }

    /** A shaft's slow width beat. */
    const width = (b: Beam): number => (layout === 2 ? 1 : 0.8 + 0.2 * Math.sin(s.t * b.f * TAU * 0.7 + b.ph * 1.7));
    /** A shaft's slow brightness beat (the whole fan's, in the cloud break). */
    const bright = (b: Beam): number =>
      (layout === 2 ? 0.75 + 0.25 * Math.sin(s.t * TAU / 23) : 0.6 + 0.4 * Math.sin(s.t * b.f * TAU + b.ph));
    /** Starts a path to fill in colour c at alpha a. */
    const begin = (a: number, c: string) => { s.ctx.globalAlpha = a; s.ctx.fillStyle = c; s.ctx.beginPath(); };

    return {
      lay() {
        m = Math.min(s.W, s.H);
        if (layout === 0) {
          beams = gaps.map((g, i) => ({ x: g.u * s.W - lean * s.H * 0.15, y: -s.H * 0.04, a: lean, w: m * 0.11 * g.w,
            len: s.H * 1.25, ph: g.ph, f: g.f, c: (first + i) % C, k: 0 }));
        } else if (layout === 1) {
          win.pw = clamp(m * 0.11, 36, 90); win.ph = win.pw * 1.3;
          win.x = lean > 0 ? s.W * 0.06 : s.W * 0.94 - win.pw * win.cols;
          win.y = s.H * 0.04;
          const a = lean * 1.25;
          beams = [];
          for (let r = 0; r < win.rows; r++) {
            for (let c = 0; c < win.cols; c++) {
              const x = win.x + (c + 0.5) * win.pw, y = win.y + (r + 0.5) * win.ph;
              beams.push({ x, y, a, w: win.pw * 0.92, len: (floorY() - y) / Math.cos(a), ph: rng.random() * TAU,
                f: 0.04 + rng.random() * 0.04, c: (first + c) % C, k: r });
            }
          }
        } else {
          const n = clamp(Math.round(s.W / 200), 6, 9);
          beams = Array.from({ length: n }, (_, i) => {
            const a = mix(-1, 1, (i + 0.5) / n) + (rng.random() - 0.5) * 0.12;
            return { x: s.W * 0.5, y: -s.H * 0.06, a, w: m * (0.14 + rng.random() * 0.1),
              len: Math.hypot(s.W, s.H) * 0.8, ph: rng.random() * TAU, f: 0.03 + rng.random() * 0.05,
              c: (first + i) % C, k: i % 2 };
          });
          // The fan at low resolution, a little wider than the host so it can drift.
          const [c, g] = offscreen(Math.ceil(s.W * 1.2 * FQ), Math.ceil(s.H * FQ));
          fan = c;
          if (g) {
            for (const b of beams) {
              const cs = Math.cos(b.a), sn = Math.sin(b.a);
              g.globalAlpha = 0.65 + 0.35 * Math.sin(b.ph);
              g.setTransform(cs * FQ, -sn * FQ, sn * FQ, cs * FQ, (b.x + s.W * 0.1) * FQ, b.y * FQ);
              g.drawImage(shafts[b.c], -b.w / 2, 0, b.w, b.len);
            }
          }
        }
        const n = byArea(s, 9000, 30, 170);
        while (motes.length < n) {
          motes.push({ x: rng.random() * s.W, y: rng.random() * s.H, vx: (rng.random() - 0.5) * 8,
            vy: (rng.random() - 0.3) * 6, r: 0.8 + rng.random() * 1.6, ph: rng.random() * TAU, c: rng.int(C) });
        }
        motes.length = n;
        for (const p of motes) { p.x = Math.min(p.x, s.W); p.y = Math.min(p.y, s.H); }
      },
      step(dt) {
        sway = Math.sin(s.t * 0.21) * 0.6 + Math.sin(s.t * 0.13 + 1) * 0.4;
        shift = layout === 2 ? Math.sin(s.t * TAU / 46) * s.W * 0.04 : 0;
        for (const p of motes) {
          // Drift with a slow wander, as air moves dust.
          p.vx = clamp(p.vx + (rng.random() - 0.5) * 6 * dt, -6, 6);
          p.vy = clamp(p.vy + (rng.random() - 0.48) * 6 * dt, -4, 5);
          p.x += p.vx * dt; p.y += p.vy * dt;
          p.x = wrap(p.x, s.W); p.y = wrap(p.y, s.H);
        }
      },
      draw() {
        const { ctx, dpr } = s;
        const col = s.colors;
        if (layout === 0) {
          // Trunks first, faint, so the shafts fall between and over them.
          begin(s.dark ? 0.1 : 0.12, col[(first + 2) % C]);
          for (const t of trunks) {
            const w = m * 0.03 * t.w, x = t.u * s.W;
            ctx.moveTo(x - w * 0.4, 0); ctx.lineTo(x + w * 0.4, 0);
            ctx.lineTo(x + w * 0.6, s.H); ctx.lineTo(x - w * 0.6, s.H);
          }
          ctx.fill();
        }
        if (layout === 1) {
          // Floor patches: each pane's shadow-shape where its shaft lands.
          const tn = Math.tan(beams[0].a);
          for (const b of beams) {
            const fy = floorY(), x = b.x + (fy - b.y) * tn, hw = win.pw * 0.46, d = win.ph * 0.46 * (1 + Math.abs(tn));
            begin((s.dark ? 0.12 : 0.16) * bright(b), col[b.c]);
            ctx.moveTo(x - hw, fy - d * 0.12); ctx.lineTo(x + hw, fy - d * 0.12);
            ctx.lineTo(x + hw + d * tn * 0.4, fy + d * 0.2); ctx.lineTo(x - hw + d * tn * 0.4, fy + d * 0.2);
            ctx.fill();
          }
        }
        // The shafts: one stretched, rotated sprite each, or the fan's two prerendered sets.
        const base = (s.dark ? 0.2 : 0.26) * (layout === 2 ? 1 : 1.3);
        if (fan) {
          ctx.globalAlpha = base * 1.2 * bright(beams[0]);
          ctx.drawImage(fan, (s.W * 0.1 - shift) * FQ, 0, s.W * FQ, s.H * FQ, 0, 0, s.W, s.H);
        } else for (const b of beams) {
          const a = b.a, w = b.w * width(b), cs = Math.cos(a), sn = Math.sin(a);
          ctx.globalAlpha = base * bright(b);
          ctx.setTransform(cs * dpr, -sn * dpr, sn * dpr, cs * dpr, b.x * dpr, b.y * dpr);
          ctx.drawImage(shafts[b.c], -w / 2, 0, w, b.len);
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        if (layout === 0) {
          // The canopy: one mass of leaf clusters along the top, swaying.
          begin(s.dark ? 0.24 : 0.28, col[(first + 2) % C]);
          for (const l of leaves) {
            const r = m * 0.04 * l.r, x = l.u * s.W + sway * m * 0.012 * (0.4 + l.v), y = l.v * s.H * 0.2;
            ctx.moveTo(x + r * 1.3, y); ctx.ellipse(x, y, r * 1.3, r * 0.75, 0, 0, TAU);
          }
          ctx.fill();
        } else if (layout === 1) {
          // The window frame.
          ctx.globalAlpha = s.dark ? 0.4 : 0.45;
          ctx.strokeStyle = col[(first + 1) % C];
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          for (let r = 0; r <= win.rows; r++) {
            ctx.moveTo(win.x, win.y + r * win.ph); ctx.lineTo(win.x + win.cols * win.pw, win.y + r * win.ph);
          }
          for (let c = 0; c <= win.cols; c++) {
            ctx.moveTo(win.x + c * win.pw, win.y); ctx.lineTo(win.x + c * win.pw, win.y + win.rows * win.ph);
          }
          ctx.stroke();
        } else {
          // A cloud bank over the hidden sun, its glow showing round the edges.
          const cx = s.W * 0.5 + shift, cy = -s.H * 0.06, g = m * 0.32;
          ctx.globalAlpha = s.dark ? 0.5 : 0.6;
          ctx.drawImage(glints[first], cx - g, cy - g, g * 2, g * 2);
          begin(s.dark ? 0.22 : 0.3, col[(first + 1) % C]);
          for (const p of puffs) {
            const r = m * 0.07 * p.r, x = cx + (p.u - 0.5) * m * 1.1 + Math.sin(s.t * 0.05 + p.v * 6) * m * 0.01;
            const y = cy + m * 0.05 + p.v * m * 0.06 - Math.abs(p.u - 0.5) * m * 0.12;
            ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, TAU);
          }
          ctx.fill();
        }
        // Dust motes: faint in the shade, glinting in a shaft.
        for (const p of motes) {
          const l = lit(p.x, p.y), tw = 0.75 + 0.25 * Math.sin(s.t * 0.9 + p.ph), d = p.r * (2.2 + l * 1.6);
          ctx.globalAlpha = (s.dark ? 0.12 : 0.16) + l * tw * (s.dark ? 0.6 : 0.55);
          ctx.drawImage(glints[p.c], p.x - d, p.y - d, d * 2, d * 2);
        }
      },
    };
  });
}

/** A shaft as a sprite: soft-edged across, fading in at its top and out along its length to
 * `tail`, its width at the top `taper` of its width at the bottom. */
function beamSprite(color: string, taper: number, tail: number): HTMLCanvasElement {
  const W = 64, H = 256;
  const [strip, sg] = offscreen(W, 1), [c, g] = offscreen(W, H);
  if (!g || !sg) return c;
  sg.fillStyle = color;
  sg.fillRect(0, 0, W, 1);
  const across = sg.createLinearGradient(0, 0, W, 0);
  for (const [o, a] of [[0, 0], [0.3, 0.65], [0.5, 1], [0.7, 0.65], [1, 0]]) across.addColorStop(o, `rgba(0,0,0,${a})`);
  sg.globalCompositeOperation = 'destination-in';
  sg.fillStyle = across;
  sg.fillRect(0, 0, W, 1);
  for (let y = 0; y < H; y++) {
    const w = W * (taper + (1 - taper) * y / (H - 1));
    g.drawImage(strip, (W - w) / 2, y, w, 1);
  }
  const along = g.createLinearGradient(0, 0, 0, H);
  for (const [o, a] of [[0, 0], [0.12, 1], [0.55, 0.8], [1, tail]]) along.addColorStop(o, `rgba(0,0,0,${a})`);
  g.globalCompositeOperation = 'destination-in';
  g.fillStyle = along;
  g.fillRect(0, 0, W, H);
  return c;
}
