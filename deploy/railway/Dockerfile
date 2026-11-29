# syntax=docker/dockerfile:1
# MindMosaic DEV on Railway. Next.js standalone output, Node 24 (matches .nvmrc and package.json engines).
# Build context is the repository root:  docker build -f deploy/railway/Dockerfile .

FROM node:24-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM node:24-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1 NEXT_OUTPUT=standalone
# NEXT_PUBLIC_* values are inlined into the client bundle at build time, so they must exist here, not only at runtime.
# Railway passes service variables with matching names as build args. Public values only: never declare a secret here.
ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_ANON_KEY
ARG NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY
ARG NEXT_PUBLIC_AUTH_OAUTH_PROVIDERS
# next.config.ts reads the deployment context while building (Permissions-Policy microphone rule).
ARG VERCEL_ENV
ENV NEXT_PUBLIC_SUPABASE_URL=$NEXT_PUBLIC_SUPABASE_URL \
    NEXT_PUBLIC_SUPABASE_ANON_KEY=$NEXT_PUBLIC_SUPABASE_ANON_KEY \
    NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=$NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY \
    NEXT_PUBLIC_AUTH_OAUTH_PROVIDERS=$NEXT_PUBLIC_AUTH_OAUTH_PROVIDERS \
    VERCEL_ENV=$VERCEL_ENV
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM node:24-bookworm-slim AS run
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0
RUN groupadd --system --gid 1001 app && useradd --system --uid 1001 --gid app app
COPY --from=build --chown=app:app /app/.next/standalone ./
COPY --from=build --chown=app:app /app/.next/static ./.next/static
COPY --from=build --chown=app:app /app/public ./public
USER app
# Railway injects PORT; Next's standalone server reads it.
EXPOSE 3000
CMD ["node", "server.js"]
