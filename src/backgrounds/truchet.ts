// Truchet: quarter-arc tiles linking into winding paths that break and rejoin as tiles turn. Layouts:
// thin lines whose rejoined paths light up; broad ribbons turned by a diagonal wave; two-tone card flips.

import { stage, clamp, smoothstep } from './stage.js';

const TURN = 0.9;   // seconds a tile takes to turn
const GLOW = 3.6;   // seconds a rejoined path stays lit

const ease = (u: number): number => smoothstep(clamp(u, 0, 1));

export function start(host: HTMLElement, opts: import('./stage.js').StageOptions): () => void {
  return stage(host, opts, (s) => {
    const { rng, layout, ctx } = s;
    const nc = s.colors.length;
    let cs = 60, cols = 0, rows = 0, ox = 0, oy = 0, wait = 0.6, wave = -1, waveAt = 0;
    /** o is 0 (arcs round top-left and bottom-right corners) or 1 (top-right and bottom-left); a turn
     * runs from `at` with o === from */
    const tile = () => ({ o: rng.int(2), from: 0, at: -9 });
    let tiles: ReturnType<typeof tile>[] = [];
    /** Lit paths: arcs are tile*2+arc. */
    const glows: {arcs:number[], at:number, c:number}[] = [];
    const turning: number[] = [];

    /** Edge-midpoint ids an arc joins: horizontal edges first, then vertical.
     * @param k tile index @param a arc 0 or 1 @param o orientation */
    function ends(k: number, a: number, o: number) {
      const i = k % cols, j = Math.floor(k / cols), hz = cols * (rows + 1);
      const W = hz + j * (cols + 1) + i, E = W + 1;
      return a === 0 ? [j * cols + i, o === 0 ? W : E] : [(j + 1) * cols + i, o === 0 ? E : W];
    }

    /** Lights both paths through tile k, each in its own colour. */
    function light(k: number) {
      const parent = new Int32Array(cols * (rows + 1) + rows * (cols + 1)).map((_, i) => i);
      const find = (x: number): number => { while (parent[x] !== x) x = parent[x] = parent[parent[x]]; return x; };
      tiles.forEach((t, q) => {
        for (let a = 0; a < 2; a++) { const [u, v] = ends(q, a, t.o); parent[find(u)] = find(v); }
      });
      for (let a = 0; a < 2; a++) {
        const root = find(ends(k, a, tiles[k].o)[0]);
        const arcs: number[] = [];
        tiles.forEach((t, q) => {
          for (let b = 0; b < 2; b++) if (find(ends(q, b, t.o)[0]) === root) arcs.push(q * 2 + b);
        });
        glows.push({ arcs, at: s.t, c: (1 + a + rng.int(Math.max(1, nc - 1))) % nc });
      }
      while (glows.length > 6) glows.shift();
    }

    const moving = (k: number): boolean => s.t - tiles[k].at < TURN;

    /** Starts tile k turning, unless it already is. */
    function turn(k: number) {
      const t = tiles[k];
      if (moving(k)) return;
      t.from = t.o; t.at = s.t; t.o = 1 - t.o;
      if (layout === 0) turning.push(k);
    }

    /** Adds arc a of a tile to the path, in the tile's own frame (its centre at 0,0); as a wedge (for
     * the evenodd fill) it runs out from its corner and closes back to it. */
    function arc(a: number, o: number, wedge = false) {
      const h = cs / 2, cx = (a === o ? -1 : 1) * h, cy = (a === 0 ? -1 : 1) * h;
      const a0 = Math.atan2(-cy, -cx) - Math.PI / 4;
      const [x, y] = wedge ? [cx, cy] : [cx + Math.cos(a0) * h, cy + Math.sin(a0) * h];
      ctx.moveTo(x, y);
      ctx.arc(cx, cy, h, a0, a0 + Math.PI / 2);
      if (wedge) ctx.closePath();
    }

    /** The filled regions of a tile, for the evenodd fill: its two corner wedges, plus the whole
     * square when the band between them is the filled one. */
    function region(k: number, o: number) {
      if ((k % cols + Math.floor(k / cols) + o) % 2 === 1) ctx.rect(-cs / 2, -cs / 2, cs, cs);
      arc(0, o, true);
      arc(1, o, true);
    }

    /** Sets the transform for tile k's frame, turned or squeezed while it moves.
     * @returns the orientation to draw */
    function frame(k: number): number {
      const t = tiles[k], p = (s.t - t.at) / TURN;
      const x = ox + (k % cols + 0.5) * cs, y = oy + (Math.floor(k / cols) + 0.5) * cs;
      ctx.setTransform(s.dpr, 0, 0, s.dpr, x * s.dpr, y * s.dpr);
      if (p >= 1 || p < 0) return t.o;
      const e = ease(p);
      if (layout === 2) {
        // A card flip: squeeze to a line, swap faces, open out again.
        ctx.scale(Math.max(0.02, Math.abs(Math.cos(e * Math.PI))), 1);
        return e < 0.5 ? t.from : t.o;
      }
      ctx.rotate(e * Math.PI / 2);
      return t.from;
    }

    /** Strokes the path, built in the tiles' frames, back in the page's. */
    function stroke(color: string, width: number, alpha: number) {
      ctx.setTransform(s.dpr, 0, 0, s.dpr, 0, 0);
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.globalAlpha = alpha;
      ctx.stroke();
    }

    return {
      lay() {
        cs = clamp(Math.round(Math.min(s.W, s.H) / (layout === 1 ? 6.5 : 8)), 46, 120);
        const nCols = Math.ceil(s.W / cs) + 1, nRows = Math.ceil(s.H / cs) + 1;
        const next = [];
        for (let j = 0; j < nRows; j++) for (let i = 0; i < nCols; i++) {
          next.push(i < cols && j < rows ? tiles[j * cols + i] : tile());
        }
        if (nCols !== cols || nRows !== rows) { glows.length = 0; turning.length = 0; }
        tiles = next; cols = nCols; rows = nRows;
        ox = (s.W - cols * cs) / 2; oy = (s.H - rows * cs) / 2;
        // Reduced motion shows one lit path from the start.
        if (layout === 0 && !glows.length) {
          light(rng.int(tiles.length));
          for (const g of glows) g.at -= 0.8;
        }
      },
      step(dt) {
        if (layout === 1) {
          // A diagonal front crosses the grid every so often, turning some tiles as it passes.
          if (wave < 0 && s.t > waveAt) { wave = 0; waveAt = s.t + 14 + rng.random() * 6; }
          if (wave >= 0) {
            const span = cols + rows, prev = wave;
            wave += dt * span / 7;
            for (let k = 0; k < tiles.length; k++) {
              const d = k % cols + Math.floor(k / cols);
              if (d >= prev && d < wave && rng.random() < 0.4) turn(k);
            }
            if (wave > span) wave = -1;
          }
          return;
        }
        for (let i = turning.length - 1; i >= 0; i--) {
          if (moving(turning[i])) continue;
          light(turning[i]);
          turning.splice(i, 1);
        }
        wait -= dt;
        if (wait > 0) return;
        wait = clamp(90 / tiles.length, 0.35, 1.1) * (0.7 + rng.random() * 0.6);
        turn(rng.int(tiles.length));
      },
      draw() {
        const lw = layout === 1 ? cs * 0.26 : clamp(cs * 0.07, 2, 6);
        ctx.lineCap = layout === 1 ? 'butt' : 'round';
        const c0 = s.colors[0], c1 = s.colors[1 % nc];
        // A path takes the transform current as each piece is added, so every tile goes into
        // one path in its own frame and one fill or stroke paints them all.
        if (layout === 2) {
          ctx.beginPath();
          for (let k = 0; k < tiles.length; k++) region(k, frame(k));
          ctx.setTransform(s.dpr, 0, 0, s.dpr, 0, 0);
          ctx.fillStyle = c0;
          ctx.globalAlpha = s.dark ? 0.2 : 0.24;
          ctx.fill('evenodd');
        }
        ctx.beginPath();
        for (let k = 0; k < tiles.length; k++) { const o = frame(k); arc(0, o); arc(1, o); }
        stroke(layout === 2 ? c1 : c0, layout === 2 ? clamp(cs * 0.04, 1.5, 3) : lw,
          layout === 1 ? (s.dark ? 0.26 : 0.3) : (s.dark ? 0.34 : 0.4));
        // A thin bright thread down the middle of each ribbon.
        if (layout === 1) stroke(c1, clamp(cs * 0.04, 1.5, 4), s.dark ? 0.45 : 0.5);
        for (const g of glows) {
          const age = s.t - g.at;
          const a = Math.min(ease(age / 0.6), 1 - ease((age - 0.6) / (GLOW - 0.6)));
          if (a <= 0) continue;
          ctx.beginPath();
          // A tile at rest: frame() only moves to it.
          for (const q of g.arcs) if (!moving(q >> 1)) arc(q & 1, frame(q >> 1));
          stroke(s.colors[g.c], lw * 1.5, a * (s.dark ? 0.6 : 0.62));
        }
        while (glows.length && s.t - glows[0].at > GLOW) glows.shift();
      },
    };
  });
}
