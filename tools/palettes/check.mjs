// AA contrast and distinctness of every theme's colours in both flavours, read from the token
// blocks in src/styles.css so what is checked is what ships. Usage: npx tsx tools/palettes/check.mjs [css]
import fs from 'node:fs';
import { THEMES } from '../../src/appearance.js';

const css = fs.readFileSync(process.argv[2] ?? new URL('../../src/styles.css', import.meta.url), 'utf8').replace(/\/\*[^]*?\*\//g, '');
/** The theme's declared tokens in one flavour; the default theme is the bare blocks. */
function tokens(theme, mode) {
  const t = theme === THEMES[0] ? ':root' : `:root[data-theme="${theme}"]`;
  const sel = mode === 'dark' ? `${t}, ${t}[data-appearance="dark"]{` : `${t}[data-appearance="light"]{`;
  const at = css.indexOf(sel);
  if (at < 0) return null;
  const body = css.slice(at + sel.length, css.indexOf('}', at));
  return Object.fromEntries(body.split(';').map(d => d.split(/:(.*)/s)).filter(d => d.length > 1).map(([k, v]) => [k.trim(), v.trim()]));
}
const KEYS = { bg: '--bg', surface: '--surface', border: '--border', text: '--text', strong: '--text-strong', muted: '--muted',
  label: '--label', hint: '--hint', accent: '--accent', accentText: '--accent-text', accentInk: '--accent-ink', sel: '--pill-sel',
  foundText: '--found-text', edge: '--edge', wash: '--accent-wash' };
const hex = h => { h = h.replace('#', ''); if (h.length === 3) h = [...h].map(c => c + c).join(''); return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)); };
const parse = c => c.startsWith('#') ? [...hex(c), 1] : c.match(/[\d.]+/g).map(Number);
const over = (fg, bg) => { const [r, g, b, a] = parse(fg), B = parse(bg); return [r * a + B[0] * (1 - a), g * a + B[1] * (1 - a), b * a + B[2] * (1 - a), 1]; };
const lum = ([r, g, b]) => { const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }; return .2126 * f(r) + .7152 * f(g) + .0722 * f(b); };
/** color-mix(in srgb, a p%, b). */
const mix = (a, p, b) => [0, 1, 2].map(i => a[i] * p + b[i] * (1 - p)).concat(1);
/** The colour t of the way from a to b, interpolated in OKLab. */
const lin = v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }, gam = v => 255 * Math.min(1, Math.max(0, v <= .0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - .055));
const toLab = c => { const [r, g, b] = c.slice(0, 3).map(lin);
  const l = Math.cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * b), m = Math.cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * b), s = Math.cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * b);
  return [.2104542553 * l + .793617785 * m - .0040720468 * s, 1.9779984951 * l - 2.428592205 * m + .4505937099 * s, .0259040371 * l + .7827717662 * m - .808675766 * s]; };
const fromLab = ([L, A, Bb]) => { const l = (L + .3963377774 * A + .2158037573 * Bb) ** 3, m = (L - .1055613458 * A - .0638541728 * Bb) ** 3, s = (L - .0894841775 * A - 1.291485548 * Bb) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + .2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - .3413193965 * s, -.0041960863 * l - .7034186147 * m + 1.707614701 * s].map(gam).concat(1); };
const mixLab = (a, b, t) => { const x = toLab(a), y = toLab(b); return fromLab(x.map((v, i) => v + (y[i] - v) * t)); };
const cr = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
// OKLCH-ish chroma/hue via simple RGB->HSL for reporting distinctness.
const hsl = c => { let [r, g, b] = parse(c).map(v => v / 255); const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2; let h = 0, s = 0;
  if (mx !== mn) { const d = mx - mn; s = l > .5 ? d / (2 - mx - mn) : d / (mx + mn); h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; } return [h, s, l]; };
