# MindMosaic DEV on Oracle Cloud Always Free + Coolify (preparation)

Status: **prepared, not deployed.** Nothing here has been provisioned. The owner is setting up the Oracle account.
This guide reuses the Cloud Run image and the platform-neutral gates; nothing in it is specific to Oracle except
the VM sizing.

## 1. Why it fits

| Need | Oracle Always Free | Notes |
|---|---|---|
| CPU/RAM for `next start` | Ampere A1: up to 4 OCPU / 24 GB (ARM64) | One 2 OCPU / 12 GB VM is plenty for DEV; keeps headroom for a native `next build` |
| Architecture | **ARM64** | The image builds natively on ARM64 (see §3). No x86-only dependency is used |
| Disk | 200 GB block volume total | Image ~140 MB compressed |
| Egress | 10 TB/month | DEV traffic is negligible |
| Cost | $0 if you stay inside Always Free shapes | Do not upgrade the tenancy to Pay-As-You-Go unless you accept possible charges |

Supabase DEV (`mfglzabnayacssgertat`), Stripe sandbox and the app code stay exactly as on Cloud Run/Vercel.

## 2. Security model on a host with no platform marker

The app decides "local laptop vs deployment" in `src/lib/security/deploy-env.ts`. Vercel and Cloud Run inject a
marker (`VERCEL`, `K_SERVICE`); a VM does not. Two safeguards cover that:

1. The image bakes in `MM_HOSTED=1` (`deploy/cloudrun/Dockerfile`). Any container from it is a hosted runtime,
   so a missing `MM_DEPLOY_ENV` resolves to **production** and every gate fails closed (no unapproved content, no
   DEV tooling, rate limiting on, Secure cookies).
2. DEV declares `MM_DEPLOY_ENV=preview` explicitly, and the edge gate (`MM_EDGE_GATE_REQUIRED=1` +
   `MM_EDGE_GATE_SECRET`) keeps the whole site behind the access-key page.

Client address for rate limiting: Coolify's Traefik **appends** the observed address to `x-forwarded-for`, like
Google's front end. The app trusts the hop written by the outermost proxy you control:

| Topology | `MM_TRUSTED_PROXY_HOPS` |
|---|---|
| Internet → Traefik → app | `1` (default) |
| Internet → Cloudflare (proxied) → Traefik → app | `2`, **and** restrict the VM's 80/443 ingress to Cloudflare's IP ranges, otherwise a client can reach Traefik directly and forge the outer hop |

Invalid values fall back to `1` (never trusts a client-supplied hop).

## 3. Build the image (ARM64 and AMD64)

Every build stage runs on the target platform, so native packages match the runtime CPU.

- **On the Oracle VM (recommended, native ARM64, no emulation):** Coolify builds from the Git repository using
  `deploy/cloudrun/Dockerfile` with the repository root as context.
- **Multi-arch from a workstation:**
  `docker buildx build --platform linux/amd64,linux/arm64 -f deploy/cloudrun/Dockerfile --build-arg NEXT_PUBLIC_SUPABASE_URL=... --build-arg NEXT_PUBLIC_SUPABASE_ANON_KEY=... .`
  ARM64 under QEMU is slow (tens of minutes) but works.

Build args are **public values only** (`NEXT_PUBLIC_*`, `MM_DEPLOY_ENV`). Never pass a secret as a build arg.

## 4. Coolify application settings

- Build pack: Dockerfile, path `deploy/cloudrun/Dockerfile`, port `8080`, branch `dev` only.
- Health check: the image's `HEALTHCHECK` (`/api/health`) is used; keep Coolify's own check on `/api/health`.
- Instances: 1. `MM_GUEST_GUARD=memory` is per-process; adding a second replica needs a shared store first.

Runtime environment (non-secret): copy the `env:` block of `deploy/cloudrun/service.yaml`, replacing
`MM_SITE_HOST` with the Coolify domain and adding `MM_TRUSTED_PROXY_HOPS` if needed.

Secrets (Coolify "secret" variables, never committed): `SUPABASE_SERVICE_ROLE_KEY`, `STRIPE_SECRET_KEY`
(sandbox), `STRIPE_WEBHOOK_SECRET` (a **new** sandbox endpoint for this host), `MM_EDGE_GATE_SECRET` (generate a
fresh one), `SCORING_DB_URL`, `EXAM_WRITE_DB_URL`, optional `NVIDIA_API_KEY`.

## 5. Owner steps after the VM exists

1. Supabase DEV → Auth → URL Configuration: **add** `https://<coolify-domain>/**` (keep existing URLs).
2. Stripe sandbox: add a webhook endpoint `https://<coolify-domain>/api/stripe/webhook` with the four events used
   by W1–W4; save its signing secret into Coolify only.
3. Provide `EXAM_WRITE_DB_URL` for DEV (it exists only as a Vercel Sensitive variable).
4. Then run the hosted suites against the new URL: `node scripts/hosted-acceptance/run-cloudrun.mjs <url> ...`
   (the Cloud Run launcher uses the platform-neutral gate login and works for any host with the edge gate).

## 6. Verification checklist once deployed

- `GET /api/health` → `environment: "preview"`, `hosted: true`, commit matches.
- Without the gate key: HTML → 401 gate page, API → 404 (S1–S15 in `docs/cloudrun/CLOUD-RUN-SECURITY-VALIDATION.md`).
- Forged `x-forwarded-for` does not change the rate-limit bucket (S13).
- Container runs as uid 1001; `docker history` shows no secret.
