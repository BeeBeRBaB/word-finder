// Roll: the subject's icons roll along floors like wheels.
// Layouts: level shelves each its own way, a marble run of zigzag ramps, or rolling hills.

import { iconStage } from './icon-stage.js';
import { clamp } from './stage.js';

/** A floor: base height y0, the way its icons roll (dir), their size scale and speed at the top of
 * a rise (v, px/s); waves holds [amplitude, angular frequency, phase] sines summed on top of y0. */
const floor = (y0: number, dir: number, scale: number, v: number, waves: number[][]) => ({ y0, dir, scale, v, waves });
type Track = ReturnType<typeof floor>;
/** An icon: on floor or ramp f at x; layout 1 also moves u px/s down its ramp, or falls at fall
 * px/s while off it, spinning w rad/s; on is false while it waits to be dropped in again. */
const roller = (k: number, f: number, x: number, y: number, rot: number, fall: number, on: boolean) =>
  ({ k, f, x, y, u: 0, w: 0, rot, fall, on });

const CAP = 44;

export function start(host: HTMLElement, opts: import('./stage.js').StageOptions): () => void {
  return iconStage(host, opts, (s) => {
    const { rng, layout } = s;
    let tracks: Track[] = [];
    let rollers: ReturnType<typeof roller>[] = [];
    let size = 30, r = 13, span = 1, top = 0, run = 1, drop = 1, gap = 1, wait = 0, uT = 1, gfall = 1;
    let k = rng.int(s.n);

    /** Floor height at x. */
    const ground = (t: Track, x: number) => t.waves.reduce((y, [a, k, ph]) => y + a * Math.sin(k * x + ph), t.y0);
    /** Floor slope dy/dx at x. */
    const slope = (t: Track, x: number) => t.waves.reduce((d, [a, k, ph]) => d + a * k * Math.cos(k * x + ph), 0);
    /** Ramp f's height at x (layout 1): down from its high end over the width. */
    const ramp = (f: number, x: number): number => {
      const u = f % 2 ? (s.W - x) / s.W : x / s.W;
      return top + f * run + u * (run - drop);
    };

    function stepRun(dt: number): void {
      wait -= dt;
      if (wait <= 0) {
        // Drop an icon in above the top ramp's high end.
        const p = rollers.find(q => !q.on);
        if (p) Object.assign(p, roller(k++, 0, size * 0.6 + r, -size, rng.random() * 6, 0, true));
        wait = gap * (0.7 + 0.6 * rng.random()) / uT;
      }
      for (const p of rollers) {
        if (!p.on) continue;
        if (p.fall >= 0) {
          p.fall += gfall * dt;
          p.y += p.fall * dt;
          if (p.f >= tracks.length) p.on = p.y <= s.H + size;
          else {
            // Falling onto ramp f: land when it reaches the surface.
            p.w *= 1 - dt;
            const y = ramp(p.f, p.x) - r;
            if (p.y >= y) { p.y = y; p.fall = -1; p.u = uT * 0.15; }
          }
        } else {
          const dir = p.f % 2 ? -1 : 1;
          p.u += (uT - p.u) * Math.min(1, 0.7 * dt);
          p.x += dir * p.u * dt;
          p.w = dir * p.u / r;
          const end = dir > 0 ? s.W - size * 0.6 - r : size * 0.6 + r;
          if ((p.x - end) * dir >= 0) { p.x = end; p.f++; p.fall = 0; }
          p.y = ramp(p.f, p.x) - r;
        }
        p.rot += p.w * dt;
      }
    }

    return {
      lay() {
        const { W, H } = s;
        size = clamp(Math.min(W, H) * 0.08, 30, 54);
        r = size * 0.45;
        span = W + size * 2;
        if (layout === 1) {
          const R = clamp(Math.round(H / (size * 2.6)), 3, 8);
          top = H * 0.05 + size * 0.6;
          drop = size * 1.4;
          run = (H * 0.97 - top) / R;
          tracks = Array.from({ length: R }, () => floor(0, 0, 1, 0, []));
          uT = size * 1.6;
          gfall = size * 16;
          gap = Math.max(size * 2.6, R * W / 40);
          rollers = Array.from({ length: CAP }, () => roller(0, 0, 0, 0, 0, 0, false));
          // Warm up so the run is full on the first paint.
          wait = 0;
          for (let t = 0; t < R * W / uT + R; t += 1 / 15) stepRun(1 / 15);
          return;
        }
        const F = clamp(Math.round(H / (size * (layout === 0 ? 3 : 4.2))), 2, layout === 0 ? 6 : 5);
        const old = tracks, band = H / F;
        tracks = [];
        for (let f = 0; f < F; f++) {
          const prev = old[f];
          const scale = prev?.scale ?? (layout === 2 ? 0.8 + 0.35 * f / Math.max(1, F - 1) : 0.85 + 0.3 * rng.random());
          const waves: number[][] = [];
          if (layout === 2) {
            // Whole waves across the span, so an icon wrapping round meets the same ground.
            const n1 = Math.max(1, Math.round(span / (Math.max(W, 500) * 0.55)) + (f % 2));
            const a = Math.min(band * 0.2, span / n1 * 0.07);   // kept gentle enough to roll up
            waves.push([a, n1 * 2 * Math.PI / span, rng.random() * 6],
              [a * 0.3, (n1 * 2 + 1) * 2 * Math.PI / span, rng.random() * 6]);
          }
          tracks.push(floor(layout === 2 ? (f + 0.62) * band + size * 0.2 : (f + 0.78) * band + size * 0.3,
            prev?.dir ?? (f % 2 ? -1 : 1) * rng.sign(),
            scale, prev?.v ?? size * (layout === 2 ? 0.55 : 0.6 + 0.6 * rng.random()) * scale, waves));
        }
        if (old.length !== F || !rollers.length) {
          rollers = [];
          const per = Math.max(2, Math.floor(CAP / F));
          for (let f = 0; f < F; f++) {
            let x = rng.random() * size * 2;
            for (let i = 0; i < per && x < span; i++) {
              rollers.push(roller(k++, f, x, 0, rng.random() * 6, -1, true));
              x += size * tracks[f].scale * (1.8 + 2.6 * rng.random());
            }
          }
        }
        for (const p of rollers) p.x = ((p.x % span) + span) % span;
      },
      step(dt) {
        if (layout === 1) { stepRun(dt); return; }
        for (const p of rollers) {
          const t = tracks[p.f];
          // Hills keep energy: slow at a crest, quicker the lower it is.
          const v = layout !== 2 ? t.v
            : Math.sqrt(t.v * t.v + size * 1.5 * Math.max(0, ground(t, p.x) - (t.y0 - t.waves[0][0] - t.waves[1][0])));
          const g = slope(t, p.x);
          const dx = t.dir * v * dt / Math.sqrt(1 + g * g);
          p.x = (((p.x + dx) % span) + span) % span;
          p.rot += t.dir * v * dt / (r * t.scale);
        }
      },
      draw() {
        const { ctx, W } = s;
        ctx.lineCap = 'round';
        ctx.strokeStyle = s.ink;
        ctx.globalAlpha = 0.3;
        ctx.lineWidth = 2;
        ctx.beginPath();
        if (layout === 1) {
          const x0 = size * 0.6, x1 = W - size * 0.6;
          for (let f = 0; f < tracks.length; f++) {
            ctx.moveTo(x0, ramp(f, x0)); ctx.lineTo(x1, ramp(f, x1));
            // A stop at the high end, so nothing rolls back off it.
            const hx = f % 2 ? x1 : x0;
            ctx.moveTo(hx, ramp(f, hx)); ctx.lineTo(hx, ramp(f, hx) - size * 0.5);
          }
        } else {
          for (const t of tracks) {
            ctx.moveTo(0, ground(t, size));
            for (let x = 8; x < W + 8; x += 8) ctx.lineTo(x, ground(t, x + size));
          }
        }
        ctx.stroke();
        for (const p of rollers) {
          if (!p.on) continue;
          if (layout === 1) {
            s.icon(p.k, p.x, p.y, size, p.rot, 0.5, p.f % 2 ? -1 : 1);
            continue;
          }
          const t = tracks[p.f];
          const x = p.x - size, rr = r * t.scale;
          // Sit on the floor: out from the contact point along the floor's normal.
          const g = slope(t, p.x), n = Math.sqrt(1 + g * g);
          s.icon(p.k, x + rr * g / n, ground(t, p.x) - rr / n, size * t.scale, p.rot, 0.38 + 0.16 * t.scale, t.dir);
        }
      },
    };
  });
}
