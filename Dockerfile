# syntax=docker/dockerfile:1.7
# multi-stage build: go + bun in the builder, a small bun runtime image.
# the render service renders pages from source, so the runtime keeps pages/
# and production node_modules; go ships as one static binary in dist/.
FROM golang:1.27 AS build
COPY --from=oven/bun:1.4 /usr/local/bin/bun /usr/local/bin/bun
WORKDIR /app

COPY package.json bun.lock* ./
RUN bun install

COPY go.mod go.sum* ./
RUN go mod download

COPY . .
ENV CGO_ENABLED=0
RUN bun run build

RUN mkdir /out \
 && cp -r package.json bun.lock tsconfig.json env.ts index.html public pages .borgo dist /out/ \
 && rm -rf /out/.borgo/cache \
 && for d in islands components lib locales middleware.ts i18n.ts fonts.ts fonts images images.ts; do [ -e "$d" ] && cp -r "$d" /out/; done; \
    cd /out && bun install --production

FROM oven/bun:1.4-slim
# what this image calls itself: the tag it was built from, given by the
# release workflow. Built by hand, it says dev
ARG VERSION=dev
ENV PIAZZA_VERSION=$VERSION
LABEL org.opencontainers.image.title="piazza"       org.opencontainers.image.description="Workspace chat you host yourself"       org.opencontainers.image.source="https://github.com/LuigiDavideMicca/piazza"       org.opencontainers.image.licenses="AGPL-3.0-only"
WORKDIR /app
ENV NODE_ENV=production
# bun's outbound fetch pool defaults to 256 requests, and the render
# service holds one for the life of every api call a loader makes.
# it must be set in the environment: bun reads it when the process starts
ENV BUN_CONFIG_MAX_HTTP_REQUESTS=16384
# the base image is rebuilt when its maker rebuilds it, and the system packages
# in it are as old as that day: what Debian has fixed since is taken here, so
# that the scan of the image (ci.yml) fails on what this file could have fixed
#
# pg_dump for Postgres 18, from the PostgreSQL project's own packages (Debian's
# are a version behind), for the nightly backup: the backup profile of
# docker-compose.yml runs this image, so that the dump goes from pg_dump into
# the app's backup-seal and is never written plain. The app itself never
# runs it. The signing key is checked against its sum before apt trusts it
ADD --chmod=644 --checksum=sha256:0144068502a1eddd2a0280ede10ef607d1ec592ce819940991203941564e8e76 https://www.postgresql.org/media/keys/ACCC4CF8.asc /etc/apt/keyrings/postgresql.asc
RUN . /etc/os-release \
 && echo "deb [signed-by=/etc/apt/keyrings/postgresql.asc] https://apt.postgresql.org/pub/repos/apt $VERSION_CODENAME-pgdg main" > /etc/apt/sources.list.d/pgdg.list \
 && apt-get update && apt-get -y upgrade \
 && apt-get install -y --no-install-recommends postgresql-client-18 \
 && rm -rf /var/lib/apt/lists/* && mkdir -p /data/uploads && chown -R bun:bun /data
ENV PATH=/usr/lib/postgresql/18/bin:$PATH
USER bun
COPY --from=build --chown=bun:bun /out /app
EXPOSE 3000
# borgo start supervises both processes: it renders, and the go binary it
# spawns answers the port exposed above
CMD ["bun", "run", "start"]
