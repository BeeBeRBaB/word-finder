// Interference: ripples from moving sources add up on a coarse grid, scaled up. Layouts: two sources
// drifting apart and together; three on a turning triangle; straight waves past one wandering source.

import { stage, TAU, clamp } from './stage.js';
import { offscreen } from './paint.js';

const PERIOD = 3.4;  // seconds a crest takes to pass: any point lightens and darkens this slowly
const N = 1024;      // cosine table size

export function start(host: HTMLElement, opts: import('./stage.js').StageOptions): () => void {
  return stage(host, opts, (s) => {
    const { rng, layout } = s;
    const cos = Float32Array.from({ length: N }, (_, i) => Math.cos(i / N * TAU));
    const lut = palette();
    const [field, fg] = offscreen(1);
    let img: ImageData|null = null, px = new Uint32Array(0), gw = 0, gh = 0, cell = 1, lambda = 1;
    const ph = Array.from({ length: 3 }, () => rng.random() * TAU);
    const src = [[0, 0], [0, 0], [0, 0]];
    const n = [2, 3, 1][layout];
    const plane = rng.random() * TAU;

    /** 256 colours by signed height: troughs the second colour, crests the first, the middle clear;
     * two stops at the middle keep the fade from passing through black. */
    function palette() {
      const c = document.createElement('canvas');
      c.width = 256; c.height = 1;
      const g = c.getContext('2d', { willReadFrequently: true });
      if (!g) return new Uint32Array(256);
      const A = s.dark ? 0.36 : 0.44, a = s.colors[0], b = s.colors[1 % s.colors.length];
      const grad = g.createLinearGradient(0, 0, 256, 0);
      for (const [o, col] of [[0, b], [0.5, b], [0.5, a], [1, a]] as const) grad.addColorStop(o, col);
      g.fillStyle = grad; g.fillRect(0, 0, 256, 1);
      const d = g.getImageData(0, 0, 256, 1).data;
      return new Uint32Array(256).map((_, i) => {
        const al = Math.round(255 * A * Math.pow(Math.abs(i / 255 * 2 - 1), 1.3));
        return (al << 24 | d[i * 4 + 2] << 16 | d[i * 4 + 1] << 8 | d[i * 4]) >>> 0;
      });
    }

    /** Moves the sources to where they are now, in grid cells. */
    function move() {
      const { t } = s, cx = gw / 2, cy = gh / 2;
      if (layout === 0) {
        // Apart and together on slow figures, never meeting.
        const a = t * 0.05 + ph[0], r = 0.2 + 0.1 * Math.sin(t * 0.07 + ph[1]);
        const ox = Math.sin(t * 0.031 + ph[2]) * gw * 0.12, oy = Math.cos(t * 0.027) * gh * 0.1;
        src[0][0] = cx + ox + Math.cos(a) * r * gw; src[0][1] = cy + oy + Math.sin(a) * r * gh;
        src[1][0] = cx + ox - Math.cos(a) * r * gw; src[1][1] = cy + oy - Math.sin(a) * r * gh;
      } else if (layout === 1) {
        // The triangle stretched to the host's shape, so a tall one spreads its sources too.
        const a = t * 0.04 + ph[0], r = 0.3 + 0.06 * Math.sin(t * 0.06 + ph[1]);
        for (let k = 0; k < 3; k++) {
          src[k][0] = cx + Math.cos(a + k * TAU / 3) * r * gw;
          src[k][1] = cy + Math.sin(a + k * TAU / 3) * r * gh;
        }
      } else {
        src[0][0] = cx + Math.sin(t * 0.043 + ph[0]) * gw * 0.32;
        src[0][1] = cy + Math.sin(t * 0.061 + ph[1]) * gh * 0.3;
      }
    }

    return {
      lay() {
        cell = clamp(Math.sqrt(s.W * s.H / 11000), 6, 14);
        gw = Math.ceil(s.W / cell); gh = Math.ceil(s.H / cell);
        field.width = gw; field.height = gh;
        img = fg ? fg.createImageData(gw, gh) : null;
        px = img ? new Uint32Array(img.data.buffer) : new Uint32Array(0);
        // About a sixth of the shorter side from crest to crest, at least five cells.
        lambda = Math.max(5, Math.min(gw, gh) / 6.5);
      },
      step() {},
      draw() {
        if (!img || !fg) return;
        move();
        const k = N / lambda, w = Math.round(s.t / PERIOD * N), pc = Math.cos(plane) * k, ps = Math.sin(plane) * k;
        const fall = Math.min(gw, gh) * 0.6, inv = 1 / (n + (layout === 2 ? 0.8 : 0));
        let i = 0;
        for (let y = 0; y < gh; y++) {
          for (let x = 0; x < gw; x++) {
            let v = 0;
            for (let q = 0; q < n; q++) {
              const dx = x - src[q][0], dy = y - src[q][1], d = Math.sqrt(dx * dx + dy * dy);
              // Each ripple fades a little with distance, so the sources stay the brightest.
              v += cos[((d * k - w) | 0) & (N - 1)] * fall / (fall + d * 0.6);
            }
            if (layout === 2) v += cos[((x * pc + y * ps - w) | 0) & (N - 1)] * 0.8;
            px[i++] = lut[((clamp(v * inv, -1, 1) + 1) * 127.5) | 0];
          }
        }
        fg.putImageData(img, 0, 0);
        const { ctx } = s;
        ctx.drawImage(field, 0, 0, gw * cell, gh * cell);
        // A small ring at each source.
        ctx.globalAlpha = s.dark ? 0.45 : 0.5; ctx.strokeStyle = s.ink; ctx.lineWidth = 2;
        for (let q = 0; q < n; q++) {
          ctx.beginPath(); ctx.arc(src[q][0] * cell, src[q][1] * cell, clamp(cell * 0.9, 6, 10), 0, TAU); ctx.stroke();
        }
      },
    };
  });
}
