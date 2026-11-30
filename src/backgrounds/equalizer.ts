// Equalizer: spectrum bars bounce to a slow beat under falling peak caps. Layouts: LED columns
// on the bottom edge; smooth bars mirrored about a centre line; bars radiating round a ring.

import { stage, TAU, clamp } from './stage.js';
import { roundRect } from './paint.js';

export function start(host: HTMLElement, opts: import('./stage.js').StageOptions): () => void {
  return stage(host, opts, (s) => {
    const { rng, layout } = s;
    const nc = s.colors.length, bpm = 80 + rng.random() * 24;
    // Per band: level shown, peak cap, its hold time and fall speed, and two wobble rates.
    let n = 0;
    let lv = new Float32Array(0), pk = lv, hold = lv, fall = lv, f1 = lv, f2 = lv, ph = lv;
    // Geometry: bar width and pitch, the first bar's offset, and the LED block pitch.
    let bw = 0, pitch = 0, x0 = 0, block = 0, blocks = 0, maxH = 0, r0 = 0;

    /** Where band i wants to be at time t, 0..1. */
    function target(i: number, t: number): number {
      const u = i / (n - 1);
      const beat = (t * bpm / 60) % 1, half = (t * bpm / 30 + 0.5) % 1;
      // Lows thump on the beat, highs tick on the off-beats, the middle drifts.
      const kick = Math.exp(-beat * 4) * clamp(1.4 - u * 2.2, 0, 1);
      const tick = Math.exp(-half * 6) * clamp(u * 2 - 0.9, 0, 1);
      const wob = 0.5 + 0.25 * Math.sin(t * f1[i] * TAU + ph[i]) + 0.25 * Math.sin(t * f2[i] * TAU + ph[i] * 2);
      const shape = 0.9 - 0.35 * u + 0.15 * Math.sin(u * 7 + ph[0]);
      return clamp(shape * (0.2 + 0.5 * wob) + 0.3 * kick + 0.22 * tick, 0.04, 1);
    }

    return {
      lay() {
        const m0 = Math.min(s.W, s.H);
        let count;
        if (layout === 2) {
          r0 = clamp(m0 * 0.4, 130, 420);
          maxH = clamp(m0 * 0.22, 60, 230);
          // Half the ring's bands; the other half mirrors them.
          count = clamp(Math.round(TAU * r0 / 22 / 2), 18, 48);
          bw = clamp(TAU * r0 / (count * 2) * 0.55, 4, 16);
        } else {
          bw = clamp(m0 * 0.03, 10, 26);
          pitch = bw * 1.4;
          count = clamp(Math.floor((s.W - bw) / pitch), 8, 72);
          x0 = (s.W - (count - 1) * pitch - bw) / 2;
          maxH = layout === 0 ? s.H * 0.62 : s.H * 0.4;
          block = clamp(m0 * 0.022, 8, 16);
          blocks = Math.floor(maxH / block);
        }
        if (count === n) return;
        const first = !n;
        n = count;
        [lv, pk, hold, fall, f1, f2, ph] = Array.from({ length: 7 }, () => new Float32Array(n));
        for (let i = 0; i < n; i++) {
          f1[i] = 0.15 + rng.random() * 0.25; f2[i] = 0.35 + rng.random() * 0.4; ph[i] = rng.random() * TAU;
        }
        // A full spectrum straight away, caps a little above, as if it had been playing.
        for (let i = 0; i < n; i++) { lv[i] = target(i, s.t); pk[i] = Math.min(1, lv[i] + 0.04 + rng.random() * 0.12); }
        if (first) for (let i = 0; i < n; i++) hold[i] = rng.random() * 0.9;
      },
      step(dt) {
        for (let i = 0; i < n; i++) {
          const want = target(i, s.t);
          lv[i] += (want - lv[i]) * Math.min(1, dt * (want > lv[i] ? 6 : 2.5));
          if (lv[i] >= pk[i]) { pk[i] = lv[i]; hold[i] = 0.9; fall[i] = 0; }
          else if (hold[i] > 0) hold[i] -= dt;
          else { fall[i] += 0.7 * dt; pk[i] = Math.max(lv[i], pk[i] - fall[i] * dt); }
        }
      },
      draw() {
        const { ctx } = s, a = s.dark ? 0.36 : 0.4, cap = s.dark ? 0.6 : 0.62;
        /** One path that `path` builds in `style` at `alpha`: stroked round the ring, filled otherwise. */
        const paint = (style: string, alpha: number, path: () => void) => {
          ctx.globalAlpha = alpha;
          ctx.fillStyle = style; ctx.strokeStyle = style;
          ctx.beginPath();
          path();
          if (layout === 2) ctx.stroke(); else ctx.fill();
        };
        if (layout === 0) {
          const bh = block * 0.68;
          const led = (i: number, b: number, dy = 0, h = bh) =>
            ctx.rect(x0 + i * pitch, s.H - (b + 1) * block + dy, bw, h);
          // Unlit blocks faintly, so the columns read as LED meters.
          paint(s.ink, s.dark ? 0.06 : 0.07, () => {
            for (let i = 0; i < n; i++) for (let b = Math.round(lv[i] * blocks); b < blocks; b++) led(i, b);
          });
          // Lit blocks, one fill per colour band up the column.
          s.colors.forEach((col, c) => paint(col, a, () => {
            const lo = Math.floor(c * blocks / nc), hi = Math.floor((c + 1) * blocks / nc);
            for (let i = 0; i < n; i++) {
              const lit = Math.min(hi, Math.round(lv[i] * blocks));
              for (let b = lo; b < lit; b++) led(i, b);
            }
          }));
          paint(s.ink, cap, () => {
            for (let i = 0; i < n; i++)
              led(i, Math.max(Math.round(lv[i] * blocks), Math.min(blocks - 1, Math.round(pk[i] * blocks))),
                bh * 0.3, bh * 0.4);
          });
        } else if (layout === 1) {
          const mid = s.H / 2, gap = clamp(bw * 0.25, 3, 6);
          s.colors.forEach((col, c) => paint(col, a, () => {
            for (let i = c; i < n; i += nc) {
              const h = Math.max(bw, lv[i] * maxH);
              roundRect(ctx, x0 + i * pitch, mid - gap - h, bw, h, bw / 2);
              roundRect(ctx, x0 + i * pitch, mid + gap, bw, h, bw / 2);
            }
          }));
          paint(s.ink, cap, () => {
            for (let i = 0; i < n; i++) {
              const h = Math.max(bw, pk[i] * maxH) + 5;
              ctx.rect(x0 + i * pitch, mid - gap - h - 3, bw, 3);
              ctx.rect(x0 + i * pitch, mid + gap + h, bw, 3);
            }
          });
        } else {
          // Bands run from the top of the ring down each side, mirrored: spoke j shows band i.
          const cx = s.W / 2, cy = s.H / 2, k = n * 2;
          const band = (j: number) => j < n ? j : k - 1 - j;
          const spoke = (j: number, from: number, to: number) => {
            const ang = -Math.PI / 2 + (j + 0.5) * TAU / k, cs = Math.cos(ang), sn = Math.sin(ang);
            ctx.moveTo(cx + cs * from, cy + sn * from);
            ctx.lineTo(cx + cs * to, cy + sn * to);
          };
          ctx.lineWidth = bw;
          s.colors.forEach((col, c) => paint(col, a, () => {
            for (let j = 0; j < k; j++) {
              if (Math.floor(band(j) * nc / n) === c) spoke(j, r0, r0 + Math.max(4, lv[band(j)] * maxH));
            }
          }));
          paint(s.ink, cap, () => {
            for (let j = 0; j < k; j++) {
              const h = Math.max(4, pk[band(j)] * maxH) + 4;
              spoke(j, r0 + h, r0 + h + 3);
            }
          });
          ctx.lineWidth = 2;
          paint(s.ink, s.dark ? 0.2 : 0.25, () => ctx.arc(cx, cy, r0 - 6, 0, TAU));
        }
      },
    };
  });
}
