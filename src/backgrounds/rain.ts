// Rain: slanted streaks fall in three depths, each landing in a splash ring. Layouts: a steady
// shower onto the ground; rain on a pond in perspective; gusty sheets whose slant swings.

import { stage, clamp, mix, byArea } from './stage.js';

const RING_LIFE = 1.1;   // seconds a splash ring takes to widen and fade
const MAX_RINGS = 90;

export function start(host: HTMLElement, opts: import('./stage.js').StageOptions): () => void {
  return stage(host, opts, (s) => {
    const { rng, layout } = s;
    const nc = s.colors.length;
    let unit = 1, horizon = 0, warmed = 0, lastW = 0;

    /** Slant: horizontal travel per unit fall. */
    const lean = (): number => layout === 1 ? 0.07
      : layout === 2 ? 0.12 + 0.2 * Math.sin(s.t * 0.11) + 0.08 * Math.sin(s.t * 0.27 + 1) : 0.18;
    /** Fall speed in px/s. */
    const speed = (z: number): number => mix(230, 520, z) * unit;
    /** Where a drop of depth z and jitter j lands. */
    const landOf = (z: number, j: number) => layout === 1
      ? horizon + (s.H - horizon) * clamp(0.04 + 0.92 * z + j * 0.08, 0, 1)
      : s.H - (1 - z) * s.H * 0.09 - 4 - j * 6 * unit;
    /** A streak, or d made over as a new one: its foot at x, y, depth z (0 far .. 1 near), j a fixed jitter
     * for where it lands. */
    function launch(anywhere: boolean, d = {}) {
      const z = rng.random() ** 1.3, j = rng.random() - 0.5, c = rng.int(nc), land = landOf(z, j);
      const y = anywhere ? rng.random() * land : -rng.random() * 60 * unit;
      return Object.assign(d, { z, j, c, land, y,
        x: rng.random() * (s.W + 80 * unit) - 40 * unit - lean() * (land - y) * 0.5 });
    }
    const drops: ReturnType<typeof launch>[] = [];
    // One list per colour and stroke bucket (3 depths x 3 sheet levels), refilled each frame.
    const lists = Array.from({ length: nc * 9 }, () => [] as typeof drops);
    /** A splash ring where drop d landed, `age` seconds ago. */
    const splash = (d: typeof drops[number]) => ({ x: d.x, y: d.land, z: d.z, age: 0, c: d.c });
    let rings: ReturnType<typeof splash>[] = [];
    /** Sheet strength 0..1 at x, for the gusty variant's drifting bands. */
    const sheet = (x: number): number => layout === 2 ? 0.5 + 0.5 * Math.sin(x / (s.W * 0.22) - s.t * 0.35) : 1;

    return {
      lay() {
        unit = clamp(Math.min(s.W, s.H) / 800, 0.6, 1.3);
        horizon = s.H * 0.42;
        const n = byArea(s, 3000, 80, 420);
        // Keep the drops, stretched across the new width and landing on the new ground.
        for (const d of drops) {
          if (lastW) d.x *= s.W / lastW;
          d.land = landOf(d.z, d.j);
          if (d.y > d.land) d.y = rng.random() * d.land;
        }
        while (drops.length < n) drops.push(launch(true));
        drops.length = n;
        rings = rings.filter((r) => r.x < s.W && r.y < s.H);
        lastW = s.W;
        // Warm up once so the first (and, under reduced motion, only) frame has rings in it.
        for (; warmed < 30; warmed++) this.step(0.05);
      },
      step(dt) {
        const k = lean();
        for (const d of drops) {
          const fall = speed(d.z) * dt;
          d.y += fall;
          d.x += fall * k;
          if (d.y >= d.land) {
            if (d.z > 0.25 && rings.length < MAX_RINGS) rings.push(splash(d));
            launch(false, d);
          }
          if (d.x > s.W + 60 * unit) d.x -= s.W + 120 * unit;
          else if (d.x < -60 * unit) d.x += s.W + 120 * unit;
        }
        for (const r of rings) r.age += dt;
        rings = rings.filter((r) => r.age < RING_LIFE);
      },
      draw() {
        const { ctx } = s;
        const k = lean();
        for (const l of lists) l.length = 0;
        for (const d of drops) {
          const b = d.z < 0.4 ? 0 : d.z < 0.75 ? 1 : 2;
          const sh = sheet(d.x), sb = sh < 0.33 ? 0 : sh < 0.66 ? 1 : 2;
          lists[d.c * 9 + b * 3 + sb].push(d);
        }
        ctx.lineCap = 'round';
        const base = s.dark ? [0.24, 0.36, 0.5] : [0.3, 0.42, 0.58];
        for (let c = 0; c < nc; c++) {
          ctx.strokeStyle = s.colors[c];
          for (let b = 0; b < 3; b++) {
            ctx.lineWidth = (1 + b * 0.5) * unit;
            for (let sb = 0; sb < 3; sb++) {
              const list = lists[c * 9 + b * 3 + sb];
              if (!list.length) continue;
              ctx.globalAlpha = base[b] * (layout === 2 ? 0.4 + sb * 0.3 : 1);
              ctx.beginPath();
              for (const d of list) {
                const len = speed(d.z) * 0.075;
                const top = Math.max(-len, d.y - len);
                ctx.moveTo(d.x - (d.y - top) * k, top);
                ctx.lineTo(d.x, d.y);
              }
              ctx.stroke();
            }
          }
        }
        // Splash rings: flat ellipses that widen and fade; near ones have a second, later ring.
        const flat = layout === 1 ? 0.3 : 0.26;
        const reach = layout === 1 ? 30 : 20;
        for (const r of rings) {
          ctx.strokeStyle = s.colors[r.c];
          ctx.lineWidth = mix(1, 1.8, r.z) * unit;
          for (let i = 0; i < (r.z > 0.6 ? 2 : 1); i++) {
            const u = (r.age - i * 0.25) / (RING_LIFE - i * 0.25);
            if (u <= 0) continue;
            const rx = Math.max(0.5, mix(3, reach, r.z) * unit * Math.sqrt(u) * (1 - i * 0.35));
            ctx.globalAlpha = (s.dark ? 0.55 : 0.62) * (1 - u) ** 1.2 * mix(0.6, 1, r.z);
            ctx.beginPath();
            ctx.ellipse(r.x, r.y, rx, rx * flat, 0, 0, Math.PI * 2);
            ctx.stroke();
          }
        }
      },
    };
  });
}
