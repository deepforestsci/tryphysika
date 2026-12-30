"""Physika Playground API.

Physika programs compile to Python and are exec'd, so every request to /run
must be treated as arbitrary code. Each run therefore gets:
  * its own unprivileged uid (never shared by two concurrent runs),
  * a private working directory, and hard rlimits,
  * a wall-clock timeout and an output cap,
  * a SIGKILL of everything left under that uid when it ends.
Network and filesystem isolation come from the container (deploy/compose.yaml).
"""
import asyncio
import base64
import json
import logging
import os
import shutil
import stat
import sys
import tempfile
from collections import Counter
from contextlib import asynccontextmanager
from pathlib import Path
from urllib.parse import quote
from xml.sax.saxutils import escape

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, Response
from pydantic import BaseModel, Field

log = logging.getLogger("uvicorn.error")


def _env(name: str, default: int) -> int:
    return int(os.environ.get(name, default))


MAX_CONCURRENT = _env("MAX_CONCURRENT", 2)  # programs running at once
MAX_WAITING = _env("MAX_WAITING", 8)  # requests queued behind them
MAX_PER_CLIENT = _env("MAX_PER_CLIENT", 2)  # in-flight requests per IP
QUEUE_TIMEOUT = _env("QUEUE_TIMEOUT", 30)  # seconds
RUN_TIMEOUT = _env("RUN_TIMEOUT", 20)  # seconds
RUN_MEMORY_MB = _env("RUN_MEMORY_MB", 600)
MAX_OUTPUT = _env("MAX_OUTPUT_BYTES", 64 * 1024)  # per stream
MAX_SOURCE = _env("MAX_SOURCE_CHARS", 64 * 1024)
MAX_PLOTS = 4
MAX_PLOT_BYTES = 1024 * 1024
IMAGE_TYPES = {"image/png": b"\x89PNG\r\n\x1a\n", "image/gif": b"GIF89a"}
RUN_DIR = os.environ.get("RUN_DIR") or tempfile.gettempdir()
FIRST_UID = 20001
MPL_CACHE = os.environ.get("MPLCONFIGDIR")  # prebuilt font cache
HERE = Path(__file__).resolve().parent
SAMPLES = os.environ.get("SAMPLES", HERE / "samples.json")
SYMBOLS = os.environ.get("SYMBOLS", HERE / "symbols.json")
INTERPRETER = [sys.executable, "-m", "physika.execute"]

# Kills everything running as one uid. It acts as that uid, with a real and saved
# uid of its own.
REAPER = """
import os, sys
uid = int(sys.argv[1])
os.setresuid(uid + 1000, uid, uid + 1000)
try:
    os.kill(-1, 9)
except ProcessLookupError:
    pass
"""

# Switching uid needs root. Without it (local development) programs run as
# you, unisolated.
ISOLATED = os.geteuid() == 0

slots: asyncio.Queue[int] = asyncio.Queue()
in_flight: Counter[str] = Counter()


@asynccontextmanager
async def lifespan(_: FastAPI):
    for i in range(MAX_CONCURRENT):
        slots.put_nowait(FIRST_UID + i)
    if not ISOLATED:
        log.warning("Not root: programs run WITHOUT isolation. Dev use only.")
    yield


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None,
              openapi_url=None)


class Code(BaseModel):
    source: str = Field(max_length=MAX_SOURCE)


def error(status: int, message: str, retry_after: int | None = None):
    headers = {"Retry-After": str(retry_after)} if retry_after else None
    return JSONResponse({"stdout": "", "stderr": message, "plots": []},
                        status, headers)


@app.exception_handler(RequestValidationError)
async def invalid(_: Request, __: RequestValidationError):
    return error(422, "Invalid request. Programs are limited to "
                 f"{MAX_SOURCE // 1024}K characters.")


@app.get("/samples")
def samples():
    return FileResponse(SAMPLES, headers={"Cache-Control": "no-cache"})


@app.get("/symbols")
def symbols():
    return FileResponse(SYMBOLS, headers={"Cache-Control": "no-cache"})


