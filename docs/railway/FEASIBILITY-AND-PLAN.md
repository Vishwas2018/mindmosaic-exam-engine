# Railway DEV deployment: feasibility report and plan

Status: **proposal, nothing deployed.** Branch `feat/railway-dev-parallel` (worktree `C:/tmp/wt-railway-dev`), cut from `origin/dev` `2104c0c7`. Not pushed, not merged. No Railway account, project, subscription or credential was touched. Vercel, production and the Supabase DEV database are unchanged.

Evidence labels: **[code]** read in this repo at `2104c0c7`; **[spike]** observed in the local standalone build in section 3; **[docs]** from Railway's public documentation or forum posts retrieved 2026-11-29 (figures can change; re-check before buying); **[est]** my estimate, with assumptions shown.

## 1. Verdict

**Feasible, low technical risk, one real hazard.** The app is a plain Next.js 16 server with no Vercel-only runtime features (no Edge runtime, no `@vercel/*` packages, no `vercel.json`, no crons, no KV/Blob/Edge Config). It runs as a normal Node container.

The hazard: **about 15 safety gates key off `VERCEL` / `VERCEL_ENV`.** On a host where those are unset, the app silently behaves as if it were a local developer machine. That is the opposite of fail-closed for a children's product. Section 2 lists what changes. The first deployment must set the Vercel-shaped variables (a shim, section 4), and a follow-up should replace them with a platform-neutral variable (decision D2).

Recommendation: proceed with a **parallel Railway DEV service (Hobby plan, one replica, Singapore or the region nearest the Supabase DEV project)**, gated behind decisions D1 to D5. Keep Vercel until the comparison in section 8 passes. Expected cost about **US$7 to 12 a month** for DEV [est], against Vercel Pro at $20 a seat.

## 2. Vercel-specific dependencies (full inventory) [code]

No dependency on Vercel packages, runtime or config files. Everything is environment-variable coupling:

| Variable | Where it changes behaviour | Effect if unset (plain Railway) | Severity |
|---|---|---|---|
| `VERCEL_ENV` | `server/exam-bank.ts:49` publication gate; `server/practice-session-token.ts:34` | Gate falls to `report`: **serves unapproved content to real users**. Practice-session token falls to an ephemeral key (tokens die on every restart). | **High** |
| `VERCEL` (`"1"`) | `lib/security/rate-limit.ts:27` | Address rate limiting off (`clientAddress` returns null). | **High** |
| `VERCEL` | `lib/security/guard-store.ts:136` | Redis guard no longer mandatory; guest answer endpoints run with per-instance memory counters. | Medium |
| `VERCEL` | `lib/supabase/server.ts:19`, `middleware.ts:31` | `Secure` cookie flag not forced. Partly covered: middleware also honours `x-forwarded-proto: https`; the Server Component client does not. | Medium |
| `VERCEL_ENV` | `proxy.ts:11,35`: admin and auth CSP enforcement, loopback Supabase allowance | Admin CSP stays report-only unless the host is loopback. | Medium |
| `VERCEL_ENV` / `VERCEL_TARGET_ENV` | `uat-assistant/flags.ts`, `uat-access.ts:369`, `app/layout.tsx:90`, `next.config.ts` (microphone policy) | UAT Assistant refused in a production build unless `MM_UAT_ASSISTANT_ENABLED=1`; tester cookie not `Secure`. | Medium |
| `VERCEL_ENV` | `singapore-maths-sample.ts`, `scholarship-sample-preview.ts`, `vihaan-scholarship-prep.ts`, `bar-model/preview-gate.ts`, `writing/preview-gate.ts` | "Off-Vercel" means local-isolated-Supabase only, so these DEV previews turn **off** against hosted DEV. Fails closed: safe, but features disappear. | Low |
| `VERCEL` / `VERCEL_ENV` | `admin/preview-mode.ts`, `parent-dashboard/preview-mode.ts`, `uat-access.ts:182` | Mock "preview modes" lose their hosted refusal. Still need loopback Host and an unconfigured Supabase, so not reachable on Railway. | Low |
| `VERCEL_PROJECT_PRODUCTION_URL` | `lib/site-url.ts` | Canonical, sitemap and og URLs point at the hard-coded `mindmosaic-exam-engine.vercel.app`. | Low |
| `x-vercel-protection-bypass`, `VERCEL_AUTOMATION_BYPASS_SECRET` | `e2e/hosted/*`, `scripts/hosted-acceptance/run.mjs`, `scripts/billing-readiness/*` | Vercel Deployment Protection only. Harmless header on Railway; see section 7. | Test-only |
| Vercel CLI/API (`vercel api`) | `run.mjs`, `configure-preview.mjs` | Test tooling only. New `run-railway.mjs` replaces it for Railway. | Test-only |
| Upstash REST names `KV_REST_API_URL/TOKEN` | `guard-store.ts` | Works anywhere; the Vercel Marketplace aliases are optional. | None |

