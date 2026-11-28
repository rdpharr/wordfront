"""How long a word takes to type, letter by letter, for word difficulty scores.

Build-time only. tools/build_words.py uses `word_effort()` to score every word in
the list; nothing here ships with the game.

The model, per letter after the first:

    time to press it            letter[c]                    (some keys are slower to reach)
  + extra for the pair          pair_extra[kind(prev, c)]    (same finger, row jumps, ...)
  + expected cost of a slip     slip[kind] * (jam + press)   (a wrong letter jams the rifles for
                                                             accuracy.jamSeconds, then is retyped)

then the whole word is scaled up for rare words, which people type letter by letter
instead of as one practised movement:

    x (1 + rarity_per_zipf * max(0, rarity_from - zipf))

Every number lives in tools/typing_model.json. `fit` re-estimates the letter and
pair numbers from real run logs (the player's own typing), pulling each estimate
toward the prior below in proportion to how little data it has:

    python -I tools/typing_model.py fit <logs folder>

The prior encodes the usual typing findings: same-finger pairs and jumps across
two rows on one hand are slowest, alternating hands is fastest, and q z x j are
awkward. Slips are scored separately from speed because the two disagree: hand
alternation is fast but is also where transpositions ("teh" for "the") happen.
"""

from __future__ import annotations

import json
import statistics
import sys
from collections import defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
MODEL_FILE = HERE / "typing_model.json"

ROWS = {**{c: 0 for c in "qwertyuiop"}, **{c: 1 for c in "asdfghjkl"}, **{c: 2 for c in "zxcvbnm"}}
FINGER = {}
for keys, finger in [
    ("qaz", "L4"), ("wsx", "L3"), ("edc", "L2"), ("rfvtgb", "L1"),
    ("yhnujm", "R1"), ("ik", "R2"), ("ol", "R3"), ("p", "R4"),
]:
    for ch in keys:
        FINGER[ch] = finger

KINDS = ("alternate", "double", "same_finger", "same_hand_row", "same_hand_jump1", "same_hand_jump2")

# Starting values, in ms, before any logs are fitted.
PRIOR = {
    "letter_ms": {c: 220 for c in "abcdefghijklmnopqrstuvwxyz"} | {"q": 290, "z": 290, "x": 270, "j": 260, "k": 240, "v": 240, "b": 240, "p": 240},
    "pair_extra_ms": {"alternate": 0, "double": -20, "same_finger": 45, "same_hand_row": 10, "same_hand_jump1": 25, "same_hand_jump2": 55},
    "slip": {"alternate": 0.06, "double": 0.05, "same_finger": 0.06, "same_hand_row": 0.07, "same_hand_jump1": 0.07, "same_hand_jump2": 0.06},
    "first_letter_ms": 0,
    # a slip also costs the jam: accuracy.jamSeconds in src/config.json, read at scoring time
    "rarity_from": 4.0,
    "rarity_per_zipf": 0.10,
    # how many observations an estimate needs before it counts as much as the prior
    "prior_weight": 40,
    "fitted_from": None,
}


def kind(a: str, b: str) -> str:
    if a == b:
        return "double"
    fa, fb = FINGER[a], FINGER[b]
    if fa == fb:
        return "same_finger"
    if fa[0] != fb[0]:
        return "alternate"
    jump = abs(ROWS[a] - ROWS[b])
    return ("same_hand_row", "same_hand_jump1", "same_hand_jump2")[jump]


def load(path: Path = MODEL_FILE) -> dict:
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else PRIOR


def jam_ms() -> float:
    cfg = json.loads((HERE.parent / "src" / "config.json").read_text(encoding="utf-8"))
    return cfg["accuracy"]["jamSeconds"] * 1000


def letter_costs(word: str, m: dict, jam: float) -> list[float]:
    """Expected ms each letter of `word` costs (no rarity scaling). A slip costs the
    jam plus pressing the letter again."""
    out = [m["letter_ms"][word[0]] + m["first_letter_ms"]]
    for a, b in zip(word, word[1:]):
        k = kind(a, b)
        press = m["letter_ms"][b] + m["pair_extra_ms"][k]
        out.append(press + m["slip"][k] * (jam + press))
    return out


