// The Theme page: a swatch per theme, its light flavour on the left and its dark on the right.
// Dark mode is its own switch, so a swatch picks the theme alone. The colours are read off the
// live stylesheet, so a colour edit needs no change here.
import { THEMES, PREFS, themeName } from './appearance.js';

/** The tokens a swatch paints with, each as --look-<flavour>-<name> on the swatch. */
const KEYS = ['bg', 'accent', 'pill-1', 'pill-2', 'pill-3', 'pill-4'];

/** A swatch's picture: two halves, a bead across them and four pill dots, coloured by the
 * --look-* properties `vars` sets. */
export function chipMarkup(vars: string = ''): string {
  return `<span class="swatchchip" aria-hidden="true"${vars ? ` style="${vars}"` : ''}>`
    + '<span class="swatchbead"></span><span class="swatchdots"><i></i><i></i><i></i><i></i></span></span>';
}

/** Every theme as a radio. The chips are uncoloured until they are filled. */
export function tilesMarkup(themes: readonly string[] = THEMES): string {
  return themes.map(t => `<label class="swatch" data-swatch="${t}">`
    + `<input type="radio" name="theme" value="${t}">${chipMarkup()}`
    + `<span class="swatchname">${themeName(t)}</span></label>`).join('');
}

/** @returns the Theme row's picture and name */
export function summaryMarkup(theme: string, vars: string): string {
  return `${chipMarkup(vars)}<span class="lookname">${themeName(theme)}</span>`;
}

/** @returns the swatch properties for the flavour `cs` is in */
export const varsOf = (cs: CSSStyleDeclaration, pref: string): string =>
  KEYS.map(k => `--look-${pref}-${k}:${cs.getPropertyValue(`--${k}`).trim()}`).join(';');

/**
 * Every theme's swatch properties, both flavours, by trying each look on `root` in turn. All in
 * one task, so no frame shows a borrowed look, and `root` is left as it was.
 * @param style getComputedStyle, or a fake
 * @returns theme id to properties
 */
export function readLooks(root: { dataset: DOMStringMap; }, style: (el: any) => CSSStyleDeclaration, themes: readonly string[] = THEMES, prefs: readonly string[] = PREFS): Map<string,string> {
  const was = { theme: root.dataset.theme, appearance: root.dataset.appearance };
  const out = new Map<string,string>();
  try {
    for (const t of themes) {
      out.set(t, prefs.map(p => {
        root.dataset.theme = t;
        root.dataset.appearance = p;
        return varsOf(style(root), p);
      }).join(';'));
    }
  } finally {
    for (const k of (['theme', 'appearance'] as const)) {
      if (was[k] === undefined) delete root.dataset[k]; else root.dataset[k] = was[k];
    }
  }
  return out;
}
