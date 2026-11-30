// Heart monitor: heartbeat, pulse and breathing traces fading behind a moving pen. Layouts: a
// bedside monitor with readouts; a paper rhythm strip feeding left; a ward's wall of small monitors.

import { stage, TAU, clamp } from './stage.js';
import { roundRect, rgbOf, nearestHue, disc } from './paint.js';

const BANDS = 6;   // alpha steps along a trace's tail, each one stroked path
const READOUTS = [['HR', 'bpm'], ['SpO2', '%'], ['RESP', 'rpm']];   // the bedside's label and unit, by wave

export function start(host: HTMLElement, opts: import('./stage.js').StageOptions): () => void {
  return stage(host, opts, (s) => {
    const { rng, layout, ctx } = s;
    const rgb = s.colors.map(rgbOf);
    // Monitor colours where the look has them: green beat, cyan pulse, amber breath, each its own.
    const iEcg = nearestHue(rgb, 130), iPleth = nearestHue(rgb, 195, [iEcg]);
    const waveColors = [iEcg, iPleth, nearestHue(rgb, 50, [iEcg, iPleth])].map(i => s.colors[i]);
    type Patient = ReturnType<typeof patient>;
    type Trace = ReturnType<typeof trace>;
    const patients: Patient[] = [];
    let traces: Trace[] = [];
    let m = 1, colW = 2, speed = 100, scroll = 0, pen = 0, sq = 8, acc = 0;
    // Readout panels (bedside) or monitor frames (ward), as x, y, w, h.
    let boxes: number[][] = [];

    /** A patient, heart rate about bpm: beat and breath are phases 0..1, shown the rate on the readout
     * (updated every few seconds), kick the heart symbol's swell after each beat. */
    function patient(bpm: number) {
      return { bpm, base: bpm, beat: rng.random(), breath: rng.random(), rr: 12 + rng.int(7), spo2: 96 + rng.int(4),
        shown: bpm, last: 0, kick: 0, drift: rng.random() * TAU };
    }

    /** A trace over a box: wave 0 heartbeat, 1 pulse, 2 breathing; lead varies the heartbeat's shape; buf
     * holds one sample per column (-1..1, up positive); head is the column the pen writes next. */
    function trace(p: Patient, wave: number, color: string, x: number, y: number, w: number, h: number) {
      const n = Math.max(8, Math.floor(w / colW));
      return { p, wave, lead: rng.int(3), color, x, y, h, n, buf: new Float32Array(n), head: 0 };
    }

    /** The wave's height now, -1..1. */
    function sample(t: Trace): number {
      const { p } = t;
      if (t.wave === 2) return Math.sin(p.breath * TAU) * 0.8;
      if (t.wave === 1) {
        // Pulse: a quick rise a little after the beat, a slow fall with a small notch.
        const f = (p.beat + 0.6) % 1;
        return (gauss(f, 0.2, 0.08) + 0.38 * gauss(f, 0.46, 0.09)) * 1.5 - 0.75;
      }
      const f = p.beat;
      // Heartbeat: P wave, the sharp QRS spike, then the T wave; leads differ in size and sign.
      const sgn = t.lead === 1 ? -0.7 : 1, tw = t.lead === 2 ? 0.45 : 0.28;
      return 0.12 * gauss(f, 0.16, 0.022) - 0.1 * gauss(f, 0.345, 0.007) + sgn * 0.95 * gauss(f, 0.37, 0.009)
        - 0.22 * gauss(f, 0.393, 0.009) + tw * gauss(f, 0.6, 0.04) - 0.2;
    }

    /** Steps the patients one column and samples every trace there, at the pen's pace. */
    function column(): void {
      const dt = colW / speed;
      for (const p of patients) {
        p.drift += dt * 0.05;
        p.bpm = p.base + 4 * Math.sin(p.drift) + 2 * Math.sin(p.drift * 2.7);
        const before = p.beat;
        p.beat = (p.beat + dt * p.bpm / 60) % 1;
        if (before < 0.37 && p.beat >= 0.37) p.kick = 1;
        p.kick = Math.max(0, p.kick - dt * 2.2);
        p.breath = (p.breath + dt * p.rr / 60) % 1;
        p.last += dt;
        if (p.last <= 3) continue;
        p.last = 0;
        p.shown = Math.round(p.bpm);
        if (rng.random() < 0.15) p.spo2 = clamp(p.spo2 + rng.sign(), 95, 100);
      }
      for (const t of traces) { t.buf[t.head] = sample(t); t.head = (t.head + 1) % t.n; }
    }

    /** Lays the screen out; a new size means new columns, so the history is run in again to fill them. */
    function lay(): void {
      m = Math.min(s.W, s.H);
      colW = clamp(m / 400, 1.5, 3);
      speed = clamp(s.W / 7, 60, 200);
      const pad = clamp(m * 0.04, 12, 40);
      traces = []; boxes = [];
      if (layout === 0) {
        if (!patients.length) patients.push(patient(62 + rng.int(22)));
        const side = s.W > 640;
        const nw = side ? clamp(s.W * 0.17, 110, 230) : 0;
        const tw = s.W - pad * 2 - nw - (side ? pad : 0);
        const rowH = (s.H - pad * 2) / 3;
        for (let i = 0; i < 3; i++) {
          traces.push(trace(patients[0], i, waveColors[i], pad, pad + rowH * i + rowH * 0.12, tw, rowH * 0.76));
          boxes.push(side ? [s.W - pad - nw, pad + rowH * i, nw, rowH] : [pad, pad + rowH * i, tw, rowH]);
        }
      } else if (layout === 1) {
        const rows = clamp(Math.round((s.H - pad) / clamp(m * 0.3, 110, 220)), 3, 6);
        if (!patients.length) patients.push(patient(58 + rng.int(30)));
        pen = s.W * 0.82;
        sq = clamp(m * 0.012, 5, 10);
        const rowH = (s.H - pad * 2) / rows;
        // Each row its own lead, though every trace draws one.
        for (let i = 0; i < rows; i++) {
          const t = trace(patients[0], 0, waveColors[0], 0, pad + rowH * i + rowH * 0.1, pen, rowH * 0.8);
          traces.push({ ...t, lead: i % 3 });
        }
      } else {
        const cols = s.W > 1000 ? 3 : s.W > 560 ? 2 : 1;
        const rows = clamp(Math.round(s.H / clamp(m * 0.32, 120, 260)), 2, 5);
        while (patients.length < cols * rows) patients.push(patient(56 + rng.int(42)));
        const gap = pad * 0.6, bw = (s.W - pad * 2 - gap * (cols - 1)) / cols;
        const bh = (s.H - pad * 2 - gap * (rows - 1)) / rows;
        for (let i = 0; i < cols * rows; i++) {
          const x = pad + (i % cols) * (bw + gap), y = pad + Math.floor(i / cols) * (bh + gap);
          boxes.push([x, y, bw, bh]);
          traces.push(trace(patients[i], 0, s.colors[i % s.colors.length], x + bw * 0.05, y + bh * 0.32, bw * 0.9,
            bh * 0.56));
        }
      }
      const most = Math.max(0, ...traces.map(t => t.n));
      for (let i = 0; i < most + Math.floor(most * 0.6); i++) column();
    }

    /** Strokes trace t, newest bright, fading back to the oldest. */
    function stroke(t: Trace) {
      const gap = layout === 1 ? 0 : Math.max(3, Math.round(t.n * 0.03));
      const len = t.n - gap, mid = t.y + t.h / 2, amp = t.h / 2;
      const band = Math.ceil(len / BANDS);
      ctx.strokeStyle = t.color;
      ctx.lineWidth = clamp(m / 420, 1.4, 2.2);
      for (let b = 0; b < BANDS; b++) {
        const a0 = b * band, a1 = Math.min(len - 1, (b + 1) * band);
        if (a0 >= a1) break;
        ctx.beginPath();
        for (let age = a0; age <= a1; age++) {
          const i = (t.head - 1 - age + t.n * 2) % t.n;
          // The sweep draws in place, so it wraps; the strip scrolls, so age is distance from the pen.
          const x = layout === 1 ? pen - age * colW : t.x + i * colW;
          const y = mid - t.buf[i] * amp;
          if (age === a0 || (layout !== 1 && i === t.n - 1)) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        const f = b / BANDS;
        ctx.globalAlpha = s.dark ? 0.62 * (1 - f * 0.85) : 0.85 * (1 - f * 0.75);
        ctx.stroke();
      }
    }

    /** The pen's bright point. */
    function tip(t: Trace) {
      const i = (t.head - 1 + t.n) % t.n;
      const x = layout === 1 ? pen : t.x + i * colW, y = t.y + t.h / 2 - t.buf[i] * t.h / 2;
      ctx.globalAlpha = s.dark ? 0.22 : 0.16;
      ctx.fillStyle = t.color;
      disc(ctx, x, y, clamp(m / 120, 4, 8));
      ctx.globalAlpha = 0.75;
      disc(ctx, x, y, clamp(m / 400, 1.6, 2.8));
    }

    /** A small heart, swollen by k, at alpha plus a little more by k. */
    function heart(x: number, y: number, r: number, k: number, alpha: number) {
      const z = r * (1 + 0.14 * k);
      ctx.globalAlpha = alpha + 0.2 * k;
      ctx.beginPath();
      ctx.moveTo(x, y + z * 0.9);
      ctx.bezierCurveTo(x - z * 1.3, y + z * 0.1, x - z * 0.9, y - z * 0.95, x, y - z * 0.35);
      ctx.bezierCurveTo(x + z * 0.9, y - z * 0.95, x + z * 1.3, y + z * 0.1, x, y + z * 0.9);
      ctx.fill();
    }

    /** Writes str in the readout font, px tall, aligned at x, y. */
    function text(str: string, px: number, x: number, y: number, align: CanvasTextAlign, alpha: number) {
      ctx.textAlign = align;
      ctx.globalAlpha = alpha;
      ctx.font = `600 ${Math.round(px)}px 'Space Grotesk',system-ui,sans-serif`;
      ctx.fillText(str, x, y);
    }

    return {
      lay,
      step(dt) {
        acc += dt / (colW / speed);
        let k = Math.floor(acc);
        acc -= k;
        for (; k > 0; k--) { column(); scroll += colW; }
      },
      draw() {
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        if (layout === 1) {
          // Paper: fine squares and heavier ones every fifth, feeding left with the trace.
          const off = scroll % (sq * 5);
          ctx.strokeStyle = waveColors[0];
          for (const heavy of [false, true]) {
            const step = heavy ? sq * 5 : sq;
            ctx.globalAlpha = heavy ? (s.dark ? 0.12 : 0.16) : (s.dark ? 0.05 : 0.07);
            ctx.lineWidth = heavy ? 1.2 : 1;
            ctx.beginPath();
            for (let x = -off % step; x < s.W; x += step) {
              ctx.moveTo(Math.round(x) + 0.5, 0); ctx.lineTo(Math.round(x) + 0.5, s.H);
            }
            for (let y = 0; y < s.H; y += step) {
              ctx.moveTo(0, Math.round(y) + 0.5); ctx.lineTo(s.W, Math.round(y) + 0.5);
            }
            ctx.stroke();
          }
          // The pen bar the paper passes under.
          ctx.globalAlpha = s.dark ? 0.25 : 0.3;
          ctx.strokeStyle = s.ink;
          ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.moveTo(pen + 6, 0); ctx.lineTo(pen + 6, s.H); ctx.stroke();
        }
        for (const t of traces) stroke(t);
        for (const t of traces) tip(t);
        // The bedside's readouts and the ward's frames; the strip has no boxes.
        ctx.textBaseline = 'top';
        ctx.strokeStyle = s.ink;
        ctx.lineWidth = 1;
        boxes.forEach(([x, y, w, h], i) => {
          const t = traces[i], { p } = t;
          ctx.beginPath();
          if (layout === 0) {
            ctx.globalAlpha = s.dark ? 0.12 : 0.15;
            ctx.moveTo(x, y + h - 0.5); ctx.lineTo(x + w, y + h - 0.5); ctx.stroke();
            const big = clamp(Math.min(h * 0.38, w * 0.4), 18, 64), top = y + h * 0.12, [label, unit] = READOUTS[i];
            ctx.fillStyle = t.color;
            text(label, big * 0.3, x + 4, top, 'left', s.dark ? 0.5 : 0.6);
            text(unit, big * 0.3, x + w - 4, top, 'right', s.dark ? 0.5 : 0.6);
            text(String([p.shown, p.spo2, p.rr][i]), big, x + w - 4, top + big * 0.45, 'right', s.dark ? 0.62 : 0.7);
            if (t.wave === 0) heart(x + 4 + big * 0.22, top + big * 0.95, big * 0.17, p.kick, s.dark ? 0.45 : 0.55);
          } else {
            ctx.globalAlpha = s.dark ? 0.18 : 0.22;
            roundRect(ctx, x + 0.5, y + 0.5, w - 1, h - 1, clamp(m * 0.015, 4, 10)); ctx.stroke();
            const big = clamp(h * 0.22, 14, 40), value = String(p.shown);
            ctx.fillStyle = t.color;
            text(`BED ${i + 1}`, big * 0.42, x + w * 0.05, y + h * 0.08, 'left', s.dark ? 0.45 : 0.55);
            text(value, big, x + w * 0.95, y + h * 0.06, 'right', s.dark ? 0.6 : 0.68);
            heart(x + w * 0.95 - ctx.measureText(value).width - big * 0.4, y + h * 0.06 + big * 0.5, big * 0.2, p.kick,
              s.dark ? 0.42 : 0.5);
          }
        });
      },
    };
  });
}

const gauss = (x: number, c: number, w: number): number => Math.exp(-0.5 * ((x - c) / w) ** 2);
