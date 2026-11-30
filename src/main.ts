// Word Finder — wiring. Owns the board's state, reads the URL and the page's events, and
// joins the pure modules (rng, puzzle, layout, scoring, levels…) to the ones that draw a
// part of the page (view, effects, picker, account, scorecard…).
import { CATEGORIES, categoryOf } from './catalog.js';
import { loadCategory, loadSubject, SubjectLoadError } from './subjects.js';
import { makeRng, resolveSeed, resolveTarget } from './rng.js';
import { buildPuzzle, cap, matchWord, snap, spanOf } from './puzzle.js';
import { fillsScreen, pickPreset, PRESETS, mixFor } from './layout.js';
import { renderGrid, renderList, renderPills, renderFoundCells, renderSolvedShape } from './view.js';
import { burst, pop } from './effects.js';
import { makeStorage, makeBadgeMemory } from './storage.js';
import { makeProgress, chooseSubject } from './progress.js';
import { makeAppearance, THEMES } from './appearance.js';
import { makeSettings, pickStyle, savedStyle, STYLES } from './settings.js';
import { makePicker } from './picker.js';
import { makeBackdrop, resolveBackground, lookOf, RANDOM_POOL } from './backgrounds.js';
import { glassVars } from './glass-shares.js';
import { manualMarkup, dropMarkup, modeNote, summaryMarkup } from './bgpicker.js';
import { makeSubpage } from './subpage.js';
import { makePane } from './pane.js';
import { tilesMarkup as lookTilesMarkup, summaryMarkup as lookSummaryMarkup, readLooks } from './lookpicker.js';
import { tilesMarkup as styleTilesMarkup, summaryMarkup as styleSummaryMarkup } from './stylepicker.js';
import { makeCloud } from './cloud.js';
import { importLazy } from './lazy.js';
import { retryingImport } from './importer.js';
// The lazy modules' URL map rides in this chunk, so lazy.ts's import of it never touches the
// network and cannot fail on its own.
import 'virtual:lazy-chunks';
import { makeLevelPlay, levelPuzzle, replaySelections } from './levelplay.js';
import { renderSignIn, renderLevels, showLevelWin, clearLevelWin } from './account.js';

import type { Puzzle, Selection } from './puzzle.js';
import type { Preset } from './layout.js';
import type { Els, FoundEntry } from './view.js';
import type { Deal, Finish } from './levelplay.js';
export type State = {
  puzzle: Puzzle|null,
  size: number,
  found: Record<string, FoundEntry>,
  foundOrder: string[],
  sel: Selection|null,
  miss: Selection|null,
  drag: {x:number, y:number}|null,
  winTimer: ReturnType<typeof setTimeout>|null,
  minCell: number,
};

// Which board THIS DEVICE deals, resolved once from `screen` so a resize or rotation
// never changes it. Governs new games only; a restored board keeps the size it was
// saved at.
const PRESET = pickPreset({ screenW: screen.width, screenH: screen.height });
/** Safari on iPhone and iPad only: true in a Home Screen app, false in the browser. */
const STANDALONE = (navigator as {standalone?: boolean}).standalone;
// An iPad Home Screen app: iPadOS scales the frame on screen while the app's window grows at
// launch and lays the page out afresh only after, so a board shown first opens zoomed in.
const IPAD_APP = STANDALONE === true && PRESET === PRESETS.full;
// The player's preferences (settings.ts). Read at the moment each one matters.
const cfg = makeSettings();
/** The board the next deal uses: the device's own unless Settings picks a size. */
const shapeFor = (): Preset => {
  const b = cfg.get().board;
  // A phone never gets the 13x13 board: at its 30px floor it overflows the screen, and a long
  // word then needs more finger travel than is on show. Large is disabled there too.
  if (b === 'auto' || (b === 'full' && PRESET === PRESETS.compact)) return PRESET;
  return PRESETS[b];
};
/** The board this device deals `size` wide, or null when it cannot, as a phone the large one. */
const shapeOf = (size: number|undefined): Preset|null => (size === PRESETS.compact.size ? PRESETS.compact
  : size === PRESETS.full.size && PRESET === PRESETS.full ? PRESETS.full : null);
// How long a found word glows before it strikes through. Matches the `foundGlow`
// animation duration in styles.css.
const GLOW_MS = 900;
// How long the win card waits before dealing the next puzzle on its own. Matches the
// `drain` animation on #winbar in styles.css.
const AUTO_NEXT_MS = 5000;
const prefersReducedMotion = (): boolean => cfg.get().motion === 'reduce'
  || !!(globalThis.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);

/** Makes a missing element fail at startup rather than as a null deref later. */
function must(id: string): HTMLElement {
  const el = document.getElementById(id);
  if (!el) throw new Error(`missing element #${id}`);
  return el;
}
const els: Els = {
  app: must('app'), hdr: must('hdr'), gridbox: must('gridbox'), pills: must('pills'), letters: must('letters'), fx: must('fx'),
  list: must('list'), side: must('side'), count: must('count'),
  subject: must('subject'), category: must('category'), win: must('win'), winmsg: must('winmsg'),
  winstats: must('winstats'),
  picker: must('picker'), winclose: must('winclose'), appearance: must('appearance'),
  solved: must('solved'),
};

// The board, its finds and the drag on it. Everything else main.ts tracks (the deal counters, the
// board's subject and seed, the level it is) is a module-level let beside the code that uses it.
const state: State = {
  puzzle: null,
  size: shapeFor().size,
  minCell: shapeFor().minCell,
  found: {},
  foundOrder: [],
  sel: null,
  miss: null,
  drag: null,
  winTimer: null,
};

const store = makeStorage();
const progress = makeProgress();
// Installed status is a documented grant heuristic in both Chrome and WebKit, and a
// home-screen web app is exempt from WebKit's 7-day cap on script-writable storage.
// Optional chaining and a swallowed rejection: support is inconsistent and a storage
// request must never reach the game.
void navigator.storage?.persist?.().catch(() => {});
let currentSeed: number;
let subjectId: string;
// The board's Random picks, made when it was dealt and kept with it through Undo and a reload.
let boardBg = '', boardStyle = '';
// Levels: the signed-in account's numbered puzzles. Its copy on this device loads now, before
// boot() restores a board that may be the level in progress; the cloud's answers later.
const play = makeLevelPlay({ cloud: makeCloud() });
const booted = play.boot();
// The level on screen, or null for an ordinary game. Still set on its solved board, until the
// next deal.
let levelBoard: Deal|null = null;
// What the header's label line says when the board is not a level.
let categoryName = '';
// The word mid-glow in the list. Only ever set by a live find, never by a restore.
let justFound: string|null = null;

/** One phosphor pass across the grid as a puzzle appears. Restarting a CSS animation
 * needs the class gone, a forced reflow, then the class back — without the reflow the
 * browser coalesces remove+add into no change at all. */
function sweep(): void {
  if (prefersReducedMotion()) return;
  els.gridbox.classList.remove('sweep');
  void els.gridbox.offsetWidth;
  els.gridbox.classList.add('sweep');
}

/** Every puzzle is built from its own fresh rng seeded by `seed`, so a `?seed=`
 * reproduces its grid. `shape` is an argument, not PRESET: a restored save may have been
 * dealt at a different size.
 * @param useBag false for a restored board and for a URL-pinned puzzle. Both
 *   must REPRODUCE a grid rather than consume coverage: a restored board was already
 *   dealt, so recording it again would advance the bag twice for one puzzle, and letting
 *   player state pick the words would mean one `?seed=` dealt different grids to
 *   different players. rng.ts keeps its pinned branches away from the rng for exactly
 *   that second reason.
 * @param dealt a saved board to put back instead of building one
 * @param level the level this board is; start timing it once its finds are back
 * @param bg the board's Random pick, when it has one already (a restored save)
 * @param style its Random style, likewise */
function newPuzzle(seed: number, subject: import('./subjects.js').Subject, shape: Preset, useBag: boolean = true, dealt?: Puzzle, level: Deal|null = null, bg?: string, style?: string): void {
  const puzzle = dealt ?? buildPuzzle({
    name: subject.name, pool: subject.words, rng: makeRng(seed),
    size: shape.size, count: shape.count,
    // Difficulty only for an ordinary deal: a pinned ?seed= must deal every player the same board.
    mix: useBag ? mixFor(shape, cfg.get().difficulty) : shape.mix,
    undrawn: useBag ? progress.bagFor(subject.id, subject.words) : undefined,
  });
  // At deal time, not at the win: the bag records what you were SHOWN. Solving is a
  // separate fact, counted by addSolve, so an abandoned puzzle still advances coverage —
  // you saw those words either way.
  if (useBag) progress.noteDraw(subject.id, subject.words, puzzle.words);
  // Random picks again for a new deal, never the last pick; the same board dealt again keeps its own.
  const same = boardBg && seed === currentSeed && subject.id === subjectId;
  showBoard({ puzzle, found: {}, foundOrder: [], seed, subjectId: subject.id, size: shape.size,
    minCell: shape.minCell, category: subject.categoryName, level,
    bg: bg ?? (same ? boardBg : resolveBackground('random', '', appearance.getTheme(), seed, boardBg)),
    style: style ?? (same ? boardStyle : pickStyle('random', seed, boardStyle)) });
  sweep();
}

