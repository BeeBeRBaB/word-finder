// Level mode: an account plays levels 1, 2, 3, ... forever. Pure — the store is injected.
// Level n's category, subject and puzzle seed are a function of (account seed, n) and the
// catalog, so every device deals the same level. Changing a hash here, or adding a category
// or subject, re-deals every account's unplayed levels.
import { makeRng, fnv1a } from './rng.js';
import { safeStore, isRecord } from './storage.js';
import { DIFFICULTY_NAMES } from './scoring.js';
import { PRESETS } from './layout.js';

export const LEVELS_KEY = 'wordfinder-levels-v1';
export const HISTORY_MAX = 50;

export type Difficulty = 'easy'|'normal'|'hard';
export type LevelResult = {level:number, subject:string, difficulty:Difficulty, score:number, ms:number,
  reveals:number, at:number};
export type LevelEvent = {word:string, at:number, revealed:boolean};
/** An unfinished level, so another device can
 * resume it. `size` is its board's width, which builds before 2026-10-03 did not keep. */
export type LevelCurrent = {level:number, subject:string, difficulty:Difficulty, events:LevelEvent[],
  elapsedMs:number, size?:number};
/** `level` is the next one to play (>= 1). */
export type LevelProgress = {v:1, seed:number, level:number, points:number, history:LevelResult[],
  current:LevelCurrent|null};
export type LevelStore = Pick<Storage,'getItem'|'setItem'|'removeItem'>;

// Distinct salts keep the puzzle, category and subject streams uncorrelated.
const SALT_PUZZLE = 0x2545f491, SALT_CATEGORY = 0x6c8e9cf5, SALT_SUBJECT = 0x3c6ef372;