@app.get("/sitemap.xml")
def sitemap():
    # Search engines learn of each example from this: each is a page of its own.
    with open(SAMPLES, encoding="utf-8") as f:
        ids = [s["id"] for group in json.load(f) for s in group["samples"]]
    site = "https://tryphysika.com/"
    pages = [site, *(site + "?example=" + quote(i) for i in ids)]
    urls = "".join(f"<url><loc>{escape(page)}</loc></url>" for page in pages)
    return Response(
        '<?xml version="1.0" encoding="UTF-8"?>\n<urlset '
        f'xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">{urls}</urlset>\n',
        media_type="application/xml", headers={"Cache-Control": "no-cache"})


@app.get("/healthz")
async def healthz():
    return {"status": "ok", "physika": os.environ.get("PHYSIKA_REF")}


@app.post("/run")
async def run(code: Code, request: Request):
    # Caddy overwrites X-Real-IP, so clients cannot forge it.
    client = request.headers.get("x-real-ip", "local")
    if in_flight[client] >= MAX_PER_CLIENT:
        return error(429, "You already have programs running. "
                     "Wait for them to finish.", 5)
    if sum(in_flight.values()) >= MAX_CONCURRENT + MAX_WAITING:
        return error(503, "The server is busy. Try again shortly.", 10)

    in_flight[client] += 1
    try:
        try:
            uid = await asyncio.wait_for(slots.get(), QUEUE_TIMEOUT)
        except asyncio.TimeoutError:
            return error(503, "The server is busy. Try again shortly.", 10)
        try:
            return await execute(code.source, uid)
        finally:
            slots.put_nowait(uid)
    finally:
        in_flight[client] -= 1
        if not in_flight[client]:
            del in_flight[client]


async def execute(source: str, uid: int) -> dict:
    workdir = tempfile.mkdtemp(prefix="run-", dir=RUN_DIR)
    proc = None
    try:
        path = os.path.join(workdir, "main.phyk")
        with open(path, "w", encoding="utf-8", errors="replace") as f:
            f.write(source)
        mpl_dir = os.path.join(workdir, ".mpl")
        if MPL_CACHE:
            shutil.copytree(MPL_CACHE, mpl_dir)
        else:
            os.mkdir(mpl_dir)
        command = [*INTERPRETER, path]
        identity = {}
        plot_dir = os.path.join(workdir, ".plots")
        os.mkdir(plot_dir)
        if ISOLATED:
            os.chown(plot_dir, uid, uid)
            os.chown(workdir, uid, uid)
            os.chown(path, uid, uid)
            for root, _, files in os.walk(mpl_dir):
                for name in ["", *files]:
                    os.chown(os.path.join(root, name), uid, uid)
            identity = dict(user=uid, group=uid, extra_groups=[], umask=0o077)
            command = [
                "prlimit",
                f"--data={RUN_MEMORY_MB * 1024 * 1024}",
                f"--cpu={RUN_TIMEOUT + 5}",
                "--nproc=64",
                "--nofile=256",
                f"--fsize={16 * 1024 * 1024}",
                "--core=0",
                "--",
            ] + command
        proc = await asyncio.create_subprocess_exec(
            *command,
            cwd=workdir,
            env=child_env(workdir),
            stdin=asyncio.subprocess.DEVNULL,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
            start_new_session=True,
            **identity,
        )
        out, err = bytearray(), bytearray()
        note = await collect(proc, out, err)
        await kill(proc, uid)
        if not note and proc.returncode == -9:
            note = "Killed: the program used too much memory"
        stderr = err.decode(errors="replace")
        if note:
            stderr += ("\n" if stderr and stderr[-1] != "\n" else "") + note
        return {
            "stdout": out.decode(errors="replace"),
            "stderr": stderr,
            "plots": await asyncio.to_thread(read_plots, workdir),
        }
    finally:
        if proc is not None:
            await kill(proc, uid)
        await asyncio.to_thread(shutil.rmtree, workdir, ignore_errors=True)


