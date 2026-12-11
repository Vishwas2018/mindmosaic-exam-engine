# DEV manual testing guide (Google Cloud Run)

**URL:** https://mindmosaic-dev-486260230021.europe-west9.run.app
**Backend:** Supabase DEV `mfglzabnayacssgertat` only. Stripe **sandbox** only, so no real money moves.
**Readiness:** read `FINAL-MANUAL-TESTING-READINESS.md` first. Some sections below depend on owner steps O1–O4.

## 0. Preconditions

| # | Precondition | Check |
|---|---|---|
| PC1 | Service up | `https://…run.app/api/health` returns `{"status":"ok","commit":"<sha>","environment":"preview","hosted":true}` |
| PC2 | Access key | Open `C:\Users\vishw\.mindmosaic-dev\mm-dev-edge-gate-secret.env` and copy the value after `EDGE_GATE_SECRET=` |
| PC3 | Two browser profiles | Parent in a normal window, student in a second profile or private window, so cookies are not shared |
| PC4 | Accounts | `DEV-TEST-ACCOUNT-GUIDE.md` |
| PC5 | Email tests | A real inbox you can read (`example.com` cannot receive mail), plus owner step O2 (redirect URLs) |

### Getting in

1. Open the URL. You see **"Restricted test environment"**.
2. Paste the access key and press **Continue**. You are returned to the page you asked for. The access lasts 12 hours per browser.
3. Never put the key in a URL, a screenshot or a defect report.

*Negative check:* in a fresh private window, `/parent` shows the restricted page, and `curl https://…/api/parent/children` returns 404.

## 1. Parent (desktop 1440 px, then phone 390 px)

| # | Steps | Expected | Neg/Pos |
|---|---|---|---|
| P1 | `/sign-in` → I'm a parent → manual parent credentials | Family overview shows only this family's children | + |
| P2 | Wrong password ×1 | Generic error; no hint about whether the account exists | − |
| P3 | Children → Add child (Year 3) | Sign-in card shows a login code + PIN; print view shows only that child | + |
| P4 | Reset PIN; archive the new child; try a student sign-in with it; restore it | New PIN shown once; archived child refused; restored child can sign in | +/− |
| P5 | Child → Progress / Learning / Writing / Results | Pages load. A verdict appears only after 2 papers and 8 marks of evidence | + |
| P6 | Pricing → choose a plan → Checkout (sandbox card `4242 4242 4242 4242`, any future date, any CVC) | Returned to the app; plan shows **Active** within about 1 min (webhook) | + (needs O1) |
| P7 | Account → Billing → Manage (portal) → cancel at period end | The app shows it will cancel at the period end | + |
| P8 | Checkout with card `4000 0000 0000 0002` | Declined in Stripe; app plan unchanged | − |
| P9 | Visit `/admin`, `/teacher`, another family's child URL | Redirected or denied; no data shown | − |
| P10 | Sign out, then press Back | `/parent` asks you to sign in again | − |

## 2. Student (Maya desktop, Leo at 390 px)

| # | Steps | Expected | Neg/Pos |
|---|---|---|---|
| S1 | `/student-sign-in` with a wrong code, then a wrong PIN | The same generic message for both | − |
| S2 | Correct code + PIN | My Space | + |
| S3 | Learning Hub → open a lesson | Lesson renders | + |
| S4 | Practice Studio → short untimed practice → submit | Skills read as "Measurement: perimeter", never `num.prod.…`; "No time limit — your time is recorded" | + |
| S5 | Exam Centre → NAPLAN-style Numeracy → answer some → **refresh** mid-paper → submit | Resumes with answers kept; timer shown; results, by-skill bars, review with explanations | + (needs O3) |
| S6 | Look for ICAS-style, AMC-style, Scholarship, Singapore Maths, Writing | Each shows exactly what `/programs` says is open; anything unopened reads "in development" or "coming soon", never "available" | + |
| S7 | Visit `/parent`, `/admin`, `/student/vihaan` | Refused or redirected to `/student` | − |
| S8 | Back as parent | The finished paper shows under that child only | + |

Content note: only **approved** questions are served. A programme with few or no papers is the publication gate working, not a defect. Do not approve or publish anything.

## 3. Teacher

| # | Steps | Expected |
|---|---|---|
| T1 | Sign in with the teacher account → `/teacher` | Classes list loads |
| T2 | Open a class → students | Only students linked to that class are listed |
| T3 | Visit `/parent`, `/admin`, another teacher's class URL | Denied |

## 4. Admin and Admin Review

| # | Steps | Expected |
|---|---|---|
| AD1 | Release Tester account → `/staff/sign-in` → `/admin` | Dashboard loads |
| AD2 | Papers, Questions, Review, Publication | Lists load. **Never approve, publish or withdraw** |
| AD3 | Admin Review → open an item → *Revise* or *Reject* only (never Approve) | Decision recorded; item state updates |
| AD4 | Writing, Support, Activity, Analytics, Operations | Pages load without errors (`/admin/operations` hydration warning #418 is a known minor issue) |
| AD5 | Restricted account → `/admin` | Denied |

## 5. Multi-role (Parent + Admin) and UAT Assistant

| # | Steps | Expected |
|---|---|---|
| M1 | Dual-role account → sign in | Workspace switcher shows Parent and Admin |
| M2 | Switch Parent → Admin | MFA step-up if configured; Admin workspace; header shows the active role |
| M3 | UAT Assistant (floating button) on a Parent page and an Admin page | Opens; the context shows the **active** workspace and role |
| M4 | Write rough defect notes → **Improve** | Rewritten defect (live NVIDIA if O4 is done, otherwise the deterministic rewrite labelled as such) |
| M5 | Attach a screenshot | Redaction applied before save |
| M6 | Save → Export Markdown | `.md` downloads with steps, expected, actual and environment; no secrets, student answers or keys |
| M7 | "Create GitHub issue" | A confirmation gate appears. **Cancel it** (no real issues without approval). Without a token, the Markdown fallback is offered |
| M8 | Restricted account | No UAT Assistant; `/api/uat/session` is refused |

## 6. Authentication email (needs O2 and a readable inbox)

| # | Steps | Expected |
|---|---|---|
| E1 | `/sign-up` with a real address | Confirmation email arrives; the link opens **this Cloud Run URL** (enter the access key if prompted) and confirms |
| E2 | `/auth/forgot` | Reset email arrives; the link opens the reset page on Cloud Run |
| E3 | Set a new password; sign in with the old one | Old password refused; new one accepted |
| E4 | Register 3 accounts within 10 min | No unexpected throttling (custom SMTP) |

## 7. Responsive and accessibility spot checks

At 390, 834 and 1440 px: no horizontal scroll, tap targets ≥ 44 px, and the keyboard Tab order shows a visible focus ring on landing, sign-in, the exam runner and results. Check that the screen reader announces the exam timer and question number.

## 8. Reporting defects

Use the **UAT Assistant** (section 5) for every defect; it is mandatory for beta testing (see `UAT-ASSISTANT-BETA-TESTING.md`). Improve → Save → Export Markdown, and attach the `.md`. Include the URL path (no query string containing secrets), the account role (not its password), the expected and actual result, and the viewport. Severity: **Critical** = data exposure, wrong family/child, payment wrong; **High** = a core journey is blocked; **Medium** = a workaround exists; **Low** = cosmetic.
