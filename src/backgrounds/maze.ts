// Maze: a maze carves itself, a solver finds the route, it glows and fades. Layouts: a backtracker
// maze walked by a greedy solver; a crystal grown from the middle and flooded; a round maze.

import { stage, TAU, clamp } from './stage.js';
import { offscreen, disc } from './paint.js';

export function start(host: HTMLElement, opts: import('./stage.js').StageOptions): () => void {
  return stage(host, opts, (s) => {
    const { rng, layout, ctx } = s;
    const nc = s.colors.length;
    const C = (k: number) => s.colors[k % nc];
    let sz = 30, cx = 0, cy = 0;
    /** Cell centres, neighbours, and for the round maze each cell's ring and angle. */
    let X = new Float32Array(0), Y = new Float32Array(0), ring = new Int32Array(0), ang = new Float32Array(0);
    let nb: number[][] = [];
    let open: number[][] = [];
    let n = 0, entry = 0, goal = 0;
    let phase: 'carve'|'solve'|'trace'|'hold'|'fade' = 'carve';
    let clock = 0, budget = 0;
    const to = (next: typeof phase) => { phase = next; clock = 0; };
    let seen = new Uint8Array(0);
    let stack: number[] = [], frontier: number[] = [], route: number[] = [];
    let head = -1, traced = 0;
    // The dug corridors, and the solver's dead ends or flood, are inked once each into these
    // layers, opaque so joints don't double up, and drawn translucent.
    const gd = offscreen(300, 150)[1]!, gt = offscreen(300, 150)[1]!;
    let parent = new Int32Array(0), dist = new Int32Array(0), queue = new Int32Array(0), qh = 0, qt = 0, layer = 0;

    /** Adds the corridor between cells a and b to `p`: round the rings in the round maze. */
    function link(p: Path2D|CanvasRenderingContext2D, a: number, b: number): void {
      const round = layout === 2 && ring[a] > 0 && ring[b] > 0;
      if (round && ring[b] < ring[a]) [a, b] = [b, a];
      p.moveTo(X[a], Y[a]);
      if (round) {
        // Round the inner cell's ring to the outer cell's angle, then out along the spoke.
        let d = ang[b] - ang[a];
        if (d > Math.PI) d -= TAU; else if (d < -Math.PI) d += TAU;
        p.arc(cx, cy, ring[a] * sz, ang[a], ang[a] + d, d < 0);
      }
      p.lineTo(X[b], Y[b]);
    }

    /** Builds the cells and their neighbours for this size. */
    function build(): void {
      sz = clamp(Math.round(Math.min(s.W, s.H) / 19), 20, 40);
      cx = s.W / 2; cy = s.H / 2;
      // Each cell as [x, y, ring, angle].
      const cells: number[][] = [];
      nb = [];
      if (layout === 2) {
        // Ring i sits at radius i*sz; a ring doubles its cells when they would grow too long.
        const rings = Math.ceil(Math.hypot(cx, cy) / sz) + 1, turn = rng.random() * TAU;
        const first = [0], count = [1];
        cells.push([cx, cy, 0, 0]); nb.push([]);
        for (let i = 1; i < rings; i++) {
          const prev = count[i - 1], m = i === 1 ? 6 : TAU * i / prev > 1.6 ? prev * 2 : prev;
          first.push(cells.length); count.push(m);
          // Each cell joins its two on the ring and the one inward of it.
          for (let j = 0; j < m; j++) {
            const a = turn + (j + 0.5) / m * TAU, q = i === 1 ? 0 : first[i - 1] + (m === prev ? j : j >> 1);
            cells.push([cx + Math.cos(a) * i * sz, cy + Math.sin(a) * i * sz, i, a]);
            nb.push([first[i] + (j + 1) % m, first[i] + (j + m - 1) % m, q]);
            nb[q].push(first[i] + j);
          }
        }
        // The entrance on the outermost ring that is wholly on screen.
        const r = Math.max(2, Math.floor(Math.min(cx, cy) / sz) - 1);
        entry = first[r] + rng.int(count[r]);
      } else {
        const cols = Math.max(4, Math.floor(s.W / sz)), rows = Math.max(4, Math.floor(s.H / sz));
        const x0 = (s.W - cols * sz) / 2 + sz / 2, y0 = (s.H - rows * sz) / 2 + sz / 2;
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const p = r * cols + c;
            cells.push([x0 + c * sz, y0 + r * sz, 0, 0]);
            nb.push([c > 0 ? p - 1 : -1, c < cols - 1 ? p + 1 : -1, r > 0 ? p - cols : -1, r < rows - 1 ? p + cols : -1]
              .filter((q) => q >= 0));
          }
        }
        // Entrance and goal on opposite sides of the longer axis.
        [entry, goal] = cols >= rows ? [rng.int(rows) * cols, rng.int(rows) * cols + cols - 1]
          : [rng.int(cols), (rows - 1) * cols + rng.int(cols)];
      }
      n = cells.length;
      [X, Y, ang] = [0, 1, 3].map((k) => Float32Array.from(cells, (c) => c[k]));
      ring = Int32Array.from(cells, (c) => c[2]);
    }

    /** Starts a fresh maze. */
    function reset(): void {
      build();
      open = Array.from({ length: n }, () => []);
      seen = new Uint8Array(n);
      for (const g of [gd, gt]) {
        g.canvas.width = Math.ceil(s.W); g.canvas.height = Math.ceil(s.H);
        g.lineCap = 'round'; g.lineJoin = 'round';
      }
      gd.strokeStyle = C(0); gd.lineWidth = sz * 0.58;
      gt.strokeStyle = C(2); gt.lineWidth = sz * (layout === 1 ? 0.3 : 0.14);
      route = []; traced = 0; frontier = []; stack = [];
      to('carve'); budget = 0;
      let s0 = layout === 2 ? 0 : entry;
      // The crystal grows from the cell nearest the middle.
      if (layout === 1) for (let p = 0, bd = Infinity; p < n; p++) {
        const d = Math.hypot(X[p] - cx, Y[p] - cy);
        if (d < bd) { bd = d; s0 = p; }
      }
      seen[s0] = 1; head = s0;
      if (layout === 1) frontier.push(...nb[s0]); else stack.push(s0);
      for (const q of frontier) seen[q] = 2;
    }

    /** Strokes the corridor from a to b on a layer. */
    function ink(g: CanvasRenderingContext2D, a: number, b: number): void {
      g.beginPath();
      link(g, a, b);
      g.stroke();
    }

    /** Joins a and b in the maze. */
    function join(a: number, b: number): void {
      open[a].push(b); open[b].push(a);
      ink(gd, a, b);
    }

    /** One carving step; false once the maze is done. */
    function carve(): boolean {
      if (layout === 1) {
        // Grow from a random frontier cell into a random dug neighbour.
        if (!frontier.length) return false;
        const i = rng.int(frontier.length), p = frontier[i];
        frontier[i] = frontier[frontier.length - 1]; frontier.pop();
        const dug = nb[p].filter((q) => seen[q] === 1);
        join(p, dug[rng.int(dug.length)]);
        seen[p] = 1; head = p;
        for (const q of nb[p]) if (!seen[q]) { seen[q] = 2; frontier.push(q); }
        return true;
      }
      while (stack.length) {
        const p = stack[stack.length - 1];
        const free = nb[p].filter((q) => !seen[q]);
        if (!free.length) { stack.pop(); continue; }
        const q = free[rng.int(free.length)];
        join(p, q);
        seen[q] = 1; stack.push(q); head = q;
        return true;
      }
      return false;
    }

    /** Sets up the solver once the maze is dug. */
    function startSolve(): void {
      to('solve');
      seen = new Uint8Array(n);
      seen[entry] = 1; head = entry;
      if (layout === 1) {
        parent = new Int32Array(n).fill(-1); dist = new Int32Array(n); queue = new Int32Array(n);
        queue[0] = entry; qh = 0; qt = 1; layer = 0;
      } else stack = [entry];
    }

    /** One solving step; false once the goal is found. */
    function solve(): boolean {
      if (layout === 1) {
        // The flood spreads one corridor-length a step, all of a wave at once.
        layer++;
        while (qh < qt && dist[queue[qh]] < layer) {
          const p = queue[qh++];
          for (const q of open[p]) {
            if (seen[q]) continue;
            seen[q] = 1; parent[q] = p; dist[q] = dist[p] + 1; queue[qt++] = q;
            gt.strokeStyle = C(Math.floor(dist[q] / 6) % nc + 1);
            ink(gt, p, q);
            if (q === goal) {
              route = [];
              for (let r = q; r >= 0; r = parent[r]) route.push(r);
              route.reverse();
              return false;
            }
          }
        }
        return qh < qt;
      }
      const p = stack[stack.length - 1];
      if (p === goal) { route = stack.slice(); return false; }
      // The unexplored turn that ends nearest the goal.
      let best = -1, bd = Infinity;
      for (const q of open[p]) {
        if (seen[q]) continue;
        const d = Math.hypot(X[q] - X[goal], Y[q] - Y[goal]) + rng.random() * sz * 0.5;
        if (d < bd) { bd = d; best = q; }
      }
      if (best < 0) {
        stack.pop();
        if (stack.length) ink(gt, p, stack[stack.length - 1]);
        else return false;
      } else { seen[best] = 1; stack.push(best); }
      head = stack[stack.length - 1];
      return true;
    }

    /** Advances `dt` seconds. */
    function step(dt: number): void {
      clock += dt;
      if (phase === 'carve') {
        // A maze takes about 25 seconds to dig, whatever its size.
        budget += dt * clamp((layout === 1 ? 1 : 2) * n / 25, 12, 90);
        while (budget >= 1) {
          budget--;
          if (!carve()) { startSolve(); budget = 0; break; }
        }
      } else if (phase === 'solve') {
        budget += dt * (layout === 1 ? 7 : 9);
        while (budget >= 1) {
          budget--;
          if (!solve()) { to('trace'); break; }
        }
      } else if (phase === 'trace') {
        traced = Math.min(route.length, traced + dt * 30);
        if (traced >= route.length) to('hold');
      } else if (phase === 'hold') {
        if (clock > 5) to('fade');
      } else if (clock > 2.5) reset();
    }

    /** The path through `cells` (first `upto` of them) as one stroke. */
    function path(cells: number[], upto: number): Path2D {
      const p = new Path2D();
      for (let i = 1; i < upto; i++) link(p, cells[i - 1], cells[i]);
      return p;
    }

    return {
      lay() {
        reset();
        // Start partly dug (fully solved under reduced motion), so the first frame shows a maze.
        if (s.reduced) {
          while (carve());
          startSolve();
          while (solve());
          phase = 'hold'; traced = route.length;
        } else {
          for (let i = Math.floor(n * (layout === 1 ? 0.35 : 0.7)); i > 0; i--) carve();
        }
      },
      step,
      draw() {
        const m = phase === 'fade' ? Math.max(0, 1 - clock / 2.5) : 1, A = s.dark ? 1 : 0.85;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.globalAlpha = 0.17 * m;
        ctx.drawImage(gd.canvas, 0, 0, gd.canvas.width, gd.canvas.height);
        if (phase !== 'carve') {
          ctx.globalAlpha = (layout === 1 ? 0.26 : 0.24) * A * m;
          ctx.drawImage(gt.canvas, 0, 0, gt.canvas.width, gt.canvas.height);
          // The route so far: the solver's trail while it searches, then the answer.
          const cells = phase === 'solve' ? (layout === 1 ? [] : stack) : route;
          const upto = phase === 'solve' ? cells.length : Math.ceil(traced);
          if (upto > 1) {
            ctx.globalAlpha = 0.55 * A * m;
            ctx.strokeStyle = C(1);
            ctx.lineWidth = sz * 0.22;
            ctx.stroke(path(cells, upto));
          }
          ctx.globalAlpha = 0.6 * A * m;
          ctx.fillStyle = C(1);
          for (const p of [entry, goal]) disc(ctx, X[p], Y[p], sz * 0.2);
        }
        if ((phase === 'carve' || phase === 'solve') && head >= 0) {
          ctx.globalAlpha = 0.62 * A;
          ctx.fillStyle = C(phase === 'carve' ? 1 : 3);
          disc(ctx, X[head], Y[head], sz * 0.2);
        }
      },
    };
  });
}
