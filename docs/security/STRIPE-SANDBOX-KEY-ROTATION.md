# Rotating the Stripe sandbox secret key

**When:** a Stripe secret key (`sk_test_…`) has appeared anywhere outside `.env.local` or a secret store: a process
listing, a terminal transcript, an agent's tool output, a log or a screenshot. Until 2026-12-02 `manual.sh` started
`stripe listen --api-key <key>`, which put the sandbox key on the process command line where any process listing
(including an AI agent's tool output) could read it. `manual.sh` now passes the key through the `STRIPE_API_KEY`
environment variable and redacts `whsec_`/`sk_` values from its Stripe log.

Scope: **sandbox (test mode) only**. No real money can move with a test key, but a leaked test key still lets anyone
read and change the sandbox account's customers, products and webhooks. Production keys are out of scope and are only
handled by the owner.

## Rules

- Never paste the old or new key into a chat, an agent prompt, an issue, a PR or a commit.
- Never type the key as a command argument. The commands below read it with `read -s` (no echo, not in history).
- Do this yourself in a terminal; an agent must not perform the Dashboard step.

## 1. Roll the key in the Stripe Dashboard (owner)

1. Sign in to the Stripe Dashboard and switch to the **sandbox / test mode** account used for local testing.
2. **Developers → API keys → Secret key → ⋯ → Rotate key** (Stripe calls this "roll").
3. Set **Expiration: Now** so the exposed key stops working immediately.
4. Reveal the new key once and keep the tab open for step 2. Do not save it anywhere else.

## 2. Replace the key in every local `.env.local` that held the old one

Run in Git Bash. It finds files that contain the *old* key without printing it, then writes the new key in place.

```bash
ROOTS=(/c/tmp "$HOME/Vish")                      # folders that hold your worktrees; adjust if needed
read -rsp "Old sk_test key: " OLD; echo
read -rsp "New sk_test key: " NEW; echo
if [[ "$OLD" =~ ^sk_test_[A-Za-z0-9]+$ && "$NEW" =~ ^sk_test_[A-Za-z0-9]+$ && "$OLD" != "$NEW" ]]; then
  mapfile -t FILES < <(grep -rlsF --include=.env.local "STRIPE_SECRET_KEY=$OLD" "${ROOTS[@]}" 2>/dev/null)
  echo "Files to update: ${#FILES[@]}"           # a count only, no values
  for f in "${FILES[@]}"; do sed -i "s/^STRIPE_SECRET_KEY=$OLD\$/STRIPE_SECRET_KEY=$NEW/" "$f"; done
  echo "Files still holding the old key: $(grep -rlsF --include=.env.local "$OLD" "${ROOTS[@]}" 2>/dev/null | wc -l)"  # expect 0
else
  echo "Both values must be different sk_test_ keys; nothing changed."
fi
unset OLD NEW FILES
```

If the same sandbox key is also stored in a hosted secret store (Cloud Run Secret Manager `stripe-secret-key`, Vercel
DEV environment variables, GitHub Actions secrets), update it there through that provider's console. Compare by
fingerprint, never by value, for example `printf %s "$KEY" | sha256sum | cut -c1-10`.

## 3. Refresh the local webhook signing secret and restart

The `stripe listen` signing secret can change with the key. Removing it lets `manual.sh` fetch the current one.

```bash
cd <authoritative local testing worktree>
bash scripts/local-dev/manual.sh stop --keep-db        # keeps the database
sed -i '/^STRIPE_WEBHOOK_SECRET=/d' .env.local
bash scripts/local-dev/manual.sh start --stripe        # fetches the secret, starts the app and the forwarder
bash scripts/local-dev/manual.sh status                # expect: "Stripe: forwarding, webhook ready"
```

## 4. Verify

- `manual.sh status` reports `forwarding, webhook ready` (the app answers 400 to an unsigned POST, not 503).
- The listener's command line has no key:
  `powershell -c "(Get-CimInstance Win32_Process -Filter \"Name='stripe.exe'\").CommandLine -match 'sk_'"` prints `False`.
- A sandbox event is delivered: `STRIPE_API_KEY=… stripe trigger customer.subscription.created` (enter the key via
  `read -rsp` as above), then `grep '<--' /tmp/mindmosaic-manual/stripe.log | tail -2` shows `[200]`.
- In the Dashboard, the old key is listed as expired.

Old transcripts or tool logs that captured the previous key are harmless once it has expired; no need to edit them.
