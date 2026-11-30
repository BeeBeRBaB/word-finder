// Caustics: rippled water's net of light on a floor, from crossing waves on a coarse grid. Layouts:
// a tiled pool with wavering grout; a pool lane with painted stripes; sandy shallows under a glare.

import { stage, TAU, clamp, mix, smoothstep } from './stage.js';
import { rgbOf } from './paint.js';

const LUT = 256;
const WAVES = 6;   // two nets of three
const TILE = 0.085;  // a pool tile's edge, in short sides of the host

/** How much grout is u tiles along: 1 on a tile's edge, 0 a little off it. */
function grout(u: number) { const f = u - Math.floor(u); return Math.max(0, 1 - Math.min(f, 1 - f) * 14); }

export function start(host: HTMLElement, opts: import('./stage.js').StageOptions): () => void {
  return stage(host, opts, (s) => {
    const { rng, layout, colors } = s;
    const off = document.createElement('canvas'), g = off.getContext('2d')!;
    let img = g.createImageData(1, 1), px = new Uint32Array(0);
    let cell = 6, gw = 0, gh = 0;

    // Two nets, each three waves 120 degrees apart; the second finer and turned a little.
    const scale = layout === 2 ? 1.35 : 1;
    const turn0 = rng.random() * TAU, turn1 = turn0 + 0.5 + rng.random() * 0.6;
    // Each wave's vector, phase speed and phase.
    const waves = Array.from({ length: WAVES }, (_, j) => {
      const k = (j < 3 ? 34 : 50) / scale;
      const a = (j < 3 ? turn0 : turn1) + (j % 3) * TAU / 3 + (rng.random() - 0.5) * 0.15;
      return { kx: Math.cos(a) * k, ky: Math.sin(a) * k, om: (0.22 + rng.random() * 0.25) * rng.sign(),
        ph: rng.random() * TAU };
    });
    const wph = Array.from({ length: 4 }, () => rng.random() * TAU);

    // Per column and per row tables, refilled each frame: the phase of each wave split into an x
    // part and a y part, so a pixel's cosine is cos(a + b) from four looked-up numbers.
    let cA: Float32Array[] = [], sA = cA, cB = cA, sB = cA;
    // Floor markings and glare are separable too: mark = max(rowA * colA, rowB * colB), glare = col * row.
    let ux = new Float32Array(0), wyCol = ux, mCA = ux, mCB = ux, gC = ux;
    let vy = ux, wxRow = ux, mRA = ux, mRB = ux, gR = ux;

    // Light ramp: from the second colour, faint, to the first colour, bright, at the net's cores.
    const lo = rgbOf(colors[1 % colors.length]), hi = rgbOf(colors[0]), mk = rgbOf(colors[2 % colors.length]);
    const [pr, pg, pb, pa] = Array.from({ length: 4 }, () => new Uint8ClampedArray(LUT));
    const lut = new Uint32Array(LUT);
    for (let i = 0; i < LUT; i++) {
      const u = i / (LUT - 1), e = smoothstep(u);
      [pr[i], pg[i], pb[i]] = lo.map((v, c) => mix(v, hi[c], e));
      pa[i] = 255 * (0.03 + (s.dark ? 0.4 : 0.48) * Math.pow(u, 1.15));
      // ImageData bytes are r, g, b, a; as a little-endian word that is a<<24 | b<<16 | g<<8 | r.
      lut[i] = ((pa[i] << 24) | (pb[i] << 16) | (pg[i] << 8) | pr[i]) >>> 0;
    }
    const markA = 255 * (s.dark ? 0.1 : 0.13) * (layout === 1 ? 1.2 : 1);
    // A wave sum (-1.5..3) to how bright its ridge is: a soft line along the level near zero.
    const RID = 512;
    const ridge = Float32Array.from({ length: RID }, (_, i) => {
      const q = (-1.5 + 4.5 * i / (RID - 1) - 0.15) / 0.5;
      return Math.exp(-q * q);
    });

    /** Fills the marking and glare tables for this frame. */
    function floor(m: number, t: number) {
      if (layout === 0) {
        // Tiles: grout where either warped coordinate nears a multiple of the tile size.
        for (let y = 0; y < gh; y++) { mRA[y] = grout((vy[y] + wxRow[y] * 0.5) / TILE); mRB[y] = 1; }
        for (let x = 0; x < gw; x++) { mCA[x] = 1; mCB[x] = grout((ux[x] + wyCol[x] * 0.5) / TILE); }
      } else if (layout === 1) {
        // A lane: two painted stripes along the long side, each ending in a cross bar.
        const long = s.W >= s.H, span = (long ? s.H : s.W) / m, len = (long ? s.W : s.H) / m;
        const nA = long ? gh : gw, nB = long ? gw : gh;
        const stripe = long ? mRA : mCA, near = long ? mRB : mCB, keep = long ? mCA : mRA, bar = long ? mCB : mRB;
        stripe.fill(0); near.fill(0);
        for (let i = 0; i < nA; i++) {
          const v = long ? vy[i] + wxRow[i] * 0.5 : ux[i] + wyCol[i] * 0.5;
          for (const c of [0.28, 0.72]) {
            const dd = Math.abs(v - c * span);
            stripe[i] = Math.max(stripe[i], clamp((0.035 - dd) * 90, 0, 1));
            if (dd < 0.11) near[i] = 1;
          }
        }
        for (let i = 0; i < nB; i++) {
          const v = long ? ux[i] + wyCol[i] * 0.5 : vy[i] + wxRow[i] * 0.5;
          keep[i] = v < len * 0.88 ? 1 : 0;
          bar[i] = clamp((0.025 - Math.abs(v - len * 0.88)) * 120, 0, 1);
        }
      } else {
        // Shallows: a broad soft glare drifting across.
        const gx = (0.5 + 0.35 * Math.sin(t * 0.05 + wph[0])) * s.W / m, gy = 0.5 + 0.3 * Math.cos(t * 0.04 + wph[1]);
        for (let x = 0; x < gw; x++) gC[x] = Math.exp(-((ux[x] - gx) ** 2) * 3);
        for (let y = 0; y < gh; y++) gR[y] = Math.exp(-((vy[y] - gy) ** 2) * 3);
      }
    }

    return {
      lay() {
        cell = clamp(Math.min(s.W, s.H) / 115, 5, 8.5);
        gw = Math.ceil(s.W / cell) + 1; gh = Math.ceil(s.H / cell) + 1;
        off.width = gw; off.height = gh;
        img = g.createImageData(gw, gh);
        px = new Uint32Array(img.data.buffer);
        const tables = (k: number, n: number) => Array.from({ length: k }, () => new Float32Array(n));
        [cA, sA, cB, sB] = [tables(WAVES, gw), tables(WAVES, gw), tables(WAVES, gh), tables(WAVES, gh)];
        [ux, wyCol, mCA, mCB, gC] = tables(5, gw);
        [vy, wxRow, mRA, mRB, gR] = tables(5, gh);
      },
      step() {},
      draw() {
        const m = Math.min(s.W, s.H), t = s.t, k = cell / m;
        // Ripples shift the net sideways down the host and across it; in the shallows it also drifts.
        const drift = layout === 2 ? t * 0.012 : 0;
        for (let y = 0; y < gh; y++) {
          const Y = y * k;
          vy[y] = Y;
          wxRow[y] = 0.022 * Math.sin(Y * 7.1 + t * 0.31 + wph[0]) + 0.012 * Math.sin(Y * 13.3 - t * 0.43 + wph[1])
            - drift;
        }
        for (let x = 0; x < gw; x++) {
          const X = x * k;
          ux[x] = X;
          wyCol[x] = 0.022 * Math.sin(X * 6.3 - t * 0.27 + wph[2]) + 0.012 * Math.sin(X * 11.7 + t * 0.39 + wph[3])
            - drift * 0.4;
        }
        waves.forEach(({ kx, ky, om, ph }, j) => {
          const a = cA[j], b = sA[j], c = cB[j], e = sB[j], p = ph + om * t;
          for (let x = 0; x < gw; x++) {
            const v = kx * ux[x] + ky * wyCol[x] + p;
            a[x] = Math.cos(v); b[x] = Math.sin(v);
          }
          for (let y = 0; y < gh; y++) {
            const v = ky * vy[y] + kx * wxRow[y];
            c[y] = Math.cos(v); e[y] = Math.sin(v);
          }
        });
        floor(m, t);
        const [a0, a1, a2, a3, a4, a5] = cA, [b0, b1, b2, b3, b4, b5] = sA;
        const R = (RID - 1) / 4.5, glare = layout === 2, marks = layout !== 2;
        let o = 0;
        for (let y = 0; y < gh; y++) {
          const c0 = cB[0][y], c1 = cB[1][y], c2 = cB[2][y], c3 = cB[3][y], c4 = cB[4][y], c5 = cB[5][y];
          const e0 = sB[0][y], e1 = sB[1][y], e2 = sB[2][y], e3 = sB[3][y], e4 = sB[4][y], e5 = sB[5][y];
          const rA = mRA[y], rB = mRB[y], gr = gR[y];
          for (let x = 0; x < gw; x++, o++) {
            const f1 = a0[x] * c0 - b0[x] * e0 + a1[x] * c1 - b1[x] * e1 + a2[x] * c2 - b2[x] * e2;
            const f2 = a3[x] * c3 - b3[x] * e3 + a4[x] * c4 - b4[x] * e4 + a5[x] * c5 - b5[x] * e5;
            const r1 = ridge[((f1 + 1.5) * R) | 0], r2 = ridge[((f2 + 1.5) * R) | 0];
            let bri = r1 * 0.62 + r2 * 0.4 + r1 * r2 * 0.5;
            if (glare) bri *= 0.6 + 0.55 * gC[x] * gr;
            const i = bri >= 1 ? LUT - 1 : (bri * (LUT - 1)) | 0;
            const mark = marks ? Math.max(rA * mCA[x], rB * mCB[x]) : 0;
            if (mark > 0.02) {
              const r = pr[i] + (mk[0] - pr[i]) * mark, gg = pg[i] + (mk[1] - pg[i]) * mark,
                bb = pb[i] + (mk[2] - pb[i]) * mark;
              const al = Math.max(pa[i], markA * mark);
              px[o] = ((al << 24) | (bb << 16) | (gg << 8) | r) >>> 0;
            } else px[o] = lut[i];
          }
        }
        g.putImageData(img, 0, 0);
        s.ctx.imageSmoothingQuality = 'high';
        s.ctx.drawImage(off, 0, 0, gw * cell, gh * cell);
      },
    };
  });
}
