// Honeycomb: colour pulses ripple through a faint hex grid in rings. Layouts: random drops; beacons
// sending rings in turn that brighten where they cross; bees leaving honey that slowly drains.

import { stage, TAU, clamp, byArea, smoothstep } from './stage.js';
import { softDot } from './paint.js';

const BAND = 1.25;   // a ring's half-width in cells: a cell takes about a second to light

export function start(host: HTMLElement, opts: import('./stage.js').StageOptions): () => void {
  return stage(host, opts, (s) => {
    const { rng, layout } = s;
    const nc = s.colors.length;
    // now is the pulses' clock, which warm-up runs ahead.
    let R = 24, cols = 0, rows = 0, n = 0, next = 0, now = 0;
    // Per cell: centre, axial coordinates, light and its colour, honey and its colour.
    let cx = new Float32Array(0), cy = cx, aq = new Int16Array(0), ar = aq;
    let lit = new Float32Array(0), hon = lit, col = new Uint8Array(0), hcol = col;
    let pulses: ReturnType<typeof pulse>[] = [];
    /** A bee on cell i (coming from cell `from`, u of the way there), hopping every `hop` s; n its hops. */
    const bees: Record<'i' | 'from' | 'u' | 'hop' | 'c' | 'n', number>[] = [];
    let beacons: Record<'i' | 'c' | 'ph', number>[] = [];
    let outline = new Path2D();
    const glow = softDot(s.colors[1 % nc], 64, [[0, 0.9], [0.4, 0.3], [1, 0]]);

    /** Cell index at offset column, row, or -1 off the grid. */
    const at = (c: number, r: number): number => (c < 0 || r < 0 || c >= cols || r >= rows ? -1 : r * cols + c);
    /** A cell well inside the screen. */
    const inner = (): number => at(1 + rng.int(Math.max(1, cols - 2)), 1 + rng.int(Math.max(1, rows - 2)));
    /** A ring spreading from cell i's axial q, r since time t0 at v cells a second, gone at `reach`. */
    const pulse = (i: number, t0: number, v: number, reach: number, c: number, a: number) =>
      ({ q: aq[i], r: ar[i], t0, v, reach, c, a });

    /** The six neighbours of cell i that are on the grid. */
    function around(i: number): number[] {
      const r = Math.floor(i / cols), c = i % cols, o = r & 1;
      return [at(c - 1, r), at(c + 1, r), at(c - 1 + o, r - 1), at(c + o, r - 1), at(c - 1 + o, r + 1),
        at(c + o, r + 1)].filter((j) => j >= 0);
    }

    /** Lights every cell from the pulses, the beacons and the honey. */
    function shade(): void {
      lit.fill(0);
      for (const p of pulses) {
        const f = (now - p.t0) * p.v;
        if (f < -BAND) continue;
        const fade = p.a * (1 - f / p.reach);
        for (let i = 0; i < n; i++) {
          const dq = aq[i] - p.q, dr = ar[i] - p.r;
          const d = (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;
          const x = (d - f) / BAND;
          if (x < -1 || x > 1) continue;
          const v = fade * (0.5 + 0.5 * Math.cos(x * Math.PI));
          if (layout === 1) {
            // Crossing rings add up; the colour is the brighter one's.
            if (v > lit[i] * 0.6) col[i] = p.c;
            lit[i] = Math.min(1, lit[i] + v);
          } else if (v > lit[i]) { lit[i] = v; col[i] = p.c; }
        }
      }
      for (const b of beacons) {
        const v = 0.55 + 0.25 * Math.sin(now * 0.8 + b.ph);
        if (v > lit[b.i]) { lit[b.i] = v; col[b.i] = b.c; }
      }
    }

    /** Adds the hexagon round x, y at radius r to path p, its corners rounded to float32. */
    function hex(p: CanvasPath, x: number, y: number, r: number): void {
      for (let k = 0; k < 6; k++) {
        const a = (k + 0.5) * Math.PI / 3, hx = Math.fround(x + Math.cos(a) * r), hy = Math.fround(y + Math.sin(a) * r);
        if (k) p.lineTo(hx, hy);
        else p.moveTo(hx, hy);
      }
      p.closePath();
    }

    /** Starts this variant's sources on a fresh grid, already running. */
    function seed(): void {
      pulses = [];
      beacons = [];
      bees.length = 0;
      if (layout === 0) {
        // A drop every ~1.7s; seed the last ten seconds' worth so the first frame is full.
        for (let t = -10; t < 0; t += 1.7) {
          pulses.push(pulse(inner(), now + t + rng.random(), 1.4, 10 + rng.random() * 5, rng.int(nc), 0.85));
        }
        next = now + 1;
      } else if (layout === 1) {
        const k = byArea(s, 260000, 2, 4);
        for (let j = 0; j < k; j++) {
          // Spread round the host: a ring of beacon spots, jittered.
          const a = j / k * TAU + rng.random() * 0.8;
          const c = clamp(Math.round(cols / 2 + Math.cos(a) * cols * 0.3), 0, cols - 1),
            r = clamp(Math.round(rows / 2 + Math.sin(a) * rows * 0.3), 0, rows - 1);
          beacons.push({ i: Math.max(0, at(c, r)), c: (j * 2 + rng.int(nc)) % nc, ph: rng.random() * TAU });
        }
        // Each beacon sends a ring every 7s, the beacons in turn.
        next = now;
        for (let t = -14; t < 0; t += 7) {
          beacons.forEach((b, j) =>
            pulses.push(pulse(b.i, now + t + j * 7 / beacons.length, 1.5, Math.max(cols, rows) * 0.65, b.c, 0.6)));
        }
      } else {
        const k = byArea(s, 200000, 2, 6);
        for (let j = 0; j < k; j++) {
          bees.push({ i: inner(), from: -1, u: 1, hop: 0.55 + rng.random() * 0.3, c: (j + rng.int(nc)) % nc,
            n: rng.int(6) });
        }
        // Fly a while, so honey and a ripple are already down.
        for (let j = 0; j < 160; j++) tick(0.1);
      }
    }

    /** Advances the sources by dt. */
    function tick(dt: number): void {
      now += dt;
      pulses = pulses.filter((p) => (now - p.t0) * p.v < p.reach + BAND);
      if (layout === 0 && now >= next) {
        pulses.push(pulse(inner(), now, 1.4, 10 + rng.random() * 5, rng.int(nc), 0.85));
        next = now + 1.4 + rng.random() * 0.8;
      } else if (layout === 1 && now >= next) {
        next = now + 7 / beacons.length;
        const b = beacons[Math.floor(now / (7 / beacons.length)) % beacons.length];
        pulses.push(pulse(b.i, now, 1.5, Math.max(cols, rows) * 0.65, b.c, 0.6));
      } else if (layout === 2) {
        for (let i = 0; i < n; i++) hon[i] = Math.max(0, hon[i] - dt / 14);
        for (const b of bees) {
          b.u += dt / b.hop;
          if (b.u < 1) continue;
          // Honey where it landed, then on to a neighbour, not straight back, steering clear of the edges.
          hon[b.i] = 1; hcol[b.i] = b.c;
          const opts = around(b.i).filter((j) => j !== b.from);
          const near = opts.filter((j) => cx[j] > R && cx[j] < s.W - R && cy[j] > R && cy[j] < s.H - R);
          const pick = near.length ? near : opts;
          b.from = b.i;
          b.i = pick[rng.int(pick.length)];
          b.u = 0;
          if (++b.n % 6 === 0) pulses.push(pulse(b.i, now, 2, 4, b.c, 0.55));
        }
      }
    }

    return {
      lay() {
        const r = clamp(Math.min(s.W, s.H) / 17, 18, 44);
        const c = Math.ceil(s.W / (r * Math.sqrt(3))) + 2, rw = Math.ceil(s.H / (r * 1.5)) + 2;
        if (r === R && c === cols && rw === rows && n) return;
        R = r; cols = c; rows = rw; n = cols * rows;
        cx = new Float32Array(n); cy = new Float32Array(n); aq = new Int16Array(n); ar = new Int16Array(n);
        lit = new Float32Array(n); hon = new Float32Array(n); col = new Uint8Array(n); hcol = new Uint8Array(n);
        const w = R * Math.sqrt(3);
        outline = new Path2D();
        for (let y = 0; y < rows; y++) {
          for (let x = 0; x < cols; x++) {
            const i = y * cols + x;
            cx[i] = (x - 0.5 + (y & 1) * 0.5) * w; cy[i] = (y - 0.5) * R * 1.5;
            aq[i] = x - (y - (y & 1)) / 2; ar[i] = y;
            hex(outline, cx[i], cy[i], R * 0.92);
          }
        }
        seed();
        shade();
      },
      step(dt) {
        tick(dt);
        shade();
      },
      draw() {
        const { ctx } = s;
        ctx.globalAlpha = s.dark ? 0.13 : 0.17;
        ctx.strokeStyle = s.ink;
        ctx.lineWidth = Math.max(1.5, R * 0.06);
        ctx.stroke(outline);
        const fa = s.dark ? 0.42 : 0.46;
        for (let i = 0; i < n; i++) {
          const h = layout === 2 ? hon[i] : 0, v = lit[i];
          if (h > 0.01) {
            // Honey: a cell fading and shrinking as it drains.
            const e = smoothstep(h);
            ctx.fillStyle = s.colors[hcol[i]];
            ctx.globalAlpha = fa * 0.85 * e;
            ctx.beginPath();
            hex(ctx, cx[i], cy[i], R * (0.55 + 0.33 * e));
            ctx.fill();
          }
          if (v < 0.01) continue;
          ctx.fillStyle = s.colors[col[i]];
          ctx.globalAlpha = fa * v;
          ctx.beginPath();
          hex(ctx, cx[i], cy[i], R * (layout === 1 ? 0.8 + 0.14 * v : 0.88));
          ctx.fill();
          // A rim brighter than the fill, so a lit cell reads as lit glass, not a blot.
          ctx.strokeStyle = s.colors[col[i]];
          ctx.globalAlpha = Math.min(1, fa * v * 1.4);
          ctx.stroke();
        }
        for (const b of bees) {
          // Glide from the last cell to this one, easing in and out.
          const u = Math.min(1, b.u), e = smoothstep(u);
          const f = b.from < 0 ? b.i : b.from;
          const x = cx[f] + (cx[b.i] - cx[f]) * e, y = cy[f] + (cy[b.i] - cy[f]) * e - Math.sin(u * Math.PI) * R * 0.35;
          const d = R * 0.9;
          if (s.dark) ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = s.dark ? 0.45 : 0.35;
          ctx.drawImage(glow, x - d, y - d, d * 2, d * 2);
          ctx.globalCompositeOperation = 'source-over';
          // The bee: two pale wings over a body pointing the way it flies.
          const a = Math.atan2(cy[b.i] - cy[f], cx[b.i] - cx[f]);
          ctx.globalAlpha = 0.35;
          ctx.fillStyle = s.ink;
          ctx.beginPath();
          const wx = Math.sin(a) * R * 0.12, wy = Math.cos(a) * R * 0.12;
          ctx.ellipse(x - wx, y + wy - R * 0.12, R * 0.16, R * 0.09, a + 0.9, 0, TAU);
          ctx.ellipse(x + wx, y - wy - R * 0.12, R * 0.16, R * 0.09, a - 0.9, 0, TAU);
          ctx.fill();
          ctx.globalAlpha = 0.62;
          ctx.fillStyle = s.colors[b.c];
          ctx.beginPath();
          ctx.ellipse(x, y, R * 0.26, R * 0.15, a, 0, TAU);
          ctx.fill();
        }
      },
    };
  });
}
