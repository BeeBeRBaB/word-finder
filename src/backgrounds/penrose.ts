// Penrose: a rhomb tiling grows from the centre until it covers the screen, then regrows turned.
// Layouts: two-colour rhombs in rings; outlined rhombs with matching arcs, in spirals; a five-point star.

import { stage, TAU, clamp, smoothstep } from './stage.js';
import { offscreen } from './paint.js';

const PHI = (1 + Math.sqrt(5)) / 2;
const GROW = 32;     // seconds to cover the screen
const EASE = 0.8;    // seconds one tile takes to settle in
const HOLD = 10;     // seconds it stays whole
const FADE = 5;      // seconds it takes to fade
const REST = 1;      // seconds bare before the next

/** a Robinson triangle:
 * kind (0 half of a thin rhomb, 1 half of a fat one), then apex A, B, C as x, y pairs; BC is the
 * rhomb's inner diagonal. */
type Tri = [number, number, number, number, number, number, number];
/** p the corners as x, y pairs; x, y the centre; d the order it is laid in; dir which way it points;
 * a, the apex A for the arcs. */
type Tile = {k:number, p:number[], ax:number, ay:number, x:number, y:number, d:number, dir:number, half:boolean};

export function start(host: HTMLElement, opts: import('./stage.js').StageOptions): () => void {
  return stage(host, opts, (s) => {
    const { rng, layout } = s;
    const nc = s.colors.length;
    const i0 = rng.int(nc), cFat = s.colors[i0], cThin = s.colors[(i0 + 1 + rng.int(Math.max(1, nc - 1))) % nc];
    const off = rng.int(nc), dirCols = Array.from({ length: 5 }, (_, i) => s.colors[(i + off) % nc]);
    let tiles: Tile[] = [];
    let rot = rng.random() * TAU, edge = 40, cx = 0, cy = 0;
    let shown = 0, drawn = 0, mode = 0, clock = 0;
    // Settled tiles, painted once at device pixels; only the few still easing in are drawn live.
    const [pane, pg] = offscreen(1) as [HTMLCanvasElement, CanvasRenderingContext2D];

    /** How many tiles have finished easing in. */
    const settled = (): number => clamp(Math.floor(shown - EASE * tiles.length / GROW), 0, tiles.length);

    /** Tiles the screen for the current size and turn. */
    function build(): void {
      cx = s.W / 2; cy = s.H / 2;
      edge = clamp(Math.min(s.W, s.H) * 0.075, 30, 80);
      const R = Math.hypot(s.W, s.H) / 2 / Math.cos(Math.PI / 10) * 1.05;
      const n = Math.max(1, Math.ceil(Math.log(R / edge) / Math.log(PHI)));
      let tris: Tri[] = [];
      // A wheel of ten thin halves round the centre, which deflation turns into the sun pattern.
      for (let i = 0; i < 10; i++) {
        let b = (2 * i - 1) * Math.PI / 10 + rot, c = (2 * i + 1) * Math.PI / 10 + rot;
        if (i % 2 === 0) [b, c] = [c, b];
        tris.push([0, cx, cy, cx + R * Math.cos(b), cy + R * Math.sin(b), cx + R * Math.cos(c), cy + R * Math.sin(c)]);
      }
      const pad = R / Math.pow(PHI, n) * 2;
      for (let g = 0; g < n; g++) {
        const next: Tri[] = [];
        for (const [k, ax, ay, bx, by, qx, qy] of tris) {
          if (k === 0) {
            const px = ax + (bx - ax) / PHI, py = ay + (by - ay) / PHI;
            next.push([0, qx, qy, px, py, bx, by], [1, px, py, qx, qy, ax, ay]);
          } else {
            const ux = bx + (ax - bx) / PHI, uy = by + (ay - by) / PHI;
            const vx = bx + (qx - bx) / PHI, vy = by + (qy - by) / PHI;
            next.push([1, vx, vy, qx, qy, ax, ay], [1, ux, uy, vx, vy, bx, by], [0, vx, vy, ux, uy, ax, ay]);
          }
        }
        // Keep only what can still reach the screen.
        tris = next.filter((t) => Math.max(t[1], t[3], t[5]) > -pad && Math.min(t[1], t[3], t[5]) < s.W + pad
          && Math.max(t[2], t[4], t[6]) > -pad && Math.min(t[2], t[4], t[6]) < s.H + pad);
      }
      // Pair the halves across their inner diagonals into rhombs.
      const open: Map<string,Tri> = new Map();
      tiles = [];
      const key = (x: number, y: number) => `${Math.round(x * 4)},${Math.round(y * 4)}`;
      for (const t of tris) {
        const a = key(t[3], t[4]), b = key(t[5], t[6]), id = a < b ? a + b : b + a;
        const o = open.get(id);
        if (o) { open.delete(id); tiles.push(tile(t, o)); } else open.set(id, t);
      }
      for (const t of open.values()) tiles.push(tile(t, null));
      tiles = tiles.filter((t) => t.x > -edge && t.x < s.W + edge && t.y > -edge && t.y < s.H + edge);
      const th0 = rng.random() * TAU;
      for (const t of tiles) {
        const r = Math.hypot(t.x - cx, t.y - cy), th = Math.atan2(t.y - cy, t.x - cx);
        const j = (rng.random() - 0.5) * edge * 0.8;
        if (layout === 0) t.d = r + j;
        else if (layout === 1) {
          t.d = r * 0.6 + (((th - r / (edge * 4) + th0) % (TAU / 5) + TAU) % (TAU / 5)) / (TAU / 5) * edge * 7 + j * 0.5;
        }
        else t.d = r * (1 + 0.3 * Math.cos(5 * (th - rot))) + j;
      }
      tiles.sort((a, b) => a.d - b.d);
    }

    /** A rhomb from two halves, or a lone half at the rim. */
    function tile(t: Tri, o: Tri|null): Tile {
      const p = o ? [t[1], t[2], t[3], t[4], o[1], o[2], t[5], t[6]] : [t[1], t[2], t[3], t[4], t[5], t[6]];
      const x = o ? (t[1] + o[1]) / 2 : (t[1] + t[3] + t[5]) / 3, y = o ? (t[2] + o[2]) / 2 : (t[2] + t[4] + t[6]) / 3;
      // Which way the rhomb's long axis points: one of ten steps of 18 degrees round a half turn,
      // thin and fat alternating, paired into five.
      const ang = t[0] === 0 ? Math.atan2(y - t[2], x - t[1]) : Math.atan2(t[6] - t[4], t[5] - t[3]);
      const dir = Math.floor((((Math.round((ang - rot) / (Math.PI / 10)) % 10) + 10) % 10) / 2);
      return { k: t[0], p, ax: t[1], ay: t[2], x, y, d: 0, dir, half: !o };
    }

    /** Paints one tile at ease u (0..1): it grows from 0.55 of its size. */
    function paintTile(g: CanvasRenderingContext2D, t: Tile, u: number) {
      const sc = 0.55 + 0.45 * u, n = t.p.length, a = smoothstep(u);
      /** Corner i (an even index into p, wrapping), scaled about the centre. */
      const at = (i: number): [number, number] => {
        const j = (i + n) % n;
        return [t.x + (t.p[j] - t.x) * sc, t.y + (t.p[j + 1] - t.y) * sc];
      };
      g.beginPath();
      g.moveTo(...at(0));
      for (let i = 2; i < n; i += 2) g.lineTo(...at(i));
      g.closePath();
      g.globalAlpha = layout === 1 ? a * (s.dark ? 0.07 : 0.09)
        : a * (layout === 0 ? (t.k ? 0.3 : 0.2) : 0.26) * (s.dark ? 1 : 1.15);
      g.fillStyle = layout === 2 ? dirCols[t.dir] : t.k ? cFat : cThin;
      g.fill();
      g.globalAlpha = a * (layout === 1 ? (s.dark ? 0.22 : 0.28) : (s.dark ? 0.3 : 0.35));
      g.strokeStyle = s.ink;
      g.lineWidth = 1;
      g.stroke();
      if (layout === 1) {
        // Arcs round each half's apex through the middles of its sides: across the tiling they
        // join into the closed circles and long curves of Penrose's matching rule.
        g.beginPath();
        for (const h of t.half ? [0] : [0, 4]) {
          const [ax, ay] = at(h), [bx, by] = at(h + 2), [qx, qy] = at(h - 2);
          const r = Math.hypot(bx - ax, by - ay) * 0.5;
          let a0 = Math.atan2(by - ay, bx - ax), a1 = Math.atan2(qy - ay, qx - ax);
          if ((((a1 - a0) % TAU) + TAU) % TAU > Math.PI) [a0, a1] = [a1, a0];
          g.moveTo(ax + r * Math.cos(a0), ay + r * Math.sin(a0));
          g.arc(ax, ay, r, a0, a1);
        }
        g.globalAlpha = a * (s.dark ? 0.45 : 0.55);
        g.strokeStyle = t.k ? cFat : cThin;
        g.lineWidth = clamp(edge * 0.06, 1.5, 3);
        g.stroke();
      }
    }

    /** Paints settled tiles a..b into the pane. */
    function settle(a: number, b: number) {
      drawn = b;
      pg.setTransform(s.dpr, 0, 0, s.dpr, 0, 0);
      pg.lineJoin = 'round';
      for (let i = a; i < b; i++) paintTile(pg, tiles[i], 1);
    }

    /** Clears the pane. */
    function wipe(): void {
      pg.setTransform(1, 0, 0, 1, 0, 0);
      pg.clearRect(0, 0, pane.width, pane.height);
      drawn = 0;
    }

    return {
      lay() {
        const frac = tiles.length ? shown / tiles.length : 0.55;
        build();
        pane.width = s.cv.width; pane.height = s.cv.height;
        wipe();
        // The first lay starts part-grown, so the first frame (and reduced motion) shows it spreading.
        shown = frac * tiles.length;
        // Settled: all those whose ease has finished.
        settle(0, settled());
      },
      step(dt) {
        clock += dt;
        if (mode === 0) shown += dt * tiles.length / GROW;
        // Growing, then whole, fading and bare, each until its end; the last regrows the tiling turned.
        if (mode === 0 ? settled() < tiles.length : clock <= [0, HOLD, FADE, REST][mode]) return;
        clock = 0;
        if (mode < 3) { mode++; return; }
        rot += 0.3 + rng.random() * 0.6;
        shown = 0; mode = 0;
        build(); wipe();
      },
      draw() {
        const { ctx } = s;
        if (mode === 3) return;
        const per = tiles.length / GROW;
        const done = clamp(Math.floor(shown - EASE * per), 0, tiles.length);
        if (done > drawn) settle(drawn, done);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = 1 - smoothstep(mode === 2 ? clamp(clock / FADE, 0, 1) : 0);
        ctx.drawImage(pane, 0, 0);
        ctx.setTransform(s.dpr, 0, 0, s.dpr, 0, 0);
        ctx.lineJoin = 'round';
        // The tiles still easing in, drawn live over the settled ones.
        const top = Math.min(tiles.length, Math.ceil(shown));
        for (let i = drawn; i < top; i++) paintTile(ctx, tiles[i], clamp((shown - i) / (EASE * per), 0, 1));
      },
    };
  });
}
