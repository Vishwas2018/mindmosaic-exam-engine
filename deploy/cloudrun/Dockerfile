# syntax=docker/dockerfile:1
# MindMosaic container image: Google Cloud Run DEV, and any other container host (Oracle Cloud, Coolify).
# Next.js standalone output, Node 24 (matches .nvmrc and package.json engines).
# Build context is the repository root:  docker build -f deploy/cloudrun/Dockerfile .
#
# Multi-architecture: every stage uses the multi-arch node:24-bookworm-slim image and runs `npm ci` / `next build`
# on the TARGET platform, so native packages (sharp, @next/swc, lightningcss) match the runtime CPU. Do not add
# `--platform=$BUILDPLATFORM` to the deps/build stages: the standalone output would then carry the build machine's
# native binaries. Build for Oracle Ampere (ARM64) and x86 hosts with:
#   docker buildx build --platform linux/amd64,linux/arm64 -f deploy/cloudrun/Dockerfile .

FROM node:24-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
# Optional build secret `extra_ca`: a PEM root to trust when a local network intercepts TLS (docker build --secret
# id=extra_ca,src=<pem>). Absent in CI and in the deploy workflow, so verification stays strict by default.
RUN --mount=type=secret,id=extra_ca,required=false     sh -c 'if [ -s /run/secrets/extra_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/extra_ca; fi; npm ci --no-audit --no-fund'

FROM node:24-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1 NEXT_OUTPUT=standalone
# NEXT_PUBLIC_* values are inlined into the client bundle at build time, so they must exist here, not only at runtime.
# Public values only: never declare a secret as a build arg (it would persist in image history).
ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_ANON_KEY
ARG NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY
ARG NEXT_PUBLIC_AUTH_OAUTH_PROVIDERS
# next.config.ts reads the deployment context while building (Permissions-Policy microphone rule).
ARG MM_DEPLOY_ENV=preview
ENV NEXT_PUBLIC_SUPABASE_URL=$NEXT_PUBLIC_SUPABASE_URL \
    NEXT_PUBLIC_SUPABASE_ANON_KEY=$NEXT_PUBLIC_SUPABASE_ANON_KEY \
    NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=$NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY \
    NEXT_PUBLIC_AUTH_OAUTH_PROVIDERS=$NEXT_PUBLIC_AUTH_OAUTH_PROVIDERS \
    MM_DEPLOY_ENV=$MM_DEPLOY_ENV
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM node:24-bookworm-slim AS run
WORKDIR /app
ARG GIT_SHA=unknown
# MM_HOSTED=1 is baked in so that ANY container started from this image counts as a hosted runtime. On a host that
# injects no platform marker (Oracle VM, Coolify, plain `docker run`) a forgotten MM_DEPLOY_ENV then resolves to
# "production" and every gate fails CLOSED, instead of the container behaving like a developer laptop.
# A DEV deployment declares MM_DEPLOY_ENV=preview explicitly at runtime.
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=8080 MM_GIT_SHA=$GIT_SHA MM_HOSTED=1
RUN groupadd --system --gid 1001 app && useradd --system --uid 1001 --gid app app
COPY --from=build --chown=app:app /app/.next/standalone ./
COPY --from=build --chown=app:app /app/.next/static ./.next/static
COPY --from=build --chown=app:app /app/public ./public
USER app
# Cloud Run injects PORT (8080 by default); Next's standalone server reads it. Other hosts map 8080 or set PORT.
EXPOSE 8080
# Used by Docker, Coolify and other container hosts (Cloud Run ignores it and probes on its own). /api/health is on
# the edge-gate allow-list and touches no database, so it reports process health only.
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "server.js"]
