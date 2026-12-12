import type { RawConfig } from "./config";
import type { EnemyKind, SimEvent } from "./types";
import type { WordBank } from "./words";

/**
 * What the game learns about one player's typing, and the practice words it
 * slips into the early waves because of it. The plan also gives experienced
 * players harder words in the early waves (difficultyFloor), from their history alone.
 *
 * Learning happens outside the sim, from the events it already sends: a
 * ProfileLearner watches a run and updates the TypingProfile when the run is
 * over. At the start of the next run buildPlan() turns the profile and the run
 * history into a fixed PracticePlan, which the sim draws from and the run log
 * records, so a run stays a pure function of its seed, config, plan and keys.
 */

export type PracticeTunables = RawConfig["practice"];

/** [attempts, slips, ms total, ms samples]; all four fade together as new keys come in. */
export type PairStat = [number, number, number, number];
/** [level 0..masterLevel, run it last changed in] */
export type WordStat = [number, number];

export interface TypingProfile {
  /** letter pairs ("th": the h typed right after the t, inside one word) */
  pairs: Record<string, PairStat>;
  /** words that gave trouble, in flashcard-style levels; level 0 is the most troublesome */
  words: Record<string, WordStat>;
  /** runs learned from */
  runs: number;
}

/** Words to practise and how strongly, plus which waves get them and how many. */
export interface PracticePlan {
  /**
   * Early waves draw words at least as hard as this wave's (1: no head start), so a
   * player who usually gets far doesn't start on the easiest words. Only the words
   * change: enemy counts and speeds still follow the actual wave.
   */
  difficultyFloor: number;
  /** last wave with practice words (0: none) */
  windowEnd: number;
  /** share of wave 1's words that are practice words; fades evenly to none after windowEnd */
  start: number;
  /** [word, weight] */
  words: [string, number][];
}

export const NO_PRACTICE: PracticePlan = { difficultyFloor: 1, windowEnd: 0, start: 0, words: [] };

export const emptyProfile = (): TypingProfile => ({ pairs: {}, words: {}, runs: 0 });

/** Share of wave n's words (n is 1-based) drawn from the plan. */
export function practiceShare(n: number, plan: PracticePlan): number {
  if (plan.windowEnd <= 0 || n > plan.windowEnd || n < 1 || plan.words.length === 0) return 0;
  return plan.start * (1 - (n - 1) / plan.windowEnd);
}

const fin = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const PAIR_RE = /^[a-z]{2}$/;
const WORD_RE = /^[a-z]{2,}$/;

/** A profile from save.json, with anything malformed dropped; null when there's nothing usable. */
export function cleanProfile(raw: unknown): TypingProfile | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Partial<Record<keyof TypingProfile, unknown>>;
  const p = emptyProfile();
  if (r.pairs && typeof r.pairs === "object") {
    for (const [k, v] of Object.entries(r.pairs)) {
      if (PAIR_RE.test(k) && Array.isArray(v) && v.length === 4 && v.every((x) => fin(x) && x >= 0)) {
        p.pairs[k] = [v[0], v[1], v[2], v[3]];
      }
    }
  }
  if (r.words && typeof r.words === "object") {
    for (const [k, v] of Object.entries(r.words)) {
      if (WORD_RE.test(k) && Array.isArray(v) && v.length === 2 && v.every((x) => fin(x) && x >= 0)) {
        p.words[k] = [Math.floor(v[0]), Math.floor(v[1])];
      }
    }
  }
  p.runs = fin(r.runs) && r.runs >= 0 ? Math.floor(r.runs) : 0;
  return p;
}

/** A plan from a run log's run_start; logs from before practice words existed get none. */
export function cleanPlan(raw: unknown): PracticePlan {
  if (!raw || typeof raw !== "object") return NO_PRACTICE;
  const r = raw as Partial<Record<keyof PracticePlan, unknown>>;
  // logs from before the head start had none
  const difficultyFloor = fin(r.difficultyFloor) && r.difficultyFloor >= 1 ? Math.floor(r.difficultyFloor) : 1;
  if (!fin(r.windowEnd) || !fin(r.start) || !Array.isArray(r.words)) return { ...NO_PRACTICE, difficultyFloor };
  const words = r.words.filter(
    (w): w is [string, number] => Array.isArray(w) && typeof w[0] === "string" && WORD_RE.test(w[0]) && fin(w[1]) && w[1] > 0,
  );
  return { difficultyFloor, windowEnd: r.windowEnd, start: r.start, words: words.map(([w, x]) => [w, x]) };
}

// ------------------------------------------------------------- pair difficulty

interface Averages {
  ms: number;
  slip: number;
}