let fail = 0; const out = [];
for (const t of THEMES) for (const m of ['light', 'dark']) {
  const tok = tokens(t, m); if (!tok) { console.log(`FAIL no ${m} block for ${t}`); fail++; continue; }
  const miss = [...Object.values(KEYS), '--pill-1', '--pill-2', '--pill-3', '--pill-4'].filter(k => !(k in tok));
  if (miss.length) { console.log(`FAIL ${t}/${m} missing ${miss.join(',')}`); fail++; continue; }
  const p = { ...Object.fromEntries(Object.entries(KEYS).map(([k, v]) => [k, tok[v]])), pills: [1, 2, 3, 4].map(i => tok[`--pill-${i}`]) };
  const S = parse(p.surface), B = parse(p.bg);
  const checks = [['text/surface', parse(p.text), S, 4.5], ['text/bg', parse(p.text), B, 4.5], ['strong/bg', parse(p.strong), B, 4.5], ['muted/bg', parse(p.muted), B, 4.5], ['muted/surface', parse(p.muted), S, 4.5],
    ['label/bg', parse(p.label), B, 4.5], ['hint/bg', parse(p.hint), B, 4.5], ['hint/surface (the Settings card)', parse(p.hint), S, 4.5], ['accentText/bg', parse(p.accentText), B, 4.5], ['accentText/surface', parse(p.accentText), S, 4.5], ['accentInk/accent', parse(p.accentInk), parse(p.accent), 4.5],
    ['accent/surface (control edge)', parse(p.accent), S, 3], ['strong/surface (counts and card labels)', parse(p.strong), S, 4.5], ['text on sel', parse(p.text), over(p.sel, p.surface), 4.5],
    // --edge outlines the selects, the Settings rows, the tiles and the fields, so it must stand out
    // from the card and the ground.
    ['edge/surface', parse(p.edge), S, 3], ['edge/bg', parse(p.edge), B, 3],
    // The Levels avatar's initial, on the accent wash over the dialog's card.
    ['accentText on the accent wash', parse(p.accentText), over(p.wash, p.surface), 4.5],
    // A surface key is a 10% wash of the text over the surface (--key).
    ['strong on a surface key', parse(p.strong), over(`rgba(${parse(p.text).slice(0, 3).join(',')},.1)`, p.surface), 4.5],
    ...p.pills.map((c, i) => [`foundText on pill${i + 1}`, parse(p.foundText), over(c, p.surface), 4.5]),
    // The Style setting's fills (src/styles.css, after "Styles (settings.ts STYLES"): Tape's paler
    // stripe, the pill 72% with white, and every step of Gradient's blend of a pill into the next, in
    // OKLab as the browser draws it.
    ...p.pills.map((c, i) => [`foundText on Tape's stripe on pill${i + 1}`, parse(p.foundText), mix(parse(c), .72, [255, 255, 255, 1]), 4.5]),
    ...p.pills.flatMap((c, i) => [...Array(11).keys()].map(k => [`foundText on Gradient pill${i + 1}->${(i + 1) % 4 + 1} at ${k * 10}%`,
      parse(p.foundText), mixLab(parse(c), parse(p.pills[(i + 1) % 4]), k / 10), 4.5])),
    // Neon's tube is a line on the board (non-text, 3:1): pale on a dark ground, the pill 62% with
    // white; deep on a light one, the pill 52% with black in OKLCh, which keeps
    // the pill's hue (OKLab gives the same colour, black being at its origin).
    ...p.pills.map((c, i) => [`Neon tube of pill${i + 1} on bg`, m === 'dark' ? mix(parse(c), .62, [255, 255, 255, 1]) : mixLab(parse(c), [0, 0, 0, 1], .48), B, 3]),
    // Over a background the header is --surface at 88% and the list's count row at 90% (src/styles.css):
    // what is written on them must pass over the darkest and the lightest background there can be,
    // which bounds every other. The board and the words are clear glass at the look's own share,
    // which tools/sims/backgrounds/glass.mjs measures over every background instead.
    ...['#000000', '#ffffff'].flatMap(g => [['text', p.text], ['strong', p.strong], ['muted', p.muted], ['label', p.label], ['accentText', p.accentText]]
      .map(([n, c]) => [`${n} on a card over ${g}`, parse(c), over(`rgba(${S.slice(0, 3).join(',')},.88)`, g), 4.5]))];
  for (const [n, a, b, min] of checks) { const r = cr(a, b); if (r < min) { console.log(`FAIL ${t}/${m} ${n} ${r.toFixed(2)} < ${min}`); fail++; } }
  const [h, , l] = hsl(p.bg); const rgb = parse(p.bg).slice(0, 3); const chroma = (Math.max(...rgb) - Math.min(...rgb)) / 255;
  out.push({ t, m, bg: p.bg, hue: Math.round(h), sat: +chroma.toFixed(2), light: +l.toFixed(2) });
}
// Distinctness: themes within one mode should not share a background look.
for (const m of ['light', 'dark']) {
  const rows = out.filter(o => o.m === m);
  console.log(`\n${m} backgrounds (hue° / chroma / lightness):`);
  for (const o of rows) console.log(`  ${o.t.padEnd(11)} ${o.bg}  ${String(o.hue).padStart(3)}° s=${o.sat} l=${o.light}`);
  let close = 0;
  for (let i = 0; i < rows.length; i++) for (let j = i + 1; j < rows.length; j++) {
    const a = rows[i], b = rows[j], dh = Math.min(Math.abs(a.hue - b.hue), 360 - Math.abs(a.hue - b.hue));
    const bothGrey = a.sat < .04 && b.sat < .04;
    if ((dh < 25 && Math.abs(a.sat - b.sat) < .06 && Math.abs(a.light - b.light) < .06) || (bothGrey && Math.abs(a.light - b.light) < .06)) { console.log(`  TOO SIMILAR: ${a.t} ~ ${b.t}`); close++; }
  }
  if (close) fail++;
  // No floor on how pale or how dark the grounds are: the themes picked on 2026-11-29 are pale
  // tints in Light and near-black in Dark on purpose, each told apart by its accent and pills.
  const avgSat = rows.reduce((s, o) => s + o.sat, 0) / rows.length;
  console.log(`  average background chroma ${avgSat.toFixed(2)}`);
}
console.log(fail ? `\n${fail} problem(s)` : '\nALL CHECKS PASS'); process.exit(fail ? 1 : 0);
