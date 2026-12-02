# Local manual testing checklist (localhost)

**URL:** http://localhost:3000 · **Mail catcher:** http://127.0.0.1:56324 · **Backend:** local Supabase Docker stack
only (no DEV, no PROD) · **Stripe:** sandbox only, no real money.

Environment set-up and the full fixture list: `LOCAL-DEV-ENVIRONMENT.md`. Hosted-only checks are listed at the end
and are **not** expected to pass locally.

## 0. Start, stop, reset

```bash
bash scripts/local-dev/manual.sh start --stripe   # stack + app (+ Stripe sandbox webhook forwarding)
bash scripts/local-dev/manual.sh status
bash scripts/local-dev/manual.sh stop             # stops app, forwarder and stack; local data is kept
bash scripts/local-dev/setup.sh                   # full reset + reseed (wipes everything you created)
```

`manual.sh` runs no test runner, watcher or dev server: only the Supabase containers (≈450 MB), one `next start`
(≈300–500 MB) and, with `--stripe`, the Stripe CLI. Fixture trials last 7 days from the last `setup.sh`; re-run it if
a trial household starts landing on `/billing`.

With `--stripe`, `manual.sh` fetches the webhook signing secret into `.env.local` if it is missing and passes the
sandbox key to `stripe listen` through the environment (never on the command line). `status` reports Stripe from the
running listener and the app's answer: `forwarding, webhook ready` is the only healthy state; a `503` line means the
app has no signing secret. If a key was ever exposed, follow `docs/security/STRIPE-SANDBOX-KEY-ROTATION.md`.

Use two browser profiles (or a normal and a private window) so parent and student cookies are not shared.

**UAT Assistant gate (mandatory before testing):** `manual.sh status` prints `UAT Assistant:  enabled`; signed in as
`admin@e2e.mindmosaic.local`, the **Report Issue** bar shows on every page. Every defect is filed through it. Full
instructions: `UAT-ASSISTANT-BETA-TESTING.md`. Defects live in the browser profile that filed them; export JSON at the
end of each session.

## 1. Accounts

Password for every adult: `Fixture-Password-123!` · PIN for every student: `194728` (local-only values).

| Role | Login | Notes |
|---|---|---|
| Parent, no children | `parent-no-children@e2e.mindmosaic.local` | Onboarding; 7-day trial |
| Parent, one child | `parent-one-child@e2e.mindmosaic.local` | Child E2STUD01; trial |
| Parent, two children | `parent-multi-children@e2e.mindmosaic.local` | E2STUD02, E2STUD03; trial |
| Parent, **paid** (Family monthly) | `household-active-premium@e2e.mindmosaic.local` | Child **E2SUBS01** |
| Parent, trial expired | `household-expired@e2e.mindmosaic.local` | Should be sent to `/billing` |
| Parent + Admin | `parent-admin-dual@e2e.mindmosaic.local` | Workspace switcher |
| Teacher, no students | `teacher-no-students@e2e.mindmosaic.local` | Empty class |
| Teacher, with students | `teacher-with-students@e2e.mindmosaic.local` | Fixture class |
| Admin | `admin@e2e.mindmosaic.local` via `/staff/sign-in` | |
| Students | `/student-sign-in`: E2STUD01 (no attempts), E2STUD02 (one completed), E2STUD03, **E2SUBS01 (paid household)** | |

Tick each row: **P** pass, **F** fail (report it, §8), **B** blocked.

## 2. Public and authentication

| # | Steps | Expected | ✓ |
|---|---|---|---|
| A1 | `/`, `/pricing`, `/programs`, `/about`, `/help` at 390 and 1440 px | Load, no horizontal scroll, no console errors | |
| A2 | `/sign-in` with a wrong password | Generic error; does not reveal whether the account exists | |
| A3 | `/sign-up` with a new address (any `@example.test`) | Confirmation email in Mailpit; its link confirms and signs in | |
| A4 | `/auth/forgot` for a fixture parent | Reset email in Mailpit; new password works, old one refused | |
| A5 | Sign out, press Back | Protected page asks to sign in again | |
| A6 | `/student-sign-in` with a wrong code, then a wrong PIN | Same generic message for both | |

## 3. Parent

| # | Steps | Expected | ✓ |
|---|---|---|---|
| P1 | `parent-no-children` signs in | Onboarding / add-a-child prompt | |
| P2 | Add a child (Year 3) | Login code + PIN shown once; print view shows only that child | |
| P3 | Reset that child's PIN; archive; try student sign-in; restore; sign in | New PIN once; archived child refused; restored child signs in | |
| P4 | `parent-multi-children` → switch child | Only this family's children; data changes with the selected child | |
| P5 | Child → Progress / Learning / Writing / Results | Pages load. A verdict appears only after 2 papers and 8 marks of evidence | |
| P6 | Curriculum explorer | Loads; nothing labelled "available" that `/programs` calls in development | |
| P7 | `household-expired` signs in | Sent to `/billing`, plan options shown | |
| P8 | (`--stripe`) `parent-one-child` → Pricing → choose a plan → card `4242 4242 4242 4242`, any future date, any CVC | Back in the app; plan shows **Active** within about a minute | |
| P9 | (`--stripe`) Same, card `4000 0000 0000 0002` | Declined by Stripe; plan unchanged | |
| P10 | Billing → Manage → cancel at period end | App shows it will cancel at period end | |
| P11 | Visit `/admin`, `/teacher`, another family's child URL | Denied or redirected; no data | |

