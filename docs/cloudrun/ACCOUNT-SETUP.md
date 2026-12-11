# Google Cloud account setup for MindMosaic DEV (guided)

You do steps 1 to 5 and 7 to 8 in a browser or your own terminal. Nothing here is done for you. Each step says what it costs. Region `europe-west9` (Paris). DEV only; production and Vercel are not touched.

Type `!` before a command in the Claude prompt to run it in this session, e.g. `! gcloud auth login`.

## Decision first: Free Trial or Pay-as-you-go

Cloud Run needs a **billing account with a card**, even to use only the free tier. Two ways to hold it:

| | Free Trial ($300 credit, 90 days, if you are eligible) | Pay-as-you-go from day one |
|---|---|---|
| Can it charge your card? | **No.** Google does not bill until you click "Activate full account". Spend beyond credit just stops the resources. | Yes, anything beyond the free tiers. |
| Hard cap | Yes (credit) | Native Cloud Run spend cap only (not egress, Artifact Registry, Secret Manager) |
| Fits "no paid resource without approval" | **Best fit.** Start here. | Needs your explicit approval |

Recommendation: **start on the Free Trial** and do not upgrade until the benchmark (docs/cloudrun/RUNBOOK.md section 8) says GO. Caveat: a trial ends after 90 days, at which point DEV stops unless you upgrade.

## Steps

**1. Sign in** at <https://console.cloud.google.com> with the Google account that will own this (use a dedicated owner account, not a shared one). Turn on 2-Step Verification for it.

**2. Create the billing account** (Console, Billing, "Create account"; Free Trial banner if eligible). Note the **billing account id** `XXXXXX-XXXXXX-XXXXXX`. Cost: $0 until upgrade (trial) or past free tiers.

**3. Create the project** (Console, project picker, "New project"). Name `mindmosaic-dev`; the **project id** must be globally unique, so use something like `mindmosaic-dev-7k2` and note it. No organisation needed. Link it to the billing account. Never reuse a project that holds anything else.

**4. Install and log in to gcloud** (Windows, in PowerShell): `winget install Google.CloudSDK`, open a new terminal, then `gcloud auth login` and `gcloud config set project <project id>`. Also run `gcloud auth application-default login` only if a tool asks for it.

**5. Review, then run the bootstrap** from the repo root:

```bash
PROJECT_ID=<project id> bash deploy/cloudrun/bootstrap.sh          # dry run, prints commands
APPLY=1 PROJECT_ID=<project id> bash deploy/cloudrun/bootstrap.sh   # execute
```

It enables seven APIs (run, artifactregistry, secretmanager, iam, iamcredentials, sts, cloudresourcemanager); creates the Artifact Registry repo (keeps the 2 newest images), two service accounts, six **empty** secrets with per-secret access for the runtime account, a GitHub OIDC trust limited to this repository . It does not create a budget: cost control is the native Cloud Run spend cap you configure in the Console (COST-CONTROL.md section 4). Set `BILLING_ACCOUNT` and `BUDGET_AMOUNT` to add an optional alerts-only budget. Cost: $0 inside the free tiers.

**6. Spend cap.** Console, Billing, Budgets & alerts: confirm a "Spend cap enforcement" budget on Cloud Run for `mindmosaic-dev` (done, $0). Alerts at 50, 80, 100 percent go to billing admins and project owners.

**7. Put the six secret values in** (values never print; the script reads your local `.env.local`, which stays untracked):

```bash
node deploy/cloudrun/load-secret.mjs SUPABASE_SERVICE_ROLE_KEY mm-dev-supabase-service-role
node deploy/cloudrun/load-secret.mjs STRIPE_SECRET_KEY         mm-dev-stripe-secret-key        # must be sk_test_
node deploy/cloudrun/load-secret.mjs PRACTICE_SESSION_SECRET   mm-dev-practice-session-secret
node deploy/cloudrun/load-secret.mjs NVIDIA_API_KEY            mm-dev-nvidia-api-key
node deploy/cloudrun/load-secret.mjs --generate                mm-dev-edge-gate-secret         # new random gate secret
# mm-dev-stripe-webhook-secret is filled in step 10 (it only exists after the Stripe endpoint is created)
```

Keep the gate secret somewhere you can retrieve it (a password manager). To read it back: `gcloud secrets versions access latest --secret mm-dev-edge-gate-secret`.

**8. GitHub settings** (repository Settings). Create an **Environment** named `gcp-dev` with **you as required reviewer**, so every deploy waits for your click. Under Settings, Secrets and variables, Actions, **Variables** (not secrets; none is secret):

| Variable | Value |
|---|---|
| `GCP_PROJECT_ID` | your project id |
| `GCP_DEPLOY_SA` | `mm-dev-deployer@<project id>.iam.gserviceaccount.com` |
| `GCP_WIF_PROVIDER` | `projects/<project number>/locations/global/workloadIdentityPools/github/providers/github-oidc` (project number: `gcloud projects describe <id> --format 'value(projectNumber)'`) |
| `CLOUDRUN_PUBLIC_HOST` | `mindmosaic-dev-<project number>.europe-west9.run.app` (the service URL is deterministic) |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` | same public values as Vercel DEV |

**9. First deploy.** Needs the branch on GitHub, which I will not push without your word. Then Actions, "Deploy DEV to Cloud Run", Run workflow on `feat/gcp-cloud-run-dev`, action `deploy`, approve the environment prompt. It builds, pushes, deploys. The smoke step will warn `403` until step 11: expected.

**10. Stripe and Supabase wiring** (both additive and reversible):
- Stripe sandbox endpoint and signing secret: `node scripts/billing-readiness/configure-cloudrun.mjs C:/tmp/stripe-readiness/sandbox.env https://mindmosaic-dev-<project number>.europe-west9.run.app`, then run the single `gcloud secrets versions add` line it prints (value stays off screen).
- Supabase DEV project, Authentication, URL Configuration, **Redirect URLs**: add `https://mindmosaic-dev-<project number>.europe-west9.run.app/**`. Do not change Site URL. Do not touch production.
- Re-run the workflow (`deploy`) so the new secret version is read (a new revision resolves `latest` at start).

**11. Allow public invocation** (this is what lets Stripe and email links in; the app-level gate closes everything else, docs/cloudrun/SECURITY.md):

```bash
gcloud run services add-iam-policy-binding mindmosaic-dev --region europe-west9 --member allUsers --role roles/run.invoker
```

**12. Verify.** `curl https://<service url>/api/health` returns 200 JSON; `curl -I https://<service url>/` returns **404** (gate closed); open `https://<service url>/?mm_gate=<gate secret>` once in your browser to unlock it for 12 hours.

## What can cost money, and when

| Item | Free allowance (verify on the pricing page) | DEV expectation |
|---|---|---|
| Cloud Run, request-based | monthly vCPU-seconds, GiB-seconds and 2 million requests; **lower in Tier 2 regions such as Paris** | inside it for testing |
| Artifact Registry | 0.5 GB stored | about 0.3 GB with 2 images |
| Secret Manager | 6 active versions, 10,000 accesses | exactly 6 secrets; **do not add a 7th or keep old versions** (about $0.06 each per month) |
| Network egress from Paris | the free egress is North America only | cents |
| Cloud Build | not used (builds run on GitHub Actions) | $0 |

Details and numbers: docs/cloudrun/COST-CONTROL.md.

## Undo everything

Console, IAM & Admin, Settings, **Shut down** the project (30-day recovery), or `gcloud projects delete <id>`. Then remove the Supabase redirect URL and the Stripe endpoint. Vercel was never changed.