/** Put a board on screen as the live one: a new deal's, or Undo's snapshot. Saves it too. */
function showBoard(b: Snapshot): void {
  // Leaving a level saves where it stood, so New game's Levels side picks it up again. That save
  // reads the cloud first, which can let go of the board shown next, so the board hears of it.
  if (levelBoard) void play.pause().then(afterSync);
  levelBoard = b.level; categoryName = b.category; currentSeed = b.seed; subjectId = b.subjectId; boardBg = b.bg; boardStyle = b.style;
  applyStyle();
  state.size = b.size; state.minCell = b.minCell;
  state.puzzle = b.puzzle; state.found = b.found; state.foundOrder = b.foundOrder;
  state.sel = null; state.miss = null; state.drag = null; justFound = null;
  els.subject.textContent = cap(b.puzzle.name);
  fitName();
  showCategory();
  showBadge();
  // Or a stale timer drops the win overlay over the fresh grid, swallowing every tap.
  if (state.winTimer) { clearTimeout(state.winTimer); state.winTimer = null; }
  hideWin();
  // A toast is about the board this replaces, and its Undo would restore over this one.
  hideToast();
  render();
  // A window too small for the board scrolls, and the keys that deal are at its end: show the board.
  els.app.scrollTo(0, 0);
  showBackdrop();
  list();
  persist();
}

/** The board as dealt, with the seed, the subject, the board's shape and each found
 * word's selection. The cells, not just the seed: a deal the coverage bag steered does
 * not regenerate from its seed, because the deal itself moved the bag on. */
function persist(): void {
  if (!state.puzzle) return;   // nothing to save before the first deal
  store.save({
    seed: currentSeed,
    subjectId,
    size: state.size,
    // buildPuzzle never returns a short board, so the word list IS the count.
    count: state.puzzle.words.length,
    cells: state.puzzle.cells.join(''),
    placements: state.puzzle.placements,
    // The coordinates are not read back here (restore replays placements), but builds up to
    // v17 read them, and a tab still running one can load this save.
    found: state.foundOrder.map(w => ({ word: w, ...state.found[w].sel, ...(state.found[w].revealed ? { revealed: true } : {}) })),
    bg: boardBg,
    style: boardStyle,
  });
}

/** The name's widths in em of its own font, the whole of it and its longest word, for styles.css to
 * set it no larger than its column holds (--name-em on one line, --word-em where it may wrap): a
 * single word cannot wrap, and a two-line clamp cuts it mid-letter. Laid out on one line in a hidden
 * copy of its font (a canvas's widths differ by a percent in Chromium, and the name's own text, once
 * clamped, has its ellipsis's fragments too), and measured again once the display font has loaded. */
const nameRuler = document.createElement('span');
nameRuler.setAttribute('aria-hidden', 'true');
nameRuler.style.cssText = 'position:absolute;left:0;top:0;visibility:hidden;white-space:pre;pointer-events:none';
let nameFontWait = false;
function fitName(): void {
  const name = els.subject.textContent ?? '';
  if (!name) return;
  const cs = getComputedStyle(els.subject);
  if (!nameRuler.isConnected) document.body.append(nameRuler);
  els.subject.style.removeProperty('--name-em');
  els.subject.style.removeProperty('--word-em');
  // Glyph advances round differently at another size (by up to 2% in Chromium), so once the name
  // has been fitted it is measured again at the size it got, and the wider reading kept.
  let whole = 0, word = 0;
  for (let pass = 0, size = 0; pass < 3 && parseFloat(cs.fontSize) !== size; pass++) {
    size = parseFloat(cs.fontSize) || 1;
    Object.assign(nameRuler.style, { fontFamily: cs.fontFamily, fontWeight: cs.fontWeight, fontSize: cs.fontSize, letterSpacing: cs.letterSpacing });
    const em = (s: string): number => { nameRuler.textContent = s; return nameRuler.getBoundingClientRect().width / size * 1.005; };
    whole = Math.max(whole, em(name));
    word = Math.max(word, ...name.split(/\s+/).map(em));
    els.subject.style.setProperty('--name-em', whole.toFixed(3));
    els.subject.style.setProperty('--word-em', word.toFixed(3));
  }
  nameRuler.textContent = '';
  if (nameFontWait) return;
  const font = `${cs.fontWeight} 1em ${cs.fontFamily}`;
  if (document.fonts.check(font, name)) return;
  nameFontWait = true;
  void document.fonts.load(font, name).then(fitName, () => {});
}

/** The title card's badge: the subject's hero icon, from its category's drawings file (a lazy chunk,
 * as the subject backgrounds load it). It never holds up the deal. The owner saw it arrive after the
 * card on an iPhone (2026-11-29), so: the icons of the last subjects shown are remembered and painted
 * with the card (the board the app opens on is the last one shown); a deal starts the drawings file
 * loading beside its word pool (`fetchCategory`), not after it; and the badge keeps its disc while
 * the file loads, so the name never shifts when the icon lands. The file still loads under a
 * remembered icon, which it replaces if a build redrew it. The badge goes only while the file
 * cannot load (offline), to try again on the next deal or once online, and with nothing remembered
 * it is not shown at all while offline or after the file's last try failed. Remembered markup is
 * painted only if it is an icon's (storage.ts's isIconMarkup), since any site on the origin can
 * write it. */
const badge = must('badge');
const badgeMemory = makeBadgeMemory();
let badgeFor = '';
type IconFile = { ICONS: Readonly<Record<string,string>>; HEROES: Readonly<Record<string,string>>; };
/** A category's drawings file, through the lazy route rather than a shell chunk loaded on demand,
 * which a page an update took over could no longer fetch by its old name. */
const loadBadge = retryingImport((file, query) => importLazy<IconFile>('icons', file, query));
/** Categories whose drawings file failed to load at its last try (the deal's own try, beside its word
 * pool, usually settles first), so the badge does not hold a disc open for a file that cannot come. */
const badgeFailed: Set<string> = new Set();
const importBadge = (category: string): Promise<IconFile> => loadBadge(category).then(
  (file) => { badgeFailed.delete(category); return file; },
  (err: unknown) => { badgeFailed.add(category); throw err; });
const paintBadge = (markup: string): void => { badge.innerHTML = `<svg viewBox="0 0 64 64">${markup}</svg>`; };
function showBadge(): void {
  const want = subjectId;
  if (badgeFor === want) return;
  badgeFor = want;
  const known = badgeMemory.get(want);
  const category = categoryOf(want);
  // The disc is held open only for an icon likely to come: one remembered, or a file not known to
  // fail. Otherwise an empty disc would show, then go, and the name jump back beside it.
  badge.hidden = !known && (!navigator.onLine || badgeFailed.has(category));
  if (known) paintBadge(known); else badge.replaceChildren();
  importBadge(category).then(({ ICONS, HEROES }) => {
    const markup = ICONS[HEROES[want] ?? HEROES['']];
    if (!markup) return;
    badgeMemory.put(want, markup);
    if (badgeFor !== want) return;
    badge.hidden = false;
    if (markup !== known) paintBadge(markup);
  }).catch(() => {
    if (badgeFor !== want) return;
    badgeFor = '';
    if (!known) badge.hidden = true;
  });
}
addEventListener('online', () => { if (!badge.firstChild) { badgeFor = ''; showBadge(); } });

/** The title card's label line: the subject's category and, on a level, a "Level N" tag after it. */
const levelTag = must('leveltag');
function showCategory(): void {
  els.category.textContent = categoryName;
  levelTag.textContent = levelBoard ? `Level ${levelBoard.level}` : '';
  levelTag.hidden = !levelBoard;
}

/** Time the level on screen. Finds the account already has for it go back on the board, and
 * finds the board has that the account lacks are recorded. A level the account has moved past
 * leaves an ordinary board. */
function startLevel(deal: Deal): void {
  const puzzle = state.puzzle;
  if (!puzzle) return;
  // A page loaded or dealt in the background starts the clock when it is shown, not before.
  const events = play.start(deal, puzzle.words, state.size, document.hidden);
  // A sign-out since it was dealt (before an Undo, say) is news; a level the account moved past is not.
  if (!play.playing()) { letLevelGo(play.account() ? '' : SIGNED_OUT); return; }
  const won = state.foundOrder.length === puzzle.words.length;
  addFinds(events);
  play.carry(state.foundOrder.map(w => ({ word: w, revealed: !!state.found[w].revealed })));
  if (state.foundOrder.length === puzzle.words.length) completeLevel(deal, won);
}
/** Every word of the level on the board is found, the last not by a find here while it was the
 * level: the account's finds completed it, or (`won`) it was won here while it was an ordinary
 * board, as when signed out, and its win card has been. Banked either way; only the first is a
 * solve to count and a score card to show. */
function completeLevel(deal: Deal, won: boolean): void {
  const finished = play.finish();
  // A sync can complete it with Levels open, whose saving line then waits on this save.
  if (finished) void finished.saved.then(accountChanged);
  if (won) return;
  progress.addSolve();
  if (finished) showLevelCard(finished, deal.level, paneOpen());
}

/** Put recorded finds (a level's, or a save's) on the board where the board places them,
 * reveals as reveals, skipping words already there, then redraw and save. Never raises the
 * win card: a board that comes back complete is shown as it was left.
 * @returns whether any were added */
function addFinds(events: { word: string; revealed?: boolean; }[]): boolean {
  const puzzle = state.puzzle;
  if (!puzzle) return false;
  const revealed = new Set(events.filter(e => e.revealed).map(e => e.word));
  let added = false;
  for (const { word, sel } of replaySelections(puzzle, events)) {
    if (state.found[word]) continue;
    state.found[word] = revealed.has(word) ? { sel, revealed: true } : { sel };
    state.foundOrder.push(word);
    added = true;
  }
  if (added) { renderFoundCells(els, state, state.size); pills(); list(); persist(); }
  return added;
}

