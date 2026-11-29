// The New game dialog, on one of two sides: the category list (the dock's Category key) or Levels,
// the account and its level (the Levels key). Owns no game state: it reports a chosen category id,
// or that the level was asked for, and lets main.ts decide what that means.
import { makePane } from './pane.js';

import type { Category } from './catalog.js';
export type Side = 'category'|'levels';
/** The Levels side, offered while `enabled()`: `render` fills its pane and says what Start reads
 * and whether there is a level to start; `onLevel` deals the level. Its failures are handled like a
 * category's. */
export type LevelSide = {enabled:() => boolean, render:(host:HTMLElement) => {ready:boolean, start:string},
  onLevel:() => Promise<void>, opener?:HTMLElement};

/**
 * @param deps `opener` is the Category key and `levels.opener` the Levels key, each marked expanded
 *   while it has the dialog open; `behind` is the page under the dialog, inert while it is open;
 *   `onClose` runs once it closes.
 */
export function makePicker({ root, heading, select, warning, error, start, cancel, categories, isUnavailable, isComplete, onStart, opener, levels, behind = [], onClose }: {
root: HTMLElement; heading: HTMLElement; select: HTMLSelectElement; warning: HTMLElement; error: HTMLElement;
start: HTMLElement; cancel: HTMLElement; categories: Category[];
isUnavailable: (categoryId: string) => boolean;
isComplete: (categoryId: string) => boolean;
onStart: (categoryId: string) => Promise<void>;
opener?: HTMLElement; levels?: LevelSide; behind?: HTMLElement[]; onClose?: () => void;
}) {
  // A disabled placeholder, then the real categories. Random is the header's one-click New
  // game, so the list holds only things you can choose — no action hiding among the values.
  select.innerHTML = '';
  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = 'Choose a category…';
  placeholder.disabled = true;
  select.appendChild(placeholder);
  for (const c of categories) {
    const o = document.createElement('option');
    o.value = c.id;
    o.textContent = c.name;
    select.appendChild(o);
  }

  // The Levels pane, in the category's place. Built here so the markup holds only what every game
  // shows.
  const doc = root.ownerDocument;
  const pane = doc.createElement('div');
  pane.id = 'picker-level';
  error.before(pane);
  // Shown and hidden by style throughout: the category label and the buttons set display, which
  // would beat the hidden attribute.
  const field = select.parentElement, label = select.labels?.[0];
  pane.style.display = 'none';
  let side: Side = 'category', levelReady = false, atStake = false;

  const onLevels = (): boolean => side === 'levels' && !!levels && levels.enabled();

  /** Show the side the dialog was opened on: the category list, or the account and its level. */
  function showSide(): void {
    const lv = onLevels();
    heading.textContent = lv ? 'Levels' : 'New game';
    for (const el of [field, label]) if (el) el.style.display = lv ? 'none' : '';
    pane.style.display = lv ? '' : 'none';
    if (lv && levels) {
      const r = levels.render(pane);
      levelReady = r.ready;
      start.textContent = r.start;
    } else {
      pane.replaceChildren();
      levelReady = false;
      start.textContent = 'Start';
    }
    // No level to deal: no Start, and the side's own button (Sign in, Try again) is the accent
    // key. Nothing to deal is nothing to lose, so no warning either.
    const startable = !lv || levelReady;
    start.style.display = startable ? '' : 'none';
    warning.style.display = atStake && startable ? '' : 'none';
  }

  // True while a deal is in flight. Without it, Start twice deals two puzzles, and
  // Cancel closes over a pending deal that then replaces the board and overwrites the
  // save. Cancel must mean cancel, so the dialog refuses to close instead.
  let pending = false;
  function setBusy(on: boolean): void {
    pending = on;
    for (const b of [start, cancel]) b.toggleAttribute('disabled', on);
    root.setAttribute('aria-busy', String(on));
    if (!on) syncDisabled();
  }

  const modal = makePane({ root, heading, opener: [opener, levels?.opener].filter((o): o is HTMLElement => !!o), behind, onClose });
  const close = () => { if (!pending) modal.close(); };

  // Derived from main.ts's shared failure record on every call, never tracked here, so
  // a category the random draw found dead is disabled even though this dialog never
  // showed it failing. Start follows the select: nothing chosen, nothing to start; and nothing
  // while a deal is in flight, whatever is chosen meanwhile.
  function syncDisabled(): void {
    for (const o of select.options) if (o.value) o.disabled = isUnavailable(o.value);
    start.toggleAttribute('disabled', pending || (onLevels() ? !levelReady : !select.value));
  }

  /** Rewrite the option labels, marking categories the player has fully covered.
   *
   * Called from open(), before the dialog takes focus, and never while the control is live.
   * Changing a focused control's accessible name is not reliably announced — JAWS+Chrome
   * and NVDA+Firefox have both been measured failing on it, and devtools hide the bug by
   * showing the new name while the screen reader still reports the old one. Rewriting
   * before focus is a fresh render rather than a rename.
   *
   * The mark is text, not a tick glyph: <option> permits only text content, and a check
   * character is announced inconsistently across screen readers. */
  function labelOptions(): void {
    for (const o of select.options) {
      if (!o.value) continue;
      const c = categories.find(x => x.id === o.value);
      if (c) o.textContent = isComplete(o.value) ? `${c.name} (done)` : c.name;
    }
  }

  /** @param inProgress a deal would throw away finds; @param on the side to show, Levels only
   *   while levels are on offer */
  function open(inProgress: boolean, on: Side = 'category'): void {
    // Reset on every open. Choosing a category is an act, not a setting: a remembered
    // choice would silently narrow every later game to it. (Least-seen IS a setting, which
    // is why it lives in Settings rather than here.)
    side = on;
    atStake = inProgress;
    select.value = '';
    labelOptions();
    showSide();
    syncDisabled();
    error.hidden = true;
    modal.open(onLevels() ? levels?.opener : opener);
  }

  /** The button focus lands on when the Start it would have gone back to is not there. */
  const fallback = (): HTMLElement => (start.hasAttribute('disabled') || start.style.display === 'none' ? heading : start);

  /** @param chosen the category; unused on the Levels side */
  async function deal(chosen: string, label: string): Promise<void> {
    if (pending) return;
    const lv = onLevels();
    setBusy(true);
    try {
      await (lv && levels ? levels.onLevel() : onStart(chosen));
      setBusy(false);
      close();
    } catch {
      // Offline with an uncached category or level. Stay open and say so: closing would leave
      // a half-built board with nothing explaining it. A session that lapsed meanwhile is no
      // network failure: the Levels side is drawn again, and asks the player to sign in.
      if (lv) showSide();
      error.hidden = lv && !levelReady;
      error.textContent = lv ? "This level isn't available offline yet. Try again once you're back online."
        : `${label} isn't available offline yet. Try another category.`;
      if (!lv && select.value === chosen) select.value = '';   // not a choice made while it loaded
      setBusy(false);
      // Disabling Start for the deal dropped focus out of the dialog. Back on Start to try the
      // level again, else on the side's own key (Sign in, once a session lapsed), else on the
      // heading: focusing the select opens it on an iPhone.
      ((lv && !levelReady ? pane.querySelector('.acct-go') : null) as HTMLElement|null ?? fallback()).focus({ preventScroll: true });
      // A short screen scrolls the card: keep the message and the buttons under it in view.
      start.scrollIntoView({ block: 'nearest' });
    }
  }

  select.addEventListener('change', syncDisabled);
  // The label from `categories`, not from the option's text: labelOptions() may have
  // appended "(done)" to that, which would then read back in the failure message as
  // "Nature (done) isn't available offline yet."
  start.addEventListener('click', () => {
    const id = select.value;
    void deal(id, categories.find(c => c.id === id)?.name ?? '');
  });
  cancel.addEventListener('click', close);
  root.addEventListener('click', (e) => { if (e.target === root) close(); });

  /** Redraw the Levels pane and the offered categories, as when the account or the network
   * has changed. A failed deal's message goes with what it was about: any, back `online`;
   * a level's, once the pane reads differently. Focus inside the pane stays on the key that does
   * what it did (Sign out on Sign out), else moves to the pane's accent key, else to Start, else
   * to the heading, never to the page. */
  function refresh(online: boolean = false): void {
    if (!modal.isOpen() || pending) return;
    const active = doc.activeElement;
    const had = pane.contains(active), was = pane.textContent;
    const act = had && active instanceof HTMLElement ? active.dataset.act : undefined;
    showSide();
    syncDisabled();
    if (online || pane.textContent !== was) error.hidden = true;
    if (!had) return;
    const next = (act ? pane.querySelector(`[data-act="${act}"]`) : null) ?? pane.querySelector('.acct-go') ?? fallback();
    (next as HTMLElement).focus({ preventScroll: true });
  }

  /** @returns the side showing, while open */
  const showing = (): Side|null => (modal.isOpen() ? (onLevels() ? 'levels' : 'category') : null);

  return { open, close, refresh, isOpen: modal.isOpen, showing };
}
