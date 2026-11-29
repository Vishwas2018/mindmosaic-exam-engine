# DEV regression results: Cloud Run round (2026-11-29)

Code under test: `feat/gcp-cloud-run-dev` @ `f783b6a0` (deployed image `bab4b7fc`: same gate and runtime code; `f783b6a0` adds the `deployEnv` casing fix and Cloud Run fixture login). Base: `origin/dev` @ `2104c0c7`.

## Local and CI gates

| Gate | Where | Result |
|---|---|---|
| `npm run typecheck` | local | ✅ exit 0 |
| `npm run lint` | local | ✅ 0 errors, 17 warnings (pre-existing unused-vars) |
| `npm test` (Vitest) | local, final commit | ✅ **482 files, 7,702 passed, 0 failed, 0 skipped** |
| Production build | Docker `next build` in `deploy/cloudrun/Dockerfile` | ✅ |
| `validate:questions` | local | ✅ exit 0 |
| `check:answers -- --include-published` | local | ✅ "All independent correctness checks passed." |
| `questions:validate-ledger` | local | ✅ exit 0 |
| `test:rls` | CI `rls` | ✅ pass (2m17s) |
| `test:e2e` | CI `e2e` | ✅ pass (10m25s) |
| `test:e2e:auth` | CI `e2e-auth` | ✅ pass (8m2s) |
| CI `core`, `scholarship-drafts` | CI | ✅ pass |
| Vercel check | Vercel | ❌ "Account is blocked" (Hobby CPU restriction; known, not code) |

Defects found and fixed in this round:

| ID | Severity | Defect | Fix | Regression test |
|---|---|---|---|---|
| CR-01 | High (security) | Edge gate accepted its secret in a URL (`?mm_gate=`): it would appear in Cloud Run request logs, browser history and Referer | Removed; body-only POST login, HMAC expiring cookie | `edge-gate.test.ts` (11 tests) |
| CR-02 | High (security) | On Cloud Run the rate limiter trusted the client-controlled first `x-forwarded-for` hop and `x-real-ip` | Trust the last (Google-appended) hop off Vercel | `deploy-env.test.ts`; hosted S13 |
| CR-03 | Medium (security) | `deployEnv()` case-folded `VERCEL_ENV`, so `"Preview"` was trusted as `preview` (fail-open) | Raw value passed through; production check stays case-insensitive | `singapore-maths-sample-flag.test.ts` |
| CR-05 | Medium (security) | `isDeployedBuild()` treated an unrecognised context as local, so the publication gate fell to report mode (pre-existing on `dev`) | Unknown context counts as deployed (enforce) | `deploy-env.test.ts` |
| CR-04 | Low (test) | 15 guest-session unit tests modelled a hosted runtime without `VERCEL_ENV`/secret (the stricter gate refused, correctly) | Test env now models a real deployment | `guest-exam-session.test.ts` |

## Hosted (Cloud Run DEV)

| Suite | Result |
|---|---|
| Edge-gate / negative-access / header-forgery / traversal / rate-limit probes (S1–S15) | ✅ all pass. See `docs/cloudrun/CLOUD-RUN-SECURITY-VALIDATION.md` |
| Playwright hosted smoke (`d-security-isolation`, `n-negative-auth`, `h-programme-availability`) | ⛔ **not run**: the launcher aborted at its precondition, `/api/health answered 503` (spend cap paused the service at 10:37 UTC) |
| Parent onboarding, student assessment, teacher, admin/Admin Review, multi-role + UAT, billing S1–S4 / W1–W4, auth email A0, responsive/a11y, content governance, cross-browser | ⛔ **not run**: same blocker |

Totals for hosted Playwright: **0 run, 0 passed, 0 failed, all blocked.** These are not counted as skips: they are an environment block.

## Reproduce

```bash
export MM_EDGE_GATE_SECRET="$(grep ^EDGE_GATE_SECRET= ~/.mindmosaic-dev/mm-dev-edge-gate-secret.env | cut -d= -f2-)"
node scripts/hosted-acceptance/run-cloudrun.mjs https://mindmosaic-dev-486260230021.europe-west9.run.app \
  --env <repo>/.env.local -- e2e/hosted/d-security-isolation.spec.ts e2e/hosted/n-negative-auth.spec.ts \
  e2e/hosted/h-programme-availability-and-labels.spec.ts --project desktop-1440    # smoke first
node scripts/hosted-acceptance/run-cloudrun.mjs <url> --env <repo>/.env.local -- --workers=1   # full RC cycle
```
