// Spider web: a spider spins an orb web as a real one does, dew gathers, and it fades. Layouts: one
// large web moored to the edges; a few small staggered webs; a web swaying from a branch.

import { stage, TAU, clamp, byArea, mix } from './stage.js';
import { softDot } from './paint.js';
import { makeRng } from '../rng.js';

export function start(host: HTMLElement, opts: import('./stage.js').StageOptions): () => void {
  return stage(host, opts, (s) => {
    const { layout, rng, ctx } = s;
    const webs: ReturnType<typeof spec>[] = [];
    type Geo = ReturnType<typeof build>;
    let geos: Geo[] = [];
    const thread = s.colors[0], body = s.dark ? s.colors[1 % s.colors.length] : s.ink;
    const branchColor = s.colors[2 % s.colors.length];
    const dews = s.colors.map((c) => softDot(c, 32, [[0, 1], [0.35, 0.85], [0.45, 0.3], [1, 0]]));
    const branchY = () => Math.max(18, s.H * 0.05);

    /** A web's geometry in px for the current size, from its seed. */
    function build(w: ReturnType<typeof spec>) {
      const r = makeRng(w.seed), R = w.rf * Math.min(s.W, s.H);
      const x = w.hx * s.W, y = layout === 2 ? branchY() + R * 1.25 : w.hy * s.H;
      // Frame: an irregular polygon round the hub, each corner moored away from the hub: to the
      // host's edge (one web), up to the branch, or a short way out.
      const k = 5 + r.int(3), turn = r.random() * TAU, frame: number[][] = [], moor: number[][] = [];
      for (let i = 0; i < k; i++) {
        const a = turn + (i + (r.random() - 0.5) * 0.5) * TAU / k, d = R * (0.92 + r.random() * 0.22);
        const fx = x + Math.cos(a) * d, fy = y + Math.sin(a) * d, dx = fx - x, dy = fy - y;
        const ux = dx / Math.hypot(dx, dy), uy = dy / Math.hypot(dx, dy);
        frame.push([fx, fy]);
        if (layout === 2 && dy < 0) moor.push([fx + dx * 0.2, branchY()]);
        else if (layout === 0) {
          const t = Math.min(ux > 0 ? (s.W - fx) / ux : ux < 0 ? -fx / ux : 1e9,
            uy > 0 ? (s.H - fy) / uy : uy < 0 ? -fy / uy : 1e9);
          moor.push([fx + ux * t, fy + uy * t]);
        } else moor.push([fx + ux * R * 0.45, fy + uy * R * 0.45]);
      }
      // Radials [ux, uy, length]: evenly round with a little jitter, each out to where it meets the frame.
      const n = clamp(Math.round(R / 14), 14, 24), spokes: number[][] = [];
      for (let i = 0; i < n; i++) {
        const a = turn + (i + (r.random() - 0.5) * 0.3) * TAU / n, ux = Math.cos(a), uy = Math.sin(a);
        let best = R;
        for (let j = 0; j < k; j++) {
          const [ax, ay] = frame[j], [bx, by] = frame[(j + 1) % k];
          const ex = bx - ax, ey = by - ay, den = ux * ey - uy * ex;
          if (Math.abs(den) < 1e-9) continue;
          const t = ((ax - x) * ey - (ay - y) * ex) / den, u = ((ax - x) * uy - (ay - y) * ux) / den;
          if (t > 0 && u >= 0 && u <= 1) best = Math.min(best, t);
        }
        spokes.push([ux, uy, best]);
      }
      /** Points round the radials in turn, the i-th at fraction f(i) of len(radial) out. */
      const coil = (last: number, len: (sp: number) => number, f: (i: number) => number) => {
        const pts = [];
        for (let i = 0; i <= last; i++) {
          pts.push([x + spokes[i % n][0] * len(i % n) * f(i), y + spokes[i % n][1] * len(i % n) * f(i)]);
        }
        return pts;
      };
      // Capture spiral from near the rim inward, one point per radial crossed; the hub a few tight turns.
      const f0 = 0.93, f1 = 0.2, steps = Math.round((f0 - f1) * R / clamp(R / 11, 8, 26) * n);
      const spiral = coil(steps, (sp) => spokes[sp][2], (i) => f0 - (f0 - f1) * i / steps);
      const hub = coil(n * 3, () => R, (i) => 0.04 + 0.1 * i / (n * 3));
      // Dew on about a third of the spiral's crossings.
      const beads = [];
      for (const [bx, by] of spiral) {
        if (r.random() < 0.34) {
          beads.push({ x: bx, y: by + 1, r: 1.7 + r.random() * 2, u: r.random(), c: r.int(dews.length) });
        }
      }
      // Phase lengths, seconds: frame, radials (one each), spiral, dew gathering, hold, fade, gap.
      const times = [4, n, steps * 0.22, 5, 12, 4, 2];
      return { x, y, R, frame, moor, spokes, spiral, hub, beads, times, cycle: times.reduce((a, b) => a + b, 0) };
    }

    /** A new web, in a free spot: off to one side of a board in the middle, below the branch, or in
     * slot i of a loose grid of `count`. */
    function spec(i: number, count: number) {
      const web = (hx: number, hy: number, rf: number) => ({ hx, hy, rf, seed: rng.int(1e9), clock: 0 });
      if (layout === 0) return web(0.5 + rng.sign() * (0.17 + rng.random() * 0.1), 0.36 + rng.random() * 0.2,
        0.52 + rng.random() * 0.08);
      if (layout === 2) return web(0.5 + rng.sign() * (0.2 + rng.random() * 0.08), 0, 0.34 + rng.random() * 0.06);
      const cols = s.W > s.H ? count : 1, rows = s.W > s.H ? 1 : count;
      return web((i % cols + 0.25 + rng.random() * 0.5) / cols,
        (Math.floor(i / cols) % rows + 0.3 + rng.random() * 0.4) / rows, 0.17 + rng.random() * 0.06);
    }

    /** Which phase a clock is in. @returns phase index and its 0..1 */
    function phase(g: Geo, c: number) {
      for (let i = 0; i < g.times.length; i++) {
        if (c < g.times[i]) return [i, c / g.times[i]];
        c -= g.times[i];
      }
      return [g.times.length - 1, 1];
    }

    /** Draws one web at its clock. */
    function drawWeb(g: Geo, c: number): void {
      const [ph, u] = phase(g, c);
      if (ph === 6) return;
      const fade = ph === 5 ? 1 - u : 1, k = g.frame.length, n = g.spokes.length;
      ctx.strokeStyle = thread;
      ctx.lineWidth = 1.2;
      ctx.globalAlpha = (s.dark ? 0.42 : 0.5) * fade;
      let spider = [g.x, g.y, Math.PI / 2];

      // Frame and moorings; in the branch variant the spider first drops on its dragline.
      ctx.beginPath();
      let fu = ph === 0 ? u : 1;
      if (layout === 2) {
        const top = branchY(), du = ph === 0 ? Math.min(1, u / 0.4) : 1;
        ctx.moveTo(g.x, top);
        ctx.lineTo(g.x, top + (g.y - top) * du);
        if (ph === 0 && du < 1) spider = [g.x, top + (g.y - top) * du, Math.PI / 2];
        fu = ph === 0 ? Math.max(0, (u - 0.4) / 0.6) : 1;
      }
      const edges = fu * k;
      for (let i = 0; i < Math.ceil(edges); i++) {
        const e = Math.min(1, edges - i), [ax, ay] = g.frame[i], [bx, by] = g.frame[(i + 1) % k], [tx, ty] = g.moor[i];
        ctx.moveTo(ax, ay); ctx.lineTo(mix(ax, bx, e), mix(ay, by, e));
        ctx.moveTo(ax, ay); ctx.lineTo(mix(ax, tx, e), mix(ay, ty, e));
        if (ph === 0 && e < 1) spider = [mix(ax, bx, e), mix(ay, by, e), Math.atan2(by - ay, bx - ax)];
      }
      ctx.stroke();

      // Radials: out on even ones, back in on odd ones, so the spider never jumps.
      if (ph >= 1) {
        const done = ph === 1 ? u * n : n;
        ctx.beginPath();
        for (let i = 0; i < Math.ceil(done); i++) {
          const e = Math.min(1, done - i), [ux, uy, L] = g.spokes[i];
          const out = i % 2 === 0, a = out ? 0 : 1 - e, b = out ? e : 1;
          ctx.moveTo(g.x + ux * L * a, g.y + uy * L * a); ctx.lineTo(g.x + ux * L * b, g.y + uy * L * b);
          const f = out ? b : a;
          if (ph === 1 && e < 1) {
            spider = [g.x + ux * L * f, g.y + uy * L * f, Math.atan2(uy, ux) + (out ? 0 : Math.PI)];
          }
        }
        ctx.stroke();
      }

      // Hub mesh, then the spiral from the rim inward.
      if (ph >= 2) {
        ctx.beginPath();
        ctx.moveTo(g.hub[0][0], g.hub[0][1]);
        for (let i = 1; i < g.hub.length; i++) ctx.lineTo(g.hub[i][0], g.hub[i][1]);
        const done = ph === 2 ? u * (g.spiral.length - 1) : g.spiral.length - 1;
        ctx.moveTo(g.spiral[0][0], g.spiral[0][1]);
        for (let i = 0; i < Math.ceil(done); i++) {
          const e = Math.min(1, done - i), [ax, ay] = g.spiral[i], [bx, by] = g.spiral[i + 1];
          ctx.lineTo(mix(ax, bx, e), mix(ay, by, e));
          if (ph === 2 && e < 1) spider = [mix(ax, bx, e), mix(ay, by, e), Math.atan2(by - ay, bx - ax)];
        }
        ctx.stroke();
      }

      // Dew, each bead rising in at its own moment and glinting slowly.
      if (ph >= 3) {
        if (s.dark) ctx.globalCompositeOperation = 'lighter';
        g.beads.forEach((b, i) => {
          const show = clamp(((ph === 3 ? u : 1) - b.u * 0.8) / 0.2, 0, 1), d = b.r * 2.6;
          if (!show) return;
          ctx.globalAlpha = fade * show * (0.55 + 0.2 * Math.sin(s.t * 0.7 + i * 1.3));
          ctx.drawImage(dews[b.c], b.x - d, b.y - d, d * 2, d * 2);
        });
        ctx.globalCompositeOperation = 'source-over';
      }
      drawSpider(spider, g.R, fade, ph < 3);
    }

    /** A spider at p (x, y, heading) on a web of radius R: abdomen, head and eight bent legs. */
    function drawSpider([x, y, a]: number[], R: number, fade: number, moving: boolean): void {
      const z = clamp(R / 22, 6, 14), ux = Math.cos(a), uy = Math.sin(a);
      ctx.globalAlpha = 0.7 * fade;
      ctx.fillStyle = body; ctx.strokeStyle = body;
      ctx.beginPath();
      ctx.ellipse(x - ux * z * 0.5, y - uy * z * 0.5, z * 0.62, z * 0.48, a, 0, TAU);
      ctx.moveTo(x + ux * z * 0.25 + z * 0.32, y + uy * z * 0.25);
      ctx.arc(x + ux * z * 0.25, y + uy * z * 0.25, z * 0.32, 0, TAU);
      ctx.fill();
      ctx.lineWidth = Math.max(1, z * 0.12);
      ctx.beginPath();
      const step = moving ? Math.sin(s.t * 12) * 0.18 : 0, bx = x + ux * z * 0.2, by = y + uy * z * 0.2;
      for (const side of [-1, 1]) {
        for (let j = 0; j < 4; j++) {
          const spread = (j - 1.5) * 0.5 + (j % 2 ? step : -step) * side, la = a + side * (Math.PI / 2 - spread * 1.1);
          const kx = bx + Math.cos(la) * z * 0.75 + ux * (1.5 - j) * z * 0.25;
          const ky = by + Math.sin(la) * z * 0.75 + uy * (1.5 - j) * z * 0.25;
          ctx.moveTo(bx, by);
          ctx.lineTo(kx, ky - z * 0.15);
          ctx.lineTo(kx + Math.cos(la - side * 0.2) * z * 0.6 + ux * (1.5 - j) * z * 0.35,
            ky + Math.sin(la - side * 0.2) * z * 0.6 + uy * (1.5 - j) * z * 0.35);
        }
      }
      ctx.stroke();
    }

    /** The branch along the top, with a few leaves. */
    function drawBranch(): void {
      const y = branchY(), m = Math.min(s.W, s.H), L = clamp(m / 22, 14, 34);
      ctx.globalAlpha = 0.4;
      ctx.strokeStyle = branchColor; ctx.fillStyle = branchColor;
      ctx.lineWidth = clamp(m / 120, 3, 7);
      ctx.beginPath();
      ctx.moveTo(-10, y + 6);
      ctx.bezierCurveTo(s.W * 0.3, y - 10, s.W * 0.6, y + 12, s.W + 10, y - 4);
      ctx.stroke();
      ctx.beginPath();
      for (let i = 1; i < 6; i++) {
        const x = s.W * i / 6 + 13, a = Math.PI / 2 + (i % 2 ? 0.7 : -0.7) + 0.08 * Math.sin(s.t * 0.6 + i);
        const ux = Math.cos(a), uy = Math.sin(a);
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo(x + ux * L * 0.5 - uy * L * 0.3, y + uy * L * 0.5 + ux * L * 0.3, x + ux * L, y + uy * L);
        ctx.quadraticCurveTo(x + ux * L * 0.5 + uy * L * 0.3, y + uy * L * 0.5 - ux * L * 0.3, x, y);
      }
      ctx.fill();
    }

    return {
      lay() {
        if (!webs.length) {
          const count = layout === 1 ? byArea(s, 260000, 2, 4) : 1;
          for (let i = 0; i < count; i++) webs.push(spec(i, count));
          // Open part way through spinning, or finished and dewy for reduced motion; small webs staggered.
          webs.forEach((w, i) => {
            const { times: t, cycle } = build(w);
            w.clock = s.reduced ? t[0] + t[1] + t[2] + t[3] + 1
              : layout === 1 ? (t[0] + t[1] * 0.5 + i * cycle / webs.length) % (cycle - t[5] - t[6])
                : t[0] + t[1] * 0.6;
          });
        }
        geos = webs.map(build);
      },
      step(dt) {
        webs.forEach((w, i) => {
          w.clock += dt;
          // Spun again: a new web, in the same region.
          if (w.clock < geos[i].cycle) return;
          webs[i] = spec(i, webs.length);
          geos[i] = build(webs[i]);
        });
      },
      draw() {
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        if (layout === 2) {
          drawBranch();
          // The web sways a little about where it hangs.
          ctx.save();
          ctx.translate(geos[0].x, branchY());
          ctx.rotate(0.025 * Math.sin(s.t * 0.45) + 0.01 * Math.sin(s.t * 1.1));
          ctx.translate(-geos[0].x, -branchY());
          drawWeb(geos[0], webs[0].clock);
          ctx.restore();
        } else webs.forEach((w, i) => drawWeb(geos[i], w.clock));
        ctx.globalAlpha = 1;
      },
    };
  });
}
