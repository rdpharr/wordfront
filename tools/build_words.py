"""Build Wordfront's built-in word list (src/words.txt).

Words are ranked by real-world frequency (wordfreq), kept only if they are
lowercase dictionary words (Hunspell en_US, with its suffix/prefix rules expanded,
so names and abbreviations drop out), and filtered against an offensive-word
blocklist (LDNOOBW "en") plus a few extra terms that don't suit a cartoon game.
The most frequent words of each length are kept, down to --min-zipf, with
per-length quotas so the long words Destroyers and Oppressors need are plentiful.

Each word is written with its difficulty factor: how long it takes to type per
letter (tools/typing_model.py) divided by the list's average, so 1.00 is an average
word, 1.20 one that takes a fifth longer per letter. Within each length the words
are listed easiest first; the game picks from slices of that order by wave.

Build-time only; nothing here ships with the game. Run with an environment that
has wordfreq installed:

    python -I tools/build_words.py --dic en_US.dic --aff en_US.aff \
        --blocklist ldnoobw-en.txt --out src/words.txt         --previous src/words.txt --new-words new-words.txt

--new-words lists the words that weren't in --previous, for reading through.
"""

from __future__ import annotations

import argparse
import importlib.util
import re
from collections import Counter
from pathlib import Path

from wordfreq import top_n_list, zipf_frequency

# most words kept per length (length 1 is the alphabet, added by the game)
QUOTAS = {
    2: 60,
    3: 600,
    4: 1000,
    5: 1000,
    6: 1000,
    7: 900,
    8: 800,
    9: 700,
    10: 600,
    11: 450,
    12: 350,
}

# Real two-letter words; Hunspell's lowercase two-letter entries include
# abbreviations and interjections we don't want.
TWO_LETTER = set(
    "am an as at ax be by do go he hi if in is it me my no of oh ok on or ox "
    "so to up us we yo ah".split()
)

