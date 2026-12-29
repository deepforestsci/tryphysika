"""Lists the symbols and words Physika understands, for the editor.

    PYTHONPATH=/opt/physika python samples/symbols.py symbols.json

Nothing here says what is supported; Physika does.

Symbols: every character is tried in Physika's lexer. A symbol with a meaning in
the language gets a button. Greek letters that are only names go in a group of
their own. LABELS adds nothing to the list; it only gives symbols a friendlier
name, and those in it come first, in this order.

Functions and their documentation: see functions.py.
"""
import json
import re
import sys
import unicodedata
from pathlib import Path

import physika.parser  # noqa: F401  (adds the language features to the lexer)
from functions import functions, names_in_source
from physika.lexer import lexer, reserved

# symbol: (what to type after \, meaning)
LABELS = {
    "ℝ": ("R", "real number"),
    "ℤ": ("Z", "integer"),
    "ℕ": ("N", "natural number, used for ranges"),
    "ℂ": ("C", "complex number"),
    "→": ("to", "arrow, used in functions and for-expressions"),
    "←": ("leftarrow", "left arrow, used to give units"),
    "∇": ("nabla", "gradient"),
    "∂": ("partial", "partial, used in names"),
    "∑": ("sum", "sum"),
    "⋅": ("cdot", "multiply"),
    "ᵀ": ("transpose", "transpose of a matrix"),
    "²": ("squared", "squared"),
    "³": ("cubed", "cubed"),
    "⁻¹": ("inverse", "to the power of minus one"),
    "λ": ("lambda", "lambda, the main method of a class"),
    "𝒩": ("normal", "normal distribution"),
    "𝒰": ("uniform", "uniform distribution"),
    "ℬ": ("betadist", "beta distribution"),
    "ℏ": ("hbar", "reduced Planck constant"),
}
# Only suggested while typing: parts of names, and rarer letters.
OTHER_LABELS = {
    "\u0302": ("hat", "hat over the letter before"),
    "\u0307": ("dot", "dot over the letter before"),
    "\u0308": ("ddot", "two dots over the letter before"),
    "ᵢ": ("subi", "subscript i"),
    "⁄": ("over", "fraction slash, used in names"),
    "𝘓": ("slantL", "slanted L"),
    "𝐋": ("boldL", "bold L"),
    "𝜕": ("slantpartial", "slanted partial"),
}
POWER_NAMES = {"+": "plus", "−": "minus", "(": "open", ")": "close",
               " \u0307": "point"}


def tokens(text: str) -> list[tuple]:
    raw = lexer.lexer.clone()
    raw.input(text)
    try:
        return [(t.type, t.value) for t in iter(raw.token, None)]
    except SyntaxError:
        return []


def entry(symbol: str, name: str, meaning: str) -> dict:
    return {"symbol": symbol, "name": name, "meaning": meaning}


def label(char: str, title: str) -> tuple[str, str]:
    return OTHER_LABELS.get(char) or (re.sub(r"\W", "", title), title)


def collect() -> dict:
    buttons, greek, other = {}, {"small": [], "capital": []}, []
    for code in range(0x80, 0x20000):
        char = chr(code)
        title = unicodedata.name(char, "").lower()
        if not title:
            continue
        found = tokens(char)
        if not found:
            # Perhaps allowed only after a letter.
            if [kind for kind, _ in tokens("x" + char)] == ["ID"]:
                other.append(entry(char, *label(char, title)))
            continue
        kind, value = found[0]
        if kind == "NUMBER":
            continue  # digits of other scripts
        if kind == "SUPERSCRIPT":
            plain = unicodedata.normalize("NFKD", char)
            name = POWER_NAMES.get(plain, plain)
            other.append(entry(char, "sup" + name, "power: " + name))
        elif kind == "ID" and value == char and title.startswith("greek"):
            name = title.split("letter ")[1].replace("lamda", "lambda")
            size = "capital" if "capital" in title else "small"
            if size == "capital":
                name = name.capitalize()
            greek[size].append(entry(char, name.replace(" ", ""), name))
        elif kind == "ID" and value == char and char not in LABELS:
            other.append(entry(char, *label(char, title)))
        elif char not in LABELS:  # new in Physika
            buttons[char] = entry(char, *label(char, title))
    superscripts = {}
    for char in map(chr, range(0x80, 0x20000)):
        # What the character is a small version of: "<super> 0032" for ².
        kind, _, codes = unicodedata.decomposition(char).partition(" ")
        plain = chr(int(codes, 16)) if kind == "<super>" and " " not in codes \
            else "." if char == "˙" else ""  # Physika's point in a power
        if plain and tokens("x" + char):
            superscripts.setdefault(plain.replace("−", "-"), char)
    known = {symbol: entry(symbol, *label) for symbol, label in LABELS.items()
             if tokens(symbol)}
    return {"buttons": [*known.values(), *buttons.values()],
            "greek": greek, "other": other, "superscripts": superscripts}


def words() -> dict:
    names = {name: [kind for kind, _ in tokens(name)]
             for name in names_in_source()}
    return {
        "keywords": sorted(reserved),
        "types": sorted(name for name in names if names[name] == ["TYPE"]),
        "functions": functions({name for name in names
                                if names[name] == ["ID"]}),
    }


def main(target: Path) -> None:
    symbols = collect() | {"words": words()}
    counts = (len(symbols["buttons"]), len(symbols["greek"]["small"]),
              len(symbols["greek"]["capital"]), len(symbols["other"]),
              len(symbols["superscripts"]), len(symbols["words"]["functions"]))
    if min(counts) < 5:
        sys.exit(f"Too few symbols or functions {counts}; has Physika changed?")
    target.write_text(json.dumps(symbols, ensure_ascii=False), "utf-8")
    print("%d buttons, %d + %d Greek letters, %d others, "
          "%d superscripts, %d functions" % counts)


main(Path(sys.argv[1]))
