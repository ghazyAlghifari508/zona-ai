FROM oven/bun:1.3.14@sha256:50317d83cd5a5ae1d8b35b3379c69f57ce1a0dbf4def91f0965653d767851834 AS dependencies
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

FROM dependencies AS build
COPY . .
ARG VITE_GA_MEASUREMENT_ID
RUN bun run build && bun build deploy/config.ts deploy/database.ts deploy/gateway.ts deploy/storage.ts src/lib/db/catalog-cli.ts --target=bun --entry-naming='[name].[ext]' --outdir=/out

FROM decolua/9router:0.6.3@sha256:7a64df2a3ab1bade7a2177c368b4c2d3e3f3f41f2896d207a7f89bde446210ea AS router
FROM node:22.23.0-bookworm-slim@sha256:dc73bdac873c82e6cbfa496e35dd6e27a20302ebba043d0d9646708df19a9996 AS node
FROM pgvector/pgvector:1.0.0-pg17-bookworm@sha256:35519c3e550002c96a1365dbca74da31f128f3fa26000fd69ed86f53c414b389 AS vector

FROM postgres:17.12-bookworm@sha256:c7a16500f728a9c09731e772f228ee7a29615585e8019772f05b620522f62d03 AS runtime-files
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates curl nginx-light=1.22.1-9+deb12u12 openssl sqlite3=3.40.1-2+deb12u2 tini=0.19.0-1+b3 util-linux \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --system zona && useradd --system router \
    && useradd --system ingress && useradd --system zonabackup \
    && useradd --system tunnel
RUN set -eux; \
    curl -fsSL "https://github.com/cloudflare/cloudflared/releases/download/2026.12.2/cloudflared-linux-amd64" -o /usr/local/bin/cloudflared; \
    echo "758796d8fdea3c095a6899865e50a7a80b99d12d63a6e0e881ac14dcb1da51c2  /usr/local/bin/cloudflared" | sha256sum -c -; \
    chmod 0755 /usr/local/bin/cloudflared
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=dependencies /usr/local/bin/bun /usr/local/bin/bun
COPY --from=vector /usr/lib/postgresql/17/lib/vector.so /usr/lib/postgresql/17/lib/
COPY --from=vector /usr/share/postgresql/17/extension/vector* /usr/share/postgresql/17/extension/
COPY --from=router /app /opt/9router
# Use Node's native SQLite driver with the Debian runtime.
RUN rm -rf /opt/9router/node_modules/better-sqlite3
COPY --from=build /app/.output /opt/zona/.output
COPY --from=build /out /opt/deployment
COPY src/lib/db/migrations/*.sql /opt/deployment/migrations/
COPY src/lib/db/migrations/meta/_journal.json /opt/deployment/migrations/meta/
COPY src/lib/db/model-catalog.bootstrap.json /opt/deployment/
COPY --chmod=755 deploy/*.sh /opt/deployment/
COPY deploy/*.conf /opt/deployment/
COPY deploy/drop-user.c /tmp/drop-user.c
RUN apt-get update && apt-get install -y --no-install-recommends gcc libc6-dev \
    && gcc -O2 -Wall -Wextra -o /opt/deployment/drop-user /tmp/drop-user.c \
    && rm /tmp/drop-user.c \
    && apt-get purge -y gcc libc6-dev \
    && apt-get autoremove -y \
    && rm -rf /var/lib/apt/lists/*

# The inherited PostgreSQL image metadata includes a port and a separate volume.
FROM scratch AS runtime
COPY --from=runtime-files / /
ARG IMAGE_SOURCE=https://github.com/ghazyAlghifari508/zona-ai
LABEL org.opencontainers.image.source=$IMAGE_SOURCE
ENV PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/usr/lib/postgresql/17/bin \
    LANG=C.UTF-8 NODE_ENV=production PGDATA=/data/postgres
WORKDIR /opt/zona
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=120s --retries=3 CMD ["/opt/deployment/health.sh"]
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["/opt/deployment/start.sh"]
