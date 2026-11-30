// Shared by the subject backgrounds, and not a background itself: which icons a subject
// shows, which way they face, their sprites, and the start the hand-built ones share.

import { fnv1a, makeRng } from '../rng.js';
import { importIcons } from '../lazy.js';
import { categoryOf } from '../catalog.js';
import { frameLoop, hostCanvas } from './frame-loop.js';
import { CATEGORY_ICONS, CATEGORY_MOTION, FACING, SUBJECT_ICONS, SUBJECT_MOTION } from './subject-icons.js';

/** Seeds give each subject this many fixed scenes: three layouts, each with two heroes. */
export const VARIANTS = 6;

/** The theme's colours, or `fallback` alone while they are empty (the stylesheet not applied yet). */
export function sceneColors(colors: string[], fallback: string): string[] {
  const given = colors.filter(Boolean);
  return given.length ? given : [fallback];
}

/** The category whose icons a subject shows: its own, else nature's. */
function iconCategory(subject: string): string {
  const cat = categoryOf(subject);
  return CATEGORY_ICONS[cat] ? cat : 'nature';
}

/** The subject's own icons, else its category's, hero first. @param subject e.g. 'animals/frogs' */
export function iconsFor(subject: string): string[] {
  return (SUBJECT_ICONS[subject] ?? CATEGORY_ICONS[iconCategory(subject)]).split(' ');
}

/** Which way an icon is drawn facing: -1 left, 1 right, 0 front-on or symmetric. */
export function facingOf(id: string): number {
  return FACING[id] ?? 0;
}

/** The motion id the subject moves with (subject-motion.ts), else its category's, else drift. */
export function motionFor(subject: string): string {
  return SUBJECT_MOTION[subject] ?? CATEGORY_MOTION[categoryOf(subject)] ?? 'drift';
}

/** The variant a seed picks, and its layout rng's seed: the same subject and variant give the same scene. */
export function variantOf(subject: string, seed: number): { layout: number; hero: number; seed: number; } {
  const v = (seed >>> 0) % VARIANTS;
  return { layout: v % 3, hero: Math.floor(v / 3), seed: (fnv1a(subject) ^ Math.imul(v + 1, 0x9E3779B1)) >>> 0 };
}

/** The ids with the chosen hero moved to the front. */
export function withHero(ids: string[], hero: number): string[] {
  const k = Math.min(hero, ids.length - 1);
  return [ids[k], ...ids.filter((_, i) => i !== k)];
}

const drawings: Map<string,Promise<Readonly<Record<string,string>>>> = new Map();

/** The drawings of every icon a subject's category maps: one file, loaded once, and again after a failure. */
export function drawingsFor(subject: string): Promise<Readonly<Record<string,string>>> {
  const file = iconCategory(subject);
  let p = drawings.get(file);
  if (!p) {
    p = importIcons(file).then(m => m.ICONS, (e) => { drawings.delete(file); throw e; });
    drawings.set(file, p);
  }
  return p;
}

/** A standalone SVG for one drawing: `color` tints one in currentColor; a flat one keeps its own. */
function iconSvg(markup: string, color: string, px: number): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="${px}" height="${px}">` +
    `<g fill="${color}" color="${color}">${markup}</g></svg>`;
}

/** Rasterises each of the subject's icons once, `px` square, in colorOf(i); drawings that failed
 * to load (offline) are tried again online. `ready` runs as each lands; the cancel drops the rest. */
export function iconSprites(ids: string[], colorOf: (i: number) => string, px: number, ready: (i: number,sprite: HTMLCanvasElement) => void, opts: { subject?: string; }): () => void {
  let live = true, landed = false;
  const load = () => drawingsFor(opts.subject ?? '').then((icons) => {
    removeEventListener('online', load);
    if (landed) return;   // a retry that was already on its way
    landed = true;
    ids.forEach((id, i) => {
      if (!live) return;
      const img = new Image();
      img.onload = () => {
        if (!live) return;
        const s = document.createElement('canvas');
        s.width = s.height = px;
        s.getContext('2d')?.drawImage(img, 0, 0, px, px);
        ready(i, s);
      };
      img.src = 'data:image/svg+xml,' + encodeURIComponent(iconSvg(icons[id] ?? '', colorOf(i), px));
    });
  }, () => {});
  addEventListener('online', load);
  load();
  return () => { live = false; removeEventListener('online', load); };
}

export type IconOptions = {colors:string[], dark:boolean, reducedMotion:boolean, subject:string, seed?:number};

/**
 * The start the hand-built icon backgrounds share (frame-loop.ts, not stage.ts): the variant, ids
 * hero first, a seeded rng whose first draw is hue0, the host canvas and the sprites. Null without a 2d canvas.
 * @param pick narrows the theme's colours before hue0 is drawn
 */
export function iconBase(host: HTMLElement, opts: IconOptions, pick = (all: string[]) => all) {
  const colors = pick(sceneColors(opts.colors, opts.dark === false ? '#555' : '#bbb'));
  const reduced = !!opts.reducedMotion;
  const { layout, hero, seed } = variantOf(opts.subject, opts.seed ?? 0);
  const ids = withHero(iconsFor(opts.subject), hero);
  const rng = makeRng(seed);
  const hue0 = rng.int(colors.length);
  const hue = (i: number): string => colors[(hue0 + i) % colors.length];
  const layer = hostCanvas(host);
  if (!layer) return null;
  const { cv } = layer;
  const sprites: (HTMLCanvasElement|null)[] = ids.map(() => null);
  let cancel = () => {};
  return { ...layer, colors, reduced, layout, seed, ids, rng, hue0, hue, sprites,
    /** (Re)rasterises `list` at px (rounded) into sprites, dropping any still loading, and calls
     * `ready` as each lands; `shape` may wrap one first. */
    load(px: number, ready: () => void, colorOf = hue, list = ids, shape = (s: HTMLCanvasElement, _i: number) => s): void {
      cancel();
      cancel = iconSprites(list, colorOf, Math.round(px), (i, s) => { sprites[i] = shape(s, i); ready(); }, opts);
    },
    /** Starts the 30fps loop; returns stop, which undoes everything. */
    run(resize: () => void, tick: (dt: number) => void): () => void {
      const stop = frameLoop(host, resize, tick, reduced);
      return () => { cancel(); stop(); cv.remove(); };
    },
  };
}
