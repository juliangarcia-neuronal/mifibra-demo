# syntax=docker/dockerfile:1.7

# ---- Build stage --------------------------------------------------------------
FROM node:24-alpine AS builder

WORKDIR /app

# Copy manifests + .npmrc (latter is optional; only needed if @neuronal-ai-org/* is added)
COPY package.json package-lock.json ./
COPY .npmrc* ./

# BuildKit secret mount: the GITHUB_TOKEN file only exists when Cloud Build mounts it.
# If absent (no .npmrc / public deps), the export simply yields an empty token and npm ci works.
RUN --mount=type=secret,id=github_token \
    GITHUB_TOKEN="$(cat /run/secrets/github_token 2>/dev/null || true)" npm ci

COPY . .
RUN npm run build

# ---- Runtime stage (Next.js standalone, distroless) -------------------------
FROM gcr.io/distroless/nodejs24-debian12

WORKDIR /app

ENV NODE_ENV=production
ENV HOSTNAME=0.0.0.0

COPY --from=builder /app/public ./public
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static

EXPOSE 8080

# distroless nodejs image already sets node as ENTRYPOINT
CMD ["server.js"]
