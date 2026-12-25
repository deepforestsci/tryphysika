"""Runs core Physika examples in the sandbox. Gate for new Physika versions:

    docker compose exec -T app python - < tests/examples.py
"""
import asyncio
import os
import sys

sys.path.insert(0, "/app")
import server  # noqa: E402

FOLDER = "/opt/physika/examples"
NAMES = ["example_arrays", "example_strings", "example_tensors",
         "example_symbolic", "for", "if_else_contexts", "physika_class",
         "diff_functions", "harmonic_oscillator", "units_basic"]


async def main() -> int:
    # Upstream may rename an example; that alone should not block a deploy.
    names = [n for n in NAMES if os.path.exists(f"{FOLDER}/{n}.phyk")]
    for name in sorted(set(NAMES) - set(names)):
        print("skip", name, "(no longer in Physika)")
    failures = len(names) < len(NAMES) // 2
    remaining = iter(names)

    async def worker(uid):
        nonlocal failures
        for name in remaining:
            with open(f"{FOLDER}/{name}.phyk", encoding="utf-8") as f:
                result = await server.execute(f.read(), uid)
            err = result["stderr"]
            ok = bool(result["stdout"]) and not any(
                s in err for s in ("Traceback", "Timed out", "Killed"))
            failures += not ok
            print("ok  " if ok else "FAIL", name, "" if ok else err[-1500:])

    await asyncio.gather(*(worker(server.FIRST_UID + 60 + i)
                           for i in range(2)))
    return failures


sys.exit(1 if asyncio.run(main()) else 0)