function averages(p: TypingProfile): Averages {
  let n = 0;
  let slips = 0;
  let ms = 0;
  let msN = 0;
  for (const s of Object.values(p.pairs)) {
    n += s[0];
    slips += s[1];
    ms += s[2];
    msN += s[3];
  }
  return { ms: msN > 0 ? ms / msN : 250, slip: n > 0 ? slips / n : 0.05 };
}

/**
 * How costly a pair is for this player relative to their own average pair (1 =
 * average): its time plus the expected cost of a slip (the jam, then the retype),
 * the same shape as tools/typing_model.py. Each estimate is pulled toward the
 * player's average in proportion to how little data the pair has, so a couple of
 * slips don't brand a pair as hard.
 */
export function pairTrouble(s: PairStat | undefined, avg: Averages, t: PracticeTunables, jamMs: number): number {
  const a = t.minEvidence;
  const [n, slips, ms, msN] = s ?? [0, 0, 0, 0];
  const m = (ms + a * avg.ms) / (msN + a);
  const slip = (slips + a * avg.slip) / (n + a);
  const cost = m + slip * (jamMs + m);
  const avgCost = avg.ms + avg.slip * (jamMs + avg.ms);
  return avgCost > 0 ? cost / avgCost : 1;
}

/** The player's weakest pairs with enough data behind them, worst first. */
export function weakPairs(p: TypingProfile, t: PracticeTunables, jamMs: number, limit = t.weakPairs): { pair: string; trouble: number }[] {
  const avg = averages(p);
  const out: { pair: string; trouble: number }[] = [];
  for (const [pair, s] of Object.entries(p.pairs)) {
    if (s[0] < t.minEvidence) continue;
    const trouble = pairTrouble(s, avg, t, jamMs);
    if (trouble >= t.weakPairAbove) out.push({ pair, trouble });
  }
  out.sort((a, b) => b.trouble - a.trouble || (a.pair < b.pair ? -1 : 1));
  return out.slice(0, limit);
}

// ------------------------------------------------------------- the plan

/**
 * How far the player usually gets: the reachPercentile wave of their last
 * reachRuns runs (nearest rank), or null with fewer than minRuns runs.
 */
export function usualReach(waves: readonly number[], t: PracticeTunables): number | null {
  const recent = waves.slice(-t.reachRuns);
  if (recent.length < t.minRuns) return null;
  const sorted = [...recent].sort((a, b) => a - b);
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil(t.reachPercentile * sorted.length) - 1));
  return sorted[i]!;
}

/** Which waves get practice words and the share on wave 1, from how far the player usually gets. */
export function practiceWindow(waves: readonly number[], t: PracticeTunables): { windowEnd: number; start: number } {
  const reach = usualReach(waves, t);
  if (reach === null) return { windowEnd: t.windowDefault, start: t.startDefault };
  const windowEnd = Math.min(t.windowMax, Math.max(t.windowMin, Math.round(t.windowShare * reach)));
  const span = t.startReachHi - t.startReachLo;
  const k = span <= 0 ? 1 : Math.min(1, Math.max(0, (reach - t.startReachLo) / span));
  return { windowEnd, start: round3(t.startMin + (t.startMax - t.startMin) * k) };
}

/**
 * The wave whose word difficulty the early waves start at: round(difficultyShare x
 * usual reach), at most difficultyMax; 1 (no head start) with too few runs.
 */
export function difficultyFloor(waves: readonly number[], t: PracticeTunables): number {
  const reach = usualReach(waves, t);
  if (reach === null) return 1;
  return Math.min(t.difficultyMax, Math.max(1, Math.round(t.difficultyShare * reach)));
}

const round3 = (x: number) => Math.round(x * 1000) / 1000;

/**
 * The plan for the next run. Practice words: trouble words due for review (level 0
 * weighs most) and unseen words built on the player's weakest pairs, the latter
 * newWordShare of the total weight; none for a player the game knows nothing about.
 * The word-difficulty head start comes from the history alone.
 */
