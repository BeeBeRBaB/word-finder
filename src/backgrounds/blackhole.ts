// Black hole: a lensed accretion disk round a dark shadow. Layouts: nearly edge-on with a tall
// lensed arch; tilted, with twin jets; off to one side, fed by a companion star's stream.

import { stage, TAU, clamp, mix, byArea } from './stage.js';
import { rgbOf, css, offscreen, radial, disc, type RGB } from './paint.js';

/** Disk layer pixels, at most: each is looked up in the disk texture per frame. */
const BUDGET = 52000;
/** The disk texture: NR rings from inner edge to outer, NT steps round. */
const NR = 56, NT = 512;
/** How much of the disk's width the lensed arch keeps over the top. */
const LENS = 0.28;

export function start(host: HTMLElement, opts: import('./stage.js').StageOptions): () => void {
  return stage(host, opts, (s) => {
    const { rng, layout: L, ctx } = s;
    // Brightest colour innermost.
    const cols = s.colors.map(rgbOf).sort((p, q) => lum(q) - lum(p));
    const nc = cols.length, second = cols[Math.min(nc - 1, 1)], ky = [0.17, 0.42, 0.26][L];
    const side = rng.sign();
    const halo = glow(cols[0], 0.6), starGlow = glow(second, 0.8), jet = jetSprite(second);
    const puff = glow(cols[Math.min(nc - 1, 2)], 0.9);
    const tex = diskTexture(rng);
    // Bits of the companion's stream (u how far along, off its sideways offset, v its speed), and
    // knots in the jets (d how far out, side up or down).
    const puffs = L !== 2 ? [] : Array.from({ length: 120 }, () => ({ u: rng.random(), off: (rng.random() - 0.5) * 2,
      v: 0.1 + rng.random() * 0.05 }));
    const knots = L !== 1 ? [] : Array.from({ length: 8 }, (_, i) => ({ d: i / 8 + rng.random() * 0.05,
      side: i % 2 ? 1 : -1 }));
    // Each ring's colour: the brightest colour inside, running to the next two outward.
    const ringRGB = new Uint8Array(NR * 3);
    const run = cols.slice(0, Math.min(3, nc));
    for (let i = 0; i < NR; i++) {
      const f = Math.pow(i / (NR - 1), 1.4) * (run.length - 1), k = Math.min(run.length - 2, Math.floor(f));
      const u = run.length > 1 ? f - k : 0;
      for (let ch = 0; ch < 3; ch++) {
        ringRGB[i * 3 + ch] = run.length > 1 ? Math.round(mix(run[k][ch], run[k + 1][ch], u)) : run[0][ch];
      }
    }
    const rowOff = new Int32Array(NR);
    const [layer, lg] = offscreen(300, 150);
    let img = new ImageData(1, 1);
    // Per layer pixel the disk shows in, seven numbers: its byte offset, then for two images of the
    // disk (seen directly, and bent by lensing) the ring, the step round and the brightness (0 for none).
    let map = new Int32Array(0);
    let cx = 0, cy = 0, rs = 40, rin = 60, rout = 200, sc = 1, bx = 0, by = 0, sx = 0, sy = 0, sr = 30;
    /** Stars as [x, y, r, rate, phase], x and y 0..1 of the host. */
    let stars: number[][] = [];

    /** Where along the companion's stream: from the star's near side, arching over and curling
     * into the disk's outer edge on its far side. @param u 0..1 */
    function streamAt(u: number, off: number) {
      const x0 = sx - side * sr * 0.95, y0 = sy + sr * 0.15, a = -TAU / 4 - side * 0.5;
      const x2 = cx + Math.cos(a) * rout * 0.95, y2 = cy + Math.sin(a) * rout * 0.95 * ky;
      const x1 = mix(x0, x2, 0.45), y1 = Math.min(y0, y2) - rout * ky * 1.2, v = 1 - u;
      return [v * v * x0 + 2 * v * u * x1 + u * u * x2, v * v * y0 + 2 * v * u * y1 + u * u * y2 + off * (1 - u * 0.8)];
    }

    /** Maps each layer pixel to the disk points it shows. Once per size. */
    function mapDisk() {
      const w = layer.width, h = layer.height, span = rout - rin, lift = rs * 1.12 - LENS * rin, out = [];
      img = new ImageData(w, h);
      /** Brightness of disk point r, angle a: brightest just outside the inner edge, the side
       * turning toward the viewer beamed brighter. */
      const bright = (r: number, a: number) => {
        const f = (r - rin) / span;
        const edge = clamp(f / 0.04, 0, 1) * clamp((1 - f) / 0.3, 0, 1);
        return Math.min(1, 2.3 * edge * Math.pow(1 - f, 1.3) * (0.3 + 0.7 * (0.5 + 0.5 * Math.cos(a))));
      };
      const ring = (q: number) => clamp(Math.floor(((q - rin) / span) * NR), 0, NR - 1);
      const step = (a: number) => ((Math.round((a / TAU) * NT) % NT) + NT) % NT;
      for (let j = 0; j < h; j++) {
        for (let i = 0; i < w; i++) {
          const X = bx + (i + 0.5) / sc - cx, Y = by + (j + 0.5) / sc - cy;
          let ra = -1, ta = 0, wa = 0, rb = -1, tb = 0, wb = 0;
          // Seen directly: the disk plane squashed by the tilt; its far side hidden by the shadow.
          const Yd = Y / ky, r = Math.hypot(X, Yd);
          if (r >= rin && r <= rout && !(Y < 0 && X * X + Y * Y < rs * rs)) {
            ra = r; ta = Math.atan2(Yd, X); wa = bright(r, ta);
          }
          // The far side again, lifted up and over the shadow; and a thin copy under it.
          const rho = Math.hypot(X, Y), phi = Math.atan2(Y, X), u = Math.pow(-Math.sin(phi), 0.75);
          const rl = Y < 0 ? (rho - lift * u) / (1 - (1 - LENS) * u) : rin + (rho - rs * 1.04) / 0.07;
          if (rl >= rin && rl <= rout) {
            rb = rl; tb = Y < 0 ? phi : -phi; wb = bright(rl, tb) * (Y < 0 ? 0.9 : 0.45);
          }
          if (ra < 0 && rb < 0) continue;
          if (ra < 0) { ra = rb; ta = tb; wa = wb; rb = -1; wb = 0; }
          out.push((j * w + i) * 4, ring(ra), step(ta), Math.round(wa * 255),
            rb < 0 ? 0 : ring(rb), step(tb), Math.round(wb * 255));
        }
      }
      map = Int32Array.from(out);
    }

    /** Paints the disk into its layer, each ring of the texture turned by its own orbit. */
    function paintDisk() {
      // Inner rings turn faster, as orbits do.
      for (let i = 0; i < NR; i++) {
        const turns = (s.t * 0.55 * Math.pow(rin / mix(rin, rout, (i + 0.5) / NR), 1.5)) / TAU;
        rowOff[i] = Math.floor((1 - (turns % 1)) * NT) % NT;
      }
      const D = img.data, level = (r: number, t: number, w: number) => (tex[r * NT + ((t + rowOff[r]) % NT)] * w) >> 8;
      for (let k = 0; k < map.length; k += 7) {
        let ri = map[k + 1], a = level(ri, map[k + 2], map[k + 3]);
        const b = level(map[k + 4], map[k + 5], map[k + 6]), o = map[k];
        if (b > a) { a = b; ri = map[k + 4]; }
        D[o] = ringRGB[ri * 3]; D[o + 1] = ringRGB[ri * 3 + 1]; D[o + 2] = ringRGB[ri * 3 + 2]; D[o + 3] = a;
      }
      lg?.putImageData(img, 0, 0);
    }

    return {
      lay() {
        const m = Math.min(s.W, s.H);
        // The shadow, the disk's centre and outer edge; the companion's place (third layout only).
        rs = [clamp(m * 0.075, 20, 90), clamp(m * 0.07, 20, 80), clamp(m * 0.06, 18, 70)][L];
        rin = rs * 1.6;
        cx = L === 2 ? s.W * (0.5 - side * 0.15) : s.W / 2;
        cy = s.H * (L === 2 ? 0.56 : 0.5);
        rout = [Math.min(s.W * 0.48, rs * 7), Math.min(s.W * 0.46, s.H * 0.42 / ky, rs * 6),
          Math.min(s.W * 0.32, rs * 5.5)][L];
        sr = clamp(m * 0.065, 16, 64); sx = s.W * (0.5 + side * 0.32); sy = s.H * 0.28;
        // The disk's layer covers the disk and the arch over it, inside the screen.
        const y0 = cy - Math.max(rs * 1.12 + (rout - rin) * LENS, rout * ky) - 4;
        bx = Math.max(0, Math.floor(cx - rout - 4)); by = Math.max(0, Math.floor(y0));
        const bw = Math.max(1, Math.min(s.W, cx + rout + 4) - bx);
        const bh = Math.max(1, Math.min(s.H, cy + rout * ky + 4) - by);
        sc = Math.min(s.dpr, Math.sqrt(BUDGET / (bw * bh)));
        layer.width = Math.max(1, Math.ceil(bw * sc)); layer.height = Math.max(1, Math.ceil(bh * sc));
        mapDisk();
        paintDisk();
        const ns = byArea(s, 9000, 30, 170);
        if (stars.length !== ns) {
          stars = Array.from({ length: ns }, () => [rng.random(), rng.random(), 0.6 + rng.random() * 0.9,
            0.08 + rng.random() * 0.1, rng.random() * TAU]);
        }
      },
      step(dt) {
        for (const p of puffs) {
          p.u += p.v * dt;
          if (p.u > 1) { p.u -= 1; p.off = (rng.random() - 0.5) * 2; }
        }
        for (const k of knots) {
          k.d += dt * 0.06;
          if (k.d > 1) k.d -= 1;
        }
        paintDisk();
      },
      draw() {
        ctx.fillStyle = s.ink;
        for (const [x, y, r, f, p] of stars) {
          ctx.globalAlpha = (s.dark ? 0.2 : 0.22) + 0.18 * Math.sin(s.t * f * TAU + p);
          ctx.fillRect(x * s.W, y * s.H, r * 1.6, r * 1.6);
        }
        // A faint glow round the hole.
        const g = rs * 4;
        ctx.globalAlpha = 0.3;
        ctx.drawImage(halo, cx - g, cy - g * 0.8, g * 2, g * 1.6);
        if (L === 2) {
          // The companion, drawn out toward the hole, and the stream it feeds.
          const k = sr * 2.6;
          ctx.globalAlpha = s.dark ? 0.5 : 0.45;
          ctx.drawImage(starGlow, sx - k, sy - k, k * 2, k * 2);
          ctx.globalAlpha = s.dark ? 0.45 : 0.42;
          ctx.fillStyle = css(second);
          // A teardrop, its point toward the hole where the stream leaves it.
          const to = side < 0 ? 0.25 : Math.PI - 0.25;
          ctx.beginPath();
          ctx.arc(sx, sy, sr, to + 0.75, to - 0.75 + TAU);
          ctx.quadraticCurveTo(sx + Math.cos(to) * sr * 1.25, sy + Math.sin(to) * sr * 1.25,
            sx + Math.cos(to + 0.75) * sr, sy + Math.sin(to + 0.75) * sr);
          ctx.fill();
          ctx.globalAlpha = s.dark ? 0.35 : 0.3;
          ctx.drawImage(starGlow, sx - sr * 0.8, sy - sr * 0.8, sr * 1.6, sr * 1.6);
          for (const p of puffs) {
            const [x, y] = streamAt(p.u, p.off * sr * 0.22), z = mix(sr * 0.5, 6, p.u);
            ctx.globalAlpha = (s.dark ? 0.55 : 0.6) * Math.min(1, p.u * 8, (1 - p.u) * 6);
            ctx.drawImage(puff, x - z, y - z, z * 2, z * 2);
          }
        }
        if (L === 1) {
          // Twin jets along the poles, breathing slowly, with knots drifting outward.
          const jl = Math.min(s.H * 0.5, rs * 11), jw = rs * 0.8;
          ctx.globalAlpha = (s.dark ? 0.26 : 0.3) + 0.08 * Math.sin(s.t * TAU / 9);
          ctx.drawImage(jet, cx - jw, cy - jl, jw * 2, jl);
          ctx.save(); ctx.translate(cx, cy); ctx.scale(1, -1);
          ctx.drawImage(jet, -jw, -jl, jw * 2, jl);
          ctx.restore();
          ctx.fillStyle = css(second);
          for (const k of knots) {
            const d = rs * 1.3 + k.d * (jl - rs * 1.3);
            ctx.globalAlpha = 0.32 * Math.sin(Math.PI * k.d);
            ctx.beginPath();
            ctx.ellipse(cx, cy + k.side * d, rs * 0.08 * (1 + k.d), rs * 0.16 * (1 + k.d), 0, 0, TAU);
            ctx.fill();
          }
        }
        // The shadow: a void darker than the page.
        ctx.globalAlpha = s.dark ? 0.6 : 0.42;
        ctx.fillStyle = s.dark ? '#000' : s.ink;
        disc(ctx, cx, cy, rs);
        ctx.globalAlpha = s.dark ? 0.9 : 0.85;
        ctx.drawImage(layer, bx, by, layer.width / sc, layer.height / sc);
        // The photon ring at the shadow's edge.
        ctx.globalAlpha = s.dark ? 0.55 : 0.6;
        ctx.strokeStyle = css(cols[0]);
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(cx, cy, rs * 1.05, 0, TAU); ctx.stroke();
      },
    };
  });
}

