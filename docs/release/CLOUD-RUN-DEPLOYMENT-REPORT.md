# Cloud Run DEV deployment report (2026-11-29)

## Identity

| Item | Value |
|---|---|
| Stable DEV URL | https://mindmosaic-dev-486260230021.europe-west9.run.app (alias `https://mindmosaic-dev-ymfvg64chq-od.a.run.app`) |
| Project / number / region | `mindmosaic-dev` / 486260230021 / `europe-west9` (Paris) |
| Revision | `mindmosaic-dev-00001-wcn`, 100% traffic, condition `Ready=True` |
| Image | `europe-west9-docker.pkg.dev/mindmosaic-dev/mindmosaic/web:bab4b7fcd6f55a7627ad8e323587297d10c9450c` (digest `sha256:52b82db2…`, 144 MB) |
| Health (when serving) | `{"status":"ok","commit":"bab4b7fcd6f5","environment":"preview","hosted":true}` |
| Code | PR #172, branch `feat/gcp-cloud-run-dev`; `f783b6a0` CI green; later commits are docs + workflow only |
| Supabase | DEV `mfglzabnayacssgertat` (eu-west-3). Verified by the guards in `run-cloudrun.mjs`, `fixtures.ts` and `render-service.mjs`, and by the scoring pooler user `mindmosaic_scoring.mfglzabnayacssgertat` |
| Stripe | sandbox `acct_1StznKDtPH5dvWkm` (verified via `/v1/account`, `sk_test_` key); Cloud Run endpoint `we_1Uh5FJDtPH5dvWkmCdmCu5zN`; Vercel endpoint untouched |
| Production | untouched: no `uermhsptduikehuyceiz` access, no `main` change, no production workflow change |

## Baseline (as required)

| Setting | Required | Actual |
|---|---|---|
| Service name | mindmosaic-dev | ✅ |
| CPU / memory | 1 vCPU / 1 GiB | ✅ |
| Min / max instances | 0 / 1 | ✅ (`minScale 0`, `maxScale 1`) |
| Billing | request-based | ✅ (`cpu-throttling: true`) |
| Timeout | 60 s | ✅ |
| Runtime identity | mm-dev-runtime | ✅ |
| Registry | existing DEV Artifact Registry | ✅ (`mindmosaic`, cleanup keeps the newest 2) |
| Credentials | Secret Manager | ✅ (5 active versions; no secret in image, env literal or log) |
| Deployer | mm-dev-deployer via GitHub OIDC | ✅ (condition: repo + `refs/heads/dev` + environment `gcp-dev`) |

Container checks: non-root uid 1001 ✅; standalone server on `$PORT` 8080 ✅; startup probe `/api/health` passed after 2 attempts (about 4 s) ✅; no embedded credentials ✅. Graceful shutdown: the platform's SIGTERM was handled when the spend cap stopped the instance (`Shutting down instance`), with no crash log ✅. Local cold start earlier measured at about 12 s (`MEASUREMENTS.md`).

## Sequence

1. Fixed CR-01…CR-04 (see `DEV-REGRESSION-RESULTS.md`).
2. Loaded secrets from approved local files without printing them: service role, Stripe test key, new Cloud Run webhook secret, generated edge-gate key, scoring DB URL. Destroyed the practice-secret version (the HKDF fallback is used instead).
3. Built locally. The Norton CA was injected as a BuildKit secret, so it is not in any layer. Pushed `web:bab4b7fc…`.
4. Rendered `service.yaml` and deployed **privately** (anonymous request returned 403).
5. Verified the gate through a Google identity token (S2, S4–S8, S12).
6. Granted `allUsers` → `run.invoker`, then re-verified from the public internet (S3, S9–S13).
7. **10:37:22 UTC: the Cloud Run $0 spend cap paused the service** (`Billing disabled. Shutting down instance.`). The owner chose to keep the $0 cap.

## GitHub automation

The workflow `.github/workflows/deploy-cloudrun-dev.yml` runs on push to `dev` (code paths only) or on manual dispatch from `dev`, and has a rollback action. Push deploys are **opt-in** through the repository variable `CLOUDRUN_AUTODEPLOY`, currently `false` because the cap holds the service paused. Other properties:

- Environment `gcp-dev`, deploy branch `dev` only.
- Concurrency group `deploy-cloudrun-dev`.
- Image-only `gcloud run deploy`, so configuration is preserved.
- Smoke test checks the commit SHA, the `preview` classification, the gate closed, and the gate open with the key.
- It cannot target production: the project is pinned to `mindmosaic-dev`, and the OIDC condition is `refs/heads/dev`.

Rollback instructions: `docs/cloudrun/DEV-OPERATIONS-RUNBOOK.md` §3.

## Outstanding

See `FINAL-MANUAL-TESTING-READINESS.md`, owner actions O1–O4.
