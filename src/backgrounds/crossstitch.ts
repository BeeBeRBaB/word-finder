// Cross-stitch: a needle stitches X by X on aida, half stitches out and back across each run.
// Layouts: a sampler of small motifs; bands of border pattern, a needle each; embroidery hoops.

import { stage, TAU, clamp, mix, byArea } from './stage.js';
import { offscreen } from './paint.js';

// Motifs: rows of cells, '.' bare cloth, 1-3 the thread colour.
const MOTIFS: string[][] = [
  ['.11...11.', '1111.1111', '111111111', '111111111', '.1111111.', '..11111..', '...111...', '....1....'],
  ['....1....', '...111...', '..11111..', '...111...', '..11111..', '.1111111.', '..11111..', '.1111111.', '111111111',
    '....2....', '....2....'],
  ['....1....', '...111...', '..11111..', '.1111111.', '111111111', '.2222222.', '.2332332.', '.2222222.', '.2223222.',
    '.2223222.'],
  ['...111...', '..11111..', '.1122211.', '.1122211.', '..11111..', '...111...', '....3....', '.33.3....', '..333.33.',
    '....333..', '....3....'],
  ['..11......', '.1311.....', '11111...1.', '..1111.11.', '..111111..', '...1111...', '....2.....', '...22.....'],
  ['..11111..', '.1131311.', '113111311', '111111111', '...222...', '...222...', '..22222..'],
  ['....3....', '....3....', '...111...', '..1.1.1..', '.1111111.', '..2...2..', '.2.2.2.2.', '..2...2..'],
  ['....1....', '...121...', '..12221..', '.1223221.', '..12221..', '...121...', '....1....'],
];

/** Strokes a straight thread from x0, y0 to x1, y1. */
function line(g: CanvasRenderingContext2D, alpha: number, color: string, width: number, x0: number, y0: number,
  x1: number, y1: number) {
  g.globalAlpha = alpha;
  g.strokeStyle = color;
  g.lineWidth = width;
  g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
}