export function buildPlan(
  p: TypingProfile,
  bank: WordBank,
  waves: readonly number[],
  t: PracticeTunables,
  jamMs: number,
): PracticePlan {
  const review: [string, number][] = [];
  for (const [w, [level]] of Object.entries(p.words)) {
    if (bank.has(w)) review.push([w, Math.max(1, t.masterLevel + 1 - level)]);
  }
  review.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));

  const weak = weakPairs(p, t, jamMs);
  const fresh: [string, number][] = [];
  if (weak.length) {
    const excess = new Map(weak.map((w) => [w.pair, w.trouble - 1]));
    for (const len of bank.lengths()) {
      if (len < 2) continue;
      const scored: [string, number][] = [];
      for (const w of bank.bucket(len)) {
        if (p.words[w]) continue;
        let s = 0;
        for (let i = 1; i < w.length; i++) s += excess.get(w[i - 1]! + w[i]!) ?? 0;
        if (s > 0) scored.push([w, s]);
      }
      // stable sort: among equals the bucket's easiest-first order wins
      scored.sort((a, b) => b[1] - a[1]);
      fresh.push(...scored.slice(0, t.newPerLength));
    }
  }

  const floor = difficultyFloor(waves, t);
  if (!review.length && !fresh.length) return { ...NO_PRACTICE, difficultyFloor: floor };
  const share = !review.length ? 1 : !fresh.length ? 0 : t.newWordShare;
  const norm = (list: [string, number][], mass: number): [string, number][] => {
    const total = list.reduce((a, [, x]) => a + x, 0);
    return list.map(([w, x]) => [w, round3((x / total) * mass * 100)] as [string, number]).filter(([, x]) => x > 0);
  };
  const { windowEnd, start } = practiceWindow(waves, t);
  return { difficultyFloor: floor, windowEnd, start, words: [...norm(review, 1 - share), ...norm(fresh, share)] };
}

/**
 * Keep the trouble list to wordCap words. The words that have gone longest without
 * changing go first: a word that keeps coming up (missed, or moving up) stays, and
 * this run's misses outlast words from earlier runs. Among equally old words the
 * one nearest mastery goes first.
 */
export function trimWords(p: TypingProfile, t: PracticeTunables): void {
  const words = Object.entries(p.words);
  const excess = words.length - t.wordCap;
  if (excess <= 0) return;
  // least recently changed first, then highest level; the stable sort keeps file order among equals
  words.sort((a, b) => a[1][1] - b[1][1] || b[1][0] - a[1][0]);
  for (const [w] of words.slice(0, excess)) delete p.words[w];
}

// ------------------------------------------------------------- learning

interface Tracked {
  word: string;
  kind: EnemyKind;
  typed: number;
  /** wrong letters on it that weren't the start of another word */
  slips: number;
  /** in-word gaps between right letters */
  ms: number;
  msN: number;
  closeCall: boolean;
  released: boolean;
}

/**
 * Watches one run's events and folds them into a profile when the run ends.
 * Words are judged once, when they leave play: a miss, a close call or killing
 * the squad sends a word to level 0; a release (Backspace) or slow typing puts
 * a word already on the list at level 1 (slowness alone doesn't list a word:
 * it counts in the pair timings); a clean, normal-speed kill moves it up a level, and past
 * masterLevel it leaves the list. Bullets (single letters) are ignored.
 *
 * Putting a word on the list, or moving one down, waits for the end of its wave
 * and is dropped if the player used an airstrike in that wave: those misses are
 * about being overrun more than about the words. Moving a word up never waits.
 */
export class ProfileLearner {
  /** keystrokes this run that taught the profile something */
  keys = 0;
  /** distinct practice words that came up this run */
  readonly practised = new Set<string>();
  /** words that left the trouble list this run */
  readonly mastered: string[] = [];
  private tracked = new Map<number, Tracked>();
  /** list changes waiting for the end of their wave */
  private pending = new Map<number, [string, number][]>();
  /** waves with an airstrike: their pending changes are dropped */
  private strikeWaves = new Set<number>();
  private prev: { id: number | null; correct: boolean } | null = null;
  private finished = false;
  /** the word list changed this run */
  private changed = false;

  constructor(
    readonly profile: TypingProfile,
    private t: PracticeTunables,
  ) {}

  observe(evs: readonly SimEvent[]): void {
    if (this.finished) return;
    for (const e of evs) {
      switch (e.type) {
        case "spawn":
          if (e.kind === "bullet") break;
          this.tracked.set(e.id, { word: e.word, kind: e.kind, typed: 0, slips: 0, ms: 0, msN: 0, closeCall: false, released: false });
          if (e.practice) this.practised.add(e.word);
          break;
        case "key":
          this.key(e);
          break;
        case "close_call": {
          const tr = this.tracked.get(e.id);
          if (tr) tr.closeCall = true;
          break;
        }
        case "release": {
          const tr = this.tracked.get(e.id);
          if (tr) tr.released = true;
          break;
        }
        case "kill": {
          const tr = this.tracked.get(e.id);
          if (!tr) break;
          this.tracked.delete(e.id);
          this.judge(tr, e.wave, e.cause === "typed");
          break;
        }
        // emp_fire when the strike starts, airstrike when it ends (run logs keep only the latter)
        case "emp_fire":
        case "airstrike":
          this.strikeWaves.add(e.wave);
          break;
        case "wave_end":
          this.settle(e.wave);
          break;
        case "death":
          for (const tr of this.tracked.values()) {
            if (tr.word === e.killerWord && tr.kind === e.killerKind) {
              this.setLevel(tr.word, 0, e.wave);
              break;
            }
          }
          this.settle(e.wave);
          break;
      }
    }
  }

