ARG BASE_IMAGE=debian:trixie-slim
ARG BUN_VERSION=1.5.0
FROM oven/bun:${BUN_VERSION} AS glibc
FROM oven/bun:${BUN_VERSION}-alpine AS musl
FROM ${BASE_IMAGE}
ARG BUN_VERSION
RUN --network=none \
    --mount=from=glibc,source=/usr/local/bin/bun,target=/tmp/bun-glibc \
    --mount=from=musl,source=/usr/local/bin/bun,target=/tmp/bun-musl \
    if ls /lib/ld-musl-*.so.1 >/dev/null 2>&1; then cp /tmp/bun-musl /usr/local/bin/bun; else cp /tmp/bun-glibc /usr/local/bin/bun; fi && \
    test "$(bun --version)" = "$BUN_VERSION"
