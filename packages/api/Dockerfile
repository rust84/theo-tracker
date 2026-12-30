# syntax=docker/dockerfile:1
# API: pnpm workspace builder compiles packages/api to dist/ (esbuild bundle of
# src/index.ts with pg external, tsc --noEmit typecheck, migrations copied).
# The bundle is used because plain tsc emit is not runnable by Node ESM here:
# sources use extensionless relative imports and @theo/shared exports .ts source.
# Runtime runs node dist/index.js with production dependencies only (no tsx).
# Build from the repo root: docker build -f packages/api/Dockerfile -t theo-api .
FROM node:22-alpine AS builder

WORKDIR /workspace

# Install the whole workspace so the frozen lockfile stays consistent.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/api/package.json packages/api/
COPY packages/app/package.json packages/app/
COPY packages/shared/package.json packages/shared/
RUN corepack enable && corepack prepare pnpm@12.4.2 --activate && pnpm install --frozen-lockfile

COPY packages/ packages/
RUN pnpm -C packages/api build

FROM node:22-alpine

WORKDIR /app

# Production dependencies only; pg is external to the bundle, the rest is bundled.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/api/package.json packages/api/
COPY packages/app/package.json packages/app/
COPY packages/shared/package.json packages/shared/
RUN corepack enable && corepack prepare pnpm@12.4.2 --activate && pnpm install --prod --frozen-lockfile

COPY --from=builder /workspace/packages/api/dist ./packages/api/dist

ENV NODE_ENV=production
USER node
WORKDIR /app/packages/api
EXPOSE 8787
CMD ["node", "dist/index.js"]
