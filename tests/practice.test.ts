import { describe, expect, it } from "vitest";
import { configHash, rawConfig } from "../src/core/config";
import {
  buildPlan,
  cleanPlan,
  cleanProfile,
  emptyProfile,
  NO_PRACTICE,
  practiceShare,
  practiceWindow,
  difficultyFloor,
  ProfileLearner,
  trimWords,
  weakPairs,
  type PracticePlan,
  type TypingProfile,
} from "../src/core/profile";
import { parseLog, replayRun } from "../src/core/replay";
import { RunLogger, wordsHash } from "../src/core/runlog";
import { Sim } from "../src/core/sim";
import type { SimEvent } from "../src/core/types";
import { WORDS } from "../src/core/wordlist";
import { parseSave, resetHistory } from "../src/app/storage";
import { bank, botInputs, cfg, runBot, stepN, typeEach, typeSpaced } from "./helpers";

const T = cfg.practice;
const JAM = cfg.jamSeconds * 1000;
const runs = (...waves: number[]) => waves;
const tenRuns = (wave: number) => Array<number>(10).fill(wave);

const spawns = (evs: SimEvent[]) => evs.filter((e): e is Extract<SimEvent, { type: "spawn" }> => e.type === "spawn");

describe("practice window", () => {
  it.each([
    [5, 3, 0.25],
    [7, 4, 0.283],
    [10, 6, 0.333],
    [15, 8, 0.417],
    [20, 11, 0.5],
    [22, 12, 0.5],
    [40, 12, 0.5],
    [2, 3, 0.25],
  ])("a player who usually reaches wave %i practises through wave %i, starting at %f", (reach, windowEnd, start) => {
    expect(practiceWindow(tenRuns(reach), T)).toEqual({ windowEnd, start });
  });

  it("uses the defaults with fewer than minRuns runs", () => {
    expect(practiceWindow(runs(), T)).toEqual({ windowEnd: 4, start: 0.3 });
    expect(practiceWindow(runs(15, 15), T)).toEqual({ windowEnd: 4, start: 0.3 });
  });

  it("goes by the usual reach of recent runs, not one lucky run or old ones", () => {
    // nine runs to wave 7 and one to 20: the 75th percentile is still 7
    expect(practiceWindow([...tenRuns(7).slice(1), 20], T).windowEnd).toBe(4);
    // fifty old runs to wave 3, then ten recent ones to 15
    expect(practiceWindow([...Array<number>(50).fill(3), ...tenRuns(15)], T).windowEnd).toBe(8);
  });

  it("fades the share evenly to nothing after the window", () => {
    const plan: PracticePlan = { difficultyFloor: 1, windowEnd: 4, start: 0.28, words: [["word", 1]] };
    expect([1, 2, 3, 4, 5].map((n) => +practiceShare(n, plan).toFixed(3))).toEqual([0.28, 0.21, 0.14, 0.07, 0]);
    expect(practiceShare(1, { ...plan, words: [] })).toBe(0);
    expect(practiceShare(1, NO_PRACTICE)).toBe(0);
  });
});

/** A sim with a single hand-placed enemy, its spawn passed to the learner. */
function oneWord(word: string, learner: ProfileLearner) {
  const s = new Sim(cfg, bank, 1);
  s.queue = [];
  s.addEnemy("mine", 270, 200, word);
  learner.observe(s.step());
  return s;
}

