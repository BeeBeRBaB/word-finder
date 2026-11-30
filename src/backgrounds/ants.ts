// Ant trails: ants forage, carry crumbs home and lay scent others follow, so trails form and fade.
// Layouts: one nest with piles all round; two colonies from opposite sides; a nest, stones, its food.

import { stage, TAU, clamp, byArea } from './stage.js';
import { rgbOf, offscreen, disc } from './paint.js';

const LUT = 64;
const SENSE_A = 0.6;    // sensor angle either side, radians
/** An ant's abdomen, thorax and head: [offset, radius] in ant lengths. */
const BODY = [[-0.3, 0.26], [0.04, 0.14], [0.33, 0.17]];

export function start(host: HTMLElement, opts: import('./stage.js').StageOptions): () => void {
  return stage(host, opts, (s) => {
    const { layout, rng, ctx } = s;
    const cols = layout === 1 ? 2 : 1;
    const [off, g] = offscreen(1) as [HTMLCanvasElement, CanvasRenderingContext2D];
    let img = g.createImageData(1, 1);
    let cell = 6, gw = 0, gh = 0, L = 7, warmed = false;
    /** Per colony: scent leading to food (laid by ants coming home) and to the nest (laid going out). */
    let food: Float32Array[] = [];
    let home: Float32Array[] = [];
    type Ant = ReturnType<typeof ant>;
    const ants: Ant[] = [];
    /** Nests as fractions of the host. */
    const nests = layout === 1
      ? [{ fx: 0.12 + rng.random() * 0.06, fy: 0.25 + rng.random() * 0.5 },
        { fx: 0.82 + rng.random() * 0.06, fy: 0.25 + rng.random() * 0.5 }]
      : layout === 2 ? [{ fx: 0.14, fy: 0.3 + rng.random() * 0.4 }]
        : [{ fx: 0.42 + rng.random() * 0.16, fy: 0.42 + rng.random() * 0.16 }];
    const piles: ReturnType<typeof newPile>[] = [];
    const nStones = layout === 2 ? byArea(s, 160000, 3, 7) : 0;
    const stones = Array.from({ length: nStones }, (_, i) => ({ fx: 0.3 + 0.3 * (i + rng.random()) / nStones,
      fy: 0.15 + rng.random() * 0.7, fr: 0.04 + rng.random() * 0.05 }));

    // Scent colours per colony: food trail strong, home trail faint.
    const nc = s.colors.length, antColor = [0, 1].map((c) => s.colors[c % nc]), tc = antColor.map(rgbOf);
    const crumbColor = s.colors[2 % nc], nestColor = s.colors[3 % nc];
    const FA = s.dark ? 0.42 : 0.4, HA = s.dark ? 0.12 : 0.1;

    /** Where a new pile may go, as fractions. */
    function pileSpot() {
      for (let k = 0; k < 20; k++) {
        const p = layout === 2 ? { fx: 0.66 + rng.random() * 0.2, fy: 0.12 + rng.random() * 0.76 }
          : layout === 1 ? { fx: 0.3 + rng.random() * 0.4, fy: 0.1 + rng.random() * 0.8 }
            : { fx: 0.08 + rng.random() * 0.84, fy: 0.08 + rng.random() * 0.84 };
        const m = Math.min(s.W, s.H);
        const near = nests.some((n) => Math.hypot((n.fx - p.fx) * s.W, (n.fy - p.fy) * s.H) < m * 0.3)
          || piles.some((q) => Math.hypot((q.fx - p.fx) * s.W, (q.fy - p.fy) * s.H) < m * 0.25)
          || stones.some((q) => Math.hypot((q.fx - p.fx) * s.W, (q.fy - p.fy) * s.H) < q.fr * m + L * 3);
        if (!near) return p;
      }
      return { fx: 0.1 + rng.random() * 0.8, fy: 0.1 + rng.random() * 0.8 };
    }

    /** A fresh pile of crumbs. */
    function newPile() {
      const spot = pileSpot(), full = 40 + rng.int(40);
      const crumbs = Array.from({ length: full }, () => {
        const a = rng.random() * TAU, r = Math.sqrt(rng.random());
        return { dx: Math.cos(a) * r, dy: Math.sin(a) * r };
      });
      return { ...spot, left: full, full, crumbs, gone: 0, show: 0 };
    }

    const ant = (col: number) => ({ x: nests[col].fx * s.W, y: nests[col].fy * s.H, a: rng.random() * TAU, wan: 0,
      carry: false, t: rng.random() * 10, col, ph: rng.random() * TAU });
    /** Turns an ant about, now carrying or not. */
    const about = (n: Ant, carry: boolean) => { n.carry = carry; n.t = 0; n.a += Math.PI; };
    /** Adds a circle to the path as its own subpath. */
    const dot = (x: number, y: number, r: number) => { ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, TAU); };

    /** Moves an ant and lays scent. */
    function walk(n: Ant, dt: number): void {
      const m = Math.min(s.W, s.H), v = L * 3.2;
      const nest = nests[n.col], nx = nest.fx * s.W, ny = nest.fy * s.H;
      const lost = !n.carry && n.t > 70;
      let goal: number|null = null;
      if (n.carry || lost) {
        const d = Math.hypot(nx - n.x, ny - n.y);
        if (d < L * 2) return about(n, false);
        if (d < L * 9 || lost) goal = Math.atan2(ny - n.y, nx - n.x);
      } else {
        for (const p of piles) {
          if (p.left <= 0) continue;
          const px = p.fx * s.W, py = p.fy * s.H, d = Math.hypot(px - n.x, py - n.y);
          if (d < L * (1.1 + 1.6 * Math.sqrt(p.left / 80))) { p.left--; return about(n, true); }
          if (d < L * 9) goal = Math.atan2(py - n.y, px - n.x);
        }
      }
      if (goal !== null) {
        n.a += clamp(angleTo(n.a, goal), -3 * dt, 3 * dt);
      } else {
        // Follow the scent: three sensors ahead, turn toward the strongest.
        const grid = n.carry ? home[n.col] : food[n.col];
        const sd = Math.max(cell * 3, L * 2.5);
        const at = (a: number): number => smell(grid, n.x + Math.cos(a) * sd, n.y + Math.sin(a) * sd);
        const f = at(n.a), l = at(n.a - SENSE_A), r = at(n.a + SENSE_A);
        if (l > f * 1.05 && l >= r) n.a -= 2.4 * dt;
        else if (r > f * 1.05) n.a += 2.4 * dt;
        n.wan = clamp(n.wan + (rng.random() - 0.5) * 6 * dt, -1.1, 1.1);
        const scent = Math.max(f, l, r);
        n.a += n.wan * dt * (scent > 0.05 ? 0.35 : 1);
        // Carrying ants also keep a sense of where home lies.
        if (n.carry) n.a += angleTo(n.a, Math.atan2(ny - n.y, nx - n.x)) * 0.35 * dt;
      }
      let x = n.x + Math.cos(n.a) * v * dt, y = n.y + Math.sin(n.a) * v * dt;
      if (x < L || y < L || x > s.W - L || y > s.H - L) {
        n.a = Math.atan2(s.H / 2 - n.y, s.W / 2 - n.x) + (rng.random() - 0.5) * 1.5;
        x = clamp(x, L, s.W - L); y = clamp(y, L, s.H - L);
      }
      for (const st of stones) {
        const sx = st.fx * s.W, sy = st.fy * s.H, r = st.fr * m + L * 0.6,
          dx = x - sx, dy = y - sy, d = Math.hypot(dx, dy);
        if (d < r) {
          // Slide round the stone: out to its rim, heading along it.
          x = sx + dx / d * r; y = sy + dy / d * r;
          const tan = Math.atan2(dy, dx) + (angleTo(Math.atan2(dy, dx), n.a) > 0 ? 1 : -1) * Math.PI / 2;
          n.a += angleTo(n.a, tan) * 0.5;
        }
      }
      n.x = x; n.y = y; n.t += dt; n.ph += dt * 14;
      // Scent fades with time since leaving its source, so trails point back; laid a little weaker
      // on the neighbours too, so a trail is smooth when scaled up.
      const str = Math.exp(-n.t / 24), grid = n.carry ? food[n.col] : home[n.col];
      if (str > 0.02 && !lost) {
        const X = clamp(x / cell | 0, 1, gw - 2), Y = clamp(y / cell | 0, 1, gh - 2);
        for (let j = -1; j <= 1; j++) {
          for (let i = -1; i <= 1; i++) {
            const k = (Y + j) * gw + X + i, v = i || j ? str * 0.6 : str;
            if (grid[k] < v) grid[k] = v;
          }
        }
      }
    }

    /** Scent at a point, 0 off the map. */
    function smell(grid: Float32Array, x: number, y: number): number {
      const X = x / cell | 0, Y = y / cell | 0;
      return X < 0 || Y < 0 || X >= gw || Y >= gh ? 0 : grid[Y * gw + X];
    }

    /** Fades grid a by k and mixes share sp of each cell with its four neighbours. */
    function spread(a: Float32Array, k: number, sp: number): void {
      for (let y = 1; y < gh - 1; y++) {
        for (let x = 1, i = y * gw + 1; x < gw - 1; x++, i++) {
          a[i] = (a[i] * (1 - sp) + (a[i - 1] + a[i + 1] + a[i - gw] + a[i + gw]) * 0.25 * sp) * k;
        }
      }
    }
    let odd = false;

    /** One step of the colony. */
    function tick(dt: number): void {
      for (const n of ants) walk(n, dt);
      // Scent fades, and spreads a little to the four neighbours, which also softens the trails;
      // food and home scent take turns, a double step each.
      odd = !odd;
      for (const grid of odd ? food : home) spread(grid, Math.exp(-2 * dt / (odd ? 22 : 26)), Math.min(0.1, dt));
      piles.forEach((p, i) => {
        p.show = Math.min(1, p.show + dt / 2);
        if (p.left <= 0 && (p.gone += dt) > 5) piles[i] = newPile();
      });
    }

    return {
      lay() {
        const m = Math.min(s.W, s.H), ow = gw, oh = gh;
        L = clamp(m / 75, 6, 11);
        cell = clamp(m / 110, 4, 9);
        while ((s.W / cell + 1) * (s.H / cell + 1) > 20000) cell += 0.5;
        gw = Math.ceil(s.W / cell) + 1; gh = Math.ceil(s.H / cell) + 1;
        const resample = (a: Float32Array) => Float32Array.from({ length: gw * gh }, (_, i) => {
          const x = i % gw, y = (i - x) / gw;
          return ow ? a[Math.min(oh - 1, Math.floor(y * oh / gh)) * ow + Math.min(ow - 1, Math.floor(x * ow / gw))] : 0;
        });
        [food, home] = [food, home].map((was) =>
          Array.from({ length: cols }, (_, c) => resample(was[c] ?? new Float32Array(0))));
        off.width = gw; off.height = gh;
        img = g.createImageData(gw, gh);
        if (!warmed) {
          const np = layout === 2 ? 2 : layout === 1 ? 3 : byArea(s, 200000, 3, 5);
          for (let i = 0; i < np; i++) piles.push(newPile());
        }
        const want = byArea(s, 5000, 50, 220);
        while (ants.length < want) ants.push(ant(ants.length % cols));
        ants.length = want;
        if (!warmed) {
          warmed = true;
          // A minute of foraging, so the trails are already laid; piles show at once.
          for (let i = 0; i < 600; i++) tick(0.1);
          for (const p of piles) p.show = 1;
        }
      },
      step(dt) { tick(Math.min(dt, 0.1)); },
      draw() {
        const d = img.data, n = gw * gh;
        // Scent: per colony, the food trail over the faint home trail, colonies blended by weight.
        for (let i = 0, o = 0; i < n; i++, o += 4) {
          let r = 0, gg = 0, b = 0, w = 0, keep = 1;
          for (let c = 0; c < cols; c++) {
            const a = Math.min(1, food[c][i] * 2) * FA + Math.min(1, home[c][i] * 1.5) * HA;
            if (a < 0.004) continue;
            const col = tc[c];
            r += col[0] * a; gg += col[1] * a; b += col[2] * a; w += a; keep *= 1 - a;
          }
          if (!w) { d[o + 3] = 0; continue; }
          d[o] = r / w; d[o + 1] = gg / w; d[o + 2] = b / w; d[o + 3] = 255 * (1 - keep);
        }
        g.putImageData(img, 0, 0);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'low';
        ctx.drawImage(off, 0, 0, gw * cell, gh * cell);

        const m = Math.min(s.W, s.H);
        // Stones: flat grey pebbles with a rim.
        ctx.fillStyle = s.ink;
        ctx.strokeStyle = s.ink;
        ctx.lineWidth = 1.5;
        for (const st of stones) {
          ctx.beginPath();
          ctx.ellipse(st.fx * s.W, st.fy * s.H, st.fr * m, st.fr * m * 0.86, st.fx * 9, 0, TAU);
          ctx.globalAlpha = 0.13;
          ctx.fill();
          ctx.globalAlpha = 0.3;
          ctx.stroke();
        }
        // Nests: a mound with a dark entrance.
        for (const ne of nests) {
          const x = ne.fx * s.W, y = ne.fy * s.H, r = L * 3;
          ctx.globalAlpha = 0.3;
          ctx.fillStyle = nestColor;
          disc(ctx, x, y, r);
          ctx.globalAlpha = 0.5;
          ctx.fillStyle = s.dark ? '#000' : s.ink;
          disc(ctx, x, y, L * 0.8);
        }
        // Piles: the crumbs still left.
        ctx.fillStyle = crumbColor;
        for (const p of piles) {
          if (p.left <= 0) continue;
          const x = p.fx * s.W, y = p.fy * s.H, R = L * 2.4, cr = L * 0.22;
          ctx.globalAlpha = 0.6 * p.show;
          ctx.beginPath();
          for (const c of p.crumbs.slice(0, p.left)) dot(x + c.dx * R, y + c.dy * R, cr);
          ctx.fill();
        }
        // Ants: abdomen, thorax and head, three pairs of legs in a tripod gait, a crumb if carrying.
        for (let c = 0; c < cols; c++) {
          ctx.globalAlpha = s.dark ? 0.62 : 0.66;
          ctx.fillStyle = antColor[c];
          ctx.strokeStyle = antColor[c];
          ctx.lineWidth = Math.max(0.7, L * 0.07);
          ctx.beginPath();
          for (const n of ants) {
            if (n.col !== c) continue;
            const ux = Math.cos(n.a), uy = Math.sin(n.a);
            for (const [o, r] of BODY) dot(n.x + ux * o * L, n.y + uy * o * L, r * L);
          }
          ctx.fill();
          ctx.beginPath();
          for (const n of ants) {
            if (n.col !== c) continue;
            const ux = Math.cos(n.a), uy = Math.sin(n.a), tx = n.x + ux * 0.04 * L, ty = n.y + uy * 0.04 * L;
            const sw = Math.sin(n.ph) * 0.12;
            for (let j = -1; j <= 1; j++) {
              const e = (j === 0 ? -sw : sw) * L, o = j * 0.22 * L;
              ctx.moveTo(tx + ux * (o + e) - uy * 0.36 * L, ty + uy * (o + e) + ux * 0.36 * L);
              ctx.lineTo(tx + ux * (o - e) + uy * 0.36 * L, ty + uy * (o - e) - ux * 0.36 * L);
            }
          }
          ctx.stroke();
        }
        ctx.fillStyle = crumbColor;
        ctx.globalAlpha = 0.75;
        ctx.beginPath();
        for (const n of ants) {
          if (!n.carry) continue;
          dot(n.x + Math.cos(n.a) * 0.55 * L, n.y + Math.sin(n.a) * 0.55 * L, L * 0.2);
        }
        ctx.fill();
      },
    };
  });
}

/** Signed turn from heading a to heading b, -PI..PI. */
function angleTo(a: number, b: number): number {
  const d = (b - a) % TAU;
  return d > Math.PI ? d - TAU : d < -Math.PI ? d + TAU : d;
}
