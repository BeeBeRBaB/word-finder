// Embers: sparks rise on warm air, cooling and dimming as they climb. Layouts: one to three
// campfires; a bed of coals in a gusting crosswind; an updraft whose eddies curl them into loops.

import { stage, TAU, clamp, byArea } from './stage.js';
import { disc, offscreen, softDot } from './paint.js';

export function start(host: HTMLElement, opts: import('./stage.js').StageOptions): () => void {
  return stage(host, opts, (s) => {
    const { rng, layout } = s;
    const glows = s.colors.map((c) => softDot(c, 64, [[0, 1], [0.2, 0.7], [0.55, 0.18], [1, 0]]));
    const sparks = s.colors.map(spark);
    const embers: ReturnType<typeof launch>[] = [];
    const eddies: ReturnType<typeof eddy>[] = [];
    let fires: number[] = [];
    let R = 1;
    // The wind's side for the coal bed.
    const side = rng.sign();

    /** A random value that clusters round 0, in -1..1. */
    const bell = (): number => rng.random() + rng.random() - 1;

    /** An eddy: s its spin (signed), k its radius. */
    const eddy = () => ({ x: rng.random() * s.W, y: rng.random() * s.H, s: rng.sign() * (170 + rng.random() * 90) * R,
      k: (100 + rng.random() * 90) * R });

    /** A spark launched from the bottom; mx, my is its last move, set by its first step. */
    function launch() {
      let x, vx = 0;
      if (layout === 0) {
        x = fires[rng.int(fires.length)] + bell() * 60 * R;
        vx = bell() * 26 * R;
      }
      // Upwind of the screen too, so the stream fills it.
      else if (layout === 1) x = rng.random() * (s.W + s.H * 0.8) - (side > 0 ? s.H * 0.8 : 0);
      else x = rng.random() * s.W;
      const y = s.H + 6 + rng.random() * 10, up = (layout === 0 ? 46 : 34) * R * (0.7 + rng.random() * 0.7);
      // f is under one beat a second: a slow shimmer, never a flicker.
      return { x, y, vx, vy: -up, mx: 0, my: -1, up, age: 0,
        dur: clamp((0.6 + rng.random() * 0.65) * s.H / up, 3, 22), r: (1.5 + rng.random() * 1.8) * R,
        c: rng.int(glows.length), ph: rng.random() * TAU, f: 0.35 + rng.random() * 0.5 };
    }

    function step(dt: number): void {
      for (const k of eddies) {
        k.y -= 22 * R * dt;
        if (k.y < -k.k) { k.y = s.H + k.k; k.x = rng.random() * s.W; k.s = -k.s; }
      }
      for (const e of embers) {
        e.age += dt;
        if (e.age < 0) continue;
        let tx = 0, ty = 0;
        if (layout === 0) {
          tx = e.vx + Math.sin(s.t * 0.7 + e.ph) * 10 * R;
          e.vx *= 1 - 0.15 * dt;
        } else if (layout === 1) {
          // Gusts: the wind swells and eases over several seconds, a little stronger higher up.
          const gust = 0.6 + 0.4 * Math.sin(s.t * 0.21 + e.y * 0.003) * Math.sin(s.t * 0.13 + 1.3);
          tx = side * (28 + 42 * gust) * R * (1.2 - 0.5 * e.y / s.H);
          e.vx += (tx - e.vx) * Math.min(1, dt * 1.2);
          tx = e.vx;
        } else {
          for (const k of eddies) {
            const dx = e.x - k.x, dy = e.y - k.y, d2 = (dx * dx + dy * dy) / (k.k * k.k);
            if (d2 > 6) continue;
            const f = k.s * Math.exp(-d2) / k.k;
            tx -= dy * f;
            ty += dx * f;
          }
        }
        // Buoyancy fades as the spark cools; drag pulls its climb towards that.
        e.vy += (-e.up * (1 - 0.55 * (e.age / e.dur)) - e.vy) * Math.min(1, dt * 1.5);
        e.mx = tx; e.my = e.vy + ty;
        e.x += e.mx * dt;
        e.y += e.my * dt;
        if (e.age > e.dur || e.y < -20 || e.x < -s.H || e.x > s.W + s.H) Object.assign(e, launch());
      }
    }

    return {
      lay() {
        const cold = !embers.length;
        R = clamp(Math.min(s.W, s.H) / 700, 0.8, 1.4);
        const nf = clamp(Math.round(s.W / 650), 1, 3);
        fires = Array.from({ length: nf }, (_, i) => s.W * (i + 0.5 + bell() * 0.15) / nf);
        const ne = byArea(s, 220000, 3, 10);
        while (eddies.length < ne) eddies.push(eddy());
        eddies.length = ne;
        const n = clamp(Math.round(s.W * s.H / (layout === 0 ? 8000 : 6500)), 60, 230);
        while (embers.length < n) {
          const e = launch();
          // Staggered starts, so they don't rise as one front.
          e.age = -rng.random() * e.dur;
          embers.push(e);
        }
        embers.length = n;
        // Run the air for a while so the first frame (all of reduced motion) is mid-flow.
        if (cold) for (let i = 0; i < 240; i++) step(1 / 15);
      },
      step,
      draw() {
        const { ctx } = s;
        if (s.dark) ctx.globalCompositeOperation = 'lighter';
        // The source's warmth along the bottom, breathing over several seconds.
        const breathe = 0.5 + 0.5 * Math.sin(s.t * 0.45);
        if (layout === 0) {
          fires.forEach((fx, i) => {
            ctx.globalAlpha = (s.dark ? 0.22 : 0.18) + 0.06 * breathe;
            const w = 220 * R, h = 120 * R;
            ctx.drawImage(glows[i % glows.length], fx - w, s.H - h * 0.8, w * 2, h * 2);
          });
        } else {
          ctx.globalAlpha = (s.dark ? 0.12 : 0.1) + 0.03 * breathe;
          const w = 220 * R, n = Math.ceil(s.W / w) + 1;
          for (let i = 0; i < n; i++) {
            ctx.drawImage(glows[i % glows.length], i * w - w, s.H - 50 * R, w * 2, 110 * R);
          }
        }
        for (const e of embers) {
          if (e.age <= 0) continue;
          const u = e.age / e.dur, heat = 1 - u * u;
          ctx.globalAlpha = Math.min(1, e.age / 0.6) * heat * (s.dark ? 0.9 : 0.75)
            * (0.75 + 0.25 * Math.sin(s.t * e.f * TAU + e.ph));
          // The spark sprite turned to face along its path, its tail behind it.
          const vx = e.mx, vy = e.my, sp = Math.hypot(vx, vy) || 1;
          const k = e.r * (0.5 + 0.5 * heat) / 3 * s.dpr, ux = vx / sp * k, uy = vy / sp * k;
          ctx.setTransform(-uy, ux, -ux, -uy, e.x * s.dpr, e.y * s.dpr);
          ctx.drawImage(sparks[e.c], -16, -16);
        }
        ctx.setTransform(s.dpr, 0, 0, s.dpr, 0, 0);
      },
    };
  });
}

/** A spark heading up its sprite: a hot head at (16, 16) with a halo and a tail tapering down
 * behind it, drawn at a head radius of 3. */
function spark(color: string): HTMLCanvasElement {
  const [c, g] = offscreen(32, 64);
  if (!g) return c;
  /** `grad` through [offset, alpha] stops of black. */
  const black = (grad: CanvasGradient, stops: number[][]) => {
    for (const [o, a] of stops) grad.addColorStop(o, `rgba(0,0,0,${a})`);
    return grad;
  };
  g.fillStyle = black(g.createRadialGradient(16, 16, 0, 16, 16, 16), [[0, 0.55], [0.4, 0.18], [1, 0]]);
  g.fillRect(0, 0, 32, 32);
  g.fillStyle = black(g.createLinearGradient(0, 16, 0, 36), [[0, 0.9], [1, 0]]);
  g.beginPath();
  g.moveTo(13.2, 16); g.lineTo(16, 36); g.lineTo(18.8, 16);
  g.fill();
  g.fillStyle = '#000';
  disc(g, 16, 16, 3);
  // Tint what was drawn, keeping its alpha.
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = color;
  g.fillRect(0, 0, 32, 64);
  return c;
}
