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

# Exact OS PID currently listening on $PORT (loopback IPv4/IPv6), if any.
port_listener_pids() {
  if command -v netstat >/dev/null 2>&1 && command -v taskkill >/dev/null 2>&1; then
    {
      MSYS_NO_PATHCONV=1 netstat -ano -p tcp 2>/dev/null
      MSYS_NO_PATHCONV=1 netstat -ano -p tcpv6 2>/dev/null
    } | tr -d '\r' | awk -v p=":$PORT" '
      $4 == "LISTENING" && index($2, p) > 0 {
        sub(/^.*:/, "", $2)
        if ($2 == substr(p, 2) && $5 ~ /^[0-9]+$/ && $5 != "0") print $5
      }
    ' | sort -u
  elif command -v lsof >/dev/null 2>&1; then
    lsof -tiTCP:"$PORT" -sTCP:LISTEN 2>/dev/null | sort -u || true
  fi
}

is_mindmosaic_next_pid() {
  local pid="$1"
  if command -v powershell.exe >/dev/null 2>&1; then
    local cmd
    cmd=$(MSYS_NO_PATHCONV=1 powershell.exe -NoProfile -Command \
      "(Get-CimInstance Win32_Process -Filter 'ProcessId = $pid' -ErrorAction SilentlyContinue).CommandLine" 2>/dev/null | tr -d '\r')
    case "$cmd" in
      *next*start*--port*"$PORT"*|*next*dist*start-server*) return 0 ;;
      *) return 1 ;;
    esac
  elif [ -r "/proc/$pid/cmdline" ]; then
    tr '\0' ' ' <"/proc/$pid/cmdline" | grep -q "next.*start" && return 0
  elif command -v ps >/dev/null 2>&1; then
    ps -p "$pid" -o args= 2>/dev/null | grep -q "next.*start" && return 0
  fi
  return 1
}

kill_tree() {
  local pid="$1"
  [ -n "$pid" ] || return 0
  if command -v taskkill >/dev/null 2>&1; then
    MSYS_NO_PATHCONV=1 taskkill /T /F /PID "$pid" >/dev/null 2>&1 || true
  else
    kill -TERM "-$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null || true
    for _ in 1 2 3 4 5; do kill -0 "$pid" 2>/dev/null || break; sleep 0.2; done
    kill -KILL "-$pid" 2>/dev/null || kill -KILL "$pid" 2>/dev/null || true
  fi
}

stop_recorded() {
  local name="$1" file="$STATE/$1.pid" stopped_any=0
  if [ -f "$file" ]; then
    while IFS= read -r pid; do
      pid="${pid//$'\r'/}"
      [ -n "$pid" ] || continue
      kill_tree "$pid"
      stopped_any=1
    done <"$file"
    rm -f "$file"
  fi

  if [ "$name" = "app" ]; then
    # Also sweep any surviving Next.js child/listener on :$PORT (covers detached Win32 children or missing .pid files).
    for _ in 1 2 3 4 5; do app_up || break; sleep 0.2; done
    if app_up; then
      for lpid in $(port_listener_pids); do
        if is_mindmosaic_next_pid "$lpid"; then
          kill_tree "$lpid"
          stopped_any=1
        fi
      done
      for _ in $(seq 1 15); do app_up || break; sleep 0.2; done
    fi
    if app_up; then
      echo "Warning: port :$PORT is still answering (not owned by manual.sh Next server, or refused to exit)." >&2
      return 1
    fi
  fi

  if [ "$stopped_any" = 1 ]; then
    echo "Stopped $name."
  fi
}

# True while the given (Windows or POSIX) process id is running.
pid_alive() {
  local pid="${1//$'\r'/}"
  [ -n "$pid" ] || return 1
  if command -v tasklist >/dev/null 2>&1; then
    MSYS_NO_PATHCONV=1 tasklist /FI "PID eq $pid" /NH 2>/dev/null | tr -d '\r' | awk -v p="$pid" '$2 == p { f = 1 } END { exit !f }'
  else
    kill -0 "$pid" 2>/dev/null
  fi
}

