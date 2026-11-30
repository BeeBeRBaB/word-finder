// Paper hills: cut-paper layers scroll past under a paper sun or moon. Layouts: rolling hills
// with trees and clouds; jagged ridges with pines; karst peaks in bands of mist.

import { stage, TAU, clamp, mix } from './stage.js';
import { rgbOf, offscreen, css, disc } from './paint.js';

const NL = 4;          // paper layers
const KNOTS = 64;      // ridge points kept per layer for the mountains

export function start(host: HTMLElement, opts: import('./stage.js').StageOptions): () => void {
  return stage(host, opts, (s) => {
    const { rng, layout } = s;
    const rgb = s.colors.map(rgbOf), sky = s.dark ? [20, 22, 28] : [246, 244, 238];
    const first = rng.int(rgb.length);
    // Shapes from the seed, once, so a resize redraws the same land at the new size.
    const perLayer = <T>(make: () => T) => Array.from({ length: NL }, make);
    const waves = perLayer(() => [1, 2, 3, 5].map((n) => ({ n, a: rng.random(), ph: rng.random() * TAU })));
    const ridges = perLayer(() => Array.from({ length: KNOTS }, () => rng.random()));
    const peaks = perLayer(() => Array.from({ length: 12 }, () =>
      ({ c: rng.random(), w: 0.5 + rng.random() * 0.7, h: 0.45 + rng.random() * 0.55 })));
    const trees = perLayer(() => Array.from({ length: 24 }, () => ({ u: rng.random(), s: 0.6 + rng.random() * 0.6 })));
    const sunX = rng.random() < 0.5 ? 0.12 + rng.random() * 0.18 : 0.7 + rng.random() * 0.18;
    const clouds = layout === 1 ? [] : Array.from({ length: 3 }, (_, i) => ({ x: rng.random(),
      y: 0.1 + i * 0.07 + rng.random() * 0.05, r: 0.7 + rng.random() * 0.5, v: 0.6 + rng.random() * 0.6 }));
    let layers: ReturnType<typeof build>[] = [], puffs: HTMLCanvasElement[] = [];
    let m = 1, cyc = 1, rd = 1;

    /** Layer i's colour, faded toward the sky the farther back it is, plus `lift`. */
    function tone(i: number, lift = 0): string {
      const c = rgb[(first + i) % rgb.length], u = clamp((1 - (i + 1) / NL) * 0.62 + lift, 0, 1);
      return css(c.map((v, k) => Math.round(mix(v, sky[k], u))));
    }

    /** Layer i's ground height above its base at u (0..1 across one tile), in amplitudes. */
    function ground(i: number, u: number): number {
      if (layout === 1) {
        const K = Math.min(KNOTS, 6 * cyc + i * 2 * cyc), x = u * K, k = Math.floor(x);
        // Alternate peaks and saddles, straight slopes between them.
        const at = (q: number) => q % 2 ? 0.15 + 0.35 * ridges[i][q] : 0.55 + 0.45 * ridges[i][q];
        return mix(at(k % K), at((k + 1) % K), x - k);
      }
      if (layout === 2) {
        let h = -0.3;
        const n = Math.min(12, 3 * cyc + i);
        for (let j = 0; j < n; j++) {
          const p = peaks[i][j], c = (j + p.c * 0.8) / n;
          const d = Math.abs(u - c), e = Math.min(d, 1 - d) / (p.w * 0.5 / n);
          // A sugarloaf: steep sides, a rounded top.
          if (e < 1) h = Math.max(h, p.h * Math.pow(1 - e * e, 0.6));
        }
        return h;
      }
      let h = 0.5;
      for (const w of waves[i]) h += Math.sin(u * TAU * w.n * cyc + w.ph) * (0.32 / w.n) * (0.6 + w.a);
      return clamp(h, 0, 1.2);
    }

    /** A `w` x `h` sheet at rd, drawn in CSS px from y = `top`, a path begun in `fill` over a soft shadow. */
    function sheet(w: number, h: number, top: number, fill: string, blur: number, dy: number, shadow: string) {
      const [cv, g] = offscreen(Math.ceil(w * rd), Math.ceil(h * rd)) as [HTMLCanvasElement, CanvasRenderingContext2D];
      g.setTransform(rd, 0, 0, rd, 0, -top * rd);
      g.shadowColor = shadow; g.shadowBlur = blur * rd; g.shadowOffsetY = dy * rd;
      g.fillStyle = fill;
      g.beginPath();
      return [cv, g] as const;
    }

    /** Draws layer i into its own canvas, one tile wide, its shadow baked in. */
    function build(i: number) {
      const base = s.H * (0.6 + 0.09 * i), amp = m * (layout === 0 ? 0.16 : 0.3) * (1 - i * 0.12);
      const top = Math.max(0, base - amp * 1.25 - 24 - m * 0.12);
      const [cv, g] = sheet(s.W, s.H - top, top, tone(i), 12, -2, s.dark ? 'rgba(0,0,0,.55)' : 'rgba(40,30,20,.28)');
      // A little past both ends of the tile, so the shadow runs on unbroken across the seam.
      g.moveTo(-40, s.H + 10);
      for (let x = -40; x <= s.W + 40; x += layout === 1 ? 2 : 4)
        g.lineTo(x, base - amp * ground(i, ((x / s.W) % 1 + 1) % 1));
      g.lineTo(s.W + 40, s.H + 10);
      g.closePath();
      g.fill();
      if (i >= 1 && layout !== 2) {
        // Trees on the nearer layers: round ones on the hills, pines on the mountains.
        const n = layout === 1 ? 6 + i * 4 : 3 + i * 2, ts = m * 0.018 * (0.7 + i * 0.25);
        for (let j = 0; j < n * cyc && j < 24; j++) {
          const tr = trees[i][j], x = tr.u * s.W, y = base - amp * ground(i, tr.u) + ts * 0.4, h = ts * tr.s;
          // Copied across the seam when near either end of the tile.
          for (const tx of x < 40 ? [x, x + s.W] : x > s.W - 40 ? [x, x - s.W] : [x]) {
            g.beginPath();
            if (layout === 1) {
              g.moveTo(tx, y - h * 3.2); g.lineTo(tx + h, y); g.lineTo(tx - h, y);
            } else {
              g.rect(tx - h * 0.18, y - h * 1.6, h * 0.36, h * 1.7);
              g.moveTo(tx + h, y - h * 2.2);
              g.arc(tx, y - h * 2.2, h, 0, TAU);
            }
            g.fill();
          }
        }
      }
      if (layout === 2) {
        // Mist round the peaks' feet: they fade out downward, so the layer behind shows through.
        g.shadowColor = 'transparent';
        g.globalCompositeOperation = 'destination-out';
        const mist = g.createLinearGradient(0, base - amp * 0.4, 0, base + m * 0.02);
        mist.addColorStop(0, 'rgba(0,0,0,0)');
        mist.addColorStop(1, 'rgba(0,0,0,.95)');
        g.fillStyle = mist;
        g.fillRect(-40, top, s.W + 80, s.H - top);
      }
      return { cv, top, speed: (3 + i * 5) * m / 600 };
    }

    /** A paper cloud sprite. */
    function cloud(c: typeof clouds[number]): HTMLCanvasElement {
      const r = m * 0.05 * c.r, w = r * 5, h = r * 3;
      const [cv, g] = sheet(w, h, 0, tone(0, s.dark ? 0.05 : 0.15), 8, 2,
        s.dark ? 'rgba(0,0,0,.5)' : 'rgba(40,30,20,.22)');
      g.moveTo(r * 0.6, h - r * 0.6);
      g.arc(r * 1.4, h - r * 1.2, r * 0.8, Math.PI * 0.75, Math.PI * 1.6);
      g.arc(r * 2.5, h - r * 1.5, r * 1.05, Math.PI * 1.15, Math.PI * 1.9);
      g.arc(r * 3.6, h - r * 1.15, r * 0.75, Math.PI * 1.4, Math.PI * 0.25);
      g.lineTo(r * 0.6, h - r * 0.6);
      g.fill();
      return cv;
    }

    return {
      lay() {
        m = Math.min(s.W, s.H);
        rd = Math.min(s.dpr, 2);
        cyc = Math.max(1, Math.round(s.W / s.H * 1.2));
        layers = Array.from({ length: NL }, (_, i) => build(i));
        puffs = clouds.map(cloud);
      },
      step() {},
      draw() {
        const t = s.t, { ctx } = s;
        // The sun or moon: paper discs, largest palest.
        const R = m * 0.085, sx = s.W * sunX, sy = s.H * 0.28 + Math.sin(t * 0.05) * m * 0.01;
        ctx.fillStyle = tone(NL - 1, s.dark ? 0.45 : 0.2);
        for (const [k, a] of [[2.1, 0.1], [1.55, 0.16], [1, 0.36]]) {
          ctx.globalAlpha = a;
          disc(ctx, sx, sy, R * k);
        }
        ctx.globalAlpha = s.dark ? 0.42 : 0.5;
        clouds.forEach((c, i) => {
          const cv = puffs[i], w = cv.width / rd, span = s.W + w;
          const x = ((c.x * span + t * c.v * 4 * m / 600) % span) - w;
          ctx.drawImage(cv, s.W - x - w, s.H * c.y, w, cv.height / rd);
        });
        // Each layer first cuts its shape out of what is behind it, then lays itself in, so a
        // nearer layer hides a farther one as paper would, and no spot is more opaque than one layer.
        layers.forEach((L, i) => {
          const off = Math.round((t * L.speed) % s.W * rd) / rd, h = L.cv.height / rd;
          const passes = [['destination-out', 1], ['source-over', (s.dark ? 0.32 : 0.3) + i * 0.04]] as const;
          for (const [op, alpha] of passes) {
            ctx.globalCompositeOperation = op;
            ctx.globalAlpha = alpha;
            for (const x of [-off, s.W - off]) ctx.drawImage(L.cv, x, L.top, s.W, h);
          }
        });
      },
    };
  });
}
