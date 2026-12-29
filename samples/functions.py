"""Finds Physika's built-in functions and their documentation, for the editor.

Physika has no list of them, so every name that appears in its source is tried
as a function call. Those that its code generator turns into something other
than a plain call are built in. So are the functions of its runtime, which
programs run inside, and any plain Python function that Physika itself calls.

The documentation is that of the code which does the work: Physika's runtime,
PyTorch, SymPy or Python. The examples are lines from Physika's own programs.
"""
import ast
import builtins
import inspect
import os
import re
import sys
import unicodedata
import urllib.request
import zlib
from functools import cache
from pathlib import Path

import sympy
import torch
from physika import runtime
from physika.utils import ast_utils

PACKAGE = Path(runtime.__file__).parent
ROOT = PACKAGE.parent
REF = os.environ.get("PHYSIKA_REF", "main")
SOURCE = f"https://github.com/deepforestsci/physika/blob/{REF}/"
LIBRARIES = {
    "torch": ("PyTorch", torch, "https://docs.pytorch.org/docs/stable/"),
    "sympy": ("SymPy", sympy, "https://docs.sympy.org/latest/"),
    "builtins": ("Python", builtins, "https://docs.python.org/3/"),
}


# ---- Which functions there are ----------------------------------------------

@cache
def source_names() -> list[tuple[str, Path, int]]:
    """Every text in Physika's source, with its place."""
    return [(node.value, path, node.lineno)
            for path in sorted(PACKAGE.rglob("*.py"))
            for node in ast.walk(ast.parse(path.read_text("utf-8")))
            if isinstance(node, ast.Constant) and isinstance(node.value, str)]


def names_in_source() -> set[str]:
    names = {text.removeprefix("call:") for text, _, _ in source_names()}
    return {name for name in names if name.isidentifier()}


def called_by_physika() -> set[str]:
    names = set()
    for path in PACKAGE.rglob("*.py"):
        for node in ast.walk(ast.parse(path.read_text("utf-8"))):
            match node:
                case ast.Tuple(elts=[ast.Constant(value="call"),
                                     ast.Constant(value=str(name)), *_]):
                    names.add(name)
    return names


def generated(name: str) -> tuple[str, int] | None:
    """The Python that a call becomes, if Physika treats the name specially,
    and the line of the code generator that made it."""
    generate = ast_utils.ast_to_torch_expr
    line = 0

    def trace(frame, event, _):
        nonlocal line
        if frame.f_code is not generate.__code__:
            return None
        if event == "return":  # the outermost call returns last
            line = frame.f_lineno
        return trace

    for count in range(1, 5):
        args = [f"a{i}" for i in range(count)]
        sys.settrace(trace)
        try:
            code = generate(("call", name, [("var", a) for a in args]))
        except Exception:
            continue  # wants another number of arguments
        finally:
            sys.settrace(None)
        if code != f"{name}({', '.join(args)})":
            return code, line
    return None


# ---- What is known about them -----------------------------------------------

def link(path: Path, line: int) -> str:
    return f"{SOURCE}{path.relative_to(ROOT).as_posix()}#L{line}"


def place(name: str, returned: int) -> str | None:
    """Where Physika says what a name becomes."""
    rules = [link(path, line) for text, path, line in source_names()
             if text == "call:" + name]
    if rules:
        return rules[0] if len(rules) == 1 else None
    generator = Path(ast_utils.__file__)
    start = ast_utils.ast_to_torch_expr.__code__.co_firstlineno
    # The last mention before the line that made the code.
    lines = [line for text, path, line in source_names()
             if text == name and path == generator and start < line <= returned]
    return link(generator, max(lines)) if lines else None


@cache
def index(site: str) -> dict[str, str]:
    """The pages of a documentation site, from the index that Sphinx writes."""
    try:
        request = urllib.request.Request(  # PyTorch refuses Python's own name
            site + "objects.inv", headers={"User-Agent": "docs-index-reader"})
        with urllib.request.urlopen(request, timeout=20) as reply:
            data = reply.read()
        lines = zlib.decompress(data.split(b"\n", 4)[4]).decode().splitlines()
    except (OSError, IndexError, zlib.error) as error:
        print(f"No links to {site}: {error}", file=sys.stderr)
        return {}
    pages = {}
    for line in lines:
        entry = re.match(r"(\S+)\s+py:\w+\s+-?\d+\s+(\S+)\s", line)
        if entry:
            name, page = entry.groups()
            pages[name] = site + page.replace("$", name)
    return pages


def greek(match: re.Match) -> str:
    size = "CAPITAL" if match[1][0].isupper() else "SMALL"
    try:
        return unicodedata.lookup(f"GREEK {size} LETTER {match[1].upper()}")
    except KeyError:
        return match[1]


def plain(text: str) -> str:
    """Without the markup of docstrings, but for `code`."""
    text = re.sub(r"\\text\{([^}]*)\}", r"\1", text)
    text = re.sub(r"_\{(\w+)\}", r"_\1", text)
    text = re.sub(r"\\([A-Za-z]+)", greek, text)
    text = re.sub(r":math:`([^`]*)`", r"\1", text)
    text = re.sub(r":[\w:]+:`~?([^`<]*?)(?:\s*<[^`]*>)?`", r"`\1`", text)
    text = re.sub(r"``([^`]*)``", r"`\1`", text)
    text = re.sub(r"\*\*?([^*\s][^*]*)\*\*?", r"\1", text)
    return " ".join(text.split())