/** The disk's gas as brightness rings x steps round: each ring its own streaky pattern, so the
 * streaks run along the orbits, softened a little across rings. */
function diskTexture(rng: import('../rng.js').Rng): Uint8Array {
  const raw = new Float32Array(NR * NT);
  for (let i = 0; i < NR; i++) {
    const hs = Array.from({ length: 9 }, () => ({ k: 2 + rng.int(50), p: rng.random() * TAU, a: 0.4 + rng.random() }));
    let lo = Infinity, hi = -Infinity;
    for (let j = 0; j < NT; j++) {
      const a = (j / NT) * TAU;
      let v = 0;
      for (const h of hs) v += (h.a / Math.sqrt(h.k)) * Math.sin(h.k * a + h.p);
      raw[i * NT + j] = v;
      lo = Math.min(lo, v); hi = Math.max(hi, v);
    }
    for (let j = 0; j < NT; j++) raw[i * NT + j] = (raw[i * NT + j] - lo) / (hi - lo || 1);
  }
  const out = new Uint8Array(NR * NT);
  for (let i = 0; i < NR; i++) {
    for (let j = 0; j < NT; j++) {
      const v = 0.6 * raw[i * NT + j] + 0.2 * raw[Math.max(0, i - 1) * NT + j]
        + 0.2 * raw[Math.min(NR - 1, i + 1) * NT + j];
      out[i * NT + j] = Math.round(255 * (0.3 + 0.7 * Math.pow(v, 1.4)));
    }
  }
  return out;
}

