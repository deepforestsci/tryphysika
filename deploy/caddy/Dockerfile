# The public web server: Caddy with the playground and Physika Simulator.
# Build from the repository root.

FROM caddy:2.11-builder AS caddy
RUN xcaddy build v2.11.9 \
    --with github.com/mholt/caddy-ratelimit@5625512f24f6f59d6f64fb3aafe5eecff0b286db

FROM node:24-slim AS simulator
WORKDIR /src
# Bump this commit to ship a new simulator version.
ARG SIMULATOR_REF=3eb54cbc227ef9e74166514c38dc792b9ce3ec55
ADD https://github.com/vsaravind01/worldgame/archive/${SIMULATOR_REF}.tar.gz /tmp/src.tar.gz
RUN tar -xzf /tmp/src.tar.gz --strip-components=1 && npm ci
RUN npx vite build --base=/simulator/ --assetsInlineLimit=0 --outDir=/out
COPY frontend/simulator/ /out/
RUN sed -i -e 's#</head>#<link rel="stylesheet" href="/simulator/site.css"></head>#' \
        -e 's#</body>#<script type="module" src="/simulator/site.js"></script></body>#' \
        -e '/<body>/r /out/loading.html' /out/index.html \
    && rm /out/loading.html \
    && for part in site.css site.js 'id="loading"'; do grep -q "$part" /out/index.html || exit 1; done

FROM node:24-slim AS playground
WORKDIR /src
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npx vite build --outDir=/out

FROM caddy:2.11
COPY --from=caddy /usr/bin/caddy /usr/bin/caddy
COPY --from=playground /out /srv
COPY --from=simulator /out /srv/simulator
# Compress once here, not on every request.
RUN find /srv -type f \( -name '*.js' -o -name '*.css' -o -name '*.html' \) -exec gzip -9 -k {} +
COPY deploy/caddy/Caddyfile /etc/caddy/Caddyfile