/** Put the board's cells, found ones and pills on the page. styles.css sizes and places all of it
 * from --n and --min-cell, so this runs for a new board only, never on a resize. */
function render(): void {
  if (!state.puzzle) return;
  els.app.style.setProperty('--n', String(state.size));
  els.app.style.setProperty('--min-cell', String(state.minCell));
  // The word band's rows, two columns of them, and its longest word, which sizes its type to fit.
  const words = state.puzzle.words;
  els.app.style.setProperty('--rows', String(Math.ceil(words.length / 2)));
  els.app.style.setProperty('--longest', String(Math.max(...words.map(w => w.length))));
  renderGrid(els, state.puzzle, state.size);
  // renderGrid rebuilds every cell, so found-ness has to be reapplied after it.
  renderFoundCells(els, state, state.size);
  pills();
}

// How long an iPad Home Screen app's window must hold one size, short of filling the screen, to
// count as settled (a window in Split View or Stage Manager), and the longest the curtain waits.
const SETTLE_QUIET = 500, SETTLE_CAP = 1500;

let resizeFrame = 0;
/** An open pane follows the header's buttons, which a resize moves; the board needs nothing.
 * Once a frame, cancel-and-reschedule rather than a pending flag, which would latch shut for
 * good if a frame scheduled in a hidden tab were dropped. */
function onResize(): void {
  cancelAnimationFrame(resizeFrame);
  resizeFrame = requestAnimationFrame(() => {
    if (picker.isOpen()) anchorPane(els.picker);
    if (settingsPane.isOpen()) anchorPane(settings);
  });
}

const pills = () => renderPills(els, state);
/** The cells' inset inside the board's border this moment: #gridbox's --pad, which styles.css sets per
 * shape (4px on a phone held upright, 10px elsewhere), so it is read from the board, not repeated here. */
const boardPad = (): number => parseFloat(getComputedStyle(els.gridbox).getPropertyValue('--pad')) || 0;
/** The board's cell size this moment, read from the board: styles.css sizes it, --pad inside the border. */
const cellSize = (): number => (els.gridbox.clientWidth - 2 * boardPad()) / state.size;
function list(): void {
  if (!state.puzzle) return;
  renderList(els, state.puzzle, state, justFound);
  revealBtn.disabled = state.foundOrder.length === state.puzzle.words.length;
}

let missTimer = 0;
/** Briefly show the attempted selection as a red miss pill, then clear it. */
function flashMiss(s: Selection): void {
  // A second miss restarts the clock, or the first one's timer would cut the second short.
  clearTimeout(missTimer);
  state.miss = s;
  pills();
  missTimer = setTimeout(() => { state.miss = null; pills(); }, 400);
}

function cellXY(e: PointerEvent): { fx: number; fy: number; } {
  // The cells sit inside the board's border; the rect's edge is the border's.
  const gb = els.gridbox, r = gb.getBoundingClientRect(), cell = cellSize(), pad = boardPad();
  return {
    fx: (e.clientX - r.left - gb.clientLeft - pad) / cell - 0.5,
    fy: (e.clientY - r.top - gb.clientTop - pad) / cell - 0.5,
  };
}
const clampI = (v: number): number => Math.max(0, Math.min(state.size - 1, Math.round(v)));

// Only the primary pointer's left button drags: a resting thumb or a right-click would
// otherwise re-anchor or end a drag the first finger is still tracing.
els.gridbox.addEventListener('pointerdown', (e) => {
  if (!state.puzzle || !e.isPrimary || e.button !== 0) return;
  els.gridbox.setPointerCapture(e.pointerId);
  const p = cellXY(e), x = clampI(p.fx), y = clampI(p.fy);
  state.drag = { x, y };
  state.sel = { x0: x, y0: y, x1: x, y1: y };
  pills();
});

els.gridbox.addEventListener('pointermove', (e) => {
  if (!state.drag || !e.isPrimary) return;
  const p = cellXY(e), r = snap(state.drag.x, state.drag.y, p.fx, p.fy, state.size);
  if (!state.sel || state.sel.x1 !== r.x1 || state.sel.y1 !== r.y1) {
    state.sel = { x0: state.drag.x, y0: state.drag.y, x1: r.x1, y1: r.y1 };
    pills();
  }
});

/** Record a found word and play everything that follows: cells, burst, glow, strike, save,
 * and the win card if it was the last. Shared by a drag and by Reveal. */
function claim(hit: string, s: Selection, revealed: boolean = false): void {
  // A local, so the narrowing survives into the win timer's closure, the same reason
  // effects.ts aliases `ac`.
  const puzzle = (state.puzzle as Puzzle);
  state.found[hit] = revealed ? { sel: s, revealed } : { sel: s };
  state.foundOrder.push(hit);
  if (levelBoard && !play.account()) letLevelGo(SIGNED_OUT);
  const level = levelBoard;
  if (level) play.note(hit, revealed);
  renderFoundCells(els, state, state.size);
  const won = state.foundOrder.length === puzzle.words.length;
  if (won) progress.addSolve();
  // Banked at the find, not when the card shows: a reload in between must not lose the level.
  const finished = won && level ? play.finish() : null;
  if (!prefersReducedMotion()) burst(els.fx, s, won ? 90 : 34, cellSize(), boardPad(), confettiColors());
  if (cfg.get().sound) pop(won);
  if (cfg.get().vibrate) navigator.vibrate?.(won ? [30, 50, 90] : 18);
  // Glow, then strike through. The timer only clears if `hit` is still the one
  // glowing; a second find resets justFound and that word's own timer strikes it.
  if (prefersReducedMotion()) {
    justFound = null;
  } else {
    justFound = hit;
    setTimeout(() => { if (justFound === hit) { justFound = null; list(); } }, GLOW_MS);
  }
  list();
  persist();
  // newPuzzle() cancels state.winTimer before replacing state.puzzle, so by the time
  // this fires `puzzle` is still the one that was just won.
  if (won) state.winTimer = setTimeout(() => {
    state.winTimer = null;
    const covered = paneOpen();
    // Unless signed out since the find: the score card went with the account.
    if (finished && level && levelBoard === level) { showLevelCard(finished, level.level, covered); return; }
    els.winmsg.textContent = 'You found every ' + cap(puzzle.name) + ' word.';
    // Written here rather than in the markup so the live region is empty until there is
    // something to announce. The count is the only number shown anywhere — no
    // fractions, which are what turn a record into a target.
    const n = progress.get().puzzles;
    const counting = !covered && startAutoNext();
    els.winstats.textContent = `${n} ${n === 1 ? 'puzzle' : 'puzzles'} solved`;
    // One announcement, including the countdown, rather than a live digit every second.
    // Visually hidden: the countdown row already shows it.
    if (counting) {
      const sr = document.createElement('span');
      sr.className = 'sr';
      sr.textContent = `. Next puzzle in ${AUTO_NEXT_MS / 1000} seconds.`;
      els.winstats.appendChild(sr);
    }
    renderSolvedShape(els, state, state.size);
    els.win.style.display = 'flex';
    if (!covered) winbtn.focus({ preventScroll: true });
  }, 700);
}

/** Reveal a word: find one of the words still hidden, at random, as if the player had. */
function revealWord(): void {
  const puzzle = state.puzzle;
  if (!puzzle || state.drag) return;
  const left = puzzle.placements.filter(p => !state.found[p.word]);
  if (!left.length) return;
  const p = left[Math.floor(Math.random() * left.length)];
  hideToast();   // like any move on the board, this accepts a one-click deal
  claim(p.word, spanOf(p), true);
  pills();
}

function endDrag(): void {
  if (!state.drag) return;
  state.drag = null;
  if (!state.sel || !state.puzzle) { state.sel = null; pills(); return; }
  const s = state.sel;
  const hit = matchWord(state.puzzle.placements, state.found, state.size, s);
  state.sel = null;
  if (hit) {
    claim(hit, s);
  } else if (!(s.x0 === s.x1 && s.y0 === s.y1)) {
    // A plain tap's 1-cell selection can never match, so it is not a miss.
    flashMiss(s);
  }
  pills();
}
els.gridbox.addEventListener('pointerup', (e) => { if (e.isPrimary) endDrag(); });
const revealBtn = (must('reveal') as HTMLButtonElement);
revealBtn.addEventListener('click', revealWord);
// A gesture the browser took over is dropped, not judged: it is not a release.
els.gridbox.addEventListener('pointercancel', (e) => {
  if (!e.isPrimary || !state.drag) return;
  state.drag = null; state.sel = null; pills();
});

/** Say why a deal failed, in the one place a subject name would otherwise sit. Shared by
 * every caller that can hit a rejected load, so a failure reads identically wherever it
 * happens. */
function reportLoadFailure(err: unknown): void {
  const offline = err instanceof SubjectLoadError && err.reason === 'unavailable';
  // Recorded here as well as in fetchCategory: restore() and every loadSubject call reach
  // the loader without it, and a failure there used to be shown and then forgotten.
  // Only 'unavailable' — 'unknown' means an id nothing offers anyway.
  if (offline) unavailableCategories.add(categoryOf(err.id));
  els.subject.textContent = offline ? 'Offline' : 'Unavailable';
  els.category.textContent = '';
}

