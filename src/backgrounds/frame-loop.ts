// Shared by the backgrounds, and not a background itself: the canvas the animated ones draw on,
// the host's size, and the 30fps frame loop, paused while the page is hidden, with a re-measure
// whenever the host's box changes.

const STEP = 1000 / 30;

/**
 * A canvas laid over `host`, out of the way of pointers and assistive tech, with its 2d context.
 * Null, having added nothing, where the browser has no 2d canvas.
 * @param host positioned element the canvas covers
 * @param pixelated square pixels scaled up, at the size the caller sets; else it fills the host */
export function hostCanvas(host: HTMLElement, pixelated: boolean = false): { cv: HTMLCanvasElement; ctx: CanvasRenderingContext2D; }|null {
  const cv = document.createElement('canvas');
  const ctx = cv.getContext('2d');
  if (!ctx) return null;
  liftAlpha(ctx);
  cv.setAttribute('aria-hidden', 'true');
  cv.style.cssText = 'position:absolute;left:0;top:0;display:block;pointer-events:none;'
    + (pixelated ? 'image-rendering:crisp-edges;image-rendering:pixelated' : 'width:100%;height:100%');
  host.appendChild(cv);
  return { cv, ctx };
}

/** How far liftAlpha raises a translucent stroke: alpha a draws at 1 - (1 - a)^LIFT. */
export const LIFT = 2;
const ALPHA = globalThis.CanvasRenderingContext2D && Object.getOwnPropertyDescriptor(CanvasRenderingContext2D.prototype, 'globalAlpha');

/**
 * Every background was drawn to sit faint behind the game, mostly through globalAlpha; on its own
 * ground at full strength it wants more. This lifts each alpha set on `ctx` (0 and 1 stay put)
 * and reads back the alpha that was set, so `globalAlpha *= k` still composes. */
export function liftAlpha(ctx: CanvasRenderingContext2D): void {
  if (!ALPHA?.get || !ALPHA.set) return;
  const { get, set } = ALPHA;
  Object.defineProperty(ctx, 'globalAlpha', {
    configurable: true,
    get() { return 1 - (1 - get.call(this)) ** (1 / LIFT); },
    set(a) { set.call(this, 1 - (1 - Math.min(1, Math.max(0, +a))) ** LIFT); },
  });
}

/** The host's size in CSS pixels, or the window's while the host has none (not laid out yet). */
export const hostSize = (host: HTMLElement): [number,number] => [host.clientWidth || innerWidth, host.clientHeight || innerHeight];

/**
 * Calls `tick` at exactly 30fps unless `still`, never while the page is hidden, and `resize`
 * whenever the host's box changes. Calls neither now: the caller sizes and paints first.
 * @param host positioned element the background fills
 * @param resize re-measures and repaints
 * @param tick advances and draws one frame: `dt` seconds since the last
 *   one, at most 0.1, and 0 for the first after starting or coming back into view
 * @param still never ticks (reduced motion): only the first paint and resizes draw
 * @returns stop: ends the loop and removes the observer and the listener
 */
export function frameLoop(host: HTMLElement, resize: () => void, tick: (dt: number) => void, still: boolean): () => void {
  let raf = 0, last = 0, due = 0, first = true, live = true, down = false;

  function frame(now: number): void {
    raf = requestAnimationFrame(frame);
    if (now < due - 2) return;
    if (down) { first = true; return; } // a drag's frames come first; resync on release
    // Exactly 30fps at any refresh rate: each draw books the next 1/30s slot; a pause resyncs.
    due = (now - due > STEP ? now : due) + STEP;
    const dt = first ? 0 : Math.min(0.1, (now - last) / 1000);
    last = now;
    first = false;
    tick(dt);
  }
  function play(): void {
    if (still || raf || !live || document.hidden) return;
    first = true;
    down = false;
    raf = requestAnimationFrame(frame);
  }
  function pause(): void { cancelAnimationFrame(raf); raf = 0; }

  const onDown = (e: PointerEvent) => { if (e.isPrimary) down = true; };
  const onUp = (e: PointerEvent) => { if (e.isPrimary) down = false; };
  const onVis = () => (document.hidden ? pause() : play());
  const ro = new ResizeObserver(resize);
  ro.observe(host);
  document.addEventListener('visibilitychange', onVis);
  document.addEventListener('pointerdown', onDown, true);
  document.addEventListener('pointerup', onUp, true);
  document.addEventListener('pointercancel', onUp, true);
  play();

  return function stop() {
    live = false;
    pause();
    ro.disconnect();
    document.removeEventListener('visibilitychange', onVis);
    document.removeEventListener('pointerdown', onDown, true);
    document.removeEventListener('pointerup', onUp, true);
    document.removeEventListener('pointercancel', onUp, true);
  };
}
