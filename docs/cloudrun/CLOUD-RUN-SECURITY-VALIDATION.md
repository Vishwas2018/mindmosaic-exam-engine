# Cloud Run DEV: security validation

Service `mindmosaic-dev`, project `mindmosaic-dev` (486260230021), region `europe-west9`, revision `mindmosaic-dev-00001-wcn`, image `web:bab4b7fc…` (gate code identical in `f783b6a0`; the later commit only changes `deployEnv` casing and test fixtures). Evidence was captured on 2026-11-29 from a workstation, with probes sent over the public internet unless marked *IAM-private*.

## 1. Model

Cloud Run ingress is `all`, and `allUsers` has `run.invoker`. This is needed because Stripe webhooks and Supabase email links cannot send Google credentials. Access is enforced by the app's **edge gate** (`src/lib/security/edge-gate.ts`), which runs first in `src/proxy.ts`. Public invocation was granted only after the gate passed the IAM-private probes in section 3.

| Proof accepted | Where | Notes |
|---|---|---|
| `x-mm-edge-gate: <key>` header (alias `x-vercel-protection-bypass`) | automation | constant-time SHA-256 compare |
| `mm_edge_gate` cookie | browsers | `HttpOnly; Secure; SameSite=Lax`. The value is `<expiry>.<HMAC(key, expiry)>`, valid for 12 h and checked server-side. It never contains the key. Rotating the key revokes every cookie. |
| Gate page form → `POST /__edge-gate` | testers | the key goes in the **request body only**. The `?mm_gate=` URL grant was **removed** because the secret would have appeared in Cloud Run request logs, browser history and the Referer header. `next` accepts same-origin paths only. |

Allow-listed without the gate: `/api/health` (returns only status, short commit, environment and hosted flag), `/api/stripe/webhook` (Stripe signature check), `/auth/callback` and `/auth/confirm` (do nothing without a single-use Supabase token). Matches are exact.

`MM_EDGE_GATE_REQUIRED=1`: if the key is missing or shorter than 24 characters, every path except `/api/health` returns 503 (fails closed).

## 2. Platform-neutral gates (`src/lib/security/deploy-env.ts`)

These gates no longer read `VERCEL*` directly: publication gate, practice-token key, guest guard store, address rate limit, Secure cookies, auth/admin CSP, UAT Assistant, and the Singapore, Scholarship, Vihaan, Writing and Bar-model previews. Resolution rules:

- **Any** `production` value (`MM_DEPLOY_ENV`, `VERCEL_ENV`, `VERCEL_TARGET_ENV`, in any letter case) means production.
- An unknown `MM_DEPLOY_ENV` means production.
- A hosted runtime that declares nothing (Cloud Run sets `K_SERVICE`) means production.
- **Fixed in this pass:** an unrecognised `VERCEL_ENV` casing such as `"Preview"` used to be case-folded into a trusted `preview`, which failed open. It now stays unknown, and every caller refuses it. Regression test: `singapore-maths-sample-flag.test.ts`.

Cloud Run DEV declares `MM_DEPLOY_ENV=preview` and `/api/health` reports `"environment":"preview","hosted":true`.

## 3. Results

