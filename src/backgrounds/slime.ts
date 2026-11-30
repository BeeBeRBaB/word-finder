// Slime mould: physarum agents follow and lay scent on a fading trail map, growing veins. Layouts: an
// open network re-wiring round the edges; a colony growing from a seed and re-rooting; oat flakes linked up.

import { stage, TAU, clamp, byArea, smoothstep } from './stage.js';
import { rgbOf, offscreen } from './paint.js';

const LUT = 256;
const SA = 0.5;      // sensor angle either side, radians
const SD = 7;        // sensor reach, cells
const RA = 0.35;     // turn per step, radians
const SPEED = 0.6;   // cells per step
const DECAY = 0.9;   // trail kept per step
const WARM = 140;    // steps before the first paint
const MAX_CELLS = 26000;
const SHARE = 0.07;  // agents per cell

export function start(host: HTMLElement, opts: import('./stage.js').StageOptions): () => void {
  return stage(host, opts, (s) => {
    const { layout, rng } = s;
    let [off, g] = offscreen(1);
    let img: ImageData|null = null;
    let cell = 6, gw = 0, gh = 0, n = 0;
    let T = new Float32Array(0), T2 = T, D = T;
    let ax = T, ay = T, ah = T;
    /** Agents per cell. One at most may move into a cell: without that crowding rule the veins
     * coarsen over a minute or two into a few thick loops. */
    let occ = new Uint8Array(0);
    let acc = 0, live = 0;
    // Growth variant: the seed point (cells), the colony's reach and its age in steps. Agents past
    // `live` are idle; the colony grows by waking them at the seed, and dies back by idling them.
    let cx = 0, cy = 0, reach = 0, age = 0;
    /** An oat flake: position as a fraction of the host, life 0..1 rising in and falling out. */
    const flake = (x: number, y: number) => ({ x, y, life: 0, dying: false });
    let flakes: ReturnType<typeof flake>[] = [];
    let flakeClock = 0;

    const c0 = rgbOf(s.colors[0]), c1 = rgbOf(s.colors[1 % s.colors.length]);
    // Each level's RGBA, read as one 32-bit pixel.
    const lut = new Uint8ClampedArray(LUT * 4), lut32 = new Uint32Array(lut.buffer);
    for (let j = 0; j < LUT; j++) {
      // Faint scent stays clear, so the veins read thin rather than as a spread of colour.
      const e = clamp((j - 24) / 104, 0, 1), a = smoothstep(e), u = clamp((j - 60) / 120, 0, 1);
      for (let ch = 0; ch < 3; ch++) lut[j * 4 + ch] = c0[ch] + (c1[ch] - c0[ch]) * u;
      lut[j * 4 + 3] = 255 * (s.dark ? 0.6 : 0.5) * a;
    }

    /** Puts agent i in the colony's inner third, heading roughly outward. */
    function sow(i: number): void {
      const a = rng.random() * TAU, r = Math.sqrt(rng.random()) * Math.max(4, reach * 0.35);
      ax[i] = cx + Math.cos(a) * r; ay[i] = cy + Math.sin(a) * r; ah[i] = a + (rng.random() - 0.5) * 1.2;
    }

    /** The cell agent i stands in. */
    const cellOf = (i: number): number => clamp(ay[i] | 0, 0, gh - 1) * gw + clamp(ax[i] | 0, 0, gw - 1);

    /** A new seed point for the growth variant. */
    function reroot(): void {
      cx = gw * (0.25 + 0.5 * rng.random()); cy = gh * (0.25 + 0.5 * rng.random());
      reach = 4; age = 0; live = 0;
    }

    /** Trail at a point, 0 outside. */
    function sense(x: number, y: number): number {
      const X = x | 0, Y = y | 0;
      if (layout === 0) return T[((Y % gh + gh) % gh) * gw + (X % gw + gw) % gw];
      return X < 0 || Y < 0 || X >= gw || Y >= gh ? 0 : T[Y * gw + X];
    }

    /** One simulation step. */
    function tick(): void {
      if (layout !== 1) live = ax.length;
      else {
        // Grow (reach for 50s, numbers for 20s), hold, then thin out over 5s and start again elsewhere.
        age++;
        if (age < 2100) {
          reach = Math.min(Math.hypot(gw, gh), reach + Math.hypot(gw, gh) / 1500);
          const to = Math.min(ax.length, live + ax.length / 600);
          for (let i = Math.floor(live); i < Math.floor(to); i++) { sow(i); occ[cellOf(i)]++; }
          live = to;
        } else {
          const to = Math.max(0, live - ax.length / 150);
          for (let i = Math.floor(to); i < Math.floor(live); i++) occ[cellOf(i)]--;
          live = to;
          if (live <= 0) reroot();
        }
      }
      for (let i = 0, e = Math.floor(live); i < e; i++) {
        let h = ah[i];
        const x = ax[i], y = ay[i];
        const [f, l, r] = [0, -SA, SA].map((da) => sense(x + Math.cos(h + da) * SD, y + Math.sin(h + da) * SD));
        if (f < l && f < r) h += rng.random() < 0.5 ? RA : -RA;
        else if (f < l || f < r) h += l > r ? -RA : RA;
        h += (rng.random() - 0.5) * 0.12;
        let nx = x + Math.cos(h) * SPEED, ny = y + Math.sin(h) * SPEED;
        if (layout === 0) {
          nx = (nx + gw) % gw; ny = (ny + gh) % gh;
        } else if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) {
          // Off the map: turn round at random and stay put this step.
          h += Math.PI + (rng.random() - 0.5); nx = x; ny = y;
        }
        if (layout === 1) {
          // A slight pull outward, so tendrils reach out; the colony's edge turns them back.
          const dx = nx - cx, dy = ny - cy;
          if (dx * dx + dy * dy > reach * reach) {
            h = Math.atan2(-dy, -dx) + (rng.random() - 0.5) * 1.2;
            nx = x; ny = y;
          }
          else h += 0.03 * Math.sin(Math.atan2(dy, dx) - h);
        }
        const from = (y | 0) * gw + (x | 0), k = (ny | 0) * gw + (nx | 0);
        if (k !== from) {
          // Crowded: stay, and try a new heading next step.
          if (occ[k]) { ah[i] = rng.random() * TAU; continue; }
          occ[from]--; occ[k]++;
        }
        ax[i] = nx; ay[i] = ny; ah[i] = h;
        T[k] = Math.min(40, T[k] + 1);
      }
      // Each oat flake leaks scent into the cells round it.
      for (const fl of flakes) {
        const X = Math.round(fl.x * (gw - 1)), Y = Math.round(fl.y * (gh - 1));
        for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) {
          const px = X + x, py = Y + y;
          if (x * x + y * y <= 5 && px >= 0 && py >= 0 && px < gw && py < gh) T[py * gw + px] += 2 * fl.life;
        }
      }
      blur();
    }

    /** Spreads and fades the trail: half a 3x3 box blur, in two passes, then decay. */
    function blur(): void {
      for (let y = 0; y < gh; y++) {
        const row = y * gw;
        // Wrapping round at either end of the row.
        for (let x = 0; x < gw; x++) T2[row + x] = T[x ? row + x - 1 : row + gw - 1] + T[row + x]
          + T[x < gw - 1 ? row + x + 1 : row];
      }
      for (let y = 0; y < gh; y++) {
        const row = y * gw, up = ((y + gh - 1) % gh) * gw, dn = ((y + 1) % gh) * gw;
        // Half spread, half kept in place: thinner veins than a full blur.
        for (let x = 0; x < gw; x++) T[row + x] = (T2[up + x] + T2[row + x] + T2[dn + x]) * (DECAY / 9) * 0.5
          + T[row + x] * DECAY * 0.5;
      }
    }

    /** Adds a flake away from the others. */
    function addFlake(life = 0): void {
      let best = flake(0.5, 0.5), bestD = -1;
      for (let t = 0; t < 12; t++) {
        const p = flake(0.08 + 0.84 * rng.random(), 0.08 + 0.84 * rng.random());
        const d = Math.min(1e9, ...flakes.filter((f) => !f.dying)
          .map((f) => Math.hypot((f.x - p.x) * s.W, (f.y - p.y) * s.H)));
        if (d > bestD) { bestD = d; best = p; }
      }
      flakes.push({ ...best, life });
    }

    return {
      lay() {
        cell = clamp(Math.min(s.W, s.H) / 160, 2.5, 6);
        while ((s.W / cell + 1) * (s.H / cell + 1) > MAX_CELLS) cell += 0.25;
        const ow = gw, oh = gh, oT = T;
        gw = Math.ceil(s.W / cell) + 1; gh = Math.ceil(s.H / cell) + 1; n = gw * gh;
        T = new Float32Array(n); T2 = new Float32Array(n);
        if (ow) {
          for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) T[y * gw + x] =
            oT[Math.min(oh - 1, Math.floor(y * oh / gh)) * ow + Math.min(ow - 1, Math.floor(x * ow / gw))];
          // Agents keep their place as a fraction of the map.
          ax = ax.map((v) => v * (gw / ow)); ay = ay.map((v) => v * (gh / oh));
          cx *= gw / ow; cy *= gh / oh;
        }
        const want = Math.round(n * SHARE);
        if (want !== ax.length) {
          const old = ax.length;
          [ax, ay, ah] = [ax, ay, ah].map((v) => Float32Array.from({ length: want }, (_, i) => i < old ? v[i] : 0));
          if (!ow) reroot();
          else if (layout === 1) live = Math.min(live, want);
          for (let i = old; i < want; i++) {
            if (layout === 1) sow(i);
            else { ax[i] = rng.random() * gw; ay[i] = rng.random() * gh; ah[i] = rng.random() * TAU; }
          }
        }
        occ = new Uint8Array(n);
        for (let i = 0, e = layout === 1 ? Math.floor(live) : ax.length; i < e; i++)
          occ[cellOf(i)] = Math.min(255, occ[cellOf(i)] + 1);
        if (layout === 2 && !flakes.length) {
          for (let i = byArea(s, 110000, 4, 9); i > 0; i--) addFlake(1);
        }
        [off, g] = offscreen(gw, gh);
        img = g?.createImageData(gw, gh) ?? null;
        // The colony opens part grown.
        if (!ow) for (let i = 0; i < (layout === 1 ? 6 * WARM : WARM); i++) tick();
        D = T.slice();
      },
      step(dt) {
        if (layout === 2) {
          // Every ~20s a flake is used up (fading over 5s) and a fresh one appears.
          flakeClock += dt;
          if (flakeClock > 20) {
            flakeClock = 0;
            const live = flakes.filter((f) => !f.dying);
            live[rng.int(live.length)].dying = true;
            addFlake();
          }
          for (const f of flakes) f.life = clamp(f.life + (f.dying ? -dt : dt) / 5, 0, 1);
          flakes = flakes.filter((f) => !f.dying || f.life > 0);
        }
        acc += dt * 30;
        for (let k = 0; acc >= 1 && k < 2; k++) { tick(); acc -= 1; }
        if (acc > 1) acc = 0;
      },
      draw() {
        if (!img || !g) return;
        const px = new Uint32Array(img.data.buffer), gain = 40;
        for (let i = 0; i < n; i++) {
          // Shown eased toward the trail, which calms the cell-to-cell flicker of the agents.
          const v = D[i] += (T[i] - D[i]) * 0.3;
          px[i] = lut32[Math.min(LUT - 1, (v * gain) | 0)];
        }
        g.putImageData(img, 0, 0);
        const { ctx } = s;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'low';
        ctx.drawImage(off, 0, 0, gw * cell, gh * cell);
        // Oat flakes: small rounded oval chips.
        ctx.fillStyle = s.colors[2 % s.colors.length];
        const r = clamp(Math.min(s.W, s.H) / 70, 5, 11);
        for (const f of flakes) {
          ctx.globalAlpha = 0.55 * f.life;
          ctx.beginPath();
          ctx.ellipse(f.x * (gw - 1) * cell, f.y * (gh - 1) * cell, r, r * 0.7, f.x * 7, 0, TAU);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      },
    };
  });
}
