// Stack: icons drop into columns and pile up, and full rows clear like a falling-block game.
// Layouts: a narrow walled well, a low pile across the floor, or a pile icons slide into sideways.

import { iconStage } from './icon-stage.js';
import { clamp } from './stage.js';

const ACCEL = 9;     // cells/s²
const VMAX = 4.5;    // cells/s
const CLEAR = 1;     // seconds a full row takes to fade
const ALPHA = 0.56;

export function start(host: HTMLElement, opts: import('./stage.js').StageOptions): () => void {
  return iconStage(host, opts, (s) => {
    const { rng, layout } = s;
    const side = layout === 2;
    let cell = 40, x0 = 0, base = 0, maxRows = 4, top = 10, gap = 0.5, wait = 0, warmed = 0;
    // The row fading out, and how far through it is.
    let clearing = -1, cu = 0;
    /** An icon in a column, its slot its index there: y is where it is now in cells from the floor
     * (above its slot while it falls), v its speed in cells/s and land the seconds since it landed. */
    const drop = () => ({ k: rng.random() < 0.2 ? 0 : rng.int(s.n), y: top + rng.random() * 0.5, v: 0, land: 9 });
    const cols: ReturnType<typeof drop>[][] = [];

    function step(dt: number): void {
      wait -= dt;
      if (wait <= 0) {
        wait = gap * (0.7 + rng.random() * 0.6);
        // At random so the pile grows ragged, never into a full column or one still receiving.
        const open = cols.flatMap((c, i) =>
          c.length < maxRows && !(c.length && c[c.length - 1].y > top - 2) ? [i] : []);
        if (open.length) cols[open[rng.int(open.length)]].push(drop());
      }
      for (const c of cols) c.forEach((p, slot) => {
        p.land += dt;
        if (p.y <= slot) return;
        p.v = Math.min(VMAX, p.v + ACCEL * dt);
        p.y -= p.v * dt;
        if (p.y <= slot) Object.assign(p, { y: slot, v: 0, land: 0 });
      });
      if (clearing >= 0) {
        cu += dt / CLEAR;
        if (cu >= 1) {
          for (const c of cols) c.splice(clearing, 1);
          clearing = -1;
        }
        return;
      }
      // The lowest row with a landed icon in every column fades out.
      cu = 0;
      for (let r = 0; r < maxRows && clearing < 0; r++) {
        if (cols.every((c) => c[r] && c[r].y === r && c[r].v === 0)) clearing = r;
      }
    }

    /** Screen centre of a spot `y` cells up column `i`. */
    const at = (i: number, y: number) => side
      ? [x0 + (y + 0.5) * cell, base + (i + 0.5) * cell]
      : [x0 + (i + 0.5) * cell, base - (y + 0.5) * cell];

    return {
      lay() {
        const m = Math.min(s.W, s.H), pad = clamp(m * 0.04, 10, 28);
        let n;
        if (layout === 0) {
          cell = clamp(m / 9, 38, 70);
          n = clamp(Math.floor(s.W * 0.66 / cell), 5, 8);
          maxRows = clamp(Math.floor(44 / n), 3, Math.floor((s.H - 2 * pad) / cell) - 2);
          gap = 0.55;
        } else if (layout === 1) {
          cell = clamp(m / 8, 40, 76);
          n = Math.min(12, Math.floor((s.W - 2 * pad) / cell));
          maxRows = clamp(Math.floor(50 / n), 3, 5);
          gap = 2.2 / n;
        } else {
          cell = clamp(m / 8.5, 38, 72);
          n = Math.min(11, Math.floor((s.H - 2 * pad) / cell));
          maxRows = clamp(Math.floor(44 / n), 3, Math.floor((s.W - 2 * pad) / cell) - 2);
          gap = 0.5;
        }
        x0 = side ? pad : (s.W - n * cell) / 2;
        base = side ? (s.H - n * cell) / 2 : s.H - pad;
        top = (side ? s.W - x0 : base) / cell + 0.2;
        while (cols.length < n) cols.push([]);
        if (cols.length > n) { cols.length = n; clearing = -1; }
        for (const c of cols) {
          c.length = Math.min(c.length, maxRows);
          for (const p of c) p.y = Math.min(p.y, top);
        }
        // The first lay starts with a pile already grown.
        for (; warmed < 600; warmed++) step(1 / 15);
      },
      step,
      draw() {
        const { ctx } = s;
        const n = cols.length;
        // The walls: a well, a floor, or the side wall.
        ctx.strokeStyle = s.colors[0];
        ctx.globalAlpha = s.dark ? 0.3 : 0.4;
        ctx.lineWidth = 2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        if (layout === 0) {
          const h = (maxRows + 1.5) * cell, r = x0 + n * cell + 4;
          ctx.moveTo(x0 - 4, base - h); ctx.lineTo(x0 - 4, base + 3); ctx.lineTo(r, base + 3); ctx.lineTo(r, base - h);
        } else if (layout === 1) {
          ctx.moveTo(x0 - cell * 0.3, base + 3); ctx.lineTo(x0 + n * cell + cell * 0.3, base + 3);
        } else {
          ctx.moveTo(x0 - 3, base - cell * 0.3); ctx.lineTo(x0 - 3, base + n * cell + cell * 0.3);
        }
        ctx.stroke();
        // The row going, as a soft band that rises and falls once.
        if (clearing >= 0) {
          const [a, b] = at(0, clearing), [c, d] = at(n - 1, clearing);
          ctx.fillStyle = s.colors[1 % s.colors.length];
          ctx.globalAlpha = 0.16 * Math.sin(Math.PI * cu);
          const h = cell * 0.5;
          ctx.fillRect(a - h, b - h, side ? cell : c - a + cell, side ? d - b + cell : cell);
        }
        cols.forEach((c, i) => {
          c.forEach((p, slot) => {
            const [x, y] = at(i, p.y);
            const fade = slot === clearing ? 1 - cu : 1;
            if (fade <= 0 || y < -cell || x > s.W + cell) return;
            // A short squash on landing, kept sitting on its slot.
            const sq = p.land < 0.24 ? 0.13 * Math.sin(Math.PI * p.land / 0.24) : 0;
            const sz = cell * 0.84 * (slot === clearing ? 1 - 0.25 * cu : 1);
            if (side) s.icon(p.k, x - sz * sq / 2, y, sz * (1 - sq * 0.5), 0, ALPHA * fade, -1);
            else s.icon(p.k, x, y + sz * sq / 2, sz, 0, ALPHA * fade, 0, 1 - sq);
          });
        });
      },
    };
  });
}
