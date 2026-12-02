# Cloud Run DEV: cost report (measured 2026-11-29)

## Blocking finding: the $0 Cloud Run spend cap pauses the service

| Time (UTC) | Event (Cloud Logging, `run.googleapis.com/varlog/system`) |
|---|---|
| 10:30:19 | `Starting new instance. Reason: DEPLOYMENT_ROLLOUT` |
| 10:30:23 | `STARTUP HTTP probe succeeded after 2 attempts … /api/health` |
| 10:30–10:37 | about 300 requests (security probes and the rate-limit test) |
| **10:37:22** | **`Billing disabled. Shutting down instance.`** |
| after | every request, including `/api/health`, gets a Google front-end 503: "The service you requested is not available yet" |

Project billing is still **enabled** (`gcloud billing projects describe`: `billingEnabled: true`), and the service is `Ready` with 100% traffic on `mindmosaic-dev-00001-wcn`. The pause comes from the **Cloud Run native spend cap ($0)**. Google's documentation says that when the cap is hit, "Google Cloud pauses all Cloud Run workloads", services "return 5xx errors", and caps reset on the first day of the next month unless lifted in the Cloud Run console.

About 7 minutes of light use was far inside the Cloud Run free tier, so the cap is evidently not netting free-tier usage. Google does not document this. A third-party write-up says Spend Cap budgets are evaluated on gross, pre-credit estimated cost. **A $0 cap therefore cannot host this service.** I did not change the cap.

### Minimum adjustment (owner decision)

Set the Cloud Run spend cap to a small non-zero amount: **US$1 per month** is the smallest that makes sense; US$5 gives headroom for one regression cycle a day. Expected **net** charges stay at $0, because usage below remains inside the free tier. The cap then becomes a safety net instead of an always-on kill switch. Recovery after a cap is raised can take up to about an hour, according to the third-party source.

## Measured usage (actual)

| Resource | Actual | Free allowance | Status |
|---|---|---|---|
| Artifact Registry storage | **144 MB** (one image, 144.0 MB compressed; cleanup keeps the newest 2) | 0.5 GB | ✅ |
| Secret Manager active versions | **5** (`supabase-service-role`, `stripe-secret-key`, `stripe-webhook-secret`, `edge-gate-secret`, `scoring-db-url`); `practice-session-secret` v1 **destroyed** (tokens use the HKDF-of-service-role fallback) | 6 | ✅. Adding `exam-write-db-url` makes 6; adding `nvidia-api-key` makes 7 (+US$0.06/month) |
| Cloud Run | 1 instance-life of about 7 min, about 300 requests, request-based billing, min 0 / max 1, 1 vCPU / 1 GiB | 180k vCPU-s, 360k GiB-s, 2M requests | ✅ net (gross tripped the cap) |
| Cloud Logging | about 364 entries over 2 h | 50 GiB/month | ✅ |
| Builds | local Docker build (no Cloud Build) | n/a | $0 |
| Egress | security probes only, a few MB | 1 GiB/month to North America (EU egress follows the price list) | ✅ |
| Budget API / premium monitoring / budget-guard function | **not enabled** (per instruction) | | ✅ |

## Projection

See `COST-CONTROL.md` and `cost-model.py`. DEV manual testing (one owner, plus nightly automation of about 2k requests) is roughly 1–3% of the free tier.
