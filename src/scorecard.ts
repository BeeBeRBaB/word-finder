// The end-of-level score card: scoring.js's breakdown revealed a line at a time, then a
// countdown to the next level. Every timer and frame is owned here and stops on cancel().

import type { Breakdown } from './scoring.js';
/** countdownMs: 0, negative or Infinity means no countdown — the Next button only.
 * footnote: a quiet line under the total, shown and read out with it.
 * scope: the dialog the card sits in, the host by default. Next takes focus once the card is
 * done only from inside it, or from nowhere. */
export type PlayOptions = {reduceMotion?:boolean, countdownMs?:number, footnote?:string, onNext:() => void,
  scope?:HTMLElement};
/** hold: no countdown from now on, as when the player has opened something over the card.
 * rearm: Next works once more, with no countdown, after the deal it asked for was dropped. */
export type Playback = {skip():void, cancel():void, hold():void, rearm():void};
export type Row = {el:HTMLElement, num:HTMLElement, points:number, shown:boolean};

// Points count up from part-way into a line's wipe (sc-wipe in styles.css), so the number is
// mostly uncovered while it runs and whole before it settles; the next line starts GAP_MS
// after the count ends.
const COUNT_DELAY_MS = 150, COUNT_MS = 300, GAP_MS = 120;
const STEP_MS = COUNT_DELAY_MS + COUNT_MS + GAP_MS;
// Late enough that the live region is in the accessibility tree before it changes.
const ANNOUNCE_MS = 250;
const DEFAULT_COUNTDOWN_MS = 10000;
const NEXT = 'Next level';
const MINUS = '\u2212';

/** @returns rounded; anything non-finite is 0 */
const whole = (n: unknown): number => (typeof n === 'number' && Number.isFinite(n) ? Math.round(n) : 0);

/** Digits in threes: "4,210". @param n whole and not negative */
export const grouped = (n: number): string => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/** Signed and grouped, with a real minus sign: "+1,240", "−60", "0". */
export function formatPoints(n: number): string {
  const v = whole(n);
  const digits = grouped(Math.abs(v));
  return v > 0 ? `+${digits}` : v < 0 ? MINUS + digits : digits;
}

export function make(doc: Document, tag: string, cls?: string, text?: string): HTMLElement {
  const el = doc.createElement(tag);
  if (cls) el.className = cls;
  if (text) el.textContent = text;
  return el;
}

function button(doc: Document, cls: string, text: string): HTMLElement {
  const b = make(doc, 'button', cls, text);
  b.setAttribute('type', 'button');
  return b;
}

/** Label, detail, points. The counting digits are hidden from screen readers, which read
 * the final value instead. */
function row(doc: Document, tag: string, label: string, detail: string, points: number): Row {
  const el = make(doc, tag, 'sc-row');
  const desc = make(doc, 'span', 'sc-desc');
  desc.append(make(doc, 'span', 'sc-label', label));
  if (detail) desc.append(' ', make(doc, 'span', 'sc-detail', detail));
  const pts = make(doc, 'span', 'sc-pts');
  const num = make(doc, 'span', 'sc-num', formatPoints(0));
  num.setAttribute('aria-hidden', 'true');
  pts.append(num, make(doc, 'span', 'sr', ` ${formatPoints(points)}`));
  el.append(desc, pts);
  return { el, num, points, shown: false };
}

/** Time that only runs while the page is visible. */
function makeClock(now: () => number) {
  let spent = 0;
  let since: number|null = null;
  return {
    elapsed: () => spent + (since === null ? 0 : now() - since),
    pause() { if (since !== null) { spent += now() - since; since = null; } },
    resume() { if (since === null) since = now(); },
    reset(run: boolean) { spent = 0; since = run ? now() : null; },
  };
}

/** Render `breakdown` into `host` and play it. Cancel it before replacing it: a host it was
 * taken out of does not stop it. */
