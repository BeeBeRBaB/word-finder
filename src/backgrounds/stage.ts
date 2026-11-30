// Shared by the newer backgrounds, and not a background itself: a canvas over the host at the
// device pixel ratio, drawn in CSS px, the look's colours, a seeded rng and the 30fps loop.
// A background supplies a scene: lay() for a new size, step(dt) to advance, draw() to paint.

import { makeRng } from '../rng.js';
import { frameLoop, hostCanvas, hostSize } from './frame-loop.js';

/** How far either side of the host may move from the size a scene was made at before the scene
 * is made again: past it, lay() alone is not trusted (see stage()). */
export const REMAKE = 0.15;

/** Whether a host gone from `from` to `to` (CSS px) has moved far enough to make the scene again. */
export const remakes = (from: readonly [number, number], to: readonly [number, number]): boolean =>
  from.some((v, i) => Math.abs(to[i] - v) > REMAKE * Math.max(1, v));

export type StageOptions = {colors:string[], dark:boolean, reducedMotion:boolean, subject?:string, seed?:number};
export type Scene = {lay:() => void, step:(dt:number) => void, draw:() => void, stop?:() => void};
/** W, H are CSS px and draw() paints in them; t is seconds run; colors the background's own colours
 * (ink alone while they are empty); layout 0..2 is the variant a seed picks; paint() redraws now. */
export type Stage = {cv:HTMLCanvasElement, ctx:CanvasRenderingContext2D, W:number, H:number, dpr:number,
  t:number, dark:boolean, reduced:boolean, colors:string[], ink:string, rng:import('../rng.js').Rng,
  seed:number, layout:number, paint:() => void, onDpr:() => void};

/** @param u 0..1 */
export const mix = (a: number, b: number, u: number): number => a + (b - a) * u;

export const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

export const TAU = Math.PI * 2;

/** How many a host holds at one per `per` CSS px², from `lo` to `hi`. */
export const byArea = (s: {W:number, H:number}, per: number, lo: number, hi: number): number => clamp(Math.round(s.W * s.H / per), lo, hi);

/** Eases 0..1 in and out. */
export const smoothstep = (u: number): number => u * u * (3 - 2 * u);

/**
 * Starts `make`'s scene on a canvas over `host`.
 * A small resize (a window edge dragged, a toolbar shown) calls lay(). One that moves either side
 * more than REMAKE from the size the scene was made at (a rotation, or an iPad Home Screen app's
 * window growing just after launch) makes the scene again, from the seed, exactly as a start at
 * the new size would: many scenes fix sizes, counts and places in make() or on their first lay(),
 * and kept the launch size's (shapes too big or small, or the picture stopping at the old edge).
 * @param host positioned element the canvas fills
 * @param make builds the scene once; called after the first measure
 * @param given the variant, when the caller picked it
 * @returns stop: undoes everything start did
 */
export function stage(host: HTMLElement, opts: StageOptions, make: (s: Stage) => Scene, given: { seed?: number; layout?: number; } = {}): () => void {
  const layer = hostCanvas(host);
  if (!layer) return () => {};
  const ink = opts.dark === false ? '#555' : '#bbb';
  const colors = opts.colors.filter(Boolean);
  const seed = given.seed ?? (opts.seed ?? 0) >>> 0;
  const s: Stage = {
    cv: layer.cv, ctx: layer.ctx, W: 0, H: 0, dpr: 1, t: 0, dark: opts.dark !== false,
    reduced: !!opts.reducedMotion, colors: colors.length ? colors : [ink], ink, rng: makeRng(seed),
    seed, layout: given.layout ?? seed % 3, paint, onDpr: () => {},
  };
  let scene: Scene|null = null;
  /** The host size the scene was made at. */
  let made: [number, number] = [0, 0];

  /** A scene from scratch at the current size: its own seeded rng, clock and dpr hook. */
  function fresh(): Scene {
    s.rng = makeRng(seed); s.t = 0; s.onDpr = () => {};
    made = [s.W, s.H];
    return make(s);
  }

  function paint(): void {
    if (!scene) return;
    const { ctx } = s;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, s.cv.width, s.cv.height);
    ctx.setTransform(s.dpr, 0, 0, s.dpr, 0, 0);
    scene.draw();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
  }

  function resize(): void {
    const [w, h] = hostSize(host);
    const d = Math.min(3, devicePixelRatio || 1);
    if (scene && w === s.W && h === s.H && d === s.dpr) return;
    const dprChanged = d !== s.dpr;
    s.W = w; s.H = h; s.dpr = d;
    s.cv.width = Math.round(w * d); s.cv.height = Math.round(h * d);
    if (scene && remakes(made, [w, h])) { scene.stop?.(); scene = null; }
    if (!scene) scene = fresh();
    else if (dprChanged) s.onDpr();
    scene.lay();
    paint();
  }

  resize();
  const stop = frameLoop(host, resize, (dt) => {
    s.t += dt;
    scene?.step(dt);
    paint();
  }, s.reduced);
  return () => { stop(); scene?.stop?.(); s.cv.remove(); };
}
