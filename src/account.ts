// The levels screens outside the board: the Levels dialog (the account and its level), the sign-in
// form and a level's score card. Each renders into a host main.ts gives it, and talks to the
// account only through levelplay.ts; how dialogs and pages open is main.ts's.
import { playBreakdown, make, grouped } from './scorecard.js';
import { codeOf } from './levelplay.js';
import { DIFFICULTY_NAMES } from './scoring.js';

import type { Status, Finish } from './levelplay.js';
import type { LevelProgress, Difficulty } from './levels.js';
import type { Account } from './cloud.js';
import type { Playback } from './scorecard.js';
export type AccountPlay = {status():Status, signIn(u:string, p:string):Promise<Account>,
  signUp(u:string, p:string):Promise<Account>, signOut():void};
export type LevelsPlay = {status():Status, progress():LevelProgress|null, signOut():void};
/** focus: move focus into the card, as when no pane is open over it. */
export type LevelWinOptions = Omit<import('./scorecard.js').PlayOptions, 'footnote'> & {focus?:boolean};

/** @returns "1 point", "4,210 points" */
const points = (n: number): string => `${grouped(Math.max(0, Math.round(n)))} ${n === 1 ? 'point' : 'points'}`;

/** One line on where the account stands: its points and whether they are saved online. */
function accountLine(s: Status): string {
  const saved = s.error === 'offline' ? 'offline, saved here'
    : s.error || s.pending ? 'not saved online yet' : 'saved';
  return `${points(s.points)} · ${saved}`;
}

/** A button the dialog's Levels side draws. `act` names what it does, so focus on it can follow it
 * across a redraw; `go` makes it the accent key, as where it stands in for Start. */
function key(doc: Document, label: string, act: string, go: boolean): HTMLButtonElement {
  const btn = (make(doc, 'button', go ? 'acct-go' : '', label) as HTMLButtonElement);
  btn.type = 'button';
  btn.dataset.act = act;
  return btn;
}

const PITCH = 'Numbered puzzles that get harder as you go. Your level and points follow you to any device.';
const SIGN_OUT_WARNING = "Your latest progress isn't saved online yet. Signing out here loses it.";

/** Render the Levels side of the dialog into `host`, the account's profile and its level. Signed
 * out: a pitch and Sign in. Signed in: the username and its points and saving, with Sign out (which
 * asks once more while progress is not saved online), over the level to play. Returns what the
 * dialog's Start says, and whether there is a level to start; where there is none, the side's own
 * button (Sign in, Try again) is the accent key instead.
 * @param on
 *   difficulty: the setting, for a level not yet started; a started level keeps its own. */
export function renderLevels(host: HTMLElement, play: LevelsPlay, on: { difficulty: Difficulty; onSignIn: () => void; onRetry: () => void; onSignOut: () => void; }): { ready: boolean; start: string; } {
  const doc = host.ownerDocument;
  const s = play.status();
  if (!s.signedIn) {
    const btn = key(doc, 'Sign in', 'signin', true);
    btn.setAttribute('aria-expanded', 'false');   // it opens the sign-in page
    btn.addEventListener('click', on.onSignIn);
    host.replaceChildren(make(doc, 'p', 'acct-pitch', PITCH), wrap(doc, btn));
    return { ready: false, start: '' };
  }
  const p = play.progress();
  // Asked once already: a redraw (a sync landing) keeps the warning and Sign out anyway, so the
  // second tap still means what it says. The warning was read out when it appeared, so not again.
  const asked = !!host.querySelector('.acct-warn:not([hidden])') && s.pending;

  const row = make(doc, 'div', 'acct-row acct-profile');
  const name = s.username ?? '';
  row.append(make(doc, 'span', 'acct-avatar', name.charAt(0).toUpperCase()));
  row.lastElementChild?.setAttribute('aria-hidden', 'true');
  const who = make(doc, 'span', 'acct-who');
  // Signed in with no level: no copy here, and the cloud has not answered.
  who.append(make(doc, 'b', 'acct-name', name), make(doc, 'small', 'acct-line', p ? accountLine(s) : "Your levels haven't loaded yet."));
  const out = key(doc, asked ? 'Sign out anyway' : 'Sign out', 'signout', false);
  const seg = make(doc, 'div', 'seg acct-seg');
  seg.append(out);
  row.append(who, seg);
  const warn = make(doc, 'p', 'panenote acct-warn', SIGN_OUT_WARNING);
  if (!asked) warn.setAttribute('role', 'alert');   // shown in place of an action, so it is read out as it appears
  warn.hidden = !asked;
  out.addEventListener('click', () => {
    if (play.status().pending && warn.hidden) {
      warn.hidden = false;
      out.textContent = 'Sign out anyway';
      return;
    }
    play.signOut();
    on.onSignOut();
  });

  if (p) {
    const d = p.current ? p.current.difficulty : on.difficulty;
    const level = make(doc, 'div', 'acct-level');
    level.append(make(doc, 'p', 'acct-lvl', `Level ${p.level}`), make(doc, 'p', 'acct-lvl-line', `${DIFFICULTY_NAMES[d]} difficulty`));
    host.replaceChildren(row, warn, level);
    return { ready: true, start: `${p.current ? 'Continue' : 'Play'} level ${p.level}` };
  }
  // Signed in with nothing to deal from: this device has no copy and the cloud has not answered.
  // Drawn again after each Try again that fails, and read out each time, so the tap is answered.
  const note = make(doc, 'p', 'panenote acct-retry', 'Check your connection, then try again.');
  note.setAttribute('role', 'alert');
  const retry = key(doc, 'Try again', 'retry', true);
  retry.addEventListener('click', on.onRetry);
  host.replaceChildren(row, warn, note, wrap(doc, retry));
  return { ready: false, start: '' };
}

