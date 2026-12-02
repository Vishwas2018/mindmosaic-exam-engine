# Cloud Run DEV: measurements (local container, 2026-11-29)

**Not Google Cloud measurements.** No Google Cloud resource exists yet; nothing was deployed. These are from the production image run locally under Cloud Run's limits (`docker run --cpus=1 --memory=1g`, `K_SERVICE` set, `MM_DEPLOY_ENV=preview`, edge gate on, placeholder Supabase values). Real Cloud Run consumption must be read from the Cloud Run metrics and billing report after the first deploy and the first regression run (RUNBOOK sections 4 and 7). Latency to Supabase is **not** represented here, and it is the dominant unknown in COST-CONTROL.md.

| Item | Result |
|---|---|
| Docker build (Node 24, standalone), cold cache | succeeded, 3 m 45 s on this machine (npm ci about 1 minute through a TLS-intercepting antivirus; see note) |
| Image size | 626 MB uncompressed on disk (about 150 MB compressed in a registry: **estimate**). The 200 MB standalone tree carries `content/`, `docs/` and `e2e/` through the file-tracing includes; trimming is a follow-up. Two retained images are about 0.3 GB of the 0.5 GB Artifact Registry free tier. |
| Start to `/api/health` 200 | about 12 s from `docker run` including container creation; Next reports ready in under 1 s |
| Memory idle / under load | 120 MiB idle, 150 to 185 MiB under 8-way concurrent load (limit 1 GiB). **512 MiB would likely suffice**; 1 GiB leaves headroom for the question-bank cache. No OOM, no restarts. |
| CPU | saturates 1 vCPU at roughly 25 requests a second for server-rendered pages (about 40 ms CPU per `/` or `/sign-in`, about 20 ms for `/pricing`, about 11 ms for `/api/health`) |
| Latency, 8 concurrent, same host | `/api/health` p50 73 ms; `/pricing` p50 81 ms, p95 826 ms; `/` p50 219 ms, p95 1.1 s; `/sign-in` p50 227 ms, p95 1.1 s (p95 inflated by CPU saturation at concurrency 8; at DEV load it is the p50 that applies) |
| Errors | 800 of 800 requests 200; one log line matching "error" was the Invalid URL fixed below |

Gate behaviour observed in the container: no gate secret gives 404 on `/`; the `x-mm-edge-gate` header and the `x-vercel-protection-bypass` alias give 200; `?mm_gate=` answers 307 to the clean URL with an HttpOnly, Secure, SameSite cookie holding a hash; `/api/health` is open and reveals only status and commit; the webhook route is reachable without the gate (answers 503 here because no Stripe secret is configured, which is the fail-closed answer); HSTS, `X-Frame-Options: DENY`, Permissions-Policy and the nonce CSP (report-only) headers are present.

## Defects found by building and running the container, and fixed

1. `next.config.ts` imports `uat-assistant/flags.ts`, which gained an `@/` alias import; the config loader cannot resolve aliases, so **`npm run build` failed**. `typecheck` and unit tests did not catch it. Fixed with a relative import and a comment.
2. The first-visit gate grant answered 500: Next requires an absolute `Location` in proxy responses. Fixed; verified 307 with cookie.

## Capacity reading

One 1-vCPU instance sustains about 25 SSR page requests a second, enough for roughly 100 to 200 students sitting simultaneously at DEV usage (an exam page request every few seconds per student is the load, and autosave calls cost about 10 to 20 ms of CPU). Beyond that, raise `maxScale` and use Upstash for the guard store.

## Not measured

Real Cloud Run cold start and billed instance time; Supabase round-trip from Paris; behaviour behind Google's front end (client-IP headers for address rate limiting: Cloud Run sets `X-Forwarded-For`, and `rate-limit.ts` takes the first hop; confirm in the hosted run); Docker build in GitHub Actions; the full hosted regression, Stripe W1 to W4 and SMTP checks (all need the deployed service and owner-side steps).

Note: the local build used an optional BuildKit secret (`--secret id=extra_ca`) to trust the antivirus root that intercepts TLS on this machine. It is absent in CI, where verification is strict.