def word_effort(word: str, zipf: float, m: dict, jam: float) -> float:
    """Expected ms to type the whole word, with a wrong letter jamming for `jam` ms."""
    rare = 1 + m["rarity_per_zipf"] * max(0.0, m["rarity_from"] - zipf)
    return sum(letter_costs(word, m, jam)) * rare


# ------------------------------------------------------------------ fitting


def observations(logs: Path):
    """(prev, letter, ms or None, slipped) for every in-word keystroke after the first letter."""
    for f in sorted(logs.glob("run-*.jsonl")):
        words: dict[int, str] = {}
        typed: dict[int, int] = defaultdict(int)
        prev_ok: int | None = None
        for line in f.read_text(encoding="utf-8").splitlines():
            if not line.strip():
                continue
            r = json.loads(line)
            if r["type"] == "spawn":
                words[r["id"]] = r["word"]
                continue
            if r["type"] != "key":
                continue
            w = words.get(r["id"])
            p = typed[r["id"]] if r["id"] is not None else 0
            if w is None or len(w) < 2:
                prev_ok = None
                continue
            if 0 < p < len(w):
                ms = r.get("ms_since_prev")
                # only a gap between two right letters of the same word is a typing time;
                # gaps over 1.5 s are the player looking around, not typing
                timed = r["correct"] and prev_ok == r["id"] and ms is not None and ms < 1500
                yield w[p - 1], w[p], (ms if timed else None), not r["correct"]
            if r["correct"]:
                typed[r["id"]] = p + 1
                prev_ok = r["id"]
            else:
                prev_ok = None


def shrink(value: float, n: int, prior: float, k: float) -> float:
    return (value * n + prior * k) / (n + k)


def fit(logs: Path) -> dict:
    obs = list(observations(logs))
    k = PRIOR["prior_weight"]
    by_letter: dict[str, list[float]] = defaultdict(list)
    for _, b, ms, _ in obs:
        if ms is not None:
            by_letter[b].append(ms)
    letter = {
        c: round(shrink(statistics.median(v), len(v), PRIOR["letter_ms"][c], k) if v else PRIOR["letter_ms"][c], 1)
        for c, v in ((c, by_letter.get(c, [])) for c in PRIOR["letter_ms"])
    }
    # pair extras: what's left of each time once the letter's own time is taken out,
    # relative to alternating hands
    resid: dict[str, list[float]] = defaultdict(list)
    tries: dict[str, int] = defaultdict(int)
    slips: dict[str, int] = defaultdict(int)
    for a, b, ms, slipped in obs:
        kk = kind(a, b)
        tries[kk] += 1
        slips[kk] += slipped
        if ms is not None:
            resid[kk].append(ms - letter[b])
    base = statistics.median(resid["alternate"]) if resid["alternate"] else 0.0
    pair = {
        kk: round(shrink(statistics.median(resid[kk]) - base, len(resid[kk]), PRIOR["pair_extra_ms"][kk], k), 1)
        if resid[kk] else PRIOR["pair_extra_ms"][kk]
        for kk in KINDS
    }
    slip = {
        kk: round(shrink(slips[kk] / tries[kk], tries[kk], PRIOR["slip"][kk], k * 5), 4) if tries[kk] else PRIOR["slip"][kk]
        for kk in KINDS
    }
    model = dict(PRIOR)
    model.update(letter_ms=letter, pair_extra_ms=pair, slip=slip)
    timed = sum(1 for o in obs if o[2] is not None)
    model["fitted_from"] = {"keystrokes": len(obs), "timed": timed, "runs": len(list(logs.glob("run-*.jsonl")))}
    return model


def main() -> None:
    if len(sys.argv) != 3 or sys.argv[1] != "fit":
        print(__doc__)
        sys.exit(2)
    model = fit(Path(sys.argv[2]))
    MODEL_FILE.write_text(json.dumps(model, indent=1) + "\n", encoding="utf-8", newline="\n")
    print(f"fitted from {model['fitted_from']}; wrote {MODEL_FILE}")
    print("pair extra ms:", model["pair_extra_ms"])
    print("slip rate:", model["slip"])
    slow = sorted(model["letter_ms"].items(), key=lambda kv: -kv[1])
    print("slowest letters:", slow[:6], "fastest:", slow[-4:])


if __name__ == "__main__":
    main()
