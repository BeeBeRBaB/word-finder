import type { Bucket } from './puzzle.js';
export type Preset = {size:number, count:number, minCell:number, mix:Bucket[]};

// size, count and mix travel together: a 9-12 letter bucket is nonsense on a 10x10 grid.
// minCell is a legibility floor — below it the board scrolls rather than shrinking (styles.css,
// --min-cell). Where the board goes and how big it is otherwise is styles.css's alone.
export const PRESETS: { full: Preset; compact: Preset; } = {
  full: {
    // 20, not 30 (owner 2026-11-30: one 13x13 board on every device): an iPhone's cells are 25-34px,
    // so a 30px floor overflowed it. The letters keep a floor of their own (styles.css, .cell).
    size: 13, count: 12, minCell: 20,
    mix: [{ min: 3, max: 5, take: 3 }, { min: 6, max: 8, take: 5 }, { min: 9, max: 12, take: 4 }],
  },
  compact: {
    // No new deal uses it since 2026-11-30. It stays so a phone's 10x10 board saved before then, or a
    // level in progress on one, restores and plays at 10x10 until it ends.
    size: 10, count: 8, minCell: 16,
    mix: [{ min: 3, max: 4, take: 2 }, { min: 5, max: 6, take: 3 }, { min: 7, max: 9, take: 3 }],
  },
};

/** The board every new deal uses, on every device (owner 2026-11-30: "uniform board sizes and same
 * number of words"). */
export const DEAL: Preset = PRESETS.full;

/** The board a saved game or level `size` wide goes back on: the old 10x10 one for a board a phone
 * dealt before 2026-11-30, else the one every device deals now. */
export function shapeOf(size: number|undefined): Preset {
  return size === PRESETS.compact.size ? PRESETS.compact : PRESETS.full;
}

// Difficulty is the words, not their directions: Easy leans short, Hard leans long. Every
// subject can fill each mix (thinnest pools: 8 of 3-5, 12 of 6-8, 8 of 9-12 letters), and
// pickWords backfills a short bucket anyway. Normal is each preset's own mix. The compact mixes
// stay to rebuild a level begun on a 10x10 board, which is dealt again from its seed.
export const MIXES: Record<'easy'|'hard',{ full: Bucket[]; compact: Bucket[]; }> = {
  easy: {
    full: [{ min: 3, max: 5, take: 6 }, { min: 6, max: 8, take: 6 }],
    compact: [{ min: 3, max: 4, take: 4 }, { min: 5, max: 6, take: 4 }],
  },
  hard: {
    full: [{ min: 3, max: 5, take: 2 }, { min: 6, max: 8, take: 5 }, { min: 9, max: 12, take: 5 }],
    compact: [{ min: 3, max: 4, take: 1 }, { min: 5, max: 6, take: 3 }, { min: 7, max: 9, take: 4 }],
  },
};

/** The word mix a deal of this shape draws at this difficulty. */
export function mixFor(shape: { size: number; mix: Bucket[]; }, difficulty: 'easy'|'normal'|'hard'): Bucket[] {
  if (difficulty === 'normal') return shape.mix;
  return MIXES[difficulty][shape.size === PRESETS.compact.size ? 'compact' : 'full'];
}

/** Whether this DEVICE is a tablet or larger: the shorter side of its `screen` 480px or more. `screen`,
 * not the viewport, so an iPad in Slide Over is still one; `min()` because iOS reports portrait values
 * in both orientations and Android swaps them. */
export function largeScreen({ screenW, screenH }: { screenW: number; screenH: number; }): boolean {
  return Math.min(screenW, screenH) >= 480;
}

/**
 * Whether the window is the whole screen, held the way `orientation` says when it is known: where
 * an iPad Home Screen app's launch ends. `screen` is portrait in both orientations on iOS. */
export function fillsScreen({ vw, vh, screenW, screenH, landscape }: { vw: number; vh: number; screenW: number; screenH: number; landscape?: boolean; }): boolean {
  const near = (a: number, b: number) => Math.abs(a - b) <= 1;
  return near(Math.max(vw, vh), Math.max(screenW, screenH)) && near(Math.min(vw, vh), Math.min(screenW, screenH))
    && (landscape === undefined || landscape === vw > vh);
}
