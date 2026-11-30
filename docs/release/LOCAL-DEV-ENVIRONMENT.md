# Local DEV environment for manual testing (2026-11-30)

A complete MindMosaic environment that runs on one Windows workstation with **no hosting, no paid service and no
DEV/PROD credential**. It is the fallback while Cloud Run is paused by its $0 spend cap and Vercel is blocked.

## What runs where

| Component | Local | Notes |
|---|---|---|
| App | `next start` production build, **http://localhost:3000** | Same build the E2E suites test |
| Database, Auth, PostgREST | Supabase CLI Docker stack, `127.0.0.1:56321` (API) / `56322` (Postgres) | All 57 migrations applied fresh (`supabase db reset --local`) |
| Exam write path (`EXAM_WRITE_DB_URL`) | Local `mindmosaic_exam_writer` role, password set by `npm run exam-writer:bootstrap` | Local-only, deliberately obvious value; same as CI. DEV value is **not** needed |
| Scoring role (`SCORING_DB_URL`) | Local `mindmosaic_scoring` role (`npm run scoring:bootstrap`) | Same as CI |
| Email (sign-up confirmation, recovery) | Mailpit, **http://127.0.0.1:56324** | Every auth email lands here; no SMTP provider involved |
| Stripe | Sandbox account `acct_1StznKDtPH5dvWkm` (test key), webhooks forwarded by `stripe listen` | Sandbox only; no real money |
| UAT Assistant AI rewrite | Deterministic fallback | Live NVIDIA rewrite needs an owner-supplied key (see below) |

Production Supabase (`uermhsptduikehuyceiz`) and DEV Supabase (`mfglzabnayacssgertat`) are not contacted.

## Start it

```bash
bash scripts/local-dev/setup.sh          # restart stack from current config, reset DB, bootstrap roles, seed fixtures
npm run build
npm run start -- --hostname 127.0.0.1 --port 3000
# optional, for billing: forward sandbox webhooks to the local app
stripe listen --api-key "$(grep ^STRIPE_SECRET_KEY= .env.local | cut -d= -f2-)" \
  --forward-to http://127.0.0.1:3000/api/stripe/webhook
```

`setup.sh` refuses to overwrite a `.env.local` it did not write, so a hosted credential file is never clobbered.
For billing, append to `.env.local`: the four `STRIPE_PRICE_*` sandbox price ids and
`STRIPE_WEBHOOK_SECRET=<output of stripe listen --print-secret>`.

Reset to a clean state between rounds: re-run `setup.sh` (it reseeds every fixture). Admin review decisions are
append-only, so re-running E2E or a review round without a reset leaves earlier decisions in place.

## Test accounts (local fixtures, not real people)

All parent, teacher and admin fixtures share password `Fixture-Password-123!`; all students share PIN `194728`.
These are local-only values published in `.env.e2e.local.example`; they do not exist on DEV or PROD.

| Role | Sign in at | Login |
|---|---|---|
| Parent, no children (onboarding) | `/sign-in` | `parent-no-children@e2e.mindmosaic.local` |
| Parent, one child | `/sign-in` | `parent-one-child@e2e.mindmosaic.local` |
| Parent, several children | `/sign-in` | `parent-multi-children@e2e.mindmosaic.local` |
| Parent, active premium | `/sign-in` | `household-active-premium@e2e.mindmosaic.local` |
| Parent, expired subscription | `/sign-in` | `household-expired@e2e.mindmosaic.local` |
| Parent + Admin (dual role) | `/sign-in` or `/staff/sign-in` | `parent-admin-dual@e2e.mindmosaic.local` |
| Student, no attempts | `/student-sign-in` | code `E2STUD01`, PIN `194728` |
| Student, completed attempt | `/student-sign-in` | code `E2STUD02`, PIN `194728` |
| Student, second child | `/student-sign-in` | code `E2STUD03`, PIN `194728` |
| Teacher, no students | `/sign-in` | `teacher-no-students@e2e.mindmosaic.local` |
| Teacher, with students | `/sign-in` | `teacher-with-students@e2e.mindmosaic.local` |
| Admin | `/staff/sign-in` | `admin@e2e.mindmosaic.local` |

New sign-ups work too: the confirmation email arrives in Mailpit.

Global mandatory MFA is **off** (`security_settings.require_admin_mfa = false`, the migration default). The MFA step-up flow
is exercised by the E2E suite, which switches it on for one test and back off.

## Not covered locally (needs a hosted environment)

See `BETA-READINESS-LOCAL-2026-11-30.md` §4 for the list. In short: real SMTP delivery and DEV redirect URLs,
Stripe webhooks delivered by Stripe to a public URL, platform headers and TLS (edge gate, trusted proxy hops,
Secure cookies), cold starts and spend caps, and the hosted Playwright suites, which are bound to DEV Supabase
by design.
