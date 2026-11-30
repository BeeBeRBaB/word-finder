// Zen garden: raked sand round ringed stones, a rake cutting fresh grooves as old ones smooth away.
// Layouts: straight rows, as in a temple garden; rippling wave rows; sweeping arcs off one corner.

import { stage, TAU, clamp, byArea } from './stage.js';
import { offscreen } from './paint.js';

const TINES = 5;

export function start(host: HTMLElement, opts: import('./stage.js').StageOptions): () => void {
  return stage(host, opts, (s) => {
    const { rng, layout } = s;
    const C = s.colors.length;
    const first = rng.int(C);
    // Stones in host fractions with a shape each, so a resize keeps the same garden.
    const seeds = Array.from({ length: 6 }, () => ({ u: rng.random(), v: rng.random(), r: 0.75 + rng.random() * 0.5,
      pts: Array.from({ length: 9 }, () => 0.8 + rng.random() * 0.3), c: rng.int(C) }));
    const phase = rng.random() * TAU;
    /** A stone's ring of radii, pts, is seeded, so a resize keeps its shape. */
    const stone = (x: number, y: number, r: number, q: typeof seeds[number]) => ({ x, y, r, pts: q.pts, c: q.c });
    type Pass = ReturnType<typeof pass>;
    let stones: ReturnType<typeof stone>[] = [];
    let passes: Pass[] = [];
    let m = 1, sp = 6, zone = 1, cur = 0, dist = 0, speed = 100, cycle = 1, T = 0;
    // The settled grooves at device pixels, repainted only when a pass is done (too slow per frame).
    let cache = offscreen(1)[0];

    /** Places the stones, apart from each other, for the current size. */
    function place(): void {
      const n = byArea(s, 260000, 2, 6);
      stones = [];
      for (const q of seeds) {
        const r = m * 0.045 * q.r, x = (0.08 + q.u * 0.84) * s.W, y = (0.1 + q.v * 0.8) * s.H;
        if (stones.length < n && !stones.some((t) => Math.hypot(t.x - x, t.y - y) < zone * 2 + t.r + r)) {
          stones.push(stone(x, y, r, q));
        }
      }
      // Too crowded for the seeded spots (a small host): fall back to a diagonal.
      if (!stones.length) stones.push(stone(s.W * 0.3, s.H * 0.3, m * 0.045, seeds[0]));
    }

    /** Whether a groove shows at x, y: near the host and, with clip, outside the stones' rings. */
    const shows = (x: number, y: number, clip: boolean) => x > -20 && x < s.W + 20 && y > -20 && y < s.H + 20
      && (!clip || stones.every((t) => Math.hypot(x - t.x, y - t.y) > t.r + zone));

    /** Builds one pass from its tines' sample points: on marks the ones shown, cum the length along its
     * middle to each, and at when it was last raked. @param clip whether rows stop short of the stones' rings */
    function pass(xy: Float32Array[], straight: boolean, clip: boolean) {
      const n = xy[0].length / 2, mid = xy[(TINES - 1) / 2];
      const on = xy.map((a) => Uint8Array.from({ length: n }, (_, i) => shows(a[i * 2], a[i * 2 + 1], clip) ? 1 : 0));
      const cum = new Float32Array(n);
      for (let i = 1; i < n; i++) cum[i] = cum[i - 1]
        + Math.hypot(mid[i * 2] - mid[i * 2 - 2], mid[i * 2 + 1] - mid[i * 2 - 1]);
      const p = { xy, on, cum, n, len: cum[n - 1], straight, path: new Path2D(), at: 0 };
      trace(p.path, p, n);
      return p;
    }

    /** Adds pass p's grooves up to sample `upto` to `ctx`. */
    function trace(ctx: Path2D|CanvasRenderingContext2D, p: Pass, upto: number): void {
      for (let k = 0; k < TINES; k++) {
        const a = p.xy[k], o = p.on[k];
        let open = false;
        for (let i = 0; i <= upto; i++) {
          // A straight run is one line from its first point to its last.
          const inside = i < upto && o[i] > 0;
          if (inside && !open) ctx.moveTo(a[i * 2], a[i * 2 + 1]);
          else if (inside && !p.straight) ctx.lineTo(a[i * 2], a[i * 2 + 1]);
          else if (!inside && open && p.straight) ctx.lineTo(a[i * 2 - 2], a[i * 2 - 1]);
          open = inside;
        }
      }
    }

    /** The point at angle th, r from cx, cy. */
    const around = (cx: number, cy: number, r: number, th: number) => [cx + Math.cos(th) * r, cy + Math.sin(th) * r];

    /** TINES sample arrays of n points, point i of tine k at f(k, i). */
    const tines = (n: number, f: (k: number, i: number) => number[]) => Array.from({ length: TINES }, (_, k) => {
      const a = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) [a[i * 2], a[i * 2 + 1]] = f(k, i);
      return a;
    });

    /** Lays out every pass: the rings round each stone, then the rows. */
    function build(): void {
      m = Math.min(s.W, s.H);
      sp = clamp(m * 0.012, 5, 10);
      zone = sp * (TINES * 2 + 1.5);
      place();
      passes = [];
      const step = clamp(m * 0.014, 9, 16);  // sample spacing along curves, in px
      stones.forEach((t, si) => {
        for (let q = 0; q < 2; q++) {
          const R = t.r + sp * (1 + q * TINES), n = Math.ceil(TAU * (R + sp * TINES) / step) + 1, dir = si % 2 ? -1 : 1;
          passes.push(pass(tines(n, (k, i) => around(t.x, t.y, R + (k + 0.5) * sp, dir * i / (n - 1) * TAU)),
            false, false));
        }
      });
      const P = sp * TINES;
      if (layout === 2) {
        // Arcs about a centre beyond the lower-left corner, sampled across the host.
        const qx = -s.W * 0.12, qy = s.H * 1.12;
        const r0 = Math.max(0, qy - s.H - P), r1 = Math.hypot(s.W - qx, qy);
        let row = 0;
        for (let r = r0; r < r1; r += P, row++) {
          const n = Math.max(8, Math.ceil(r * Math.PI / 2 / step) + 1), back = row % 2 === 1;
          passes.push(pass(tines(n, (k, i) =>
            around(qx, qy, r + (k + 0.5) * sp, -Math.PI / 2 * (back ? 1 - i / (n - 1) : i / (n - 1)))), false, true));
        }
      } else {
        const lam = clamp(m * 0.45, 160, 420), amp = P * 0.55, x0 = -20, x1 = s.W + 20;
        const n = layout === 0 ? Math.ceil((x1 - x0) / 4) + 1 : Math.ceil((x1 - x0) / step) + 1;
        for (let row = 0; row * P < s.H + P; row++) {
          const back = row % 2 === 1, y0 = row * P - P * 0.3;
          passes.push(pass(tines(n, (k, i) => {
            const x = x0 + (x1 - x0) * (back ? 1 - i / (n - 1) : i / (n - 1));
            return [x, y0 + (k + 0.5) * sp + (layout === 1 ? amp * Math.sin(x / lam * TAU + phase) : 0)];
          }), layout === 0, true));
        }
      }
      speed = clamp(m * 0.2, 80, 170);
      cycle = passes.reduce((t, p) => t + p.len, 0) / speed;
    }

    /** Ages the passes as if the rake had been at work for a whole cycle up to pass `cur`. */
    function warm(): void {
      let age = 0;
      for (let k = 1; k < passes.length; k++) {
        const p = passes[(cur - k + passes.length) % passes.length];
        p.at = T - age;
        age += p.len / speed;
      }
      passes[cur].at = T - age;
    }

    /** How strongly a pass done `age` seconds ago still shows. */
    const fade = (age: number): number => { const u = clamp(age / cycle, 0, 1); return 1 - 0.8 * u * u; };

    /** Paints the stones' shadows and every pass's grooves into the cache. */
    function settle(): void {
      const [cv, g] = offscreen(s.cv.width, s.cv.height);
      cache = cv;
      if (!g) return;
      g.setTransform(s.dpr, 0, 0, s.dpr, 0, 0);
      g.fillStyle = s.dark ? '#000' : '#5a4a3a';
      g.globalAlpha = s.dark ? 0.3 : 0.14;
      for (const t of stones) blob(g, t.x + t.r * 0.15, t.y + t.r * 0.22, t.r * 1.05, t.pts);
      pen(g);
      for (let i = 0; i < passes.length; i++) {
        g.globalAlpha = groove() * fade(T - passes[i].at) * (i === cur ? 0.6 : 1);
        g.stroke(passes[i].path);
      }
    }

    /** Sets g up to stroke grooves. */
    const pen = (g: CanvasRenderingContext2D) =>
      Object.assign(g, { strokeStyle: s.colors[first], lineWidth: 1.5, lineJoin: 'bevel' });

    /** The grooves' full strength. */
    const groove = (): number => (s.dark ? 0.4 : 0.48);

    return {
      lay() {
        const laid = passes.length > 0, frac = laid ? cur / passes.length : rng.random();
        build();
        cur = Math.min(passes.length - 1, Math.floor(frac * passes.length));
        dist = laid ? 0 : passes[cur].len * (0.3 + rng.random() * 0.4);
        warm();
        settle();
      },
      step(dt) {
        T += dt;
        dist += speed * dt;
        const p = passes[cur];
        if (dist >= p.len) {
          p.at = T;
          dist = 0;
          cur = (cur + 1) % passes.length;
          settle();
        }
      },
      draw() {
        const { ctx } = s;
        // Stones' shadows and the settled grooves, then the fresh ones, then the stones.
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(cache, 0, 0);
        ctx.setTransform(s.dpr, 0, 0, s.dpr, 0, 0);
        pen(ctx);
        // The pass being raked: fresh grooves behind the rake.
        const p = passes[cur];
        let upto = 0;   // the sample the rake has reached
        while (upto < p.n - 1 && p.cum[upto + 1] <= dist) upto++;
        ctx.globalAlpha = groove();
        ctx.beginPath();
        trace(ctx, p, upto + 1);
        ctx.stroke();
        for (const t of stones) {
          ctx.fillStyle = s.colors[t.c];
          ctx.globalAlpha = s.dark ? 0.42 : 0.5;
          blob(ctx, t.x, t.y, t.r, t.pts);
          ctx.globalAlpha = s.dark ? 0.16 : 0.22;
          ctx.fillStyle = s.dark ? '#fff' : '#fffaf0';
          blob(ctx, t.x - t.r * 0.18, t.y - t.r * 0.2, t.r * 0.55, t.pts);
        }
        // The rake: a bar across its pass with a handle trailing behind it.
        const a = p.xy[0], b = p.xy[TINES - 1], j = Math.min(upto + 1, p.n - 1);
        const ax = a[j * 2], ay = a[j * 2 + 1], bx = b[j * 2], by = b[j * 2 + 1];
        const mid = p.xy[(TINES - 1) / 2], i0 = Math.max(0, j - 3);
        let dx = mid[j * 2] - mid[i0 * 2], dy = mid[j * 2 + 1] - mid[i0 * 2 + 1];
        const dl = Math.hypot(dx, dy) || 1; dx /= dl; dy /= dl;
        const cx = (ax + bx) / 2, cy = (ay + by) / 2, ex = (bx - ax) * 0.18, ey = (by - ay) * 0.18;
        const wood = s.colors[(first + 1) % C], hl = m * 0.16;
        ctx.globalAlpha = s.dark ? 0.6 : 0.65;
        ctx.strokeStyle = wood;
        ctx.lineWidth = clamp(sp * 0.7, 3, 6);
        ctx.beginPath();
        ctx.moveTo(ax - ex, ay - ey); ctx.lineTo(bx + ex, by + ey);
        ctx.moveTo(cx, cy); ctx.lineTo(cx - dx * hl + dy * hl * 0.12, cy - dy * hl - dx * hl * 0.12);
        ctx.stroke();
      },
    };
  });
}

/** Fills a smooth stone shape through its radii. */
function blob(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, pts: number[]): void {
  const n = pts.length;
  const at = (i: number) => {
    const a = (i % n) / n * TAU, q = pts[i % n] * r;
    return [x + Math.cos(a) * q * 1.15, y + Math.sin(a) * q * 0.9];
  };
  ctx.beginPath();
  const [x0, y0] = at(0), [x1, y1] = at(1);
  ctx.moveTo((x0 + x1) / 2, (y0 + y1) / 2);
  for (let i = 1; i <= n; i++) {
    const [px, py] = at(i), [qx, qy] = at(i + 1);
    ctx.quadraticCurveTo(px, py, (px + qx) / 2, (py + qy) / 2);
  }
  ctx.fill();
}
