// Reversi: games play themselves, trapped discs flipping along their lines, a finished board clearing
// in a wave. Layouts: one 8x8 board; a page-sized grid opened from several squares; a few 6x6 boards.

import { stage, clamp, TAU } from './stage.js';
import { offscreen } from './paint.js';

const FLIP = 0.42;     // s for a disc to turn over
const STEP = 0.11;     // s between flips along a line
const DROP = 0.35;     // s for a placed disc to settle
const HOLD = 2.4;      // s a finished board shows before it clears
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

export function start(host: HTMLElement, opts: import('./stage.js').StageOptions): () => void {
  return stage(host, opts, (s) => {
    const { rng } = s;
    const nc = s.colors.length;
    let cache = offscreen(1)[0];
    type Board = ReturnType<typeof board>;
    let boards: Board[] = [];

    /** The cell at row r, column c, or -1 off the board. */
    const cellAt = (b: Board, r: number, c: number) =>
      r >= 0 && r < b.rows && c >= 0 && c < b.cols ? b.cell[r * b.cols + c] : -1;
    /** The centre of cell i. */
    const centre = (b: Board, i: number) =>
      [b.ox + (i % b.cols + 0.5) * b.sq, b.oy + (Math.floor(i / b.cols) + 0.5) * b.sq];

    /** The discs move i would turn for player p, each with its step along the line.
     * @returns index * 16 + step */
    function traps(b: Board, i: number, p: number): number[] {
      const out: number[] = [];
      if (b.cell[i]) return out;
      const r = Math.floor(i / b.cols), c = i % b.cols;
      for (const [dr, dc] of DIRS) {
        let k = 1;
        while (cellAt(b, r + dr * k, c + dc * k) === 3 - p) k++;
        if (k === 1 || cellAt(b, r + dr * k, c + dc * k) !== p) continue;
        for (let j = 1; j < k; j++) out.push(((r + dr * j) * b.cols + c + dc * j) * 16 + j);
      }
      return out;
    }

    /** The best-looking move for p: most discs turned, corners sought, their neighbours shunned. */
    function choose(b: Board, p: number): number {
      let best = -1, score = -Infinity;
      for (let i = 0; i < b.cell.length; i++) {
        const n = traps(b, i, p).length;
        if (!n) continue;
        const r = Math.floor(i / b.cols), c = i % b.cols;
        const er = r === 0 || r === b.rows - 1, ec = c === 0 || c === b.cols - 1;
        const nr = r === 1 || r === b.rows - 2, ncl = c === 1 || c === b.cols - 2;
        let k = n + rng.random() * 3;
        if (er && ec) k += 8; else if (er || ec) k += 1.5;
        if ((nr || er) && (ncl || ec) && !(er && ec)) k -= 3;
        if (k > score) { score = k; best = i; }
      }
      return best;
    }

    /** Plays the best move for the side to move, or for the other when it has none; false when neither can. */
    function move(b: Board): boolean {
      let i = choose(b, b.turn);
      if (i < 0) { b.turn = 3 - b.turn; i = choose(b, b.turn); }
      if (i >= 0) play(b, i, b.turn);
      return i >= 0;
    }

    function play(b: Board, i: number, p: number) {
      const t = traps(b, i, p);
      b.cell[i] = p; b.at[i] = b.clock; b.kind[i] = 1; b.last = i;
      let far = 0;
      for (const v of t) {
        const j = v >> 4, k = v & 15;
        b.prev[j] = b.cell[j]; b.cell[j] = p; b.kind[j] = 2;
        b.at[j] = b.clock + DROP * 0.7 + (k - 1) * STEP;
        far = Math.max(far, k);
      }
      b.turn = 3 - p;
      b.wait = DROP * 0.7 + far * STEP + FLIP + 0.5 + rng.random() * 0.5;
    }

    /** The opening: a 2x2 square crossed, or several on a big board. */
    function reset(b: Board) {
      b.cell.fill(0); b.kind.fill(0);
      Object.assign(b, { turn: 1, end: -1, last: -1 });
      const n = b.cols * b.rows > 100 ? clamp(Math.round(b.cols * b.rows / 70), 2, 6) : 1;
      const spots: number[][] = [];
      for (let tries = 0; spots.length < n && tries < 200; tries++) {
        const [r, c] = n > 1 ? [1 + rng.int(b.rows - 3), 1 + rng.int(b.cols - 3)] : [b.rows / 2 - 1, b.cols / 2 - 1];
        if (!spots.some(([rr, cc]) => Math.abs(rr - r) < 4 && Math.abs(cc - c) < 4)) spots.push([r, c]);
      }
      spots.forEach(([r, c], k) => {
        [[0, 0, 2], [0, 1, 1], [1, 0, 1], [1, 1, 2]].forEach(([dr, dc, p], q) => {
          const i = (r + dr) * b.cols + c + dc;
          b.cell[i] = k % 2 ? 3 - p : p; b.kind[i] = 1; b.at[i] = b.clock + 0.2 + (k * 4 + q) * 0.12;
        });
      });
      b.wait = 1 + spots.length * 0.5;
    }

    /** A board of cols x rows in colours k and k + 1, a game already under way. cell: 0 empty, else player 1
     * or 2; at: when its last change starts, kind: what (0 none, 1 placed, 2 flipped, 3 cleared away). */
    function board(cols: number, rows: number, k: number) {
      const n = cols * rows;
      const b = { cols, rows, ox: 0, oy: 0, sq: 0, cell: new Int8Array(n), prev: new Int8Array(n),
        at: new Float32Array(n), kind: new Uint8Array(n), clock: 0, turn: 1, wait: 0, end: -1,
        pace: 0.85 + rng.random() * 0.3, cs: [s.colors[k % nc], s.colors[(k + 1) % nc]], last: -1 };
      reset(b);
      b.clock = 100;
      for (let moves = Math.floor(n * (0.2 + rng.random() * 0.45)); moves > 0; moves--) if (!move(b)) break;
      b.kind.fill(0); b.clock = 200; b.wait = 0.3;
      return b;
    }

    function tick(b: Board, dt: number) {
      dt *= b.pace;
      b.clock += dt;
      if (b.end >= 0) {
        b.end += dt;
        if (b.end - dt < HOLD && b.end >= HOLD) {
          // The board clears in a wave from its middle.
          for (let i = 0; i < b.cell.length; i++) {
            if (!b.cell[i]) continue;
            const r = Math.floor(i / b.cols) - (b.rows - 1) / 2, c = i % b.cols - (b.cols - 1) / 2;
            b.kind[i] = 3; b.at[i] = b.clock + Math.hypot(r, c) * 0.09;
          }
        }
        if (b.end > HOLD + Math.hypot(b.rows, b.cols) * 0.045 + 0.9) reset(b);
        return;
      }
      b.wait -= dt;
      if (b.wait <= 0 && !move(b)) b.end = 0;
    }

    function layout() {
      const m = Math.min(s.W, s.H);
      if (s.layout !== 2) {
        // One board: the 8x8, or a grid the page's size.
        const sq = clamp(m * 0.075, 30, 64), side = clamp(m * 0.86, 220, 820);
        const [cols, rows] = s.layout ? [Math.max(6, Math.floor(s.W / sq) - 1), Math.max(6, Math.floor(s.H / sq) - 1)]
          : [8, 8];
        if (boards[0]?.cols !== cols || boards[0].rows !== rows) boards = [board(cols, rows, 0)];
        const b = boards[0];
        b.sq = s.layout ? Math.min(s.W / (cols + 0.6), s.H / (rows + 0.6)) : side / 8;
        b.ox = (s.W - cols * b.sq) / 2; b.oy = (s.H - rows * b.sq) / 2;
        return;
      }
      const want = clamp(m * 0.44, 150, 340);
      const nx = clamp(Math.floor(s.W / (want * 1.1)), 1, 4), ny = clamp(Math.floor(s.H / (want * 1.1)), 1, 3);
      const n = Math.min(nx * ny, 6), cols = Math.min(nx, n), rows = Math.ceil(n / cols);
      for (let k = boards.length; k < n; k++) boards.push(board(6, 6, k));
      boards.length = n;
      const side = Math.min(s.W / cols, s.H / rows) * 0.84;
      const gx = (s.W - cols * side) / (cols + 1), gy = (s.H - rows * side) / (rows + 1);
      boards.forEach((b, i) => {
        Object.assign(b, { sq: side / 6, ox: gx + (i % cols) * (side + gx),
          oy: gy + Math.floor(i / cols) * (side + gy) });
      });
    }

    function render() {
      const [cv, g] = offscreen(Math.round(s.W * s.dpr), Math.round(s.H * s.dpr));
      cache = cv;
      if (!g) return;
      g.setTransform(s.dpr, 0, 0, s.dpr, 0, 0);
      g.strokeStyle = g.fillStyle = s.ink;
      g.lineCap = 'round';
      for (const b of boards) {
        const w = b.cols * b.sq, h = b.rows * b.sq;
        g.globalAlpha = s.dark ? 0.05 : 0.045;
        g.fillRect(b.ox, b.oy, w, h);
        g.globalAlpha = s.dark ? 0.2 : 0.24;
        g.lineWidth = Math.max(1, b.sq * 0.025);
        g.beginPath();
        for (let c = 1; c < b.cols; c++) { g.moveTo(b.ox + c * b.sq, b.oy); g.lineTo(b.ox + c * b.sq, b.oy + h); }
        for (let r = 1; r < b.rows; r++) { g.moveTo(b.ox, b.oy + r * b.sq); g.lineTo(b.ox + w, b.oy + r * b.sq); }
        g.stroke();
        g.globalAlpha = s.dark ? 0.32 : 0.36;
        g.lineWidth = Math.max(1.5, b.sq * 0.04);
        g.strokeRect(b.ox, b.oy, w, h);
        // The four marked points of the 8x8 board.
        if (b.cols === 8) {
          g.beginPath();
          for (const [c, r] of [[2, 2], [6, 2], [2, 6], [6, 6]]) {
            g.moveTo(b.ox + c * b.sq + b.sq * 0.07, b.oy + r * b.sq);
            g.arc(b.ox + c * b.sq, b.oy + r * b.sq, b.sq * 0.07, 0, TAU);
          }
          g.fill();
        }
      }
    }

    return {
      lay() {
        const fresh = !boards.length;
        layout();
        render();
        // A first frame with a move turning over, for reduced motion.
        if (fresh) for (const b of boards) {
          tick(b, (b.wait + 0.01) / b.pace);
          tick(b, (DROP * 0.7 + FLIP * 0.55) / b.pace);
        }
      },
      step(dt) { for (const b of boards) tick(b, dt); },
      draw() {
        const { ctx } = s;
        /** Fills the path as player p's discs: the first solid, the second a ring round a pale
         * middle, so the sides differ whatever the colours. */
        const paint = (col: string, p: number, a: number, rad: number) => {
          ctx.fillStyle = ctx.strokeStyle = col;
          ctx.globalAlpha = p === 1 ? a : a * 0.32;
          ctx.fill();
          if (p === 1) return;
          ctx.globalAlpha = a * 1.15; ctx.lineWidth = Math.max(1.5, rad * 0.22);
          ctx.stroke();
        };
        ctx.drawImage(cache, 0, 0, s.W, s.H);
        const A = s.dark ? 0.5 : 0.56;
        for (const b of boards) {
          const rad = b.sq * 0.4;
          // Settled discs in one path per colour; those changing one at a time.
          for (let p = 1; p <= 2; p++) {
            ctx.beginPath();
            for (let i = 0; i < b.cell.length; i++) {
              if (b.cell[i] !== p || b.kind[i] === 3
                || (b.kind[i] && b.clock < b.at[i] + (b.kind[i] === 2 ? FLIP : DROP))) continue;
              const [x, y] = centre(b, i);
              ctx.moveTo(x + rad, y); ctx.arc(x, y, rad, 0, TAU);
            }
            paint(b.cs[p - 1], p, A, rad);
          }
          for (let i = 0; i < b.cell.length; i++) {
            const kind = b.kind[i];
            if (!b.cell[i] || !kind) continue;
            const u = clamp((b.clock - b.at[i]) / (kind === 2 ? FLIP : DROP), 0, 1);
            if (kind !== 3 && u >= 1) continue;
            const [x, y] = centre(b, i);
            let sx = 1, sy = 1, a = 1, p = b.cell[i];
            if (kind === 1) { const e = 1 - (1 - u) * (1 - u); sx = sy = 0.55 + 0.45 * e; a = u; }
            else if (kind === 2) { sx = Math.max(0.1, Math.abs(Math.cos(Math.PI * u))); if (u < 0.5) p = b.prev[i]; }
            else { sx = sy = 1 - u * 0.5; a = 1 - u; }
            if (a <= 0) continue;
            ctx.beginPath(); ctx.ellipse(x, y, rad * sx, rad * sy, 0, 0, TAU);
            paint(b.cs[p - 1], p, A * a, rad * Math.min(sx, sy));
          }
          // A ring marks the last disc placed.
          if (b.last >= 0 && b.end < 0 && b.cell[b.last]) {
            const [x, y] = centre(b, b.last);
            ctx.globalAlpha = (s.dark ? 0.45 : 0.5) * clamp((b.clock - b.at[b.last]) / DROP, 0, 1);
            ctx.strokeStyle = s.ink; ctx.lineWidth = Math.max(1.5, b.sq * 0.04);
            ctx.beginPath(); ctx.arc(x, y, rad * 0.55, 0, TAU); ctx.stroke();
          }
        }
      },
    };
  });
}