// Category ids whose module has failed to load this session. One shared record, read by
// newGame's random draw and by the picker's `isUnavailable`, so the win card — which
// bypasses the dialog entirely — still never repeats a draw already proven to fail.
const unavailableCategories: Set<string> = new Set();

/** loadCategory, recorded: a failure marks the category unavailable, and a success clears
 * that (cache warmed, network back; the loader retries on a fresh URL so this can happen)
 * and notes its size. Every deal goes through here: boot's, newGame's and a level's. */
async function fetchCategory(id: string): Promise<import('./subjects.js').CategoryData> {
  // The badge's drawings file, loading beside the word pool rather than after the deal. showBadge
  // reports its failure; this one need not.
  importBadge(id).catch(() => {});
  try {
    const cat = await loadCategory(id);
    unavailableCategories.delete(id);
    // A category's size is only knowable once its module is imported, and importing all 25
    // to label a dropdown would defeat loading word pools only when played (they are lazy
    // chunks, cached on first use). Learning it on load is enough, and it persists: a category can only be
    // completed by playing it, and playing it loads it.
    progress.noteSize(cat.id, cat.subjectIds.length);
    return cat;
  } catch (err) {
    unavailableCategories.add(id);
    throw err;
  }
}

/** A fresh subject is a player-facing surprise, so it stays on Math.random() rather than
 * the seeded sequence: `?seed=` pins the puzzle you land on, not every one after. It also
 * gets a fresh seed, or newPuzzle would reproduce the same choices verbatim.
 * @param categoryId restrict the pick to one category
 * @param stillWanted checked after the loads, before dealing: a win-card
 *   deal the player has since moved on from must not replace their board, or record a draw
 * @returns whether it dealt */
async function newGame(categoryId?: string|null, stillWanted: () => boolean = () => true): Promise<boolean> {
  // The exclusion narrows the RANDOM draw only; an explicit categoryId is attempted
  // regardless. Falls back to the full catalog if everything is somehow marked bad.
  const candidates = CATEGORIES.filter(c => !unavailableCategories.has(c.id));
  const drawPool = candidates.length ? candidates : CATEGORIES;
  const id = categoryId ?? drawPool[Math.floor(Math.random() * drawPool.length)].id;
  const cat = await fetchCategory(id);
  // Least-seen first, still avoiding the subject already on screen. This generalises the
  // filter that used to live here: chooseSubject drops `current` last and only when
  // something else remains, so it can never empty the pool and dead-end.
  const seen = new Map(cat.subjectIds.map(s => [s, progress.coverage(s)]));
  const pick = chooseSubject(cat.subjectIds, seen, subjectId ?? null,
    progress.get().favourLeastSeen, Math.random);
  const subject = await loadSubject(pick);
  if (!stillWanted()) return false;
  newPuzzle(Date.now() >>> 0, subject, shapeFor());
  return true;
}
/** Deal the account's level: the one in progress, else the next. No coverage bag, so every
 * device deals one level the same board at one size. Rejects as newGame does.
 * @returns whether it dealt; null when there is no level to deal, as when
 *   the session lapsed before or during the deal */
async function dealLevel(stillWanted: () => boolean = () => true): Promise<boolean|null> {
  const deal = await play.deal(CATEGORIES.map(c => c.id), fetchCategory, cfg.get().difficulty);
  if (!deal) return null;
  const subject = await loadSubject(deal.subject);
  if (!stillWanted()) return false;
  // A level already started goes back on its own board, whatever Board says now, unless this
  // device cannot deal that one: then it starts over on this device's.
  const shape = shapeOf(deal.size) ?? shapeFor();
  newPuzzle(deal.seed, subject, shape, false, levelPuzzle(deal, subject, shape), deal);
  startLevel(deal);
  return true;
}
// What New game and Settings cover: inert while either is open, as their aria-modal says, so
// Tab and a screen reader stay inside the pane.
const behindPanes = [els.app, els.win, must('toast')];
// The dock's Levels key: the account's level once it is known, hidden while levels are off.
const levelKey = must('levelbtn'), levelKeyLabel = (levelKey.querySelector('.keylabel') as HTMLElement);
// newGame rejects when a category cannot be fetched; the picker catches that to keep
// itself open, so the rejection must survive rather than being swallowed here.
const picker = makePicker({
  behind: behindPanes,
  onClose: paneClosed,
  root: els.picker,
  heading: must('picker-title'),
  select: (must('picker-select') as HTMLSelectElement),
  warning: must('picker-warning'),
  error: must('picker-error'),
  start: must('picker-start'),
  cancel: must('picker-cancel'),
  categories: CATEGORIES,
  isUnavailable: (id) => unavailableCategories.has(id),
  isComplete: (id) => progress.isComplete(id),
  onStart: async (categoryId) => { await newGame(categoryId); },
  opener: must('catbtn'),
  levels: {
    enabled: () => play.enabled,
    opener: levelKey,
    render: (host) => renderLevels(host, play, {
      difficulty: cfg.get().difficulty,
      onSignIn: openSignIn,
      onRetry: () => { void play.sync().then(afterSync); },
      onSignOut: signedOut,
    }),
    onLevel: async () => { if (await dealLevel() === null) throw new Error('signed out'); },
  },
});
// Where Settings is a full-screen page rather than a card. Must match styles.css.
const SETTINGS_PAGE = '(max-width:599px), (max-height:420px)';
/** On a wide screen a pane opens beside the dock's column, which in landscape is the rail rather
 * than the window's edge: Settings drops from under the title card, New game from the dock, rising
 * above it where the dock is low on the screen. Phones keep the CSS sheets, and a short landscape
 * screen keeps its CSS top offset. */
function anchorPane(pane: HTMLElement): void {
  pane.style.paddingRight = pane.style.paddingTop = pane.style.paddingBottom = '';
  delete pane.dataset.rise;
  const card = pane.id === 'settings' ? (pane.firstElementChild as HTMLElement) : null;
  if (card) card.style.maxHeight = '';
  // Queried fresh: WebKit reports a stored MediaQueryList's previous state inside resize.
  if (innerWidth < 600 || (card && matchMedia(SETTINGS_PAGE).matches)) return;
  const r = must(card ? 'hdr' : 'bar').getBoundingClientRect();
  pane.style.paddingRight = Math.max(8, innerWidth - r.right) + 'px';
  if (innerHeight > 420) {
    if (r.top < innerHeight / 2) {
      let top = r.bottom + 8;
      if (card) {
        // A short laptop: Settings rises over the title card as far as it must to show whole,
        // rather than scroll. Its height reads 0 while closed, so openSettings anchors it once open.
        const need = card.scrollHeight;
        if (need > innerHeight - top - 8) top = Math.max(8, innerHeight - 8 - need);
        card.style.maxHeight = (innerHeight - top - 8) + 'px';
      }
      pane.style.paddingTop = top + 'px';
    }
    else { pane.dataset.rise = ''; pane.style.paddingBottom = (innerHeight - r.top + 8) + 'px'; }
  }
}
/** New game, on its category list or, from the Levels key, on the account and its level. */
function openPicker(side: 'category'|'levels' = 'category'): void {
  hideToast();   // an Undo must never restore over a board dealt from the pane
  quickGen++;    // nor a one-click deal still loading land over it
  cancelAutoNext();
  dealGen++;
  anchorPane(els.picker);
  picker.open(progressAtStake(), side);
}
function openLevels(): void {
  // A save that failed is tried again when the player looks. One merely waiting is not: it goes when
  // the level is left or the page hidden, and a deal from here is what hears its answer.
  const st = play.status();
  if (st.signedIn && st.error) void play.sync().then(afterSync);
  openPicker('levels');
}
/** Whether a new deal would throw finds away: those on the board showing or, with none showing,
 * those in a save still waiting for the network. A level keeps its finds when left. */
function progressAtStake(): boolean {
  const p = state.puzzle;
  if (p) return !levelBoard && state.foundOrder.length > 0 && state.foundOrder.length < p.words.length;
  const saved = store.load();
  return !!saved && saved.found.length > 0 && saved.found.length < saved.count
    && !play.resumable(saved.subjectId, saved.seed, saved.size);
}
must('catbtn').addEventListener('click', () => openPicker());
levelKey.addEventListener('click', openLevels);
// ---- The win card's countdown ----
const winnext = must('winnext'), wincount = must('wincount'), winbtn = must('winbtn');
const wincard = must('wincard'), wintitle = must('wintitle');
let autoTimer: ReturnType<typeof setInterval>|null = null;
// The score card while the win card is a level's. It runs its own countdown, until cancel().
let levelCard: import('./scorecard.js').Playback|null = null;
// Bumped whenever the player moves on from the win card (closes it, opens a pane, or starts
// another deal). A win-card deal still loading checks it and quietly drops its result.
let dealGen = 0;
// The generation of the win card's deal in flight, so a tap on Play as the countdown fires (or a
// double tap) deals once, not twice. A bump of dealGen drops that deal and frees Play at once.
let dealingGen = -1;
const LOAD_FAILED = "Couldn't load a new game. Check your connection.";

/** @returns whether the win card is up */
function winShown(): boolean { return els.win.style.display === 'flex'; }
/** @returns whether New game or Settings is open over the board */
function paneOpen(): boolean { return picker.isOpen() || settingsPane.isOpen(); }