## 4. Student

| # | Steps | Expected | ✓ |
|---|---|---|---|
| S1 | **E2SUBS01** signs in | My Space | |
| S2 | Exam Centre → NAPLAN-style Numeracy → start | Paper starts; "Question 1 of N"; timer if timed | |
| S3 | Answer several, flag one, **refresh** mid-paper | Resumes with answers and flag kept | |
| S4 | Submit → confirm | Results page: score, by-skill bars, review with explanations | |
| S5 | Practice Studio → year → NAPLAN-style → subject → strand → 10 questions, untimed → Start → finish | Skills read as words (e.g. "Measurement: perimeter"), never `num.prod.…` | |
| S6 | Learning Hub → open a lesson | Lesson renders | |
| S7 | E2STUD01 (trial household) repeats S2–S4 | Same as E2SUBS01 while the trial is live | |
| S8 | E2STUD02 | The earlier completed attempt appears in results | |
| S9 | ICAS, AMC, Scholarship, Singapore Maths, Writing entries | Each matches `/programs`; unopened items read "in development"/"coming soon" | |
| S10 | Visit `/parent`, `/admin`, `/teacher` | Refused or sent back to `/student` | |
| S11 | Back as the parent | The finished paper appears under that child only | |

## 5. Teacher

| # | Steps | Expected | ✓ |
|---|---|---|---|
| T1 | `teacher-with-students` → `/teacher` | Fixture class with its students only | |
| T2 | `teacher-no-students` | Empty class, honest empty state | |
| T3 | Visit `/parent`, `/admin`, the other teacher's class URL | Denied | |

## 6. Admin and content governance

| # | Steps | Expected | ✓ |
|---|---|---|---|
| AD1 | `admin@…` via `/staff/sign-in` → `/admin` | Dashboard | |
| AD2 | Papers, Questions, Review, Publication, Writing, Support, Activity, Analytics, Operations | All load (`/admin/operations` hydration warning #418 is known) | |
| AD3 | Admin Review → open an item → **Revise** or **Reject** | Decision recorded and listed (append-only; `setup.sh` resets) | |
| AD4 | Publication → look up an unknown question id | Clear "not found", no crash | |
| AD5 | As a parent or student, request an admin page or admin API | Denied | |

## 7. Multi-role and UAT Assistant

| # | Steps | Expected | ✓ |
|---|---|---|---|
| M1 | `parent-admin-dual` signs in | Switcher shows Parent and Admin | |
| M2 | Switch to Admin | Admin workspace; header shows the active role (global MFA is off) | |
| M3 | UAT Assistant on a Parent page and an Admin page | Context shows the **active** role | |
| M4 | Rough note → Improve | Deterministic rewrite, labelled as such (no NVIDIA key locally) | |
| M5 | Attach a screenshot → Save → Export Markdown | Redacted image; `.md` has steps/expected/actual/environment, no secrets | |
| M6 | "Create GitHub issue" | Confirmation gate with the public-repository warning appears → **Cancel** | |
| M7 | Open a missing page (e.g. `/parent/does-not-exist?child=1`), then **Report Issue** | Console & network evidence lists the HTTP 404 as `/parent/does-not-exist?child=…`; the saved defect and `.md` include it | |
| M8 | Leave a report half-written, close the browser, reopen | Notes and selected element are restored from the draft | |

## 8. Accessibility and responsive spot checks

At 390, 834 and 1440 px on landing, sign-in, exam runner and results: no horizontal scroll, tap targets ≥ 44 px,
visible focus ring when tabbing, timer and question number announced by a screen reader.

## 9. Reporting defects

Use the UAT Assistant for **every** defect (mandatory; see `UAT-ASSISTANT-BETA-TESTING.md`) and attach the exported `.md`. Include path, role (not password), expected, actual,
viewport. Severity: **Critical** data exposure / wrong child / wrong payment state · **High** core journey blocked ·
**Medium** workaround exists · **Low** cosmetic.

## Not testable on localhost (hosted environment needed)

Real SMTP delivery and DEV redirect URLs; Stripe delivering to a public endpoint (retries, dashboard secret); edge
gate, TLS, Secure cookies and proxy headers; cold start and memory limits; DEV data and the DEV exam write path; live
NVIDIA rewrite. Tracked in `BETA-READINESS-LOCAL-2026-11-30.md` §4 and `docs/hosting/ORACLE-ARM64-ACCEPTANCE.md`.
