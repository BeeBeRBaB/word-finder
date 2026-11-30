// Orrery: clockwork planets with moons ride arms round a sun. Layouts: seen from above; tilted, planets
// passing behind the sun; the sun at a corner, its great orbits sweeping across as arcs.

import { stage, TAU, clamp } from './stage.js';
import { softDot, disc } from './paint.js';

export function start(host: HTMLElement, opts: import('./stage.js').StageOptions): () => void {
  return stage(host, opts, (s) => {
    const { rng, layout: L } = s;
    const nc = s.colors.length;
    const sunC = rng.int(nc);
    const glow = softDot(s.colors[sunC], 128, [[0, 0.7], [0.3, 0.3], [1, 0]]);
    // Corner of layout 2's sun: x and y as -1 or 1.
    const qx = rng.sign(), qy = rng.sign();
    // Layout 2's orbits are seen only over the quarter facing the screen, so a planet leaving
    // it (off screen at both ends) comes round again at its start.
    const a0 = Math.atan2(-qy, -qx) - TAU / 8 - 0.08, span = TAU / 4 + 0.16;
    /** Planet i: r is its orbit radius in units of the largest, w its angular speed, pr its radius in units. */
    const newPlanet = (i: number) => ({ r: 0, w: 0, a: L === 2 ? a0 + rng.random() * span : rng.random() * TAU,
      pr: 0.7 + rng.random() * 0.9, c: (sunC + 1 + i) % nc, ring: false,
      moons: Array.from({ length: rng.random() < 0.45 ? 1 + rng.int(2) : 0 }, (_, k) => ({ r: 2.4 + k * 1.3,
        w: (1 + rng.random() * 0.6) * (rng.random() < 0.2 ? -1 : 1), a: rng.random() * TAU,
        mr: 0.32 + rng.random() * 0.15 })) });
    let planets: ReturnType<typeof newPlanet>[] = [];
    let u = 8, cx = 0, cy = 0, R = 100, ky = 1, sunR = 10;

    /** n planets on fresh orbits, keeping the ones there were. */
    function build(n: number) {
      const old = planets;
      planets = Array.from({ length: n }, (_, i) => {
        const r = 0.12 + 0.88 * Math.pow((i + 1) / n, 1.1) - (rng.random() * 0.4) / n;
        // Inner planets faster, as in a real orrery's gear train, but outer ones still visibly move.
        return Object.assign(old[i] ?? newPlanet(i), { r, w: 0.5 * Math.pow(0.12 / r, 1.1) });
      });
      if (!old.length && n > 2) {
        const p = planets[1 + rng.int(n - 2)];
        Object.assign(p, { ring: true, pr: Math.max(p.pr, 1.2), moons: [] });
      }
    }

    return {
      lay() {
        u = clamp(Math.min(s.W, s.H) / 60, 5, 12);
        cx = s.W / 2; cy = s.H / 2; ky = 1;
        if (L === 0) {
          R = (s.W + s.H) / 4; sunR = 2.6 * u;
        } else if (L === 1) {
          ky = clamp(s.H / s.W * 0.5, 0.32, 0.8);
          R = Math.min(s.W * 0.49, s.H * 0.47 / ky); sunR = 2.8 * u;
        } else {
          cx = qx < 0 ? -0.1 * s.W : 1.1 * s.W; cy = qy < 0 ? -0.1 * s.H : 1.1 * s.H;
          R = Math.hypot(s.W * 1.1, s.H * 1.1) * 0.97; sunR = clamp(Math.min(s.W, s.H) * 0.13, 30, 110);
        }
        // One planet per this many units of R, within these bounds.
        const [per, lo, hi] = [[10, 4, 8], [9, 4, 8], [11, 5, 10]][L];
        build(clamp(Math.round(R / (per * u)), lo, hi));
      },
      step(dt) {
        for (const p of planets) {
          p.a += p.w * dt;
          if (L === 2 && p.a > a0 + span) p.a -= span;
          for (const m of p.moons) m.a += m.w * dt;
        }
      },
      draw() {
        const { ctx } = s;
        // Orbit rings, and a brighter arc trailing each planet.
        ctx.lineWidth = 1;
        ctx.strokeStyle = s.ink;
        ctx.globalAlpha = s.dark ? 0.17 : 0.22;
        ctx.beginPath();
        for (const p of planets) {
          ctx.moveTo(cx + p.r * R, cy);
          ctx.ellipse(cx, cy, p.r * R, p.r * R * ky, 0, 0, TAU);
        }
        ctx.stroke();
        ctx.lineWidth = 2;
        ctx.lineCap = 'round';
        for (const p of planets) {
          ctx.strokeStyle = s.colors[p.c];
          ctx.globalAlpha = s.dark ? 0.38 : 0.45;
          ctx.beginPath();
          ctx.ellipse(cx, cy, p.r * R, p.r * R * ky, 0, p.a - Math.min(0.9, 45 * u / (p.r * R)), p.a);
          ctx.stroke();
        }
        // Planets back to front, so in layout 1 the far ones pass behind the sun.
        const order = planets.map((p) => ({ p, z: Math.sin(p.a) })).sort((a, b) => a.z - b.z);
        const near = order.findIndex((o) => o.z > 0);
        order.forEach(({ p, z }, i) => {
          if (i === near) sun();
          planet(p, z);
        });
        if (near < 0) sun();
      },
    };

    /** The sun: a soft glow (dark flavour adds it as light), a disc, and the hub's spokes ring. */
    function sun() {
      const { ctx } = s;
      const g = sunR * (L === 2 ? 2.3 : 3.4);
      ctx.globalAlpha = s.dark ? 0.5 : 0.35;
      if (s.dark) ctx.globalCompositeOperation = 'lighter';
      ctx.drawImage(glow, cx - g, cy - g, g * 2, g * 2);
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = s.colors[sunC];
      ctx.globalAlpha = s.dark ? 0.45 : 0.5;
      disc(ctx, cx, cy, sunR);
      ctx.globalAlpha = s.dark ? 0.35 : 0.4;
      ctx.strokeStyle = s.colors[sunC];
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(cx, cy, sunR * 1.35, 0, TAU); ctx.stroke();
    }

    /** One planet on its arm, lit on the sunward half, with ring or moons. @param z depth, -1 far to 1 near */
    function planet(p: typeof planets[number], z: number) {
      const { ctx } = s;
      const x = cx + Math.cos(p.a) * p.r * R, y = cy + Math.sin(p.a) * p.r * R * ky;
      const depth = L === 1 ? 1 + 0.22 * z : 1, pr = p.pr * u * depth, col = s.colors[p.c];
      // The arm from the hub, with a pivot where it meets the planet.
      ctx.strokeStyle = s.ink;
      ctx.lineWidth = 1.5;
      ctx.globalAlpha = (s.dark ? 0.22 : 0.26) * (L === 1 ? 0.8 + 0.2 * z : 1);
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(x, y); ctx.stroke();
      if (p.ring) {
        ctx.strokeStyle = col;
        ctx.lineWidth = Math.max(1.5, pr * 0.25);
        ctx.globalAlpha = s.dark ? 0.4 : 0.45;
        ctx.beginPath(); ctx.ellipse(x, y, pr * 2, pr * 0.65, -0.35, 0, TAU); ctx.stroke();
      }
      const toSun = Math.atan2(cy - y, cx - x);
      ctx.fillStyle = col;
      ctx.globalAlpha = s.dark ? 0.24 : 0.28;
      disc(ctx, x, y, pr);
      ctx.globalAlpha = s.dark ? 0.5 : 0.55;
      ctx.beginPath(); ctx.arc(x, y, pr, toSun - TAU / 4, toSun + TAU / 4); ctx.fill();
      for (const m of p.moons) {
        const mr = m.r * pr;
        ctx.strokeStyle = col;
        ctx.lineWidth = 1;
        ctx.globalAlpha = s.dark ? 0.2 : 0.24;
        ctx.beginPath(); ctx.ellipse(x, y, mr, mr * ky, 0, 0, TAU); ctx.stroke();
        ctx.fillStyle = s.colors[(p.c + 2) % nc];
        ctx.globalAlpha = s.dark ? 0.5 : 0.55;
        disc(ctx, x + Math.cos(m.a) * mr, y + Math.sin(m.a) * mr * ky, Math.max(1.5, m.mr * u * depth));
      }
    }
  });
}
