# Beta readiness, independent of hosting (2026-11-30)

Base: `dev` @ `a7f9c4ad` (PR #172 merge). Branch `chore/beta-readiness-local`. Environment: one Windows 11
workstation, local Supabase Docker stack (57 migrations, fresh), `next start` production build. No hosted
service, no paid service, no production access. DEV Supabase was only read (account and entitlement check).

## 1. Verdicts

| Scope | Verdict | Basis |
|---|---|---|
| **1. Local manual testing** | **GO** | Working localhost at http://localhost:3000; every role signs in; full local regression green (§2); exam write path, email and Stripe sandbox all work locally |
| **2. Hosted family beta** | **NO-GO** | No reachable hosted environment (Cloud Run paused by $0 cap, Vercel blocked, Oracle not provisioned). Hosted-only checks in §4 are outstanding, and DEV `EXAM_WRITE_DB_URL` is still owner-only |
| **3. Production release** | **NO-GO** | Out of scope; depends on a green hosted beta first. Nothing in production was touched |

## 2. Local regression evidence

| Gate | Result |
|---|---|
| `npm run typecheck` | ✅ exit 0 |
| `npm run lint` | ✅ 0 errors (17 pre-existing warnings) |
| `npm test` (Vitest) | ✅ **7,704 / 7,704**. Full run: 7,696 passed, 8 timed out in two CLI-spawn files under machine load; both files re-run alone: 37/37 |
| `validate:questions`, `check:answers --include-published`, `questions:validate-ledger` | ✅ all exit 0 ("All independent correctness checks passed.") |
| `migrations:status` (local, fresh) | ✅ "No drift: 57 of 57 migrations applied, verified against live objects" |
| `test:rls:ci` (fresh DB, as CI) | ✅ **41/41 files, 654 passed + 2 expected-fail** |
| `test:e2e` (public, CI env) | ✅ **395 / 395** (27 min, one worker) |
| `test:e2e:auth` (local stack, clean run) | ✅ **108 / 109 + 1 flake**: the flake passed 12/12 on `--repeat-each=3` (see D-03) |
| Stripe webhook, live against localhost | ✅ W1 ×5 (missing, malformed, wrong secret, tampered, stale timestamp → 400), W2 (valid → 200; duplicate → 200 `duplicate:true`); real Stripe-signed sandbox deliveries via `stripe listen` → 200 |
| Role sign-in smoke on :3000 (billing enforcement on) | ✅ Parent ×3, Teacher, Admin (staff), Parent+Admin, Student ×2 all land in their workspace |

`test:e2e:auth` covers the Parent (onboarding, add child, archive, curriculum explorer), Student (onboarding, exam
session, portal), Teacher and Admin (draft review, review decisions, workspace, CSP) journeys, multi-role
switching, MFA step-up and revocation, the UAT Assistant, sign-up confirmation and password recovery through the
local mail catcher, role-access isolation and accessibility at every viewport. Content governance is covered by
the three content gates and the admin review specs.

### First authenticated run (kept for honesty)

The first `test:e2e:auth` run was 99 passed, 9 failed, 1 did not run. Every failure was traced:

| Cause | Tests | Fix |
|---|---|---|
| The shared local Supabase stack had been started from an older `config.toml` (TOTP MFA disabled) | MFA step-up | Restarted the stack; `scripts/local-dev/setup.sh` now always restarts it |
| Append-only admin review decisions left over from an earlier attempt | 2 admin review specs | Fresh reset; both pass |
| Known Windows host socket stall (`page.goto` timeouts) | 6 a11y specs | Pass on re-run; not reproducible on Linux CI |

The clean full re-run is the result reported above.

## 3. Defects and changes in this round

| ID | Severity | Item | Status |
|---|---|---|---|
| P-01 | Medium (security, portability) | A container from the image on a host with no platform marker (Oracle VM, Coolify, `docker run`) and no `MM_DEPLOY_ENV` behaved like a developer laptop: gates open | **Fixed**: image bakes `MM_HOSTED=1`, so undeclared = production (fail closed) |
| P-02 | Medium (security, portability) | Rate-limit client address assumed exactly one appending proxy; behind Cloudflare → Traefik every visitor would share Cloudflare's address | **Fixed**: `MM_TRUSTED_PROXY_HOPS` (1..5, default 1, invalid → 1); 2 new unit tests |
| P-03 | Low (ops) | No container health check for non-Cloud-Run hosts | **Fixed**: `HEALTHCHECK` on `/api/health` |
| D-01 | Low (environment) | Local stack silently keeps auth settings from the config it was started with | Mitigated in `setup.sh`; documented |
| D-02 | Low (test isolation) | `test:rls` assumes a database without E2E fixture sittings; running it after `test:e2e:auth` on the same stack gives 3 off-by-one count failures | Run on a fresh reset (as CI does); documented |
| D-03 | Low (UX/test) | Practice Studio programme button clicked before hydration does not register (1 in 4 runs) | Open; pre-existing, no data impact |
| KD-01 | Low | `/admin/operations` hydration warning #418 | Pre-existing |

No critical or high code defect is open.

## 4. Outstanding: needs a hosted environment

| Area | Why local cannot prove it |
|---|---|
| Hosted Playwright suites (`e2e/hosted/*`: smoke d/n/h, a, b-c, g, v, multi-role/UAT, admin review, billing S1–S4 incl. W3/W4 against DEV data) | Launchers are bound by design to DEV Supabase plus a hosted URL |
| Real SMTP delivery, DEV redirect allow-list, A0 real-inbox spec | Local uses the Mailpit catcher; DEV needs the hosted origin added (owner O2) |
| Stripe delivering to a public endpoint, retries, dashboard endpoint secret | Local uses `stripe listen` forwarding. W3/W4 logic is proven by unit + RLS tests, not end-to-end on DEV |
| Edge gate, `x-forwarded-*` trust, Secure cookies, TLS, CSP on a real origin | Need the real proxy chain (Cloud Run S1–S15 already passed once; Oracle/Coolify not yet) |
| Cold start, memory limit, spend caps | Platform behaviour |
| Student exams on DEV data | DEV `EXAM_WRITE_DB_URL` exists only as a Vercel Sensitive variable (owner O3) |
| Live NVIDIA rewrite in the UAT Assistant | Needs an owner key; current public catalogue chat models include `google/gemma-3-12b-it` and `nvidia/nemotron-3.5-lightning-30b-a3b` (the previous model id returned 410) |

## 5. Dependencies resolved, and how

| Dependency | Resolution |
|---|---|
| `EXAM_WRITE_DB_URL` | **Locally resolved** with the local-only `mindmosaic_exam_writer` password (`npm run exam-writer:bootstrap`, as CI). No DEV credential exists on this machine (searched; every copy found is a local-stack value). For a hosted DEV, the owner either supplies the Vercel value or sets a new password in the DEV SQL editor (`alter role mindmosaic_exam_writer password ...`) and stores it only in the host's secret store; note this rotates the value the Vercel Preview uses |
| SMTP / auth email | Locally resolved via Mailpit (sign-up confirmation and recovery tests pass) |
| Stripe sandbox | Locally resolved via sandbox key + `stripe listen` (handled events: `checkout.session.completed`, `customer.subscription.created/updated/deleted`, `invoice.paid`, `invoice.payment_failed`) |
| NVIDIA | Owner key needed; deterministic fallback works |

## 6. Hosting portability

- Docker: every stage builds on the target platform; ARM64 native packages (`@next/swc-linux-arm64-gnu`,
  `@img/sharp-linux-arm64`, `lightningcss-linux-arm64-gnu`, `@tailwindcss/oxide-linux-arm64-gnu`) are in the
  lockfile, and the base image publishes `linux/amd64` and `linux/arm64/v8`. ARM64 build proof: see §7.
- Oracle Always Free + Coolify: `docs/hosting/ORACLE-COOLIFY-DEV.md` (prepared, not deployed).
- Google Cloud Run and Vercel implementations are unchanged.
- Vercel CPU: investigated separately in PR #171 (`docs/release/VERCEL-RESOURCE-AUDIT-2026-11-28.md`, 12
  proposed optimisations, none applied). Not changed here, to keep this round's regression baseline clean.

