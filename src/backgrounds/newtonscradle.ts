// Newton's cradle: steel balls on V strings knock and swing. Layouts: a grid of small cradles on their
// own beats; one long cradle lifted, let go and run down; mixed cradles scattered about.

import { stage, clamp, byArea, smoothstep } from './stage.js';
import { roundRect, offscreen, disc } from './paint.js';

const G = 2100;   // gravity in px/s^2: a 120px string swings once in 1.5s
const LIFT = 2.2; // seconds a lift takes
const DECAY = 7;  // seconds for a swing to lose two thirds of its height

export function start(host: HTMLElement, opts: import('./stage.js').StageOptions): () => void {
  return stage(host, opts, (s) => {
    const { rng, layout: L } = s;
    const balls = s.colors.map((c) => ball(c, s.dark));
    let cradles: Cradle[] = [];
    let key = '';
    type Cradle = ReturnType<typeof cradle>;

    /** Middle x and rail y, string length L and ball radius r, n balls with k lifted, the frame ex beyond
     * each end string, most swing A0 (radians) and rate w; phase ph; colour c. A cycling one is at rest
     * (mode 0) for wait seconds, lifting (1, u 0..1) or swinging (2) at amplitude amp; a steady one
     * always swings at A0. @param room px free beside the row, either side */
    function cradle(x: number, y: number, len: number, r: number, n: number, room: number, cyc: boolean) {
      // The widest swing that still clears the edge of the room.
      const A0 = Math.min(0.62, Math.asin(clamp((room - r * 1.2) / len, 0.15, 0.95)));
      const ex = Math.min(room, len * Math.sin(A0) + r * 1.6);
      return { x, y, L: len, r, n, ex, k: 1 + rng.int(n > 5 ? 3 : 2), A0, w: Math.sqrt(G / len),
        ph: rng.random() * Math.PI * 2, c: rng.int(balls.length), cyc, mode: 2, u: 0,
        wait: 0, amp: A0 * (0.35 + rng.random() * 0.6) };
    }

    /** Fresh cradles for this size. */
    function deal(): void {
      const m = Math.min(s.W, s.H);
      cradles = [];
      if (L === 0) {
        const r = clamp(m * 0.026, 9, 20), len = r * 5.2;
        const cw = 10 * r + 2 * len * 0.62 + r * 4, ch = len + r * 6;
        const cols = clamp(Math.floor(s.W / cw), 1, 6), rows = clamp(Math.floor(s.H / ch), 1, 5);
        const gx = s.W / cols, gy = s.H / rows;
        for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
          const n = 4 + rng.int(3);
          const x = gx * (i + 0.5) + (j % 2 ? gx * 0.08 : -gx * 0.08);
          cradles.push(cradle(x, gy * (j + 0.5) - len * 0.55, len, r, n, (gx - n * 2 * r) / 2, false));
        }
      } else if (L === 1) {
        // A tall screen gets two, one above the other.
        const rows = s.H > s.W * 1.2 ? 2 : 1, gy = s.H / rows;
        const r = clamp(m * 0.045, 15, 44);
        const n = clamp(Math.floor(s.W * 0.55 / (2 * r)) | 1, 5, 11);
        const len = clamp(gy * 0.42, r * 4, r * 9);
        for (let j = 0; j < rows; j++) {
          const c = cradle(s.W / 2, gy * j + (gy - len - r * 4) / 2, len, r, n, (s.W - n * 2 * r) / 2 - r, true);
          c.k = 1 + rng.int(3);
          if (j) { c.mode = 0; c.amp = 0; c.wait = 5; }
          cradles.push(c);
        }
      } else {
        const sizes = [0.04, 0.03, 0.021];
        const want = byArea(s, 90000, 4, 14);
        const boxes: number[][] = [];
        for (let tries = 0; tries < 400 && cradles.length < want; tries++) {
          // Two big ones first, then a few middling, then small ones in the gaps.
          const cls = tries > 200 ? 2 : cradles.length < 2 ? 0 : cradles.length < 5 ? 1 : 2;
          const r = clamp(m * sizes[cls] * (0.9 + rng.random() * 0.2), 7, 28);
          const n = 3 + rng.int(4), len = r * (4.5 + rng.random() * 2);
          const room = len * 0.5 + r * 1.2, half = n * r + room + r * 2, h = len * 1.15 + r * 5;
          const x = half + rng.random() * (s.W - 2 * half), y = len * 0.15 + r + rng.random() * (s.H - h - r);
          if (s.W < 2 * half || s.H < h + 2 * r) continue;
          const box = [x - half, y - len * 0.15 - r, x + half, y + h];
          if (boxes.some((b) => box[0] < b[2] && b[0] < box[2] && box[1] < b[3] && b[1] < box[3])) continue;
          boxes.push(box);
          const c = cradle(x, y, len, r, n, room, true);
          // Most start at rest, waiting their turn; a few are already swinging.
          if (rng.random() < 0.6) { c.mode = 0; c.wait = rng.random() * 14; c.amp = 0; }
          cradles.push(c);
        }
      }
    }

    /** Swing angle of each end's moving balls. */
    function swing(c: Cradle): number {
      if (!c.cyc) return c.A0 * 0.8 * Math.sin(c.ph);
      return c.mode === 0 ? 0 : c.mode === 1 ? c.amp * smoothstep(c.u) : c.amp * Math.sin(c.ph);
    }

    return {
      lay() {
        const k = `${s.W}x${s.H}`;
        if (k !== key) { key = k; deal(); }
      },
      step(dt) {
        for (const c of cradles) {
          if (!c.cyc) { c.ph += c.w * dt; continue; }
          if (c.mode === 0) {
            c.wait -= dt;
            if (c.wait > 0) continue;
            c.mode = 1; c.u = 0;
            c.amp = c.A0 * (0.6 + rng.random() * 0.4); c.k = 1 + rng.int(c.n > 5 ? 3 : 2);
          } else if (c.mode === 1) {
            c.u += dt / LIFT;
            if (c.u >= 1) { c.mode = 2; c.ph = Math.PI / 2; }
          } else {
            c.ph += c.w * dt;
            c.amp *= Math.exp(-dt / DECAY);
            // Let it come to rest at the bottom of a swing, where nothing visibly jumps.
            if (c.amp >= 0.01 || Math.abs(Math.sin(c.ph)) >= 0.2) continue;
            c.mode = 0; c.amp = 0;
            c.wait = L === 1 ? 2 + rng.random() * 2 : 4 + rng.random() * 16;
          }
        }
      },
      draw() {
        const { ctx } = s;
        const frame = new Path2D(), strings = new Path2D(), base = new Path2D(), shade = new Path2D();
        const shown: number[][] = [];   // each ball's x, y, radius and colour
        for (const c of cradles) {
          const { r, n, L: len } = c;
          const x0 = c.x - (n - 1) * r, x1 = c.x + (n - 1) * r;
          const ox = r * 0.5, oy = len * 0.12;
          const by = c.y + len + r * 2.2, ex = c.ex;
          // Rails front and back, the end posts down to the base, the base plate.
          for (const [dx, dy, foot] of [[0, 0, by], [ox, -oy, by - r * 0.6]]) {
            frame.moveTo(x0 - ex + dx, c.y + dy); frame.lineTo(x1 + ex + dx, c.y + dy);
            for (const px of [x0 - ex + dx, x1 + ex + dx]) { frame.moveTo(px, c.y + dy); frame.lineTo(px, foot); }
          }
          // roundRect uses only the calls a path shares with a context.
          const plate = base as unknown as CanvasRenderingContext2D;
          roundRect(plate, x0 - ex - r, by, x1 - x0 + 2 * ex + 2 * r + ox, r * 0.9, r * 0.3);
          const a = swing(c);
          for (let i = 0; i < n; i++) {
            const th = (a > 0 && i >= n - c.k) || (a < 0 && i < c.k) ? a : 0;
            const px = x0 + i * 2 * r;
            const bx = px + Math.sin(th) * len, byy = c.y + Math.cos(th) * len;
            strings.moveTo(px, c.y); strings.lineTo(bx, byy - r * 0.9);
            strings.moveTo(px + ox, c.y - oy); strings.lineTo(bx, byy - r * 0.9);
            shade.moveTo(bx + r * 0.8, by - r * 0.15);
            shade.ellipse(bx, by - r * 0.15, r * 0.8, r * 0.2, 0, 0, Math.PI * 2);
            shown.push([bx, byy, r, c.c]);
          }
        }
        ctx.lineCap = 'round';
        ctx.strokeStyle = s.ink;
        ctx.fillStyle = s.ink;
        ctx.globalAlpha = s.dark ? 0.1 : 0.12;
        ctx.fill(base); ctx.fill(shade);
        ctx.globalAlpha = s.dark ? 0.42 : 0.5;
        ctx.lineWidth = 2;
        ctx.stroke(frame);
        ctx.globalAlpha = s.dark ? 0.3 : 0.38;
        ctx.lineWidth = 1;
        ctx.stroke(strings);
        ctx.globalAlpha = s.dark ? 0.6 : 0.55;
        for (const [x, y, r, c] of shown) ctx.drawImage(balls[c], x - r, y - r, r * 2, r * 2);
      },
    };
  });
}

/** A shiny ball in `color`, lit from the upper left, as a sprite. */
function ball(color: string, dark: boolean): HTMLCanvasElement {
  const [c, g] = offscreen(64);
  if (!g) return c;
  g.fillStyle = color;
  disc(g, 32, 32, 30);
  g.globalCompositeOperation = 'source-atop';
  /** Paints a gradient through [offset, colour] stops over the ball. */
  const shine = (grad: CanvasGradient, stops: [number, string][]) => {
    for (const [o, color] of stops) grad.addColorStop(o, color);
    g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
  };
  // A shadow away from the light, then the highlight.
  shine(g.createRadialGradient(24, 22, 4, 32, 32, 34),
    [[0, 'rgba(0,0,0,0)'], [0.7, 'rgba(0,0,0,.15)'], [1, dark ? 'rgba(0,0,0,.55)' : 'rgba(0,0,0,.4)']]);
  shine(g.createRadialGradient(22, 20, 0, 22, 20, 14), [[0, 'rgba(255,255,255,.85)'], [1, 'rgba(255,255,255,0)']]);
  return c;
}