function cancelAutoNext(): void {
  if (autoTimer) { clearInterval(autoTimer); autoTimer = null; }
  levelCard?.hold();
  winnext.hidden = true;
  winnext.classList.remove('run');
  // The announcement was of a deal that is no longer coming.
  els.winstats.querySelector('.sr')?.remove();
}
/** Deal from the win card: the Play button and the countdown share this exactly, and a level's
 * Next level and countdown likewise. @param level the account's next level */
function advance(level: boolean = false): void {
  if (dealingGen === dealGen) return;
  cancelAutoNext();
  quickGen++;   // the latest deal asked for wins: a one-click one still loading gives way
  const gen = dealingGen = ++dealGen;
  const wanted = (): boolean => gen === dealGen;
  const card = levelCard;
  // Dropped because a pane opened over the card while it loaded: its Next works again.
  const rearm = () => { if (card && card === levelCard && winShown()) card.rearm(); };
  (async () => {
    const dealt = level ? await dealLevel(wanted) : null;
    if (dealt !== null) return dealt;
    // Signed out since the level was won, as when the session lapsed: an ordinary game instead.
    const random = await newGame(null, wanted);
    if (random && level && !play.account()) showToast("You're signed out, so this is a random game.", false);
    return random;
  })().then((dealt) => {
    if (!dealt) rearm();
  }).catch(() => {
    // The player has moved on, so this failure is not news; a card still up can try again.
    if (gen !== dealGen) { rearm(); return; }
    // newGame rejects before newPuzzle runs, so the solved board and the card are still up with
    // nothing saying the tap did nothing. The board stays, so the toast says it, as New game's does.
    hideWin();
    showToast(LOAD_FAILED, false);
  }).finally(() => { if (dealingGen === gen) dealingGen = -1; });
}
/** Start counting down, unless the player turned it off or is looking elsewhere.
 * Timed from a deadline rather than by counting ticks, so a throttled timer cannot drift.
 * @returns whether it started */
function startAutoNext(): boolean {
  cancelAutoNext();
  if (!cfg.get().autoNext || document.hidden || paneOpen()) return false;
  const deadline = performance.now() + AUTO_NEXT_MS;
  wincount.textContent = String(AUTO_NEXT_MS / 1000);
  winnext.hidden = false;
  void winnext.offsetWidth;   // restart the drain animation from full
  winnext.classList.add('run');
  autoTimer = setInterval(() => {
    const left = Math.ceil((deadline - performance.now()) / 1000);
    if (left <= 0) { advance(); return; }
    if (wincount.textContent !== String(left)) wincount.textContent = String(left);
  }, 200);
  return true;
}
function hideWin(): void {
  cancelAutoNext();
  dealGen++;
  // Hiding the focused Play button would drop focus to <body>; give it to New game.
  if (els.win.contains(document.activeElement)) newbtn.focus({ preventScroll: true });
  els.win.style.display = 'none';
  levelCard?.cancel();
  levelCard = null;
  clearLevelWin(wincard, wintitle);
}
/** The win card as a level's score card. The setting and an open pane decide its countdown, as
 * they do the plain card's. */
function showLevelCard(f: Finish, level: number, covered: boolean): void {
  els.win.style.display = 'flex';
  levelCard = showLevelWin(wincard, wintitle, level, f, {
    reduceMotion: prefersReducedMotion(),
    countdownMs: cfg.get().autoNext && !covered && !document.hidden ? undefined : 0,
    focus: !covered,
    onNext: () => advance(true),
  });
}
winbtn.addEventListener('click', () => advance());

// ---- One-click New game, with Undo ----
const toast = must('toast'), toastMsg = must('toast-msg'), toastLive = must('toast-live');
const toastUndo = must('toast-undo'), newbtn = must('newbtn');
const UNDO_MS = 6000;
/** bg and style: the board's Random picks. */
export type Snapshot = {puzzle:Puzzle, found:State['found'], foundOrder:string[], seed:number,
  subjectId:string, size:number, minCell:number, category:string, level:Deal|null, bg:string, style:string};
/**
 * A board exactly as it stood, held in memory.
 */
let undoSnap: Snapshot|null = null;
let toastTimer: ReturnType<typeof setTimeout>|null = null;
// Its own generation and guard, apart from the win card's: closing a pane or pressing
// Escape must not cancel a deal the player asked for with this button. quickDealingGen is the
// one in flight, so a bump of quickGen drops that deal and frees the button at once.
let quickGen = 0;
let quickDealingGen = -1;

function snapshot(): Snapshot|null {
  const p = state.puzzle;
  if (!p) return null;
  return { puzzle: p, found: { ...state.found }, foundOrder: [...state.foundOrder], seed: currentSeed,
    subjectId, size: state.size, minCell: state.minCell, category: categoryName, level: levelBoard, bg: boardBg, style: boardStyle };
}
/** Put a snapshot back as the live board, without regenerating it. */
function reinstate(snap: Snapshot): void {
  showBoard(snap);
  if (levelBoard) startLevel(levelBoard);
}
function armToastTimer(): void {
  if (toastTimer) clearTimeout(toastTimer);
  // Under an open pane a toast is neither seen nor reachable, so it waits there for paneClosed().
  toastTimer = setTimeout(() => { toastTimer = null; if (!paneOpen()) hideToast(); }, UNDO_MS);
}
/** A toast the pane covered gets its full time now that it can be seen. */
function paneClosed(): void {
  if (!toast.hidden) armToastTimer();
}
function showToast(msg: string, undoable: boolean): void {
  toastMsg.textContent = msg;
  toastUndo.hidden = !undoable;
  toast.hidden = false;
  // The live region is outside the toast and always rendered, so it exists before the
  // message does (ARIA22), the same reason #winstats ships empty.
  toastLive.textContent = undoable ? `${msg} Undo available.` : msg;
  armToastTimer();
}
function hideToast(): void {
  if (toastTimer) { clearTimeout(toastTimer); toastTimer = null; }
  undoSnap = null;
  // Never hide the element that has focus; hand it to the control that raised the toast.
  if (toast.contains(document.activeElement)) newbtn.focus();
  toast.hidden = true;
  toastMsg.textContent = '';
  toastLive.textContent = '';
}
/** Deal a random game now. A board in progress is not asked about first; it is kept for
 * Undo instead, so the common case stays one click and a misclick costs one more. */
function quickDeal(): void {
  if (quickDealingGen === quickGen) return;
  // A save still waiting for the network has no board to keep for Undo, so New game asks first.
  if (!state.puzzle && progressAtStake()) { openPicker(); return; }
  // A second press on a board still untouched keeps the first offer, rather than losing
  // the board that one was protecting.
  const carried = undoSnap;
  hideToast();
  cancelAutoNext();
  dealGen++;   // a deal the win card started gives way to this one
  const gen = quickDealingGen = ++quickGen;
  let snap: Snapshot|null = null;
  newGame(null, () => {
    if (gen !== quickGen) return false;
    // Taken as the deal lands, not at the click, so finds made during a slow load count.
    const p = state.puzzle, n = state.foundOrder.length;
    snap = !p || n === 0 ? carried : n < p.words.length ? snapshot() : null;
    return true;
  }).then((dealt) => {
    if (dealt && snap) { undoSnap = snap; showToast('New game dealt.', true); }
  }).catch((err) => {
    if (gen !== quickGen) return;
    // A board is still on screen and playable; say so in the toast, not by renaming it. An Undo
    // this press took over still stands: the board it keeps is not saved anywhere else.
    if (!state.puzzle) { reportLoadFailure(err); return; }
    undoSnap = carried;
    showToast(LOAD_FAILED, !!carried);
  }).finally(() => { if (quickDealingGen === gen) quickDealingGen = -1; });
}
newbtn.addEventListener('click', quickDeal);
toastUndo.addEventListener('click', () => {
  const snap = undoSnap;
  newbtn.focus();
  hideToast();
  if (snap) { quickGen++; reinstate(snap); }
});
// Hold the offer while someone is reaching for it.
toast.addEventListener('pointerenter', () => { if (toastTimer) clearTimeout(toastTimer); });
toast.addEventListener('focusin', () => { if (toastTimer) clearTimeout(toastTimer); });
toast.addEventListener('pointerleave', () => { if (!toast.hidden && !toast.contains(document.activeElement)) armToastTimer(); });
toast.addEventListener('focusout', (e) => { if (!toast.hidden && !toast.contains((e.relatedTarget as Node|null))) armToastTimer(); });
// The first move on the new board means the player has accepted it.
els.gridbox.addEventListener('pointerdown', () => { if (!toast.hidden) hideToast(); });
must('winstay').addEventListener('click', () => { cancelAutoNext(); winbtn.focus(); });
els.winclose.addEventListener('click', hideWin);
els.win.addEventListener('click', (e) => { if (e.target === els.win) hideWin(); });
// A service-worker update has taken over this page since it loaded (set at the bottom).
let updated = false;
/** Nothing is up that a reload would drop: a pane, the win card, or a toast and its Undo. */
const reloadable = (): boolean => !paneOpen() && !winShown() && !state.winTimer && toast.hidden;
// Cancel rather than pause: a player coming back to the tab should find the board they
// left, not one dealt behind their back. Play is still there. A level's clock stops while
// the page is hidden, and saving it then lets another device carry on.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    cancelAutoNext();
    const saved = levelBoard ? play.pause() : Promise.resolve();
    // Reloaded out of sight, as an evicted app is, once the level's save has landed. Without the
    // query, which would deal its pinned subject over the board saved.
    if (updated && reloadable()) void saved.finally(() => { if (document.hidden && reloadable()) location.replace(location.pathname); });
    return;
  }
  if (levelBoard && play.account()) play.resume();
  catchUp();
});
/** Another device may have played on meanwhile: read the cloud before this one saves over it.
 * A session that lapsed while the page was away (a save was refused) says so on the board. */
