// Abacus: beads slide along rods counting up, carries rippling to the next rod. Layouts: sorobans
// down the page; a school counting frame of ten beads a wire; a grid of small suanpans.

import { roundRect, offscreen, disc } from './paint.js';
import { stage, clamp, mix } from './stage.js';

const RIPPLE = 0.17;   // s for a carry to reach the next rod
const GLIDE = 9;       // bead easing rate, 1/s

/** Beads a rod holds above and below the beam (counting frame: ten on one wire), and the room
 * each side has, in bead lengths. */
const KINDS = [{ hk: 1, ek: 4, hz: 2.2, ez: 5.4 }, { hk: 0, ek: 10, hz: 0, ez: 15 },
  { hk: 2, ek: 5, hz: 3.3, ez: 6.6 }];

export function start(host: HTMLElement, opts: import('./stage.js').StageOptions): () => void {
  return stage(host, opts, (s) => {
    const { rng, layout } = s;
    const nc = s.colors.length;
    const FILL = s.dark ? 0.36 : 0.42, EDGE = s.dark ? 0.62 : 0.7, WOOD = s.dark ? 0.3 : 0.34;
    type Frame = ReturnType<typeof frame>;
    let frames: Frame[] = [];
    const sprites: Map<string,HTMLCanvasElement> = new Map();
    let now = 0;

    /** kind 0 soroban, 1 counting frame, 2 suanpan, of n rods (wires), the ones rod first; lay() sets its
     * place and size: x, y its top left, w, h, p the rod spacing, bh a bead's length, t the beam's width. */
    function frame(kind: number, n: number, step: number, every: number) {
      const per = KINDS[kind].hk + KINDS[kind].ek;
      // A count with a few high digits and the low rods near a carry.
      const digits = Int8Array.from({ length: n },
        (_, r) => r < 2 ? 6 + rng.int(4) : r < n - 2 && rng.random() < 0.6 ? rng.int(10) : 0);
      // Rods at rest are painted into cv (the frame with a 4px margin, its own canvas so a change uploads
      // only it), and only moving ones each frame. shown is what the beads show (a carry arrives late).
      const [cv, lg] = offscreen(1);
      const f = { kind, n, per, x: 0, y: 0, w: 0, h: 0, p: 0, bh: 0, t: 0, digits, shown: Int8Array.from(digits),
        pend: new Int8Array(n).fill(-1), at: new Float32Array(n), pos: new Float32Array(n * per), step, every,
        clock: rng.random() * every, c: rng.int(nc), moving: new Uint8Array(n), cv,
        lg: lg as CanvasRenderingContext2D };
      for (let r = 0; r < n; r++) settle(f, r);
      return f;
    }

    /** Whether bead b of rod r counts at the digit shown. */
    function target(f: Frame, r: number, b: number): number {
      const { hk } = KINDS[f.kind], d = f.shown[r];
      return b < hk ? (b < Math.floor(d / 5) ? 1 : 0) : (b - hk < (f.kind === 1 ? d : d % 5) ? 1 : 0);
    }

    /** Puts rod r's beads where they count. */
    function settle(f: Frame, r: number) {
      for (let b = 0; b < f.per; b++) f.pos[r * f.per + b] = target(f, r, b);
    }

    /** Where rod r crosses the frame: a rod's x, or a wire's y counted from the bottom. */
    const across = (f: Frame, r: number) => f.kind === 1 ? f.y + f.h - f.p * (r + 0.75) : f.x + f.w - f.p * (r + 0.75);

    function advance(f: Frame, dt: number) {
      f.clock += dt;
      if (f.clock >= f.every) {
        f.clock -= f.every;
        // Add, then let each changed rod follow the one below it a beat later.
        let carry = f.step, k = 0;
        for (let r = 0; r < f.n && carry; r++) {
          const v = f.digits[r] + carry;
          carry = Math.floor(v / 10);
          if (f.digits[r] !== v % 10) {
            f.digits[r] = v % 10;
            if (f.pend[r] >= 0) wake(f, r, f.pend[r]);
            f.pend[r] = v % 10; f.at[r] = now + RIPPLE * k++;
          }
        }
      }
      const e = 1 - Math.exp(-dt * GLIDE);
      for (let r = 0; r < f.n; r++) {
        if (f.pend[r] >= 0 && now >= f.at[r]) { wake(f, r, f.pend[r]); f.pend[r] = -1; }
        if (!f.moving[r]) continue;
        let most = 0;
        for (let b = 0; b < f.per; b++) {
          const i = r * f.per + b, g = target(f, r, b) - f.pos[i];
          f.pos[i] += g * e;
          most = Math.max(most, Math.abs(g));
        }
        if (most < 0.004) {
          settle(f, r);
          f.moving[r] = 0;
          paint(f, r);
        }
      }
    }

    /** Shows digit d on rod r, which starts moving: its canvas keeps only the rod. */
    function wake(f: Frame, r: number, d: number) {
      f.shown[r] = d;
      if (!f.moving[r]) { f.moving[r] = 1; paint(f, r); }
    }

    /** Paints f's frame, rods, beam and resting beads into its canvas, in page px; with r, repaints
     * only rod r's strip, snapped to device px. */
    function paint(f: Frame, r = -1) {
      const { w, h, t, p } = f, d = s.dpr, lg = f.lg, rods = r < 0 ? Array.from({ length: f.n }, (_, q) => q) : [r];
      if (r < 0) {
        f.cv.width = Math.ceil((w + 8) * d); f.cv.height = Math.ceil((h + 8) * d);
        lg.setTransform(d, 0, 0, d, (4 - f.x) * d, (4 - f.y) * d);
      }
      lg.save();
      lg.strokeStyle = lg.fillStyle = s.ink;
      lg.beginPath();
      if (r < 0) {
        roundRect(lg, f.x, f.y, w, h, t * 1.2);
        lg.globalAlpha = 0.05; lg.fill();
        lg.globalAlpha = WOOD; lg.lineWidth = Math.max(2, t * 0.7); lg.stroke();
      } else {
        const snap = (v: number) => Math.round(v * d) / d, a = across(f, r), a0 = snap(a - p / 2), a1 = snap(a + p / 2);
        const b0 = snap((f.kind === 1 ? f.x : f.y) + t * 0.75);
        const b1 = snap((f.kind === 1 ? f.x + w : f.y + h) - t * 0.75);
        const [x, y, rw, rh] = f.kind === 1 ? [b0, a0, b1 - b0, a1 - a0] : [a0, b0, a1 - a0, b1 - b0];
        lg.rect(x, y, rw, rh); lg.clip();
        lg.clearRect(x, y, rw, rh);
        lg.globalAlpha = 0.05; lg.fillRect(x, y, rw, rh);
      }
      lg.lineWidth = Math.max(1.5, p * 0.05);
      lg.beginPath();
      for (const q of rods) {
        const a = across(f, q), [x0, y0, x1, y1] = f.kind === 1 ? [f.x, a, f.x + w, a] : [a, f.y, a, f.y + h];
        lg.moveTo(x0, y0); lg.lineTo(x1, y1);
      }
      lg.globalAlpha = WOOD * 0.9; lg.stroke();
      if (f.kind !== 1) {
        // The beam, with a dot every third rod.
        const by = f.y + t + KINDS[f.kind].hz * f.bh;
        lg.globalAlpha = WOOD * 0.8; lg.fillRect(f.x, by, w, t);
        lg.globalAlpha = WOOD * 1.2;
        for (const q of rods) if (q % 3 === 0) disc(lg, across(f, q), by + t / 2, t * 0.28);
      }
      lg.globalAlpha = 1;
      for (const q of rods) if (!f.moving[q]) drawRod(lg, f, q);
      lg.restore();
    }

    /** Draws rod r's beads. */
    function drawRod(ctx: CanvasRenderingContext2D, f: Frame, r: number) {
      const K = KINDS[f.kind], a = across(f, r);
      const [bw, bh] = f.kind === 1 ? [f.bh * 0.94, f.p * 0.74] : [f.p * 0.86, f.bh * 0.94];
      for (let b = 0; b < f.per; b++) {
        const u = f.pos[r * f.per + b];
        let col, x, y;
        if (f.kind === 1) {
          // Wire r from the bottom; counted beads gather at the left.
          const x0 = f.x + f.p * 0.45;
          col = s.colors[(f.c + r * 2 + (b < 5 ? 0 : 1)) % nc];
          x = mix(x0 + (K.ez - (10 - b) + 0.5) * f.bh, x0 + (b + 0.5) * f.bh, u); y = a;
        } else {
          const up = b < K.hk, j = up ? b : b - K.hk, k = up ? K.hk : K.ek, z = up ? K.hz : K.ez;
          const beamTop = f.y + f.t + K.hz * f.bh, d = mix(z - (k - j - 0.5), j + 0.5, u) * f.bh;
          col = s.colors[(f.c + (f.kind === 0 ? r : up ? 0 : 1)) % nc];
          x = a; y = up ? beamTop - d : beamTop + f.t + d;
        }
        const sp = sprite(f.kind, col, bw, bh);
        ctx.drawImage(sp, x - bw / 2 - 2, y - bh / 2 - 2, sp.width / s.dpr, sp.height / s.dpr);
      }
    }

    /** A bead's sprite, w x h with a 2px margin: a double cone (soroban), a rounded bead (suanpan) or a ball. */
    function sprite(kind: number, col: string, w: number, h: number): HTMLCanvasElement {
      const key = `${kind}|${col}|${w.toFixed(1)}|${h.toFixed(1)}`;
      const hit = sprites.get(key);
      if (hit) return hit;
      const d = s.dpr, [c, g0] = offscreen(Math.ceil((w + 4) * d), Math.ceil((h + 4) * d));
      const g = g0 as CanvasRenderingContext2D;
      g.setTransform(d, 0, 0, d, 2 * d, 2 * d);
      g.beginPath();
      if (kind === 0) {
        const k = Math.min(h * 0.55, w * 0.3);
        g.moveTo(0, h / 2);
        for (const [x, y] of [[k, 0], [w - k, 0], [w, h / 2], [w - k, h], [k, h]]) g.lineTo(x, y);
        g.closePath();
      } else if (kind === 2) roundRect(g, 0, 0, w, h, h * 0.48);
      else g.arc(w / 2, h / 2, Math.min(w, h) / 2, 0, Math.PI * 2);
      g.fillStyle = g.strokeStyle = col;
      g.globalAlpha = FILL; g.fill();
      g.globalAlpha = EDGE; g.lineWidth = 1.5; g.stroke();
      // A soft highlight across the top.
      g.globalAlpha = s.dark ? 0.16 : 0.28; g.fillStyle = '#fff';
      g.beginPath();
      if (kind === 1) g.arc(w * 0.4, h * 0.36, Math.min(w, h) * 0.18, 0, Math.PI * 2);
      else roundRect(g, w * 0.22, h * 0.16, w * 0.56, h * 0.16, h * 0.08);
      g.fill();
      sprites.set(key, c);
      return c;
    }

    return {
      lay() {
        const { W, H } = s;
        const m = Math.min(W, H);
        sprites.clear();
        const plan = [];
        if (layout === 0) {
          // Sorobans down the page, as many as fit.
          const p0 = clamp(m * 0.085, 30, 76);
          const n = clamp(Math.round(W * 0.9 / p0), 7, 17), p = Math.min(p0, W * 0.92 / (n + 0.5)), bh = p * 0.42;
          const fh = 7.6 * bh + p * 0.6, k = clamp(Math.floor(H / (fh * 1.45)), 1, 4);
          for (let i = 0; i < k; i++) {
            plan.push({ kind: 0, n, p, bh, x: (W - (n + 0.5) * p) / 2, y: H * (i + 0.5) / k - fh / 2, step: 1,
              every: 0.8 + i * 0.35 });
          }
        } else if (layout === 1) {
          // One counting frame, or two on a tall page.
          const k = H > W * 1.5 ? 2 : 1;
          const n = 10, p = Math.min(H * 0.84 / k / (n + 0.5), W * 0.92 / 13.5, 72);
          const bh = p * 0.8, fw = 15 * bh + p * 0.9, fh = (n + 0.5) * p;
          for (let i = 0; i < k; i++) {
            plan.push({ kind: 1, n, p, bh, x: (W - fw) / 2, y: H * (i + 0.5) / k - fh / 2, step: 1,
              every: 0.75 + i * 0.4 });
          }
        } else {
          // A grid of small suanpans, each counting in its own steps; at most about 16.
          const box = Math.max(clamp(m * 0.42, 160, 300), Math.sqrt(W * H / 16));
          const cols = Math.max(1, Math.floor(W / (box * 1.15))), rows = Math.max(1, Math.floor(H / (box * 0.9)));
          const steps = [1, 3, 7, 12, 25, 9, 2, 50, 5, 11, 4, 101];
          for (let i = 0; i < cols * rows; i++) {
            const n = 5 + (i * 7) % 3, p = box / (n + 0.5) * 0.9, bh = p * 0.4;
            const fw = (n + 0.5) * p, fh = 9.9 * bh + p * 0.6;
            const c = i % cols, r = Math.floor(i / cols);
            plan.push({ kind: 2, n, p, bh, step: steps[i % steps.length], every: 0.9 + (i % 4) * 0.3,
              x: W * (c + 0.5) / cols - fw / 2 + (r % 2 ? 0.06 : -0.06) * W / cols, y: H * (r + 0.5) / rows - fh / 2 });
          }
        }
        const old = frames;
        frames = plan.map((q, i) => {
          const f = old[i] && old[i].n === q.n && old[i].kind === q.kind ? old[i] : frame(q.kind, q.n, q.step, q.every);
          const K = KINDS[f.kind], t = q.p * 0.2;
          f.p = q.p; f.bh = q.bh; f.t = t; f.x = Math.round(q.x); f.y = Math.round(q.y);
          [f.w, f.h] = f.kind === 1 ? [K.ez * f.bh + f.p * 0.9, f.n * f.p + f.p * 0.5]
            : [f.n * f.p + f.p * 0.5, (K.hz + K.ez) * f.bh + t * 3];
          paint(f);
          return f;
        });
      },
      step(dt) {
        now += dt;
        for (const f of frames) advance(f, dt);
      },
      draw() {
        for (const f of frames) {
          s.ctx.drawImage(f.cv, f.x - 4, f.y - 4, f.cv.width / s.dpr, f.cv.height / s.dpr);
          for (let r = 0; r < f.n; r++) if (f.moving[r]) drawRod(s.ctx, f, r);
        }
      },
    };
  });
}
