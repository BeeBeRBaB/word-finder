// Player preferences other than the look (appearance.ts) and least-seen (progress.ts):
// one record, validated field by field, stored under one key. Pure: the store is injected,
// and a missing, throwing or garbled one degrades to the defaults, never into the game.
import { safeStore } from './storage.js';
import { BACKGROUNDS } from './backgrounds.js';
import { makeRng } from './rng.js';

export const SETTINGS_KEY = 'wordfinder-settings-v1';
// The standalone key auto-start was stored under before this record existed.
const LEGACY_AUTO_KEY = 'wordfinder-autonext';

/** bgmode: how the background is chosen (backgrounds.ts resolveBackground); art is Manual's pick.
 * There is no board setting since every device deals one board (2026-11-30): a stored `board` is dropped.
 * style: how found words and the cards are drawn (STYLES), or Random, which picks one per deal. */
export type Settings = {bgmode:'theme'|'random'|'manual', art:string,
  difficulty:'normal'|'easy'|'hard', letters:'normal'|'large', motion:'system'|'reduce',
  sound:boolean, vibrate:boolean, reveal:boolean, autoNext:boolean,
  style:Style|'random'};
/** The styles a board can be drawn in, Beads first (the default). */
export type Style = 'beads'|'blocks'|'hexes'|'diamonds'|'stars'|'glass'|'arrow'|'ribbon'|'wave'|'cloud'|'brush'|'neon';
export type SettingsStore = Pick<Storage,'getItem'|'setItem'>;

export const DEFAULTS: Readonly<Settings> = Object.freeze({
  bgmode: 'theme', art: 'drift', difficulty: 'normal', letters: 'normal', motion: 'system',
  sound: true, vibrate: true, reveal: true, autoNext: true, style: 'beads',
});

/** The allowed values of each multiple-choice setting, default first. */
export const CHOICES = Object.freeze({
  bgmode: ['theme', 'random', 'manual'], art: BACKGROUNDS.map(b => b.id),
  difficulty: ['normal', 'easy', 'hard'], letters: ['normal', 'large'], motion: ['system', 'reduce'],
  style: ['beads', 'blocks', 'hexes', 'diamonds', 'stars', 'glass', 'arrow', 'ribbon', 'wave', 'cloud', 'brush', 'neon', 'random'],
});
const FLAGS = ['sound', 'vibrate', 'reveal', 'autoNext'];

/** The styles a board can be drawn in: the root's data-style in styles.css, and a Style card's. */
export const STYLES: readonly string[] = Object.freeze(CHOICES.style.filter(s => s !== 'random'));

/** Styles there were once, each drawn as Beads now: Tiles, the line styles the owner found alike or
 * no use, and the bars that read as one another (Highlighter, Tape, Gradient, Glow; 2026-11-29). */
export const RETIRED_STYLES: readonly string[] = Object.freeze(['tiles', 'outline', 'stamp', 'brackets', 'chain', 'dots', 'underline',
  'highlighter', 'tape', 'gradient', 'glow']);

/** A board's saved style, when it is one there still is: a retired one is drawn as Beads. */
export function savedStyle(s: unknown): string|undefined {
  if (typeof s === 'string' && RETIRED_STYLES.includes(s)) return STYLES[0];
  return typeof s === 'string' && STYLES.includes(s) ? s : undefined;
}

/** The style a deal shows: the setting, or under Random one picked by the deal's seed, never
 * `previous`, so a new game always changes it. Off by one from the seed so it does not move in step
 * with a Random background, which picks from the same seed. */
export function pickStyle(setting: string, seed: number, previous: string = ''): string {
  if (setting !== 'random') return STYLES.includes(setting) ? setting : STYLES[0];
  const from = STYLES.filter(s => s !== previous);
  return from[makeRng(seed + 1).int(from.length)];
}

/** Keep each field that is valid, default the rest: one bad field never costs the others. */
export function normalizeSettings(raw: unknown): Settings {
  const out = ({ ...DEFAULTS } as Settings);
  if (!raw || typeof raw !== 'object') return out;
  const r = (raw as Record<string, unknown>);
  for (const [k, list] of Object.entries(CHOICES)) {
    if (list.some(v => v === r[k])) (out as any)[k] = r[k];
  }
  for (const k of FLAGS) if (typeof r[k] === 'boolean') (out as any)[k] = r[k];
  // A record from before the mode keeps a background the player picked as Manual. A pick that is
  // gone, as the still backgrounds are, falls back to the theme's own.
  if (!CHOICES.bgmode.some(v => v === r.bgmode)) out.bgmode = out.art === r.art ? 'manual' : 'theme';
  else if (out.bgmode === 'manual' && out.art !== r.art) out.bgmode = 'theme';
  return out;
}

export function makeSettings(deps: { store?: SettingsStore|null; } = {}) {
  const kv = safeStore(deps.store);
  let data: Settings = { ...DEFAULTS };
  const raw = kv.get(SETTINGS_KEY);
  try {
    if (raw) data = normalizeSettings(JSON.parse(raw));
    else if (kv.get(LEGACY_AUTO_KEY) === 'off') data = { ...data, autoNext: false };
  } catch { data = { ...DEFAULTS }; }

  return {
    /** @returns a copy, so a caller cannot change the record behind its back */
    get: (): Settings => ({ ...data }),
    /** Set one field; an invalid value is ignored rather than stored. */
    set<K extends keyof Settings>(key: K, value: Settings[K]): Settings {
      const next = normalizeSettings({ ...data, [key]: value });
      if (next[key] !== value) return { ...data };
      data = next;
      kv.set(SETTINGS_KEY, JSON.stringify(data));
      return { ...data };
    },
  };
}