| # | Check | Result |
|---|---|---|
| S1 | Service is IAM-private before the grant (*anonymous* `/api/health`) | 403 ✅ |
| S2 | Gate closed, with a valid Google identity but no key (*IAM-private*): `/ /parent /admin /api/exam/session /api/parent/children /api/uat/session /sign-in` | 404 (API) / 401 gate page (HTML) ✅ |
| S3 | Same paths and more, over the public internet: `/student /teacher /admin/review /pricing /staff/sign-in /api/exam/guest-session /api/stripe/checkout /api/admin/review /robots.txt /sitemap.xml /manifest.webmanifest /dev/routes` | 404 / 401 on every path ✅ |
| S4 | Header key, alias header | 200 ✅; wrong key 404 ✅; forged `x-vercel-protection-bypass` 404 ✅ |
| S5 | `?mm_gate=<key>` | 404 (no URL grant) ✅ |
| S6 | Form login: wrong key | 401 ✅; correct key returns 303 and sets one HttpOnly cookie ✅; the cookie then opens `/` (200) and `/parent` (307 to sign-in) ✅ |
| S7 | Forged cookie `9999999999.<64 hex>` | 404 ✅ |
| S8 | Open redirect `next=//evil.test/x` | redirected to `/` on own origin ✅ |
| S9 | Traversal `/api/health/../parent`, `/api/stripe/webhook/../../parent`, `/auth/callback/../../admin`, `%2e%2e` variants | Google front end canonicalises with a 302 to the clean path, which is then gated ✅ |
| S10 | Encoded slash `/api/health%2f..%2fparent`, `/_next/static/..%2f..%2fparent` | 404 / 401 ✅ |
| S11 | Host / `X-Forwarded-Host` spoof | 404 ✅ |
| S12 | Webhook unsigned | `{"error":"missing_signature"}` ✅; bad signature returns `invalid_signature` ✅ |
| S13 | **Rate limit vs forged proxy headers**: two runs of cookieless guest-session starts (a 126-request parallel burst whose per-request output was partly lost, then 130 sequential), each request with a different `x-forwarded-for` first hop and `x-real-ip` | the sequential run got 10 × 400 and then 120 × 429. That is consistent with the burst having used most of the 120-per-address window, so the limiter keyed on the real client, not the forged headers ✅ |
| S14 | Image hygiene | non-root uid 1001 ✅; no `.env`/PEM files ✅; 0 secret-shaped strings (`sk_*`, `whsec_*`, `sb_secret_*`) in `/app` ✅; the only JWT present is the public `anon` key ✅; image history clean ✅ |
| S15 | Health response | no URL, project ref, secret or config ✅ |

S13 required a fix in this pass. Google's front end **appends** the address it observed to `x-forwarded-for`, so the first hop can be set by the client. On Cloud Run, `clientAddress()` now trusts only the last hop and ignores `x-real-ip`. Vercel, which overwrites the header, keeps first-hop behaviour. Regression test: `deploy-env.test.ts`.

**Not yet executed on hosted DEV**, because the spend cap paused the service (see `CLOUD-RUN-COST-REPORT.md`): RLS and role-isolation E2E (`d-security-isolation`, `n-negative-auth`, `auth-audit/03`), Admin Review/UAT entitlement and revocation, and Stripe W1–W4. They are already wired for Cloud Run: `HOSTED_PLATFORM=cloudrun`, and the gate login is in `e2e/hosted/fixtures.ts`.

## 4. Least privilege and identity

- `mm-dev-runtime`: `secretAccessor` on each `mm-dev-*` secret individually. Nothing else.
- `mm-dev-deployer`: `artifactregistry.writer` on one repository, `run.developer`, and `serviceAccountUser` on the runtime account only. It cannot change IAM. It has no keys.
- GitHub OIDC provider condition: `repository=='Vishwas2018/mindmosaic-exam-engine' && ref=='refs/heads/dev' && environment=='gcp-dev'`. The GitHub environment `gcp-dev` allows only branch `dev`.
- The project still has Google's default compute service account with `roles/editor` (a GCP default). MindMosaic does not use it. Removing that grant is an optional owner hardening step.

## 5. Residual risks

1. The edge gate is application code. The matcher skips `/_next/static`, `/_next/image` and image/icon files, so those public assets are reachable.
2. `MM_GUEST_GUARD=memory` resets counters on cold start. This is acceptable only while `maxScale=1` and the gate is on.
3. Both the Vercel and the Cloud Run Stripe endpoints receive sandbox events. Processing is idempotent by event id, but run W1–W4 against one platform at a time.
4. The `*.run.app` hostname is guessable. Without the key it serves nothing beyond the allow-list.
