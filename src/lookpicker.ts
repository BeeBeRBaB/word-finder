// The Theme page: one wide swatch per theme, split down the middle into its light half and its dark
// half, each a miniature of the game in that look (its ground, a board with letters and two found
// words, its edges, corners, shadow and texture, and a strip of the word band). Tapping a half picks
// that theme in that flavour. The tokens are read off the live stylesheet and set on each half under
// their own names, so the miniature is drawn by the same tokens as the game and a theme edit needs
// no change here.
import { THEMES, PREFS, themeName, prefName } from './appearance.js';

/** The tokens a miniature is drawn with, set on its half under their own names. */
export const KEYS = ['bg', 'surface', 'text-strong', 'accent', 'found-text', 'pill-1', 'pill-2', 'pill-3', 'hairline', 'edge',
  'card-shadow', 'card-edge', 'float-r', 'float-r2', 'radius-pill', 'board-outline', 'board-outline-offset',
  'board-texture', 'tex', 'board-margin', 'band-texture', 'thread'];

/** @returns the radio's value, and the key of its look's properties */
export const lookId = (theme: string, pref: string): string => `${theme}/${pref}`;

/** The miniature's 4x4 board, read across: WORD (row 2) and SWAP (column 1) are found. */
const LETTERS = 'SEEKWORDAFINPLAY';
const FOUND = new Set([0, 4, 5, 6, 7, 8, 12]);

/** A board and a strip of the word band in miniature, drawn by the tokens `vars` sets. */
export function miniMarkup(vars: string = ''): string {
  return `<span class="mini" aria-hidden="true"${vars ? ` style="${vars}"` : ''}><span class="miniboard">`
    + '<span class="minipill mp1"></span><span class="minipill mp2"></span>'
    + [...LETTERS].map((c, i) => `<b${FOUND.has(i) ? ' class="f"' : ''}>${c}</b>`).join('')
    + '</span><span class="miniband"><i class="mw1"></i><i class="mw2"></i></span></span>';
}

/** Every theme as a swatch of two radios, its light half and its dark half, the name under them.
 * The miniatures are drawn in the page's own look until they are filled. */
export function tilesMarkup(themes: readonly string[] = THEMES, prefs: readonly string[] = PREFS): string {
  return themes.map(t => `<div class="swatch" data-swatch="${t}"><span class="halves">`
    + prefs.map(p => `<label class="half" data-look="${lookId(t, p)}"><input type="radio" name="look" value="${lookId(t, p)}">`
      + `${miniMarkup()}<span class="sr">${themeName(t)} ${prefName(p)}</span></label>`).join('')
    + `</span><span class="swatchname" aria-hidden="true">${themeName(t)}</span></div>`).join('');
}

/** @returns the Theme row's picture (the theme's two halves, small) and its name */
export function summaryMarkup(theme: string, light: string, dark: string): string {
  return `<span class="lookchip">${miniMarkup(light)}${miniMarkup(dark)}</span><span class="lookname">${themeName(theme)}</span>`;
}

/** @returns the miniature's properties for the look `cs` is in */
export const varsOf = (cs: CSSStyleDeclaration): string => KEYS.map(k => `--${k}:${cs.getPropertyValue(`--${k}`).trim()}`).join(';');

/**
 * Every look's miniature properties, by trying each on `root` in turn. All in one task, so no
 * frame shows a borrowed look, and `root` is left as it was.
 * @param style getComputedStyle, or a fake
 * @returns look id (theme/flavour) to properties
 */
export function readLooks(root: { dataset: DOMStringMap; }, style: (el: any) => CSSStyleDeclaration, themes: readonly string[] = THEMES, prefs: readonly string[] = PREFS): Map<string,string> {
  const was = { theme: root.dataset.theme, appearance: root.dataset.appearance };
  const out = new Map<string,string>();
  try {
    for (const t of themes) for (const p of prefs) {
      root.dataset.theme = t;
      root.dataset.appearance = p;
      out.set(lookId(t, p), varsOf(style(root)));
    }
  } finally {
    for (const k of (['theme', 'appearance'] as const)) {
      if (was[k] === undefined) delete root.dataset[k]; else root.dataset[k] = was[k];
    }
  }
  return out;
}
