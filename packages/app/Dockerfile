# syntax=docker/dockerfile:1
# Web PWA: vite build in a pnpm workspace builder stage, served by nginx.
# Build from the repo root: docker build -f packages/app/Dockerfile -t theo-web .
FROM node:22-alpine AS builder

WORKDIR /workspace

# Install the whole workspace so the frozen lockfile stays consistent.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/api/package.json packages/api/
COPY packages/app/package.json packages/app/
COPY packages/shared/package.json packages/shared/
RUN corepack enable && corepack prepare pnpm@12.4.2 --activate && pnpm install --frozen-lockfile

COPY packages/ packages/
RUN pnpm -C packages/app build

FROM nginx:alpine
COPY packages/app/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /workspace/packages/app/dist /usr/share/nginx/html
EXPOSE 80
