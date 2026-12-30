# The public web server: Caddy with the playground.
# Build from the repository root.

FROM caddy:2.11-builder AS caddy
RUN xcaddy build v2.11.9 \
    --with github.com/mholt/caddy-ratelimit@5625512f24f6f59d6f64fb3aafe5eecff0b286db

FROM node:24-slim AS playground
WORKDIR /src
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npx vite build --outDir=/out

FROM caddy:2.11
# CI passes the current week, so security updates are never cached for longer.
ARG WEEK
RUN echo "$WEEK" && apk upgrade --no-cache
COPY --from=caddy /usr/bin/caddy /usr/bin/caddy
COPY --from=playground /out /srv
# Compress once here, not on every request.
RUN find /srv -type f \( -name '*.js' -o -name '*.css' -o -name '*.html' \) -exec gzip -9 -k {} +
COPY deploy/caddy/Caddyfile /etc/caddy/Caddyfile