def summary(function) -> str:
    """The start of the first paragraph that is not a signature."""
    for part in (inspect.getdoc(function) or "").split("\n\n"):
        if re.match(r"[\w.]+\(.*\)|\.\. |\w+:$", part.strip(), re.S) \
                and not re.match(r"[\w.]+\([^)]*\)[^\n]*\n\w", part):
            continue
        lines = part.strip().splitlines()
        if len(lines) > 1 and set(lines[1]) <= set("=-"):
            continue
        return " ".join(re.split(r"(?<=\.) (?=[A-Z(])", plain(part))[:2])
    return ""


def signature(function) -> str:
    """The arguments that can be given in order; Physika has no others."""
    first = (inspect.getdoc(function) or "").split("\n")[0]
    written = re.match(r"[\w.]+\((.*?)\)(?: ->.*)?$", first)
    if written:
        names = re.split(r",? ?\*(?:,|$)", written[1])[0]
        return re.sub(r": \w+| (?==)|(?<==) ", "", names)
    try:
        parameters = inspect.signature(function).parameters.values()
    except ValueError:
        return ""
    return ", ".join(
        ("*" if p.kind is p.VAR_POSITIONAL else "") + p.name
        + ("" if p.default is p.empty else f"={p.default!r}")
        for p in parameters
        if p.kind not in (p.KEYWORD_ONLY, p.VAR_KEYWORD)
        # Each distribution has this one, only for its own checks.
        and not (inspect.isclass(function) and p.default is not p.empty))


def parameters(function) -> list[dict]:
    """The Parameters section of a docstring in NumPy's style, without those
    that need their name written, as Physika cannot do that."""
    known = inspect.signature(function).parameters
    doc = inspect.getdoc(function) or ""
    section = re.search(r"^Parameters\n-+\n(.*?)(?=^\w[^\n]*\n-+\n|\Z)", doc,
                        re.M | re.S)
    found = []
    entries = re.findall(
        r"^(\S[^\n:]*?)(?: ?:[^\n]*)?\n((?:[ ]+[^\n]*\n?|\n)*)",
        section[1] + "\n" if section else "", re.M)
    for name, text in entries:
        named = known.get(name)
        if not name.startswith("**") \
                and not (named and named.kind is named.KEYWORD_ONLY):
            found.append({"name": name, "text": plain(text)})
    return found


@cache
def programs() -> list[str]:
    paths = [p for p in sorted(ROOT.rglob("*.phyk")) if "tests" not in p.parts]
    return [path.read_text("utf-8") for path in paths]


def example(name: str) -> str:
    """The simplest line that uses it in Physika's own programs."""
    lines = []
    for program in programs():
        if re.search(rf"^\s*def {name}\b", program, re.M):
            continue  # its own function of that name
        for line in program.splitlines():
            code = line.split("#")[0].strip().removeprefix("return ")
            if re.search(rf"(?<![\w.]){name}\(", code) \
                    and code.count("(") == code.count(")") \
                    and code.count("[") == code.count("]") \
                    and not code.endswith(":"):
                lines.append(code)
    return min(lines, key=lambda line: (len(line), line), default="")


def functions(candidates: set[str]) -> list[dict]:
    provided = {name: function for name, function
                in inspect.getmembers(runtime, inspect.isfunction)
                if function.__module__ == runtime.__name__}
    found = {}

    def add(name, function=None, library=None, path="", source=None):
        entry = {"name": name, "example": example(name), "source": source}
        if function:
            entry |= {"text": summary(function),
                      "arguments": signature(function)}
        if library:
            title, _, site = LIBRARIES[library]
            home = f"{function.__module__}.{function.__qualname__}"
            pages = index(site)
            entry |= {"library": title, "path": path,
                      "docs": pages.get(path) or pages.get(home)}
        elif function:
            entry["parameters"] = parameters(function)
        found[name] = {key: value for key, value in entry.items() if value}

    def add_provided(name, function):
        line = inspect.getsourcelines(function)[1]
        add(name, function, source=link(Path(runtime.__file__), line))

    for name in sorted(candidates):
        code, line = generated(name) or ("", 0)
        if not code:
            continue
        inner = re.match(r"\w*", code)[0]
        if inner in provided:  # grad is compute_grad inside
            add_provided(name, provided.pop(inner))
            continue
        path = re.search(r"\b(?:torch|sp)\.[\w.]*\w", code)
        path = re.sub(r"^sp\.", "sympy.", path[0]) if path else ""
        library, _, rest = path.partition(".")
        function = LIBRARIES[library][1] if path else None
        for part in rest.split(".") if path else ():
            function = getattr(function, part)
        add(name, function, library, path, place(name, line))
    for name, function in provided.items():
        add_provided(name, function)
    for name in called_by_physika() - found.keys():  # such as len
        if inspect.isbuiltin(getattr(builtins, name, None)):
            add(name, getattr(builtins, name), "builtins", name)
    return [found[name] for name in sorted(found, key=str.lower)]
