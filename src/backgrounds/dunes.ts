// Dunes: sharp-brinked dunes with shaded slip faces and sand streaming downwind. Layouts: an erg of
// panning ridges seen from the side; crescent barchans from above; one great dune close up.

import { stage, TAU, clamp, byArea, smoothstep } from './stage.js';
import { rgbOf, hash01, radial } from './paint.js';

const MAX_GRAINS = 800;

export function start(host: HTMLElement, opts: import('./stage.js').StageOptions): () => void {
  return stage(host, opts, (s) => {
    // Polylines that start off-screen start with lineTo: on an empty path it begins one, adding a
    // zero-length first segment that a round cap would show on screen.
    const { rng, layout, ctx } = s;
    const C = s.colors.length, rgb = s.colors.map(rgbOf), dir = rng.random() < 0.5 ? 1 : -1, salt = rng.int(1000);
    /** Cloud shadows sweeping over the sand. */
    const clouds = Array.from({ length: 3 }, () => ({ x: rng.random() * s.W, y: rng.random() * s.H, r: 0 }));
    let m = 1, warmed = false, acc = 0;
    let ridges: ReturnType<typeof ridge>[] = [], barchans: ReturnType<typeof barchan>[] = [];
    const shade = s.dark ? 'rgba(0,0,0,.32)' : 'rgba(0,0,0,.1)';
    /** The wind's strength now, 0.35..1.4: gusts that build and die every few seconds. */
    const gust = () => 0.35 + 1.05 * Math.pow(0.5 + (Math.sin(s.t * 0.9 + salt) + 0.6 * Math.sin(s.t * 2.3 + salt * 2) + 0.4 * Math.sin(s.t * 0.31)) / 4, 1.5);
    /** A sand snake skimming the ground downwind: head X in the wind frame, lane d, length L. */
    const streamer = (X: number, lane: number) => ({ X, d: rng.random(), L: m * (0.12 + 0.2 * rng.random()),
      v: m * (0.25 + 0.2 * rng.random()), ph: rng.random() * TAU, lane, age: 0, life: 1.6 + rng.random() * 1.8 });
    let streamers: ReturnType<typeof streamer>[] = [], sacc = 0;
    /** A grainflow sliding down the great dune's slip face: where across it it runs, and how long. */
    const flow = () => ({ a: 0.3 + 0.7 * rng.random(), age: 0, life: 1.4 + rng.random() });
    let flows: ReturnType<typeof flow>[] = [];
    const sa = s.dark ? 0.3 : 0.14;
    const shadow = radial(128, [[0, `rgba(0,0,0,${sa})`], [0.6, `rgba(0,0,0,${sa * 0.6})`], [1, 'rgba(0,0,0,0)']]);
    /** Colour c's sand, lifted `u` toward white in the dark. */
    const sand = (c: number, u: number) => s.dark ? tint(rgb[c], u) : s.colors[c];

    // ---- Side view (layout 0) ----

    /** Crest k of ridge r, in wind-frame x (wind toward +x): [x, y].
     * @param i the ridge's index */
    function crest(r: Ridge, k: number, i: number) {
      return [k * r.L + (hash01(k * 31 + i * 7 + salt) - 0.5) * 0.4 * r.L, r.base - r.h * (0.55 + 0.55 * hash01(k * 17 + i * 3 + salt))];
    }

    /** The ridge's height at wind-frame x: a steep slip face from each brink, a long slope up to the next. */
    function profile(r: Ridge, i: number, wx: number) {
      let k = Math.floor(wx / r.L);
      let a = crest(r, k, i), b = crest(r, k + 1, i);
      if (wx < a[0]) { k--; b = a; a = crest(r, k, i); } else if (wx >= b[0]) { k++; a = b; b = crest(r, k + 1, i); }
      const xt = a[0] + (b[0] - a[0]) * 0.26, yt = r.base + r.h * 0.12 * hash01(k * 5 + i + salt);
      if (wx < xt) return a[1] + (yt - a[1]) * Math.sin((wx - a[0]) / (xt - a[0]) * Math.PI / 2);
      const v = (wx - xt) / (b[0] - xt);
      return yt + (b[1] - yt) * smoothstep(v);
    }

    /** Screen x of a wind-frame x on ridge r. */
    const sx = (r: Ridge, wx: number) => dir * wx - r.pan * s.t;
    /** Wind-frame x of a screen x on ridge r. */
    const wxOf = (r: Ridge, x: number) => dir * (x + r.pan * s.t);

    /** Ridge i of n, nearer as i grows: its baseline, height, wavelength, pan speed and fill down to
     * the next one's. */
    function ridge(i: number, n: number) {
      const horizon = s.H * 0.2, baseOf = (k: number) => horizon + (s.H * 0.98 - horizon) * Math.pow((k + 0.7) / n, 1.15);
      const u = n > 1 ? i / (n - 1) : 1, base = baseOf(i), h = m * (0.05 + 0.13 * u), c = i % C;
      const depth = ((i + 1 < n ? baseOf(i + 1) : s.H + 60) - base) * 1.4 + h * 1.2;
      const grad = ctx.createLinearGradient(0, base - h * 1.2, 0, base + depth), a = (s.dark ? 0.22 : 0.26) + 0.12 * u;
      grad.addColorStop(0, rgba(rgb[c], a));
      grad.addColorStop(0.4, rgba(rgb[c], a * 0.75));
      grad.addColorStop(1, rgba(rgb[c], 0));
      return { base, h, L: m * (0.38 + 0.7 * u), pan: dir * (6 + 46 * u), u, c, grad, depth, acc: 0 };
    }
    type Ridge = ReturnType<typeof ridge>;

    function drawRidge(r: Ridge, i: number) {
      const step = 6;
      const line = () => {
        ctx.beginPath();
        for (let x = -step; x <= s.W + step; x += step) {
          const y = profile(r, i, wxOf(r, x));
          ctx.lineTo(x, y);
        }
      };
      line();
      ctx.lineTo(s.W + step, r.base + r.depth); ctx.lineTo(-step, r.base + r.depth); ctx.closePath();
      ctx.globalAlpha = 1; ctx.fillStyle = r.grad; ctx.fill();
      // Slip faces in shadow: from each brink down its face, back under it to the brink.
      ctx.beginPath();
      const w0 = Math.min(wxOf(r, -r.L), wxOf(r, s.W + r.L)), w1 = Math.max(wxOf(r, -r.L), wxOf(r, s.W + r.L));
      for (let k = Math.floor(w0 / r.L) - 1; k <= Math.ceil(w1 / r.L) + 1; k++) {
        const a = crest(r, k, i), b = crest(r, k + 1, i);
        const xt = a[0] + (b[0] - a[0]) * 0.26;
        ctx.moveTo(sx(r, a[0]), a[1]);
        for (let q = 1; q <= 8; q++) { const wx = a[0] + (xt - a[0]) * q / 8; ctx.lineTo(sx(r, wx), profile(r, i, wx)); }
        const yt = profile(r, i, xt);
        ctx.quadraticCurveTo(sx(r, a[0] + (xt - a[0]) * 0.5), yt + (yt - a[1]) * 0.5, sx(r, a[0] - (xt - a[0]) * 0.15), a[1] + (yt - a[1]) * 0.9);
        ctx.closePath();
      }
      ctx.fillStyle = shade; ctx.fill();
      line();
      ctx.globalAlpha = s.dark ? 0.5 : 0.55; ctx.strokeStyle = s.colors[r.c]; ctx.lineWidth = 1 + r.u * 1.2;
      ctx.stroke();
    }

    // ---- Barchans from above (layout 1) ----

    /** @param edge enter from the upwind edge */
    function barchan(edge: boolean) {
      const R = m * (0.04 + 0.05 * rng.random());
      return { x: edge ? (dir > 0 ? -R * 1.3 : s.W + R * 1.3) : rng.random() * s.W, y: rng.random() * s.H, R, c: rng.int(C) };
    }

    /** One crescent: the windward back, the shaded slip face inside the horns, the brink. */
    function drawBarchan(b: ReturnType<typeof barchan>) {
      const R = b.R;
      ctx.save();
      ctx.translate(b.x, b.y); ctx.scale(dir * R, R);
      ctx.beginPath();
      ctx.moveTo(1.5, -0.8);
      ctx.bezierCurveTo(0.6, -1.05, -0.9, -1, -1, 0);
      ctx.bezierCurveTo(-0.9, 1, 0.6, 1.05, 1.5, 0.8);
      ctx.bezierCurveTo(0.8, 0.6, 0.35, 0.45, 0.3, 0);
      ctx.bezierCurveTo(0.35, -0.45, 0.8, -0.6, 1.5, -0.8);
      // The windward back, lit toward its brink.
      const lit = ctx.createLinearGradient(-1, 0, 0.3, 0);
      lit.addColorStop(0, rgba(rgb[b.c], s.dark ? 0.2 : 0.24));
      lit.addColorStop(1, rgba(rgb[b.c], s.dark ? 0.42 : 0.46));
      ctx.fillStyle = lit; ctx.fill();
      ctx.globalAlpha = s.dark ? 0.4 : 0.45; ctx.lineWidth = 1 / R; ctx.strokeStyle = s.colors[b.c]; ctx.stroke();
      ctx.globalAlpha = 1;
      const brink = () => {
        ctx.beginPath();
        ctx.moveTo(0.95, -0.68);
        ctx.bezierCurveTo(0.2, -0.55, -0.1, -0.3, -0.1, 0);
        ctx.bezierCurveTo(-0.1, 0.3, 0.2, 0.55, 0.95, 0.68);
      };
      brink();
      ctx.bezierCurveTo(0.6, 0.5, 0.33, 0.35, 0.3, 0);
      ctx.bezierCurveTo(0.33, -0.35, 0.6, -0.5, 0.95, -0.68);
      ctx.fillStyle = shade; ctx.fill();
      brink();
      ctx.globalAlpha = s.dark ? 0.65 : 0.7; ctx.lineWidth = 1.6 / R; ctx.stroke();
      ctx.restore();
    }

    // ---- Wind ripples (the floor of layout 1) ----

    /** Ripple crests `lam` apart migrating downwind; one in three runs only part way, as ripples fork. */
    function drawRipples(lam: number, alpha: number) {
      const step = 10;
      const n = Math.ceil(s.W / lam) + 3, run = s.t * 14 * dir, laps = Math.floor(run / lam), drift = run - laps * lam;
      ctx.lineWidth = 1;
      for (let j = -2; j < n; j++) {
        const g = j - laps;   // the ripple's own index, so its wobble stays its own
        const ph = hash01(g * 13 + salt) * TAU, ph2 = hash01(g * 29 + salt) * TAU;
        const x0 = j * lam + drift;
        let y0 = -step, y1 = s.H + step;
        if (hash01(g * 41 + salt) < 0.35) {
          y0 = s.H * (hash01(g * 43 + salt) * 1.2 - 0.3);
          y1 = y0 + s.H * (0.25 + 0.45 * hash01(g * 47 + salt));
        }
        ctx.beginPath();
        for (let y = y0; y <= y1; y += step) {
          const x = x0 + lam * 0.3 * Math.sin(y / (lam * 4.3) + ph) + lam * 0.14 * Math.sin(y / (lam * 1.7) + ph2);
          if (y === y0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.globalAlpha = alpha; ctx.strokeStyle = s.colors[(((Math.floor(g / 6)) % C) + C) % C];
        ctx.stroke();
      }
    }

    // ---- One great dune (layout 2), laid out with the wind toward +x and mirrored by dir ----

    let x0 = 0, foot = 0, cx = 0, cy = 0, slip = 0;
    /** Screen x of a wind-frame x. */
    const mx = (X: number) => dir > 0 ? X : s.W - X;
    /** A windward surface from (a, bot) to its brink (c, top): steep low down, rounding over. */
    const rise = (X: number, a: number, c: number, top: number, bot: number) => {
      const v = clamp((X - a) / (c - a), 0, 1); return bot + (top - bot) * (1 - Math.pow(1 - v, 1.7));
    };
    const face = (X: number) => rise(X, x0, cx, cy, foot);

    function layGreat() {
      x0 = -0.05 * s.W; foot = s.H * 0.95;
      cx = s.W * 0.6; cy = clamp(s.H * 0.3, s.H * 0.18, s.H - m * 0.5);
      slip = Math.min(s.W * 0.34, (s.H - cy) * 0.6);
    }

    /** A dune's outline, windward face then slip face, closed below the bottom edge. */
    function outline(f: (X: number) => number, a: number, c: number, y: number, sl: number) {
      ctx.beginPath();
      ctx.moveTo(mx(a), s.H + 10);
      for (let X = a; X < c; X += 8) ctx.lineTo(mx(X), f(X));
      ctx.lineTo(mx(c), y);
      ctx.lineTo(mx(c + sl), s.H + 10);
      ctx.closePath();
    }

    function drawGreat() {
      // A paler dune behind, its brink up and to the upwind side.
      const fx0 = -0.3 * s.W, fcx = s.W * 0.24, fcy = cy + (s.H - cy) * 0.22, ffoot = s.H * 1.1;
      outline((X) => rise(X, fx0, fcx, fcy, ffoot), fx0, fcx, fcy, s.W * 0.4);
      ctx.globalAlpha = s.dark ? 0.16 : 0.2; ctx.fillStyle = s.colors[1 % C]; ctx.fill();
      ctx.globalAlpha = s.dark ? 0.35 : 0.4; ctx.strokeStyle = s.colors[1 % C]; ctx.lineWidth = 1.2; ctx.stroke();
      // The great dune, its slip face in shadow.
      outline(face, x0, cx, cy, slip);
      ctx.globalAlpha = s.dark ? 0.28 : 0.3; ctx.fillStyle = s.colors[0]; ctx.fill();
      ctx.save();
      ctx.clip();
      ctx.beginPath();
      ctx.moveTo(mx(cx), cy); ctx.lineTo(mx(cx + slip), s.H + 10); ctx.lineTo(mx(cx - slip * 0.15), s.H + 10); ctx.closePath();
      ctx.globalAlpha = 1; ctx.fillStyle = shade; ctx.fill();
      // Ripples climbing the windward face toward the brink, each fading in low and out at the top.
      const K = clamp(Math.round((foot - cy) / (m * 0.028)), 8, 26);
      ctx.strokeStyle = s.colors[0]; ctx.lineWidth = 1.3;
      for (let j = 0; j < K; j++) {
        const d = (j / K + s.t * 0.08) % 1, depth = Math.pow(1 - d, 1.6);
        ctx.beginPath();
        for (let X = x0; X <= cx; X += 10) {
          // Parallel to the brink, lower by the ripple's depth down the face.
          const y = face(X) + depth * (foot - cy) * 1.15 + m * 0.006 * Math.sin(X / (m * 0.06) + j * 1.7);
          ctx.lineTo(mx(X), y);
        }
        ctx.globalAlpha = (s.dark ? 0.32 : 0.36) * Math.sin(Math.PI * d);
        ctx.stroke();
      }
      ctx.restore();
      // The brink.
      ctx.beginPath();
      for (let X = x0; X < cx; X += 8) ctx.lineTo(mx(X), face(X));
      ctx.lineTo(mx(cx), cy); ctx.lineTo(mx(cx + slip), s.H + 10);
      ctx.globalAlpha = s.dark ? 0.6 : 0.62; ctx.strokeStyle = s.colors[0]; ctx.lineWidth = 2; ctx.stroke();
    }

    // ---- Blowing sand ----

    // The side view keeps grains in its wind frame, where the wind is always +x.
    const grain = (x: number, y: number, layer: number, speed: number) => ({ x, y, vx: (layout === 0 ? 1 : dir) * speed * (0.6 + rng.random() * 0.8),
      vy: (rng.random() - 0.65) * speed * 0.18, life: 1.2 + rng.random() * 2, age: 0, layer });
    let grains: ReturnType<typeof grain>[] = [];
    function spawn(x: number, y: number, layer: number, speed: number) {
      if (grains.length < MAX_GRAINS) grains.push(grain(x, y, layer, speed));
    }

    function blow(dt: number) {
      if (layout === 0) {
        // Plumes off the brinks of the nearer ridges, in each ridge's own (wind-frame) x.
        ridges.forEach((r, i) => {
          if (r.u < 0.3) return;
          const vis = Math.ceil((s.W + r.L) / r.L);
          r.acc += dt * vis * (10 + 34 * r.u) * gust();
          const w0 = Math.min(wxOf(r, 0), wxOf(r, s.W));
          while (r.acc >= 1) {
            r.acc--;
            const a = crest(r, Math.floor(w0 / r.L) + rng.int(vis + 1), i);
            spawn(a[0], a[1] - 1, i, m * 0.11 * (0.5 + r.u) * gust());
          }
        });
      } else if (layout === 1) {
        acc += dt * barchans.length * 10 * gust();
        while (acc >= 1) {
          acc--;
          const b = barchans[rng.int(barchans.length)];
          const side = rng.sign(), onHorn = rng.random() < 0.6;
          spawn(b.x + dir * b.R * (onHorn ? 1.45 : -0.1), b.y + side * b.R * (onHorn ? 0.8 : rng.random() * 0.5), 0, m * 0.2 * gust());
        }
      } else {
        // Off the top of the windward face, thickest at the brink.
        acc += dt * 200 * gust();
        while (acc >= 1) {
          acc--;
          const X = cx - (cx - x0) * 0.3 * Math.pow(rng.random(), 2);
          spawn(mx(X), face(X) - 1, 0, m * 0.2 * gust());
        }
      }
      // Sand snakes, more of them in a gust.
      sacc += dt * 5 * gust();
      while (sacc >= 1) {
        sacc--;
        const near = ridges.filter((r) => r.u >= 0.5);
        const lane = layout === 0 && near.length ? ridges.indexOf(near[rng.int(near.length)]) : 0;
        let X = rng.random();
        if (layout === 0) { const r = ridges[lane], w0 = Math.min(wxOf(r, 0), wxOf(r, s.W)); X = w0 - m * 0.3 + X * (s.W + m * 0.3); }
        else if (layout === 1) X *= s.W;
        else X = x0 + X * (cx - x0) * 0.8;
        streamers.push(streamer(X, lane));
      }
      for (const q of streamers) { q.age += dt; q.X += q.v * gust() * dt; }
      for (const c of clouds) {
        c.x += dir * m * 0.07 * dt;
        if (dir > 0 ? c.x - c.r > s.W : c.x + c.r < 0) { c.x = dir > 0 ? -c.r : s.W + c.r; c.y = rng.random() * s.H; }
      }
      if (layout === 2 && rng.random() < dt * 1.6) flows.push(flow());
      for (const f of flows) f.age += dt;
      flows = flows.filter((f) => f.age < f.life);
      streamers = streamers.filter((q) => q.age < q.life);
      for (const p of grains) {
        p.age += dt;
        p.x += p.vx * dt; p.y += p.vy * dt;
        p.vy += (layout === 1 ? 0 : m * 0.012) * dt;
      }
      grains = grains.filter((p) => p.age < p.life);
    }

    /** The grains of one layer as short streaks, fading in and out. */
    function drawGrains(layer: number, color: string) {
      ctx.strokeStyle = color; ctx.lineCap = 'round';
      const r = layout === 0 ? ridges[layer] : null;
      for (let band = 0; band < 3; band++) {
        ctx.beginPath();
        for (const p of grains) {
          if (p.layer !== layer) continue;
          const f = Math.sin(Math.PI * p.age / p.life);
          if (Math.min(2, Math.floor(f * 3)) !== band) continue;
          const x = r ? sx(r, p.x) : p.x, vx = r ? dir * p.vx : p.vx;
          ctx.moveTo(x, p.y); ctx.lineTo(x - vx * 0.14, p.y - p.vy * 0.14);
        }
        ctx.globalAlpha = (s.dark ? 0.2 : 0.24) * (band + 1);
        ctx.lineWidth = layout === 0 ? 1 + (r ? r.u : 0) : 1.3;
        ctx.stroke();
      }
    }

    /** The sand snakes of one lane as wavy threads, faint at the tail. */
    function drawStreamers(lane: number, color: string) {
      const N = 14;
      ctx.strokeStyle = color; ctx.lineWidth = layout === 1 ? 1.6 : 2; ctx.lineCap = 'round';
      for (const q of streamers) {
        if (q.lane !== lane) continue;
        const f = Math.sin(Math.PI * q.age / q.life);
        let prev = null;
        for (let k = 0; k <= N; k++) {
          const X = q.X - q.L * (1 - k / N), w = m * 0.008 * Math.sin(X / (m * 0.05) - s.t * 6 + q.ph);
          let p: number[];
          if (layout === 0) { const r = ridges[lane]; p = [sx(r, X), profile(r, lane, X) - 3 - q.d * r.h * 0.25 + w]; }
          else if (layout === 1) p = [mx(X), q.d * s.H + w];
          else { if (X < x0 || X > cx) { prev = null; continue; } p = [mx(X), face(X) + (0.08 + q.d * 0.8) * (foot - cy) + w]; }
          if (prev) {
            ctx.globalAlpha = f * (k / N) * (s.dark ? 0.6 : 0.65);
            ctx.beginPath(); ctx.moveTo(prev[0], prev[1]); ctx.lineTo(p[0], p[1]); ctx.stroke();
          }
          prev = p;
        }
      }
    }

    function drawClouds() {
      for (const c of clouds) { ctx.globalAlpha = 1; ctx.drawImage(shadow, c.x - c.r, c.y - c.r * 0.6, c.r * 2, c.r * 1.2); }
    }

    /** Tongues of sand running down the slip face from the brink, speeding up as they go. */
    function drawFlows() {
      ctx.strokeStyle = sand(0, 0.5); ctx.lineWidth = 2; ctx.lineCap = 'round';
      for (const f of flows) {
        const v = f.age / f.life, head = v * v, tail = Math.max(0, head - 0.25);
        const bx = cx + slip * (f.a * 1.15 - 0.15);
        ctx.globalAlpha = (s.dark ? 0.5 : 0.55) * Math.sin(Math.PI * v);
        ctx.beginPath();
        ctx.moveTo(mx(cx + (bx - cx) * tail), cy + (s.H + 10 - cy) * tail);
        ctx.lineTo(mx(cx + (bx - cx) * head), cy + (s.H + 10 - cy) * head);
        ctx.stroke();
      }
    }

    return {
      lay() {
        m = Math.min(s.W, s.H);
        for (const c of clouds) c.r = m * (0.35 + 0.25 * rng.random());
        if (layout === 0) {
          const n = clamp(Math.round(s.H / 120), 4, 7);
          ridges = Array.from({ length: n }, (_, i) => ridge(i, n));
        }
        if (layout === 2) layGreat();
        if (layout === 1) {
          const n = byArea(s, 70000, 6, 20);
          while (barchans.length < n) barchans.push(barchan(false));
          barchans.length = n;
          for (const b of barchans) { b.x = Math.min(b.x, s.W); b.y = Math.min(b.y, s.H); }
        }
        if (!warmed) {
          // Run the wind a while, so plumes are already streaming on the first frame.
          warmed = true;
          for (let k = 0; k < 90; k++) blow(1 / 30);
        }
      },
      step(dt) {
        if (layout === 1) {
          for (const b of barchans) {
            // A small barchan outruns a big one, as real ones do.
            b.x += dir * m * 0.06 * (m * 0.06 / b.R) * dt;
            if ((dir > 0 && b.x > s.W + b.R * 1.3) || (dir < 0 && b.x < -b.R * 1.3)) Object.assign(b, barchan(true));
          }
        }
        blow(dt);
      },
      draw() {
        if (layout === 0) {
          ridges.forEach((r, i) => {
            drawRidge(r, i);
            if (i === ridges.length - 2) drawClouds();
            const c = sand(r.c, 0.5);
            drawStreamers(i, c); drawGrains(i, c);
          });
        } else if (layout === 1) {
          drawRipples(clamp(m * 0.035, 12, 28), s.dark ? 0.12 : 0.15);
          drawStreamers(0, sand(0, 0.4));
          for (const b of barchans) drawBarchan(b);
          drawClouds();
          drawGrains(0, sand(0, 0.5));
        } else {
          drawGreat();
          drawClouds();
          drawFlows();
          drawStreamers(0, sand(0, 0.6));
          drawGrains(0, sand(0, 0.6));
        }
        ctx.globalAlpha = 1;
      },
    };
  });
}

/** The colour taken `u` of the way to white. */
function tint(c: number[], u: number): string { return `rgb(${c.map((v) => Math.round(v + (255 - v) * u)).join(',')})`; }

function rgba(c: number[], a: number): string { return `rgba(${c[0]},${c[1]},${c[2]},${a.toFixed(3)})`; }
