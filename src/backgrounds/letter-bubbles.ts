// Letter bubbles: soap bubbles with a letter inside drift up, wobble, and pop.
// Each bubble owns one small sprite canvas, repainted only when it respawns.
import { frameLoop, hostCanvas, hostSize } from './frame-loop.js';

const DARK = ['#ff7aa2', '#ffb35c', '#ffe46b', '#6ee7b7', '#67c8ff', '#ff8f70'];
const LIGHT = ['#d63f73', '#d8701a', '#b08a00', '#169a68', '#1a82c8', '#c2410c'];
const LETTERS = 'AAABCDEEEEFGHIIIJKLMNNOOOPQRRSSSTTTUUVWXYZ';

export function start(host: HTMLElement, opts: {dark:boolean, reducedMotion:boolean}): () => void {
  const dark = opts.dark !== false;
  const pal = dark ? DARK : LIGHT;
  const reduced = !!opts.reducedMotion;
  const layer = hostCanvas(host);
  if (!layer) return () => {};
  const { cv, ctx } = layer;
  const parts: Bubble[] = [];
  type Bubble = ReturnType<typeof spawn>;
  let W = 0, H = 0, dpr = 1, n = 0, t = 0;
  const rnd = (a: number, b: number): number => a + Math.random() * (b - a);

  function paint(p: Bubble): void {
    const R = p.r * dpr, size = Math.ceil(R * 2 + 6 * dpr), m = size / 2;
    const s = p.spr, c = s.getContext('2d'), col = pal[p.ci];
    p.half = m / dpr;
    if (!c) return;
    if (s.width !== size) s.width = s.height = size; else c.clearRect(0, 0, size, size);
    // Soap film: clear in the middle, tinted towards the rim.
    const g = c.createRadialGradient(m, m, R * 0.35, m, m, R);
    g.addColorStop(0, col + '00');
    g.addColorStop(1, col + (dark ? '38' : '30'));
    c.fillStyle = g;
    c.beginPath(); c.arc(m, m, R, 0, 7); c.fill();
    c.lineWidth = 1.4 * dpr;
    c.strokeStyle = col + (dark ? 'b0' : '99');
    c.stroke();
    // Iridescence: a second hue swept along the lower-right rim.
    c.strokeStyle = pal[(p.ci + 2) % pal.length] + (dark ? '90' : '80');
    c.lineWidth = 2 * dpr; c.lineCap = 'round';
    c.beginPath(); c.arc(m, m, R - 1.6 * dpr, 0.1, 1.5); c.stroke();
    // Highlight glint hugging the upper-left rim.
    c.strokeStyle = dark ? 'rgba(255,255,255,.5)' : 'rgba(255,255,255,.95)';
    c.lineWidth = 1.6 * dpr;
    c.beginPath(); c.arc(m, m, R * 0.8, 3.7, 4.25); c.stroke();
    c.fillStyle = col + (dark ? 'cc' : 'bb');
    c.font = `700 ${Math.round(R * 1.05)}px 'Space Grotesk',system-ui,sans-serif`;
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(p.ch, m, m + R * 0.06);
  }

  /** A bubble, or p made over as a new one; depth d makes small bubbles far, slow and faint.
   * @param seed true on (re)size: place anywhere, already visible */
  function spawn(seed: boolean, p = { spr: document.createElement('canvas'), half: 0 }) {
    const d = Math.random(), r = 11 + d * 22;
    const x0 = rnd(0, W), wa = rnd(6, 18), wf = rnd(0.5, 1.2), ph = rnd(0, 6.3);
    const y = seed ? rnd(0, H + r) : H + r + rnd(0, 60);
    const b = Object.assign(p, { r, vy: 10 + d * 22, depth: 0.45 + d * 0.55, x0, wa, wf, ph, y, y0: seed ? y + 200 : y,
      popY: Math.min(rnd(-r * 2, H * 0.55), y - 60), pop: 0, ch: LETTERS[(Math.random() * LETTERS.length) | 0],
      ci: (Math.random() * pal.length) | 0 });
    paint(b);
    return b;
  }

  function resize(): void {
    const [w, h] = hostSize(host);
    const d = Math.min(3, devicePixelRatio || 1);
    if (w === W && h === H && d === dpr && n) return;
    const sx = w / W, sy = h / H, repaint = d !== dpr, was = n;
    W = w; H = h; dpr = d;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    n = Math.max(12, Math.min(46, Math.round(W * H / 32000)));
    // The field carries on across a resize, stretched to the new box; only bubbles it gains are new.
    for (const p of parts.slice(0, Math.min(was, n))) {
      const dy = p.y * (sy - 1);
      p.x0 *= sx; p.y += dy; p.y0 += dy; p.popY *= sy;
      if (repaint) paint(p);
    }
    for (let i = was; i < n; i++) parts[i] = spawn(true, parts[i]);
    draw();
  }

  function draw(): void {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cv.width, cv.height);
    const base = dark ? 0.7 : 0.75;
    for (let i = 0; i < n; i++) {
      const p = parts[i];
      const x = p.x0 + Math.sin(t * p.wf + p.ph) * p.wa;
      const a = Math.min(1, (p.y0 - p.y) / 120) * p.depth * base * (p.pop > 0 ? 1 - p.pop : 1);
      if (a <= 0.01) continue;
      const h = p.half * (p.pop > 0 ? 1 + p.pop * 0.35 : 1);
      ctx.globalAlpha = a;
      ctx.drawImage(p.spr, (x - h) * dpr, (p.y - h) * dpr, 2 * h * dpr, 2 * h * dpr);
    }
    ctx.globalAlpha = 1;
  }

  if (!reduced) t = rnd(0, 20);
  resize();   // which paints the first frame
  const stop = frameLoop(host, resize, (dt) => {
    t += dt;
    for (let i = 0; i < n; i++) {
      const p = parts[i];
      p.y -= p.vy * dt;
      if (p.pop > 0 || p.y < p.popY) {
        p.pop += dt / 0.5;
        if (p.pop >= 1) spawn(false, p);
      }
    }
    draw();
  }, reduced);
  return () => { stop(); cv.remove(); };
}
