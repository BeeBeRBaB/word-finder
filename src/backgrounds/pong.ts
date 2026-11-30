// Pong: self-playing paddle games whose paddles aim ahead and sometimes miss. Layouts: one big
// court; a wall of small courts each with its own rally; a four-player court, a paddle on every side.

import { stage, TAU, clamp } from './stage.js';

const TRAIL = 7;
// Blocky 3x5 digits: each a row of three bits per octal digit, top row first.
const DIGITS = ['75557', '26227', '71747', '71317', '55711', '74717', '74757', '71122', '75757', '75717'];

export function start(host: HTMLElement, opts: import('./stage.js').StageOptions): () => void {
  return stage(host, opts, (s) => {
    const { rng } = s;
    const nc = s.colors.length;
    let courts: Court[] = [];

    /** The courts for this size: one, or (layout 1) a wall of small ones. */
    function layCourts(): Court[] {
      const m = clamp(Math.min(s.W, s.H) * 0.05, 12, 48);
      if (s.layout !== 1) return [court(m, m, s.W - 2 * m, s.H - 2 * m)];
      const side = clamp(Math.min(s.W, s.H) * 0.55, 220, 520);
      const cols = Math.max(1, Math.round(s.W / (side * 1.3)));
      const rows = Math.max(cols > 1 ? 1 : 2, Math.round(s.H / side));
      const cw = (s.W - m * (cols + 1)) / cols, ch = (s.H - m * (rows + 1)) / rows;
      const out: Court[] = [];
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) out.push(court(m + c * (cw + m), m + r * (ch + m), cw, ch));
      }
      return out;
    }

    /** A court; its ball and trail (x, y pairs, newest last) are court-relative, and a paddle's pos runs
     * along its wall (side: left, right, top, bottom) in px from the court's top or left edge. */
    function court(x: number, y: number, w: number, h: number) {
      const small = Math.min(w, h), r = clamp(small * 0.016, 3.5, 9);
      const base = clamp(Math.hypot(w, h) * 0.2, 90, 340);
      const c = { x, y, w, h, ball: [0, 0], vel: [0, 0], speed: base, base, wait: 0, trail: [] as number[], r,
        len: clamp(small * 0.17, 34, 130), thick: r * 1.7,
        pads: (s.layout === 2 ? [0, 1, 2, 3] : [0, 1])
          .map((side, i) => ({ side, pos: (side < 2 ? h : w) / 2, err: 0, c: i % nc, score: 0 })) };
      serve(c);
      return c;
    }
    type Court = ReturnType<typeof court>;

    /** @param toward side the serve heads for */
    function serve(c: Court, toward?: number) {
      c.ball = [c.w / 2, c.h / 2];
      c.speed = c.base;
      const to = toward ?? c.pads[rng.int(c.pads.length)].side;
      const a = (rng.random() - 0.5) * 0.9, dir = [Math.PI, 0, -Math.PI / 2, Math.PI / 2][to];
      c.vel = [Math.cos(dir + a) * c.speed, Math.sin(dir + a) * c.speed];
      c.wait = 0.9;
      c.trail.length = 0;
      aim(c);
    }

    /** Re-rolls each paddle's aiming error: mostly on target, sometimes a miss. */
    function aim(c: Court) {
      for (const p of c.pads) {
        p.err = rng.random() < 0.16
          ? rng.sign() * (c.len * (0.62 + rng.random() * 0.3) + c.r * 2)
          : (rng.random() - 0.5) * c.len * 0.7;
      }
    }

    /** Folds a coordinate into [lo, hi] the way a ball bouncing between two walls does. */
    function fold(v: number, lo: number, hi: number): number {
      const span = hi - lo;
      if (span <= 0) return lo;
      let u = (v - lo) % (2 * span);
      if (u < 0) u += 2 * span;
      return lo + (u > span ? 2 * span - u : u);
    }

    /** Moves a court on by dt; ax is a paddle's axis (0 for the left and right walls), along it the court's dims. */
    function tick(c: Court, dt: number) {
      const { r, len, thick, ball, vel } = c;
      const inset = thick * 1.6, dims = [c.w, c.h];
      // Paddles glide toward where the ball will cross their wall, or back to the middle.
      for (const p of c.pads) {
        const ax = p.side < 2 ? 0 : 1, along = dims[1 - ax];
        let target = along / 2;
        if ((p.side % 2 ? vel[ax] > 0 : vel[ax] < 0) && c.wait <= 0) {
          const plane = p.side % 2 ? dims[ax] - inset - thick - r : inset + thick + r;
          target = fold(ball[1 - ax] + vel[1 - ax] * (plane - ball[ax]) / vel[ax], r, along - r) + p.err;
        }
        target = clamp(target, len / 2, along - len / 2);
        const max = c.speed * 0.85 * dt;
        p.pos += clamp(target - p.pos, -max, max);
      }
      if (c.wait > 0) { c.wait -= dt; return; }
      ball[0] += vel[0] * dt; ball[1] += vel[1] * dt;
      const open = [0, 1, 2, 3];
      for (const p of c.pads) {
        open.splice(open.indexOf(p.side), 1);
        const ax = p.side < 2 ? 0 : 1, near = p.side % 2 === 0;
        const plane = near ? inset + thick : dims[ax] - inset - thick;
        const v = vel[ax], b = ball[ax];
        const crossing = near ? v < 0 && b - r < plane && b - r > plane - thick - Math.abs(v * dt)
          : v > 0 && b + r > plane && b + r < plane + thick + Math.abs(v * dt);
        if (!crossing) continue;
        const off = ball[1 - ax] - p.pos;
        if (Math.abs(off) > len / 2 + r) continue;
        // A hit: the further from the paddle's middle, the steeper it leaves.
        c.speed = Math.min(c.base * 1.6, c.speed * 1.04);
        const a = clamp(off / (len / 2), -1, 1) * 0.9, out = near ? 1 : -1;
        vel[ax] = Math.cos(a) * c.speed * out; vel[1 - ax] = Math.sin(a) * c.speed; ball[ax] = plane + out * r;
        aim(c);
      }
      // Bare walls bounce; a ball past a paddle's wall is a point.
      for (const side of open) {
        const ax = side < 2 ? 0 : 1, hi = dims[ax] - r;
        if (side % 2 === 0 && ball[ax] < r && vel[ax] < 0) { ball[ax] = r; vel[ax] = -vel[ax]; }
        if (side % 2 === 1 && ball[ax] > hi && vel[ax] > 0) { ball[ax] = hi; vel[ax] = -vel[ax]; }
      }
      const [x, y] = ball;
      const out = x < -r * 2 ? 0 : x > c.w + r * 2 ? 1 : y < -r * 2 ? 2 : y > c.h + r * 2 ? 3 : -1;
      if (out >= 0) {
        for (const p of c.pads) if (p.side !== out) p.score++;
        if (c.pads.some((p) => p.score > 9)) for (const p of c.pads) p.score = 0;
        serve(c, out);
      }
    }

    function advance(dt: number) {
      const n = Math.ceil(dt / (1 / 60));
      for (const c of courts) {
        for (let i = 0; i < n; i++) tick(c, dt / n);
        if (c.wait <= 0) {
          c.trail.push(c.ball[0], c.ball[1]);
          if (c.trail.length > TRAIL * 2) c.trail.splice(0, 2);
        }
      }
    }

    return {
      lay() {
        const old = courts;
        courts = layCourts();
        // A first frame mid-rally, with a trail behind the ball.
        if (courts.length !== old.length) for (let i = 0; i < 40; i++) advance(1 / 30);
        else {
          // Same courts at a new size: keep the rally where it is, scaled.
          courts.forEach((c, i) => {
            const o = old[i], fx = c.w / o.w, fy = c.h / o.h;
            c.ball = [o.ball[0] * fx, o.ball[1] * fy]; c.vel = [o.vel[0] * fx, o.vel[1] * fy];
            c.speed = Math.hypot(c.vel[0], c.vel[1]) || c.base; c.wait = o.wait;
            c.pads.forEach((p, k) => { p.score = o.pads[k].score; p.err = o.pads[k].err;
              p.pos = o.pads[k].pos * (p.side < 2 ? fy : fx); });
          });
        }
      },
      step: advance,
      draw() {
        const { ctx } = s;
        const lineA = s.dark ? 0.2 : 0.26;
        for (const c of courts) {
          ctx.save();
          ctx.translate(c.x, c.y);
          const inset = c.thick * 1.6, dash = c.r * 1.2;
          // Net: a dashed ring for four players, or a dashed line across the middle, walls as lines and scores.
          ctx.globalAlpha = lineA;
          ctx.fillStyle = s.ink;
          ctx.beginPath();
          if (s.layout === 2) {
            const R = Math.min(c.w, c.h) * 0.16;
            const k = Math.max(12, Math.round(TAU * R / (dash * 3)));
            for (let i = 0; i < k; i++) {
              const a = (i / k) * TAU;
              ctx.rect(c.w / 2 + Math.cos(a) * R - dash / 2, c.h / 2 + Math.sin(a) * R - dash / 2, dash, dash);
            }
            ctx.fill();
          } else {
            for (let y = dash; y < c.h; y += dash * 3) ctx.rect(c.w / 2 - dash / 2, y, dash, dash * 1.6);
            ctx.fill();
            ctx.strokeStyle = s.ink;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(0, 1); ctx.lineTo(c.w, 1); ctx.moveTo(0, c.h - 1); ctx.lineTo(c.w, c.h - 1);
            ctx.stroke();
            const px = clamp(Math.min(c.w, c.h) * 0.022, 4, 12);
            ctx.globalAlpha = lineA * 0.9;
            ctx.beginPath();
            for (let k = 0; k < 2; k++) {
              const row = DIGITS[c.pads[k].score % 10], x = c.w / 2 + px * (k ? 4 : -7);
              for (let j = 0; j < 5; j++) {
                for (let i = 0; i < 3; i++) if (+row[j] & (4 >> i)) ctx.rect(x + i * px, px * 3 + j * px, px, px);
              }
            }
            ctx.fill();
          }
          // Paddles.
          for (const p of c.pads) {
            ctx.globalAlpha = s.dark ? 0.5 : 0.55;
            ctx.fillStyle = s.colors[p.c];
            const a = p.pos - c.len / 2, at = p.side % 2 ? (p.side < 2 ? c.w : c.h) - inset - c.thick : inset;
            if (p.side < 2) ctx.fillRect(at, a, c.thick, c.len);
            else ctx.fillRect(a, at, c.len, c.thick);
          }
          // Ball and its fading trail.
          ctx.fillStyle = s.colors[c.pads.length % nc];
          const t = c.trail;
          for (let i = 0; i < t.length - 2; i += 2) {
            const u = (i / 2 + 1) / (t.length / 2), d = c.r * (0.5 + 0.5 * u);
            ctx.globalAlpha = 0.22 * u;
            ctx.fillRect(t[i] - d, t[i + 1] - d, d * 2, d * 2);
          }
          ctx.globalAlpha = s.dark ? 0.62 : 0.66;
          ctx.fillRect(c.ball[0] - c.r, c.ball[1] - c.r, c.r * 2, c.r * 2);
          ctx.restore();
        }
      },
    };
  });
}
