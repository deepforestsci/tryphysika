"""Collects sample programs from a Physika checkout into one JSON file.

    python samples/build.py /opt/physika samples.json

catalog.json lists them. The code itself always comes from Physika, so samples
match the version that runs them. Anything Physika has removed is left out.
"""
import json
import re
import sys
from pathlib import Path

DOCS = "https://physika.readthedocs.io/en/latest/"


def doc_blocks(text: str, heading: str) -> str:
    """The code blocks directly under one heading of an .rst page."""
    lines = text.splitlines()
    start = lines.index(heading) + 2
    blocks, block = [], None
    for i, line in enumerate(lines[start:], start):
        following = lines[i + 1] if i + 1 < len(lines) else ""
        if line and re.fullmatch(r"([-=~])\1{2,}", following):
            break  # next heading
        if line.startswith(".. code-block::"):
            block = [] if line.endswith(" text") else None
            if block is not None:
                blocks.append(block)
        elif line and not line.startswith(" "):
            block = None
        elif block is not None:
            block.append(line[3:])
    if not blocks:
        raise ValueError("no code")
    return "\n\n".join("\n".join(b).strip("\n") for b in blocks)


def main(physika: Path, target: Path) -> None:
    catalog = json.loads(
        Path(__file__).with_name("catalog.json").read_text("utf-8"))
    count = 0
    for group in catalog:
        kept = []
        for sample in group["samples"]:
            try:
                path = physika / sample.pop("source")
                code = path.read_text("utf-8")
                if heading := sample.pop("heading", None):
                    code = doc_blocks(code, heading)
            except (OSError, ValueError) as e:
                print(f"skipping {sample['id']}: {e}", file=sys.stderr)
                continue
            sample["docs"] = DOCS + sample["docs"]
            sample["code"] = code.strip("\n") + "\n"
            kept.append(sample)
        group["samples"] = kept
        count += len(kept)
    if count < 15:
        sys.exit(f"Only {count} samples found; has Physika's layout changed?")
    target.write_text(
        json.dumps([g for g in catalog if g["samples"]], ensure_ascii=False),
        "utf-8")
    print(f"{count} samples")


main(Path(sys.argv[1]), Path(sys.argv[2]))