describe("word difficulty head start", () => {
  it.each([
    [3, 1],
    [5, 2],
    [7, 3],
    [10, 4],
    [15, 6],
    [20, 8],
    [25, 10],
    [40, 10],
  ])("a player who usually reaches wave %i gets wave %i's words from the start", (reach, floor) => {
    expect(difficultyFloor(tenRuns(reach), T)).toBe(floor);
  });

  it("gives no head start with too few runs", () => {
    expect(difficultyFloor(runs(20, 20), T)).toBe(1);
  });

  const headStart = (floor: number): PracticePlan => ({ ...NO_PRACTICE, difficultyFloor: floor });

  it("draws harder words on wave 1, with the same enemies at the same speeds", () => {
    const easy = new Sim(cfg, bank, 21);
    const hard = new Sim(cfg, bank, 21, headStart(8));
    const a = spawns(stepN(easy, 2400)).filter((e) => e.kind === "mine");
    const b = spawns(stepN(hard, 2400)).filter((e) => e.kind === "mine");
    const mean = (xs: number[]) => xs.reduce((x, y) => x + y, 0) / xs.length;
    expect(mean(b.map((e) => e.difficulty))).toBeGreaterThan(mean(a.map((e) => e.difficulty)));
    expect(hard.queue.length + b.length).toBe(easy.queue.length + a.length);
    expect(b[0]!.speed).toBe(a[0]!.speed);
  });

  it("stops mattering once the waves catch up", () => {
    const a = new Sim(cfg, bank, 4);
    const b = new Sim(cfg, bank, 4, headStart(5));
    a.jumpToWave(6);
    b.jumpToWave(6);
    expect(spawns(stepN(b, 900))).toEqual(spawns(stepN(a, 900)));
  });
});

/** Hand-made events, so a test can say exactly what happened in which wave. */
function events() {
  let id = 0;
  let t = 0;
  const out: SimEvent[] = [];
  const at = (wave: number) => ({ t: (t += 100), wave });
  const api = {
    out,
    word(word: string, wave: number, opts: { misses?: number; gapMs?: number } = {}) {
      const eid = ++id;
      out.push({ ...at(wave), type: "spawn", id: eid, kind: "mine", word, difficulty: 1, x: 0, y: 0, speed: 1, parent: null });
      for (let i = 0; i < word.length; i++) {
        if (i === 1 && opts.misses) {
          for (let m = 0; m < opts.misses; m++)
            out.push({ ...at(wave), type: "key", char: "#", expected: word[1]!, correct: false, id: eid, msSincePrev: 200, step: 0, multiplier: 1 });
        }
        const gap = i === 0 ? null : opts.misses && i === 1 ? 700 : (opts.gapMs ?? 200);
        out.push({ ...at(wave), type: "key", char: word[i]!, expected: word[i]!, correct: true, id: eid, msSincePrev: gap, step: 0, multiplier: 1 });
      }
      out.push({ ...at(wave), type: "kill", id: eid, kind: "mine", cause: "typed", bonus: 0, msAlive: 1000, distance: 300, misses: opts.misses ?? 0, x: 0, y: 0 });
      return api;
    },
    strike(wave: number) {
      out.push({ ...at(wave), type: "emp_fire", left: 2 });
      return api;
    },
    end(wave: number) {
      out.push({ ...at(wave), type: "wave_end", duration: 1, accuracy: 1, misses: 0, peakEnemies: 1, closestApproach: null, airstrikesLeft: 3 });
      return api;
    },
  };
  return api;
}

