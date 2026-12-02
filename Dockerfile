# One image for both back-end services. Pick with the SERVICE env var (default: server).
#   docker build -t mamalik .
#   docker run -e SERVICE=worker --env-file .env mamalik
# TypeScript runs through tsx (the workspace packages export .ts), so there is no compile step.
FROM node:22-slim AS deps
RUN corepack enable && corepack prepare pnpm@10.12.1 --activate
WORKDIR /app
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY packages/shared/package.json packages/shared/
COPY apps/server/package.json apps/server/
COPY apps/worker/package.json apps/worker/
RUN pnpm install --frozen-lockfile --filter @mamalik/server... --filter @mamalik/worker...

FROM node:22-slim
RUN corepack enable && corepack prepare pnpm@10.12.1 --activate
WORKDIR /app
ENV NODE_ENV=production
COPY --from=deps /app/ ./
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/server apps/server
COPY apps/worker apps/worker
ARG SERVICE=server
ENV SERVICE=${SERVICE}
ENV PORT=3000
EXPOSE 3000
CMD ["sh", "-c", "exec pnpm --filter @mamalik/$SERVICE start"]
