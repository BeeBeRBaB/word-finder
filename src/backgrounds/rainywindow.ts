// Rainy window: beads merge and run down a pane before blurred lights, leaving drying trails.
// Layouts: drizzle running straight down; a car window at speed; a sash whose bars catch runners.

import { stage, TAU, clamp } from './stage.js';
import { softDot } from './paint.js';

const DRY = 7;         // s for a trail to dry

export function start(host: HTMLElement, opts: import('./stage.js').StageOptions): () => void {
  return stage(host, opts, (s) => {
    const { rng, layout, ctx } = s;
    // Water is clear: beads in one pale tone, the colour left to the lights behind.
    const water = waterBead(s.dark ? '#dfe8f0' : '#6a7480', s.dark);
    // Out-of-focus lights: flat discs with a soft edge.
    const lightSprites = s.colors.map((c) => softDot(c, 64, [[0, 0.8], [0.75, 1], [0.9, 0.6], [1, 0]]));
    // Which way runners go: down, or driven back and down on the car window.
    const dx = layout === 1 ? -0.93 : 0, dy = layout === 1 ? 0.37 : 1;
    const bead = (x: number, y: number, r: number, held = false) => ({ x, y, r, held });
    const beads: ReturnType<typeof bead>[] = [];
    /** A runner from bead b. go: px left in this slide, rest: s left in this pause, gap: px until it
     * drops a bead; its trail's dry counts up once it has gone. */
    const runner = (x: number, y: number, r: number) => ({ x, y, r, v: 0, go: 10 + rng.random() * 40, rest: 0,
      ph: rng.random() * TAU, gap: r, trail: { pts: [x, y], w: r, dry: -1 } });
    const runners: ReturnType<typeof runner>[] = [];
    let trails: ReturnType<typeof runner>['trail'][] = [];
    const light = () => ({ x: rng.random() * s.W, y: s.H * (0.1 + rng.random() * 0.8), r: 0,
      c: rng.int(s.colors.length), ph: rng.random() * TAU });
    const lights: ReturnType<typeof light>[] = [];
    let R0 = 2, cap = 300, rate = 20, owed = 0, bar = 0, oldW = 0, oldH = 0, most = 6;

    /** The sash bars as [x, y, w, h] rects (variant 2 only). */
    const bars = () => layout === 2 ? [[s.W / 2 - bar / 2, 0, bar, s.H], [0, s.H * 0.5 - bar / 2, s.W, bar]] : [];
    const onBar = (x: number, y: number, m: number) => bars().some(([bx, by, bw, bh]) =>
      x > bx - m && x < bx + bw + m && y > by - m && y < by + bh + m);

    function toRunner(x: number, y: number, r: number) {
      const p = runner(x, y, r);
      trails.push(p.trail);
      runners.push(p);
    }

    /** A new drop lands, merging with any it touches. */
    function land(x: number, y: number, r: number) {
      if (onBar(x, y, r)) return;
      for (let i = 0; i < beads.length; i++) {
        const b = beads[i], d = Math.hypot(b.x - x, b.y - y);
        if (d > b.r + r) continue;
        const a = b.r * b.r, A = a + r * r;
        if (!b.held) { b.x = (b.x * a + x * r * r) / A; b.y = (b.y * a + y * r * r) / A; }
        b.r = Math.sqrt(A);
        if (b.r > R0 * (b.held ? 4 : 2.6)) {
          beads.splice(i, 1);
          // A full drop on a bar spills over its lower edge.
          toRunner(b.x, b.held ? b.y + (bar + b.r * 2) : b.y, b.r);
        }
        return;
      }
      if (beads.length < cap) beads.push(bead(x, y, r));
    }

    function step(dt: number) {
      owed += rate * dt;
      for (; owed >= 1; owed--) {
        land(rng.random() * s.W, rng.random() * s.H, R0 * (0.4 + Math.pow(rng.random(), 3) * 1.5));
      }
      // Now and then a bead gathers enough to let go.
      if (runners.length < most && rng.random() < dt * 2.5) {
        const i = rng.int(beads.length), b = beads[i];
        if (b && !b.held && b.r > R0 * 0.9) { beads.splice(i, 1); toRunner(b.x, b.y, Math.max(b.r, R0 * 2.4)); }
      }
      for (let i = runners.length - 1; i >= 0; i--) {
        const p = runners[i];
        if (p.rest > 0) { p.rest -= dt; p.v = 0; continue; }
        // Slide: speed up toward a pace set by size, then stick again.
        const top = (layout === 1 ? 50 : 34) + p.r * 9;
        p.v = Math.min(top, p.v + top * 3 * dt);
        const d = p.v * dt, wob = Math.sin(s.t * 2.1 + p.ph) * 0.35;
        p.x += (dx + wob * dy * 0.5) * d; p.y += (dy - wob * dx * 0.5) * d;
        p.go -= d; p.gap -= d;
        if (p.go <= 0) {
          p.go = 8 + rng.random() * (layout === 1 ? 70 : 50) * p.r / R0 / 3;
          p.rest = rng.random() < 0.25 ? 0 : 0.15 + rng.random() * (layout === 1 ? 0.5 : 1.1);
        }
        const t = p.trail.pts;
        if (Math.hypot(p.x - t[t.length - 2], p.y - t[t.length - 1]) > 4) t.push(p.x, p.y);
        if (t.length > 400) t.splice(0, 2);
        // Leave a bead behind now and then, a little smaller each time.
        if (p.gap <= 0) {
          p.gap = p.r * (1.5 + rng.random() * 2.5);
          const r = p.r * (0.22 + rng.random() * 0.18);
          if (beads.length < cap * 1.2) beads.push(bead(p.x - dx * p.r * 1.4, p.y - dy * p.r * 1.4, r));
          p.r = Math.sqrt(Math.max(p.r * p.r - r * r * 0.6, R0 * R0 * 2));
        }
        // Sweep up beads in the way.
        for (let j = beads.length - 1; j >= 0; j--) {
          const b = beads[j];
          if (Math.abs(b.x - p.x) > p.r + b.r || Math.abs(b.y - p.y) > p.r + b.r) continue;
          if (Math.hypot(b.x - p.x, b.y - p.y) < p.r + b.r * 0.6 && !b.held) {
            p.r = Math.min(R0 * 5, Math.sqrt(p.r * p.r + b.r * b.r));
            beads.splice(j, 1);
          }
        }
        const sill = s.H * 0.5 - bar / 2, caught = layout === 2 && p.y + p.r * 0.8 > sill && p.y < sill + bar / 2;
        const gone = p.y > s.H + p.r * 3 || p.x < -p.r * 3 || (layout === 2 && Math.abs(p.x - s.W / 2) < bar / 2);
        if (gone || caught) {
          runners.splice(i, 1);
          p.trail.dry = 0;
          // Caught on the cross bar: it rests on the bar's top edge.
          if (caught && !gone) beads.push(bead(p.x, sill - p.r * 0.8, p.r, true));
        }
      }
      for (const t of trails) if (t.dry >= 0) t.dry += dt;
      trails = trails.filter((t) => t.dry <= DRY);
      if (layout === 1) for (const l of lights) {
        l.x -= dt * (14 + l.r * 0.25);
        if (l.x < -l.r) { l.x = s.W + l.r; l.y = s.H * (0.15 + rng.random() * 0.7); }
      }
    }

    return {
      lay() {
        const m = Math.min(s.W, s.H), area = s.W * s.H;
        R0 = clamp(m * 0.0065, 1.8, 4.2);
        cap = clamp(Math.round(area / 1700), 150, 650);
        rate = clamp(area / (layout === 1 ? 26000 : 36000), 8, 60);
        most = clamp(Math.round(area / (layout === 1 ? 70000 : 90000)), 4, 22);
        bar = clamp(m * 0.03, 10, 26);
        if (oldW) {
          const fx = s.W / oldW, fy = s.H / oldH;
          for (const b of [...beads, ...runners]) { b.x *= fx; b.y *= fy; }
          for (const b of beads) b.held = false;
          for (const t of trails) for (let i = 0; i < t.pts.length; i += 2) { t.pts[i] *= fx; t.pts[i + 1] *= fy; }
        }
        const n = clamp(Math.round(area / 70000), 7, 20);
        while (lights.length < n) lights.push(light());
        lights.length = n;
        for (const l of lights) {
          l.r = m * (0.05 + ((l.ph * 7) % 1) * 0.06); l.x = Math.min(l.x, s.W); l.y = Math.min(l.y, s.H);
        }
        // Warm up once, so the first (and, with reduced motion, only) frame shows a wet pane.
        if (!oldW) for (let i = 0; i < 300; i++) step(1 / 15);
        oldW = s.W; oldH = s.H;
      },
      step,
      draw() {
        if (s.dark) ctx.globalCompositeOperation = 'lighter';
        for (const l of lights) {
          ctx.globalAlpha = (s.dark ? 0.13 : 0.2) * (0.75 + 0.25 * Math.sin(s.t * 0.4 + l.ph));
          ctx.drawImage(lightSprites[l.c], l.x - l.r, l.y - l.r, l.r * 2, l.r * 2);
        }
        ctx.globalCompositeOperation = 'source-over';
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        for (const t of trails) {
          const p = t.pts;
          if (p.length < 4) continue;
          ctx.globalAlpha = (s.dark ? 0.13 : 0.16) * (t.dry < 0 ? 1 : 1 - t.dry / DRY);
          ctx.strokeStyle = s.dark ? '#dfe8f0' : '#6a7480';
          ctx.lineWidth = t.w * 1.1;
          ctx.beginPath();
          ctx.moveTo(p[0], p[1]);
          for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]);
          ctx.stroke();
        }
        ctx.globalAlpha = s.dark ? 0.62 : 0.72;
        for (const b of beads) ctx.drawImage(water, b.x - b.r, b.y - b.r, b.r * 2, b.r * 2);
        ctx.globalAlpha = s.dark ? 0.7 : 0.8;
        for (const p of runners) {
          // A running drop draws out a little along its way.
          const st = p.rest > 0 ? 1 : 1.25;
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(Math.atan2(dy, dx) - Math.PI / 2);
          ctx.drawImage(water, -p.r, -p.r * st * 1.1, p.r * 2, p.r * 2 * st);
          ctx.restore();
        }
        if (layout === 2) {
          ctx.globalAlpha = s.dark ? 0.2 : 0.16;
          ctx.fillStyle = s.ink;
          ctx.beginPath();
          for (const [x, y, w, h] of bars()) ctx.rect(x, y, w, h);
          ctx.fill();
        }
      },
    };
  });
}

/** A water bead: clear middle, a coloured rim, a highlight up-left and a shade down-right. */
function waterBead(color: string, dark: boolean): HTMLCanvasElement {
  const c = softDot(color, 40, [[0, 0.3], [0.65, 0.45], [0.88, 1], [1, 0]]);
  const g = c.getContext('2d');
  if (!g) return c;
  g.globalCompositeOperation = 'source-over';
  g.fillStyle = dark ? 'rgba(0,0,0,.35)' : 'rgba(0,0,0,.22)';
  g.beginPath();
  g.arc(20, 20, 17, 0.1 * Math.PI, 0.9 * Math.PI); g.arc(20, 17, 15, 0.85 * Math.PI, 0.15 * Math.PI, true);
  g.fill();
  g.fillStyle = 'rgba(255,255,255,.85)';
  g.beginPath(); g.ellipse(13, 12, 5, 3.4, -0.6, 0, TAU); g.fill();
  return c;
}
