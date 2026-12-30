# tryphysika

[![Physika Playground: write physics and run it in your browser](frontend/public/social.png)](https://tryphysika.com)

Code for [tryphysika.com](https://tryphysika.com), an online playground for
[Physika](https://github.com/deepforestsci/physika).

## How it works

    browser ──HTTPS──> caddy ──unix socket──> app ──> one sandboxed process per run
                       TLS, rate limits,      FastAPI, queue
                       playground (static)

- `frontend/`: the playground (Vite, CodeMirror).
- `samples/catalog.json`: the example programs. Their code is read from Physika's
  own docs and examples when the image is built, so it always matches the version
  that runs it.
- `samples/symbols.py`: the editor's symbols, superscripts and keywords. It asks
  Physika's own lexer what exists, so new ones appear without changes here.
- `samples/functions.py`: the built-in functions, found with Physika's own code
  generator, and their documentation, examples and links.
- `sandbox/`: code that runs next to user programs. It turns `plt.show()` into
  images.
- `deploy/caddy/Dockerfile`: the web image.

For search engines, `frontend/index.html` describes the front page, the script
gives each example its own title, description and canonical address, and
`server.py` lists the examples in `/sitemap.xml`.

Physika programs compile to Python and are executed, so `/run` is treated as
arbitrary code:

- The app container has **no network**, a read-only filesystem and minimal
  capabilities.
- Each run has its own unprivileged uid, private directory, memory, process and
  file-size limits, a timeout and an output cap. Everything it started is killed
  when it ends.
- `tests/isolation.py` checks this with hostile programs on every pull request.

## Limits

| Limit | Default | Where |
| --- | --- | --- |
| Runs per IP per minute | 20 | `RUN_PER_MINUTE` in `.env` |
| All requests per IP per minute | 300 | `deploy/caddy/Caddyfile` |
| Programs running at once | 2 | `MAX_CONCURRENT` in `.env` |
| In-flight runs per IP / waiting overall | 2 / 8 | `server.py` |
| Time per run | 20 s | `RUN_TIMEOUT` in `.env` |
| Memory per run | 600 MB | `server.py` |
| Output per stream / program size | 64 KB / 64K characters | `server.py` |

The defaults fit a 2 GB, 2 vCPU host. On a larger one raise `MAX_CONCURRENT`
together with `mem_limit` and `cpus` in `deploy/compose.yaml` (about 600 MB per
concurrent run).

## Run locally

    export DOMAIN=localhost
    docker compose -f deploy/compose.yaml -f deploy/compose.build.yaml up --build --wait
    docker compose -f deploy/compose.yaml exec -T app python - < tests/isolation.py
    python3 tests/smoke.py https://localhost --insecure

If ports 80 or 443 are taken, also export `HTTP_PORT` and `HTTPS_PORT`.

To work on the frontend, run the server with a Physika checkout and use Vite's
dev server. Programs then run as you, without a sandbox:

    pip install torch -r requirements.txt
    python samples/build.py ../physika samples.json
    PYTHONPATH=../physika python samples/symbols.py symbols.json
    PYTHONPATH=../physika uvicorn server:app --port 8000
    cd frontend && npm install && npm run dev

## Update Physika

Nothing to do: every 15 minutes the workflow checks Physika's `main`, and builds,
tests and deploys any new commit. If the tests fail, the site stays on the old
version until the next Physika commit, the next week or a manual run of the
workflow. The first check each week also rebuilds and deploys, to pick up security
updates.

`https://tryphysika.com/healthz` shows the Physika commit that is live. GitHub
pauses the schedule after 60 days without activity in this repository; re-enable
it from the Actions tab.

## Deployment

Pull requests are built and tested. A push to `main` also publishes the tested
images to GHCR and deploys them, rolling back if health checks fail.

Secrets, best kept in the `production` environment and limited to the `main`
branch:

| Secret | Value |
| --- | --- |
| `EC2_HOST` | Server address |
| `EC2_USER` | `deploy` |
| `EC2_SSH_KEY` | Private key of the deploy user |
| `EC2_KNOWN_HOSTS` | Output of `ssh-keyscan -t ed25519 <server address>` |

On the server, `/opt/tryphysika` holds `.env` (settings; `DOMAIN` is required),
the current and previous releases, and `deploy.sh`. To roll back by hand:

    /opt/tryphysika/deploy.sh "$(cat /opt/tryphysika/previous)"

The security group must allow TCP 80 and 443 from anywhere, and 22 from GitHub
Actions runners.
