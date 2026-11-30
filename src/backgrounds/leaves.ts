// Autumn leaves: maple, beech and oak leaves tumble, settle and are lifted again by the wind. Layouts:
// a calm fall into drifts swept by a gust; a breezy day banked downwind and a whirlwind; a lawn from above.

import { stage, TAU, clamp } from './stage.js';
import { offscreen } from './paint.js';

const STRIP = 256;   // CSS px wide, each cached strip of settled leaves

/** A leaf lying still: y up from the bottom edge on the ground variants and down from the top on the
 * lawn; f its flip, k its sprite, b its drift bin. */
type Rest = Record<'x' | 'y' | 'r' | 'f' | 'k' | 'b', number>;

export function start(host: HTMLElement, opts: import('./stage.js').StageOptions): () => void {
  return stage(host, opts, (s) => {
    const { rng, layout } = s;
    const lawn = layout === 2, whirls = layout === 1;
    const sprites = s.colors.flatMap((c) => [0, 1, 2].map((k) => leafSprite(c, k)));
    const shades = lawn ? [0, 1, 2].map((k) => leafSprite('#000', k)) : [];
    const nk = sprites.length;
    // z is a leaf's height above the lawn (only from above).
    let air: ReturnType<typeof leaf>[] = [];
    let rest: Rest[] = [];
    let sz = 20, fallV = 40, bw = 10, bins = new Float32Array(1), maxH = 1, top = 0;
    let nAir = 10, cap = 100, spawnT = 0, frame = 0, warmed = false;
    let strips: CanvasRenderingContext2D[] = [];
    let dirty: boolean[] = [];
    // Wind: dir is downwind. The front is a gust crossing the screen, or on the breezy day a spinning column.
    const dir = rng.sign();
    let nextGust = 9 + rng.random() * 5, fx = 0, fv = 0, fOn = false, gDir = 1;
    const alpha = s.dark ? 0.5 : 0.62, restA = s.dark ? 0.4 : 0.5;

    function leaf(x: number, y: number) {
      return { x, y, vx: 0, vy: fallV, r: rng.random() * TAU, spin: (rng.random() - 0.5) * 0.8,
        ph: rng.random() * TAU, swf: 1 + rng.random() * 0.9, fp: rng.random() * TAU, fr: 0.6 + rng.random() * 1.6,
        z: 1, zt: 6 + rng.random() * 4, k: rng.int(nk), free: 0, whirl: false, wa: 0 };
    }

    /** Ground height at bin b, in px up from the bottom. */
    const hAt = (b: number): number => (b < 0 || b >= bins.length ? Infinity : bins[b]);

    /** Raises (or with -1 lowers) the drift round bin b by one leaf. */
    function heap(b: number, sign: number) {
      const w = [0.04, 0.11, 0.22, 0.11, 0.04];
      for (let j = Math.max(0, b - 2); j <= Math.min(bins.length - 1, b + 2); j++) {
        bins[j] = Math.max(0, bins[j] + sign * w[j - b + 2] * sz);
      }
    }

    /** Lays a leaf down at x (and on the lawn, y), drawing it into strips not waiting for a repaint. */
    function settle(x: number, y: number, k: number): void {
      let b = 0;
      if (!lawn) {
        // Roll downhill (and on the breezy day, downwind) until the drift holds it.
        b = clamp(Math.floor(x / bw), 0, bins.length - 1);
        for (let i = 0; i < bins.length; i++) {
          if (whirls && hAt(b + dir) < bins[b] + sz * 0.2) { b += dir; continue; }
          const l = hAt(b - 1), rr = hAt(b + 1);
          if (Math.min(l, rr) < bins[b] - sz * 0.35) b += l < rr ? -1 : 1; else break;
        }
        // A full drift spills upwind to the nearest place with room.
        for (let j = 1; bins[b] > maxH * 0.92 && j < bins.length; j++) {
          if (hAt(b - dir * j) < maxH * 0.92) b -= dir * j; else if (hAt(b + dir * j) < maxH * 0.92) b += dir * j;
        }
        x = (b + 0.5 + (rng.random() - 0.5) * 1.4) * bw;
        y = bins[b] + sz * (0.05 + rng.random() * 0.2);
        heap(b, 1);
      }
      const r = { x, y, r: rng.random() * TAU,
        f: rng.sign() * (lawn ? 0.55 + rng.random() * 0.45 : 0.5 + rng.random() * 0.5), k, b };
      rest.push(r);
      for (let i = stripOf(r.x - sz); i <= stripOf(r.x + sz); i++) if (!dirty[i]) paintRest(i, r);
    }

    const stripOf = (x: number): number => clamp(Math.floor(x / STRIP), 0, strips.length - 1);

    /** Sets g to draw sprite-space (centred, sz across) at x, y, turned r, flipped by f. */
    function place(g: CanvasRenderingContext2D, x: number, y: number, r: number, f: number, sc: number) {
      const c = Math.cos(r) * s.dpr * sc, sn = Math.sin(r) * s.dpr * sc;
      g.setTransform(c * f, sn * f, -sn, c, x * s.dpr, y * s.dpr);
    }

    /** Draws one resting leaf into strip i. */
    function paintRest(i: number, r: Rest) {
      const g = strips[i];
      g.globalAlpha = restA * (r.f < 0 ? 0.8 : 1);
      place(g, r.x - i * STRIP, (lawn ? r.y : s.H - r.y) - top, r.r, r.f, 1);
      g.drawImage(sprites[r.k], -sz / 2, -sz / 2, sz, sz);
    }

    function repaint(i: number) {
      strips[i].setTransform(1, 0, 0, 1, 0, 0);
      strips[i].clearRect(0, 0, strips[i].canvas.width, strips[i].canvas.height);
      for (const r of rest) if (r.x > i * STRIP - sz && r.x < (i + 1) * STRIP + sz) paintRest(i, r);
      dirty[i] = false;
    }

    /** Takes rest[j] off the ground and back into the air. */
    function lift(j: number) {
      const [r] = rest.splice(j, 1);
      if (!lawn) heap(r.b, -1);
      for (let i = stripOf(r.x - sz); i <= stripOf(r.x + sz); i++) dirty[i] = true;
      const p = Object.assign(leaf(r.x, lawn ? r.y : s.H - r.y), { k: r.k, r: r.r, z: 0 });
      air.push(p);
      return p;
    }

    function tick(dt: number) {
      // Spawn from the top (from above, anywhere) to keep the air stocked.
      spawnT += dt * nAir * (lawn ? 1 / 7.5 : fallV / (s.H * 1.15)) * (air.length < nAir * 0.7 ? 2 : 1);
      for (; spawnT >= 1; spawnT--) {
        if (air.length >= nAir * 1.3) continue;
        const span = whirls ? s.W * 1.4 : s.W;
        air.push(leaf((whirls && dir > 0 ? s.W - span : 0) + rng.random() * span, lawn ? rng.random() * s.H : -sz));
      }

      // The front lifts what it passes: a gust shoves it on, a whirl takes it up.
      if (fOn) {
        fx += fv * dt;
        for (let j = rest.length - 1; j >= 0; j--) {
          const near = Math.abs(rest[j].x - fx) < sz * (whirls ? 2.2 : 3);
          if (!near || rng.random() >= dt * (whirls ? 1.6 : 2)) continue;
          const p = lift(j);
          if (whirls) Object.assign(p, { whirl: true, wa: rng.random() * TAU, spin: (rng.random() - 0.5) * 4 });
          else {
            Object.assign(p, { free: lawn ? 0.6 + rng.random() * 0.8 : 1.2,
              vx: gDir * fallV * (lawn ? 3 + rng.random() * 3 : 1.5 + rng.random() * 2),
              vy: lawn ? (rng.random() - 0.5) * fallV : -fallV * (2.2 + rng.random() * 3),
              spin: (rng.random() - 0.5) * 6 });
            if (lawn) Object.assign(p, { z: 0.12, zt: p.free / 0.12 });
          }
        }
        const edge = sz * (whirls ? 4 : 6);
        if (fx < -edge || fx > s.W + edge) fOn = false;
      }
      nextGust -= dt;
      if (nextGust <= 0) {
        fOn = true;
        gDir = lawn ? rng.sign() : -dir;
        fv = gDir * (whirls ? clamp(s.W / 14, 30, 110) : clamp(s.W / 4.5, 90, 420));
        fx = whirls ? (dir > 0 ? s.W - bw * 3 : bw * 3) : (gDir > 0 ? -sz * 4 : s.W + sz * 4);
        nextGust = (rest.length > cap * 0.8 ? 10 : 18) + rng.random() * 8;
      }

      const wind = dir * fallV * (whirls ? 0.9 : 0.15);
      for (let i = air.length - 1; i >= 0; i--) {
        const p = air[i];
        p.ph += p.swf * dt; p.fp += p.fr * dt;
        p.free = Math.max(0, p.free - dt);
        p.r += p.spin * dt;
        p.spin *= Math.exp(-dt * (p.free > 0 ? 0.4 : 1.2));
        if (p.whirl) {
          // Round the axis, climbing, wider the higher, then flung off sideways at its own height (zt is spare
          // off the lawn).
          p.wa += 2.2 * dt;
          p.y -= fallV * 1.6 * dt;
          const rad = sz * 0.8 + (s.H - p.y) * 0.22;
          p.x = fx + rad * Math.sin(p.wa);
          if (p.y < s.H * (0.2 + (p.zt - 6) * 0.08) || !fOn) {
            Object.assign(p, { whirl: false, free: 0.8, vx: Math.cos(p.wa) * rad * 1.5 + fv, vy: 0 });
          }
          continue;
        }
        const sway = Math.cos(p.ph), k = Math.min(1, dt * (p.free > 0 ? 0.7 : 2.2));
        let tx = wind + sway * fallV * 0.9;
        if (layout === 0 && fOn && Math.abs(p.x - fx) < sz * 10) tx += gDir * fallV * 3;
        const ty = lawn ? Math.sin(p.ph * 0.6) * fallV * 0.6 + fallV * 0.2 : fallV * (0.45 + 0.75 * sway * sway);
        p.vx += (tx - p.vx) * k;
        p.vy += (ty - p.vy) * k;
        p.x += p.vx * dt; p.y += p.vy * dt;
        if (lawn) p.z -= dt / p.zt;
        const b = Math.floor(p.x / bw);
        const landed = lawn ? p.z <= 0
          : p.free <= 0 && p.vy > 0 && b >= 0 && b < bins.length && p.y >= s.H - bins[b] - sz * 0.1;
        if (landed || p.x < -sz * 3 || p.x > s.W + sz * 3 || p.y > s.H + sz * 2 || p.y < -s.H) air.splice(i, 1);
        if (landed && (!lawn || (p.x > -sz && p.x < s.W + sz && p.y > -sz && p.y < s.H + sz && rest.length < cap))) {
          settle(p.x, p.y, p.k);
        }
      }
    }

    return {
      lay() {
        const m = Math.min(s.W, s.H);
        sz = clamp(m * 0.07, 22, 48);
        fallV = clamp(m * 0.07, 28, 58);
        bw = sz * 0.6;
        maxH = clamp(m * 0.13, 40, 120);
        nAir = Math.round(clamp(s.W * s.H / (lawn ? 45000 : 27000), lawn ? 9 : 14, lawn ? 28 : 42));
        cap = Math.round(lawn ? clamp(s.W * s.H / 2600, 60, 520) : clamp(s.W / bw * 5, 60, 520));
        top = lawn ? 0 : s.H - maxH - sz * 1.3;
        // Rest on the ground keeps its height off the bottom edge, so the drifts survive a resize.
        rest = rest.filter((r) => r.x < s.W + sz && (!lawn || r.y < s.H + sz));
        air = air.filter((p) => p.x < s.W + sz * 2);
        bins = new Float32Array(Math.ceil(s.W / bw) + 1);
        if (!lawn) for (const r of rest) { r.b = clamp(Math.floor(r.x / bw), 0, bins.length - 1); heap(r.b, 1); }
        strips = Array.from({ length: Math.ceil(s.W / STRIP) }, (_, i) =>
          offscreen(Math.ceil(Math.min(STRIP, s.W - i * STRIP) * s.dpr), Math.ceil((s.H - top) * s.dpr))[1]!);
        dirty = strips.map(() => true);
        if (!warmed) {
          warmed = true;
          // Start part-way through: a drift already down and leaves all the way through the air.
          for (let i = Math.round(cap * (lawn ? 0.3 : 0.35)); i > 0; i--) {
            settle(rng.random() * s.W, rng.random() * s.H, rng.int(nk));
          }
          for (let i = 0; i < nAir; i++) {
            air.push(Object.assign(leaf(rng.random() * s.W, rng.random() * s.H * (lawn ? 1 : 0.85)),
              { z: 0.15 + rng.random() * 0.8 }));
          }
          for (let i = 0; i < 20; i++) tick(1 / 30);
        }
        strips.forEach((_, i) => repaint(i));
      },
      step(dt) {
        tick(dt);
        // Lifting leaves dirties strips; repaint them a few times a second rather than every frame.
        if (++frame % 4 === 0) dirty.forEach((d, i) => { if (d) repaint(i); });
      },
      draw() {
        const { ctx } = s;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        strips.forEach((g, i) => ctx.drawImage(g.canvas, Math.round(i * STRIP * s.dpr), Math.round(top * s.dpr)));
        // Lawn shadows first: the higher a leaf, the further its shadow lies from it.
        for (const p of air) {
          if (!lawn || p.free > 0) continue;
          ctx.globalAlpha = (s.dark ? 0.3 : 0.14) * clamp((1 - p.z) * 3, 0, 1);
          place(ctx, p.x + p.z * sz * 2.4, p.y + p.z * sz * 3, p.r, Math.cos(p.fp), 1);
          ctx.drawImage(shades[p.k % 3], -sz / 2, -sz / 2, sz, sz);
        }
        for (const p of air) {
          let f = Math.cos(p.fp);
          f = (f < 0 ? -1 : 1) * Math.max(0.2, Math.abs(f));
          ctx.globalAlpha = alpha * (f < 0 ? 0.8 : 1) * (p.whirl ? 0.75 + 0.25 * Math.cos(p.wa) : 1)
            * (lawn && p.free <= 0 ? clamp((1 - p.z) * 3, 0, 1) : 1);
          place(ctx, p.x, p.y, p.r + 0.5 * Math.sin(p.ph), f, lawn ? 1 + p.z * 0.7 : 1);
          ctx.drawImage(sprites[p.k], -sz / 2, -sz / 2, sz, sz);
        }
      },
    };
  });
}

