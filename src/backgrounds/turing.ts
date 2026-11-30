// Turing patterns: Gray-Scott reaction-diffusion on a coarse grid, scaled up smooth. Layouts: dividing
// spots under drifting kill waves; a labyrinth sweeping to spots and back; Pearson's drifting map.

import { stage, TAU, clamp, smoothstep } from './stage.js';
import { rgbOf } from './paint.js';

const LUT = 256;
const ITERS = 6;     // reaction steps per frame: growth speed
const WARM = 900;    // steps run before the first paint, so it opens patterned
const MAX_CELLS = 16000;

export function start(host: HTMLElement, opts: import('./stage.js').StageOptions): () => void {
  return stage(host, opts, (s) => {
    const { layout, rng } = s;
    const off = document.createElement('canvas');
    const g = (off.getContext('2d') as CanvasRenderingContext2D);
    let img!: ImageData, pixels!: Uint32Array;
    let cell = 8, gw = 0, gh = 0, seedClock = 0, rateClock = 0;
    let U = new Float32Array(0), V = U, U2 = U, V2 = U;
    /** Per-cell feed and kill rates, refreshed a few times a second. */
    let F = U, K = U;
    const ph = Array.from({ length: 6 }, () => rng.random() * TAU);

    // Palette over V, one RGBA pixel an entry: clear below the threshold, then rim colour to core colour.
    const [c0, c1, c2] = [0, 1, 2].map((i) => rgbOf(s.colors[i % s.colors.length]));
    const A = s.dark ? 0.46 : 0.42;
    const bytes = new Uint8ClampedArray(LUT * 4);
    for (let j = 0; j < LUT; j++) {
      const v = j / LUT * 0.5;
      const a = smoothstep(clamp((v - 0.08) / 0.22, 0, 1));
      const u = clamp((v - 0.18) / 0.16, 0, 1);
      const lo = u < 0.5 ? c0 : c1, hi = u < 0.5 ? c1 : c2, f = u < 0.5 ? u * 2 : u * 2 - 1;
      bytes.set([...lo.map((c, k) => c + (hi[k] - c) * f), 255 * A * a], j * 4);
    }
    const lut = new Uint32Array(bytes.buffer);

    /** Feed and kill rates for every cell at time t. */
    function rates(t: number): void {
      for (let y = 0; y < gh; y++) {
        const Y = y / gh;
        for (let x = 0; x < gw; x++) {
          const X = x / gw, i = y * gw + x;
          if (layout === 0) {
            // Mitosis, with a kill rate that swells past the spots' limit in slow travelling waves.
            F[i] = 0.0367;
            K[i] = 0.0641 + 0.0026 * Math.sin(X * 5.1 + Y * 2.3 - t * 0.045 + ph[0])
              * Math.sin(Y * 4.3 - X * 1.7 + t * 0.031 + ph[1]);
          } else if (layout === 1) {
            // Labyrinth to spots and back: the feed rate sweeps on a minute-long cycle, offset across the host.
            F[i] = 0.033 + 0.007 * Math.sin(t * 0.09 + X * 1.6 + Y * 1.1 + ph[2]);
            K[i] = 0.0585 + 0.001 * Math.sin(t * 0.05 + ph[3] + X * 2);
          } else {
            // Pearson's map: feed across, kill down, the map sliding slowly diagonally.
            const a = (X + 0.18 * Math.sin(t * 0.021 + ph[4]) + 1) % 1;
            const b = (Y + 0.18 * Math.cos(t * 0.017 + ph[5]) + 1) % 1;
            F[i] = 0.024 + 0.032 * Math.abs(a * 2 - 1);
            // Kill rises with feed too, keeping clear of the corner where V floods the whole map.
            K[i] = 0.0595 + 0.0055 * Math.abs(b * 2 - 1) + (F[i] - 0.024) * 0.06;
          }
        }
      }
    }

    /** A small square of V at a random place, to nucleate a pattern. */
    function seedAt(r: number): void {
      const cx = rng.int(gw), cy = rng.int(gh);
      for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) {
        const i = ((cy + y + gh) % gh) * gw + (cx + x + gw) % gw;
        U[i] = 0.5; V[i] = 0.25 + rng.random() * 0.05;
      }
    }

    /** Advances the reaction n steps, wrapping at the edges. Diffusion 0.8 and 0.4: at 1 the
     * checkerboard mode is marginally stable and runs away. */
    function react(n: number): void {
      for (let it = 0; it < n; it++) {
        for (let y = 0; y < gh; y++) {
          const row = y * gw, up = ((y + gh - 1) % gh) * gw, dn = ((y + 1) % gh) * gw;
          for (let x = 0; x < gw; x++) {
            const i = row + x, l = x ? i - 1 : row + gw - 1, r = x < gw - 1 ? i + 1 : row;
            const u = U[i], v = V[i];
            const lu = (U[l] + U[r] + U[up + x] + U[dn + x]) * 0.25 - u;
            const lv = (V[l] + V[r] + V[up + x] + V[dn + x]) * 0.25 - v;
            const uvv = u * v * v;
            U2[i] = u + 0.8 * lu - uvv + F[i] * (1 - u);
            V2[i] = v + 0.4 * lv + uvv - (F[i] + K[i]) * v;
          }
        }
        [U, U2, V, V2] = [U2, U, V2, V];
      }
    }

    return {
      lay() {
        cell = clamp(Math.min(s.W, s.H) / 100, 4, 10);
        while ((s.W / cell + 1) * (s.H / cell + 1) > MAX_CELLS) cell += 0.5;
        const oU = U, oV = V, ow = gw, oh = gh;
        gw = Math.ceil(s.W / cell) + 1; gh = Math.ceil(s.H / cell) + 1;
        const n = gw * gh;
        U = new Float32Array(n).fill(1);
        [V, U2, V2, F, K] = Array.from({ length: 5 }, () => new Float32Array(n));
        off.width = gw; off.height = gh;
        img = g.createImageData(gw, gh);
        pixels = new Uint32Array(img.data.buffer);
        rates(s.t);
        if (ow) {
          // Keep the pattern: resample the old grid by nearest cell.
          for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
            const j = Math.min(oh - 1, Math.floor(y * oh / gh)) * ow + Math.min(ow - 1, Math.floor(x * ow / gw));
            U[y * gw + x] = oU[j]; V[y * gw + x] = oV[j];
          }
        } else {
          const k = clamp(Math.round(n / (layout === 1 ? 70 : 260)), 12, 240);
          for (let i = 0; i < k; i++) seedAt(2 + rng.int(2));
          react(WARM);
        }
      },
      step(dt) {
        rateClock += dt; seedClock += dt;
        if (rateClock > 0.5) { rateClock = 0; rates(s.t); }
        // A fresh nucleus now and then, so a patch that died out regrows.
        if (seedClock > 6) { seedClock = 0; seedAt(2); }
        react(ITERS);
      },
      draw() {
        for (let i = 0; i < pixels.length; i++) pixels[i] = lut[Math.min(LUT - 1, Math.max(0, (V[i] * 2 * LUT) | 0))];
        g.putImageData(img, 0, 0);
        const { ctx } = s;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'low';
        ctx.drawImage(off, 0, 0, gw * cell, gh * cell);
      },
    };
  });
}