Not present: `vercel.json`, `middleware.ts` Edge runtime, `@vercel/analytics`, `@vercel/og`, ISR/`revalidate` reliance, `next/font/google` (already self-hosted, #90), image loader config. `next/image` uses the default optimiser, which works self-hosted.

Fail-closed direction: every gate treats `VERCEL_ENV=production` as a hard refusal and unknown values as refusal. Setting `VERCEL_ENV=preview` on the Railway DEV service is therefore the **safe** way to emulate current DEV.

## 3. Standalone compatibility [code][spike]

- `next.config.ts` had no `output` setting. Added `output: "standalone"` **only when `NEXT_OUTPUT=standalone`**, so Vercel and CI builds are byte-for-byte unchanged.
- `outputFileTracingIncludes` already lists the private content the server reads at runtime with `process.cwd()` (`content/question-factory/published-manifests`, `publication-approvals`, scholarship drafts for `/admin/review`). Standalone honours it; the spike checks the files land in `.next/standalone`.
- Node 24 required (`.nvmrc`, `engines`). Image uses `node:24-bookworm-slim`.
- `NEXT_PUBLIC_*` are inlined at build time, and `next.config.ts` reads `VERCEL_ENV` at build (microphone policy). The Dockerfile declares them as build `ARG`s; Railway supplies same-named service variables.
- No filesystem writes at runtime found in the request path; the question bank is cached in process (an advantage on a long-lived container versus serverless cold starts).
- `proxy.ts` (the Next 16 middleware) runs on the Node runtime, so it works unchanged.

Spike result (local `NEXT_OUTPUT=standalone npm run build`, Node 24, then `node .next/standalone/server.js` with the section 4 shim variables, placeholder Supabase values, `MM_GUEST_GUARD=memory`; Docker Desktop was not running, so the Dockerfile itself is **untested**):

- Build passed (compile 23 s, typecheck 40 s). Standalone tree is 200 MB, because it carries `docs/`, `e2e/` and `content/` through the tracing includes; the image will be about 300 MB. Trimming is optional (section 13).
- Traced private content present: 596 published manifests, 131 publication approvals, 6 scholarship drafts. The publication gate can read what it needs.
- `/api/health` 200 in 87 ms, `/` 200, `/pricing` 200, `/_next/image` 200 (sharp works). HSTS, `X-Frame-Options: DENY`, `Permissions-Policy` and the CSP report-only header are present, identical to the static config.
- Not proven: Dockerfile build, behaviour behind Railway's edge, authenticated flows, Supabase round trips, memory under load. Those need Phase 2.

## 4. Environment variable mapping

Names only; values are never written to the repo. "Source" is where the owner or operator takes the value from. Mark each secret **sealed** in Railway so it is not shown in the UI.

| Variable | Railway value | Source | Secret |
|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | `https://mfglzabnayacssgertat.supabase.co` | existing Vercel DEV | no, but build-time |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | same as Vercel DEV | existing | public key, build-time |
| `SUPABASE_SERVICE_ROLE_KEY` | same as Vercel DEV | existing | **yes** |
| `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`, `STRIPE_SECRET_KEY` | Stripe **test** keys | existing | secret key **yes** |
| `STRIPE_WEBHOOK_SECRET` | **new**, from the new Railway webhook endpoint (section 6) | Stripe dashboard | **yes** |
| `STRIPE_PRICE_*`, `BILLING_ENFORCEMENT_ENABLED` | same as Vercel DEV | existing | no |
| `PRACTICE_SESSION_SECRET` | same value as Vercel DEV (tokens then validate across both) or a new one | existing | **yes** |
| `NVIDIA_API_KEY`, `QF_AI_PROVIDER=nvidia`, `QF_AI_NVIDIA_MODEL`, `MM_UAT_ASSISTANT_ENABLED=1` | as Vercel DEV | existing | key **yes** |
| `PRODUCTION_SUPABASE_PROJECT_REF` | `uermhsptduikehuyceiz` (the refusal guard; a value, not a credential) | existing | no |
| `VERCEL_ENV` | `preview` (**shim**, decision D2) | fixed | no |
| `VERCEL` | `1` (**shim**; runtime only, not build) | fixed | no |
| `VERCEL_PROJECT_PRODUCTION_URL` | the Railway domain, bare host | Railway | no |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | per decision D3, or omit and set `MM_GUEST_GUARD=memory` | Upstash | token **yes** |
| `MM_PUBLICATION_GATE` | `enforce` (explicit, so it never depends on the shim) | fixed | no |
| `NEXT_OUTPUT` | `standalone` (build) | fixed | no |
| `PORT`, `HOSTNAME` | `PORT` injected by Railway; Dockerfile sets `HOSTNAME=0.0.0.0` | Railway | no |
| Singapore/Scholarship/Vihaan/Writing preview flags | copy whichever are set on Vercel DEV | existing | no |

Do **not** copy: `EXAM_WRITE_DB_URL`, `SUPABASE_ACCESS_TOKEN`, any `PROD`/`production` value, `VERCEL_AUTOMATION_BYPASS_SECRET`, local-only CLI tokens.

Health check: `GET /api/health`, new, shallow (process up, commit SHA), no dependency calls, no secrets. Configured in `deploy/railway/railway.json` (`healthcheckPath`, 120 s timeout, restart on failure, max 5).

## 5. Railway pricing, limits, regions, spending controls [docs]

- **Pricing model:** usage-billed per second. RAM $10 per GB-month, CPU $20 per vCPU-month, egress $0.05 per GB, volumes $0.15 per GB-month. Hobby $5 a month including $5 of usage; Pro $20 a month including $20. You pay the larger of fee and usage. Rates are identical across plans; plans differ in limits and support.
- **Limits:** Hobby up to 48 vCPU / 48 GB per service and 6 replicas; Pro up to 24 vCPU / 24 GB per replica and 42 replicas. Far above DEV needs. (Sources disagree on exact numbers; re-check.)
- **Spending controls:** a workspace **hard limit** takes workloads offline when reached (minimum $10), plus email alerts at 75, 90 and 100 percent; settable in the dashboard or `railway usage limit set`. Unlike Vercel's silent fair-use block, this is a number we choose. Caveat from forum reports: billable overshoot is possible and storage keeps billing after workloads stop. Treat the limit as a brake, not a guarantee.
- **Regions:** US East (Virginia, `us-east4`), US West (California), EU West (Amsterdam), Southeast Asia (Singapore). **No Sydney.** The Vercel audit suspects the Supabase DEV project is in Asia-Pacific (unconfirmed). If it is Sydney, Singapore is the closest Railway region; if it is elsewhere, pick to match. Confirm the Supabase region before choosing (decision D5). Multi-region replicas exist but are not needed.
- **Networking:** public domain `*.up.railway.app` with automatic TLS. The edge replaces `X-Forwarded-For`, `X-Real-IP`, `X-Forwarded-Proto` and `X-Forwarded-Host` on every request (Railway staff statement, "can change at any time"). Reported limits: 15-minute maximum request duration; a community report of idle requests dying at 60 s with no response bytes.
- **Not available:** no built-in Deployment Protection / password wall (decision D4). No managed Upstash-style REST Redis.

## 6. Authentication, Stripe, NVIDIA, SMTP, protection

**Auth redirects [code].** Sign-up, resend, OAuth, and password reset build `redirectTo` from `window.location.origin` (`AuthProvider.tsx:290-484`). The Railway origin must therefore be added to **Supabase DEV Auth, URL Configuration, Redirect URLs** (additive; Site URL unchanged, so Vercel keeps working). That is a DEV dashboard change the owner (or ChatGPT, as with the migration) applies; I have not made it. Cookies are host-scoped, so Vercel and Railway sessions do not interfere.

**Same-origin check [code].** `checkOrigin` compares `Origin` host to `Host`. Railway preserves the public `Host`, so POST routes and Stripe `success_url`/`return_url` work. Verify in the hosted run.

**Stripe [code].** Webhook is signature-verified and idempotent, with no host assumptions. Create a **second test-mode endpoint** `https://<railway-domain>/api/stripe/webhook` and give Railway its own `whsec_`. Vercel's endpoint and secret stay as they are; Stripe delivers to both. Caveat: while both endpoints are live, every test event is processed twice. The apply RPC is idempotent by event id, so double delivery is safe, but W1 to W4 results should be run against one platform at a time. Never use live keys.

**NVIDIA [code].** Outbound HTTPS to `integrate.api.nvidia.com` only (pinned to `*.nvidia.com`), key server-side. Railway has no egress allowlist by default, so nothing to configure. Watch the reported 60 s no-bytes edge limit if a completion is slow; the improver should answer within that or stream.

**SMTP.** Supabase-side (custom SMTP in the DEV project), so host-independent. The password recovery and sign-up mail link back to the redirect URL above, which is the only Railway-specific dependency.

**Deployment protection.** Vercel DEV was behind SSO plus an automation bypass. Railway DEV would be **publicly reachable**, serving the real DEV Supabase and a (test-mode) Stripe. The publication gate and RLS still apply, but DEV is not meant to be open. Options in D4.

## 7. E2E automation adaptation (done on the branch)

- `playwright.hosted.config.ts`: with `HOSTED_PLATFORM=railway` the URL guard accepts only a Railway-generated domain containing "mindmosaic" and "dev"; the default Vercel Preview guard is unchanged.
- `scripts/hosted-acceptance/run-railway.mjs` (new): refuses non-Railway URLs and any Supabase other than `mfglzabnayacssgertat`, probes `/api/health`, records the deployed commit with the evidence, and sets `VERCEL_AUTOMATION_BYPASS_SECRET` to an inert marker (or `HOSTED_EDGE_SECRET` if D4 adopts a gate). The existing specs and fixtures then run **unmodified**: the extra `x-vercel-protection-bypass` header is ignored by the app, and the Vercel-SSO assertion (`Protected by Vercel Authentication`) simply never matches.
- Known gap: the `s2`/`s4` billing specs and `scripts/billing-readiness/configure-preview.mjs` call the Vercel API to set Preview env and register the webhook. For Railway the operator sets variables in the Railway dashboard and the webhook in Stripe by hand (runbook, section 9). Porting `configure-preview.mjs` is deferred until D1 is approved.
- Memory gate and one-worker rule from the DEV runbook apply unchanged.

## 8. Comparison criteria (Vercel DEV versus Railway DEV)

Same commit, same Supabase, same fixtures, same hours, one platform at a time.

| Axis | Measure | Pass rule for Railway |
|---|---|---|
| Correctness | Hosted regression (baseline from #171: 49 passed, 10 skipped, 0 failed), plus W1 to W4 once Stripe is wired | Same or better; zero new failures |
| Latency | TTFB p50/p95 for `/`, `/sign-in`, `/parent`, `/exam` start, autosave POST, submit POST, 100 samples each from one fixed client | p95 not worse than Vercel by more than 20 percent; autosave p95 under 500 ms |
| Cold/redeploy | Time from push to healthy; redeploy downtime (should be zero via healthcheck) | Under 5 min, no failed requests during redeploy |
| Throughput | `capacity:route-report` plus 20 concurrent synthetic sittings (autosave every 2 s) | No 5xx; CPU under 70 percent of the 1 vCPU used |
| Resource | Average and peak RAM/CPU from Railway metrics over 7 days | Fits the cost estimate |
| Cost | Actual bill versus estimate; hard-limit headroom | Under US$15 a month for DEV |
| Security parity | Response-header diff (HSTS, CSP, X-Frame, Permissions-Policy) between platforms; cookie flags; `checkOrigin`; rate limit trips at the configured count; publication gate `enforce`; `/api/practice/check` oracle probes (the #137 11/11 set) | Identical headers and 11/11 |
| Exposure | Unauthenticated reachability of DEV; secrets in logs and build output | No secret in logs; D4 control in place |
| Operability | Rollback time, log retention and search, alerting | Rollback under 5 min |

## 9. Reversible migration plan

Every step is additive. Vercel is never touched, so rollback is "stop using the Railway URL".

| Phase | Action | Who | Reversal |
|---|---|---|---|
| 0 | Approve D1 to D5; owner creates Railway account and sets the hard limit before anything runs | Owner | n/a |
| 1 | Merge-free review of this branch (PR to a throwaway base, or local diff); local standalone build and health proof (done, section 3) | Me | delete branch |
| 2 | Railway project `mindmosaic-dev`, one service from the Dockerfile via `railway up` (manual deploy, no GitHub link), variables from section 4 | Owner or me with a scoped token | delete service |
| 3 | Add the Railway URL to Supabase DEV redirect list; create Stripe test webhook endpoint; set `STRIPE_WEBHOOK_SECRET` | Owner | remove both entries |
| 4 | Smoke (`/api/health`, sign-in, sign-up mail link, guest exam, autosave), then `run-railway.mjs` full regression, one worker | Me | none needed |
| 5 | Run W1 to W4 on Railway only (Stripe endpoint for Vercel disabled during the run), then the section 8 benchmark week | Me | re-enable Vercel endpoint |
| 6 | Decision gate: GO, NO-GO or "Vercel Pro instead". Only on GO: D2 follow-up PR making gates platform-neutral, GitHub auto-deploy of `dev`, retire the Vercel DEV endpoint | Owner | keep both |

Production is out of scope: a production move would be a separate plan with its own approval, and the production Supabase project stays untouched.

## 10. Estimated costs (USD per month) [est]

Assumptions: one always-on replica; Next 16 server about 0.4 to 0.7 GB resident; average 0.05 to 0.15 vCPU with bursts; egress at about 100 MB per active student per month (the Vercel audit's usage model); build compute not separately metered (unverified).

| Scenario | RAM | CPU | Egress | Usage | Plan fee | Bill |
|---|---|---|---|---|---|---|
| DEV, testing only | 0.5 GB = $5 | 0.1 vCPU = $2 | under $1 | about $7 | Hobby $5 (covered) | **about $7 to 10** |
| 100 students | 0.7 GB = $7 | 0.2 vCPU = $4 | about $0.5 | about $12 | Hobby/Pro | $12 to 20 |
| 500 students | 1 GB = $10 | 0.5 vCPU = $10 | about $2.5 | about $23 | Pro $20 (covered) | **about $23** |
| 1,000 students | 2 GB = $20 | 1 vCPU = $20 | about $5 | about $45 | Pro | **about $45** |

Add: Upstash free tier $0 (D3), Supabase unchanged. For comparison the Vercel audit's Pro estimate is $20 flat up to about 1,000 students, so **at scale Vercel Pro is likely cheaper; Railway wins only on low-traffic DEV, predictable hard limits, and no fair-use block.** That is a reason to treat Railway as a DEV and fallback option, not a certain production replacement.

Note: Railway Hobby terms for commercial use were not verified; check before a paying-customer launch.

## 11. Decisions needing your approval

| # | Decision | My recommendation |
|---|---|---|
| D1 | Create a Railway account and Hobby subscription ($5 a month minimum), with hard limit $10 and alerts at 75/90/100 percent | Approve for DEV only. Nothing is bought until you say so. |
| D2 | How to satisfy the `VERCEL*` gates: (a) shim variables now (`VERCEL=1`, `VERCEL_ENV=preview`, no code change); (b) follow-up PR introducing a neutral `MM_DEPLOY_ENV` read by all 15 call sites, with the Vercel variables as a fallback | (a) now, (b) after the benchmark if GO. (b) touches security gates, so it needs its own review. |
| D3 | Guard store: (a) free Upstash account (REST, global counters, matches Vercel behaviour; previously an Upstash install was denied through the Vercel Marketplace, a direct Upstash account is separate); (b) `MM_GUEST_GUARD=memory` on a single replica (degraded: counters reset on redeploy); (c) Railway Redis plus an HTTP proxy (extra moving part) | (b) for the first week of DEV, (a) before any real family testing. |
| D4 | DEV exposure: (a) public URL, relying on publication gate and RLS; (b) an `MM_EDGE_GATE_SECRET` header check in `proxy.ts` (small code change, E2E sends the header); (c) Cloudflare Access or similar in front of a custom domain | (b). Cheap, testable, no new vendor. Not implemented until approved. |
| D5 | Region: confirm the Supabase DEV region first; default Singapore if it is in Asia-Pacific | Owner to confirm the region from the Supabase dashboard. |
| D6 | Add the Railway URL to Supabase DEV redirect URLs and create a second Stripe test webhook endpoint | Approve; both are additive and reversible. |
| D7 | Deploy method: manual `railway up` (recommended first) or GitHub integration auto-deploying `dev` | Manual until the gate in phase 6. |
| D8 | Whether this branch may be pushed so Railway can build from GitHub | Not needed for `railway up`; I will not push without your word. |

## 12. What is on the branch

`deploy/railway/Dockerfile`, `deploy/railway/railway.json`, `.dockerignore`, `src/app/api/health/route.ts`, a three-line env-gated `output` in `next.config.ts`, `playwright.hosted.config.ts` (platform-aware URL guard), `scripts/hosted-acceptance/run-railway.mjs`, this document. Nothing changes runtime behaviour on Vercel: `NEXT_OUTPUT` is unset there, and the health route is additive.

Sources: [Railway pricing plans](https://docs.railway.com/reference/pricing/plans), [Railway usage limits](https://docs.railway.com/reference/usage-limits), [cost control](https://docs.railway.com/pricing/cost-control), [public networking specs](https://docs.railway.com/networking/public-networking/specs-and-limits), [regions](https://docs.railway.com/deployments/regions), [multi-region replicas](https://railway.com/changelog/2024-12-06-multi-region-replicas), [client IP header trust thread](https://station.railway.com/questions/which-client-address-headers-does-the-ra-fb9e36d7).

## 13. Open items and risks to watch

1. Dockerfile untested until Docker Desktop runs or Railway builds it. First failure is most likely a missing build `ARG`.
2. Railway's client-IP header behaviour is a forum statement, not a contract. `rate-limit.ts` takes the first `x-forwarded-for` hop; if Railway changes that, the per-address limit weakens (per-browser limit still applies). Prefer `x-real-ip` in the D2 follow-up.
3. `VERCEL=1` at **build** time may change Next's own behaviour; the Dockerfile therefore passes only `VERCEL_ENV` at build and leaves `VERCEL` runtime-only.
4. Standalone bloat: add `outputFileTracingExcludes` for `e2e/**` and unrelated `docs/**` once D1 is approved.
5. Billing automation (`configure-preview.mjs`) is not ported.
6. Both webhook endpoints live at once double-process Stripe test events (idempotent, but confusing in evidence).