# How many `stripe listen` processes forward to this app's webhook, whoever started them. Prints a number only.
stripe_listener_count() {
  local n
  if command -v powershell.exe >/dev/null 2>&1; then
    n=$(powershell.exe -NoProfile -Command "@(Get-CimInstance Win32_Process -Filter \"Name='stripe.exe'\" -ErrorAction SilentlyContinue | Where-Object { \$_.CommandLine -like '*listen*127.0.0.1:${PORT}/api/stripe/webhook*' }).Count" 2>/dev/null | tr -d '\r')
  else
    n=$(pgrep -fc "stripe listen.*127.0.0.1:${PORT}/api/stripe/webhook" 2>/dev/null || true)
  fi
  case "$n" in '' | *[!0-9]*) echo 0 ;; *) echo "$n" ;; esac
}

# HTTP status of an unsigned POST to the webhook: 400 = secret configured (signature rejected), 503 = no secret.
webhook_status() {
  curl -s -o /dev/null -w '%{http_code}' --max-time 5 -X POST "http://127.0.0.1:$PORT/api/stripe/webhook" -d '{}' 2>/dev/null || true
}

# Never let a webhook signing secret reach the log file (stripe listen prints it on start).
redact_secrets() { sed -u -E 's/whsec_[A-Za-z0-9]+/whsec_[REDACTED]/g; s/(sk|rk)_(test|live)_[A-Za-z0-9]+/\1_\2_[REDACTED]/g'; }

app_up() { curl -fsS -o /dev/null --max-time 3 "http://127.0.0.1:$PORT/api/health" 2>/dev/null; }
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

  # The UAT Assistant is mandatory for manual beta testing. Older local .env.local files predate the flag; add it and
  # rebuild, because the flag is also read at build time (microphone Permissions-Policy for voice dictation).
  if ! grep -q '^MM_UAT_ASSISTANT_ENABLED=' .env.local; then
    printf '\n# UAT Assistant (mandatory for manual beta testing)\nMM_UAT_ASSISTANT_ENABLED=1\n' >> .env.local
    echo "Enabled the UAT Assistant in .env.local; rebuilding so the build picks it up."
    build=1
  fi

  # Forwarded webhooks are rejected (503) unless the app has the forwarder's signing secret, and the app reads it
  # at start-up. Fetch it once into .env.local: the key travels in the environment, and neither value is printed.
  if [ "$stripe" = 1 ] && ! grep -q '^STRIPE_WEBHOOK_SECRET=whsec_' .env.local; then
    local skey whsec
    skey=$(grep '^STRIPE_SECRET_KEY=' .env.local | cut -d= -f2- | tr -d '\r')
    case "$skey" in
      sk_test_*)
        whsec=$(STRIPE_API_KEY="$skey" stripe listen --print-secret 2>/dev/null | tr -d '\r\n' || true)
        case "$whsec" in
          whsec_*)
            sed -i '/^STRIPE_WEBHOOK_SECRET=/d' .env.local
            printf '\n# Stripe sandbox webhook signing secret (stripe listen --print-secret)\nSTRIPE_WEBHOOK_SECRET=%s\n' "$whsec" >>.env.local
            echo "Added the Stripe sandbox webhook signing secret to .env.local." ;;
          *) echo "Could not read the Stripe webhook signing secret; forwarded events will be rejected (503)." >&2 ;;
        esac ;;
    esac
  fi

  if [ "$build" = 1 ] || [ ! -f .next/BUILD_ID ]; then npm run build; fi

  if app_up; then
    echo "App already answering on :$PORT."
  else
    local git_sha
    git_sha=$(git rev-parse --short=12 HEAD 2>/dev/null || echo "unknown")
    # Invoke node + next directly (not via nohup/npm wrappers) so $! is the actual Node process on Windows Git Bash.
    MM_GIT_SHA="$git_sha" node ./node_modules/next/dist/bin/next start \
      --hostname 127.0.0.1 --port "$PORT" --keepAliveTimeout 120000 \
      </dev/null >"$STATE/app.log" 2>&1 &
    local bg_pid=$!
    local os_pid
    os_pid=$(winpid "$bg_pid")
    disown "$bg_pid" 2>/dev/null || true
    printf '%s\n' "$os_pid" >"$STATE/app.pid"
    for _ in $(seq 1 60); do app_up && break; sleep 1; done
    if ! app_up; then
      kill_tree "$os_pid"
      rm -f "$STATE/app.pid"
      echo "App did not come up; see $STATE/app.log" >&2
      exit 4
    fi
    { printf '%s\n' "$os_pid"; port_listener_pids; } | awk 'NF' | sort -u >"$STATE/app.pid"
    echo "App started."
  fi

  if [ "$stripe" = 1 ]; then
    local key
    key=$(grep '^STRIPE_SECRET_KEY=' .env.local | cut -d= -f2- | tr -d '\r')
    case "$key" in sk_test_*) ;; *) echo "No sk_test_ sandbox key in .env.local; Stripe forwarding skipped." >&2; key="" ;; esac
    # A pid file whose process has gone is stale: drop it so a new forwarder can start.
    if [ -f "$STATE/stripe.pid" ] && ! pid_alive "$(cat "$STATE/stripe.pid")"; then rm -f "$STATE/stripe.pid"; fi
    if [ -n "$key" ] && [ ! -f "$STATE/stripe.pid" ] && [ "$(stripe_listener_count)" != 0 ]; then
      echo "A stripe listen for :$PORT is already running but was not started by this script; not starting a second one." >&2
      key=""
    fi
    if [ -n "$key" ] && [ ! -f "$STATE/stripe.pid" ]; then
      # The key goes in the environment, never as --api-key, so it does not appear in process listings.
      STRIPE_API_KEY="$key" stripe listen --events "$STRIPE_EVENTS" \
        --forward-to "http://127.0.0.1:$PORT/api/stripe/webhook" </dev/null > >(redact_secrets >"$STATE/stripe.log") 2>&1 &
      local stripe_bg=$!
      winpid "$stripe_bg" >"$STATE/stripe.pid"
      disown "$stripe_bg" 2>/dev/null || true
      echo "Stripe sandbox webhooks forwarding to :$PORT."
    fi
  fi
  status
}