function catchUp(): void {
  if (play.account()) void play.sync().then(afterSync);
  else if (levelBoard) afterSync();
}

// appearance.ts owns the preference and resolves it onto <html>; this callback is the
// page-shaped half. The status-bar colour is read back off the resolved look rather than
// duplicated here, so a colour edit has exactly one home.
const themeColorMeta = document.querySelector('meta[name="theme-color"]');
const settings = must('settings');
// Safari there never offers to install, so Settings says how until it is installed.
must('settings-install').hidden = STANDALONE !== false;
// Its Sign in page opens from the Levels key, which then reads expanded and takes focus back.
const settingsPane = makePane({ root: settings, heading: must('settings-title'), opener: [els.appearance, levelKey], behind: behindPanes, onClose: paneClosed });
const leastBox = (must('settings-least-box') as HTMLInputElement);
// Vibration is a no-op where unsupported (iOS Safari, most desktops); do not offer it there.
if (!('vibrate' in navigator)) must('settings-vibrate').hidden = true;
// This screen's own board is the compact one, so Board has no choice to offer: Large is never
// dealt here, and Auto and Compact are the same board.
if (PRESET === PRESETS.compact) for (const el of settings.querySelectorAll('.boardopt')) (el as HTMLElement).hidden = true;
/** The browser chrome takes the ground colour. Skipped while no stylesheet applies (WebKit
 * holds it back at boot), when --bg reads empty; boot() calls it again once it is live. */
function syncThemeColor(): void {
  const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
  if (themeColorMeta && bg) themeColorMeta.setAttribute('content', bg);
}
// One background runs at a time, behind the whole page.
const backdrop = makeBackdrop();
const bgHost = must('bg');
/** The look's six confetti colours, read from the stylesheet so they follow the theme; the
 * subject backgrounds draw in them too. */
function confettiColors(): string[] {
  const root = getComputedStyle(document.documentElement);
  return [1, 2, 3, 4, 5, 6].map(i => root.getPropertyValue(`--confetti-${i}`).trim());
}
/** The background showing for the current deal: the mode's choice, and under Random the board's own pick. */
function shownBg(): string {
  const s = cfg.get();
  return s.bgmode === 'random' && boardBg ? boardBg : resolveBackground(s.bgmode, s.art, appearance.getTheme(), currentSeed);
}
/** The background Subject motion last ran, and for which subject: the subject alone picks it. */
let motionScene = { subject: '', id: '' };
/** Run the background showing for the current deal. */
function showBackdrop(): void {
  const id = shownBg(), pref = appearance.get();
  syncBg();
  // The glass this background needs in this flavour, which over most is far less than the look's.
  // The old one stops at once and the new one draws once loaded, so the two never meet under it.
  // Subject motion runs another background, whose glass it takes once that has started; until
  // then, '' leaves the look's own, which holds over every background.
  const glass = (bg: string) => { for (const [k, v] of glassVars(bg, pref)) document.documentElement.style.setProperty(k, v); };
  glass(id !== 'motion' ? id : motionScene.subject === subjectId ? motionScene.id : '');
  if (!subjectId) return;   // nothing dealt yet; the deal calls again
  const dealt = subjectId;
  // Its own ground and colours in the theme's flavour, a dark night or a light day, whatever the
  // theme's palette. Subject motion paints its motion's ground.
  const look = lookOf(id, pref);
  void backdrop.show(id, bgHost, {
    colors: [...look.colors], dark: look.dark, reducedMotion: prefersReducedMotion(),
    ground: id === 'motion' ? undefined : look.ground, lookOf: (i) => lookOf(i, pref),
    subject: subjectId, seed: currentSeed,
    onScene: (scene) => { motionScene = { subject: dealt, id: scene }; glass(scene); },
  });
}
globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').addEventListener?.('change', showBackdrop);
// The Theme page: the Dark mode switch, and a swatch per theme, its light half and its dark half
// each a miniature of the game in that look. The stylesheet never changes under a running page,
// so a look's tokens are read once: the row's on first need, the rest on the page's first open.
const lookTiles = must('theme-tiles'), lookNow = must('settings-theme-now');
const darkBoxes = [...settings.querySelectorAll('input.darkswitch')] as HTMLInputElement[];
lookTiles.innerHTML = lookTilesMarkup();
const swatchVars = new Map<string,string>();
/** A theme's two looks' tokens, kept once the stylesheet has given them (WebKit holds it back at boot). */
function swatchOf(...themes: string[]): void {
  const want = themes.filter(t => !swatchVars.has(`${t}/light`));
  if (!want.length) return;
  for (const [look, v] of readLooks(document.documentElement, getComputedStyle, want)) {
    if (/--bg:[^;]/.test(v)) swatchVars.set(look, v);
  }
}
function fillPreviews(): void {
  swatchOf(...THEMES);
  for (const half of lookTiles.querySelectorAll('[data-look]')) {
    half.querySelector('.mini')?.setAttribute('style', swatchVars.get((half as HTMLElement).dataset.look ?? '') ?? '');
  }
}
/** The Theme row's summary, the checked half and the Dark mode switch. */
function syncLook(theme: string, pref: string): void {
  swatchOf(theme);
  lookNow.innerHTML = lookSummaryMarkup(theme, swatchVars.get(`${theme}/light`) ?? '', swatchVars.get(`${theme}/dark`) ?? '');
  const on = (lookTiles.querySelector(`input[value="${theme}/${pref}"]`) as HTMLInputElement|null);
  if (on) on.checked = true;
  for (const box of darkBoxes) box.checked = pref === 'dark';
}
// The Background page: the mode, and under Manual a dropdown of every background.
const bgManual = must('bg-manual'), bgNow = must('settings-bg-now'), bgNote = must('bgmode-note');
bgManual.innerHTML = manualMarkup();
const bgDrop = must('bgdrop'), bgMenu = must('bgmenu'), bgPickNow = must('bgnow');
/** The Background row's summary, the note on the mode, and under Manual the dropdown and its
 * menu's checked option. */
function syncBg(): void {
  const s = cfg.get(), id = shownBg();
  bgNow.innerHTML = summaryMarkup(id, s.bgmode);
  bgNote.textContent = modeNote(s.bgmode, id);
  bgManual.hidden = s.bgmode !== 'manual';
  if (bgManual.hidden) closeBgMenu(false);
  bgPickNow.innerHTML = dropMarkup(s.art);
  const on = bgMenu.querySelector(`input[value="${s.art}"]`);
  if (on instanceof HTMLInputElement) on.checked = true;
}
/** Close the menu, if open, and focus its dropdown when `refocus`. */
function closeBgMenu(refocus: boolean = true): void {
  if (bgDrop.getAttribute('aria-expanded') !== 'true') return;
  bgDrop.setAttribute('aria-expanded', 'false');
  bgMenu.hidden = true;
  if (refocus) bgDrop.focus({ preventScroll: true });
}
/** Open the menu with focus on its checked option. */
function openBgMenu(): void {
  bgDrop.setAttribute('aria-expanded', 'true');
  bgMenu.hidden = false;
  const on = (bgMenu.querySelector('input:checked') as HTMLElement|null);
  on?.focus({ preventScroll: true });
  // The menu's top, then its pick, which a long one-column menu can hold below the fold.
  bgMenu.scrollIntoView?.({ block: 'nearest' });
  on?.closest('.bgtile')?.scrollIntoView?.({ block: 'nearest' });
}
bgManual.addEventListener('click', (e) => {
  if (e.target instanceof Element && e.target.closest('#bgdrop')) {
    if (bgDrop.getAttribute('aria-expanded') === 'true') closeBgMenu(); else openBgMenu();
    return;
  }
  if (!(e.target instanceof HTMLInputElement && e.target.name === 'bg')) return;
  pickBg(e.target.value);
  // A pick by pointer closes its menu; the arrow keys move through it.
  if (e instanceof MouseEvent && e.detail > 0) closeBgMenu();
});
// Escape closes an open menu rather than the pane; Enter on an option closes it too.
bgManual.addEventListener('keydown', (e) => {
  const inMenu = e.target instanceof HTMLInputElement && e.target.name === 'bg';
  if (!(e.key === 'Escape' || (e.key === 'Enter' && inMenu)) || bgDrop.getAttribute('aria-expanded') !== 'true') return;
  e.preventDefault();
  e.stopPropagation();
  closeBgMenu();
});
/** A pick in the menu shows, under Manual. */
function pickBg(id: string): void {
  const s = cfg.get();
  if (s.bgmode === 'manual' && s.art === id) return;
  cfg.set('art', id);
  changeSetting('bgmode', 'manual');
}
const appearance = makeAppearance({
  onApply(mode, theme) {
    syncLook(theme, mode);
    syncThemeColor();
    showBackdrop();   // Theme mode follows the theme
  },
});
appearance.start();
const bgPage = makeSubpage({
  card: must('settingscard'), page: must('settings-bgpage'), row: must('settings-bg'), back: must('bg-back'), name: 'background',
  // The title, not the mode: focusing a select from a tap opens it at once on an iPhone.
  onOpen: () => closeBgMenu(false), focus: () => must('bg-title'),
});
// The Style page: a card per style, each a word found in that style by the board's own rules.
const styleTiles = must('style-tiles'), styleNow = must('settings-style-now');
styleTiles.innerHTML = styleTilesMarkup();
/** The Style row's summary and the checked card. */
function syncStyle(): void {
  const s = cfg.get().style;
  styleNow.innerHTML = styleSummaryMarkup(s, document.documentElement.dataset.style ?? STYLES[0]);
  const on = styleTiles.querySelector(`input[value="${s}"]`);
  if (on instanceof HTMLInputElement) on.checked = true;
}
const stylePage = makeSubpage({
  card: must('settingscard'), page: must('settings-stylepage'), row: must('settings-style'), back: must('style-back'), name: 'style',
});
const lookPage = makeSubpage({
  card: must('settingscard'), page: must('settings-themepage'), row: must('settings-theme'), back: must('theme-back'), name: 'theme',
  // The checked swatch, never the Dark mode switch above it.
  onOpen: fillPreviews, focus: () => lookTiles.querySelector('input:checked'),
});
// ---- The account ----
// The account lives in the Levels dialog; its Sign in page is a page of Settings, opened from there.
const signInHost = must('signin-form');
// Signing in from Levels goes back to Levels once signed in, unless Settings was closed meanwhile.
let signInFromLevels = false;
// The Levels side's Sign in key is in a dialog that is closed while the page shows, so the page has
// no row of its own; Back goes back to Levels.
const signInPage = makeSubpage({
  card: must('settingscard'), page: must('settings-signinpage'), row: () => null,
  back: must('signin-back'), name: 'signin',
  onOpen: () => { renderSignIn(signInHost, play, { onDone: signedIn }); },
  focus: () => signInHost.querySelector('input'),
  onBack: () => { closeSettings(); openLevels(); },
});
/** The Levels key's label: the account's level once it is known, else "Levels". Its accessible name
 * is the label, so a voice command for what shows works (WCAG 2.5.3). */
