// Windmills: mills and turbines turn under drifting clouds, fainter the farther off. Layouts: a
// polder of lattice-sailed mills by a canal; a wind farm on ridges; offshore rows in the swell.

import { stage, TAU, clamp } from './stage.js';

const STEP = 8;        // px between hill samples

export function start(host: HTMLElement, opts: import('./stage.js').StageOptions): () => void {
  return stage(host, opts, (s) => {
    const { rng, layout, ctx } = s;
    const C = s.colors.length, lift = s.dark ? 1 : 1.15;
    const col = (k: number) => s.colors[k % C];
    // Shapes from the seed, once, so a resize redraws the same land.
    const waves = Array.from({ length: 3 },
      () => [1, 2, 3, 5].map((n) => ({ n, a: 0.4 + rng.random() * 0.6, p: rng.random() * TAU })));
    const jit = Array.from({ length: 64 }, () => rng.random());
    /** A mill (polder) or turbine: x, y its foot; z its nearness (scale); w turning speed in rad/s. */
    const mill = (x: number, y: number, z: number) => ({ x, y, z, mill: layout === 0, w: 0, ph: 0, c: 0 });
    let mills: ReturnType<typeof mill>[] = [];
    let hills: ReturnType<typeof hill>[] = [];
    const clouds = Array.from({ length: 6 }, (_, i) => ({ x: rng.random(),
      y: 0.06 + (i % 3) * 0.07 + rng.random() * 0.05, r: 0.6 + rng.random() * 0.6, v: 0.6 + rng.random() * 0.8 }));
    let S = 400, sea = 0;

    /** Height of hill i at x in px above its base, as a fraction of its amplitude. */
    const rise = (i: number, x: number) =>
      waves[i].reduce((h, w) => h + Math.sin(x / s.W * TAU * w.n * 0.5 + w.p) * w.a / w.n, 0);

    /** Builds hill i's ridge, in colour i; z its nearness, matched to the row standing on it. */
    function hill(i: number, base: number, amp: number, al: number, z: number) {
      const y = new Float32Array(Math.ceil(s.W / STEP) + 2);
      for (let k = 0; k < y.length; k++) y[k] = s.H * base - rise(i, k * STEP) * amp;
      return { y, c: i, al, z };
    }
    function ridge(h: ReturnType<typeof hill>, x: number) {
      const f = clamp(x / STEP, 0, h.y.length - 1.001), k = Math.floor(f);
      return h.y[k] + (h.y[k + 1] - h.y[k]) * (f - k);
    }

    /** Spreads n mills along a line across the width, with fixed jitter. @param k0 jitter offset */
    function row(n: number, z: number, foot: (x: number) => number, k0: number) {
      for (let j = 0; j < n; j++) {
        const x = s.W * (j + 0.25 + jit[(k0 + j) % 64] * 0.5) / n;
        mills.push(mill(x, foot(x), z * (0.88 + jit[(k0 + j * 7) % 64] * 0.24)));
      }
    }

    function drawTurbine(m: ReturnType<typeof mill>) {
      const h = S * 0.42 * m.z, hx = m.x, hy = m.y - h, b = h * 0.03;
      ctx.fillStyle = col(m.c);
      ctx.beginPath();
      ctx.moveTo(hx - b, m.y); ctx.lineTo(hx - b * 0.45, hy); ctx.lineTo(hx + b * 0.45, hy); ctx.lineTo(hx + b, m.y);
      ctx.rect(hx - b * 1.3, hy - b * 0.7, b * 3.2, b * 1.4);
      const L = h * 0.47, root = h * 0.028;
      for (let k = 0; k < 3; k++) {
        const a = m.ph + k * TAU / 3, c = Math.cos(a), sn = Math.sin(a);
        // A blade: broad at the root, swept a little to one side, to a point.
        ctx.moveTo(hx + sn * root, hy - c * root);
        ctx.quadraticCurveTo(hx + c * L * 0.3 + sn * root * 2.2, hy + sn * L * 0.3 - c * root * 2.2,
          hx + c * L, hy + sn * L);
        ctx.lineTo(hx - sn * root * 0.5, hy + c * root * 0.5);
      }
      ctx.moveTo(hx + root * 1.5, hy);
      ctx.arc(hx, hy, root * 1.5, 0, TAU);
      ctx.fill();
    }

    function drawMill(m: ReturnType<typeof mill>) {
      const h = S * 0.36 * m.z, x = m.x, y = m.y, hb = h * 0.2, ht = h * 0.11, top = y - h * 0.66;
      ctx.fillStyle = ctx.strokeStyle = col(m.c);
      ctx.beginPath();
      ctx.moveTo(x - hb, y); ctx.lineTo(x - ht, top); ctx.lineTo(x + ht, top); ctx.lineTo(x + hb, y);
      // The cap.
      ctx.moveTo(x - ht * 1.25, top); ctx.quadraticCurveTo(x, top - h * 0.2, x + ht * 1.25, top);
      ctx.fill();
      const hy = top - h * 0.06, L = h * 0.58, sw = L * 0.17, p0 = L * 0.2, p1 = L * 0.98;
      ctx.lineWidth = clamp(h * 0.012, 1, 3);
      ctx.beginPath();
      const fills = new Path2D();
      for (let k = 0; k < 4; k++) {
        const a = m.ph + k * TAU / 4, cx = Math.cos(a), cy = Math.sin(a);
        ctx.moveTo(x, hy); ctx.lineTo(x + cx * L, hy + cy * L);
        // A lattice sail along the trailing side of the stock, p along it and o out to the side.
        const q = (p: number, o: number): [number, number] => [x + cx * p + -cy * o, hy + cy * p + cx * o];
        const A = q(p0, 0), B = q(p0, sw), E = q(p1, sw), F = q(p1, 0);
        ctx.moveTo(...B); ctx.lineTo(...E); ctx.lineTo(...F);
        for (let j = 0; j < 4; j++) {
          const p = p0 + (p1 - p0) * j / 4;
          ctx.moveTo(...q(p, 0)); ctx.lineTo(...q(p, sw));
        }
        fills.moveTo(...A); fills.lineTo(...B); fills.lineTo(...E); fills.lineTo(...F); fills.closePath();
      }
      ctx.stroke();
      const a = ctx.globalAlpha;
      ctx.globalAlpha = a * 0.35;
      ctx.fill(fills);
      ctx.globalAlpha = a;
      ctx.beginPath(); ctx.arc(x, hy, Math.max(1.5, h * 0.025), 0, TAU); ctx.fill();
    }

    function drawHill(h: ReturnType<typeof hill>) {
      ctx.globalAlpha = h.al * lift;
      ctx.fillStyle = col(h.c);
      ctx.beginPath();
      ctx.moveTo(0, s.H);
      for (let k = 0; k < h.y.length; k++) ctx.lineTo(k * STEP, h.y[k]);
      ctx.lineTo(s.W, s.H);
      ctx.fill();
    }

    return {
      lay() {
        S = Math.max(Math.min(s.W, s.H), Math.min(s.W * 0.55, s.H * 0.8, 700));
        const old = mills;
        mills = [];
        const n = (gap: number) => Math.max(2, Math.round(s.W / gap));
        if (layout === 0) {
          hills = [hill(0, 0.64, 0, 0.12, 0.4), hill(1, 0.86, 0, 0.16, 0.95)];
          for (const [gap, z, y, k0] of [[0.28, 0.32, 0.64, 0], [0.6, 0.6, 0.74, 11], [1.4, 1, 0.86, 23]]) {
            row(n(S * gap), z, () => s.H * y, k0);
          }
        } else if (layout === 1) {
          hills = [hill(0, 0.6, S * 0.06, 0.13, 0.4), hill(1, 0.74, S * 0.07, 0.17, 0.7),
            hill(2, 0.9, S * 0.05, 0.21, 1.1)];
          [[0.2, 0.3, 0], [0.42, 0.58, 13], [1.3, 1, 29]].forEach(([gap, z, k0], i) =>
            row(n(S * gap), z, (x) => ridge(hills[i], x), k0));
        } else {
          sea = s.H * 0.56;
          // Rows recede toward the horizon, spaced in perspective about the middle.
          [0.22, 0.34, 0.5, 0.75].forEach((z, r) => {
            const gap = S * 0.9 * z, y = sea + (s.H * 0.97 - sea) * Math.pow(z, 1.3) * 0.95;
            const off = (r % 2) * 0.5 + jit[r] * 0.3;
            for (let j = -Math.ceil(s.W / 2 / gap) - 1; j <= Math.ceil(s.W / 2 / gap) + 1; j++) {
              const x = s.W / 2 + (j + off) * gap;
              if (x > -gap * 0.3 && x < s.W + gap * 0.3) mills.push(mill(x, y, z));
            }
          });
        }
        mills.sort((p, q) => p.z - q.z);
        // Spin and colour are fixed per mill, kept across a resize where the count allows.
        mills.forEach((m, i) => {
          const o = old[i];
          // Old mills turn anticlockwise, turbines clockwise.
          m.w = o ? o.w : (m.mill ? -0.28 - jit[i % 64] * 0.3 : 0.45 + jit[(i * 5) % 64] * 0.45);
          m.ph = o ? o.ph : jit[(i * 3) % 64] * TAU;
          m.c = (i * 3 + Math.round(m.z * 5)) % C;
        });
      },
      step(dt) {
        for (const m of mills) m.ph = (m.ph + m.w * dt + TAU) % TAU;
        for (const c of clouds) c.x = (c.x + dt * c.v * 9 / s.W) % 1.3;
      },
      draw() {
        const { W, H } = s;
        ctx.fillStyle = s.ink;
        ctx.globalAlpha = s.dark ? 0.09 : 0.1;
        ctx.beginPath();
        for (const c of clouds) {
          const x = (c.x - 0.15) * W, y = c.y * H, r = S * 0.07 * c.r;
          ctx.moveTo(x - r * 1.6, y + r * 0.5);
          ctx.arc(x - r * 0.8, y + r * 0.1, r * 0.55, Math.PI * 0.75, Math.PI * 1.6);
          ctx.arc(x, y - r * 0.1, r * 0.75, Math.PI * 1.1, Math.PI * 1.9);
          ctx.arc(x + r * 0.9, y + r * 0.1, r * 0.55, Math.PI * 1.4, Math.PI * 0.25);
        }
        ctx.fill();
        if (layout === 2) {
          // The sea in the look's blue: a warm one over the sky's blue reads violet.
          ctx.fillStyle = col(4);
          ctx.globalAlpha = 0.12 * lift;
          ctx.fillRect(0, sea, W, H - sea);
          // Swell: short dashes that sway, closer together toward the horizon.
          ctx.strokeStyle = col(1);
          ctx.lineWidth = 1.5;
          ctx.globalAlpha = 0.3 * lift;
          ctx.beginPath();
          for (let i = 0; i < 64; i++) {
            const d = Math.pow((i + 0.5) / 64, 1.6), y = sea + 3 + (H - sea) * d, len = 8 + d * S * 0.08;
            const x = ((jit[i] * W + Math.sin(s.t * 0.35 + i) * 14 * (0.3 + d)) % W + W) % W;
            ctx.moveTo(x - len / 2, y); ctx.lineTo(x + len / 2, y);
          }
          ctx.stroke();
        }
        let hi = 0;
        for (const m of mills) {
          // Hills draw just before the first mill nearer than them, so each mill stands on its own.
          while (hi < hills.length && hills[hi].z < m.z) drawHill(hills[hi++]);
          const al = ctx.globalAlpha = (0.2 + m.z * 0.32) * lift;
          if (layout === 2) {
            const h = S * 0.42 * m.z, b = h * 0.045, sw = Math.sin(s.t * 0.8 + m.x) * b * 0.4;
            // The yellow-painted foundation, and a wavering reflection under it.
            ctx.fillStyle = col(m.c + 1);
            ctx.fillRect(m.x - b, m.y - h * 0.06, b * 2, h * 0.08);
            ctx.globalAlpha *= 0.4;
            ctx.fillStyle = col(m.c);
            ctx.fillRect(m.x - b * 0.5 + sw, m.y + h * 0.04, b, h * 0.25);
            ctx.globalAlpha = al;
          }
          if (m.mill) drawMill(m); else drawTurbine(m);
        }
        while (hi < hills.length) drawHill(hills[hi++]);
        if (layout === 0) {
          // The canal, glinting.
          const y0 = H * 0.9;
          ctx.globalAlpha = 0.12 * lift;
          ctx.fillStyle = col(3);
          ctx.fillRect(0, y0, W, H * 0.05);
          ctx.globalAlpha = 0.35 * lift;
          ctx.strokeStyle = col(3);
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          for (let i = 0; i < 24; i++) {
            const x = jit[i] * W + Math.sin(s.t * 0.4 + i * 2) * 10,
              y = y0 + H * 0.05 * (0.2 + jit[(i * 3) % 64] * 0.6), len = S * (0.02 + jit[(i * 5) % 64] * 0.04);
            ctx.moveTo(x - len, y); ctx.lineTo(x + len, y);
          }
          ctx.stroke();
        }
      },
    };
  });
}
