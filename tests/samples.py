"""Runs every sample in the sandbox. Also the gate for new Physika versions:

    docker compose exec -T app python - < tests/samples.py
"""
import asyncio
import json
import sys

sys.path.insert(0, "/app")
import server  # noqa: E402

PLOTS = {"pendulum": "image/png", "harmonic-oscillator": "image/gif"}


async def main() -> int:
    with open(server.SAMPLES, encoding="utf-8") as f:
        samples = [s for group in json.load(f) for s in group["samples"]]
    failures = 0
    remaining = iter(samples)

    async def worker(uid):
        nonlocal failures
        for sample in remaining:
            result = await server.execute(sample["code"], uid)
            err = result["stderr"]
            ok = bool(result["stdout"]) and not any(
                s in err for s in ("Traceback", "Timed out", "Killed"))
            if kind := PLOTS.get(sample["id"]):
                ok = ok and result["plots"] and result["plots"][0].startswith(
                    f"data:{kind};base64,")
            failures += not ok
            print("ok  " if ok else "FAIL", sample["id"],
                  "" if ok else err[-1500:], flush=True)

    await asyncio.gather(*(worker(server.FIRST_UID + 60 + i)
                           for i in range(2)))
    return failures


sys.exit(1 if asyncio.run(main()) else 0)
