# Admin Portal and Content Readiness Audit — 2026-12-07

| Field | Value |
|---|---|
| Mode | Read-only audit. No application code, database rows, schemas, approvals or deployments were changed. |
| Repository | `origin/dev` at **e464e6c3** (Merge PR #176), audited from a clean detached worktree |
| Database | **DEV Supabase `mfglzabnayacssgertat`**, read-only `select`/`count` queries only. PROD (`uermhsptduikehuyceiz`) was not touched. Local Supabase (Docker) was down. |
| Evidence folder | `C:/tmp/mindmosaic-admin-audit-2026-12-07/` (probe scripts, logs, raw counts) |
| Legend | **[V]** verified by running something in this audit · **[C]** verified by reading code/config · **[CI]** CI run on e464e6c3 · **[P]** prior audit on the same commit, not re-run · **[A]** assumption · **[R]** recommendation |

---

## 1. Executive summary

1. **An Admin Portal exists** (`/admin`, 14 pages) with a working staff sign-in (`/staff/sign-in`), a role model based on `user_roles` grants, optional MFA step-up, and database-enforced `is_admin()`. CI proves 20 admin and role E2E scenarios on this commit. [CI]
2. **The portal is a review console, not a publishing console.** Approving a question in the portal writes a row to `admin_draft_review_decisions`. It **does not publish**. Students are served only from questions with JSON approval files committed to Git (`content/publication-approvals/`). Getting from a portal decision to a served question needs a CLI export, a CLI record step, a pull request, a merge and a deploy. [C]
3. **Portal approval only covers 2 draft banks** (Scholarship Y6 core, 160 items; Vihaan Scholarship, about 200 items). The **1,471 unapproved questions in the main authored bank** (NAPLAN, ICAS) **cannot be approved in the portal**. They need the `content:review-sheet` → `content:record-approvals` CLI and Git. [C]
4. **No bulk approve or reject, no question editing, no programme approval, publish, unpublish or archive** exists in the UI. Programme gate modes are source code. [C]
5. **Content position:** 1,601 authored questions, **130 human-approved, 129 served** on a deployed (enforce-mode) build (1 approved item is withdrawn). That is 8.1%. Under the deployed gate the servable programmes are NAPLAN Y3 Numeracy (full paper), NAPLAN Y5 Numeracy (40-item module, 2 short of a paper), AMC Y3 (26-item module) and AMC Y5 (27-item module). ICAS, NAPLAN Reading/Language, Scholarship, Vihaan, Singapore and all writing serve **0**. [V]
6. **DEV has never recorded a portal review decision** (0 rows in both decision tables). The MFA switch is **off**, and **none of the 3 active admins has an MFA factor**. [V]
7. **P0 security finding [V]:** a build without Supabase environment variables (or a hosted build that loses them) serves **every admin page, including full answer keys, to anonymous visitors** with HTTP 200 and the label "Authorized Admin". Nothing blocks a deployed build from starting without those variables. Only `/admin/review` fails closed, and that is the only route the guest E2E covers.
8. **Hosted availability:** no hosted environment could be confirmed live. Vercel is blocked at account level and Cloud Run DEV is paused [P]. PROD is off-limits. "Live" in this report therefore means *servable by a deployed (enforce-mode) build of e464e6c3*.

**Bottom line.** You can sign in and review Scholarship drafts today (locally). You cannot yet run content operations end-to-end from the portal: approving the main bank, bulk actions, publishing and unpublishing all need CLI, Git and a deploy.

---

## 2. Admin login and access guide

### 2.1 Facts

| Item | Status | Evidence |
|---|---|---|
| Admin login URL | **`/staff/sign-in`** → redirects to `/admin` (or a safe `?next=/admin/...`) | `src/app/staff/sign-in/page.tsx` [C]; CI "staff sign-in: dedicated entry, no sign-up or role self-selection, generic failure, routes to Admin" [CI] |
| MFA step-up page | `/staff/mfa` (used only when `security_settings.require_admin_mfa = true`) | `src/features/auth/require-role.ts` [C]; CI "MFA step-up…" [CI] |
| Admin entitlement | Active row in `public.user_roles` (role `admin`, `revoked_at is null`). `profiles.role` alone does **not** grant admin once `user_roles` exists. | `resolveEntitledRoles` in `src/features/auth/roles.ts` [C] |
| Admin accounts provisioned (DEV) | **3 active admin grants**: 1 e2e fixture, 1 retained `example.com` account, 1 personal-domain account with primary role *parent* (most likely the owner [A]) | DEV query [V] |
| MFA on DEV | `require_admin_mfa = false`; **0 verified factors** on all 3 admins | DEV query [V] |
| Grant / revoke | `node scripts/admin/manage-admin-role.mjs --env <env> --email <addr> --reason "<why>" [--revoke] [--apply]`. Service role only, DEV only, dry run by default. Calls `grant_admin_role` / `revoke_admin_role`, which write append-only `role_audit_events`. No authenticated or anon execute grant exists, so a user cannot promote themselves. | script + `supabase/migrations/20261126090000_multi_role_workspaces.sql` [C]; CI "privilege escalation…", "revocation…" [CI] |
| Role audit trail | `role_audit_events` (append-only, triggers deny update/delete/truncate). DEV: 50 grant, 52 revoke, 5 backfill. | [V] |
| Current localhost:3000 | Runs `next dev` from the **main checkout at 17d8be2f, 176 commits behind origin/dev**, with uncommitted edits, bound to **hosted DEV**. `/staff/sign-in` returns **404** there (it predates PR #174). | [V] |

### 2.2 How to sign in securely (no credentials in this document)

1. Run a build of **origin/dev (e464e6c3 or later)**. The current :3000 checkout lacks the staff sign-in. Either the authoritative local worktree (`.worktrees/fix-staff-signin-local`, `manual.sh start`) with Docker and local Supabase running, or a worktree bound to DEV.
2. Open `http://localhost:3000/staff/sign-in` and sign in with your owner account. Local credentials are kept in `~/.mindmosaic-dev/local-owner-admin.env`. Never paste them into chats, tickets or logs.
3. If the account holds Parent and Admin, use the workspace switcher to move to Admin.
4. **[R] Before any real approval work:** enrol an authenticator through `/staff/mfa`, then have the owner set `security_settings.require_admin_mfa = true` on DEV.
5. To grant or revoke another admin: dry-run `manage-admin-role.mjs` first, then `--apply` with a meaningful `--reason`. Never grant a student profile (the database refuses it).

---

## 3. Admin capability assessment matrix

| Capability | Status | Evidence / notes |
|---|---|---|
| Admin dashboard | **Partially implemented** | `/admin` → `AdminWorkspace` + `getAuthenticatedDevAdminData`. Shows authored, approved, awaiting and served counts for 3 families (NAPLAN & ICAS, Scholarship, AMC) and platform totals. "Flagged", writing-queue and family-report tiles are honest "unavailable" states. No Scholarship, Vihaan, Singapore or writing draft counts, no rejected counts, no per-programme readiness. [C] CI "authenticated admin loads the redesigned Admin Workspace" [CI] |
| Question bank | **Partially implemented** | `/admin/questions`: list, search and filter over all 1,601 authored questions with approval and served state (`library-query.ts`). Read-only. [C] |
| Question preview | **Fully implemented and verified** (draft banks) / **implemented, untested by E2E** (authored bank) | `/admin/review` shows the learner view, answer and explanation, with blind-first solving [CI]. `/admin/questions/[id]` shows the full record including the answer key [C]. |
| Question editing | **Not implemented** | No edit surface. Content is edited in repository files. |
| Individual approval | **Partially implemented** | `/admin/review` → `recordReviewDecision` with 5 checks, a server-bound reviewer identity and a revision hash [CI "isolated: Approve, Request revision and Reject persist…"]. Covers **only** `scholarship-y6-core` and `vihaan-scholarship-500`. `/admin/questions/[id]/approval` calls the **legacy `approveDraft`, which refuses whenever the decisions table exists (it exists on DEV)**, so that button is a dead end [C]. Authored-bank items show "approve via repository" only. |
| Bulk approval | **Not implemented** (on dev) | No multi-select or bulk action in `DraftReview`, `AdminLibraryView` or any server action on e464e6c3 [C]. **Uncommitted, unreviewed** work in `.worktrees/fix-uat-batch-001` adds `BulkReviewModal.tsx`, bulk server actions and `/admin/profile`. It is not part of this verdict. [C] |
| Individual rejection | **Partially implemented** | `reject` and `revise` with notes of 10+ characters, draft banks only [CI]. |
| Bulk rejection | **Not implemented** | [C] |
| Re-review | **Partially implemented** | Decisions are bound to content hash and revision. A changed revision shows stale findings and needs a fresh decision. Revise and reject history is append-only. [C][CI] No "resubmitted" queue view. |
| Programme management | **Not implemented** (UI) | Programme gate is source code (`PROGRAMME_PUBLICATION_MODES`, currently empty, plus scholarship/edutest always enforced). DB tables `programmes` (9 rows), `programme_offerings` (106) and `publication_gate_settings` (7) exist but **runtime never reads them**. [V][C] |
| Programme preview | **Partially implemented** | `/admin/papers` and `/admin/papers/[patternId]` show the blueprint, pool sizes and ready/short/unavailable state per paper. Read-only. [C] |
| Programme approval | **Not implemented** | |
| Bulk programme approval | **Not implemented** | |
| Programme rejection | **Not implemented** | |
| Publication | **Backend only (CLI + Git)** | `scripts/export-admin-review-approvals.mts` → `content:record-approvals` → commit JSON evidence → PR → deploy. `/admin/publication` is read-only (eligibility lookup and manifest history). [C] |
| Unpublishing | **Backend only (code)** | Withdrawal list hard-coded in `src/server/exam-bank.ts` (1 item withdrawn). Needs a code change and a deploy. [C] |
| Content archiving | **Not implemented** | No archive state anywhere in the file or DB model the runtime uses. |
| Audit history | **Partially implemented** | Role changes: `role_audit_events` [V]. Review decisions: immutable rows (`admin_draft_review_decisions_immutable` trigger) [C]. Publication: Git history plus manifests shown at `/admin/activity` [C]. No log of admin views, exports or non-decision actions. `content_audit_events` is unused (0 rows) [V]. |
| Reporting | **Partially implemented** | `/admin/analytics` and `/admin/intelligence` read DB aggregate views. Draft review has a CSV export (`BatchReadinessPanel`). No readiness export in the UI; `npm run programmes:readiness` is CLI only. `/admin/operations` is **mock data**. [C] |

---

## 4. Question bank strength report

### 4.1 Where questions live

* **Authored bank** (`publishedExamBank`, repository files): 1,601 questions. Every record carries `status: "published"` and `origin: "original_seed"`. **`status` does not mean human-approved.** Approval is a separate JSON record. [V]
* **Draft banks** (repository): Scholarship Y6 core **160** (maths 40, numerical reasoning 40, reading 35, verbal reasoning 45) plus a 12-item sample module. Vihaan Scholarship: **180** in expansion batches 01–04 plus a **20-item** retained pilot. Singapore bar-model pilot: **30** (Y3 15, Y5 15). Writing prompts: **10**. [V]
* **Database:** the `items`, `item_versions`, `authoring_questions`, `content_publications` and `content_reviews` tables are **all empty (0)** on DEV. The DB holds no question content. "Read-only DB statistics for questions" therefore come from the repository through the same loaders the server uses. [V]

### 4.2 Overall [V]

| Metric | Value |
|---|---:|
| Total authored | 1,601 |
| Human-approved (revision-bound evidence) | 130 |
| Served on a deployed build (enforce) | **129** (1 withdrawn: A-11 defect) |
| Awaiting approval: authored bank | 1,471 |
| Awaiting approval: drafts (Scholarship 160 + Vihaan ~200 + Singapore 30 + writing 10) | ~400 |
| **Awaiting approval: total** | **~1,871** |
| Rejected | **0 recorded**. No rejection record exists in files or DB. |
| Draft / archived | Drafts as above. Archived: no such state exists. |
| Missing answer key / missing explanation / missing skill tag | 0 / 0 / 0 |
| Very short explanation (<25 chars) | 8 (all NAPLAN Y3 Numeracy) |
| **Exact duplicates** (same prompt and same option set) | **5 groups, 14 items** |
| Same-stem groups (needs manual review: many are legitimate passage or spelling stems) | 17 groups, 68 items |
| Difficulty split (easy / medium / challenging) | 598 / 707 / 296 |
| Types | MC 748, number 223, reading comprehension 171, fill-blank 80, multi-select 74, dropdown 70, ordering 60, true/false 59, matching 52, short answer 39, drag-drop 10, label 6, hotspot 5, essay 4 |
| Taxonomy breadth | 81 strands, 622 topics, 1,176 skills |
| Curriculum coverage (Victorian Curriculum nodes with ≥5 served questions) | Report mode: Y3 29/54 (53.7%), Y5 47/50 (94%). **Deployed (enforce): Y3 2/54 (3.7%), Y5 0/50 (0%)** [P] |
| Questions with no programme | 0 (every question maps through `programmeIdForQuestion`) |
| Integrity problems (`content:verify-publication`) | 0 |

### 4.3 Per-programme bank [V]

Strength key: **Strong** = approved items fill at least 1 full paper and ≥3 distinct papers. **Adequate** = approved items fill 1 paper. **Weak** = approved items fill only a reduced module, or authored volume is enough but almost none is approved. **Critical** = 0 approved or 0 authored. Coverage % = approved ÷ authored. (Thresholds: see §4.4.)

| Programme | Total | Approved | Pending | Rejected | Quality issues | Coverage % | Strength |
|---|---:|---:|---:|---:|---|---:|---|
| NAPLAN Y3 Numeracy | 128 | 36 | 92 | 0 | 8 short explanations; 2 same-stem | 28.1 | **Adequate** (1 full paper) |
| NAPLAN Y5 Numeracy | 164 | 41 (40 served) | 123 | 0 | 6 exact-dup items; only 5 challenging (3%) | 25.0 | **Weak** (40/42, module only) |
| NAPLAN Y3 Reading | 97 | 0 | 97 | 0 | 3 same-stem | 0 | **Critical** |
| NAPLAN Y3 Language | 96 | 0 | 96 | 0 | 4 exact-dup items | 0 | **Critical** |
| NAPLAN Y5 Reading | 106 | 0 | 106 | 0 | only 6 challenging | 0 | **Critical** |
| NAPLAN Y5 Language | 82 | 0 | 82 | 0 | only 7 challenging | 0 | **Critical** |
| NAPLAN Writing Y3 / Y5 | 1 / 1 | 0 | 2 | 0 | marking queue not built | 0 | **Critical** |
| ICAS Y3 Numeracy | 101 | 0 | 101 | 0 | — | 0 | **Critical** (volume OK) |
| ICAS Y3 Reading | 101 | 0 | 101 | 0 | 8 same-stem | 0 | **Critical** (volume OK) |
| ICAS Y3 Language | 94 | 0 | 94 | 0 | 4 same-stem | 0 | **Critical** (volume OK) |
| ICAS Y3 Spelling | 98 | 0 | 98 | 0 | 31 same-stem (generic spelling stems) | 0 | **Critical** (volume OK) |
| ICAS Y3 Science | 99 | 0 | 99 | 0 | — | 0 | **Critical** (volume OK) |
| ICAS Y3 Digital Technologies | 98 | 0 | 98 | 0 | 2 exact-dup items | 0 | **Critical** (volume OK) |
| ICAS Y5 Numeracy | 112 | 0 | 112 | 0 | 2 exact-dup items | 0 | **Critical** |
| ICAS Y5 Reading / Language / Spelling / Dig Tech | 51 / 37 / 45 / 35 | 0 | 168 | 0 | Dig Tech: 1 topic only; 1 distinct paper each | 0 | **Critical** |
| ICAS Y5 Science | **0** | 0 | 0 | 0 | no content | — | **Critical** |
| ICAS Writing Y3 / Y5 | 1 / 1 | 0 | 2 | 0 | — | 0 | **Critical** |
| AMC Y3 | 26 | 26 | 0 | 0 | none | 100 | **Weak** (26 of 30-item paper) |
| AMC Y5 | 27 | 27 | 0 | 0 | none | 100 | **Weak** (27 of 30) |
| Scholarship Y6 (4 sections) | 160 drafts | 0 | 160 | 0 | not measured by this audit | 0 | **Critical** |
| Scholarship Y6 Written Expression | prompts in the 10 writing drafts | 0 | — | 0 | marking path not built | 0 | **Critical** |
| Vihaan Scholarship | ~200 drafts (target 500) | 0 | ~200 | 0 | not measured | 0 | **Critical** |
| Singapore Primary Maths | 30 pilot fixtures | 0 | 30 | 0 | preview allowlist only | 0 | **Critical** |
| NSW Selective, NSW OC, Vic Selective, WA ASET, Edutest | 0 | 0 | 0 | 0 | catalogue rows only | — | **Critical** (not started) |

### 4.4 Thresholds

* **Established (code):** a paper is *ready* when the gated bank fills its blueprint exactly once (`pattern-readiness.ts`, `distinctPapers ≥ 1`). Otherwise it is *short* (served as a reduced module) or *unavailable*.
* **[R] Proposed (not yet established):** Strong = ≥3 distinct full papers from approved items, ≥90% of blueprint skills with ≥5 approved items, ≥15% challenging items, 0 exact duplicates, 0 open defects. Adequate = 1–2 papers and ≥60% skill coverage. Weak = module only, or <60% skill coverage. Critical = 0 approved.

---

## 5. Programme go-live readiness

### 5.1 Method

`Readiness % = 50% × approval coverage (approved ÷ authored) + 30% × paper state under enforce (ready 100 / short 50 / unavailable 0) + 20% × quality (100 if no exact duplicates and no short explanations, otherwise 80; 100 when not measured)`.

**Critical blockers override the percentage.** A programme with zero approved items, no content, or a missing technical path cannot be "Ready to go live", whatever its score. [R: this method is proposed by this audit]

### 5.2 Report

| Programme | Current status | Question strength | Approval status | Pending items | Blockers | Readiness % | Go-live decision |
|---|---|---|---|---|---|---:|---|
| NAPLAN Y3 Numeracy | Servable (full paper, 1 distinct) | Adequate | 36/128 | 92 | Only 1 distinct paper; 8 thin explanations | 60 | **Already live** (servable) |
| NAPLAN Y5 Numeracy | Servable as 40-item module | Weak | 41/164 | 123 | Full paper needs 42; challenging-item skew | 44 | **Ready pending approval** (approve ≥2 fitting items → full paper) |
| AMC Y3 | Servable as 26-item module | Weak | 26/26 | 0 | Needs 4 more authored and approved items for a 30-item paper | 85 | **Already live** (module) / full paper: **Requires additional content** |
| AMC Y5 | Servable as 27-item module | Weak | 27/27 | 0 | Needs 3 more items | 85 | **Already live** (module) / full paper: **Requires additional content** |
| ICAS Y3 (Numeracy, English, Science, Dig Tech, Spelling, Reading/Language modules) | Not servable on deployed builds; ready in report mode | Critical (volume OK) | 0/592 | 592 | Human approval of a paper's worth per subject; 2 exact-dup items (Dig Tech) | 16–20 | **Ready pending approval** |
| ICAS Y5 (Numeracy, English, Dig Tech, Spelling, Reading/Language) | Not servable; report mode 1–2 distinct papers | Critical | 0/280 | 280 | Approval; thin topic breadth (Dig Tech 1 topic) | 16–20 | **Ready pending approval** (thin) |
| ICAS Y5 Science | No content | Critical | — | 0 | 0 authored | 0 | **Requires additional content** |
| NAPLAN Y3/Y5 Reading & Language | Not servable; short even in report mode (7–49 available) | Critical | 0/381 | 381 | Not enough blueprint-fitting items, plus approval | 16–20 | **Requires additional content** |
| NAPLAN / ICAS Writing | Deferred patterns | Critical | 0 | 4 + 10 prompts | Redacted marking queue migration not built; prompts unapproved | 0 | **Requires technical remediation** |
| Scholarship Y6 sections | Drafts; always enforce | Critical | 0/160 | 160 | Approval, then CLI export → record → PR → deploy | 10 | **Ready pending approval** |
| Scholarship Written Expression | Draft prompts | Critical | 0 | — | Marking path | 0 | **Requires technical remediation** |
| Vihaan Scholarship | Draft bank, provisional | Critical | 0/~200 | ~200 | Below 500 target; approval; pool split | 10 | **Requires additional content** |
| Singapore Primary Maths | Pilot fixtures, preview allowlist | Critical | 0/30 | 30 | Not in exam bank; Y3/Y5 only; preview gated to bound backend | 0 | **Blocked** (technical + content) |
| NSW Selective, NSW OC, Vic Selective, WA ASET, Edutest | Catalogue only | Critical | — | 0 | No content | 0 | **Requires additional content** |

**Could be published right after administrative approval (no new content needed):** ICAS Y3 (all six subject papers), ICAS Y5 Numeracy, English, Dig Tech and Spelling (thin), NAPLAN Y5 Numeracy (full paper), Scholarship Y6 sections. "Publish" still means the CLI, Git and deploy chain (§6). Approval alone does not make anything live.

---

## 6. Content approval workflow assessment

### 6.1 Actual lifecycle [C]

```
Author JSON in repo ─┬─(authored bank)──► content:review-sheet (CLI, private HTML/CSV)
                     │                    ► content:record-approvals (CLI) → content/publication-approvals/*.json
                     │                    ► commit → PR → merge → deploy → served (enforce)
                     └─(draft banks)────► /admin/review: approve / revise / reject (DB row, immutable)
                                          ► export-admin-review-approvals.mts (CLI, DEV only, re-hashes)
                                          ► same record → commit → PR → merge → deploy chain
Unpublish: edit withdrawal list in src/server/exam-bank.ts → PR → deploy.   Archive: none.
```

### 6.2 Checks

| Requirement | Result |
|---|---|
| Unapproved questions cannot reach students | **Holds on deployed builds** (`isDeployedBuild` → enforce; tests `publication-gate-deployed`, `stop-serving-ungated-seeds` pass [V]). **Does not hold on local and CI builds** (report mode serves all 1,601). Local manual testers see unapproved content. |
| Unapproved programmes cannot be published | No programme-level approval exists. The gate is per question. |
| Publish blocked when readiness unmet | Partly: short papers are downgraded to modules and unavailable ones hidden (`getPatternReadiness`). No "do not publish" programme flag. |
| Bulk actions confirm and validate | N/A: no bulk actions. |
| Partial-failure safety | CLI `record-approvals` rejects the **whole batch** on any stale hash or missing check before writing [C, README]. Safe. |
| Approval history retained | Yes: immutable DB rows, Git history, manifests. |
| Concurrent admin actions | Unique index allows one *approve* per reviewer per revision; revise and reject rows append. **No rule decides between conflicting decisions from two admins** (approve by A, reject by B). [C; how the export resolves this was not verified] |
| Rejected or archived content excluded | Rejected drafts are never exported. No archive state. Withdrawal works (1 item). |

**Gaps against the expected workflow:** no in-portal approval for the authored bank, no bulk actions, no editing or resubmission loop in the UI, no programme approval, no publish/unpublish/archive buttons, and a dead legacy approval button.

---

## 7. Security and permissions assessment

| Control | Result |
|---|---|
| Server-side role gate | `requireRole("admin")` in `src/app/admin/layout.tsx`, **re-checked** by `getAuthenticatedDevAdminData`, `AdminShellPage`, `loadAdminReviewCatalogue` and every server action. [C] |
| Layout bypass (Next partial render) | **Tested [V]:** a forged `Next-Router-State-Tree` RSC request skips the admin layout. Every data page still redirects to sign-in through its own re-check, and no sensitive marker appeared. `/admin/operations`, `/admin/analytics` and `/admin/intelligence` render without a page-level check, but show only mock data or DB views gated by `is_admin()` ("views could not be read"). → P2 hardening. |
| **Unconfigured-Supabase fail-open** | **Tested [V]:** a build with no Supabase env serves `/admin`, `/admin/questions`, `/admin/questions/<id>` (answer key, e.g. `"optionId": "bananas"`) and `/admin/publication` to an anonymous visitor (HTTP 200, "Authorized Admin"). Only `/admin/review` fails closed. No build or runtime guard stops a deployed build without Supabase env. → **P0**. |
| RLS / DB | `is_admin()` = active grant **and** MFA satisfied when the switch is on. Grant and revoke are service-role only. Decisions table: insert policy binds `reviewer_id = auth.uid()`; immutable triggers. [C]; CI `rls` job green [CI] |
| Privilege escalation | CI "a signed-in parent cannot grant, edit or read elevated-role data", "non-entitled roles never reach /admin" [CI] |
| Revocation | Revoked grant closes Admin immediately [CI]. `access_revoked_at` checked in `requireRole` [C]. |
| MFA | Implemented and tested [CI], **switched off on DEV, 0 enrolled factors** [V] → P1. |
| Preview mode | Requires `ADMIN_WORKSPACE_PREVIEW=1`, Supabase unconfigured, not hosted, and a loopback Host. Synthetic data only. [C] |
| CSP | Admin pages enforce a nonce CSP on DEV and loopback; PROD is report-only until the owner approves [C][CI]. |
| Hygiene | 37 `profiles.role = admin` vs 3 active grants (leftover fixtures). Harmless while `user_roles` exists, but the "missing table" fallback would honour them. [V] → P3 |
| Audit of admin actions | Roles and decisions: yes. Views and exports of answer keys: no log. |

---

## 8. E2E and test execution results

### 8.1 Executed in this audit (local, isolated worktree, ports 3100/3120/3121, :3000 untouched) [V]

| Run | Result |
|---|---|
| 20 admin and role unit/component test files (`admin-*`, `require-role-entitlements`, `multi-role-entitlements`, `auth-audit-hardening`, `proxy-csp-report-only`, `publication-approvals-anchor`) | **159 / 159 passed** |
| 18 publication-gate test files (`publication-gate-*`, `withdrawn-*`, `approval-*`, `pending-amc-approvals`, `stop-serving-ungated-seeds`, `writing-approval`…) | **182 / 182 passed** |
| `npm run validate:questions` | Pass (all production questions and 18 showcase fixtures valid) |
| `npm run questions:validate-ledger` | Pass (98 rows, 20 files in scope) |
| `npm run content:verify-publication` | Pass: 1,601 authored, 130 eligible, 1,471 awaiting, 0 problems; writing 10 drafts, 0 eligible |
| `npm run programmes:readiness` (report and enforce) | Ran. **Defect:** prints `gateMode 'report'` even with `MM_PUBLICATION_GATE=enforce` |
| `next build` ×2 (dummy-Supabase and no-Supabase) | Both succeeded |
| Guest E2E `e2e/admin-review-workflow.spec.ts` (no-Supabase build) | **2 / 2 passed** |
| Custom probe: forged partial-render RSC against 14 admin routes | No data leak; layout skip confirmed (§7) |
| Custom probe: anonymous access on a no-Supabase build | **Leak confirmed** (§7, P0) |
| DEV read-only count queries | Done (counts only; no names or emails printed) |

### 8.2 CI on e464e6c3 (run 46789850249) [CI]

Jobs `core`, `e2e`, `e2e-auth`, `rls`, `scholarship-drafts`: **all success**. Admin-related E2E passing: staff sign-in, guest and non-admin denial, direct-URL denial, privilege escalation, revocation, MFA step-up, dual-role switcher, workspace load, CSP on every admin page, both Scholarship banks load, 160-draft browse, 500-item bank review guards, isolated approve/revise/reject persistence, corrected-release governance labels, mobile reflow.

### 8.3 Not executed, and why

* `test:e2e:auth` and `test:rls` locally: Docker and local Supabase are down, and restarting them would disturb the owner's manual-testing stack. CI evidence above is relied on.
* Full `npm test` and `test:e2e`: not needed for scope. Only targeted suites were run.

### 8.4 Missing scenarios

Fail-closed coverage for all admin routes when Supabase is unconfigured. `/admin/questions/[id]/approval` against a DB with the decisions table (would expose the dead button). Conflicting decisions by two admins. Decision → export → record round-trip. Dashboard metric accuracy against `content:verify-publication`. Bulk actions and programme publish (features absent). Student-side proof that a newly approved item appears after deploy. **The framework (Playwright auth config, isolated DB specs, hosted fixtures) can support the full admin workflow once the features exist.**

---

## 9. Prioritised remediation backlog

Effort: S ≤1 day · M 2–5 days · L 1–3 weeks · XL >3 weeks (engineering estimates [R]).

### P0 — Critical

**P0-1 Admin portal fails open without Supabase env (answer-key exposure).**
* Current: anonymous visitors get HTTP 200 and full answer keys on `/admin/questions/<id>`; library and publication pages are open too [V].
* Expected: every `/admin` route returns 404 or redirects unless a verified admin session exists or preview mode is legitimately active.
* Impact: any misconfigured or preview deployment leaks the entire answer bank, which undermines assessment integrity.
* Solution: in `requireRole`, when `role === "admin"` and `!isSupabaseConfigured` and not preview → `notFound()`. Make `admin-library-data` and `admin-governance-data` assert access themselves. Add a startup or build assertion that a deployed build has Supabase env.
* Components: `require-role.ts`, `admin/layout.tsx`, `server/admin-*-data.ts`, `deploy-env.ts`. Effort **S**.
* Acceptance: all 14 admin routes on a no-Supabase build return non-200 with no question text; preview mode unchanged.
* Regression: extend `e2e/admin-review-workflow.spec.ts` to every admin route; unit tests for `requireRole` unconfigured; existing auth E2E.

**P0-2 92% of authored content has no human approval; zero for whole programme families.**
* Current: 130 of 1,601 approved. ICAS, NAPLAN literacy, Scholarship, Vihaan, Singapore and writing all at 0 [V].
* Expected: each launch programme has ≥1 full approved paper (established), ideally ≥3 [R].
* Impact: deployed product can serve only 4 maths offerings. Marketing must not claim others.
* Solution: a review sprint starting with ICAS Y3 (volume ready) and NAPLAN Y5 Numeracy (+2), then Scholarship. Dedupe the 14 exact-dup items first.
* Dependencies: P1-1 and P1-2 reduce effort a lot; ADR-017 rules for factory candidates. Effort **L–XL** (human review time).
* Acceptance: `content:verify-publication` shows the target per programme; `programmes:readiness` (enforce) shows `ready`.
* Regression: `validate:questions`, publication-gate suites, student E2E.

### P1 — High

| ID | Finding (current → expected) | Solution | Effort | Acceptance / regression |
|---|---|---|---|---|
| P1-1 | Authored-bank questions (1,471) cannot be approved in the portal; CLI only | Extend `admin_draft_review_decisions` and `/admin/review` to a `published-bank` bank id using the same hashes | L | Approve an authored item in the UI → export produces a valid record. Auth E2E + RLS |
| P1-2 | Portal decision ≠ publication; manual export/record/PR/deploy | Automated "publish request" job: export → record → open a PR (Git stays the source of truth), status shown in `/admin/publication` | L | Decision → PR with evidence JSON within minutes; CI verifies hashes |
| P1-3 | `/admin/questions/[id]/approval` uses legacy `approveDraft`, which refuses on DB with the decisions table (DEV) → dead button; hard-coded "Scholarship · enforce"; Vihaan ids fail on the legacy path | Point `ApprovalDecision` at `recordReviewDecision` with the 5 checks, or remove the page | S | Auth E2E on that page succeeds or the page is gone |
| P1-4 | No bulk approve or reject (draft exists uncommitted in `.worktrees/fix-uat-batch-001`: review that first) | Multi-select in Draft review and Library; confirmation dialog listing items; per-item result list; checks still per item (bulk must not bypass blind solve) | M | Bulk of N with 1 stale → N−1 recorded, 1 reported, none silently skipped |
| P1-5 | No programme approve/publish/unpublish/archive; gate is code; DB programme tables dormant | Decide one authority (recommend: keep code/Git as authority, surface a programme status page that raises PRs), or wire `publication_gate_settings` into runtime | L | Programme state visible and changeable through a reviewed path |
| P1-6 | MFA off, no admin has a factor | Owner enrols, then sets `require_admin_mfa = true` on DEV, then PROD by its own approved run | S (ops) | Admin route without aal2 → `/staff/mfa` |
| P1-7 | No question editing or resubmission loop | "Request revision" → authoring task with diff and re-review queue (editing stays in repo or factory) | L | Revised revision appears in the re-review filter with prior notes |
| P1-8 | Dashboard incomplete: 3 families only; no draft/rejected/writing counts; no per-programme readiness or blockers | Feed `programmes:readiness` + `getPatternReadiness` + decision counts into Overview | M | Overview numbers equal `content:verify-publication` and the readiness CLI |

### P2 — Medium

| ID | Finding | Solution | Effort |
|---|---|---|---|
| P2-1 | Operations/analytics/intelligence pages render without a page-level role check when the layout is skipped (data still protected) | Call `requireRole` in each page or in `requireAdminAccess` | S |
| P2-2 | `programmes:readiness` mislabels gate mode under enforce | Pass `deployedGateFallback()` to `publicationGateMode` | S |
| P2-3 | 5 exact-duplicate groups (14 items); 17 same-stem groups | Dedupe report in Library; manual review | S–M |
| P2-4 | Difficulty skew (NAPLAN Y5 Numeracy 3% challenging, Y5 Reading 6%, Y5 Language 9%); ICAS Y5 Dig Tech 1 topic | Authoring targets per blueprint | M |
| P2-5 | No conflict rule for opposing decisions by two admins | Define rule (latest wins / any reject blocks) in export and UI | S |
| P2-6 | No audit of answer-key views or exports; `content_audit_events` unused | Log admin reads of answer keys and exports | M |
| P2-7 | Local :3000 runs stale main checkout (176 commits behind, no `/staff/sign-in`, report mode) | Owner decision: move manual testing back to an origin/dev worktree | S (ops) |
| P2-8 | Unpublish needs a code edit | Withdrawal list as evidence files plus a UI request through the PR flow | M |

### P3 — Low

Thin explanations (8). Readiness and library CSV export in the UI. Stale `profiles.role = admin` on 34 accounts. Saved filters. Programme status page for Singapore, Vihaan and Selective. Local report-mode banner ("unapproved content visible").

---

## 10. Recommended implementation roadmap [R]

| Phase | Window | Scope | Exit criteria |
|---|---|---|---|
| 0 — Safety | Week 1 | P0-1, P1-3, P1-6, P2-1, P2-2, P2-7 | No admin route open without a session; MFA on for DEV; working approval button or none |
| 1 — Review at scale | Weeks 1–3 | P1-1, P1-4, P2-3, P2-5 | Every authored and draft item approvable in the portal, individually and in bulk, with conflict rule |
| 2 — Publish from portal | Weeks 3–5 | P1-2, P1-5, P2-8, P1-8 | Decision → PR → deploy tracked in `/admin/publication`; unpublish request; dashboard readiness per programme |
| 3 — Content sprint (parallel from week 1) | Weeks 1–8 | P0-2, P2-4 | ICAS Y3 ×6 and NAPLAN Y5 Numeracy ready under enforce; then Scholarship; then NAPLAN literacy content top-up |
| 4 — Editing and expansion | Weeks 6+ | P1-7, P2-6, Singapore, Selective | Revision loop; audit of sensitive reads; new programme families |

---

## 11. Direct answers

* **Can I log in as an administrator today?** Yes, with conditions. Your account holds an active admin grant on DEV, and the login works on an origin/dev build (proven in CI). The current localhost:3000 runs a stale checkout without `/staff/sign-in`, local Supabase is down, and no hosted DEV is running. Start an origin/dev build first.
* **Admin login URL?** `/staff/sign-in` (e.g. `http://localhost:3000/staff/sign-in`) → `/admin`. MFA step-up at `/staff/mfa` once enabled.
* **Approve and reject questions individually and in bulk?** Individually: **yes, only for Scholarship Y6 and Vihaan drafts** (`/admin/review`). **No** for the 1,471 main-bank questions (CLI + Git), and the question-page approval button is broken. Bulk: **no**.
* **Approve and reject programmes individually and in bulk?** **No.** Programme gating is source code.
* **How many questions await approval?** **1,471** in the authored bank, plus ~400 drafts (Scholarship 160, Vihaan ~200, Singapore 30, writing prompts 10). About **1,871** in total. 0 portal decisions have ever been recorded on DEV.
* **How strong is the bank per programme?** NAPLAN Y3 Numeracy *Adequate*. NAPLAN Y5 Numeracy, AMC Y3 and AMC Y5 *Weak*. Everything else *Critical*: ICAS has volume but 0 approvals; NAPLAN literacy lacks blueprint-fitting volume; Scholarship, Vihaan and Singapore are drafts; Selective has no content. See §4.3.
* **Which programmes are currently live?** No hosted environment could be confirmed live. On any deployed build of e464e6c3 these are servable: NAPLAN Y3 Numeracy (full), NAPLAN Y5 Numeracy (40-item module), AMC Y3 (26-item module), AMC Y5 (27-item module).
* **Which are ready to go live?** None needs only a switch. Ready **pending approval**: ICAS Y3 (6 subjects), ICAS Y5 Numeracy/English/Dig Tech/Spelling (thin), NAPLAN Y5 Numeracy full paper (+2 approvals), Scholarship Y6 sections. Each still needs the CLI → PR → deploy chain.
* **What blocks the rest?** Zero human approvals (ICAS, Scholarship, Vihaan). Too few blueprint-fitting items (NAPLAN Reading/Language Y3/Y5, AMC +3/+4, ICAS Y5 Science 0). Missing marking path (all writing). Pilot/preview-only status (Singapore). No content (Selective, Edutest). See §5.2.
* **What is missing from the Admin Portal?** Main-bank approval, bulk actions, question editing and resubmission, programme approve/publish/unpublish/archive, publish-from-portal, complete dashboard (draft, rejected, writing, readiness, blockers), sensitive-read audit log, and a real operations queue (currently mock).
* **What must be done before you can run MindMosaic yourself through the portal?** (1) Fix P0-1 and turn on MFA. (2) In-portal approval for every bank (P1-1) with bulk (P1-4) and a working question approval page (P1-3). (3) Decision → publication PR automation and a publication status view (P1-2). (4) Programme status and unpublish through the same reviewed flow (P1-5, P2-8). (5) Dashboard that matches the CLI truth (P1-8). (6) A hosted DEV environment you can reach (Vercel or Cloud Run unblocked). Until then, publishing needs an engineer running CLI and Git steps.

---

### Appendix: evidence files (`C:/tmp/mindmosaic-admin-audit-2026-12-07/`)

`stats.json.txt` (bank statistics) · `readiness-{report,enforce}.txt` · `patterns-{report,enforce}.txt` · `dev-db-counts.json`, `dev-db-config.txt` · `rsc-all2.out.txt` (partial-render probe) · `unconfigured-probe.out.txt`, `detail.html` (fail-open proof) · `unit-admin.log`, `unit-publication.log`, `validate-questions.log`, `ledger.log`, `verify-publication.log`, `e2e-guest-admin.log` · `build*.log`.

---

## 12. Count reconciliation and lifecycle statuses (added with Phase 0)

The figures quoted across this report, PR threads and earlier audits measure different things. Each has exactly one authoritative source.

| Figure | Meaning | Authoritative source | How to reproduce |
|---:|---|---|---|
| **1,601** | Questions authored in the shipped bank. `status: "published"` here only means "in the bank file", not approved. | `publishedExamBank` (repository bank modules) | bank loader count (`publishedExamBank.length`); `npm run content:approval-queue` lists the unapproved remainder |
| **130** | Revision-bound human approval records (question id + content hash + reviewer). | `content/publication-approvals/*.json` | `npm run content:verify-publication` |
| **129** | Questions a deployed build actually serves (enforce gate): the 130 approved minus 1 withdrawn after approval (A-11 defect, `man-544d2533ffb571a742b0c691`). | `getExamBank()` under `enforce` + the withdrawal list in `src/server/exam-bank.ts` | availability script / enforce-mode bank count |
| **1,471** | Authored questions with no approval record (1,601 − 130). Not served on a deployed build. | Derived: bank minus approvals | — |
| **~400** | Draft items outside the shipped bank: Scholarship Y6 160 + Vihaan 200 (180 batches + 20 pilot) + Singapore 30 + writing prompts 10. | Draft JSON files under `content/` | draft validators |
| **~360** | Drafts the Admin portal can record decisions for today: the two review banks only (Scholarship Y6 160 + Vihaan 200). Singapore and writing prompts have no portal path. | `REVIEW_BANK_IDS` in `src/features/admin-review/contracts.ts` | `/admin/review` bank selector |
| **0** | Review decisions recorded on DEV. | `admin_draft_review_decisions` (DEV, read-only count) | `select count(*)` |

**Overlaps.** 129 ⊂ 130 ⊂ 1,601. The ~360 reviewable drafts are a subset of the ~400 drafts, and **no draft is part of the 1,601**: a draft joins the shipped bank only after approval, export and a deploy. A DB decision does not change any count above until it is exported to `content/publication-approvals/` and deployed.

### Lifecycle statuses (proposed canonical vocabulary)

| Status | Definition | Where it is true today |
|---|---|---|
| `draft` | Authored, in a draft file, not in the shipped bank | draft JSON |
| `in_review` | A reviewer has opened it; no decision yet | not tracked |
| `revision_requested` | Latest decision for this content hash is "request revision" | `admin_draft_review_decisions` |
| `rejected` | Latest decision for this content hash is "reject" | `admin_draft_review_decisions` |
| `approved` | Human approval bound to this exact content hash | DB decision (drafts) or `content/publication-approvals` |
| `published` | Approved **and** recorded as publication evidence **and** deployed, so enforce serves it | `getExamBank()` under enforce |
| `withdrawn` | Was published; removed from serving without deleting evidence | withdrawal list |
| `stale` | Approved, but the content hash has changed since; needs a new decision | detected by hash mismatch |

**Approval is not publication.** Approval is a reviewer's decision about one revision. Publication is a deploy that makes it visible to students. The Phase 0 change makes the single-question approval page say so explicitly.
