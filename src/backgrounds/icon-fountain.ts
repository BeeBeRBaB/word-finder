// Fountain: the subject's icons spray from a nozzle with a mist, turning as they arc into a pool.
// Layouts: one tall plume, a row of jets in a travelling wave, or two side jets crossing in the middle.

import { iconStage } from './icon-stage.js';
import { TAU, clamp, byArea } from './stage.js';
import { disc } from './paint.js';

const ALPHA = 0.58;
const RISE = 1.6;     // seconds a jet's full-height spray takes to its top

export function start(host: HTMLElement, opts: import('./stage.js').StageOptions): () => void {
  return iconStage(host, opts, (s) => {
    const { rng, layout } = s;
    /** A nozzle at x on the pool line, aimed `aim` radians off upright with `spread` either side;
     * power scales its speed and ph is its place in the row's wave. */
    const jet = (x: number, aim: number, spread: number, ph: number) => ({ x, aim, spread, power: 1, ph });
    let jets: ReturnType<typeof jet>[] = [];
    let pool = 0, g = 300, v0 = 300, size = 40, rate = 4, due = 0, dropDue = 0, picks = 0, warm = false;

    /** An icon or a droplet in flight, in CSS px and px/s; age in seconds since it left the nozzle. */
    function launch(j: ReturnType<typeof jet>, drop: boolean) {
      const a = j.aim + (rng.random() * 2 - 1) * j.spread * (drop ? 1.6 : 1);
      const v = v0 * j.power * (drop ? 0.7 + rng.random() * 0.35 : 0.88 + rng.random() * 0.12);
      return { k: picks++ % 5 === 0 ? 0 : rng.int(s.n), x: j.x, y: pool, vx: Math.sin(a) * v, vy: -Math.cos(a) * v,
        rot: rng.random() * TAU, spin: (rng.random() * 2 - 1) * 1.6, age: 0, drop, c: rng.int(s.colors.length) };
    }
    const bits: ReturnType<typeof launch>[] = [];

    function step(dt: number): void {
      for (const [i, j] of jets.entries()) {
        if (layout === 1) j.power = 0.55 + 0.45 * Math.sin(s.t * 0.45 - j.ph * TAU);
        else if (layout === 2) j.power = 0.94 + 0.06 * Math.sin(s.t * 0.3 + i * 2);
      }
      due += dt * rate;
      dropDue += dt * rate * 3;
      while (due >= 1) { due--; bits.push(launch(jets[rng.int(jets.length)], false)); }
      while (dropDue >= 1) { dropDue--; bits.push(launch(jets[rng.int(jets.length)], true)); }
      for (let i = bits.length - 1; i >= 0; i--) {
        const b = bits[i];
        b.age += dt;
        b.vy += g * dt;
        b.x += b.vx * dt; b.y += b.vy * dt;
        b.rot += b.spin * dt;
        // Gone once back down in the pool, or off the sides.
        if ((b.vy > 0 && b.y > pool + 4) || b.x < -size || b.x > s.W + size) bits.splice(i, 1);
      }
    }

    return {
      lay() {
        const m = Math.min(s.W, s.H);
        pool = s.H - clamp(m * 0.06, 16, 44);
        const top = layout === 1 ? pool * 0.78 : pool * 0.86;   // how high a full jet reaches
        g = 2 * top / (RISE * RISE);
        v0 = g * RISE;
        size = clamp(m * 0.085, 30, 62);
        rate = byArea(s, 26000, 14, 40) / (2 * RISE);   // from the icons in the air at once
        if (layout === 0) jets = [jet(s.W / 2, 0, clamp(0.25 * s.W / pool, 0.16, 0.42), 0)];
        else if (layout === 1) {
          const n = clamp(Math.round(s.W / 240), 3, 6);
          jets = Array.from({ length: n }, (_, i) => jet(s.W * (i + 0.5) / n, 0, 0.05, i / n));
        } else {
          // Aimed so the middle of each spray lands about three quarters of the way across.
          const a = 0.5 * Math.asin(clamp(s.W * 0.66 * g / (v0 * v0), 0, 1));
          jets = [jet(s.W * 0.06, a, 0.07, 0), jet(s.W * 0.94, -a, 0.07, 0.5)];
        }
        for (const b of bits) b.y = Math.min(b.y, pool);
        if (!warm) { warm = true; for (let i = 0; i < 90; i++) { s.t += 1 / 30; step(1 / 30); } s.t = 0; }
      },
      step,
      draw() {
        const { ctx } = s;
        // The pool's rim, and a nozzle at each jet.
        ctx.strokeStyle = s.colors[0];
        ctx.lineWidth = 2;
        ctx.lineCap = 'round';
        ctx.globalAlpha = s.dark ? 0.3 : 0.4;
        ctx.beginPath();
        const rim = layout === 0 ? Math.min(s.W * 0.4, size * 5) : s.W * 0.47, w = size * 0.26;
        ctx.ellipse(s.W / 2, pool + 6, rim, Math.max(6, size * 0.18), 0, 0, TAU);
        for (const j of jets) {
          ctx.moveTo(j.x - w, pool + 6); ctx.lineTo(j.x - w * 0.5, pool - w * 1.4);
          ctx.lineTo(j.x + w * 0.5, pool - w * 1.4); ctx.lineTo(j.x + w, pool + 6);
        }
        ctx.stroke();
        for (const b of bits) {
          if (!b.drop) continue;
          ctx.fillStyle = s.colors[b.c];
          ctx.globalAlpha = (s.dark ? 0.32 : 0.4) * clamp(b.age * 6, 0, 1);
          disc(ctx, b.x, b.y, Math.max(1.5, size * 0.05));
        }
        for (const b of bits) {
          if (b.drop) continue;
          // Grows out of the nozzle, and sinks into the pool as it lands.
          const sink = b.vy > 0 ? clamp((pool - b.y) / (size * 0.8), 0, 1) : 1;
          const dir = layout === 2 ? Math.sign(b.vx) || 1 : 0;
          const rot = layout === 2 ? 0.6 * Math.atan2(b.vy * dir, b.vx * dir) : b.rot;
          s.icon(b.k, b.x, b.y, size * clamp(b.age * 4, 0.35, 1), rot, ALPHA * sink, dir);
        }
      },
    };
  });
}