export function playBreakdown(host: HTMLElement, breakdown: Breakdown, opts: PlayOptions): Playback {
  const doc = host.ownerDocument;
  const win = (doc.defaultView as Window);
  const clock = makeClock(() => win.performance.now());
  const still = !!opts.reduceMotion;
  const limit = opts.countdownMs === undefined ? DEFAULT_COUNTDOWN_MS : opts.countdownMs;
  const auto = Number.isFinite(limit) && limit > 0;
  const { lines, total } = breakdown;
  const footnote = opts.footnote?.trim() ?? '';

  const root = make(doc, 'div', total < 0 ? 'sc sc-neg' : 'sc');
  if (still) root.classList.add('sc-still');
  const list = make(doc, 'ul', 'sc-list');
  list.setAttribute('role', 'list');   // Safari drops list semantics under list-style:none
  const rows = lines.map(l => row(doc, 'li', l.label, l.detail, l.points));
  list.append(...rows.map(r => r.el));
  const sum = row(doc, 'div', 'Total', '', total);
  sum.el.classList.add('sc-total');
  rows.push(sum);
  const live = make(doc, 'span', 'sr');
  live.setAttribute('role', 'status');
  live.setAttribute('aria-atomic', 'true');
  // A div: #wincard p would outrank the card's own class on margins and size.
  const note = footnote ? make(doc, 'div', 'sc-all', footnote) : null;

  const skipBtn = button(doc, 'sc-skip', 'Skip');
  const next = make(doc, 'div', 'sc-next');
  next.hidden = true;
  const line = make(doc, 'div', 'sc-line');
  const count = make(doc, 'span', 'sc-count', `${NEXT} in `);
  const secs = make(doc, 'b', 'sc-secs');
  count.append(secs);
  count.setAttribute('aria-hidden', 'true');   // the live region says it once
  const stayBtn = button(doc, 'sc-stay', 'Stay');
  line.append(count, stayBtn);
  const bar = make(doc, 'div', 'sc-bar');
  bar.setAttribute('aria-hidden', 'true');
  const fill = make(doc, 'i', '');
  bar.append(fill);
  line.hidden = bar.hidden = !auto;
  const go = button(doc, 'sc-go', `${NEXT} `);
  const arrow = make(doc, 'span', '', '\u2192');
  arrow.setAttribute('aria-hidden', 'true');
  go.append(arrow);
  next.append(line, bar, go);
  const foot = make(doc, 'div', 'sc-foot');
  foot.append(skipBtn, next);
  root.append(list, sum.el, ...(note ? [note] : []), live, foot);
  host.replaceChildren(root);
  // The countdown's part of the announcement, emptied if it is held: a removal is not read out.
  const tail = make(doc, 'span', '');

  let alive = true, done = false, ticking = false, announced = false, held = false, nexted = false;
  let raf = 0, timer = 0, speak = 0;

  function show(r: Row, v: number) {
    const s = formatPoints(v);
    if (r.num.textContent !== s) r.num.textContent = s;
  }

  function frame() {
    raf = 0;
    const t = clock.elapsed();
    for (let i = 0; i < rows.length && t >= i * STEP_MS; i++) {
      const r = rows[i];
      if (!r.shown) {
        r.shown = true;
        r.el.classList.add('sc-in');
        if (r === sum) announce();
      }
      const p = Math.min(1, Math.max(0, (t - i * STEP_MS - COUNT_DELAY_MS) / COUNT_MS));
      show(r, r.points * (1 - (1 - p) ** 3));
    }
    if (t >= (rows.length - 1) * STEP_MS + COUNT_DELAY_MS + COUNT_MS) finish();
    else raf = win.requestAnimationFrame(frame);
  }

  function announce() {
    if (announced) return;
    announced = true;
    if (note) note.classList.add('sc-in');
    const after = footnote && !/[.!?]$/.test(footnote) ? `${footnote}.` : footnote;
    const msg = `Total ${formatPoints(total)} points.` + (after ? ` ${after}` : '');
    speak = win.setTimeout(() => {
      live.textContent = msg;
      if (auto && !held) { tail.textContent = ` ${NEXT} in ${Math.ceil(limit / 1000)} seconds.`; live.append(tail); }
    }, ANNOUNCE_MS);
  }

  function finish() {
    if (done) return;
    done = true;
    quiet();
    for (const r of rows) { r.shown = true; r.el.classList.add('sc-in'); show(r, r.points); }
    root.classList.add('sc-done');
    announce();
    skipBtn.hidden = true;
    next.hidden = false;
    // The reveal is over, and a hidden page holds the countdown (main.js), never pauses it.
    doc.removeEventListener('visibilitychange', onVisibility);
    if (auto && !held) {
      ticking = true;
      secs.textContent = String(Math.ceil(limit / 1000));
      clock.reset(true);
      run();
    }
    // Only from inside the card or from nowhere: never out of a field the player is using.
    const a = doc.activeElement;
    if (!a || a === doc.body || (opts.scope ?? host).contains(a)) go.focus({ preventScroll: true });
  }

  function run() {
    tick();
    if (!still) grow();
  }

  // Wakes on each whole second left, read off the clock rather than counted, so a throttled
  // timer cannot drift.
  function tick() {
    const left = limit - clock.elapsed();
    if (left <= 0) { advance(); return; }
    secs.textContent = String(Math.ceil(left / 1000));
    timer = win.setTimeout(tick, ((Math.ceil(left) - 1) % 1000) + 1);
  }

  function grow() {
    const p = Math.min(1, clock.elapsed() / limit);
    fill.style.transform = `scaleX(${p})`;
    raf = p < 1 ? win.requestAnimationFrame(grow) : 0;
  }

  function quiet() {
    win.clearTimeout(timer);
    win.cancelAnimationFrame(raf);
    timer = raf = 0;
  }

  function skip() { if (alive) finish(); }

  function hold() {
    if (!alive || held) return;
    held = true;
    // Stay is going: keep focus on a control that stays, as stay() does.
    if (line.contains(doc.activeElement)) go.focus({ preventScroll: true });
    line.hidden = bar.hidden = true;
    tail.textContent = '';
    if (ticking) { ticking = false; quiet(); }
  }

  function advance() {
    if (!alive) return;
    stop();
    nexted = true;
    opts.onNext();
  }

  function stay() {
    if (!ticking) return;
    ticking = false;
    quiet();
    line.hidden = bar.hidden = true;
    go.focus({ preventScroll: true });   // Stay is gone; keep focus in the card
  }

  // Only a finished card that Next itself stopped: cancel() is final.
  function rearm() {
    if (alive || !done || !nexted) return;
    alive = true;
    held = true;
    line.hidden = bar.hidden = true;
    tail.textContent = '';
    nexted = false;
  }

  function stop() {
    alive = ticking = false;
    quiet();
    win.clearTimeout(speak);
    doc.removeEventListener('visibilitychange', onVisibility);
  }

  // Pauses the reveal, and picks it up where it stopped.
  function onVisibility() {
    quiet();
    if (doc.hidden) { clock.pause(); return; }
    clock.resume();
    raf = win.requestAnimationFrame(frame);
  }

  doc.addEventListener('visibilitychange', onVisibility);
  skipBtn.addEventListener('click', skip);
  list.addEventListener('click', skip);
  sum.el.addEventListener('click', skip);
  stayBtn.addEventListener('click', stay);
  go.addEventListener('click', advance);

  if (still) finish();
  else {
    clock.reset(!doc.hidden);
    if (!doc.hidden) raf = win.requestAnimationFrame(frame);
  }
  return { skip, cancel: stop, hold, rearm };
}