/** Maple's outline point at `deg` round its centre, r out. */
const polar = (deg: number, r: number): [number, number] =>
  [32 + r * Math.sin(deg * Math.PI / 180), 36 - r * Math.cos(deg * Math.PI / 180)];

/** A leaf as a sprite, stem down, its veins cut out. @param shape 0 maple, 1 beech, 2 oak */
function leafSprite(color: string, shape: number): HTMLCanvasElement {
  const [c, g] = offscreen(64) as [HTMLCanvasElement, CanvasRenderingContext2D];
  g.fillStyle = color;
  g.strokeStyle = color;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  // A first lineTo on an empty path starts it, as moveTo would.
  g.beginPath();
  let veins = [[32, 52, 32, 10]];
  if (shape === 0) {
    // Five pointed lobes round a centre, notched between.
    const pts = [[0, 28], [22, 12], [44, 25], [72, 11], [100, 21], [130, 8], [180, 5], [230, 8], [260, 21], [288, 11],
      [316, 25], [338, 12]];
    for (const [a, r] of pts) g.lineTo(...polar(a, r));
    veins = [0, 44, 100, 260, 316].map((a) => [32, 36, ...polar(a, 20)]);
  } else if (shape === 1) {
    g.moveTo(32, 50);
    g.bezierCurveTo(56, 42, 50, 14, 32, 5);
    g.bezierCurveTo(14, 14, 8, 42, 32, 50);
    const ribs = [42, 34, 26, 18].flatMap((y, i) => [[32, y, 44 - i * 2, y - 7], [32, y, 20 + i * 2, y - 7]]);
    veins = [[32, 50, 32, 9], ...ribs];
  } else {
    // Rounded lobes along a long blade.
    const N = 28;
    const half = (t: number) =>
      13 * Math.pow(Math.sin(Math.PI * t), 0.7) * (0.68 + 0.32 * Math.cos(TAU * 3.5 * t + 0.3));
    for (let i = 0; i <= N; i++) g.lineTo(32 + half(i / N), 52 - i / N * 46);
    for (let i = N; i >= 0; i--) g.lineTo(32 - half(i / N), 52 - i / N * 46);
  }
  g.closePath();
  g.fill();
  g.lineWidth = 2.5;
  g.beginPath(); g.moveTo(32, shape === 0 ? 38 : 49); g.lineTo(32, 60); g.stroke();
  g.globalCompositeOperation = 'destination-out';
  g.globalAlpha = 0.55;
  g.lineWidth = 1.6;
  g.beginPath();
  for (const [x0, y0, x1, y1] of veins) { g.moveTo(x0, y0); g.lineTo(x1, y1); }
  g.stroke();
  return c;
}
