#!/usr/bin/env bash
# One-time Google Cloud setup for MindMosaic DEV. DRY RUN by default: prints every gcloud command and changes nothing.
#   PROJECT_ID=mindmosaic-dev ./bootstrap.sh          # review
#   APPLY=1 PROJECT_ID=mindmosaic-dev ./bootstrap.sh                                # execute
# Assumes the project exists and has billing linked (docs/cloudrun/ACCOUNT-SETUP.md steps 1-4).
# Creates no resource that bills inside the free tiers. Never prints, reads or stores a secret value:
# secrets are created empty and the owner adds versions (guide step 9).
set -euo pipefail
: "${PROJECT_ID:?set PROJECT_ID}"
# BILLING_ACCOUNT and BUDGET_AMOUNT are optional: set both only to also create an alerts-only budget. The native Cloud Run
# spend cap (Console, Billing, Budgets, "Spend cap enforcement") is the cost control and is configured by the owner.
REGION="${REGION:-europe-west9}"; GH_REPO="${GH_REPO:-Vishwas2018/mindmosaic-exam-engine}"
AR_REPO=mindmosaic
RUNTIME_SA="mm-dev-runtime@${PROJECT_ID}.iam.gserviceaccount.com"; DEPLOY_SA="mm-dev-deployer@${PROJECT_ID}.iam.gserviceaccount.com"
SECRETS=(mm-dev-supabase-service-role mm-dev-stripe-secret-key mm-dev-stripe-webhook-secret mm-dev-practice-session-secret mm-dev-nvidia-api-key mm-dev-edge-gate-secret)

# Refuse a project that looks like production.
case "$PROJECT_ID" in *prod*|*production*) echo "ABORT: PROJECT_ID looks like production" >&2; exit 2;; esac
run() { echo "+ $*"; if [ "${APPLY:-0}" = 1 ]; then "$@"; fi; }
exists() { [ "${APPLY:-0}" = 1 ] && "$@" >/dev/null 2>&1; }

run gcloud config set project "$PROJECT_ID"
run gcloud services enable run.googleapis.com artifactregistry.googleapis.com secretmanager.googleapis.com \
  iamcredentials.googleapis.com iam.googleapis.com sts.googleapis.com cloudresourcemanager.googleapis.com

# Artifact Registry: one Docker repo keeping the 2 newest images (free tier is 0.5 GB; an image is ~100-150 MB compressed).
exists gcloud artifacts repositories describe "$AR_REPO" --location "$REGION" || \
  run gcloud artifacts repositories create "$AR_REPO" --repository-format=docker --location "$REGION" --description "MindMosaic DEV images"
run gcloud artifacts repositories set-cleanup-policies "$AR_REPO" --location "$REGION" --policy="$(dirname "$0")/ar-cleanup-policy.json" --no-dry-run

# Service accounts. No keys are ever created.
for sa in mm-dev-runtime mm-dev-deployer; do
  exists gcloud iam service-accounts describe "${sa}@${PROJECT_ID}.iam.gserviceaccount.com" || run gcloud iam service-accounts create "$sa" --display-name "$sa"
done

# Secrets: empty containers; the runtime account gets accessor on each secret individually, not project-wide.
for s in "${SECRETS[@]}"; do
  exists gcloud secrets describe "$s" || run gcloud secrets create "$s" --replication-policy=user-managed --locations "$REGION"
  run gcloud secrets add-iam-policy-binding "$s" --member "serviceAccount:$RUNTIME_SA" --role roles/secretmanager.secretAccessor
done

# Deployer: push to this one repo, update Cloud Run services, act as the runtime account only.
run gcloud artifacts repositories add-iam-policy-binding "$AR_REPO" --location "$REGION" --member "serviceAccount:$DEPLOY_SA" --role roles/artifactregistry.writer
run gcloud projects add-iam-policy-binding "$PROJECT_ID" --member "serviceAccount:$DEPLOY_SA" --role roles/run.developer --condition=None
run gcloud iam service-accounts add-iam-policy-binding "$RUNTIME_SA" --member "serviceAccount:$DEPLOY_SA" --role roles/iam.serviceAccountUser

# GitHub OIDC (Workload Identity Federation): no stored key. Only this repository may impersonate the deployer.
exists gcloud iam workload-identity-pools describe github --location global || \
  run gcloud iam workload-identity-pools create github --location global --display-name "GitHub Actions"
exists gcloud iam workload-identity-pools providers describe github-oidc --location global --workload-identity-pool github || \
  run gcloud iam workload-identity-pools providers create-oidc github-oidc --location global --workload-identity-pool github \
    --issuer-uri "https://token.actions.githubusercontent.com" \
    --attribute-mapping "google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.ref=assertion.ref" \
    --attribute-condition "assertion.repository=='${GH_REPO}'"
PROJECT_NUMBER="$(gcloud projects describe "$PROJECT_ID" --format 'value(projectNumber)' 2>/dev/null || echo PROJECT_NUMBER)"
run gcloud iam service-accounts add-iam-policy-binding "$DEPLOY_SA" --role roles/iam.workloadIdentityUser \
  --member "principalSet://iam.googleapis.com/projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/github/attribute.repository/${GH_REPO}"

# Optional alerts-only budget (needs billingbudgets.googleapis.com; does NOT cap spend). Skipped unless both vars are set.
if [ -n "${BILLING_ACCOUNT:-}" ] && [ -n "${BUDGET_AMOUNT:-}" ]; then
  run gcloud services enable billingbudgets.googleapis.com
  run gcloud billing budgets create --billing-account "$BILLING_ACCOUNT" --display-name "mindmosaic-dev-alerts"     --budget-amount "$BUDGET_AMOUNT" --filter-projects "projects/${PROJECT_ID}"     --threshold-rule percent=0.5 --threshold-rule percent=0.9 --threshold-rule percent=1.0
fi

echo "Done (APPLY=${APPLY:-0}). Next: add secret versions yourself, then run the deploy workflow."
