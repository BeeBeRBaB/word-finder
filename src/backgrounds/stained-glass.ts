// Stained glass: drifting Voronoi panes with dark leading, each glowing. Layouts: a loose window
// breathing pane by pane; a rose window of counter-turning rings; leaded diamonds swept by sunlight.

import { stage, TAU, clamp, byArea } from './stage.js';

const MAXV = 48;   // vertices a pane's polygon may hold
const SQ = 1.5;    // the diamonds' height to width

export function start(host: HTMLElement, opts: import('./stage.js').StageOptions): () => void {
  return stage(host, opts, (s) => {
    const { rng, layout } = s;
    let sites: Site[] = [];
    /** The panes, as polygon vertex lists (x0,y0,x1,y1...) and their lengths. */
    const polys: Float64Array[] = [], lens: number[] = [];
    let lead = 3;
    const bufA = new Float64Array(MAXV * 2), bufB = new Float64Array(MAXV * 2);
    const nc = s.colors.length;

    /** A pane's point: where it is, its home (diamonds), heading and speed (loose), ring, angle and
     * radius (rose), its colour and glow beat. */
    type Site = ReturnType<typeof site>;
    const site = (x: number, y: number, ring: number, ang: number, rad: number, c: number) => ({
      x, y, hx: x, hy: y, a: rng.random() * TAU, turn: 0, v: 7 + rng.random() * 9, ring, ang, rad,
      c, ph: rng.random() * TAU, f: 0.07 + rng.random() * 0.08 });

    /** Lays the points out for this variant and size. */
    function build(): void {
      if (layout === 1) {
        // Rose window: a hub of 6, then rings of 12 and 16 whose radii grow by a constant ratio, so
        // every pane keeps one petal shape; colours alternate round a ring and step between rings.
        const r1 = clamp(Math.min(s.W, s.H) * 0.1, 40, 110), reach = Math.hypot(s.W, s.H) / 2 * 1.3;
        const ca = rng.int(nc), cb = (ca + 1 + rng.int(Math.max(1, nc - 1))) % nc;
        sites = [site(s.W / 2, s.H / 2, 0, 0, 0, ca)];
        for (let k = 1, r = r1; r < reach; k++, r *= 1.42) {
          const n = k === 1 ? 6 : k === 2 ? 12 : 16, off = k % 2 ? 0 : Math.PI / n;
          for (let i = 0; i < n; i++) sites.push(site(0, 0, k, off + i * TAU / n, r, ((i % 2 ? cb : ca) + k) % nc));
        }
        return;
      }
      const n = byArea(s, 21000, 16, 72);
      if (layout === 2) {
        // Diamond quarries: a square lattice worked with y squashed by SQ, so panes come out tall.
        const a = Math.sqrt(2 * s.W * s.H / SQ / n);
        const cols = Math.ceil(s.W / a) + 2, rows = Math.ceil(s.H / SQ / (a / 2)) + 2;
        sites = [];
        for (let r = -1; r < rows; r++) {
          for (let q = -1; q < cols; q++) {
            const x = (q + (r % 2 ? 0.5 : 0)) * a + (rng.random() - 0.5) * a * 0.1;
            const y = (r * a / 2 + (rng.random() - 0.5) * a * 0.1) * SQ;
            sites.push(site(x, y, 0, rng.random() * TAU, 0.07 * a, rng.int(nc)));
          }
        }
        return;
      }
      // Loose: keep the points we have, add or drop to the count, pull any outside back in.
      while (sites.length < n) sites.push(site(rng.random() * s.W, rng.random() * s.H, 0, 0, 0, rng.int(nc)));
      sites.length = n;
      for (const p of sites) { p.x = Math.min(p.x, s.W); p.y = Math.min(p.y, s.H); }
    }

    /** Moves the points on by dt. */
    function move(dt: number): void {
      for (const p of sites) {
        // Rose: odd rings turn one way, even rings the other, outer rings slower.
        if (layout === 1) { if (p.ring) p.ang += (p.ring % 2 ? 1 : -1) * 0.05 / Math.sqrt(p.ring) * dt; continue; }
        if (layout === 2) { p.ang += (0.25 + p.f) * dt; continue; }
        p.turn = clamp(p.turn + (rng.random() - 0.5) * 2 * dt, -0.6, 0.6);
        p.a += p.turn * dt;
        p.x += Math.cos(p.a) * p.v * dt;
        p.y += Math.sin(p.a) * p.v * dt;
        // Turn back at the edges, so the panes never pile up off-screen.
        if (p.x < 0) { p.x = 0; p.a = Math.PI - p.a; } else if (p.x > s.W) { p.x = s.W; p.a = Math.PI - p.a; }
        if (p.y < 0) { p.y = 0; p.a = -p.a; } else if (p.y > s.H) { p.y = s.H; p.a = -p.a; }
      }
    }

    /** Clips polygon `src` (n vertices) to the half-plane nearer p than q, into `dst`; returns its count. */
    function clip(src: Float64Array, n: number, dst: Float64Array, p: Site, q: Site): number {
      const nx = q.x - p.x, ny = q.y - p.y;
      const k = (nx * (p.x + q.x) + ny * (p.y + q.y)) / 2;
      let o = 0;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const ax = src[i * 2], ay = src[i * 2 + 1], bx = src[j * 2], by = src[j * 2 + 1];
        const da = ax * nx + ay * ny - k, db = bx * nx + by * ny - k;
        if (da <= 0 && o < MAXV) { dst[o * 2] = ax; dst[o * 2 + 1] = ay; o++; }
        if ((da < 0) !== (db < 0) && da !== db && o < MAXV) {
          const u = da / (da - db);
          dst[o * 2] = ax + (bx - ax) * u; dst[o * 2 + 1] = ay + (by - ay) * u; o++;
        }
      }
      return o;
    }

    /** Places each point from its ring or home, then finds every Voronoi pane by clipping a frame round
     * the point with its neighbours' bisectors, nearest buckets first, until no farther point can cut. */
    function cells(): void {
      for (const p of sites) {
        if (layout === 1) { p.x = s.W / 2 + Math.cos(p.ang) * p.rad; p.y = s.H / 2 + Math.sin(p.ang) * p.rad; }
        if (layout === 2) { p.x = p.hx + Math.cos(p.ang) * p.rad; p.y = p.hy + Math.sin(p.ang * 0.8) * p.rad; }
      }
      const pad = lead * 2, sq = layout === 2 ? SQ : 1, H = s.H / sq;
      if (sq !== 1) for (const p of sites) p.y /= sq;
      const bucket = Math.sqrt(s.W * H / Math.max(1, sites.length)) * 1.2;
      const bw = Math.ceil((s.W + 2 * pad) / bucket) + 1, bh = Math.ceil((H + 2 * pad) / bucket) + 1;
      const grid: number[][] = Array.from({ length: bw * bh }, () => []);
      const bi = (v: number, hi: number): number => clamp(Math.floor((v + pad) / bucket), 0, hi - 1);
      sites.forEach((p, i) => grid[bi(p.y, bh) * bw + bi(p.x, bw)].push(i));
      while (polys.length < sites.length) polys.push(new Float64Array(MAXV * 2));
      for (let i = 0; i < sites.length; i++) {
        const p = sites[i];
        let src = bufA, dst = bufB;
        src[0] = src[1] = src[3] = src[6] = -pad;
        src[2] = src[4] = s.W + pad; src[5] = src[7] = H + pad;
        let n = 4;
        const cx = bi(p.x, bw), cy = bi(p.y, bh);
        for (let r = 0; r < Math.max(bw, bh); r++) {
          for (let y = Math.max(0, cy - r); y <= cy + r && y < bh; y++) {
            const edge = y === cy - r || y === cy + r;
            for (let x = cx - r; x <= cx + r; x += edge ? 1 : 2 * r) {
              if (x >= 0 && x < bw) {
                for (const j of grid[y * bw + x]) {
                  if (j === i) continue;
                  n = clip(src, n, dst, p, sites[j]);
                  [src, dst] = [dst, src];
                }
              }
              if (r === 0) break;
            }
          }
          // The next ring of buckets is r buckets away: it cuts only if half that is inside the polygon.
          let far = 0;
          for (let v = 0; v < n; v++) far = Math.max(far, Math.hypot(src[v * 2] - p.x, src[v * 2 + 1] - p.y));
          if (r * bucket / 2 > far) break;
        }
        polys[i].set(src.subarray(0, n * 2));
        lens[i] = n;
      }
      if (sq === 1) return;
      for (let i = 0; i < sites.length; i++) {
        sites[i].y *= sq;
        for (let v = 1; v < lens[i] * 2; v += 2) polys[i][v] *= sq;
      }
    }

    /** How lit pane i is now, 0..1. */
    function glow(p: Site): number {
      if (layout === 1) return 0.5 + 0.5 * Math.sin(s.t * 0.45 - p.ring * 0.9 + (p.ring ? 0 : 0.6));
      const beat = 0.5 + 0.5 * Math.sin(s.t * p.f * TAU + p.ph);
      if (layout === 0) return beat;
      // A wide diagonal band of light crossing every 16s, plus each pane's own slow beat.
      const span = s.W + s.H;
      const u = ((s.t / 16 + p.ph * 0.002) % 1) * (span * 1.6) - span * 0.3;
      const d = (p.hx + p.hy * 0.6 - u) / (Math.min(s.W, s.H) * 0.45);
      return 0.25 * beat + 0.75 * Math.exp(-d * d);
    }

    /** Adds pane i's outline, or with `k` that outline pulled toward its point by k. */
    function trace(i: number, k?: number): void {
      const v = polys[i], { x, y } = sites[i];
      for (let j = 0; j < lens[i]; j++) {
        const vx = v[j * 2], vy = v[j * 2 + 1];
        const px = k ? x + (vx - x) * k : vx, py = k ? y + (vy - y) * k : vy;
        if (j) s.ctx.lineTo(px, py); else s.ctx.moveTo(px, py);
      }
    }

    return {
      lay() {
        lead = clamp(Math.min(s.W, s.H) * 0.0055, 2.5, 5);
        build();
        cells();
      },
      step(dt) {
        move(dt);
        cells();
      },
      draw() {
        const { ctx, dark } = s;
        for (let i = 0; i < sites.length; i++) {
          if (lens[i] < 3) continue;
          const g = glow(sites[i]);
          ctx.fillStyle = s.colors[sites[i].c];
          ctx.globalAlpha = (dark ? 0.15 : 0.2) + (dark ? 0.24 : 0.22) * g;
          ctx.beginPath(); trace(i); ctx.fill();
          // A brighter inner pane toward the point: the glass catching the light.
          ctx.globalAlpha = (dark ? 0.1 : 0.08) + (dark ? 0.22 : 0.16) * g;
          ctx.beginPath(); trace(i, 0.55); ctx.fill();
        }
        // The leading, one path for every pane's outline.
        ctx.beginPath();
        for (let i = 0; i < sites.length; i++) if (lens[i] >= 3) { trace(i); ctx.closePath(); }
        ctx.globalAlpha = dark ? 0.7 : 0.32;
        ctx.strokeStyle = dark ? '#000' : s.ink;
        ctx.lineWidth = lead;
        ctx.lineJoin = 'round';
        ctx.stroke();
      },
    };
  });
}