describe("airstrike waves", () => {
  it("add no trouble words, even ones missed before the strike", () => {
    const p = emptyProfile();
    const l = new ProfileLearner(p, T);
    l.observe(events().word("rental", 1, { misses: 1 }).end(1).word("method", 2, { misses: 1 }).strike(2).end(2).out);
    expect(p.words.rental?.[0]).toBe(0);
    expect(p.words.method).toBeUndefined();
  });

  it("count a strike from its airstrike event too, as run logs record it", () => {
    const p = emptyProfile();
    const l = new ProfileLearner(p, T);
    const ev = events().word("method", 2, { misses: 1 });
    ev.out.push({ t: 5000, wave: 2, type: "airstrike", destroyed: 3, spared: 0, requeued: 3, toGo: 3, nearestBefore: 100 });
    l.observe(ev.end(2).out);
    expect(p.words.method).toBeUndefined();
  });

  it("don't list a word just for being slow or released", () => {
    const p = emptyProfile();
    p.pairs.th = [100, 2, 100 * 250, 100];
    const l = new ProfileLearner(p, T);
    l.observe(events().word("ivy", 1, { gapMs: 900 }).end(1).out);
    expect(p.words.ivy).toBeUndefined();
  });

  it("don't move listed words down, but clean kills still move them up", () => {
    const p = emptyProfile();
    p.words.copper = [2, 0];
    p.words.metal = [1, 0];
    const l = new ProfileLearner(p, T);
    l.observe(events().strike(3).word("copper", 3, { misses: 2 }).word("metal", 3).end(3).out);
    expect(p.words.copper?.[0]).toBe(2);
    expect(p.words.metal?.[0]).toBe(2);
  });

  it("don't list the word that overran the squad", () => {
    const p = emptyProfile();
    const l = new ProfileLearner(p, T);
    const ev = events().strike(5);
    ev.out.push({ t: 9000, wave: 5, type: "spawn", id: 99, kind: "mine", word: "zebra", difficulty: 1, x: 0, y: 0, speed: 1, parent: null });
    ev.out.push({ t: 9100, wave: 5, type: "death", killerKind: "mine", killerWord: "zebra", lettersLeft: 5, enemiesOnScreen: 1 });
    l.observe(ev.out);
    expect(p.words.zebra).toBeUndefined();
    // the same death without a strike lists it
    const q = emptyProfile();
    const m = new ProfileLearner(q, T);
    m.observe(ev.out.filter((e) => e.type !== "emp_fire"));
    expect(q.words.zebra?.[0]).toBe(0);
  });

  it("a wave cut short by quitting still settles when the run ends", () => {
    const p = emptyProfile();
    const l = new ProfileLearner(p, T);
    l.observe(events().word("rental", 4, { misses: 1 }).out);
    expect(p.words.rental).toBeUndefined();
    l.finish();
    expect(p.words.rental?.[0]).toBe(0);
  });
});

