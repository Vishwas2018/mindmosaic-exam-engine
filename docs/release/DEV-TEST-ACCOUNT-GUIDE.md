# DEV test account guide

All accounts are on Supabase **DEV** `mfglzabnayacssgertat`. **No credential is in this repository.** Values live only in the local files below, which are restricted to the owner's Windows user.

| User type | Account | Credentials file (local) | Status |
|---|---|---|---|
| Parent (manual family) | `mm-manual-parent@example.com` / `mm-manual-beta-parent@example.com` | `C:\tmp\manual-family\manual-family.env` (`MANUAL_PARENT_EMAIL`, `MANUAL_PARENT_PASSWORD`, `MANUAL_PIN_1/2`) | exist; 4 linked children in total |
| Student | children of the manual family (Maya Y3, Leo Y5) | login code on the parent's Children page; PINs in the same file (or reset a PIN from the parent's Children page) | exist |
| Teacher | `mm-manual-teacher@example.com` | `C:\Users\vishw\.mindmosaic-dev\manual-accounts.env` (`TEACHER_*`) | **created 2026-11-29**; class "Manual Test Class" with the 4 manual children rostered |
| Admin | `mm-qa-admin@example.com` (QA admin) | `C:\tmp\mm-dev-secrets\qa-accounts.json` | retained Admin entitlement |
| Dual-role Parent/Admin + Release Tester | the owner's Release Tester account (personal Gmail, Parent profile + Admin entitlement) | owner-held; never stored by engineering | retained Admin entitlement; use it for workspace switching and UAT |
| Restricted (negative access) | `mm-manual-restricted@example.com`: Parent, no children, no subscription, no Admin | `C:\Users\vishw\.mindmosaic-dev\manual-accounts.env` (`RESTRICTED_*`) | **created 2026-11-29** |
| Vihaan pilot | owner-held pilot student + parent (`VISHAAN_SCHOLARSHIP_PREP_ALLOWED_USER_IDS`, 2 ids) | owner-held | allow-listed on Cloud Run as on Vercel |
| Edge-gate access key | n/a | `C:\Users\vishw\.mindmosaic-dev\mm-dev-edge-gate-secret.env` (`EDGE_GATE_SECRET`) | active |

## Admin entitlement integrity (DEV, read-only check on 2026-11-29)

- Active `user_roles` rows with role `admin` and `revoked_at IS NULL`: **3**. These are `mmfw-beta-admin@e2e.mindmosaic.local` (multi-role fixture, retained), `mm-qa-admin@example.com`, and the owner's Release Tester account.
- Active synthetic-fixture (`mm-accept-*`) Admin entitlements: **0** (no orphans).
- The accounts created in this pass hold **no** Admin entitlement, so the count stays at 3.

## Protection from automated cleanup

- `scripts/hosted-acceptance/cleanup.mjs` and the global teardown select only `mm-accept-<runId>-*` identities. `mm-manual-*`, `mm-qa-*`, `mmfw-*` and real addresses never match.
- `fixture-admin-reconcile.ts` revokes only orphaned `mm-accept-*` Admin entitlements and never touches the 3 retained ones.
- `m-manual-test-family.spec.ts` refuses to change an existing manual parent's password unless `MANUAL_ALLOW_PASSWORD_RESET=1`.

## Housekeeping note

About 280 historical `mm-accept-*` auth users remain on DEV from earlier hosted runs. Earlier rounds had a "no account deletion" constraint, so they were never removed. They hold no Admin rights, but they inflate user lists. Deleting them is an owner decision.