def read_plots(workdir: str) -> list[str]:
    """Images left in .plots, as data URIs.

    The program controls everything here and we read as root, so never follow
    a link and accept only small regular files.
    """
    plots = []
    nofollow = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK
    try:
        root = os.open(workdir, nofollow | os.O_DIRECTORY)
    except OSError:
        return plots
    folder = None
    try:
        folder = os.open(".plots", nofollow | os.O_DIRECTORY, dir_fd=root)
        for i in range(MAX_PLOTS):
            with open(os.open(str(i), nofollow, dir_fd=folder),
                      "rb") as f:
                if not stat.S_ISREG(os.fstat(f.fileno()).st_mode):
                    break
                data = f.read(MAX_PLOT_BYTES + 1)
            kind = next((name for name, magic in IMAGE_TYPES.items()
                         if data.startswith(magic)), None)
            if kind and len(data) <= MAX_PLOT_BYTES:
                plots.append(f"data:{kind};base64,"
                             + base64.b64encode(data).decode())
    except OSError:
        pass  # no more plots
    finally:
        if folder is not None:
            os.close(folder)
        os.close(root)
    return plots


def child_env(workdir: str) -> dict:
    env = {
        "PATH": os.environ.get("PATH", "/usr/local/bin:/usr/bin:/bin"),
        "HOME": workdir,
        "TMPDIR": workdir,
        "LANG": "C.UTF-8",
        "MPLBACKEND": "module://plot_backend",
        "PLOT_DIR": os.path.join(workdir, ".plots"),
        "MPLCONFIGDIR": os.path.join(workdir, ".mpl"),
        "OMP_NUM_THREADS": "1",  # torch otherwise spawns a thread per core
        "PYTHONUNBUFFERED": "1",  # keep partial output on timeout
        "PYTHONDONTWRITEBYTECODE": "1",
    }
    env["PYTHONPATH"] = os.pathsep.join(
        filter(None, [str(HERE / "sandbox"), os.environ.get("PYTHONPATH")]))
    return env


async def collect(proc, out: bytearray, err: bytearray) -> str:
    """Read both pipes until exit, timeout or the output cap."""

    async def drain(stream, buf) -> bool:
        while chunk := await stream.read(8192):
            buf += chunk[:MAX_OUTPUT - len(buf)]
            if len(buf) >= MAX_OUTPUT:
                return True
        return False

    pending = {
        asyncio.create_task(drain(proc.stdout, out)),
        asyncio.create_task(drain(proc.stderr, err)),
    }
    deadline = asyncio.get_running_loop().time() + RUN_TIMEOUT
    try:
        while pending:
            remaining = deadline - asyncio.get_running_loop().time()
            done, pending = await asyncio.wait(
                pending, timeout=max(remaining, 0),
                return_when=asyncio.FIRST_COMPLETED)
            if not done:
                return f"Timed out ({RUN_TIMEOUT}s limit)"
            if any(task.result() for task in done):
                return f"Output truncated ({MAX_OUTPUT // 1024} KB limit)"
        # Pipes are closed; the process itself may still be alive.
        try:
            await asyncio.wait_for(
                proc.wait(),
                max(deadline - asyncio.get_running_loop().time(), 0.1))
        except asyncio.TimeoutError:
            return f"Timed out ({RUN_TIMEOUT}s limit)"
        return ""
    finally:
        for task in pending:
            task.cancel()
        await asyncio.gather(*pending, return_exceptions=True)


async def kill(proc, uid: int) -> None:
    """Kill the program and anything it spawned, however it detached."""
    if ISOLATED:
        # kill(-1) signals all of the uid's processes atomically, so a fork
        # bomb cannot outrun it.
        reaper = await asyncio.create_subprocess_exec(
            sys.executable, "-I", "-S", "-c", REAPER, str(uid))
        if await reaper.wait():
            log.error("Could not clean up after uid %d", uid)
    elif proc.returncode is None:
        try:
            os.killpg(proc.pid, 9)
        except ProcessLookupError:
            pass
    # asyncio pauses a pipe whose buffer is full and then never sees it close,
    # which makes wait() hang. Every writer is dead, so read what is left. Only
    # a pipe handed to another run can still be open; do not wait for that one.
    try:
        async with asyncio.timeout(2):
            for stream in (proc.stdout, proc.stderr):
                while await stream.read(65536):
                    pass
    except TimeoutError:
        proc._transport.close()
    await proc.wait()
