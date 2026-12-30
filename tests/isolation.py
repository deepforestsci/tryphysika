"""Hostile-program checks. Runs inside the app container:

    docker compose exec -T app python - < tests/isolation.py

Swaps the Physika interpreter for plain Python, i.e. assumes an attacker has
already escaped the language, and checks what the sandbox still allows.
"""
import asyncio
import sys
import time

sys.path.insert(0, "/app")
import server  # noqa: E402

server.INTERPRETER = [sys.executable]
UID = server.FIRST_UID + 50  # not a uid the live server hands out


def attempt(body: str) -> str:
    return ("import ctypes,os,socket,sys\n"
            "def libc(name, *args):\n"
            "    c = ctypes.CDLL(None, use_errno=True)\n"
            "    if getattr(c, name)(*args) < 0:\n"
            "        raise OSError(ctypes.get_errno(), name)\n"
            "try:\n    " + body.replace("\n", "\n    ")
            + "\n    print('ALLOWED')\nexcept Exception as e:\n"
            "    print('denied', type(e).__name__)\n")


DENIED = {
    "outbound network": "socket.create_connection(('1.1.1.1', 443), 3)",
    "instance metadata":
    "socket.create_connection(('169.254.169.254', 80), 3)",
    "app socket": "socket.socket(socket.AF_UNIX).connect('/sock/app.sock')",
    "regain root": "os.setuid(0)",
    "signal server": "os.kill(1, 9)",
    "write app code": "open('/app/server.py', 'a')",
    "write /tmp": "open('/tmp/x', 'w')",
    "write /dev/shm": "open('/dev/shm/x', 'w')",
    "list other runs": "os.listdir('/run/physika')",
    "read server env": "open('/proc/1/environ').read()",
    "keep shared memory": "libc('shmget', 1, 4096, 0o1666)",
    "keep a semaphore": "libc('semget', 1, 1, 0o1666)",
    "keep a message queue": "libc('msgget', 1, 0o1666)",
    "keep a named queue": "libc('mq_open', b'/x', 0o102, 0o600, None)",
    "exhaust memory": "x = bytearray(900 * 1024 * 1024)",
}


def survivors() -> list[str]:
    import glob
    found = []
    for path in glob.glob("/proc/[0-9]*/status"):
        try:
            text = open(path).read()
        except OSError:
            continue
        if f"Uid:\t{UID}\t" in text and "State:\tZ" not in text:
            found.append(path)
    return found


async def main() -> int:
    failures = 0

    def check(name, ok, detail=""):
        nonlocal failures
        failures += not ok
        print("ok  " if ok else "FAIL", name, "" if ok else repr(detail))

    r = await server.execute("import os; print(os.getuid())", UID)
    check("runs as its own uid", r["stdout"] == f"{UID}\n", r)

    r = await server.execute("import matplotlib.pyplot as p; p.plot([1])",
                             UID)
    check("plotting is quiet", r["stderr"] == "", r)

    for name, body in DENIED.items():
        r = await server.execute(attempt(body), UID)
        check("denied: " + name, r["stdout"].startswith("denied"), r)

    # The server reads plots as root, so links must not lead it anywhere.
    png = "b'\\x89PNG\\r\\n\\x1a\\n'"
    for name, body, expected in (
        ("plot returned", f"open('.plots/0', 'wb').write({png})", 1),
        ("plot link ignored",
         f"open('x', 'wb').write({png}); os.symlink('../x', '.plots/0')", 0),
        ("plot folder link ignored",
         f"os.mkdir('y'); open('y/0', 'wb').write({png}); "
         "os.rmdir('.plots'); os.symlink('y', '.plots')", 0),
        ("plot pipe ignored", "os.mkfifo('.plots/0')", 0),
        ("non-image ignored", "open('.plots/0', 'w').write('secret')", 0),
        ("huge plot ignored",
         f"open('.plots/0', 'wb').write({png} + bytes(2 << 20))", 0),
    ):
        r = await server.execute("import os; " + body, UID)
        check(name, len(r["plots"]) == expected and not r["stderr"], r)

    start = time.time()
    r = await server.execute("while True: print('x' * 1000)", UID)
    check("output capped", "truncated" in r["stderr"]
          and len(r["stdout"]) <= server.MAX_OUTPUT
          and time.time() - start < 5, r["stderr"])

    # Filling the pipe faster than it is read used to hang the run forever.
    flood = "import os\nwhile True: os.write(1, b'x' * 1_000_000)"
    try:
        for _ in range(15):
            await asyncio.wait_for(server.execute(flood, UID), 10)
        check("output flood never hangs", True)
    except asyncio.TimeoutError:
        check("output flood never hangs", False, "hung")

    server.RUN_TIMEOUT = 3
    r = await server.execute("print('hi')\nwhile True: pass", UID)
    check("timeout keeps partial output",
          r["stdout"] == "hi\n" and "Timed out" in r["stderr"], r)

    r = await server.execute(
        "import os\nwhile True:\n  try: os.fork()\n  except OSError: pass",
        UID)
    check("fork bomb contained", "Timed out" in r["stderr"] and
          not survivors(), (r, survivors()))

    # A program may signal whatever it can reach; its run ends all the same.
    for name in ("SIGSTOP", "SIGKILL"):
        try:
            await asyncio.wait_for(server.execute(
                "import os,signal\nos.fork()\nwhile True:\n"
                f"  try: os.kill(-1, signal.{name})\n"
                "  except OSError: pass", UID), 10)
            check(f"{name} contained", not survivors(), survivors())
        except asyncio.TimeoutError:
            check(f"{name} contained", False, "hung")

    # Two runs may share a pipe; each still ends on time.
    server.RUN_TIMEOUT = 10
    holder = asyncio.create_task(server.execute(
        "import socket,time\ns = socket.socket(socket.AF_UNIX)\n"
        "s.bind('\\0hold'); s.listen(); c, _ = s.accept()\n"
        "held = socket.recv_fds(c, 1, 1); print('held', flush=True)\n"
        "time.sleep(60)", UID + 1))
    await asyncio.sleep(1)
    server.RUN_TIMEOUT = 3
    start = time.time()
    await server.execute(
        "import socket\ns = socket.socket(socket.AF_UNIX)\n"
        "s.connect('\\0hold'); socket.send_fds(s, [b'x'], [1])", UID)
    took = time.time() - start
    r = await holder
    check("shared pipe",
          r["stdout"] == "held\n" and took < 7, (took, r))

    await server.execute(
        "import os,time\nif os.fork() == 0:\n  os.setsid()\n"
        "  [os.close(i) for i in range(3)]\n  time.sleep(60)", UID)
    check("detached process killed", not survivors(), survivors())
    return failures


sys.exit(1 if asyncio.run(main()) else 0)
