"""Lists the symbols Physika understands, for the editor's symbol picker.

    PYTHONPATH=/opt/physika python samples/symbols.py symbols.json

Physika's own lexer decides what is supported: every character is tried. A
symbol with a meaning in the language gets a button. Greek letters that are
only names go in a group of their own. LABELS adds nothing to the list; it only
gives symbols a friendlier name, and those in it come first, in this order.
"""
import json
import re
import sys
import unicodedata
from pathlib import Path

import physika.parser  # noqa: F401  (adds the language features to the lexer)
from physika.lexer import lexer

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
    known = {symbol: entry(symbol, *label) for symbol, label in LABELS.items()
             if tokens(symbol)}
    return {"buttons": [*known.values(), *buttons.values()],
            "greek": greek, "other": other}


def main(target: Path) -> None:
    symbols = collect()
    counts = (len(symbols["buttons"]), len(symbols["greek"]["small"]),
              len(symbols["greek"]["capital"]), len(symbols["other"]))
    if min(counts) < 5:
        sys.exit(f"Too few symbols {counts}; has Physika's lexer changed?")
    target.write_text(json.dumps(symbols, ensure_ascii=False), "utf-8")
    print("%d buttons, %d + %d Greek letters, %d others" % counts)


main(Path(sys.argv[1]))
