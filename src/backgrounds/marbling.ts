// Marbling: drops spread on a bath and a comb or stylus drags them (Jaffer's area-keeping maps).
// Layouts: stone drops combed into chevrons; bullseyes twisted into spirals; rows of drops waved.

import { stage, TAU, clamp, smoothstep as ease } from './stage.js';

/** one stage of the work, applied from progress a to b */
type Move = {dur:number, run:(a:number, b:number) => void};

const PIXELS = 500000;  // most backing pixels: the fills overlap, so it is drawn soft and scaled up
const EDGE = 10;        // longest outline edge on the page, CSS px, before it is split
const FAR = 40;         // the same off the page
const NEAR = 3;         // shortest edge kept

export function start(host: HTMLElement, opts: import('./stage.js').StageOptions): () => void {
  return stage(host, opts, (s) => {
    const { rng, layout, ctx } = s;
    const nc = s.colors.length;
    // Drop outlines, x, y pairs in CSS px; colour c (nc: bare paper).
    const polys: {c:number, p:number[]}[] = [];
    const queue: Move[] = [];
    let bg = -1, last = 0, prog = 0, lastW = 0, lastH = 0;
    // Ink laid opaque in order, so later drops cover earlier ones; the canvas as a whole is see-through.
    s.cv.style.opacity = s.dark ? '0.3' : '0.34';

    const rest = (dur: number): Move => ({ dur, run() {} });

    /** A move easing `amt` in over dur, f shifting every ink point i of p by its share d. */
    const warp = (dur: number, amt: number, f: (p: number[], i: number, d: number) => void): Move => ({ dur, run(a, b) {
      const d = amt * (ease(b) - ease(a));
      for (const q of polys) for (let i = 0; i < q.p.length; i += 2) f(q.p, i, d);
    } });

    /** A drop of radius R spreading at x, y, in a colour unlike the last drop's (bare paper is one). */
    function drop(x: number, y: number, R: number, dur: number): Move {
      last = (last + 1 + rng.int(nc)) % (nc + 1);
      const own = { c: last, p: [] as number[] };
      // Pushes all ink out from x, y (the drop's own old outline too, then redrawn).
      const spread = warp(dur, R * R, (p, i, d) => {
        const dx = p[i] - x, dy = p[i + 1] - y, f = Math.sqrt(1 + d / (dx * dx + dy * dy || 1e-6));
        p[i] = x + dx * f; p[i + 1] = y + dy * f;
      });
      return { dur, run(a, b) {
        if (!polys.includes(own)) polys.push(own);
        spread.run(a, b);
        const r = R * Math.sqrt(ease(b)), k = Math.max(24, Math.ceil(TAU * r / EDGE));
        own.p = [];
        for (let i = 0; i < k; i++) own.p.push(x + Math.cos(i * TAU / k) * r, y + Math.sin(i * TAU / k) * r);
      } };
    }

    /** A tool drawn along (mx, my): ink moves along it by g of its place across and the move's share d. */
    const drag = (mx: number, my: number, amt: number, dur: number, g: (u: number, d: number) => number): Move =>
      warp(dur, amt, (p, i, d) => {
        const v = g(p[i + 1] * mx - p[i] * my, d);
        p[i] += v * mx; p[i + 1] += v * my;
      });

    /** Queues the variant's next round of drops and combing. */
    function plan(): void {
      const m0 = Math.min(s.W, s.H);
      if (layout === 0) {
        const k = clamp(Math.round(s.W * s.H / (m0 * m0 * 0.1)), 9, 16);
        for (let i = 0; i < k; i++) queue.push(drop(s.W * (0.05 + rng.random() * 0.9),
          s.H * (0.05 + rng.random() * 0.9), m0 * (0.1 + rng.random() * 0.1), 1.3), rest(0.2));
        const S = clamp(m0 * 0.09, 32, 100), off = rng.random() * S, z = m0 * 0.16, lam = S * 0.35;
        const [mx, my] = rng.random() < 0.5 ? [1, 0] : [0, 1];
        // A comb of tines S apart dragging ink z px near each tine, then back between them.
        const comb = (sign: number, o: number): Move => drag(sign * mx, sign * my, z, 6, (u, d) => {
          const m = (((u - o) % S) + S) % S;
          return d * lam / (Math.min(m, S - m) + lam);
        });
        queue.push(rest(1), comb(1, off), rest(1), comb(-1, off + S / 2), rest(2));
      } else if (layout === 1) {
        const x = s.W * (0.12 + rng.random() * 0.76), y = s.H * (0.12 + rng.random() * 0.76);
        const k = 6 + rng.int(4);
        for (let i = 0; i < k; i++) queue.push(drop(x, y, m0 * (0.06 + rng.random() * 0.05), 1.1), rest(0.15));
        const lam = m0 * 0.22, l2 = lam * lam;
        // A stylus turned at x, y: ink turns by up to its angle, less with distance.
        queue.push(rest(0.8), warp(8, rng.sign() * (2.2 + rng.random() * 1.5), (p, i, da) => {
          const dx = p[i] - x, dy = p[i + 1] - y, t = da * l2 / (dx * dx + dy * dy + l2);
          const c = Math.cos(t), sn = Math.sin(t);
          p[i] = x + dx * c - dy * sn; p[i + 1] = y + dx * sn + dy * c;
        }), rest(2));
      } else {
        const rows = 2 + rng.int(2);
        for (let r = 0; r < rows; r++) {
          const y = s.H * (r + 0.2 + rng.random() * 0.6) / rows, k = clamp(Math.round(s.W / (m0 * 0.24)), 3, 9);
          for (let i = 0; i < k; i++) queue.push(drop(s.W * (i + 0.5) / k, y, m0 * (0.08 + rng.random() * 0.05), 0.9),
            rest(0.1));
        }
        const wave = (mx: number, my: number, A: number, L: number, ph: number): Move =>
          drag(mx, my, A, 5, (u, d) => d * Math.sin(TAU * u / L + ph));
        queue.push(rest(1), wave(1, 0, m0 * 0.08, m0 * 0.35, rng.random() * TAU), rest(1),
          wave(0, 1, m0 * 0.06, m0 * 0.3, rng.random() * TAU), rest(2));
      }
    }

    /** Splits stretched edges and merges crowded points, drops outlines that left the page, and
     * turns one that now holds the whole page into the background. */
    function tidy(): void {
      const x0 = -FAR, y0 = -FAR, x1 = s.W + FAR, y1 = s.H + FAR;
      /** The longest edge kept from x, y. */
      const lim = (x: number, y: number): number => x > 0 && y > 0 && x < s.W && y < s.H ? EDGE : FAR;
      for (let j = polys.length - 1; j >= 0; j--) {
        const q = polys[j], p = q.p, n = p.length;
        let need = false, inside = false, lx = Infinity, ly = Infinity, hx = -Infinity, hy = -Infinity;
        for (let i = 0; i < n; i += 2) {
          const x = p[i], y = p[i + 1], e2 = (p[(i + 2) % n] - x) ** 2 + (p[(i + 3) % n] - y) ** 2;
          inside ||= x > x0 && y > y0 && x < x1 && y < y1;
          lx = Math.min(lx, x); hx = Math.max(hx, x); ly = Math.min(ly, y); hy = Math.max(hy, y);
          need ||= e2 > lim(x, y) ** 2 || e2 < NEAR * NEAR;
        }
        if (!inside) {
          if (hx < x0 || lx > x1 || hy < y0 || ly > y1) { polys.splice(j, 1); continue; }
          if (lx < x0 && hx > x1 && ly < y0 && hy > y1 && contains(p, s.W / 2, s.H / 2)) {
            bg = q.c; polys.splice(0, j + 1); break;
          }
        }
        if (!need) continue;
        const out: number[] = [];
        for (let i = 0; i < n; i += 2) {
          const x = p[i], y = p[i + 1], nx = p[(i + 2) % n], ny = p[(i + 3) % n];
          const k = out.length;
          if (k && (out[k - 2] - x) ** 2 + (out[k - 1] - y) ** 2 < NEAR * NEAR) continue;
          out.push(x, y);
          const parts = Math.ceil(Math.hypot(nx - x, ny - y) / lim(x, y));
          for (let t = 1; t < parts; t++) out.push(x + (nx - x) * t / parts, y + (ny - y) * t / parts);
        }
        q.p = out;
        if (out.length < 6) polys.splice(j, 1);
      }
    }

    function advance(dt: number): void {
      if (!queue.length) plan();
      const mv = queue[0], to = Math.min(1, prog + dt / mv.dur);
      mv.run(prog, to);
      prog = to < 1 ? to : 0;
      if (to >= 1) queue.shift();
      tidy();
    }

    return {
      lay() {
        // Soft on purpose: at most PIXELS backing pixels, the browser scales the canvas up.
        s.dpr = Math.min(s.dpr, Math.sqrt(PIXELS / (s.W * s.H)));
        s.cv.width = Math.round(s.W * s.dpr); s.cv.height = Math.round(s.H * s.dpr);
        const dx = (s.W - lastW) / 2, dy = (s.H - lastH) / 2;
        // A bath already worked for a while, so the first picture is a finished pattern.
        if (!lastW) for (let i = 0; i < 500; i++) advance(0.15);
        else for (const q of polys) for (let i = 0; i < q.p.length; i += 2) { q.p[i] += dx; q.p[i + 1] += dy; }
        lastW = s.W; lastH = s.H;
      },
      step: advance,
      draw() {
        if (bg >= 0 && bg < nc) {
          ctx.fillStyle = s.colors[bg];
          ctx.fillRect(0, 0, s.W, s.H);
        }
        for (const { c, p } of polys) {
          // Bare paper is cut out of what lies beneath.
          ctx.globalCompositeOperation = c < nc ? 'source-over' : 'destination-out';
          ctx.fillStyle = s.colors[c] ?? '#000';
          ctx.beginPath();
          for (let i = 0; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]);
          ctx.fill();
        }
        ctx.globalCompositeOperation = 'source-over';
      },
      stop() { s.cv.style.opacity = ''; },
    };
  });
}

/** Whether x, y is inside the outline (even-odd). */
function contains(p: number[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    if ((p[i + 1] > y) !== (p[j + 1] > y)
      && x < (p[j] - p[i]) * (y - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) inside = !inside;
  }
  return inside;
}