  private key(e: Extract<SimEvent, { type: "key" }>): void {
    const prev = this.prev;
    this.prev = { id: e.id, correct: e.correct };
    const tr = e.id === null ? undefined : this.tracked.get(e.id);
    if (!tr) return;
    // a wrong letter that starts another word on screen is most likely a switch of
    // target without Backspace, not a slip on this word
    if (!e.correct && this.startsAnother(e.char, e.id)) return;
    const pos = tr.typed;
    if (e.correct) tr.typed++;
    if (pos === 0) return; // the first letter is mostly reading and choosing a target
    const next = e.correct ? tr.word[pos] : e.expected;
    if (!next) return;
    const pair = tr.word[pos - 1]! + next;
    const s = (this.profile.pairs[pair] ??= [0, 0, 0, 0]);
    s[0]++;
    this.keys++;
    if (!e.correct) {
      s[1]++;
      tr.slips++;
      return;
    }
    const gap = e.msSincePrev;
    if (prev && prev.id === e.id && prev.correct && gap !== null && gap > 0 && gap <= this.t.slowCapMs) {
      s[2] += gap;
      s[3]++;
      tr.ms += gap;
      tr.msN++;
    }
  }

  private startsAnother(ch: string, id: number | null): boolean {
    for (const [other, tr] of this.tracked) if (other !== id && tr.word[tr.typed] === ch) return true;
    return false;
  }

  private judge(tr: Tracked, wave: number, typed: boolean): void {
    if (tr.slips > 0 || tr.closeCall) return this.setLevel(tr.word, 0, wave);
    const avg = averages(this.profile).ms;
    const slow = tr.msN >= 2 && tr.ms / tr.msN > this.t.slowWordRatio * avg;
    if (tr.released || slow) {
      // only words already on the list: slowness alone already counts in the pair timings
      const have = this.profile.words[tr.word];
      if (!have) return;
      // up from level 0 counts as progress and happens now; down to 1 waits for the wave
      if (have[0] === 0) return this.apply(tr.word, 1);
      return this.setLevel(tr.word, 1, wave);
    }
    if (typed) this.promote(tr.word);
  }

  /** Put a word on the list at `level`, or lower it to that level, once `wave` ends without an airstrike. */
  private setLevel(word: string, level: number, wave: number): void {
    const list = this.pending.get(wave) ?? [];
    list.push([word, level]);
    this.pending.set(wave, list);
  }

  /** Apply (or, after an airstrike, drop) a wave's waiting list changes. */
  private settle(wave: number): void {
    const list = this.pending.get(wave);
    this.pending.delete(wave);
    if (!list || this.strikeWaves.has(wave)) return;
    for (const [word, level] of list) {
      const have = this.profile.words[word];
      this.apply(word, have ? Math.min(have[0], level) : level);
    }
  }

  private apply(word: string, level: number): void {
    this.profile.words[word] = [level, this.profile.runs];
    this.changed = true;
  }

  private promote(word: string): void {
    const have = this.profile.words[word];
    if (!have) return;
    if (have[0] + 1 > this.t.masterLevel) {
      delete this.profile.words[word];
      this.mastered.push(word);
    } else this.profile.words[word] = [have[0] + 1, this.profile.runs];
    this.changed = true;
  }

  /**
   * End of the run: a wave cut short (quitting) settles its changes, older pair
   * data fades by how many keys this run added (half of it every halfLifeKeys),
   * the word list is trimmed to wordCap, and the run is counted. Returns false,
   * changing nothing more, for a run that taught nothing.
   */
  finish(): boolean {
    if (this.finished) return false;
    for (const wave of [...this.pending.keys()]) this.settle(wave);
    this.finished = true;
    if (this.keys === 0 && !this.changed) return false;
    const p = this.profile;
    const fade = Math.pow(0.5, this.keys / Math.max(1, this.t.halfLifeKeys));
    for (const [k, s] of Object.entries(p.pairs)) {
      const n = s[0] * fade;
      if (n < 0.5) {
        delete p.pairs[k];
        continue;
      }
      p.pairs[k] = [round3(n), round3(s[1] * fade), Math.round(s[2] * fade), round3(s[3] * fade)];
    }
    trimWords(p, this.t);
    p.runs++;
    return true;
  }
}