/** The row an accent key of the Levels side sits in. */
function wrap(doc: Document, btn: HTMLElement): HTMLElement {
  const row = make(doc, 'div', 'acct-act');
  row.append(btn);
  return row;
}

/** Render the sign-in form into `host`. One form serves both Sign in and Create an account;
 * a refused attempt shows the account's own message and keeps what was typed. */
export function renderSignIn(host: HTMLElement, play: AccountPlay, on: { onDone: (a: Account) => void; }): void {
  const doc = host.ownerDocument;
  let creating = false, busy = false;
  const form = (make(doc, 'form', 'acct-form') as HTMLFormElement);
  form.noValidate = true;   // the account's own checks give the messages
  const intro = make(doc, 'p', 'panenote', 'Sign in to play levels. Random play never needs an account.');

  const field = (id: string, label: string, type: string): HTMLInputElement => {
    const wrap = make(doc, 'div', 'acct-field');
    const l = (make(doc, 'label', 'panelabel', label) as HTMLLabelElement);
    l.htmlFor = id;
    const input = (make(doc, 'input') as HTMLInputElement);
    Object.assign(input, { id, type, name: id, required: true, spellcheck: false });
    input.setAttribute('autocapitalize', 'none');
    input.setAttribute('autocorrect', 'off');
    wrap.append(l, input);
    form.append(wrap);
    return input;
  };
  form.append(intro);
  const user = field('acct-username', 'Username', 'text');
  user.autocomplete = 'username';
  user.maxLength = 20;
  const pass = field('acct-password', 'Password', 'password');
  const err = make(doc, 'p', 'acct-err');
  err.setAttribute('role', 'alert');
  err.hidden = true;
  const submit = (make(doc, 'button', 'acct-submit') as HTMLButtonElement);
  submit.type = 'submit';
  const swap = make(doc, 'p', 'panenote acct-swap');
  const prompt = make(doc, 'span');
  const toggle = (make(doc, 'button', 'acct-toggle') as HTMLButtonElement);
  toggle.type = 'button';
  swap.append(prompt, ' ', toggle);
  const rules = make(doc, 'p', 'panenote', 'Usernames are 3–20 letters, numbers or underscores. There is no email, so a forgotten password cannot be reset.');
  form.append(err, submit, swap, rules);
  host.replaceChildren(form);

  function label() {
    submit.textContent = creating ? 'Create account' : 'Sign in';
    prompt.textContent = creating ? 'Have an account?' : 'New here?';
    toggle.textContent = creating ? 'Sign in instead' : 'Create an account';
    pass.autocomplete = creating ? 'new-password' : 'current-password';
  }
  label();

  /** Not `disabled`: that would take focus off the field or button the player submitted from.
   * `busy` refuses a second submit or a switch instead. */
  function setBusy(on: boolean) {
    busy = on;
    for (const el of [user, pass]) el.readOnly = on;
    for (const el of [submit, toggle]) el.setAttribute('aria-disabled', String(on));
    form.setAttribute('aria-busy', String(on));
    if (on) submit.textContent = creating ? 'Creating account…' : 'Signing in…';
    else label();
  }

  toggle.addEventListener('click', () => {
    if (busy) return;
    creating = !creating;
    err.hidden = true;
    label();
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    err.hidden = true;
    setBusy(true);
    try {
      const a = await (creating ? play.signUp(user.value, pass.value) : play.signIn(user.value, pass.value));
      setBusy(false);
      pass.value = '';
      on.onDone(a);
    } catch (x) {
      setBusy(false);
      const code = codeOf(x);
      err.textContent = x instanceof Error && x.message ? x.message : 'Something went wrong. Try again later.';
      err.hidden = false;
      (code === 'invalid' || code === 'taken' ? user : pass).focus();
    }
  });
}

/** Make the win card a level's score card: "Level N complete" over the breakdown, played a line
 * at a time, and the account's new total. `card[data-level]` lets the stylesheet hide the plain
 * card's message and buttons. Cancel the playback it returns before the card is cleared or shown
 * again: taking the card down does not stop it. @param title its heading */
export function showLevelWin(card: HTMLElement, title: HTMLElement, level: number, f: Finish, opts: LevelWinOptions): Playback {
  clearLevelWin(card, title);
  const doc = card.ownerDocument;
  title.dataset.plain = title.textContent ?? '';
  title.textContent = `Level ${level} complete`;
  card.dataset.level = String(level);
  const host = make(doc, 'div', 'sc-host');
  title.after(host);
  const { focus, ...rest } = opts;
  const pb = playBreakdown(host, f.breakdown, { ...rest, footnote: `${points(f.progress.points)} in all`, scope: card });
  if (focus) {
    const skip = (host.querySelector('.sc-skip') as HTMLElement|null);
    const go = (host.querySelector('.sc-go') as HTMLElement|null);
    (skip && !skip.hidden ? skip : go)?.focus({ preventScroll: true });
  }
  return pb;
}

/** Put the plain win card back. */
export function clearLevelWin(card: HTMLElement, title: HTMLElement): void {
  card.querySelector('.sc-host')?.remove();
  if (title.dataset.plain !== undefined) {
    title.textContent = title.dataset.plain;
    delete title.dataset.plain;
  }
  delete card.dataset.level;
}
