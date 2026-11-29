# Final manual-testing readiness: Google Cloud Run DEV (2026-11-29)

## Verdict

**NOT READY FOR MANUAL TESTING — NO-GO**

The deployment, its security gate and its configuration are complete and verified. The service does not serve because the Cloud Run **$0 spend cap** paused it after about 7 minutes of light use. The system log reads `Billing disabled. Shutting down instance.`, and every request, including `/api/health`, now gets Google's 503 "not available yet". The owner chose to keep the $0 cap. No hosted user journey could be exercised.

| Area | State | Evidence |
|---|---|---|
| Stable URL | https://mindmosaic-dev-486260230021.europe-west9.run.app, deployed `Ready`, **paused by the spend cap** | `CLOUD-RUN-DEPLOYMENT-REPORT.md`, `docs/cloudrun/CLOUD-RUN-COST-REPORT.md` |
| Environment security gates | ✅ enforced and verified (S1–S15); 4 security defects fixed (CR-01…03, CR-05) | `docs/cloudrun/CLOUD-RUN-SECURITY-VALIDATION.md` |
| Correct DEV database | ✅ DEV-only bindings; guards refuse PROD | deployment report |
| Core user journeys on hosted DEV | ⛔ not run (service paused) | `DEV-REGRESSION-RESULTS.md` |
| Automated smoke/functional (hosted) | ⛔ 0 run | same |
| Local + CI regression | ✅ unit 7,702/7,702, typecheck, lint, content gates, CI core/e2e/e2e-auth/rls green | same |
| Test accounts | ✅ Parent, Students, Teacher (new), Admin, Dual-role (owner Release Tester), Restricted (new) | `DEV-TEST-ACCOUNT-GUIDE.md` |
| Admin entitlements | ✅ exactly **3** active, **0** orphan fixtures | account guide |
| Manual testing checklist | ✅ written | `DEV-MANUAL-TESTING-GUIDE.md` |
| Spending controls | ✅ unchanged ($0 cap, min 0, max 1); actual usage inside the free tier | cost report |
| Credentials exposed | ✅ none: no value printed, committed, put in a URL or baked into the image | security validation S14 |
| Production | ✅ untouched | |

## Owner actions to reach GO

| # | Action | Unblocks | Severity |
|---|---|---|---|
| **O1** | Raise the Cloud Run spend cap (Console → Cloud Run → overview) to a small non-zero amount, e.g. **US$1–5/month**. Recovery can take up to about an hour. Then set the repo variable `CLOUDRUN_AUTODEPLOY=true` | everything hosted | **Critical blocker** |
| O2 | Supabase DEV → Auth → URL Configuration: **add** `https://mindmosaic-dev-486260230021.europe-west9.run.app/**`, keeping the Vercel URLs. (The management token in `.env.e2e.local` is invalid, so engineering cannot do this.) | registration, confirmation and recovery links land on Cloud Run | High (auth email) |
| O3 | Provide the DEV `EXAM_WRITE_DB_URL` (role `mindmosaic_exam_writer`). It exists only as a Vercel Sensitive variable. Save it in `C:\Users\vishw\.mindmosaic-dev\exam-writer.env`. Engineering then runs `load-secret.mjs EXAM_WRITE_DB_URL mm-dev-exam-write-db-url <file>`, adds `exam-writer` to `OPTIONAL` in `cloudrun.vars`, and runs `replace` | student exam start, submit and results | **High** |
| O4 | NVIDIA key and a current model id (the previous model returned 410). Save them in `C:\Users\vishw\.mindmosaic-dev\nvidia.env`, then add `nvidia` to `OPTIONAL` | live AI rewrite in the UAT Assistant (otherwise the deterministic fallback) | Medium |
| O5 | A readable synthetic inbox (`HOSTED_MAIL_BASE`) for A0 / SMTP acceptance | E1–E4 | Medium |

After O1 (plus O3 for student journeys), engineering will run, in order:

1. Smoke (`d`, `n`, `h`).
2. Affected regression: `a`, `b-c`, `g`, `v`, multi-role/UAT, Admin Review.
3. Billing S1–S4 and W1–W4, against Cloud Run only.
4. One full RC cycle (one worker), plus a cross-browser pass of the responsive specs.
5. Fixture reconciliation, which must still show 3 Admin entitlements.

## Known defects and residual items

| ID | Severity | Item |
|---|---|---|
| ENV-01 | Critical (environment) | The $0 spend cap pauses Cloud Run (O1) |
| ENV-02 | High (config) | `EXAM_WRITE_DB_URL` missing on Cloud Run (O3) |
| ENV-03 | High (config) | Supabase redirect allow-list lacks the Cloud Run origin (O2) |
| ENV-04 | Medium | NVIDIA key/model not loaded (O4) |
| KD-01 | Low | `/admin/operations` hydration warning #418 (pre-existing) |
| HK-01 | Low | About 280 historical `mm-accept-*` auth users on DEV (owner decision to delete) |

No open code defect of critical or high severity is known: CR-01…CR-05 were fixed in this round.

## Separate recommendations

- **Restricted manual testing:** NO-GO until O1. With O1 alone, a restricted round is possible: parent, teacher, admin and UAT (deterministic) can be tested, but not student exams (O3) or email links (O2).
- **Private beta:** **NO-GO**. Needs O1–O3, green hosted regression including W1–W4 and SMTP E1–E4, and the prior beta criteria in `docs/release/` (PR #171).
- **Production:** **NO-GO**. Out of scope. No production readiness work was done or implied.