### Google Cloud residual cost review (read-only, 2026-11-30)

| Resource | State | Cost |
|---|---|---|
| Cloud Run `mindmosaic-dev` | 1 revision, min 0, paused by the $0 cap | $0 (no instances run) |
| Artifact Registry `mindmosaic` | 137 MB, 3 manifests (one tagged image) | inside 0.5 GB free |
| Secret Manager | 5 enabled versions (exam-writer, NVIDIA, practice: 0) | inside 6 free versions |
| Compute Engine, Cloud SQL, Cloud Storage | APIs disabled / no buckets | $0 |
| Logging | default buckets (30 / 400 days) | negligible, inside free 50 GiB |

Nothing needs deleting to stay at $0. Optional tidy-up if Cloud Run is abandoned: delete the service and the image
(owner decision).

## 7. ARM64 build proof

`docker buildx build --platform linux/arm64 --target deps -f deploy/cloudrun/Dockerfile .` (QEMU emulation on
this x86 workstation) completed. Inside the resulting image, `process.arch` is `arm64`, `sharp` 0.35.5 and
`lightningcss` load, and `@next/swc-linux-arm64-gnu` is installed. The full `next build` was not run under
emulation (slow, and the workstation had under 5 GB free RAM); on an Oracle Ampere VM it runs natively. The
AMD64 image is the one already deployed to Cloud Run.
