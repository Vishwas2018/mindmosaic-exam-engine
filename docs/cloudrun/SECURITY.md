# Cloud Run DEV: security model

## Why the service is public and what closes it

Stripe cannot send Google credentials, and a Supabase email link is opened by a person on any device. So Cloud Run **ingress is open and `allUsers` may invoke**; Google IAM is not the access control. The app is.

| Control | Where | Behaviour |
|---|---|---|
| Edge gate | `src/lib/security/edge-gate.ts`, wired first in `src/proxy.ts` | Every request needs the gate secret: header `x-mm-edge-gate` (or the `x-vercel-protection-bypass` alias the hosted suites already send), or the `mm_edge_gate` cookie (`<expiry>.<HMAC>`, HttpOnly, Secure, SameSite=Lax, 12 h, verified server-side) obtained by POSTing the key to `/__edge-gate` from the gate page. The secret is **never** accepted from a URL. Failure: a browser navigation gets the 401 gate page, and anything else gets **404**. Validation evidence: [CLOUD-RUN-SECURITY-VALIDATION.md](./CLOUD-RUN-SECURITY-VALIDATION.md). |
| Allow-list (no gate) | same | `/api/health`, `/api/stripe/webhook`, `/auth/callback`, `/auth/confirm`. Webhook: HMAC signature over the raw body, idempotent by event id. Auth routes: do nothing without a single-use Supabase token. Exact matches only. |
| Fail closed | `MM_EDGE_GATE_REQUIRED=1` | Missing or under-24-character secret makes everything except `/api/health` answer 503. |
| Constant-time compare | `timingSafeEqual` over SHA-256 digests | no length or prefix leak |
| Stripe test mode only | `configure-cloudrun.mjs` and the runner refuse live keys and any account other than the sandbox | |

Residual exposure, stated plainly: the four allow-listed routes and `/_next/static` assets are reachable by anyone, and the platform's own `*.run.app` hostname is guessable. Neither serves data without a signature, token or the gate secret. If you want a tighter wall, put Identity-Aware Proxy or Cloudflare Access in front of a custom domain and allow-list only `/api/stripe/webhook` and `/auth/*`: not done, because it adds a load balancer (not free).

## Gates that no longer depend on Vercel (`src/lib/security/deploy-env.ts`)

| Gate | Before (Vercel-only) | Now |
|---|---|---|
| Publication gate (`server/exam-bank.ts`) | `enforce` only if `VERCEL_ENV` preview or production | `enforce` for any deployed build, and for **any hosted runtime that declares nothing** |
| Practice-token signing key | required only on Vercel | required on any hosted runtime; no secret means no key, so tokens are refused rather than signed with an ephemeral key |
| Address rate limiting, guest guard store | `VERCEL=1` | any hosted runtime (`MM_HOSTED=1`, `VERCEL=1` or `K_SERVICE`) |
| Secure cookie flag (Supabase server and middleware clients, UAT tester cookie) | `VERCEL=1` / `VERCEL_ENV` | any hosted runtime or declared deploy env |
| Admin and auth CSP enforcement (`proxy.ts`) | `VERCEL_ENV=preview` | `MM_DEPLOY_ENV=preview` or `VERCEL_ENV=preview` |
| UAT assistant, Singapore, Scholarship, Vihaan, Bar-model and Writing previews | `VERCEL_ENV` | resolved deploy env; **production or unknown means refused** |
| Mock admin/parent preview modes | refused on Vercel | refused on any hosted runtime |

Vercel behaviour is unchanged: it always sets `VERCEL_ENV`, which is honoured exactly as before. Covered by `src/tests/unit/deploy-env.test.ts` (undeclared Cloud Run closes every gate; neutral variable cannot downgrade production) and `edge-gate.test.ts`.

## Least privilege

- **Runtime account** `mm-dev-runtime`: `secretAccessor` on the six secrets individually. Nothing else.
- **Deployer account** `mm-dev-deployer`: `artifactregistry.writer` on one repo, `run.developer` (create/update services; **cannot change IAM**), `serviceAccountUser` on the runtime account only. Reached only via GitHub OIDC, restricted to this repository; no key exists.
- No service-account keys, no secrets in build args, in the image, in the workflow or in logs. Public `NEXT_PUBLIC_*` values only are build args.
- Image: Node 24 slim, non-root uid 1001, no shell tooling added.

## Known gaps

1. The edge gate is app code: a bug in `proxy.ts` matching (it skips `/_next/static`, `/_next/image`, and image/icon files) would expose only those assets.
2. `MM_GUEST_GUARD=memory` resets counters on every cold start. Acceptable for a gated DEV; not for open traffic.
3. Both Vercel and Cloud Run Stripe endpoints receiving events double-process them. Idempotent by event id, but run W1 to W4 against one platform at a time.