describe("learning", () => {
  it("counts slips against the pair they broke, and ignores first letters", () => {
    const l = new ProfileLearner(emptyProfile(), T);
    const s = oneWord("cement", l);
    l.observe(typeSpaced(s, "cx")); // c locks; x instead of e: a slip on "ce"
    l.observe(typeSpaced(s, "ement"));
    l.observe(stepN(s, 30));
    expect(l.profile.pairs.ce?.slice(0, 2)).toEqual([2, 1]);
    expect(l.profile.pairs.em?.slice(0, 2)).toEqual([1, 0]);
    expect(Object.keys(l.profile.pairs).some((p) => p[0] === "c" && p !== "ce")).toBe(false);
    // missed once: on the list at level 0
    expect(l.profile.words.cement?.[0]).toBe(0);
  });

  it("doesn't count starting another word without Backspace as a slip", () => {
    const l = new ProfileLearner(emptyProfile(), T);
    const s = new Sim(cfg, bank, 1);
    s.queue = [];
    s.addEnemy("mine", 270, 200, "rental");
    s.addEnemy("mine", 100, 150, "quiz");
    l.observe(s.step());
    l.observe(typeSpaced(s, "req")); // locked on rental, then q: meant for quiz
    expect(l.profile.pairs.en).toBeUndefined();
    l.observe(typeSpaced(s, "ntal"));
    l.observe(stepN(s, 30));
    expect(l.profile.words.rental).toBeUndefined();
  });

  it("keeps a run that only changed the word list", () => {
    const p = emptyProfile();
    const l = new ProfileLearner(p, T);
    const s = new Sim(cfg, bank, 1);
    s.queue = [];
    s.addEnemy("mine", 270, s.playerY - 120, "zebra");
    l.observe(s.step());
    for (let i = 0; i < 2000 && s.phase !== "over"; i++) l.observe(s.step());
    expect(l.keys).toBe(0);
    expect(l.finish()).toBe(true);
    expect(p.words.zebra?.[0]).toBe(0);
    expect(p.runs).toBe(1);
  });

  it("times only gaps between right letters inside a word", () => {
    const l = new ProfileLearner(emptyProfile(), T);
    const s = oneWord("dog", l);
    l.observe(typeEach(s, "dog"));
    // d o g one step apart: two in-word gaps of one step each
    expect(l.profile.pairs.do?.[3]).toBe(1);
    expect(l.profile.pairs.og?.[3]).toBe(1);
    expect(l.profile.pairs.do?.[2]).toBeGreaterThan(0);
  });

  it("moves a trouble word up on a clean kill and drops it once mastered", () => {
    const p = emptyProfile();
    p.words.dog = [T.masterLevel, 0];
    p.words.cat = [0, 0];
    const l = new ProfileLearner(p, T);
    let s = oneWord("dog", l);
    l.observe(typeEach(s, "dog"));
    s = oneWord("cat", l);
    l.observe(typeEach(s, "cat"));
    l.observe(stepN(s, 30));
    expect(p.words.dog).toBeUndefined();
    expect(l.mastered).toEqual(["dog"]);
    expect(p.words.cat?.[0]).toBe(1);
  });

  it("puts the word that overran the squad at level 0", () => {
    const p = emptyProfile();
    const l = new ProfileLearner(p, T);
    const s = new Sim(cfg, bank, 1);
    s.queue = [];
    s.addEnemy("mine", 270, s.playerY - 120, "zebra");
    l.observe(typeEach(s, "z"));
    for (let i = 0; i < 2000 && s.phase !== "over"; i++) l.observe(s.step());
    expect(s.phase).toBe("over");
    expect(p.words.zebra?.[0]).toBe(0);
  });

  it("moves a slow but clean level-0 word up to level 1, and no further", () => {
    const p = emptyProfile();
    p.pairs.th = [100, 2, 100 * 250, 100]; // average gap 250 ms
    p.words.ivy = [0, 0];
    p.words.jet = [3, 0];
    const l = new ProfileLearner(p, T);
    l.observe(events().word("ivy", 1, { gapMs: 900 }).word("jet", 1, { gapMs: 900 }).end(1).out);
    expect(p.words.ivy?.[0]).toBe(1);
    expect(p.words.jet?.[0]).toBe(1);
    l.observe(events().word("ivy", 2, { gapMs: 900 }).end(2).out);
    expect(p.words.ivy?.[0]).toBe(1);
  });

  it("fades old pair data and counts the run; a run with no keys changes nothing", () => {
    const p = emptyProfile();
    p.pairs.th = [100, 10, 20000, 90];
    const idle = new ProfileLearner(p, T);
    expect(idle.finish()).toBe(false);
    expect(p.runs).toBe(0);
    expect(p.pairs.th).toEqual([100, 10, 20000, 90]);

    const l = new ProfileLearner(p, { ...T, halfLifeKeys: 1 });
    const s = oneWord("dog", l);
    l.observe(typeEach(s, "dog")); // two pair keys: data fades to a quarter
    expect(l.finish()).toBe(true);
    expect(p.runs).toBe(1);
    expect(p.pairs.th).toEqual([25, 2.5, 5000, 22.5]);
  });

  it("keeps the word list to wordCap, dropping the words unchanged longest first", () => {
    const p = emptyProfile();
    p.words.old0 = [0, 1];
    p.words.new0 = [0, 9];
    p.words.oldup = [2, 1];
    p.words.mid1 = [1, 5];
    trimWords(p, { ...T, wordCap: 2 });
    // old0 and oldup are equally stale; oldup, nearer mastery, goes first, then old0
    expect(Object.keys(p.words).sort()).toEqual(["mid1", "new0"]);
    const q = emptyProfile();
    q.words.a = [0, 2];
    q.words.b = [3, 2];
    trimWords(q, { ...T, wordCap: 1 });
    expect(Object.keys(q.words)).toEqual(["a"]);
  });
});