function syncLevelKey(): void {
  levelKey.hidden = !play.enabled;
  const s = play.status();
  const text = s.signedIn && s.level ? `Level ${s.level}` : 'Levels';
  levelKeyLabel.textContent = text;
  levelKey.setAttribute('aria-label', text);
}
/** The account or its saving changed: the Levels key and an open Levels dialog follow it. */
function accountChanged(): void {
  syncLevelKey();
  picker.refresh();
}
/** Settings, at its sign-in page, opened from Levels. */
function openSignIn(): void {
  openSettings(levelKey);
  signInFromLevels = true;
  signInPage.open();
}
function signedIn(): void {
  afterSync();   // Levels may have opened over the sign-in while it was in flight
  if (signInFromLevels) { closeSettings(); openLevels(); return; }   // closing clears the flag
  signInPage.close();
}
/** The board stays, as an ordinary one; a level's score card goes with the account. */
function signedOut(): void {
  if (levelBoard) letLevelGo('');
  if (wincard.dataset.level) hideWin();
  accountChanged();
}
/** After the account's progress changed under the board: link the board to the level it is,
 * pick up finds another device made on it, or let it go once the account is past it.
 * Not while the win card shows, or waits to: that board is done. */
function reconcileLevel(): void {
  const puzzle = state.puzzle;
  if (!puzzle || winShown() || state.winTimer) return;
  if (levelBoard && (!play.account() || !play.playing())) {
    // A level won here was banked at its last find, so letting it go then is no news.
    const solved = state.foundOrder.length === puzzle.words.length;
    letLevelGo(solved ? '' : !play.account() ? SIGNED_OUT : LET_GO[play.lost(levelBoard)]);
    return;
  }
  if (!levelBoard) {
    const deal = subjectId ? play.resumable(subjectId, currentSeed, state.size) : null;
    // A notice that the board stopped being a level is wrong from here; an Undo offer is not.
    if (deal) { levelBoard = deal; showCategory(); if (toastUndo.hidden) hideToast(); startLevel(deal); }
    return;
  }
  // Finds another device made on this level, which the sync folded into it.
  if (addFinds(play.events()) && state.foundOrder.length === puzzle.words.length) completeLevel(levelBoard, false);
}
const SIGNED_OUT = "You've been signed out, so this game no longer counts as a level.";
// Why a sync let go of the level on the board, by play.lost().
const LET_GO = {
  finished: 'This level was finished on another device.',
  moved: 'Another device carried on with this level on another board.',
  replaced: 'Your progress from another device replaced this level.',
};
/** The board is an ordinary one now. `why` tells the player why the header changed, unless it
 * is empty. */
function letLevelGo(why: string): void {
  levelBoard = null;
  showCategory();
  if (why) showToast(why, false);
}
function afterSync(): void {
  reconcileLevel();   // first: it can bank a level, which the Levels key and dialog then show
  accountChanged();
}
/** @param from the key it opens from: the Levels key for its Sign in page */
function openSettings(from: HTMLElement = els.appearance): void {
  cancelAutoNext();
  dealGen++;
  picker.close();
  bgPage.close(false);
  lookPage.close(false);
  stylePage.close(false);
  signInPage.close(false);
  signInFromLevels = false;
  syncSettings();
  settingsPane.open(from);
  anchorPane(settings);   // once open, so it can measure the card
}
function closeSettings(): void {
  if (!settingsPane.isOpen()) return;
  bgPage.close(false);
  lookPage.close(false);
  stylePage.close(false);
  signInPage.close(false);
  // A sign-in still in flight lands quietly, not by reopening Levels.
  signInFromLevels = false;
  settingsPane.close();
}
els.appearance.addEventListener('click', () => {
  if (settingsPane.isOpen()) closeSettings(); else openSettings();
});
/** Show the stored settings in the pane's controls. Every control under [data-setting] is a
 * settings.ts field: a checkbox (data-on/data-off map it to a two-value choice), a select, or
 * a .seg group of buttons. */
function syncSettings(): void {
  const now = (cfg.get() as Record<string, unknown>);
  for (const el of settings.querySelectorAll('[data-setting]')) {
    const v = now[(el as HTMLElement).dataset.setting ?? ''];
    if (el instanceof HTMLInputElement) {
      el.checked = el.dataset.on ? v === el.dataset.on : v === true;
    }
    else if (el instanceof HTMLSelectElement) el.value = String(v);
    else for (const btn of el.querySelectorAll('button[data-value]')) {
      btn.setAttribute('aria-pressed', String((btn as HTMLElement).dataset.value === v));
    }
  }
  leastBox.checked = progress.get().favourLeastSeen;
  syncBg();
  syncLook(appearance.getTheme(), appearance.get());
}
/** Make a changed setting take effect now, where it has something to change now. */
function applySetting(key: string): void {
  const now = cfg.get();
  if (key === 'art' || key === 'bgmode' || key === 'motion') showBackdrop();
  if (key === 'letters') els.app.dataset.letters = now.letters;
  if (key === 'reveal') els.app.dataset.reveal = now.reveal ? 'on' : 'off';
  if (key === 'style') applyStyle();
  if (key === 'motion') document.documentElement.dataset.motion = now.motion;
  if (key === 'board') redealAtSize();
}
/** Board changed: the subject on screen is dealt again at the new size at once, when that is a
 * different size from the board showing. Finds on it are kept for the toast's Undo, as New game
 * keeps them. A level keeps its own board. */
function redealAtSize(): void {
  const p = state.puzzle, shape = shapeFor(), id = subjectId;
  if (!p || !id || levelBoard || shape.size === state.size) return;
  const n = state.foundOrder.length;
  const snap = n > 0 && n < p.words.length ? snapshot() : null;
  hideToast();
  cancelAutoNext();
  dealGen++;   // a deal the win card started gives way to this one
  const gen = ++quickGen;   // and so does a one-click one still loading
  loadSubject(id).then((subject) => {
    if (gen !== quickGen || subjectId !== id || levelBoard) return;
    newPuzzle(Date.now() >>> 0, subject, shape);
    if (snap) { undoSnap = snap; showToast('New board dealt.', true); }
  }).catch(() => { if (gen === quickGen) showToast(LOAD_FAILED, false); });
}
/** Draw the board in the chosen style, or under Random in the board's own pick. */
function applyStyle(): void {
  const s = cfg.get().style;
  document.documentElement.dataset.style = s === 'random' ? boardStyle || STYLES[0] : s;
  syncStyle();
}
function changeSetting(key: string, value: unknown): void {
  cfg.set((key as any), (value as any));
  syncSettings();
  applySetting(key);
}
settings.addEventListener('click', (e) => {
  const btn = e.target instanceof Element ? e.target.closest('.seg[data-setting] button[data-value]') : null;
  if (!btn) return;
  const group = (btn.closest('[data-setting]') as HTMLElement);
  changeSetting(group.dataset.setting ?? '', (btn as HTMLElement).dataset.value);
});
settings.addEventListener('change', (e) => {
  const el = e.target;
  if (el === leastBox) { progress.setFavourLeastSeen(leastBox.checked); return; }
  if (el instanceof HTMLInputElement && el.name === 'look') { const [t, p] = el.value.split('/'); appearance.setLook(t, p); return; }
  if (el instanceof HTMLInputElement && el.classList.contains('darkswitch')) { appearance.setDark(el.checked); return; }
  if (el instanceof HTMLInputElement && el.name === 'bg') { pickBg(el.value); return; }
  if (el instanceof HTMLInputElement && el.name === 'style') { changeSetting('style', el.value); return; }
  if (!(el instanceof HTMLInputElement || el instanceof HTMLSelectElement) || !el.dataset.setting) return;
  const value = el instanceof HTMLSelectElement ? el.value
    : el.dataset.on ? (el.checked ? el.dataset.on : el.dataset.off) : el.checked;
  changeSetting(el.dataset.setting, value);
});
// Settings that shape the page before any game is dealt.
applySetting('reveal');
applySetting('letters');
applySetting('style');
applySetting('motion');
must('settings-close').addEventListener('click', closeSettings);
must('bg-close').addEventListener('click', closeSettings);
must('theme-close').addEventListener('click', closeSettings);
must('style-close').addEventListener('click', closeSettings);
must('signin-close').addEventListener('click', closeSettings);
must('settings-back').addEventListener('click', closeSettings);
settings.addEventListener('click', (e) => { if (e.target === settings) closeSettings(); });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    // A themed (base-select) dropdown's list is in the page, so its Escape arrives here;
    // it closes the list only, not the pane around it. The try: engines without :open throw.
    const sel = e.target instanceof Element ? e.target.closest('select') : null;
    try { if (sel && sel.matches(':open')) return; } catch { /* no :open, so no in-page list */ }
    // One layer a press: a pane first, then a win card the pane opened over. Only when it
    // is showing: hideWin() also cancels a win-card deal in flight.
    if (paneOpen()) { picker.close(); closeSettings(); }
    else if (winShown()) hideWin();
  }
});
// Styles or fonts that land after boot move the header's buttons an open pane hangs from.
// The backdrop again too: a size or a font that landed late.
window.addEventListener('load', () => { onResize(); syncThemeColor(); showBackdrop(); });
window.addEventListener('resize', onResize);

