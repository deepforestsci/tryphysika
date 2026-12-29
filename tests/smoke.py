"""End-to-end checks through the proxy.

    python3 tests/smoke.py https://localhost --insecure

Uses up this machine's per-minute run allowance.
"""
import json
import re
import ssl
import sys
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor

base = sys.argv[1].rstrip("/")
context = ssl.create_default_context()
if "--insecure" in sys.argv:
    context.check_hostname = False
    context.verify_mode = ssl.CERT_NONE
failures = 0


def request(path, source=None, headers=None):
    data = None
    if source is not None:
        data = json.dumps({"source": source}).encode()
    req = urllib.request.Request(base + path, data, {
        "Content-Type": "application/json", **(headers or {})})
    try:
        with urllib.request.urlopen(req, context=context, timeout=60) as r:
            return r.status, r.read().decode(errors="replace"), r.headers
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode(errors="replace"), e.headers
    except urllib.error.URLError as e:
        # The proxy may hang up on an oversized body before it is all sent.
        if isinstance(e.reason, (BrokenPipeError, ConnectionResetError)):
            return "hung up", "", {}
        raise


def check(name, ok, detail=""):
    global failures
    failures += not ok
    print("ok  " if ok else "FAIL", name, "" if ok else repr(detail)[:500])


status, body, headers = request("/")
check("home page", status == 200 and "Physika" in body, (status, body))
check("security headers", "Strict-Transport-Security" in headers, headers)
check("static files", all(
    request("/" + name)[0] == 200
    for name in ("logo.png", "favicon.ico", "apple-touch-icon.png")))
assets = re.findall(r'(?:src|href)="(/assets/[^"]+)"', body)
found = [request(path) for path in assets]
check("scripts and styles", len(found) >= 2 and all(
    r[0] == 200 and "immutable" in r[2]["Cache-Control"] for r in found))

status, body, _ = request("/samples")
check("samples", status == 200 and sum(
    len(g["samples"]) for g in json.loads(body)) >= 15)

status, body, _ = request("/simulator")
assets = re.findall(r'(?:src|href)="(/simulator/[^"]+)"', body)
check("simulator", status == 200 and "Physika Simulator" in body
      and len(assets) >= 4 and all(request(a)[0] == 200 for a in assets))
check("missing page", request("/nope")[0] == 404)

status, body, _ = request("/run", 'x : ℝ = 2.0 * 21.0\nprint(x)\n')
result = json.loads(body)
check("runs a program", status == 200 and "42" in result["stdout"], result)
check("clean stderr", result["stderr"] == "", result["stderr"])

check("oversized program rejected",
      request("/run", "#" * 70_000)[0] == 422)
check("oversized body rejected",
      request("/run", "#" * 900_000)[0] in (413, 502, "hung up"))

# A forged address must not get a fresh allowance.
with ThreadPoolExecutor(8) as pool:
    codes = [r[0] for r in pool.map(
        lambda i: request("/run", "print(1)", {
            "X-Forwarded-For": f"10.0.0.{i}", "X-Real-IP": f"10.0.0.{i}"}),
        range(40))]
check("rate limited", codes.count(429) >= 20 and set(codes) <= {200, 429},
      codes)
status, body, headers = request("/run", "print(1)")
check("readable 429", status == 429 and "stderr" in body
      and "Retry-After" in headers, (status, body))
check("site still served while limited", request("/")[0] == 200)
sys.exit(1 if failures else 0)
