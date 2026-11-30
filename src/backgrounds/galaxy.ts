// Galaxy: thousands of stars on turned elliptical orbits, the arms where the orbits crowd. Layouts:
// a two-armed spiral face-on; a tilted barred spiral; a large spiral with a counter-turning companion.

import { stage, TAU, clamp, byArea } from './stage.js';
import { softDot } from './paint.js';

const PER = 7;   // floats per star
const BINS = 64; // orbit speeds, by semi-major axis

export function start(host: HTMLElement, opts: import('./stage.js').StageOptions): () => void {
  return stage(host, opts, (s) => {
    const { rng, layout } = s;
    const nc = s.colors.length;
    let discs: ReturnType<typeof disc>[] = [];
    let field: number[][] = [];
    const cw = new Float32Array(BINS), sw = new Float32Array(BINS);
    const core = glow(s.colors[1 % nc], 0.25);
    const puffs = s.colors.map((c) => glow(c, 0.05));

    /** Angular speed at semi-major a: inner orbits turn faster. */
    const omega = (a: number): number => 0.11 / (a + 0.25);

    /** Per star [semi-major, cos and sin of its starting phase, ellipse ratio, cos and sin of its
     * ellipse's turn, speed bin], in batches by colour and size that end at `ends`. */
    function disc(x: number, y: number, R: number, inc: number, pa: number, spin: number, bar: number, n: number) {
      // The arms trail: outer orbits are turned back against the spin.
      const twist = -spin * (3.6 + rng.random() * 0.6);
      const list: [number, number[]][] = [];
      for (let i = 0; i < n; i++) {
        // A bulge, and a disc thinning a little toward the rim.
        const a = rng.random() < 0.15 ? rng.random() ** 1.5 * 0.2 : 0.06 + 0.94 * rng.random() ** 0.9;
        const turn = a < bar ? 0 : (a - bar) * twist;
        // Core stars in the warm colour, the arms in the rest; one in eight bigger.
        const c = a < 0.15 && rng.random() < 0.7 ? 1 % nc : rng.int(nc);
        const ph = rng.random() * TAU;
        const k = c * 2 + (rng.random() < 0.12 ? 1 : 0);
        const jitter = (rng.random() - 0.5) * 0.025;
        list.push([k, [a + jitter, Math.cos(ph), Math.sin(ph), a < bar ? 0.32 : 0.55 + rng.random() * 0.05,
          Math.cos(turn), Math.sin(turn), Math.min(BINS - 1, Math.floor(a * BINS))]]);
      }
      list.sort((p, q) => p[0] - q[0]);
      const stars = new Float32Array(n * PER);
      list.forEach(([, v], i) => stars.set(v, i * PER));
      const ends = Array.from({ length: nc * 2 }, (_, k) => list.filter((p) => p[0] <= k).length);
      // Dust is born at an end of its orbit, where the orbits crowd into an arm: [a, phase, colour].
      const dust = new Float32Array(clamp(Math.round(n / 110), 10, 36) * 3);
      for (let i = 0; i < dust.length; i += 3) {
        const a = 0.2 + rng.random() * 0.75;
        dust.set([a, (rng.random() < 0.5 ? 0 : Math.PI) + (rng.random() - 0.5) * 0.5, rng.int(nc)], i);
      }
      return { x, y, R, inc, pa, spin, twist, bar, stars, ends, dust };
    }

    return {
      lay() {
        const m = Math.min(s.W, s.H);
        const n = byArea(s, 270, 1800, 4500);
        // On a tall host the discs lie along its length.
        const long = Math.max(s.W, s.H), up = s.W < s.H ? Math.PI / 2 : 0;
        const pa = (rng.random() - 0.5) * 0.6 + up;
        const right = s.W > s.H, big = Math.min(s.W, s.H * 1.3) * 0.42;
        discs = layout === 2 ? [
          disc(s.W * (right ? 0.4 : 0.45), s.H * (right ? 0.58 : 0.6), big, 0.8, pa, 1, 0, Math.round(n * 0.78)),
          disc(s.W * (right ? 0.8 : 0.7), s.H * (right ? 0.24 : 0.17), m * 0.2, 0.55, pa + 1.1, -1, 0.1,
            Math.round(n * 0.22)),
        ] : [layout === 1
          ? disc(s.W / 2, s.H / 2, Math.min(long * 0.6, m * 1.05), 0.42, pa * 0.4 + up * 0.6 - 0.3, 1, 0.22, n)
          : disc(s.W / 2, s.H / 2, Math.min(long * 0.5, m * 0.7), 0.86, pa, 1, 0, n)];
        field = Array.from({ length: byArea(s, 9000, 40, 220) }, () =>
          [rng.random() * s.W, rng.random() * s.H, 0.6 + rng.random() * 0.9, 0.15 + rng.random() * 0.3]);
      },
      step() {},
      draw() {
        const { ctx } = s;
        const t = s.t + 40, dark = s.dark;
        if (dark) ctx.globalCompositeOperation = 'lighter';

        // Faint field stars behind.
        ctx.fillStyle = dark ? s.colors[5 % nc] : s.ink;
        for (const [x, y, r, a] of field) {
          ctx.globalAlpha = a * (dark ? 1 : 0.7);
          ctx.fillRect(x, y, r, r);
        }

        for (const d of discs) {
          const g = t * d.spin * 0.018, cg = Math.cos(g), sg = Math.sin(g), cp = Math.cos(d.pa), sp = Math.sin(d.pa);
          // The core's glow, and dust clouds riding the arms.
          const cr = d.R * (d.bar ? 0.55 : 0.42);
          ctx.globalAlpha = dark ? 0.5 : 0.45;
          ctx.save();
          ctx.translate(d.x, d.y);
          ctx.rotate(d.pa);
          ctx.scale(1, d.inc);
          ctx.drawImage(core, -cr, -cr, cr * 2, cr * 2);
          ctx.restore();
          ctx.globalAlpha = dark ? 0.14 : 0.1;
          const squash = 0.5 + d.inc * 0.5;
          for (let i = 0; i < d.dust.length; i += 3) {
            // Its orbit's ellipse turned by its size (the arms) and the whole pattern's slow turn.
            const a = d.dust[i], th = d.dust[i + 1] + d.spin * omega(a) * t;
            const tilt = (a < d.bar ? 0 : (a - d.bar) * d.twist) + g;
            const lx = a * Math.cos(th), ly = a * 0.62 * Math.sin(th);
            const c = Math.cos(tilt), sn = Math.sin(tilt);
            const gx = (lx * c - ly * sn) * d.R, gy = (lx * sn + ly * c) * d.R * d.inc;
            const r = d.R * (0.05 + 0.05 * a);
            const x = d.x + gx * cp - gy * sp, y = d.y + gx * sp + gy * cp;
            ctx.drawImage(puffs[d.dust[i + 2]], x - r, y - r * squash, r * 2, r * 2 * squash);
          }

          // The stars, a batch at a time by colour and size. Each turns on its orbit, its
          // ellipse turned by its own angle and then by the pattern's turn, the disc squashed and set at its angle.
          const st = d.stars, z = Math.max(1, Math.min(s.W, s.H) / 700), R = d.R, Ri = d.R * d.inc;
          // How far each speed bin has turned: one cos and sin a bin, not a star.
          for (let b = 0; b < BINS; b++) {
            const w = d.spin * omega((b + 0.5) / BINS) * t;
            cw[b] = Math.cos(w); sw[b] = Math.sin(w);
          }
          let i = 0;
          for (let k = 0; k < d.ends.length; k++) {
            const end = d.ends[k];
            if (end === i) continue;
            const w = (k & 1 ? 2.4 : 1.5) * z, h = w / 2;
            ctx.fillStyle = s.colors[k >> 1];
            ctx.globalAlpha = k & 1 ? (dark ? 0.85 : 0.8) : 0.62;
            for (; i < end; i++) {
              const o = i * PER, A = st[o], b = st[o + 6], c = cw[b], sn = sw[b];
              const lx = A * (st[o + 1] * c - st[o + 2] * sn), ly = A * st[o + 3] * (st[o + 2] * c + st[o + 1] * sn);
              const x1 = lx * st[o + 4] - ly * st[o + 5], y1 = lx * st[o + 5] + ly * st[o + 4];
              const gx = (x1 * cg - y1 * sg) * R, gy = (x1 * sg + y1 * cg) * Ri;
              ctx.fillRect(d.x + gx * cp - gy * sp - h, d.y + gx * sp + gy * cp - h, w, w);
            }
          }
        }
        ctx.globalCompositeOperation = 'source-over';
      },
    };
  });
}

/** A soft round glow as a sprite, held near full to `hold` of its radius. */
const glow = (color: string, hold: number) => softDot(color, 128, [[0, 1], [hold, 0.6], [0.55, 0.15], [1, 0]]);
