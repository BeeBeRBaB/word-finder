// Appearance: the theme and its flavour, light or dark, chosen together as one look. Split
// like storage.js: the decisions are pure functions any unit test can call, and every side
// effect goes through an injectable dependency, so nothing here needs a browser.
//
// This module knows nothing about the Theme page or the theme-color meta tag; those are
// page shape, and reach it through the `onApply` callback.
import { safeStore } from './storage.js';

export const PREF_KEY = 'wordfinder-appearance';
/** A theme's two flavours, in the order its Theme page tiles show them. */
export const PREFS: readonly ['light','dark'] = ['light', 'dark'];

export const THEME_KEY = 'wordfinder-theme';
/** Every theme, default first, in Theme page order: a phone shows two to a row, so each
 * neighbour shares a style. Each has its own fixed colours, a dark and a light block in
 * styles.css, except the default, which is the base blocks themselves. */
export const THEMES: readonly string[] = ['phosphor', 'graphite', 'broadsheet', 'drafting', 'sticker', 'plum', 'grove'];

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

/** Same contract as normalizePref: an unknown or retired theme falls back to the default,
 * matching index.html's inline resolver. */
export function normalizeTheme(theme: string|null|undefined): string {
  return THEMES.find(t => t === theme) ?? THEMES[0];
}

/** @returns the theme's display name */
export const themeName = (theme: string): string => title(normalizeTheme(theme));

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
  // destructured `const {setLook} = makeAppearance()` still works.
  return {
    get: (): Pref => pref,
    getTheme: (): string => theme,
    /** A theme in one of its flavours, chosen as one tile on the Theme page and applied once. */
    setLook(t: string, p: string): void {
      theme = normalizeTheme(t);
      pref = normalizePref(p);
      kv.set(THEME_KEY, theme);
      kv.set(PREF_KEY, pref);
      apply();
    },
    start(): void { apply(); },
  };
}
