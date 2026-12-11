#!/usr/bin/env bash
# One-command LOCAL full-stack environment for manual testing and local E2E.
#
#   bash scripts/local-dev/setup.sh            # (re)start the local stack, apply every migration, seed fixtures
#   bash scripts/local-dev/setup.sh --env-only # only (re)write .env.local / .env.e2e.local
#   bash scripts/local-dev/setup.sh --e2e      # as the first form, without the manual-testing extras
#
# Everything runs against the Supabase CLI's local Docker stack (supabase/config.toml, ports 56320-56329). The
# Supabase URL/anon/service-role values written below are the CLI's PUBLISHED local demo values, identical on every
# machine and not secrets. No DEV or PROD credential is read or written, except the optional Stripe SANDBOX key,
# which is copied (never printed) from $MM_STRIPE_SANDBOX_ENV when that file exists.
#
# WARNING: this RESETS the local database (supabase db reset). It never touches a hosted project: `--local` is
# passed explicitly, and the script refuses to run if the linked stack is not on 127.0.0.1.
set -euo pipefail
cd "$(dirname "$0")/../.."

ANON='eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0'
SERVICE='eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU'
EXAM_WRITE='postgresql://mindmosaic_exam_writer:local-dev-exam-writer-not-a-secret@127.0.0.1:56322/postgres'
SCORING='postgresql://mindmosaic_scoring:local-dev-scoring-not-a-secret@127.0.0.1:56322/postgres'
STRIPE_ENV="${MM_STRIPE_SANDBOX_ENV:-C:/tmp/stripe-readiness/sandbox.env}"
# Optional free NVIDIA NIM credentials for the UAT Assistant's "Improve with AI" (copied, never printed). Without
# them the assistant structures reports locally from the tester's notes.
UAT_AI_ENV="${MM_UAT_AI_ENV:-C:/tmp/uat-ai/nvidia.env}"

write_env() {
  local mode="${1:-}"
  if [ -f .env.local ] && ! grep -q '^# LOCAL full-stack' .env.local; then
    echo "Refusing to overwrite a .env.local that this script did not write (it may hold hosted credentials)." >&2
    echo "Move it aside first, e.g. mv .env.local .env.hosted.local" >&2
    exit 2
  fi
  {
    echo "# LOCAL full-stack (scripts/local-dev/setup.sh). Local demo values only; no DEV/PROD credentials."
    echo "NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:56321"
    echo "NEXT_PUBLIC_SUPABASE_ANON_KEY=$ANON"
    echo "SUPABASE_SERVICE_ROLE_KEY=$SERVICE"
    echo "EXAM_WRITE_DB_URL=$EXAM_WRITE"
    echo "SCORING_DB_URL=$SCORING"
    echo "WRITING_PREVIEW_ENABLED=1"
    # UAT Assistant is mandatory for manual beta testing (`next start` is a production build, so it must be opted in
    # explicitly, and the flag is read at build time for microphone Permissions-Policy). Omitted on `--e2e` resets so
    # the unflagged-build E2E safety check passes even if .env.local is still present.
    if [ "$mode" != "--e2e" ]; then
      echo "MM_UAT_ASSISTANT_ENABLED=1"
      if [ -f "$UAT_AI_ENV" ]; then
        nv_key=$(grep '^NVIDIA_API_KEY=' "$UAT_AI_ENV" | cut -d= -f2- | tr -d '\r')
        nv_model=$(grep '^QF_AI_NVIDIA_MODEL=' "$UAT_AI_ENV" | cut -d= -f2- | tr -d '\r')
        if [ -n "$nv_key" ] && [ -n "$nv_model" ]; then
          echo "MM_UAT_AI_PROVIDER=nvidia"
          echo "NVIDIA_API_KEY=$nv_key"
          echo "QF_AI_NVIDIA_MODEL=$nv_model"
        else
          echo "# UAT AI skipped: $UAT_AI_ENV needs NVIDIA_API_KEY and QF_AI_NVIDIA_MODEL"
        fi
      fi
    fi
    if [ -f "$STRIPE_ENV" ]; then
      key=$(grep '^STRIPE_SECRET_KEY=' "$STRIPE_ENV" | cut -d= -f2- | tr -d '\r')
      case "$key" in
        sk_test_*) echo "STRIPE_SECRET_KEY=$key"; echo "BILLING_ENFORCEMENT_ENABLED=true" ;;
        *) echo "# Stripe skipped: $STRIPE_ENV does not hold a sk_test_ sandbox key" ;;
      esac
    fi
    # Price ids and STRIPE_WEBHOOK_SECRET (from `stripe listen --print-secret`) are appended by hand; see
    # docs/release/LOCAL-DEV-ENVIRONMENT.md.
  } > .env.local
  {
    echo "NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:56321"
    echo "NEXT_PUBLIC_SUPABASE_ANON_KEY=$ANON"
    echo "SUPABASE_SERVICE_ROLE_KEY=$SERVICE"
    echo "EXAM_WRITE_DB_URL=$EXAM_WRITE"
    echo "E2E_FIXTURE_PASSWORD=Fixture-Password-123!"
    echo "E2E_FIXTURE_STUDENT_PIN=194728"
    echo "E2E_MAILPIT_URL=http://127.0.0.1:56324"
    echo "E2E_TOKEN_HASH_TEMPLATES=1"
  } > .env.e2e.local
  echo "Wrote .env.local and .env.e2e.local (local stack)."
}

write_env "${1:-}"
[ "${1:-}" = "--env-only" ] && exit 0

# Restart so the running containers pick up the CURRENT supabase/config.toml (a stack started from an older config
# silently keeps old auth settings, e.g. TOTP MFA disabled).
supabase stop >/dev/null 2>&1 || true
supabase start
supabase status -o env | grep -q '^API_URL="http://127.0.0.1:56321"' || { echo "Local stack not on 127.0.0.1:56321" >&2; exit 3; }
supabase db reset --local
npm run -s scoring:bootstrap | grep -v '_URL='
npm run -s content:answer-writer:bootstrap | grep -v '_URL='
npm run -s exam-writer:bootstrap | grep -v '_URL='
npm run -s e2e:seed > /dev/null
# Manual-testing extra: subscribed student E2SUBS01 under the paid household. Pass --e2e to skip it when the reset is
# only for the E2E suites.
[ "${1:-}" = "--e2e" ] || npx tsx --env-file=.env.e2e.local scripts/local-dev/manual-seed.ts
# The owner's dedicated Parent + Admin account (vish@mindmosaic.local) lives only in this local database, so a reset
# would delete it. Re-provision it from the owner's credential file when that file exists; the script is idempotent and
# keeps the stored password, children's login codes and PINs. It never prints a credential.
OWNER_ENV="${MM_LOCAL_OWNER_ENV_FILE:-$HOME/.mindmosaic-dev/local-owner-admin.env}"
if [ "${1:-}" != "--e2e" ] && [ -f "$OWNER_ENV" ]; then
  npx tsx --env-file=.env.e2e.local scripts/local-dev/provision-owner-account.ts > /dev/null
  echo "Owner Parent + Admin account restored from $OWNER_ENV."
fi
echo "Local stack ready: app http://127.0.0.1:3000 (after npm run build && npm run start -- -p 3000), mail http://127.0.0.1:56324"
