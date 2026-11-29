# Cloud Run DEV: cost, free tier, budgets and spending caps

Evidence labels: **[docs]** Google pricing pages as retrieved 2026-11-29 through search snippets (mirrored copies; **re-check the English pricing page and the pricing calculator before relying on any figure**); **[derived]** arithmetic from those figures; **[est]** my assumption, shown; **[measured]** observed in the local container test (RUNBOOK section 9 and `docs/cloudrun/MEASUREMENTS.md`).

## 1. Is it really zero?

Not by default, and not for every scenario. Three line items can leave the free tier:

1. **Cloud Run compute.** Paris (`europe-west9`) is a **Tier 2** region [docs]. Request-based free allowance there is about **128,571 vCPU-seconds, 257,142 GiB-seconds and 2 million requests a month** [docs], which is the Tier 1 allowance (180,000 / 360,000) converted at Tier 2 prices [derived: 180,000 x 24 / 33.6 = 128,571]. Free usage is aggregated per **billing account**, so any other project on it competes.
2. **Network egress.** Cloud Run's free egress is 1 GiB from North America only [docs]. From Paris, internet egress is billed at roughly **$0.12 per GB** [docs, re-check]. This, not compute, is the first thing that costs money.
3. **Secret Manager.** Free for **6 active versions** [docs]. The service uses exactly six secrets, so keep one version each and destroy superseded versions. A seventh costs about $0.06 a month [docs].

Artifact Registry is free to 0.5 GB [docs]; the cleanup policy keeps 2 images (the standalone image is large, about 100 to 150 MB compressed, **[measured]** in MEASUREMENTS.md). Cloud Build is not used. Cloud Logging has 50 GiB a month free.

## 2. Pricing used (Tier 2, request-based) [derived from docs]

| Unit | Price | Free per month |
|---|---|---|
| vCPU-second | $0.0000336 | 128,571 |
| GiB-second | $0.0000035 | 257,142 |
| Requests | $0.40 per million | 2,000,000 |
| Internet egress (Europe, Premium) | about $0.12 per GB | none from Paris |

Request-based billing charges instance time **only while a request is in flight** (rounded up to 100 ms), plus startup. Overlapping requests share the same billed second. CPU is throttled between requests, so nothing in the app may depend on background work (it does not: no timers, crons or queues server-side).

## 3. Estimate for 10, 50, 100, 500 and 1,000 students [est]

Assumptions: 12 sessions per student per month, about 100 requests per session (page loads, exam start, debounced autosave, submit, results) = **1,200 requests per student-month**; 100 MB egress per student-month (the same usage model as the Vercel audit); 4 billed seconds per cold start; 1 vCPU and 1 GiB. The unknown that moves the answer most is **billed wall time per request**, which is dominated by the round trips to Supabase. Three scenarios:

- **A** about 0.25 s per request: the Supabase DEV project is in or near Paris.
- **B** about 0.5 s: same continent, moderate latency.
- **C** about 1.1 s: Supabase DEV is on the far side of the world (the Vercel audit suspected Asia-Pacific; unconfirmed). Three sequential round trips at roughly 280 ms each.

Total monthly USD (compute plus egress), computed by `docs/cloudrun/cost-model.py`:

| Students | A near | B central | C far | Of which egress |
|---|---|---|---|---|
| 10 | $0.12 | $0.12 | $0.12 | $0.12 |
| 50 | $0.60 | $0.60 | $0.60 | $0.60 |
| 100 | $1.20 | $1.20 | $1.33 | $1.20 |
| 500 | $6.76 | $11.95 | $25.31 | $6.00 |
| 1,000 | $17.98 | $29.11 | $55.83 | $12.00 |

Reading it: **compute stays free up to about 100 students in every scenario**; up to 500 it is $1 to $19; at 1,000 it is $6 to $44. Egress is the steady cost and is the least certain input: if the landing images and bundles are 40 MB per student rather than 100 MB, cut the egress column by 60 percent. A CDN or Cloud Storage in front of static assets would reduce it; not done.

Not in the table, and relevant above about 100 concurrent sittings: **max instances 1** and `MM_GUEST_GUARD=memory` are DEV settings. For 500 to 1,000 real students raise `maxScale` (3 to 5) and move the guard store to Upstash (its free tier is likely enough; verify). Request-based billing makes extra instances cost nothing while idle.

Hosted comparisons (from the Railway and Vercel assessments, same model): Railway about $7 to $45, Vercel Pro about $20 flat. At 1,000 students Cloud Run is cheapest in A and B and about equal to Railway in C.

## 4. Budget alerts [docs]

`bootstrap.sh` creates one budget on the project with alerts at **50, 90 and 100 percent of actual spend and 100 percent of forecast**. Pick `BUDGET_AMOUNT` in your billing currency: **$5 is sensible for DEV** (above any scenario for 100 students). Alerts go to billing admins by email. Budgets alert; **they do not stop spend** [docs].

## 5. Spending caps: what exists and what does not [docs]

Google Cloud has **no native hard spending cap**. What is available, strongest first:

| Control | Stops spend? | Notes |
|---|---|---|
| **Free Trial credit** | **Yes, by construction** | A trial account is never charged until you upgrade. Spend past the credit stops resources. Recommended start (ACCOUNT-SETUP.md). |
| Max instances = 1 (set) | Caps compute concurrency | Bounds the compute rate to 1 vCPU, about $0.12 an hour at full tilt in Tier 2 (about $96 a month if it ran flat out all month, which a 60 s timeout and request-based billing make implausible). |
| Request timeout 60 s | Bounds each request | |
| Budget Pub/Sub kill switch (`deploy/cloudrun/budget-guard`, **optional, not deployed**) | Yes, with a delay | Removes `allUsers` from the service when the budget is reached, so the service answers 403 and stops accruing request time. Reversible with one command. Billing data lags hours, so it can overshoot. |
| Disable billing on the project via the Billing API | Yes, blunt | Stops all paid and free resources; Google documents this pattern [docs]. Overshoot possible; resources may be deleted. Not implemented: too destructive for DEV by default. |
| Delete the service or project | Yes | Manual. |

To deploy the optional guard later: create a Pub/Sub topic, connect the budget to it (Billing, Budgets, "Connect a Pub/Sub topic"), deploy `budget-guard` as a Cloud Run function (Node 22, entry `budgetGuard`, env `PROJECT_ID`), and grant its service account `run.services.getIamPolicy` and `run.services.setIamPolicy` on the one service only. It needs the owner's approval (a function and a topic are additional resources, each inside free tiers).

## 6. Where the free tier is thin

- The vCPU allowance is 35 hours of continuous 1-vCPU time a month. A load test or a hosted regression run (tens of minutes) uses a visible slice: 49 tests at one worker take about 25 minutes of wall time but a fraction of that as billed request time. Measure the first run in the billing report.
- Min instances 0 means the first request after about 15 minutes idle pays a cold start (billed, and slow for the user, **[measured]** in MEASUREMENTS.md). Setting min 1 would bill idle instance time under request-based billing (CPU throttled but memory charged); do not, for DEV.
