# ── Lore Auth Service Dockerfile ──
# Multi-stage build compiling a standalone Bun 1.5 AOT-trimmed executable in the builder
# stage and running it on a minimal Alpine image without node_modules/, src/, proto/, or
# the full Bun CLI runtime.

# ── Stage 1: Build standalone AOT-trimmed executable ──
FROM oven/bun:alpine AS builder
WORKDIR /app

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

COPY tsconfig.json ./
COPY src/ ./src/
COPY proto/ ./proto/
COPY scripts/ ./scripts/

RUN bun run ./scripts/compile.ts \
    && cp dist/linux-*/lore-auth /app/lore-auth \
    && chmod +x /app/lore-auth

# ── Stage 2: Minimal runtime ──
FROM alpine:3.25 AS runtime

# libstdc++/libgcc are required by Bun musl binaries; su-exec drops root privileges;
# ca-certificates supports outbound TLS trust.
RUN apk add --no-cache libstdc++ libgcc su-exec ca-certificates

# Run as a non-root user.
RUN addgroup --system --gid 1001 lore \
    && adduser --system --uid 1001 lore --home /app

WORKDIR /app

COPY --from=builder --chown=lore:lore /app/lore-auth /app/lore-auth
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh

# Create data directories and set ownership without touching /app/lore-auth
# (already owned by lore:lore and executable from the builder stage) to avoid
# copying the binary into a second image layer.
# keys/   Stores RSA key pairs (persisted to a volume).
# data/   Stores the SQLite database (persisted to a volume).
# certs/  Optional production TLS certificate and private key.
# The entrypoint will re-apply ownership at runtime to handle named volumes.
RUN mkdir -p /app/keys /app/data /app/certs \
    && chown lore:lore /app /app/keys /app/data /app/certs \
    && chmod +x /usr/local/bin/docker-entrypoint.sh

EXPOSE 8080 50051

ENTRYPOINT ["docker-entrypoint.sh"]

# Health check using the binary's built-in flag (no Bun CLI needed in runtime image).
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD ["/app/lore-auth", "--healthcheck"]

# Default environment variables (can be overridden by docker-compose or -e).
ENV PORT=8080 \
    GRPC_PORT=50051 \
    KEY_DIR=/app/keys \
    DB_PATH=/app/data/lore-auth.db \
    JWT_ISSUER=http://localhost:8080 \
    JWT_AUDIENCE=127.0.0.1 \
    PUBLIC_BASE_URL=http://localhost:8080 \
    LORE_ENVIRONMENT=local \
    TOKEN_TTL=864000 \
    REFRESH_TOKEN_TTL=604800 \
    AUTH_SESSION_TTL=300 \
    HEALTHCHECK_URL=http://localhost:8080/health_check \
    ADMIN_USERNAME=admin

# ADMIN_PASSWORD has no default; the container refuses to start until it is supplied at runtime.
CMD ["/app/lore-auth"]