/** murmur3's 32-bit finalizer: a bijection on uint32 with full avalanche. */
function fmix32(h: number): number {
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** Fold integers into a uint32. Each step is a bijection in its part, so two values of the
 * last part that differ mod 2^32 never collide. */
function hash(...parts: number[]): number {
  let h = 0;
  for (const p of parts) h = fmix32(((h ^ p) + 0x9e3779b9) | 0);
  return h;
}

const isInt = (n: unknown): n is number => Number.isInteger(n);
const isFiniteNum = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const isTime = (n: unknown): n is number => isFiniteNum(n) && n >= 0;
const isLevel = (n: unknown): n is number => isInt(n) && n >= 1;
const isText = (s: unknown): s is string => typeof s === 'string' && s.length > 0;
const isDifficulty = (d: unknown): d is Difficulty => typeof d === 'string' && Object.keys(DIFFICULTY_NAMES).includes(d);
/** A board width this build deals. */
const isSize = (n: unknown): n is number => Object.values(PRESETS).some(p => p.size === n);

function checkLevel(level: number): void {
  if (!isLevel(level)) throw new RangeError(`level must be an integer >= 1, got ${level}`);
}

function checkList(ids: string[], what: string): number {
  if (!Array.isArray(ids) || ids.length === 0) throw new RangeError(`${what} must be a non-empty list`);
  return ids.length;
}

export function newProgress(seed: number): LevelProgress {
  return { v: 1, seed: seed >>> 0, level: 1, points: 0, history: [], current: null };
}

function toResult(r: unknown): LevelResult|null {
  if (!isRecord(r)) return null;
  const { level, subject, difficulty, score, ms, reveals, at } = r;
  if (!isLevel(level) || !isText(subject) || !isDifficulty(difficulty) || !isFiniteNum(score)
    || !isTime(ms) || !isInt(reveals) || reveals < 0 || !isTime(at)) return null;
  return { level, subject, difficulty, score, ms, reveals, at };
}

/** All or nothing: one bad event voids the whole in-progress level. */
function toCurrent(c: unknown): LevelCurrent|null {
  if (!isRecord(c)) return null;
  const { level, subject, difficulty, events, elapsedMs, size } = c;
  if (!isLevel(level) || !isText(subject) || !isDifficulty(difficulty) || !isTime(elapsedMs)
    || !Array.isArray(events) || (size !== undefined && !isSize(size))) return null;
  const out: LevelEvent[] = [];
  for (const e of events) {
    if (!isRecord(e) || !isText(e.word) || !isTime(e.at) || typeof e.revealed !== 'boolean') return null;
    out.push({ word: e.word, at: e.at, revealed: e.revealed });
  }
  return { level, subject, difficulty, events: out, elapsedMs, ...(size === undefined ? {} : { size }) };
}

/** A fresh, trusted copy, or null without a v:1 record and a uint32 seed. Otherwise lenient:
 * bad history entries are dropped singly, a bad or stale `current` is dropped, and level and
 * points are clamped to integers (>= 1, >= 0). */
export function normalizeProgress(raw: unknown): LevelProgress|null {
  if (!isRecord(raw) || raw.v !== 1) return null;
  const { seed } = raw;
  if (!isInt(seed) || seed < 0 || seed > 0xffffffff) return null;
  const level = isFiniteNum(raw.level) ? Math.max(1, Math.floor(raw.level)) : 1;
  const points = isFiniteNum(raw.points) ? Math.max(0, Math.floor(raw.points)) : 0;
  const history: LevelResult[] = [];
  if (Array.isArray(raw.history)) {
    for (const h of raw.history) { const r = toResult(h); if (r) history.push(r); }
  }
  const current = toCurrent(raw.current);
  return {
    v: 1, seed, level, points, history: history.slice(-HISTORY_MAX),
    current: current && current.level === level ? current : null,
  };
}

/** The puzzle seed for a level: a bijection in `level`, so no two levels < 2^32 share one. */
export function levelSeed(accountSeed: number, level: number): number {
  return hash(SALT_PUZZLE, accountSeed, level);
}

const rawCycle = (seed: number, cycle: number, sorted: string[]): string[] => makeRng(hash(SALT_CATEGORY, seed, cycle)).shuffle(sorted);

/** One cycle's category order, never opening on the previous cycle's last. Swapping slots 0
 * and 1 leaves the last slot alone, so the previous cycle's last is its raw shuffle's. */
function cycleOrder(seed: number, cycle: number, sorted: string[]): string[] {
  const n = sorted.length;
  // With two categories, cycle 0's order is the only one that never repeats back to back.
  if (n === 2) return rawCycle(seed, 0, sorted);
  const order = rawCycle(seed, cycle, sorted);
  if (n > 2 && cycle > 0 && order[0] === rawCycle(seed, cycle - 1, sorted)[n - 1]) {
    [order[0], order[1]] = [order[1], order[0]];
  }
  return order;
}

/** Level n's category: every one of the (distinct) ids once per cycle of ids.length levels, in
 * a seeded order per cycle. Sorted first, so the catalog's listing order does not matter. */
export function levelCategory(accountSeed: number, level: number, categoryIds: string[]): string {
  checkLevel(level);
  const n = checkList(categoryIds, 'categoryIds');
  const i = level - 1;
  return cycleOrder(accountSeed, Math.floor(i / n), [...categoryIds].sort())[i % n];
}

/** Level n's subject, once its category module has loaded. `categoryCount` is the length of
 * the list given to levelCategory: it says how many times this category came up before, and
 * is a parameter so this module never imports the catalog. No subject repeats until every
 * subject in the category has been dealt. */
export function levelSubject(accountSeed: number, level: number, categoryId: string, subjectIds: string[], categoryCount: number): string {
  checkLevel(level);
  const m = checkList(subjectIds, 'subjectIds');
  if (!isLevel(categoryCount)) throw new RangeError(`categoryCount must be an integer >= 1, got ${categoryCount}`);
  const visit = Math.floor((level - 1) / categoryCount);
  const round = Math.floor(visit / m);
  const rng = makeRng(hash(SALT_SUBJECT, accountSeed, fnv1a(categoryId), round));
  return rng.shuffle([...subjectIds].sort())[visit % m];
}

/** Bank a finished level. A result for any level but the current one (stale, duplicate or
 * malformed) returns `progress` itself. Never mutates its input. */
export function recordLevel(progress: LevelProgress, result: LevelResult): LevelProgress {
  const r = toResult(result);
  if (!r || r.level !== progress.level) return progress;
  return {
    ...progress,
    level: progress.level + 1,
    points: Math.max(0, Math.floor(progress.points + r.score)),
    history: [...progress.history, r].slice(-HISTORY_MAX),
    current: null,
  };
}

/** Keep the in-progress level; one for another level, or malformed, returns `progress` itself. */
export function saveCurrent(progress: LevelProgress, current: LevelCurrent): LevelProgress {
  const c = toCurrent(current);
  if (!c || c.level !== progress.level) return progress;
  return { ...progress, current: c };
}

const eventCount = (p: LevelProgress): number => (p.current ? p.current.events.length : 0);

/** @returns the width of the board its level in progress is on;
 * 0 when there is none, or it does not say (builds before 2026-10-03 did not keep it) */
const boardOf = (p: LevelProgress): number => p.current?.size ?? 0;

/** Pick one whole record, never splice two. Different seeds: remote, since the account's seed
 * is authoritative. Same seed: higher level, then points, then of two games of the level on boards
 * of different sizes the one on the smaller board, which every device can deal (a phone, which
 * cannot deal the large one, starts such a level over on its own), then events in `current`, then
 * remote. Both sides are normalized, so garbage counts as null; null only when both are. */
export function mergeProgress(local: unknown, remote: unknown): LevelProgress|null {
  const l = normalizeProgress(local), r = normalizeProgress(remote);
  if (!l || !r) return r ?? l;
  if (l.seed !== r.seed) return r;
  const a = boardOf(l), b = boardOf(r);
  const lead = l.level - r.level || l.points - r.points || (a && b ? b - a : 0) || eventCount(l) - eventCount(r);
  return lead > 0 ? l : r;
}

/** The local copy of a signed-in player's progress. A missing, throwing or garbled store
 * degrades to null and never throws into the game. */
export function makeLevelStore(deps: { store?: LevelStore|null; } = {}) {
  const kv = safeStore(deps.store);
  return {
    load(): LevelProgress|null {
      const raw = kv.get(LEVELS_KEY);
      try { return raw ? normalizeProgress(JSON.parse(raw)) : null; } catch { return null; }
    },
    /** An invalid record is not written. */
    save(p: LevelProgress): void {
      const n = normalizeProgress(p);
      if (n) kv.set(LEVELS_KEY, JSON.stringify(n));
    },
    clear(): void { kv.remove(LEVELS_KEY); },
  };
}
