# Cloud Run DEV: operations runbook

| Item | Value |
|---|---|
| URL | https://mindmosaic-dev-486260230021.europe-west9.run.app |
| Project / number / region | `mindmosaic-dev` / 486260230021 / `europe-west9` |
| Service | `mindmosaic-dev`: 1 vCPU, 1 GiB, min 0, max 1, concurrency 40, timeout 60 s, request-based billing, gen2, startup CPU boost |
| Runtime / deployer | `mm-dev-runtime` / `mm-dev-deployer` (GitHub OIDC only, no keys) |
| Registry | `europe-west9-docker.pkg.dev/mindmosaic-dev/mindmosaic/web:<sha>` (cleanup keeps the newest 2) |
| Supabase | DEV `mfglzabnayacssgertat` only. The runtime guards refuse `uermhsptduikehuyceiz`. |
| Stripe | sandbox `acct_1StznKDtPH5dvWkm`, endpoint `we_1Uh5FJDtPH5dvWkmCdmCu5zN` → `/api/stripe/webhook` |

Local, untracked owner files (never commit them):

- `C:\Users\vishw\.mindmosaic-dev\mm-dev-edge-gate-secret.env`: gate access key
- `C:\Users\vishw\.mindmosaic-dev\cloudrun.vars`: non-secret instance values (`render-service.mjs` reads it)
- `C:\tmp\stripe-readiness\webhook-secret-cloudrun.env`: signing secret of the Cloud Run Stripe endpoint

## 1. Automatic deploy (after PR #172 is in `dev`)

A push to `dev` that changes code (paths outside `docs/**` and `*.md`) runs **Deploy DEV to Cloud Run**:

1. Guard: the project must be `mindmosaic-dev` and the ref `refs/heads/dev`.
2. OIDC auth. Google trusts only this repository, ref `dev` and environment `gcp-dev`.
3. Docker build and push `web:<sha>`.
4. `gcloud run deploy --image`. This **swaps only the image**; env vars and secret references are preserved.
5. Smoke test: `/api/health` must report the new commit and `"environment":"preview"`, `/api/exam/session` must return 404 without the gate, and `/` must return 200 with it.

Concurrency group `deploy-cloudrun-dev`, never cancelled mid-flight. Manual dispatch from `dev`: action `deploy` or `rollback`.

## 2. Configuration change (env vars or secrets)

```bash
# edit deploy/cloudrun/service.yaml (names) and/or ~/.mindmosaic-dev/cloudrun.vars (values; OPTIONAL=exam-writer,nvidia)
IMG=$(gcloud run services describe mindmosaic-dev --region europe-west9 --format 'value(spec.template.spec.containers[0].image)')
node deploy/cloudrun/render-service.mjs ~/.mindmosaic-dev/cloudrun.vars "$IMG" ~/.mindmosaic-dev/service.rendered.yaml
gcloud run services replace ~/.mindmosaic-dev/service.rendered.yaml --region europe-west9 --project mindmosaic-dev
```

`replace` keeps the IAM policy (public invoker). The render step refuses any unfilled placeholder, a production project, a non-DEV image or a secret-looking value.

Load a secret value without printing it: `node deploy/cloudrun/load-secret.mjs <ENV_NAME> <mm-dev-secret> <env-file>`. To generate one: `--generate <mm-dev-secret>`, which also keeps a copy in `~/.mindmosaic-dev`. Then redeploy (`replace`), because `latest` is resolved at revision start.

## 3. Rollback (under 2 minutes, no rebuild)

```bash
gcloud run revisions list --service mindmosaic-dev --region europe-west9
gcloud run services update-traffic mindmosaic-dev --region europe-west9 --to-revisions <revision>=100
```

Or use the workflow with action `rollback` and `rollback_revision=<name>`. Only 2 images are retained, so roll back one step. To roll back a secret: `gcloud secrets versions disable <n> --secret <name>`, then `replace`.

## 4. Kill switches

| Need | Action | Reverse |
|---|---|---|
| Close to the public now | `gcloud run services remove-iam-policy-binding mindmosaic-dev --region europe-west9 --member allUsers --role roles/run.invoker` | `add-iam-policy-binding …` |
| Revoke all tester sessions | `--generate mm-dev-edge-gate-secret`, disable the old version, `replace`, then give testers the new key | n/a |
| Stop all cost | Cloud Run spend cap (Console → Cloud Run → overview), or `gcloud run services delete mindmosaic-dev --region europe-west9` | lift the cap, or redeploy |

## 5. Tester access

Open the URL and enter the access key from `mm-dev-edge-gate-secret.env` on the "Restricted test environment" page. The key goes in the form body. A 12-hour HttpOnly cookie is set, and the page returns you to where you were going. Automation sends the `x-mm-edge-gate` header instead. **Never put the key in a URL.**

## 6. Faults

| Symptom | Cause / fix |
|---|---|
| Google 503 "not available yet" and system log `Billing disabled. Shutting down instance.` | **Spend cap reached.** The owner raises or lifts it in Console → Cloud Run. Recovery can take up to about an hour. See `CLOUD-RUN-COST-REPORT.md`. |
| App 503 "Service unavailable" on every route except health | The edge-gate secret is missing or too short: check its version and the runtime accessor binding. |
| 404 everywhere / "Restricted" page | Working as designed. Use the header, or enter the key on the gate page. |
| Google 403 page | The `allUsers` invoker binding is missing. |
| Email link goes to the Vercel host / not allowed | The Cloud Run origin is not in the Supabase DEV redirect allow-list (owner step O2). |
| Student exam start fails with `not_configured` | `EXAM_WRITE_DB_URL` is not loaded (owner step O3). |
| UAT "Improve" returns the deterministic rewrite only | NVIDIA key or model not loaded (owner step O4). |
| 429 on guest flows | Memory guard working; it resets on cold start. |

## 7. Hosted regression

```bash
export MM_EDGE_GATE_SECRET="$(grep ^EDGE_GATE_SECRET= ~/.mindmosaic-dev/mm-dev-edge-gate-secret.env | cut -d= -f2-)"
node scripts/hosted-acceptance/run-cloudrun.mjs https://mindmosaic-dev-486260230021.europe-west9.run.app \
  --env <repo>/.env.local -- --workers=1 --project desktop-1440
```

Use one worker and keep at least 8 GB of free RAM locally. The runner refuses a non-DEV URL, a non-DEV Supabase, or a service that is open without the gate. Billing: `node scripts/billing-readiness/run.mjs <url> <repo>/.env.local -- e2e/hosted/s1-billing-lifecycle.spec.ts`, which routes to the Cloud Run launcher automatically.
