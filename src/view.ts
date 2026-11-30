// Rendering. Everything here writes to the DOM and returns nothing; it holds no
// state of its own, so what you see is a pure function of the arguments passed in.
import { cap, lineIndices } from './puzzle.js';

import type { Puzzle, Selection } from './puzzle.js';
/** revealed: put there by Reveal, which a level scores differently. */
export type FoundEntry = {sel:Selection, revealed?:boolean};
export type GameState = {found:Record<string, FoundEntry>, foundOrder:string[], sel:Selection|null, miss:Selection|null};
export type Els = {
  app:HTMLElement, hdr:HTMLElement, gridbox:HTMLElement, pills:HTMLElement, letters:HTMLElement, fx:HTMLElement,
  list:HTMLElement, side:HTMLElement, count:HTMLElement,
  subject:HTMLElement, category:HTMLElement, win:HTMLElement, winmsg:HTMLElement,
  winstats:HTMLElement,
  picker:HTMLElement, winclose:HTMLElement, appearance:HTMLElement, solved:HTMLElement,
};

/** An element with its class, text and attributes, each left off when empty. */
export function make<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, cls = '', text = '',
  attrs: Record<string, string> = {}): HTMLElementTagNameMap[K] {
  const el = doc.createElement(tag);
  if (cls) el.className = cls;
  if (text) el.textContent = text;
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
  return el;
}

/** Build the letter cells of a new puzzle. styles.css lays them out as an n x n grid sized by the
 * board, so this runs once per puzzle, never on a resize. */
export function renderGrid(els: Els, puzzle: Puzzle, size: number): void {
  const cells = Array.from({ length: size * size }, (_, i) => make(document, 'span', 'cell', puzzle.cells[i]));
  els.letters.replaceChildren(...cells);
}

// Which colour slot each found word gets, cycling. The colours themselves live in
// styles.css so they follow the theme; this module holds none.
const PILL_CLASS = ['p1', 'p2', 'p3', 'p4'];

/** One rounded bar over a selection, given as its run in cells: styles.css (.pill) sizes and turns
 * it from the cell size of the box it is in, the board or the solved mark. */
function pillDiv(s: Selection, variant: string): HTMLDivElement {
  const dx = s.x1 - s.x0, dy = s.y1 - s.y0;
  const d = make(document, 'div', 'pill ' + variant);
  const vars = { '--x0': s.x0, '--y0': s.y0, '--len': Math.hypot(dx, dy),
    '--steps': Math.max(Math.abs(dx), Math.abs(dy)), '--a': Math.round(Math.atan2(dy, dx) * 180 / Math.PI) };
  for (const [name, value] of Object.entries(vars)) d.style.setProperty(name, String(value));
  return d;
}

/** The live selection and a miss, then found-word pills in discovery order over them: a found
 * letter keeps its own colour under a drag, as its dark ink would not read on the drag's. */
export function renderPills(els: Els, state: GameState): void {
  els.pills.innerHTML = '';
  if (state.sel) els.pills.appendChild(pillDiv(state.sel, 'sel'));
  if (state.miss) els.pills.appendChild(pillDiv(state.miss, 'miss'));
  state.foundOrder.forEach((w, i) => els.pills.appendChild(pillDiv(state.found[w].sel, PILL_CLASS[i % 4])));
}

/** Mark found words' letters (the found text colour where the style puts them on colour). Reapplied
 * from `state` since renderGrid rebuilds cells; kept out of renderPills, which runs on every pointermove. */
export function renderFoundCells(els: Els, state: GameState, size: number): void {
  const cells = els.letters.children;
  for (let i = 0; i < cells.length; i++) cells[i].className = 'cell';
  for (const w of state.foundOrder)
    for (const i of lineIndices(size, state.found[w].sel)) if (cells[i]) cells[i].className = 'cell found';
}

/** The finished puzzle as bare strokes, no letters. Seeded puzzles make this a stable
 * per-seed mark, which is what makes it worth showing. #solved sizes it (styles.css). */
export function renderSolvedShape(els: Els, state: GameState, size: number): void {
  els.solved.innerHTML = '';
  els.solved.style.setProperty('--n', String(size));
  state.foundOrder.forEach((w, i) => els.solved.appendChild(pillDiv(state.found[w].sel, PILL_CLASS[i % 4])));
}

/** The word list and the title card's "3/12" bubble (read as "3 of 12 found"). Stateless; `justFound`
 * renders `glow` instead of `done` so it animates before being struck through. */
export function renderList(els: Els, puzzle: Puzzle, state: GameState, justFound?: string|null): void {
  els.list.innerHTML = '';
  const n = state.foundOrder.length, of = puzzle.words.length;
  els.count.replaceChildren(make(document, 'span', '', `${n}/${of}`, { 'aria-hidden': 'true' }),
    make(document, 'span', 'sr', `${n} of ${of} found`));
  puzzle.words.forEach((w) => {
    const s = make(document, 'span', 'w');
    // The text alone, which styles.css strikes through or swipes without the word's mark.
    s.append(make(document, 'span', 't', cap(w)));
    // A found word's mark takes its pill's colour on the board.
    if (state.found[w]) s.className = `w ${w === justFound ? 'glow' : 'done'} ${PILL_CLASS[state.foundOrder.indexOf(w) % 4]}`;
    els.list.appendChild(s);
  });
}
