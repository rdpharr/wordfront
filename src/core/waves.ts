import type { Tunables } from "./config";
import type { Composition, EnemyKind } from "./types";
import type { Band } from "./words";

/**
 * Enemy counts for wave n (1-based). Running counts start at startMines; each wave
 * adds a Mine up to mineGrowthUntil, then every mineGrowthEvery-th wave does; every
 * destroyerEvery-th wave a Destroyer replaces a Mine; every
 * oppressorEvery-th wave an Oppressor replaces a Destroyer *and* a Mine (this is
 * what the spec's wave table implies from wave 7 on).
 */
export function composition(n: number, w: Tunables["waves"]): Composition {
  let mine = w.startMines;
  let destroyer = 0;
  let oppressor = 0;
  const until = w.mineGrowthUntil;
  const every = Math.max(1, w.mineGrowthEvery);
  for (let i = 1; i <= n; i++) {
    if (until <= 0 || i <= until || (i - until) % every === 0) mine++;
    if (i % w.destroyerEvery === 0) {
      destroyer++;
      mine--;
    }
    if (i % w.oppressorEvery === 0) {
      oppressor++;
      destroyer--;
      mine--;
    }
  }
  return { mine, destroyer, oppressor };
}

/**
 * The slice of a length's words (easiest first) an enemy of `kind` draws from on
 * wave n: slides linearly from the type's start band at rampFrom to its end band at
 * rampTo. Null when the type has no band (Bullets): any word will do.
 */
export function difficultyBand(n: number, kind: EnemyKind, d: Tunables["difficulty"]): Band | null {
  const b = d.bands[kind];
  if (!b) return null;
  const span = d.rampTo - d.rampFrom;
  const t = span <= 0 ? 1 : Math.min(1, Math.max(0, (n - d.rampFrom) / span));
  return [b.start[0] + (b.end[0] - b.start[0]) * t, b.start[1] + (b.end[1] - b.start[1]) * t];
}

/** Letters per second the spawner feeds in on wave n (1-based). */
export function spawnLps(n: number, w: Tunables["waves"]): number {
  const v = w.spawnLettersPerSec * Math.pow(w.spawnLettersPerSecGrowth, n - 1);
  return Math.min(w.spawnLettersPerSecMax, v);
}

/**
 * Seconds to wait after spawning an enemy whose word is worth `letters` letters of
 * effort (its length times its difficulty factor), so enemies arrive spaced by how
 * long their words take to type instead of in a clump.
 */
export function spawnGap(letters: number, lps: number, w: Tunables["waves"]): number {
  return Math.min(w.spawnGapMax, Math.max(w.spawnGapMin, letters / lps));
}

/** Bullets in an Oppressor's fan on wave n: grows from fanCountStart after the first Oppressor wave. */
export function fanCount(n: number, w: Tunables["waves"], o: Tunables["oppressor"]): number {
  const grown = Math.floor(Math.max(0, n - w.oppressorEvery) / Math.max(1, o.fanGrowEvery));
  return Math.min(o.fanCountMax, o.fanCountStart + grown);
}

export function speedFactor(n: number, w: Tunables["waves"]): number {
  return Math.pow(w.speedGrowth, n);
}