status() {
  if stack_up; then echo "Supabase stack: running (API 127.0.0.1:56321, mail http://127.0.0.1:56324)"; else echo "Supabase stack: stopped"; fi
  if app_up; then echo "App:            http://localhost:$PORT"; else echo "App:            stopped"; fi
  # Report forwarding from what is actually running and what the app answers, never from the pid file alone.
  local listeners hook recorded=""
  listeners=$(stripe_listener_count)
  if [ -f "$STATE/stripe.pid" ]; then
    if pid_alive "$(cat "$STATE/stripe.pid")"; then recorded="started by manual.sh"; else recorded="stale pid file"; fi
  fi
  if [ "$listeners" = 0 ]; then
    echo "Stripe:         not forwarding${recorded:+ ($recorded)}"
  elif ! app_up; then
    echo "Stripe:         $listeners listener(s) running but the app is down"
  else
    hook=$(webhook_status)
    case "$hook" in
      400) echo "Stripe:         forwarding, webhook ready ($listeners listener(s)${recorded:+, $recorded}; log $STATE/stripe.log)" ;;
      503) echo "Stripe:         listener running but the app has no STRIPE_WEBHOOK_SECRET, so events are rejected (503). Run: manual.sh stop --keep-db && manual.sh start --stripe" ;;
      *) echo "Stripe:         listener running; webhook answered HTTP ${hook:-none}" ;;
    esac
  fi
  if [ "$listeners" -gt 1 ]; then echo "Warning:        $listeners stripe listeners forward to :$PORT, so each event is delivered more than once." >&2; fi
  if grep -q '^MM_UAT_ASSISTANT_ENABLED=1' .env.local 2>/dev/null; then
    local ai="local fallback only (no NVIDIA key)"
    grep -q '^NVIDIA_API_KEY=.' .env.local 2>/dev/null && ai="NVIDIA NIM configured"
    echo "UAT Assistant:  enabled — sign in as admin@e2e.mindmosaic.local, then use Report Issue (AI: $ai)"
  else
    echo "UAT Assistant:  DISABLED (MM_UAT_ASSISTANT_ENABLED missing; run: manual.sh start --build)"
  fi
}

stop() {
  local app_rc=0
  stop_recorded stripe
  stop_recorded app || app_rc=$?
  if [ "${1:-}" != "--keep-db" ]; then
    supabase stop >/dev/null 2>&1 || true
    echo "Supabase stack stopped (data kept; next start resumes it)."
  fi
  return "$app_rc"
}

case "${1:-}" in
  start) shift; start "$@" ;;
  stop) shift; stop "$@" ;;
  status) status ;;
  *) sed -n '2,12p' "$0"; exit 2 ;;
esac