# Not offensive enough for LDNOOBW, but wrong for a light cartoon game, or
# abbreviations / fragments that slip through the dictionary.
EXTRA_BLOCK = set(
    """
    suicide suicidal genocide holocaust terrorism terrorist terrorists nazi nazis
    rape raped rapes raping rapist rapists molest molested molesting molestation
    pedophile pedophiles pedophilia incest slave slaves slavery enslaved
    abortion abortions cocaine heroin meth overdose lynch lynching massacre
    torture tortured hitler jihad isis kkk porn porno pornography sexy sexual
    sexually sex nude nudity naked erotic fetish
    """.split()
    # abbreviations, roman numerals and word fragments the dictionary accepts
    + """
    etc vs ie eg aka ext misc inc ltd iii vii xii xiv xvi tho vol sec gen com est
    cos mph til cal gov sen chi col cox jun sci ins tel med alt int res quo eds
    lib mil dis val dos sol uni reg exp hrs var dub sic cis ind lea tor sup esp
    meg org phi mas nos yrs wen aux lam psi mos pol hoc std cad cps aft eff avg
    div eta ems git ids yer ave rev rep corp prof doc def sim mic min max non
    thy obi pip tat vie bis foo dun lux nil cor dab fro nip soc ans bey hex lac
    fay tau hwy pap rem tam rpm fps rec pas hon mar con ups ole gal wan sac din
    rue nay pew bop sis fol moi
    """.split()
    # interjections and filler
    + "nah yep huh ugh hmm yup duh aha yea meh ooh woo wee boo gee".split()
    # crude or bodily
    + "crap piss pee poo bra bum babe oral".split()
    # first names and surnames that pass as words
    + """
    tom bob don ted ken lee jay mac john mike tony rick josh brad khan peter
    smith harry jimmy roger maria billy johnny charlie martin carter miller
    """.split()
    # places and brands
    + "china japan wales dutch soviet oxford mars google twitter amazon android trump".split()
    # religion and politics
    + """
    god gods pray prayer prayers pope bible church churches catholic christian
    religion religious priest priests resurrection congregation democrat
    democrats democratic republican republicans politics political politically
    politician politicians communist nationalist immigration immigrants refugees
    racist racism ethnic gay transgender
    """.split()
    # sex and reproduction, drugs and alcohol, crime and disease
    + """
    virgin breast breasts pregnant pregnancy reproductive reproduction prostitution
    drug drugs weed marijuana alcohol drunk beer wine gin rum ale coke cult
    abuse abused assault murder murdered victim victims cancer disease diseases
    prison prisoners imprisonment criminal criminals crime crimes guilty arrest
    arrested police cops jail hate hell damn allegations prosecution surveillance aids
    """.split()
    # found reading the rarer words added when difficulty scores came in (zipf 3-4):
    # abbreviations and fragments
    + """
    adv bbl cir cpl ecu ftp hap inf lat lei mam mot mpg mtg mun mus pct pom ppm pvt rah
    rel sch seq ssh syn tbs tsp tum ump viz wot nee ova bod deb kip ism ifs asap govt
    thru comp para mega meta rand yang shah nova offs viii
    """.split()
    # names, places and brands
    + """
    hank mick modi troy chad terry bobby bailey nelson cooper potter turner warren wright
    sierra wellington shanghai guinea welsh batman superman bitcoin jeep intel java
    """.split()
    # interjections, insults and crude
    + "oops whoa gosh heck blah shh outta congrats freaking idiots bloody dong lust pus pox sod".split()
    # religion, politics, identity
    + """
    amen sins thee protestant evangelical theological archbishop missionary missionaries
    pastor parish gospel worship salvation commandments liberals socialism capitalism
    capitalist nationalism feminist senators congressman legislators confederate
    lesbian heterosexual blacks whites aboriginal immigrant foreigners minorities
    """.split()
    # crime, violence, drugs, illness and sex
    + """
    assassinated manslaughter kidnapped kidnapping imprisoned persecution harassment
    perpetrators prosecutor prosecutors defendant defendants terror cannabis alcoholic
    cigarette tobacco gambling casino champagne diabetes tuberculosis chemotherapy
    hypertension psychiatric deceased testosterone underwear
    """.split()
)

WORD_RE = re.compile(r"^[a-z]+$")


def load_hunspell(dic: Path, aff: Path) -> set[str]:
    """All lowercase a-z forms the dictionary accepts (affix rules expanded)."""
    sfx: dict[str, list[tuple[str, str, re.Pattern[str]]]] = {}
    pfx: dict[str, list[tuple[str, str, re.Pattern[str]]]] = {}
    cross: dict[str, bool] = {}
    for line in aff.read_text(encoding="utf-8", errors="replace").splitlines():
        parts = line.split()
        if len(parts) >= 4 and parts[0] in ("SFX", "PFX") and parts[3] in ("Y", "N") and len(parts) == 4:
            cross[parts[1]] = parts[2] == "Y"
            continue
        if len(parts) >= 5 and parts[0] in ("SFX", "PFX"):
            kind, flag, strip, add, cond = parts[:5]
            strip = "" if strip == "0" else strip
            add = "" if add == "0" else add.split("/")[0]
            pat = re.compile((cond + "$") if kind == "SFX" else ("^" + cond)) if cond != "." else re.compile("")
            (sfx if kind == "SFX" else pfx).setdefault(flag, []).append((strip, add, pat))

    words: set[str] = set()
    lines = dic.read_text(encoding="utf-8", errors="replace").splitlines()
    for line in lines[1:]:
        if not line:
            continue
        base, _, flags = line.partition("/")
        if not WORD_RE.match(base):
            continue  # capitalised (names), apostrophes, etc.
        forms = {base}
        for f in flags:
            for strip, add, pat in sfx.get(f, []):
                if pat.search(base) and base.endswith(strip):
                    forms.add(base[: len(base) - len(strip)] + add)
            for strip, add, pat in pfx.get(f, []):
                if pat.search(base) and base.startswith(strip):
                    forms.add(add + base[len(strip):])
        words.update(w for w in forms if WORD_RE.match(w))
    return words