export function start(host: HTMLElement, opts: import('./stage.js').StageOptions): () => void {
  return stage(host, opts, (s) => {
    const { rng, layout } = s;
    const A = s.dark ? 0.66 : 0.7, nc = s.colors.length, rate = layout === 1 ? 0.045 : 0.075;
    /** A piece of work: seq its half stitches in order (cell * 2, + 1 crossing), k done; fade when it
     * began to fade (-1 not); hoop its radius (0: plain cloth); cx, cy its middle. */
    type Work = ReturnType<typeof work>;
    const needle = () => ({ w: null as Work | null, acc: 0 });
    let works: Work[] = [];
    let needles: ReturnType<typeof needle>[] = [];
    let cs = 12, ox = 0, oy = 0, lastW = 0, lastH = 0, wait = 0;
    /** The weave as a tile one cell square at device pixels, filled across the screen. */
    let cloth: CanvasPattern|null = null;
    const [tile, tg] = offscreen(1) as [HTMLCanvasElement, CanvasRenderingContext2D];
    /** Sampler cells, band rows or hoop spots. */
    let slots: Record<'x' | 'y' | 'w' | 'h', number>[] = [];

    /** The order a stitcher works: row by row, each run of one colour out and back. */
    function order(cell: Uint8Array, cols: number, rows: number): number[] {
      const seq = [];
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols;) {
          const v = cell[r * cols + c];
          let e = c;
          while (e < cols && cell[r * cols + e] === v) e++;
          if (v) {
            for (let i = c; i < e; i++) seq.push((r * cols + i) * 2);
            for (let i = e - 1; i >= c; i--) seq.push((r * cols + i) * 2 + 1);
          }
          c = e;
        }
      }
      return seq;
    }

    /** A motif's cells, sometimes mirrored, or a random four-way symmetric one. */
    function motif(): [Uint8Array, number, number] {
      if (rng.random() < 0.25) {
        // A snowflake-like tile: one quarter at random, mirrored both ways.
        const h = 5, n = h * 2 - 1, cell = new Uint8Array(n * n);
        for (let r = 0; r < h; r++) {
          for (let c = 0; c < h; c++) {
            const v = rng.random() < (r === h - 1 || c === h - 1 ? 0.75 : 0.45) ? 1 + (Math.max(r, c) % 3) : 0;
            for (const [rr, cc] of [[r, c], [n - 1 - r, c], [r, n - 1 - c], [n - 1 - r, n - 1 - c]]) {
              cell[rr * n + cc] = v;
            }
          }
        }
        return [cell, n, n];
      }
      const m = MOTIFS[rng.int(MOTIFS.length)], flip = rng.random() < 0.5, rows = m.length, cols = m[0].length;
      const cell = new Uint8Array(rows * cols);
      m.forEach((row, r) => {
        for (let c = 0; c < cols; c++) cell[r * cols + c] = Number(row[flip ? cols - 1 - c : c].replace('.', '0'));
      });
      return [cell, cols, rows];
    }

    /** A border band's cells: a repeating figure between two edge lines. */
    function band(cols: number, rows: number): Uint8Array {
      const cell = new Uint8Array(cols * rows), kind = rng.int(4), p = 6 + 2 * rng.int(3), mid = (rows - 1) / 2;
      const H = ['.1.1.', '11111', '.111.', '..1..'];
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const alt = 1 + Math.floor(c / p) % 2;
          let v = 0;
          if (r === 0 || r === rows - 1) v = 3;
          else if (kind === 0) {
            // Zigzag.
            v = Math.abs(r - (Math.abs((c % p) - p / 2) / (p / 2) * (rows - 3) + 1)) < 0.6 ? 1 : 0;
          } else if (kind === 1) {
            // Diamonds with a dot inside.
            const d = Math.abs((c % p) - p / 2) + Math.abs(r - mid);
            v = Math.abs(d - Math.min(p / 2, mid - 0.5)) < 0.6 ? 1 : d < 0.6 ? 2 : 0;
          } else if (kind === 2) {
            // A row of small hearts.
            const hx = c % p - Math.floor((p - 5) / 2), hy = r - Math.round(mid - 1.5);
            v = hx >= 0 && hx < 5 && hy >= 0 && hy < 4 && H[hy][hx] === '1' ? alt : 0;
          } else {
            // Crosses on a chequer.
            const cx = c % p - p / 2, cy = r - mid;
            v = (cx === 0 && Math.abs(cy) <= 1.5) || (Math.abs(cy) < 0.6 && Math.abs(cx) <= 1.5) ? alt : 0;
          }
          cell[r * cols + c] = v;
        }
      }
      return cell;
    }

    /** A piece of work over cells z px square, with its canvas. */
    function work(x: number, y: number, cell: Uint8Array, cols: number, rows: number, z: number, hoop = 0, slot = -1) {
      const cv = document.createElement('canvas');
      const w = { x, y, cols, rows, cs: z, cell, seq: order(cell, cols, rows), k: 0, c0: rng.int(nc), cv,
        g: cv.getContext('2d')!, fade: -1, hoop, slot, cx: x + cols * z / 2, cy: y + rows * z / 2 };
      render(w);
      return w;
    }
    /** The canvas's box about the work: room for the hoop, else a cell's margin. */
    function frame(w: Work): number[] {
      const r = w.hoop + w.cs * 1.2;
      return w.hoop ? [w.cx - r, w.cy - r * 1.25, r * 2, r * 2.25]
        : [w.x - w.cs, w.y - w.cs, (w.cols + 2) * w.cs, (w.rows + 2) * w.cs];
    }
    /** Redraws a work's canvas: its hoop and cloth, and the stitches done. */
    function render(w: Work) {
      const [fx, fy, fw, fh] = frame(w), { g, cx, cy, hoop: r } = w;
      w.cv.width = Math.ceil(fw * s.dpr); w.cv.height = Math.ceil(fh * s.dpr);
      g.setTransform(s.dpr, 0, 0, s.dpr, -fx * s.dpr, -fy * s.dpr);
      g.lineCap = 'round';
      if (r) {
        // The cloth in the hoop, its weave, then the wooden rings and the clasp.
        g.save();
        g.beginPath(); g.arc(cx, cy, r, 0, TAU);
        g.globalAlpha = s.dark ? 0.1 : 0.14;
        g.fillStyle = s.ink; g.fill();
        g.clip();
        g.globalAlpha = s.dark ? 0.12 : 0.13;
        g.strokeStyle = s.ink; g.lineWidth = 1;
        g.beginPath();
        for (let x = w.x - Math.ceil(r / w.cs) * w.cs; x < cx + r; x += w.cs) {
          g.moveTo(x, cy - r); g.lineTo(x, cy + r);
        }
        for (let y = w.y - Math.ceil(r / w.cs) * w.cs; y < cy + r; y += w.cs) {
          g.moveTo(cx - r, y); g.lineTo(cx + r, y);
        }
        g.stroke();
        g.restore();
        const wood = s.colors[(w.c0 + 2) % nc], t = clamp(r * 0.06, 4, 9);
        g.strokeStyle = wood;
        const rings = [[s.dark ? 0.45 : 0.5, t, r + t * 0.5], [s.dark ? 0.3 : 0.35, t * 0.6, r + t * 1.3]];
        for (const [alpha, width, ring] of rings) {
          g.globalAlpha = alpha;
          g.lineWidth = width;
          g.beginPath(); g.arc(cx, cy, ring, 0, TAU); g.stroke();
        }
        g.globalAlpha = s.dark ? 0.5 : 0.55;
        g.fillStyle = wood;
        g.fillRect(cx - t * 1.1, cy - r - t * 3.6, t * 2.2, t * 2.4);
      }
      for (let i = 0; i < w.k; i++) stitch(w, w.seq[i]);
    }
    /** Half stitch q's ends, inset e from its cell's corners. */
    function ends(w: Work, q: number, e: number): number[] {
      const i = q >> 1, c = i % w.cols, z = w.cs, x = w.x + c * z, y = w.y + (i - c) / w.cols * z;
      return q & 1 ? [x + z - e, y + z - e, x + e, y + e] : [x + e, y + z - e, x + z - e, y + e];
    }
    const floss = (w: Work, q: number) => s.colors[(w.c0 + w.cell[q >> 1]) % nc];
    /** Sews half stitch q onto a work's canvas, with the sheen of the floss along it. */
    function stitch(w: Work, q: number) {
      const z = w.cs, [x0, y0, x1, y1] = ends(w, q, z * 0.14);
      line(w.g, A, floss(w, q), z * 0.28, x0, y0, x1, y1);
      const nx = (y1 - y0) / z * 0.06 * z, ny = -(x1 - x0) / z * 0.06 * z;
      line(w.g, A * (s.dark ? 0.35 : 0.45), '#fff', z * 0.07, x0 + nx, y0 + ny, x1 + nx, y1 + ny);
    }

    const hoops = () => byArea(s, 260000, 2, 6);
    /** Snaps a px position to the cloth's weave. */
    const snap = (v: number, o: number): number => o + Math.round((v - o) / cs) * cs;

    /** A new piece for a slot (layouts 0, 1) or a clear spot (layout 2), or null where none is clear. */
    function make(si: number): Work|null {
      const b = slots[si];
      if (layout === 1) {
        const cols = Math.ceil(s.W / cs) + 1, rows = Math.round(b.h / cs);
        return work(snap(0, ox) - cs, snap(b.y, oy), band(cols, rows), cols, rows, cs, 0, si);
      }
      const [cell, cols, rows] = motif();
      if (layout === 0) {
        const x = snap(b.x + (b.w - cols * cs) / 2, ox), y = snap(b.y + (b.h - rows * cs) / 2, oy);
        return work(x, y, cell, cols, rows, cs, 0, si);
      }
      // A hoop somewhere clear, away from the middle where it can be.
      const R = clamp(Math.min(s.W, s.H) * 0.17, 66, 170), z = Math.min(cs * 1.5, R * 1.45 / Math.max(cols, rows));
      let best = -Infinity, at = { x: 0, y: 0 };
      for (let t = 0; t < 14; t++) {
        const x = mix(R * 1.25, s.W - R * 1.25, rng.random()), y = mix(R * 1.55, s.H - R * 1.25, rng.random());
        const far = Math.min(s.W + s.H,
          ...works.filter((o) => o.fade < 0).map((o) => Math.hypot(o.cx - x, o.cy - y) - o.hoop - R * 1.25));
        const score = Math.min(far, R) * 3 + Math.hypot(x - s.W / 2, y - s.H / 2) * 0.3;
        if (score > best) { best = score; at = { x, y }; }
      }
      return best < 0 && works.length ? null : work(at.x - cols * z / 2, at.y - rows * z / 2, cell, cols, rows, z, R);
    }

    /** What a free needle takes on next. */
    function assign(n: ReturnType<typeof needle>, ni: number) {
      n.w = null;
      if (layout === 1) {
        // Each band has its own needle; a finished band holds, fades, and is worked anew.
        const old = works.find((w) => w.slot === ni && w.fade < 0);
        if (old && old.k >= old.seq.length) { old.fade = s.t + 6; n.acc = -8.5; }
        n.w = old && old.fade < 0 ? old : make(ni);
        if (n.w && n.w !== old) works.push(n.w);
        return;
      }
      if (s.t < wait) return;
      const live = works.filter((w) => w.fade < 0);
      if (live.length < (layout === 0 ? slots.length : hoops())) {
        const free = slots.map((_, i) => i).filter((i) => !live.some((w) => w.slot === i));
        n.w = make(layout === 0 ? free[rng.int(free.length)] : -1);
        if (n.w) { works.push(n.w); n.acc = -0.6; return; }
      }
      // Full: after a hold, the oldest is taken out and its place worked again.
      if (live.length) { live[0].fade = s.t + 3; wait = s.t + 5.2; }
    }

    /** Lays out fresh cloth and stitches much of it, so a still frame shows the idea. */
    function build() {
      lastW = s.W; lastH = s.H;
      cs = clamp(Math.round(Math.min(s.W, s.H) * 0.022), 8, 15);
      ox = (s.W % cs) / 2; oy = (s.H % cs) / 2;
      works = []; slots = []; wait = 0;
      weave();
      if (layout === 0) {
        const cols = clamp(Math.round(s.W / (cs * 15)), 2, 8), rows = clamp(Math.round(s.H / (cs * 15)), 2, 6);
        const w = s.W / cols, h = s.H / rows;
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) slots.push({ x: c * s.W / cols, y: r * s.H / rows, w, h });
        }
      } else if (layout === 1) {
        const rows = 7 + 2 * rng.int(2), n = clamp(Math.floor(s.H / (cs * (rows + 4))), 2, 6), gap = s.H / n;
        for (let i = 0; i < n; i++) slots.push({ x: 0, y: gap * (i + 0.5) - rows * cs / 2, w: s.W, h: rows * cs });
      }
      needles = Array.from({ length: layout === 1 ? slots.length : 1 }, needle);
      // Warm up: whole pieces done, and the one in hand part-way.
      if (layout === 1) {
        needles.forEach((n, i) => {
          assign(n, i);
          const w = n.w!;
          w.k = Math.floor(w.seq.length * (0.3 + rng.random() * 0.65));
          render(w);
        });
        return;
      }
      const done = layout === 0 ? Math.max(1, slots.length - 1 - rng.int(Math.ceil(slots.length * 0.3))) : hoops() - 1;
      for (let i = 0; i <= done; i++) {
        assign(needles[0], 0);
        const w = needles[0].w;
        if (!w) break;
        w.k = i < done ? w.seq.length : Math.floor(w.seq.length * (0.25 + rng.random() * 0.5));
        render(w);
      }
      needles[0].acc = 0;
    }

    /** Paints the weave tile: one line down its left and one along its top. */
    function weave() {
      if (layout === 2) return;
      tile.width = tile.height = Math.max(2, Math.round(cs * s.dpr));
      tg.globalAlpha = s.dark ? 0.07 : 0.09;
      tg.fillStyle = s.ink;
      const t = Math.max(1, Math.round(s.dpr));
      tg.fillRect(0, 0, t, tile.height); tg.fillRect(t, 0, tile.width - t, t);
      cloth = s.ctx.createPattern(tile, 'repeat');
    }

    s.onDpr = () => { weave(); for (const w of works) render(w); };

    return {
      lay() {
        if (s.W !== lastW || s.H !== lastH) build();
      },
      step(dt) {
        needles.forEach((n, i) => {
          if (!n.w) return assign(n, i);
          n.acc += dt;
          while (n.w && n.acc >= rate) {
            n.acc -= rate;
            const w = n.w;
            stitch(w, w.seq[w.k]);
            if (++w.k >= w.seq.length) { assign(n, i); n.acc = Math.min(n.acc, 0); }
          }
        });
        works = works.filter((w) => w.fade < 0 || s.t - w.fade < 2);
      },
      draw() {
        const { ctx } = s, k = 1 / s.dpr;
        if (cloth) {
          // In device pixels, so the tile lines up with the stitches' cells.
          const d = s.dpr, q = tile.width;
          ctx.setTransform(1, 0, 0, 1, Math.round(ox * d) % q, Math.round(oy * d) % q);
          ctx.fillStyle = cloth;
          ctx.fillRect(-q, -q, s.cv.width + q, s.cv.height + q);
          ctx.setTransform(d, 0, 0, d, 0, 0);
        }
        for (const w of works) {
          const [fx, fy] = frame(w);
          ctx.globalAlpha = w.fade < 0 || s.t < w.fade ? 1 : clamp(1 - (s.t - w.fade) / 2, 0, 1);
          ctx.drawImage(w.cv, Math.round(fx * s.dpr) * k, Math.round(fy * s.dpr) * k, w.cv.width * k, w.cv.height * k);
        }
        // Each needle, its point along the half stitch it is making, its thread trailing from the eye.
        ctx.lineCap = 'round';
        for (const { w, acc } of needles) {
          if (!w || w.k >= w.seq.length || acc < 0) continue;
          const [x0, y0, x1, y1] = ends(w, w.seq[w.k], 0), u = clamp(acc / rate, 0, 1);
          const x = mix(x0, x1, u), y = mix(y0, y1, u), z = w.cs, ex = x + z * 1.7, ey = y - z * 1.7;
          ctx.globalAlpha = s.dark ? 0.5 : 0.55;
          ctx.strokeStyle = floss(w, w.seq[w.k]);
          ctx.lineWidth = z * 0.16;
          ctx.beginPath(); ctx.moveTo(ex, ey);
          ctx.quadraticCurveTo(ex + z * 2.5, ey + z * 0.5, ex + z * 3, ey + z * 2.5); ctx.stroke();
          line(ctx, s.dark ? 0.7 : 0.75, s.ink, Math.max(1.2, z * 0.11), x, y, ex, ey);
        }
      },
    };
  });
}
