FROM node:22-alpine AS build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN pnpm build

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
RUN addgroup -S watchtower && adduser -S watchtower -G watchtower
COPY --from=build --chown=watchtower:watchtower /app/.next/standalone ./.next/standalone
COPY --from=build --chown=watchtower:watchtower /app/.next/static ./.next/standalone/.next/static
COPY --from=build --chown=watchtower:watchtower /app/scripts/start-production.mjs ./scripts/start-production.mjs
COPY --from=build --chown=watchtower:watchtower /app/scripts/migrate.mjs ./.next/standalone/scripts/migrate.mjs
COPY --from=build --chown=watchtower:watchtower /app/db/migrations ./.next/standalone/db/migrations
USER watchtower
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "scripts/start-production.mjs"]
