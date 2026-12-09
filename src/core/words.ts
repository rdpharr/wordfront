import type { Rng } from "./rng";

/** A slice of a length's words by difficulty: [0, 0.3] is the easiest 30%, [0.7, 1] the hardest. */
export type Band = readonly [number, number];

/**
 * Words grouped by length, each length ordered easiest first. Length 1 is the
 * alphabet (Bullets carry one letter). Entries are "word" or "word factor", where
 * factor is the word's typing difficulty per letter (1 = average); a word without
 * one counts as average. Anything that isn't lowercase a-z is dropped.
 */
export class WordBank {
  private byLen = new Map<number, string[]>();
  private factors = new Map<string, number>();

  constructor(entries: Iterable<string>) {
    for (const raw of entries) {
      const [first, second] = raw.trim().split(/\s+/);
      const w = (first ?? "").toLowerCase();
      if (w.length < 2 || !/^[a-z]+$/.test(w) || this.factors.has(w)) continue;
      const f = Number(second);
      this.factors.set(w, second !== undefined && Number.isFinite(f) && f > 0 ? f : 1);
      const list = this.byLen.get(w.length) ?? [];
      list.push(w);
      this.byLen.set(w.length, list);
    }
    // easiest first; a stable sort keeps the file's order among equals
    for (const list of this.byLen.values()) list.sort((a, b) => this.factor(a) - this.factor(b));
    this.byLen.set(1, "abcdefghijklmnopqrstuvwxyz".split(""));
  }

  bucket(len: number): readonly string[] {
    return this.byLen.get(len) ?? [];
  }

  has(word: string): boolean {
    return this.factors.has(word);
  }

  /**
   * Pick from `[word, weight]` entries whose length is in [lo, hi], by weight:
   * preferably one unused this wave whose first letter isn't in `takenFirsts`,
   * else one unused this wave. Null when every candidate was used this wave.
   * Draws one number from `rng` when there is a candidate, none otherwise.
   */
  pickWeighted(
    rng: Rng,
    entries: readonly (readonly [string, number])[],
    lo: number,
    hi: number,
    takenFirsts: ReadonlySet<string>,
    usedThisWave: ReadonlySet<string>,
  ): string | null {
    const unused = entries.filter(([w]) => w.length >= lo && w.length <= hi && !usedThisWave.has(w));
    const free = unused.filter(([w]) => !takenFirsts.has(w[0]!));
    const pool = free.length ? free : unused;
    if (!pool.length) return null;
    const total = pool.reduce((a, [, x]) => a + x, 0);
    let r = rng.next() * total;
    for (const [w, x] of pool) {
      r -= x;
      if (r < 0) return w;
    }
    return pool[pool.length - 1]![0];
  }

  lengths(): number[] {
    return [...this.byLen.keys()].sort((a, b) => a - b);
  }

  /** Typing difficulty per letter, relative to the list's average (1 for single letters and unknown words). */
  factor(word: string): number {
    return this.factors.get(word) ?? 1;
  }

  /**
   * Pick a word whose length is in [lo, hi], from the `band` slice of that length's
   * difficulty order (the whole length when omitted). Tries up to `tries` words for
   * one that is unused this wave and whose first letter isn't in `takenFirsts`; then
   * settles for one unused this wave; then anything in the slice.
   */
  pick(
    rng: Rng,
    lo: number,
    hi: number,
    takenFirsts: ReadonlySet<string>,
    usedThisWave: ReadonlySet<string>,
    tries: number,
    band?: Band,
  ): string {
    let len = rng.int(lo, hi);
    let bucket = this.bucket(len);
    if (bucket.length === 0) {
      // fall back to the nearest length that has words
      const lens = this.lengths().filter((l) => l >= lo && l <= hi);
      const alt = lens.length ? rng.pick(lens) : this.nearest(len);
      len = alt;
      bucket = this.bucket(len);
    }
    const slice = band ? bandSlice(bucket, band) : bucket;
    for (let i = 0; i < tries; i++) {
      const w = rng.pick(slice);
      if (!usedThisWave.has(w) && !takenFirsts.has(w[0]!)) return w;
    }
    for (let i = 0; i < tries; i++) {
      const w = rng.pick(slice);
      if (!usedThisWave.has(w)) return w;
    }
    return rng.pick(slice);
  }

  private nearest(len: number): number {
    let best = 1;
    for (const l of this.lengths()) if (Math.abs(l - len) < Math.abs(best - len)) best = l;
    return best;
  }
}

/** The part of an easiest-first list a band covers; never empty for a non-empty list. */
export function bandSlice<T>(list: readonly T[], band: Band): readonly T[] {
  const n = list.length;
  const lo = Math.min(1, Math.max(0, Math.min(band[0], band[1])));
  const hi = Math.min(1, Math.max(0, Math.max(band[0], band[1])));
  const start = Math.min(n - 1, Math.floor(lo * n));
  const end = Math.max(start + 1, Math.ceil(hi * n));
  return list.slice(start, end);
}
