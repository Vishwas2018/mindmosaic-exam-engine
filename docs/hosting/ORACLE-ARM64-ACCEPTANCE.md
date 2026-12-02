# Oracle ARM64 DEV deployment: acceptance checklist

Use with `ORACLE-COOLIFY-DEV.md` (how to deploy). This file is what must be **proven** before the Oracle DEV host is
accepted for the hosted family beta. Every row needs evidence (command output, screenshot path or test report).
Never paste a secret, access key or cookie into the evidence.

Result codes: **P** pass, **F** fail (raise a defect), **N/A** with a reason.

## A. Cost and account safety (before anything is built)

| # | Check | How | Expected | Result / evidence |
|---|---|---|---|---|
| A1 | Tenancy is Always Free | OCI console → Billing → Subscription | "Free Tier", **not** upgraded to Pay-As-You-Go | |
| A2 | VM shape is Always Free | Instance details | `VM.Standard.A1.Flex`, ≤ 4 OCPU / 24 GB total across all A1 VMs | |
| A3 | Block storage within free 200 GB | Block volumes list | Boot + data ≤ 200 GB | |
| A4 | No paid add-ons | Load balancer, NAT gateway, extra public IPs | None created (use the VM's own public IP) | |
| A5 | Cost report | Billing → Cost analysis, after 48 h | $0.00 | |

## B. Host and architecture

| # | Check | How | Expected | Result / evidence |
|---|---|---|---|---|
| B1 | CPU architecture | `uname -m` on the VM | `aarch64` | |
| B2 | Image architecture | `docker image inspect <image> --format '{{.Architecture}}'` | `arm64` | |
| B3 | Native modules | `docker run --rm --entrypoint node <image> -e "require('sharp');console.log(process.arch)"` | `arm64`, no error | |
| B4 | Built from `dev` | `GET /api/health` → `commit` | Matches `git rev-parse origin/dev` | |
| B5 | Non-root | `docker exec <c> id -u` | `1001` | |
| B6 | No secret in layers | `docker history --no-trunc <image>` and `docker inspect <image>` env | Only public `NEXT_PUBLIC_*`, `MM_HOSTED=1`, `MM_GIT_SHA`; no keys | |
| B7 | Health check | `docker inspect <c> --format '{{.State.Health.Status}}'` | `healthy` | |
| B8 | Memory headroom | `docker stats --no-stream` after 15 min of use | App < 600 MB; VM free RAM > 2 GB | |
| B9 | Restart policy | Stop the container process; observe | Coolify restarts it; `/api/health` back within 60 s | |

## C. Fail-closed configuration

| # | Check | How | Expected | Result / evidence |
|---|---|---|---|---|
| C1 | Environment | `GET /api/health` | `"environment":"preview","hosted":true` | |
| C2 | Missing `MM_DEPLOY_ENV` fails closed | Temporarily start a second container **locally** (not on the host) from the image with no `MM_DEPLOY_ENV`, then `GET /api/health` | `"environment":"production"`; DEV tooling routes 404 | |
| C3 | Supabase target | Health/diagnostic output, or the anon URL in page source | DEV `mfglzabnayacssgertat` only. **Never** `uermhsptduikehuyceiz` | |
| C4 | Stripe mode | Billing page → Checkout | Stripe shows **TEST MODE / sandbox** | |
| C5 | Global MFA | Admin → Security settings | `require_admin_mfa` = off (unchanged) | |

## D. Edge gate, proxy and transport security (Cloud Run S1–S15 equivalents)

Run `docs/cloudrun/CLOUD-RUN-SECURITY-VALIDATION.md` S1–S15 against the Oracle URL. Minimum set:

| # | Check | How | Expected | Result / evidence |
|---|---|---|---|---|
| D1 | Gate on HTML | Fresh private window → `/parent` | "Restricted test environment" page, HTTP 401 | |
| D2 | Gate on API | `curl -i https://<host>/api/parent/children` | 404, no JSON body leak | |
| D3 | Wrong key | Enter a wrong key 3× | Refused; no hint; rate limited after repeated tries | |
| D4 | Right key | Enter the key | Redirected back; cookie `HttpOnly; Secure; SameSite=Lax` | |
| D5 | TLS | `curl -vI https://<host>` | Valid certificate (Let's Encrypt via Coolify), HTTP→HTTPS redirect, HSTS header | |
| D6 | Proxy hops | Two requests with different forged `X-Forwarded-For` first hops | Same rate-limit bucket (S13): forged hop ignored. `MM_TRUSTED_PROXY_HOPS` = 1 (Traefik only) or 2 (Cloudflare → Traefik **with** ingress restricted to Cloudflare ranges) | |
| D7 | Direct port | `curl http://<vm-ip>:8080/` from outside | Connection refused (only 80/443 open) | |
| D8 | Security headers | `curl -sI https://<host>/` | CSP, `X-Frame-Options`/`frame-ancestors`, `Referrer-Policy`, `X-Content-Type-Options` present; no `x-powered-by` | |
| D9 | Unapproved content | Admin-only and draft question routes as a parent/student | Not served | |
| D10 | Not indexable | `curl -i https://<host>/` with no gate cookie | 401 gate page for every HTML route, so crawlers see no app content | |

## E. Integrations

| # | Check | How | Expected | Result / evidence |
|---|---|---|---|---|
| E1 | Supabase redirect | Owner added `https://<host>/**` in Supabase DEV → Auth → URL configuration | Sign-up and recovery links land on the Oracle host | |
| E2 | Real email | Sign-up + `/auth/forgot` with a readable inbox (A0 spec) | Both emails arrive; links work | |
| E3 | Stripe webhook endpoint | Stripe sandbox → Webhooks → endpoint `https://<host>/api/stripe/webhook`, the six handled events | Endpoint shows recent 2xx deliveries | |
| E4 | W1–W4 | `npm run test:e2e:hosted` billing S1–S4 against the host | W1 400s, W2 200 + duplicate, W3/W4 subscription state updates | |
| E5 | Exam write path | Student starts, refreshes mid-paper, submits | Answers kept, result recorded (needs DEV `EXAM_WRITE_DB_URL`) | |
| E6 | UAT Assistant AI | Improve a defect note | Live NVIDIA rewrite if `NVIDIA_API_KEY` + `QF_AI_NVIDIA_MODEL` are set; otherwise labelled deterministic fallback | |

## F. Hosted automated suites (one worker, outside manual-testing hours)

| # | Suite | Expected | Result / evidence |
|---|---|---|---|
| F1 | Hosted smoke d/n/h | All pass | |
| F2 | Hosted a, b-c, g, v | All pass | |
| F3 | Multi-role + UAT | All pass | |
| F4 | Admin review (Revise/Reject only, **never Approve**) | All pass; 0 approve rows written | |
| F5 | Billing S1–S4 | All pass | |

## G. Performance and stability

| # | Check | How | Expected | Result / evidence |
|---|---|---|---|---|
| G1 | First response after idle | Leave idle 1 h → time `GET /` | < 3 s (no cold start on a VM) | |
| G2 | Typical page | Parent overview, Exam runner | < 1.5 s server time on repeat visit | |
| G3 | 30-minute soak | Manual testing session | No container restart; memory stable | |

## Acceptance

Accept the Oracle host for the hosted family beta only when **A, B, C and D are all P**, E1–E5 are P, and F is
green. E6 may stay on the fallback. Record the verdict, the commit and the date in the release notes.
