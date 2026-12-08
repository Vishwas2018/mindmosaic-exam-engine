# Vihaan daily sessions: release status and owner actions

Written 9 December 2026. Everything below was checked from the build environment, which has **no GitHub
push permission, no Google Cloud credentials and no DEV database credentials**. Those three things block
the release; the owner steps unblock them. Nothing here was worked around.

## 1. What is blocked, and the evidence

| Blocker | Evidence | Needed from the owner |
|---|---|---|
| GitHub push refused | `git push -u origin claude/mindmosaic-scholarship-readiness-2k8gg4` returns HTTP 403. The Claude GitHub App is not installed for this repository (or its access was revoked). | Step A |
| Cloud Run DEV unhealthy | `/api/health` on the DEV URL answered HTTP 500 when probed. The cause cannot be read without Cloud Run logs. | Step B |
| `EXAM_WRITE_DB_URL` not loaded | The runbook (section 6) says exam starts fail with `not_configured` until owner step O3 loads this secret. It cannot be set from here, and its value must never be sent through chat. | Step C |
| No hosted student journey | Requires the three items above, plus the edge-gate key. | Steps D and E |

## 2. Owner steps, in order (about 20 minutes)

### Step A: restore GitHub access so the two local commits can be pushed

1. Open GitHub → profile photo → **Settings** → **Applications** → **Installed GitHub Apps** → **Claude** →
   **Configure**. (Direct link: github.com/apps/claude/installations/select_target.)
2. Under **Repository access** choose **Only select repositories** and make sure
   `Vishwas2018/mindmosaic-exam-engine` is ticked. Press **Save**.
3. In Claude: **Settings** → **Connectors** → **GitHub** → reconnect (organisation link from the session
   banner: claude.ai/connect-github).
4. Tell Claude to push. The branch is `claude/mindmosaic-scholarship-readiness-2k8gg4`; it holds commit
   `f9bf6d1` (autosave, resume, solutions after submit) and `f14d57e` (daily learning session) plus the
   later work. Then open the pull request **into `dev`** (never `main`).

### Step B: restore Cloud Run DEV

1. Google Cloud Console → project **mindmosaic-dev** → **Cloud Run** → **mindmosaic-dev** → **Logs**.
2. Filter `severity>=ERROR` for the last hour and read the first error. Match it to
   `docs/cloudrun/DEV-OPERATIONS-RUNBOOK.md` section 6:
   - `Billing disabled. Shutting down instance.` → **Cloud Run** → overview → raise or lift the spend cap
     (recovery can take up to an hour).
   - 503 on every route except health → the edge-gate secret is missing or too short.
3. If the latest revision is bad: **Revisions** tab → pick the last good revision → **Manage traffic** →
   100% → Save (same as the rollback command in section 3 of the runbook).

### Step C: configure `EXAM_WRITE_DB_URL` securely

The value is the DEV pooler connection string for the role `mindmosaic_exam_writer`. It is a password:
never paste it into chat, a ticket, a pull request or a file in the repository.

1. Supabase dashboard → project **mfglzabnayacssgertat** (DEV only; never the production project) →
   **Project Settings** → **Database** → **Connection string** → **Transaction pooler**. Use role
   `mindmosaic_exam_writer` (its password was set when the role was created; reset it here if unknown).
2. On your own computer, add the line `EXAM_WRITE_DB_URL=<that string>` to
   `C:\Users\vishw\.mindmosaic-dev\cloudrun.vars` (untracked) and run:
   `node deploy/cloudrun/load-secret.mjs EXAM_WRITE_DB_URL mm-dev-exam-write-db-url <env-file>`.
   This loads it into Secret Manager without printing it.
3. Redeploy so the revision reads it: run the three commands in runbook section 2 (`render-service.mjs`
   then `gcloud run services replace`). Use `OPTIONAL=exam-writer` only if the secret is still absent.

### Step D: check the allowlists (nothing to add if these are already right)

- **Student:** the environment variable `VISHAAN_SCHOLARSHIP_PREP_ALLOWED_USER_IDS` must contain Vihaan's
  Supabase **auth user id**. Find it in Supabase → **Authentication** → **Users** → Vihaan's row → **UID**.
  It is rendered into the service from `cloudrun.vars` (section 2 of the runbook). `VISHAAN_SCHOLARSHIP_PREP_ENABLED=1`
  and `VISHAAN_SCHOLARSHIP_PREP_SUPABASE_REF=mfglzabnayacssgertat` are already in `deploy/cloudrun/service.yaml`.
- **Parent:** there is no separate parent list. A parent is allowed when they are linked to an allowlisted
  child in `parent_children`. Check in Supabase → **Table Editor** → `parent_children` → one row with the
  parent's id and Vihaan's id. A parent whose own id is on the list is also allowed, but only with a linked child.
- A user not on the list is refused in the page and in the API (covered by the E2E spec).

### Step E: deploy and validate the hosted site

1. After the pull request is merged into `dev`, **Actions** → **Deploy DEV to Cloud Run** runs on its own
   (runbook section 1). Its smoke test checks `/api/health` shows the new commit.
2. Open `https://mindmosaic-dev-486260230021.europe-west9.run.app`, enter the edge-gate key on the
   "Restricted test environment" page (key file: `mm-dev-edge-gate-secret.env`; never put it in a URL).
3. **Use a test account, not Vihaan's.** Sign in as the fixture/test student that is on the allowlist, and
   open `/student/vihaan/today?e2e=1`. The `?e2e=1` flag marks everything saved as synthetic, so it never
   counts towards Vihaan's day number or history. Do not open the real session with Vihaan's login until he
   starts it: opening the page does not save anything, but finishing a step does.
4. Walk the journey: dashboard card → welcome → revision → lesson → guided → timed → writing lesson →
   writing → summary. Reload part-way; it must resume. Confirm the day only moves on after the last step.
5. Then Vihaan signs in and starts Today's Learning Session.

## 3. Hosted evidence collected so far

None. The hosted portal was **not** reachable (HTTP 500 on `/api/health`), and nothing has been deployed
from this work. Do not treat the local evidence as proof that the hosted site works.

## 4. Regression failures seen locally, and their causes

| Failure | Root cause (confirmed) | Fix |
|---|---|---|
| `test:rls` resolution-rule and writing-parent-marking (7 tests) | The suite assumes only its own fixture rows. Leftover `exam_sessions`/`writing_attempts` from the auth E2E run in the same local database inflated counts (9 vs 4). After clearing them, 41 files / 654 tests passed. | Run `test:rls` on a freshly reset database, before `test:e2e:auth`. |
| 29 anonymous `test:e2e` failures | The anonymous config expects an unconfigured Supabase, but the local `.env.local` written by `scripts/local-dev/setup.sh` configures one. With `.env.local` moved aside, all 412 passed. | Run the anonymous suite without `.env.local`. |
| `admin-review-decisions-isolated` | It reviews the last draft in the list; once that draft already has a recorded (append-only) decision the reviewer form no longer appears. Passes on a fresh database, fails on a reused one. | Reset the database before this spec. |

None of the three was caused by the daily-session work, and no assertion was weakened.
