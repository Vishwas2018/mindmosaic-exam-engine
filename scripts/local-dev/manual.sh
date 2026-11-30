#!/usr/bin/env bash
# Lightweight start/stop for LOCAL manual testing. No test runners, no watchers, no database reset.
#
#   bash scripts/local-dev/manual.sh start            # local Supabase stack + app on http://localhost:3000
#   bash scripts/local-dev/manual.sh start --stripe   # ...and forward Stripe sandbox webhooks to the app
#   bash scripts/local-dev/manual.sh start --build    # rebuild the app first (after pulling new code)
#   bash scripts/local-dev/manual.sh status
#   bash scripts/local-dev/manual.sh stop             # stop app + Stripe forwarder + stack (data is kept)
#   bash scripts/local-dev/manual.sh stop --keep-db   # stop app + forwarder only
#
# First-time setup (and a clean reseed of every fixture) is scripts/local-dev/setup.sh, not this script.
# Only the app and forwarder this script started are stopped: their process ids are recorded under $STATE.
set -euo pipefail
cd "$(dirname "$0")/../.."

PORT="${MM_MANUAL_PORT:-3000}"
STATE="${TMPDIR:-/tmp}/mindmosaic-manual"
mkdir -p "$STATE"
STRIPE_EVENTS="checkout.session.completed,customer.subscription.created,customer.subscription.updated,customer.subscription.deleted,invoice.paid,invoice.payment_failed"

# Windows process id of a Git Bash background job (falls back to the POSIX pid elsewhere).
winpid() { cat "/proc/$1/winpid" 2>/dev/null || echo "$1"; }

kill_tree() {
  local pid="$1"
  if command -v taskkill >/dev/null 2>&1; then
    MSYS_NO_PATHCONV=1 taskkill /T /F /PID "$pid" >/dev/null 2>&1 || true
  else
    kill -TERM "-$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null || true
  fi
}

stop_recorded() {
  local name="$1" file="$STATE/$1.pid"
  if [ -f "$file" ]; then
    kill_tree "$(cat "$file")"
    rm -f "$file"
    echo "Stopped $name."
  fi
}

app_up() { curl -fsS -o /dev/null --max-time 3 "http://127.0.0.1:$PORT/api/health"; }
stack_up() { docker ps --format '{{.Names}}' 2>/dev/null | grep -q '^supabase_db_mindmosaic-rls-harness$'; }

start() {
  local build=0 stripe=0
  for arg in "$@"; do
    case "$arg" in
      --build) build=1 ;;
      --stripe) stripe=1 ;;
      *) echo "Unknown option $arg" >&2; exit 2 ;;
    esac
  done
  grep -q '^# LOCAL full-stack' .env.local 2>/dev/null || {
    echo ".env.local is missing or is not the local-stack file. Run: bash scripts/local-dev/setup.sh" >&2; exit 2; }

  if stack_up; then echo "Supabase stack already running."; else supabase start >/dev/null; echo "Supabase stack started."; fi
  supabase status -o env 2>/dev/null | grep -q '^API_URL="http://127.0.0.1:56321"' || {
    echo "Local stack is not on 127.0.0.1:56321; refusing to continue." >&2; exit 3; }

  if [ "$build" = 1 ] || [ ! -f .next/BUILD_ID ]; then npm run build; fi

  if app_up; then
    echo "App already answering on :$PORT."
  else
    nohup npm run start -- --hostname 127.0.0.1 --port "$PORT" >"$STATE/app.log" 2>&1 &
    winpid $! >"$STATE/app.pid"
    for _ in $(seq 1 60); do app_up && break; sleep 1; done
    app_up || { echo "App did not come up; see $STATE/app.log" >&2; exit 4; }
    echo "App started."
  fi

  if [ "$stripe" = 1 ]; then
    local key secret
    key=$(grep '^STRIPE_SECRET_KEY=' .env.local | cut -d= -f2- | tr -d '\r')
    case "$key" in sk_test_*) ;; *) echo "No sk_test_ sandbox key in .env.local; Stripe forwarding skipped." >&2; key="" ;; esac
    if [ -n "$key" ] && [ ! -f "$STATE/stripe.pid" ]; then
      nohup stripe listen --api-key "$key" --events "$STRIPE_EVENTS" \
        --forward-to "http://127.0.0.1:$PORT/api/stripe/webhook" >"$STATE/stripe.log" 2>&1 &
      winpid $! >"$STATE/stripe.pid"
      echo "Stripe sandbox webhooks forwarding to :$PORT."
    fi
  fi
  status
}

status() {
  if stack_up; then echo "Supabase stack: running (API 127.0.0.1:56321, mail http://127.0.0.1:56324)"; else echo "Supabase stack: stopped"; fi
  if app_up; then echo "App:            http://localhost:$PORT"; else echo "App:            stopped"; fi
  if [ -f "$STATE/stripe.pid" ]; then echo "Stripe:         forwarding (log $STATE/stripe.log)"; else echo "Stripe:         not forwarding"; fi
}

stop() {
  stop_recorded stripe
  stop_recorded app
  if [ "${1:-}" != "--keep-db" ]; then
    supabase stop >/dev/null 2>&1 || true
    echo "Supabase stack stopped (data kept; next start resumes it)."
  fi
}

case "${1:-}" in
  start) shift; start "$@" ;;
  stop) shift; stop "$@" ;;
  status) status ;;
  *) sed -n '2,12p' "$0"; exit 2 ;;
esac
