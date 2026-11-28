import { describe, expect, it } from "vitest";
import { Rng } from "../src/core/rng";
import { WORD_LINES, WORDS } from "../src/core/wordlist";
import { bandSlice, WordBank } from "../src/core/words";
import { bank, cfg } from "./helpers";

describe("built-in word list", () => {
  it("has about 7,000 unique lowercase a-z words of 2-12 letters", () => {
    expect(WORDS.length).toBeGreaterThanOrEqual(6500);
    expect(new Set(WORDS).size).toBe(WORDS.length);
    for (const w of WORDS) {
      expect(w).toMatch(/^[a-z]{2,12}$/);
    }
  });

  it("has plenty of words for every length an enemy type can ask for", () => {
    for (const kind of ["mine", "destroyer", "oppressor", "missile"] as const) {
      const [lo, hi] = cfg.enemies[kind].len;
      for (let n = Math.max(lo, 3); n <= hi; n++) {
        expect(bank.bucket(n).length, `length ${n}`).toBeGreaterThanOrEqual(150);
      }
    }
    expect(bank.bucket(2).length).toBeGreaterThanOrEqual(20);
    expect(bank.bucket(1)).toHaveLength(26); // Bullets: single letters
  });

  it("leaves out offensive words, names and abbreviations", () => {
    const words = new Set(WORDS);
    for (const w of ["shit", "fuck", "crap", "piss", "porn", "nazi", "gay", "drug", "inc", "ltd", "tom", "maria", "trump",
      "tbs", "seq", "viii", "shanghai", "batman", "bitcoin", "casino", "idiots"]) {
      expect(words.has(w), w).toBe(false);
    }
  });

  it("covers most of the alphabet as first letters, so locks rarely clash", () => {
    const firsts = new Set(WORDS.map((w) => w[0]));
    expect(firsts.size).toBeGreaterThanOrEqual(24);
  });

  it("gives every word a difficulty factor around 1, easiest first within each length", () => {
    for (const line of WORD_LINES) expect(line).toMatch(/^[a-z]{2,12} \d\.\d{3}$/);
    const factors = WORD_LINES.map((l) => Number(l.split(" ")[1]));
    const mean = factors.reduce((a, b) => a + b, 0) / factors.length;
    expect(mean).toBeCloseTo(1, 2);
    for (let n = 2; n <= 12; n++) {
      const b = bank.bucket(n);
      for (let i = 1; i < b.length; i++) expect(bank.factor(b[i]!)).toBeGreaterThanOrEqual(bank.factor(b[i - 1]!));
    }
    // one-hand stretches score harder than words that alternate hands
    expect(bank.factor("awkward")).toBeGreaterThan(bank.factor("neither"));
  });
});

describe("word bank", () => {
  it("orders each length by difficulty and treats a word without a factor as average", () => {
    const b = new WordBank(["cab 1.2", "dog 0.8", "elf", "fig 1.0"]);
    expect(b.bucket(3)).toEqual(["dog", "elf", "fig", "cab"]);
    expect(b.factor("elf")).toBe(1);
    expect(b.factor("x")).toBe(1);
  });

  it("slices a list by band, never to nothing", () => {
    const l = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
    expect(bandSlice(l, [0, 0.3])).toEqual([0, 1, 2]);
    expect(bandSlice(l, [0.7, 1])).toEqual([7, 8, 9]);
    expect(bandSlice(l, [1, 1])).toEqual([9]);
    expect(bandSlice(l, [0.5, 0.2])).toEqual([2, 3, 4]);
  });

  it("picks only from the asked-for slice of the chosen length", () => {
    const rng = new Rng(7);
    const hard = new Set(bandSlice(bank.bucket(10), [0.7, 1]));
    for (let i = 0; i < 200; i++) {
      expect(hard.has(bank.pick(rng, 10, 10, new Set(), new Set(), 20, [0.7, 1]))).toBe(true);
    }
  });
});
