# syntax=docker/dockerfile:1
FROM node:22-bookworm-slim AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM dependencies AS builder
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1 TIMEWEB_STANDALONE=1
# Only public browser settings belong in this secret. Production credentials
# remain on the VPS; no build-time queries against the production DB.
RUN --mount=type=secret,id=public_env,target=/app/.env.production \
    npx next build

FROM node:22-bookworm-slim AS runtime
WORKDIR /app
ARG RELEASE_SHA
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
ENV RELEASE_SHA=${RELEASE_SHA}
LABEL org.opencontainers.image.revision=${RELEASE_SHA}
COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static
COPY --from=builder --chown=node:node /app/public ./public
COPY --from=builder --chown=node:node /app/scripts/pg.mjs /app/scripts/release-migrate.mjs /app/scripts/start.sh ./scripts/
COPY --from=builder --chown=node:node /app/src/lib/timewebCa.ts ./src/lib/timewebCa.ts
COPY --from=builder --chown=node:node /app/db/043_delivery_safety.sql /app/db/044_editorial.sql ./db/
USER node
EXPOSE 3000
CMD ["sh", "/app/scripts/start.sh"]