/** Rough perceived lightness. */
const lum = (c: RGB): number => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];

/** A soft round glow. @param core alpha at the middle */
function glow(c: RGB, core: number): HTMLCanvasElement {
  const rgb = c.join(',');
  return radial(64, [[0, `rgba(${rgb},${core})`], [0.3, `rgba(${rgb},${core * 0.35})`], [1, `rgba(${rgb},0)`]]);
}

/** A jet as a sprite: a narrow beam from its base at the bottom, widening and fading upward. */
function jetSprite(c: RGB): HTMLCanvasElement {
  const [cv, g] = offscreen(32, 128);
  if (!g) return cv;
  const linear = (x0: number, y0: number, x1: number, y1: number, stops: [number, string][]) => {
    const grad = g.createLinearGradient(x0, y0, x1, y1);
    for (const [o, color] of stops) grad.addColorStop(o, color);
    return grad;
  };
  const rgb = c.join(',');
  g.fillStyle = linear(0, 128, 0, 0, [[0, `rgba(${rgb},.9)`], [0.4, `rgba(${rgb},.45)`], [1, `rgba(${rgb},0)`]]);
  g.beginPath();
  for (const [x, y] of [[14, 128], [18, 128], [26, 0], [6, 0]]) g.lineTo(x, y);
  g.fill();
  // Soft sides: fade the edges toward the middle line.
  g.globalCompositeOperation = 'destination-in';
  g.fillStyle = linear(0, 0, 32, 0, [[0, 'rgba(0,0,0,0)'], [0.5, 'rgba(0,0,0,1)'], [1, 'rgba(0,0,0,0)']]);
  g.fillRect(0, 0, 32, 128);
  return cv;
}