def load_blocklist(path: Path) -> set[str]:
    out = set()
    for line in path.read_text(encoding="utf-8", errors="replace").splitlines():
        w = line.strip().lower()
        if w and " " not in w:
            out.add(w)
    return out


def blocked(w: str, block: set[str]) -> bool:
    if w in block:
        return True
    # simple inflections of a blocked word
    for suf in ("s", "es", "ed", "ing", "er", "ers", "y"):
        if w.endswith(suf) and w[: -len(suf)] in block:
            return True
    return False


def typing_model():
    # tools/ isn't on the path under `python -I`, so load the sibling module by file
    spec = importlib.util.spec_from_file_location("typing_model", Path(__file__).with_name("typing_model.py"))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dic", type=Path, required=True)
    ap.add_argument("--aff", type=Path, required=True)
    ap.add_argument("--blocklist", type=Path, required=True)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--pool", type=int, default=300_000, help="how many frequent words to consider")
    ap.add_argument("--min-zipf", type=float, default=3.0, help="rarest word frequency kept (zipf scale)")
    ap.add_argument("--previous", type=Path, help="the list being replaced, to report new words")
    ap.add_argument("--new-words", type=Path, help="write words not in --previous here")
    args = ap.parse_args()
    tm = typing_model()
    model = tm.load()
    jam = tm.jam_ms()

    dictionary = load_hunspell(args.dic, args.aff)
    block = load_blocklist(args.blocklist) | EXTRA_BLOCK

    picked: dict[int, list[str]] = {n: [] for n in QUOTAS}
    for w in top_n_list("en", args.pool):
        n = len(w)
        if n not in QUOTAS or len(picked[n]) >= QUOTAS[n]:
            continue
        if zipf_frequency(w, "en") < args.min_zipf:
            break  # top_n_list is most frequent first
        if not WORD_RE.match(w) or w not in dictionary or blocked(w, block):
            continue
        if n == 2 and w not in TWO_LETTER:
            continue
        picked[n].append(w)

    # difficulty: ms per letter, relative to the average over the whole list
    per_letter = {w: tm.word_effort(w, zipf_frequency(w, "en"), model, jam) / len(w) for n in picked for w in picked[n]}
    mean = sum(per_letter.values()) / len(per_letter)
    factor = {w: v / mean for w, v in per_letter.items()}
    lines = []
    for n in sorted(picked):
        picked[n].sort(key=lambda w: (factor[w], w))
        lines += [f"{w} {factor[w]:.3f}" for w in picked[n]]
    args.out.write_text("\n".join(lines) + "\n", encoding="utf-8", newline="\n")

    counts = Counter(len(w) for n in picked for w in picked[n])
    print(f"dictionary forms: {len(dictionary):,}; blocklist: {len(block):,}; typing model: {model.get('fitted_from')}")
    print(f"wrote {sum(counts.values()):,} words to {args.out}")
    for n in sorted(counts):
        ws = picked[n]
        rarest = min(ws, key=lambda w: zipf_frequency(w, "en"))
        k = max(1, len(ws) * 3 // 10)
        print(
            f"  len {n:2}: {counts[n]:4} (rarest {rarest!r} zipf {zipf_frequency(rarest, 'en'):.2f}); "
            f"factor {factor[ws[0]]:.2f}..{factor[ws[-1]]:.2f}; 30% slice = {k} words\n"
            f"          easiest {', '.join(ws[:5])}\n          hardest {', '.join(ws[-5:])}"
        )

    if args.previous and args.new_words:
        old = {line.split()[0] for line in args.previous.read_text(encoding="utf-8").splitlines() if line.strip()}
        new = [w for n in sorted(picked) for w in sorted(picked[n]) if w not in old]
        args.new_words.write_text("\n".join(new) + "\n", encoding="utf-8", newline="\n")
        print(f"{len(new):,} new words (not in {args.previous}) written to {args.new_words}")


if __name__ == "__main__":
    main()