/** Explicit `?seed=` / `?subject=` / `?category=` always wins, even over a saved game —
 * that is the point of pinning a puzzle by URL. Otherwise prefer the save, and only deal
 * fresh when there is nothing to restore. A board the player deals from New game while this
 * loads (a slow launch, or one tried again once back online) is theirs, and stays. */
async function boot(): Promise<void> {
  const stillWanted = () => !state.puzzle;
  const params = new URLSearchParams(location.search);
  syncThemeColor();
  try {
    if (params.has('seed') || params.has('subject') || params.has('category')) {
      const seed = resolveSeed(location.search);
      // One rng for the whole resolution, so a given ?seed= always lands on the same
      // subject: resolveTarget draws from it only when the URL did not pin a category,
      // and the subject draw below continues the same stream.
      const rng = makeRng(seed);
      const target = resolveTarget(location.search, CATEGORIES, rng);
      const cat = await fetchCategory(target.category);
      const id = target.subject && cat.subjectIds.includes(target.subject)
        ? target.subject
        : cat.subjectIds[rng.int(cat.subjectIds.length)];
      // Only an explicit ?seed= bypasses the bag. That is the case that must reproduce a
      // grid identically for every player, so it cannot let coverage pick the words.
      // ?subject= or ?category= on their own are seeded by the clock and are therefore
      // ordinary play of that subject — bypassing them too would mean anyone who
      // bookmarks a subject link never accrues coverage at all.
      const subject = await loadSubject(id);
      if (stillWanted()) newPuzzle(seed, subject, shapeFor(), !params.has('seed'));
      return;
    }
    const saved = store.load();
    try {
      if (saved) { await restore(saved, stillWanted); return; }
    } catch (err) {
      // A save that cannot be put back (a subject the catalog no longer has, a board that
      // cannot be rebuilt) fails the same way on every launch, so it gives way to a new deal.
      // Offline is not that: the save waits for the network.
      if (err instanceof SubjectLoadError && err.reason === 'unavailable') throw err;
    }
    await newGame(null, stillWanted);
  } catch (err) {
    // A blank grid with no explanation is the worst outcome available, so say what
    // happened and leave the board empty rather than half-built.
    if (stillWanted()) reportLoadFailure(err);
  } finally {
    // Reveal whatever we ended up with — a board, or the failure text. Runs after the
    // DOM writes above and before the next paint, so the first frame is the final one.
    reveal();
  }
}

/** Lift the boot curtain. An iPad Home Screen app keeps it until its window is the whole screen
 * or has stopped changing, so the frame iPadOS scales up while the window grows is an empty one. */
function reveal(): void {
  const root = document.documentElement;
  const lift = () => { root.removeAttribute('data-booting'); };
  const settled = () => fillsScreen({
    vw: innerWidth, vh: innerHeight, screenW: screen.width, screenH: screen.height,
    landscape: screen.orientation ? screen.orientation.type.startsWith('landscape') : undefined,
  });
  if (!IPAD_APP || !root.hasAttribute('data-booting') || settled()) return lift();
  const done = () => {
    clearTimeout(quiet); clearTimeout(cap);
    window.removeEventListener('resize', onSize);
    lift();
  };
  let quiet = setTimeout(done, SETTLE_QUIET);
  const cap = setTimeout(done, SETTLE_CAP);
  const onSize = () => {
    if (settled()) return done();
    clearTimeout(quiet);
    quiet = setTimeout(done, SETTLE_QUIET);
  };
  window.addEventListener('resize', onSize);
}

/** Put back the exact board a save holds, then replay the found words on top. A save
 * written before boards were stored is regenerated from its seed instead, which is exact
 * only for a deal the bag did not steer. The saved shape wins over this device's preset —
 * a board is not something a resize gets to discard. A word the restored puzzle doesn't
 * contain, or one already replayed, is skipped rather than crashing. */
async function restore(saved: import('./storage.js').SaveData, stillWanted: () => boolean): Promise<void> {
  const shape = saved.size === PRESETS.compact.size ? PRESETS.compact : PRESETS.full;
  const subject = await loadSubject(saved.subjectId);
  if (!stillWanted()) return;
  // The level in progress, when that is what this board is: the save does not say, the
  // account's progress does.
  const level = play.resumable(saved.subjectId, saved.seed, saved.size);
  const { cells, placements } = saved;
  const dealt = cells && placements
    ? { name: subject.name, cells: [...cells], words: placements.map(p => p.word), placements }
    : level ? levelPuzzle(level, subject, shape) : undefined;
  // useBag=false: this board was already dealt and its draw already recorded. Recording
  // it again would advance the bag twice for one puzzle, silently, on every reload.
  // Its Random pick as saved; a save from before it was kept picks again by its seed.
  const bg = saved.bg && RANDOM_POOL.includes(saved.bg) ? saved.bg : undefined;
  const style = savedStyle(saved.style);
  newPuzzle(saved.seed, subject, {
    size: saved.size, count: saved.count, mix: shape.mix, minCell: shape.minCell,
  }, false, dealt, level, bg, style);
  addFinds(saved.found);
  if (level) startLevel(level);
}

syncLevelKey();
// The account's progress, once the cloud has answered; and again whenever the device is back online.
void booted.then(afterSync);
window.addEventListener('online', () => {
  // What failed to load may load now, so New game and the random draw offer it again, a
  // background that could not load draws, and a launch that could not put its board back
  // (offline) tries again rather than wait for a tap.
  unavailableCategories.clear();
  picker.refresh(true);
  showBackdrop();   // a running one is left as it is
  // One launch at a time.
  if (!state.puzzle) launched = launched.then(() => { if (!state.puzzle) return boot(); });
  catchUp();
});
// boot() never rejects — it reports any failure into the DOM itself.
let launched = boot();
// './sw.js' resolves against the document, so it holds on Pages' /word-finder/ path. The dev
// server has no worker.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('./sw.js').catch(() => {}); });
  // Under this build's worker, the caches of the worker before Vite can go (sw.ts decides when).
  // The old worker ignores the message.
  const dropLegacy = () => navigator.serviceWorker.controller?.postMessage('drop-legacy-caches');
  dropLegacy();
  // A tab left open looks for a deploy when shown again, at most every ten minutes.
  let checked = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || Date.now() - checked < 6e5) return;
    checked = Date.now();
    void navigator.serviceWorker.getRegistration().then((r) => r?.update()).catch(() => {});
  });
  // A first visit loads its word pool and background before the worker controls the page, so
  // neither passed through the worker's caches: the next launch offline said "Offline", or came
  // back without its background. Each such load, including one still arriving when the worker
  // takes over, is fetched again through the worker once it controls the page.
  const here = import.meta.url, lazy = new URL('./lazy/', here).href;
  // Once each: the re-fetch is a resource load too, and an engine that reports it with no
  // workerStart would otherwise send it round again for as long as the page is open.
  const missed = new Set<string>(), sent = new Set<string>();
  const refetch = () => {
    if (!navigator.serviceWorker.controller) return;
    for (const u of missed) { sent.add(u); void fetch(u).catch(() => {}); }
    missed.clear();
  };
  new PerformanceObserver((list) => {
    for (const e of (list.getEntries() as PerformanceResourceTiming[])) {
      const u = e.name.split('?')[0];
      if (!e.workerStart && !sent.has(u) && u.startsWith(lazy)) missed.add(u);
    }
    refetch();
  }).observe({ type: 'resource', buffered: true });
  // An update taking over a page it already controlled leaves this build's modules running, and a
  // background not loaded yet can need exports they lack. The page reloads when next hidden.
  let controlled = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { updated ||= controlled; controlled = true; refetch(); dropLegacy(); });
}