/** A profile where "ce" is clearly slow and slip-prone, every other pair average. */
function weakCe(): TypingProfile {
  const p = emptyProfile();
  for (const pair of ["th", "he", "an", "in", "er", "re", "on", "at"]) p.pairs[pair] = [50, 1, 50 * 200, 50];
  p.pairs.ce = [40, 10, 40 * 400, 30];
  return p;
}

describe("plans", () => {
  it("a player the game knows nothing about gets no practice words, but still a head start", () => {
    expect(buildPlan(emptyProfile(), bank, [], T, JAM)).toEqual(NO_PRACTICE);
    expect(buildPlan(emptyProfile(), bank, tenRuns(15), T, JAM)).toEqual({ ...NO_PRACTICE, difficultyFloor: 6 });
  });

  it("finds weak pairs only once they have enough data", () => {
    const p = weakCe();
    expect(weakPairs(p, T, JAM).map((w) => w.pair)).toEqual(["ce"]);
    p.pairs.ce![0] = T.minEvidence - 1;
    expect(weakPairs(p, T, JAM)).toEqual([]);
  });

  it("builds unseen words on weak pairs and reviews trouble words, by the configured shares", () => {
    const p = weakCe();
    p.words.quiz = [0, 0];
    p.words.notaword = [0, 0]; // not in the word list any more: skipped
    const plan = buildPlan(p, bank, tenRuns(15), T, JAM);
    expect(plan.windowEnd).toBe(8);
    expect(plan.difficultyFloor).toBe(6);
    expect(plan.start).toBe(0.417);
    const words = new Map(plan.words);
    expect(words.get("quiz")).toBeCloseTo(100 * (1 - T.newWordShare), 1);
    expect(words.has("notaword")).toBe(false);
    const fresh = plan.words.filter(([w]) => w !== "quiz");
    expect(fresh.length).toBeGreaterThan(0);
    for (const [w] of fresh) expect(w).toContain("ce");
    expect(fresh.reduce((a, [, x]) => a + x, 0)).toBeCloseTo(100 * T.newWordShare, 0);
  });
});

