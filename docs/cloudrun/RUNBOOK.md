# Cloud Run DEV: deployment, rollback and operations runbook

Service `mindmosaic-dev`, region `europe-west9`, request-based billing, 1 vCPU, 1 GiB, min 0, max 1 instance, concurrency 40, request timeout 60 s. DEV only.

## 1. Deploy

1. Actions, **Deploy DEV to Cloud Run**, Run workflow, ref `dev` (or the feature branch), action `deploy`. Approve the `gcp-dev` environment prompt.
2. The job guards the project id and ref, authenticates by OIDC, builds `deploy/cloudrun/Dockerfile`, pushes `web:<commit sha>`, renders `service.yaml`, runs `gcloud run services replace`, then smoke-tests: `/api/health` 200, `/` **not** 200 without the gate, `/` 200 with the gate.
3. A revision that fails its startup probe (`/api/health`, up to 60 s) never receives traffic; the previous revision keeps serving.

Nothing deploys on push or merge. Vercel deployments are independent and untouched.

## 2. Rollback (under 2 minutes, no rebuild)

Actions, same workflow, action `rollback`, `rollback_revision=<name>`. Names: `gcloud run revisions list --service mindmosaic-dev --region europe-west9`. Equivalent by hand: `gcloud run services update-traffic mindmosaic-dev --region europe-west9 --to-revisions <name>=100`. Only the newest images are retained (cleanup keeps 2), so roll back to the previous revision, not an old one. Secret rollback: `gcloud secrets versions disable <id> --secret <name>`, then redeploy.

## 3. Kill switches (fastest first)

| Need | Action | Reversal |
|---|---|---|
| Stop all public traffic now | `gcloud run services remove-iam-policy-binding mindmosaic-dev --region europe-west9 --member allUsers --role roles/run.invoker` | re-add the binding |
| Stop everything, stop billing | Console, Billing, unlink the project, or `gcloud run services delete mindmosaic-dev --region europe-west9` | redeploy |
| Rotate the gate secret | `node deploy/cloudrun/load-secret.mjs --generate mm-dev-edge-gate-secret`, disable the old version, redeploy | n/a |

## 4. Routine checks

- Health: `curl https://<url>/api/health` returns `{"status":"ok","commit":"<12 chars>"}`.
- Logs: Console, Cloud Run, Logs, or `gcloud run services logs read mindmosaic-dev --region europe-west9 --limit 50`. Logs hold no secrets by design; Cloud Logging has a free 50 GiB monthly allowance.
- Spend: Console, Billing, Reports, filter the project. Spend-cap emails fire at 50, 80, 100 percent; at 100 percent new Cloud Run usage is paused (Budgets and alerts, "Lift spend cap" to resume).
- Instances: Cloud Run metrics, "Billable instance time" and "Container memory utilization". The sizing review in COST-CONTROL.md applies when memory p95 exceeds 80 percent or CPU p95 exceeds 70 percent.

## 5. Common faults

| Symptom | Cause and fix |
|---|---|
| Everything answers 503 | `MM_EDGE_GATE_REQUIRED=1` with a missing or under-24-character secret. Check the secret has an enabled version and the runtime account can read it. |
| Everything answers 404 | Working as designed without the gate. Use the header or `?mm_gate=`. |
| `403 Forbidden` page from Google | The public invoker binding is missing (ACCOUNT-SETUP step 11). |
| Sign-up or reset email link fails | The Cloud Run origin is missing from Supabase DEV Redirect URLs. |
| Stripe events not arriving | Endpoint URL wrong, signing secret not the Cloud Run endpoint's, or a new secret version not yet picked up (redeploy). Check the delivery log in the Stripe sandbox. |
| First request after idle takes several seconds | Cold start (min instances 0). Expected; startup CPU boost is on. |
| 429 on guest answers | Per-instance memory guard working; counters reset when the instance recycles. |
| `Container failed to start` | Read the revision log: usually a missing public build arg (`NEXT_PUBLIC_*`) or a port mismatch (the app must listen on `$PORT`, 8080). |

## 6. Hosted regression and billing readiness

```bash
MM_EDGE_GATE_SECRET=<gate secret> node scripts/hosted-acceptance/run-cloudrun.mjs https://<url> --env <repo>/.env.local -- --workers=1
MM_EDGE_GATE_SECRET=<gate secret> node scripts/billing-readiness/run.mjs https://<url> <repo>/.env.local -- e2e/hosted/s1-billing-lifecycle.spec.ts --workers=1
```

The runner refuses a non-`mindmosaic-dev` run.app URL, any Supabase other than DEV, and refuses to test a service that answers 200 without the gate. Apply the existing rules: one worker, at least 8 GB free RAM locally, DEV only, no destructive account deletion. Stripe W1 to W4 and SMTP checks need the owner-side steps in ACCOUNT-SETUP.md steps 7 to 10 first.

## 7. Cost watch routine

Weekly for the first month: check the billing report, the instance-time metric and Secret Manager version count (must stay at 6). Delete superseded secret versions.

## 8. Decision gate (Cloud Run versus Vercel)

Same commit, same Supabase, one platform at a time: hosted regression equals the Vercel baseline (49 passed, 10 skipped, 0 failed at PR #171); security parity (headers, cookie flags, 11/11 answer-oracle probes, rate-limit trips); p95 latency for `/`, sign-in, exam start, autosave, submit within 20 percent of Vercel (the Paris-to-Supabase hop is the risk); a month of billing at zero or near zero.
