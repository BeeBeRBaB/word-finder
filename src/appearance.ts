// Appearance: the theme and its flavour, light or dark (a Theme page half, or its Dark mode
// switch). Split like storage.ts: the decisions
// are pure functions any unit test can call, and every side effect goes through an injectable
// dependency, so nothing here needs a browser.
//
// This module knows nothing about the Theme page or the theme-color meta tag; those are
// page shape, and reach it through the `onApply` callback.
import { safeStore } from './storage.js';

export const PREF_KEY = 'wordfinder-appearance';
/** Every theme's two flavours: dark mode off, then on. */
export const PREFS: readonly ['light','dark'] = ['light', 'dark'];

export const THEME_KEY = 'wordfinder-theme';
/** Every theme, default first, in Theme page order: two to a row, so neighbours are kin (two
 * screens, two papers, two prints, two charts, two inks, two soft ones, two boards). Each has its
 * own colours and its own shape in a dark and a light block in styles.css, except the default,
 * which is the base blocks themselves. */
export const THEMES: readonly string[] = ['phosphor', 'arcade', 'scratchpad', 'graphite', 'broadsheet', 'poster',
  'drafting', 'atlas', 'sticker', 'comic', 'papercraft', 'grove', 'chalkboard', 'cardtable'];

/** A theme's display name where it is not its id with a capital. */
const NAMES: Readonly<Record<string,string>> = Object.freeze({ cardtable: 'Card table' });

/** Retired themes, each the nearest theme now. The seven colour-named ones (2026-11-29) go back to
 * the themes they replaced; Plum, named for a colour, and Lagoon, which replaced it, go to the
 * nearest in spirit. */
export const RETIRED_THEMES: Readonly<Record<string,string>> = Object.freeze({
  tangerine: 'phosphor', slate: 'graphite', sunny: 'broadsheet', cobalt: 'drafting',
  berry: 'sticker', meadow: 'grove', lagoon: 'arcade', plum: 'papercraft',
});

export type Pref = 'light'|'dark';
export type PrefStore = Pick<Storage,'getItem'|'setItem'>;
export type Root = {dataset:{appearance?:string, theme?:string}};

const title = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** Anything unrecognised (a null read, a hand-edited value, or the `system` setting this app
 * once had) falls back to `dark`, matching styles.css (its default palette block is also the
 * dark one) and index.html's inline resolver. That fallback is the migration: the allowlist rejects what it cannot honour. */
export function normalizePref(pref: string|null|undefined): Pref {
  return PREFS.some(p => p === pref) ? (pref as Pref) : 'dark';
}

/** Same contract as normalizePref: a retired theme is its successor, and anything else unknown
 * is the default, matching index.html's inline resolver. */
export function normalizeTheme(theme: string|null|undefined): string {
  const now = typeof theme === 'string' && Object.prototype.hasOwnProperty.call(RETIRED_THEMES, theme) ? RETIRED_THEMES[theme] : theme;
  return THEMES.find(t => t === now) ?? THEMES[0];
}

/** @returns the theme's display name */
export const themeName = (theme: string): string => { const t = normalizeTheme(theme); return NAMES[t] ?? title(t); };

/** @returns the flavour's display name, Light or Dark */
export const prefName = (pref: string): string => title(normalizePref(pref));

export function makeAppearance(deps: { store?: PrefStore|null; root?: Root; onApply?: (mode: Pref,theme: string) => void; } = {}) {
  const kv = safeStore(deps.store);
  const root = deps.root || document.documentElement;
  const onApply = deps.onApply || (() => {});

  let pref = normalizePref(kv.get(PREF_KEY));
  let theme = normalizeTheme(kv.get(THEME_KEY));

  function apply(): void {
    root.dataset.appearance = pref;
    root.dataset.theme = theme;
    onApply(pref, theme);
  }

  // Plain functions closing over the state rather than methods using `this`, so a
  // destructured `const {setTheme} = makeAppearance()` still works.
  return {
    get: (): Pref => pref,
    getTheme: (): string => theme,
    /** A theme from the Theme page, in whichever flavour dark mode is in. */
    setTheme(t: string): void {
      theme = normalizeTheme(t);
      kv.set(THEME_KEY, theme);
      apply();
    },
    /** A theme in one flavour, as a Theme page half picks it: one apply, not two. */
    setLook(t: string, p: string): void {
      theme = normalizeTheme(t);
      pref = normalizePref(p);
      kv.set(THEME_KEY, theme);
      kv.set(PREF_KEY, pref);
      apply();
    },
    /** Dark mode on or off, for whichever theme is on. */
    setDark(on: boolean): void {
      pref = on ? 'dark' : 'light';
      kv.set(PREF_KEY, pref);
      apply();
    },
    start(): void { apply(); },
  };
}
