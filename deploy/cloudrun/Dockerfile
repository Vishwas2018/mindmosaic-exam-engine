# syntax=docker/dockerfile:1
# MindMosaic DEV on Google Cloud Run. Next.js standalone output, Node 24 (matches .nvmrc and package.json engines).
# Build context is the repository root:  docker build -f deploy/cloudrun/Dockerfile .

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
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=8080 MM_GIT_SHA=$GIT_SHA
RUN groupadd --system --gid 1001 app && useradd --system --uid 1001 --gid app app
COPY --from=build --chown=app:app /app/.next/standalone ./
COPY --from=build --chown=app:app /app/.next/static ./.next/static
COPY --from=build --chown=app:app /app/public ./public
USER app
# Cloud Run injects PORT (8080 by default); Next's standalone server reads it.
EXPOSE 8080
CMD ["node", "server.js"]