describe("practice words in play", () => {
  const plan = (words: [string, number][], windowEnd = 4, start = 1): PracticePlan => ({ difficultyFloor: 1, windowEnd, start, words });

  it("with no plan, runs play exactly as they did before practice words", () => {
    const a = runBot(new Sim(cfg, bank, 7), 12, 6000);
    const b = runBot(new Sim(cfg, bank, 7, NO_PRACTICE), 12, 6000);
    expect(b.events).toEqual(a.events);
    expect(spawns(a.events).some((e) => e.practice)).toBe(false);
  });

  it("draws practice words on the plan's waves and marks them", () => {
    const words: [string, number][] = [["zebra", 1], ["quiz", 1], ["jazz", 1], ["fizz", 1], ["buzz", 1]];
    const s = new Sim(cfg, bank, 3, plan(words));
    const first = spawns(stepN(s, 600)).filter((e) => e.kind === "mine");
    expect(first.length).toBeGreaterThan(0);
    for (const e of first) {
      expect(e.practice).toBe(true);
      expect(words.map(([w]) => w)).toContain(e.word);
    }
    // never the same word twice in a wave
    expect(new Set(first.map((e) => e.word)).size).toBe(first.length);
  });

  it("falls back to the normal words when the plan has nothing of the right length", () => {
    const s = new Sim(cfg, bank, 3, plan([["extraordinary", 1]]));
    const evs = spawns(stepN(s, 600));
    expect(evs.length).toBeGreaterThan(0);
    expect(evs.some((e) => e.practice)).toBe(false);
  });

  it("stops after the window", () => {
    const s = new Sim(cfg, bank, 3, plan([["zebra", 1], ["quiz", 1]], 2));
    s.jumpToWave(3);
    expect(spawns(stepN(s, 900)).some((e) => e.practice)).toBe(false);
  });

  it("logs the plan, and a replay with it matches", async () => {
    const p = plan([["zebra", 2], ["quiz", 1], ["jazz", 1]], 4, 0.5);
    const sim = new Sim(cfg, bank, 11, p);
    const files = new Map<string, string>();
    const add = (f: string, t: string) => files.set(f, (files.get(f) ?? "") + t);
    const info = { build: "test", configHash: configHash(rawConfig), wordsHash: wordsHash(WORDS), tunables: rawConfig };
    const log = new RunLogger({ write: async (f, t) => void add(f, t), writeNow: add }, sim, info);
    const counter = { n: 0 };
    let sawPractice = false;
    for (let i = 0; i < 40000 && sim.phase !== "over"; i++) {
      const inputs = botInputs(sim, 9, 13, counter);
      const evs = sim.step(inputs);
      sawPractice ||= spawns(evs).some((e) => e.practice);
      log.inputs(inputs);
      log.events(evs);
    }
    await log.end(sim.phase === "over" ? "death" : "quit");
    expect(sawPractice).toBe(true);
    const records = parseLog(files.get(log.file)!);
    expect(records[0]!.practice).toEqual(p);
    expect(sim.phase).toBe("over");
    const r = replayRun(records, bank, WORDS);
    expect(r.warnings).toEqual([]);
    expect(r.matches).toBe(true);
  });

  it("a log from before practice words replays with no plan and no warning", async () => {
    expect(cleanPlan(undefined)).toEqual(NO_PRACTICE);
    // a log from before the head start: none
    expect(cleanPlan({ windowEnd: 4, start: 0.3, words: [] }).difficultyFloor).toBe(1);
    expect(cleanPlan({ windowEnd: 4, start: 0.3, words: [["Ab C", 1], ["quiz", 1]] }).words).toEqual([["quiz", 1]]);
    const sim = new Sim(cfg, bank, 5);
    const files = new Map<string, string>();
    const add = (f: string, t: string) => files.set(f, (files.get(f) ?? "") + t);
    const info = { build: "test", configHash: configHash(rawConfig), wordsHash: wordsHash(WORDS), tunables: rawConfig };
    const log = new RunLogger({ write: async (f, t) => void add(f, t), writeNow: add }, sim, info);
    const counter = { n: 0 };
    for (let i = 0; i < 40000 && sim.phase !== "over"; i++) {
      const inputs = botInputs(sim, 20, 0, counter);
      const evs = sim.step(inputs);
      log.inputs(inputs);
      log.events(evs);
    }
    await log.end("death");
    expect(sim.phase).toBe("over");
    const records = parseLog(files.get(log.file)!);
    // make it look like an old log: no plan, no practice settings
    const start = records[0]!;
    delete start.practice;
    const { practice: _dropped, ...oldTunables } = start.tunables as Record<string, unknown>;
    start.tunables = oldTunables;
    const r = replayRun(records, bank, WORDS);
    expect(r.warnings).toEqual([]);
    expect(r.matches).toBe(true);
  });
});

describe("saving the profile", () => {
  it("round-trips through the save and drops malformed entries", () => {
    const raw = JSON.stringify({
      settings: {},
      history: [],
      profile: { pairs: { th: [1, 0, 200, 1], bad: [1, 2, 3, 4], ce: [1, "x", 0, 0] }, words: { zebra: [1, 2], "No!": [0, 0] }, runs: 3 },
    });
    expect(parseSave(raw).profile).toEqual({ pairs: { th: [1, 0, 200, 1] }, words: { zebra: [1, 2] }, runs: 3 });
    expect(parseSave(JSON.stringify({ settings: {} })).profile).toBeUndefined();
    expect(cleanProfile("nope")).toBeNull();
  });

  it("erasing the history erases the profile too", () => {
    const d = { ...parseSave(null), profile: weakCe() };
    expect(resetHistory(d).profile).toBeUndefined();
  });
});
