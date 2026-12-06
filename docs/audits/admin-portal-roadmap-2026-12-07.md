# Admin Portal roadmap: Phases 1–5 (design for review)

| | |
|---|---|
| Status | **Design only. Not approved. Do not implement until the owner approves each phase.** |
| Date | 2026-12-07 |
| Baseline | `origin/dev` e464e6c3 + Phase 0 PR #177 (fail-closed admin, working single-question approval, MFA fixes) |
| Inputs | `docs/audits/admin-portal-content-readiness-2026-12-07.md` (findings P0–P3, §12 reconciliation) |
| Goal | The owner runs MindMosaic content operations from a secure Admin Portal: no CLI scripts, manual DB updates or Git edits for routine work. |

## 1. Architecture decision: where does content truth live?

Today:
* The shipped bank and its approval evidence live in **Git**.
* Draft review decisions live in the **DB** (`admin_draft_review_decisions`).
* A human bridges the two with CLI scripts:
  1. `export-admin-review-approvals.mts`
  2. `content:record-approvals`
  3. PR
  4. deploy

| Option | Summary | For | Against |
|---|---|---|---|
| **A. Git stays the source of truth; the portal drives Git** | Portal decisions are recorded in the DB. A server-side *publication service* turns approved decisions into a PR against `dev` (evidence JSON plus bank changes). CI verifies it, the owner merges, and a deploy publishes. | Keeps today's fail-closed gate, review trail and CI checks. Every publication is a reviewable diff. No new runtime dependency for serving. | Publishing waits for CI and a deploy (minutes, not seconds). Needs a GitHub App token scoped to one repo and branch. |
| B. DB becomes the source of truth | The bank, approvals and publication state move into `items` / `item_versions` / `content_publications`. Serving reads the DB. | Instant publish and unpublish; no Git step. | Large migration of 1,601 + ~400 items. Serving now depends on DB availability. Weakens the "evidence in the repo" audit trail. RLS on answer keys becomes critical-path. Contradicts the current fail-closed publication design. |
| C. Hybrid | Drafts and decisions in the DB; the published bank in Git (Option A). Unpublish is an immediate DB-backed **withdrawal overlay** that serving checks, followed by a Git PR to make it permanent. | Fast emergency withdrawal; audit trail stays in Git. | Two places to read at serve time (overlay plus bank). |

**Recommendation: C.**
* Option A covers publishing.
* Add a DB withdrawal overlay only for emergency unpublish.
* The overlay can only *remove* items from serving, never add them, so a DB outage or compromise cannot publish content.

## 2. Phases

### Phase 1: Unified question bank management
* **Scope**
  * One library at `/admin/questions` covering authored (1,601), draft (~400) and approved items, with the §12 lifecycle status per item.
  * Filters: programme, year, subject, status, defect flags.
  * Individual decisions for **every** item: today only 2 draft banks are reviewable in the portal; the shipped bank and the Singapore and writing drafts are not.
  * **Bulk review.** Reuse the uncommitted `fix-uat-batch-001` work (`recordBulkReviewDecisions`, `BulkReviewModal`, per-item results), with these fixes first:
    * per-item evidence must be server-verified, not client-asserted;
    * `/admin/profile` must call `requireAdminPage`;
    * inserts must be atomic or idempotent;
    * rebase onto Phase 0, which conflicts with `actions.ts` and `review/page.tsx`.
  * Conflict rule: one reviewer cannot be the second approver of their own item; the latest decision per content hash wins.
* **Dependencies**
  * Phase 0 merged.
  * A migration extending `admin_draft_review_decisions` (or a sibling table) to shipped-bank item ids. Needs DEV migration approval.
* **Risks**
  * Bulk approval erodes review quality. Mitigations: cap of 25 per batch; each item must have been opened in the session; server-recorded `viewed_at`.
  * Second-reviewer availability: A-0 is blocked on a second human.
