import { describe, expect, it } from "vitest";
import { composition, difficultyBand, fanCount, spawnGap, spawnLps, speedFactor } from "../src/core/waves";
import { bank, cfg, newSim } from "./helpers";

// Wave table under the current config: wave, mines, destroyers, oppressors, total, speed.
// Up to wave 9 this is the spec's table (one more Mine a wave); after it Mines grow
// every other wave, so later waves lean on harder words instead of more enemies.
const TABLE: [number, number, number, number, number, number][] = [
  [1, 4, 0, 0, 4, 1.03],
  [3, 5, 1, 0, 6, 1.09],
  [5, 7, 1, 0, 8, 1.16],
  [7, 7, 1, 1, 9, 1.23],
  [10, 8, 2, 1, 11, 1.34],
  [15, 8, 3, 2, 13, 1.56],
  [20, 9, 4, 2, 15, 1.81],
];

describe("waves", () => {
  it.each(TABLE)("wave %i matches the table", (n, m, d, o, total, speed) => {
    const c = composition(n, cfg.waves);
    expect(c).toEqual({ mine: m, destroyer: d, oppressor: o });
    expect(c.mine + c.destroyer + c.oppressor).toBe(total);
    expect(speedFactor(n, cfg.waves)).toBeCloseTo(speed, 2);
  });

  it("first Destroyer at wave 3 and first Oppressor at wave 7", () => {
    expect(composition(2, cfg.waves).destroyer).toBe(0);
    expect(composition(3, cfg.waves).destroyer).toBe(1);
    expect(composition(6, cfg.waves).oppressor).toBe(0);
    expect(composition(7, cfg.waves).oppressor).toBe(1);
  });

  it("a wave adds an enemy when it adds a Mine, except Oppressor waves, which use one up", () => {
    const w = cfg.waves;
    const addsMine = (n: number) => n <= w.mineGrowthUntil || (n - w.mineGrowthUntil) % w.mineGrowthEvery === 0;
    for (let n = 2; n <= 60; n++) {
      const a = composition(n - 1, w);
      const b = composition(n, w);
      const grow = (addsMine(n) ? 1 : 0) - (n % w.oppressorEvery === 0 ? 1 : 0);
      expect(b.mine + b.destroyer + b.oppressor).toBe(a.mine + a.destroyer + a.oppressor + grow);
      expect(b.mine).toBeGreaterThan(0);
      expect(b.destroyer).toBeGreaterThanOrEqual(0);
    }
  });

  it("mineGrowthUntil 0 keeps the spec's one Mine a wave", () => {
    const w = { ...cfg.waves, mineGrowthUntil: 0 };
    expect(composition(20, w)).toEqual({ mine: 15, destroyer: 4, oppressor: 2 });
  });

  it("each enemy type's difficulty slice slides from its start to its end band, then holds", () => {
    const d = cfg.difficulty;
    const opp = d.bands.oppressor!;
    expect(difficultyBand(d.rampFrom, "oppressor", d)).toEqual(opp.start);
    expect(difficultyBand(d.rampTo, "oppressor", d)![0]).toBeCloseTo(opp.end[0], 9);
    expect(difficultyBand(d.rampTo + 30, "oppressor", d)![1]).toBeCloseTo(opp.end[1], 9);
    const mid = difficultyBand((d.rampFrom + d.rampTo) / 2, "oppressor", d)!;
    expect(mid[0]).toBeCloseTo((opp.start[0] + opp.end[0]) / 2, 9);
    expect(difficultyBand(5, "bullet", d)).toBeNull();
    // Mines stay milder than Destroyers at the end of the ramp
    expect(difficultyBand(d.rampTo, "mine", d)![1]).toBeLessThan(difficultyBand(d.rampTo, "destroyer", d)![1]);
  });

  it("the Oppressor's fan starts small and grows every fanGrowEvery waves, up to the max", () => {
    const o = cfg.oppressor;
    const first = cfg.waves.oppressorEvery;
    expect(fanCount(first, cfg.waves, o)).toBe(o.fanCountStart);
    expect(fanCount(first + o.fanGrowEvery - 1, cfg.waves, o)).toBe(o.fanCountStart);
    expect(fanCount(first + o.fanGrowEvery, cfg.waves, o)).toBe(o.fanCountStart + 1);
    expect(fanCount(1000, cfg.waves, o)).toBe(o.fanCountMax);
  });

  it("spawn letters per second grow each wave up to the cap", () => {
    const w = cfg.waves;
    expect(spawnLps(1, w)).toBeCloseTo(w.spawnLettersPerSec, 5);
    expect(spawnLps(2, w)).toBeCloseTo(w.spawnLettersPerSec * w.spawnLettersPerSecGrowth, 5);
    expect(spawnLps(1000, w)).toBe(w.spawnLettersPerSecMax);
  });

  it("spawn gaps scale with word length, clamped", () => {
    const w = cfg.waves;
    expect(spawnGap(6, 3, w)).toBeCloseTo(2, 5);
    expect(spawnGap(12, 3, w)).toBeCloseTo(4, 5);
    expect(spawnGap(1, 100, w)).toBe(w.spawnGapMin);
    expect(spawnGap(100, 1, w)).toBe(w.spawnGapMax);
  });

  it("killing words below minOnScreen brings the next spawn in early", () => {
    const s = newSim(5);
    s.step();
    // type every word on screen, then time how long until the next spawn
    for (const e of s.enemies.filter((x) => !x.dying && x.kind !== "bullet"))
      for (const ch of e.word.slice(e.typed)) s.step([{ kind: "char", ch }]);
    let steps = 0;
    while (steps < 600 && !s.step().some((e) => e.type === "spawn" && e.parent === null)) steps++;
    expect(steps / 60).toBeLessThanOrEqual(cfg.waves.spawnGapMin + 0.05);
  });

  it("the sim waits each spawn's word effort (length x difficulty) before the next one", () => {
    const s = newSim(3);
    const spawns: { t: number; word: string }[] = [];
    for (let i = 0; i < 60 * 30 && s.wave === 1 && s.phase !== "over"; i++)
      for (const e of s.step()) if (e.type === "spawn" && e.parent === null) spawns.push({ t: e.t, word: e.word });
    expect(spawns.length).toBe(4);
    const lps = spawnLps(1, cfg.waves);
    // with nobody typing, the second comes in early to make up minOnScreen...
    expect((spawns[1]!.t - spawns[0]!.t) / 1000).toBeCloseTo(cfg.waves.spawnGapMin, 1);
    // ...then each waits the previous word's effort
    for (let i = 2; i < spawns.length; i++) {
      const gap = (spawns[i]!.t - spawns[i - 1]!.t) / 1000;
      const prev = spawns[i - 1]!.word;
      expect(gap).toBeCloseTo(spawnGap(prev.length * bank.factor(prev), lps, cfg.waves), 1);
    }
  });
});
