// The Style page: a card per style, each a word of four letters found in that style, drawn by the
// board's own .pill rules in the current theme's colours (styles.css scopes a style's rules
// to a .stylemini carrying its data-style as well as to the root), so a card cannot drift from the
// board. Random's card is one letter in each of four styles. Pure markup: main.ts places it.
import { CHOICES, STYLES } from './settings.js';

/** The word each card finds. */
const WORD = 'WORD';
/** Random's card: a letter of WORD in each of these, in the four found colours. */
export const RANDOM_MIX: readonly string[] = Object.freeze(['blocks', 'hexes', 'diamonds', 'stars']);

/** @returns a style's name as the page shows it */
export const styleName = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** A word in one style: its pill across the cells, then its letters, found (never .cell, which
 * stands for the board's own letters). `colour` is the found
 * colour's number, 1 to 4. A one-letter word has no steps, so its pitch is set to a cell. */
function wordMarkup(style: string, word: string, colour: number): string {
  const n = word.length - 1;
  const run = n ? `--len:${n};--steps:${n}` : '--len:0;--steps:1;--step:var(--cell)';
  return `<span class="stylemini" data-style="${style}" style="--n:${word.length}"><i class="pill p${colour}" style="${run}"></i>`
    + [...word].map(c => `<b>${c}</b>`).join('') + '</span>';
}

/** A card's picture: WORD in `style`, or under Random a letter in each of RANDOM_MIX. */
export function pictureMarkup(style: string, colour: number = 1): string {
  const words = style === 'random'
    ? RANDOM_MIX.map((s, i) => wordMarkup(s, WORD[i], i + 1)).join('')
    : wordMarkup(STYLES.includes(style) ? style : STYLES[0], WORD, colour);
  return `<span class="stylestrip" aria-hidden="true">${words}</span>`;
}

/** Every style as a card: a radio, its picture, its name. The found colours take turns, so the page
 * shows the theme's four. */
export function tilesMarkup(choices: readonly string[] = CHOICES.style): string {
  return choices.map((s, i) => `<label class="tile styletile" data-pick="${s}"><input type="radio" name="style" value="${s}">`
    + `<span class="tilepic stylepic">${pictureMarkup(s, i % 4 + 1)}</span><span class="tilename">${styleName(s)}</span></label>`).join('');
}

/** The Style row's picture and name: the style the board shows, and under Random its name with
 * Random under it, as the Background row does. */
export function summaryMarkup(setting: string, shown: string): string {
  const style = setting === 'random' ? shown : setting;
  return `<span class="stylechip">${pictureMarkup(style)}</span><span class="bgsum"><span class="bgname">${styleName(style)}</span>`
    + `${setting === 'random' ? '<span class="bgtag">Random</span>' : ''}</span>`;
}