* **Acceptance**
  * Every item shows a correct status that reconciles to §12 counts in a test.
  * Approve, revise and reject persist for each bank on DEV with isolated fixtures.
  * A bulk batch of 25 gives per-item results; a stale hash is refused per item.
  * RLS tests show non-admins read 0 decision rows.

### Phase 2: Programme management and publication from the portal
* **Scope**
  * `/admin/programmes`: per programme, the gate mode (report/enforce, read-only display), counts and blueprint coverage.
  * **Publication service** (Option A): "Prepare publication" builds a PR to `dev` containing the evidence JSON for approved decisions. The portal tracks PR → CI → merge → deploy.
  * Emergency **withdraw** (Option C overlay) with a reason, audit event and follow-up PR.
  * Enabling a programme remains an explicit owner action and is never automatic.
* **Dependencies**
  * Phase 1.
  * A GitHub App (or fine-grained token) limited to opening PRs on this repo, stored server-side only.
  * Owner approval for the app.
* **Risks**
  * Token leakage. Mitigations: server-only use, least scope, rotation documented.
  * Overlay misuse. Mitigation: overlay rows can only remove, never add.
* **Acceptance**
  * An approved DEV fixture item appears in a generated PR whose `content:verify-publication` passes in CI.
  * A withdrawn item stops being served within one request cycle.
  * No path publishes without a merged PR.

### Phase 3: Dashboard and readiness
* **Scope**
  * The `/admin` overview shows real counts only: no mock data, and `getMockBackgroundJobs` is removed or labelled.
  * Per-programme readiness score: approved coverage vs blueprint per strand and year, defects open, and stale approvals.
  * Each number links to the filtered library.
* **Dependencies**
  * Phases 1 and 2 data.
* **Risks**
  * A misleading score. Mitigation: show the formula and raw counts beside every score.
* **Acceptance**
  * Dashboard numbers equal the §12 reproduction commands in an automated test.
  * Zero mock sources reachable from operational pages.

### Phase 4: Content quality intelligence
* **Scope**
  * Surface the existing validators in the portal per item: answer-key check, short explanations, duplicates or collapsed prompts, renderer defects.
  * Student-outcome signals (item difficulty, discrimination) once there is enough volume.
  * Revision loop: "request revision" creates a tracked task, and the new hash re-enters review.
* **Dependencies**
  * Phase 1.
  * Enough attempt data for the outcome signals.
* **Risks**
  * Signals on small samples. Mitigation: minimum-n thresholds, shown explicitly.
* **Acceptance**
  * Every validator finding is visible on its item.
  * A revised item invalidates its old approval (becomes `stale`).

### Phase 5: E2E automation
* **Scope**
  * Authenticated E2E coverage of every admin route for an admin with MFA (aal2), a non-admin and an anonymous user.
  * Full review → publication-PR flow on an isolated local stack.
  * MFA enrol, verify and reset.
  * Run in CI on every PR touching `src/app/admin`, `src/features/admin*` or `src/features/auth`.
* **Dependencies**
  * Phases 1–3 UI stable.
  * A CI Supabase stack (exists).
* **Risks**
  * Flake on Windows hosts (known socket stalls). Mitigation: run in Linux CI.
* **Acceptance**
  * The admin route list is generated from the filesystem, so a new route without a test fails CI.
  * MFA flows pass using test TOTP secrets that are never logged.

## 3. Cross-cutting rules (all phases)
* Production stays untouched until a separate owner-approved release.
* No automatic programme enablement.
* Every write is server-side, role-checked on the page/action itself (not just the layout) and audit-logged.
* Every count shown reconciles to one authoritative source (§12).
* Each phase ships as its own branch and PR to `dev`, with the full pre-commit gate.

## 4. Open owner decisions
1. Approve the architecture (recommended: C).
2. Second-reviewer policy: is a single owner approval acceptable for DEV/beta?
3. GitHub App for the publication service: yes or no, and what scope.
4. Bulk-review batch cap and evidence rule.
5. MFA: enrol, then run `admin-mfa.mjs require-on` on DEV and local; revoke fixture admin grants first.
