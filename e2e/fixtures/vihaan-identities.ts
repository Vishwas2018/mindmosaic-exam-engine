/**
 * Fixed identities for the Vihaan Scholarship Prep journey spec (e2e/auth/vihaan-scholarship-prep.spec.ts).
 *
 * Vihaan Scholarship Prep is gated by an account allowlist read when the server starts
 * (VISHAAN_SCHOLARSHIP_PREP_ALLOWED_USER_IDS), so these accounts have FIXED auth user ids that
 * playwright.auth.config.ts can allowlist before the app boots. They are separate from the shared
 * fixtures in ./identities.ts so allowlisting them changes nothing for any other spec.
 *
 * Both emails sit inside the reserved fixture namespaces that ./cleanup.ts deletes
 * (`@e2e.mindmosaic.local`, `childcode+e2stud…@students.mindmosaic.internal`). Constants only: this
 * file is imported by the Playwright config and must not pull in a Supabase client.
 */
import { FIXTURE_EMAIL_DOMAIN, studentAliasEmail } from "./identities";

export const VIHAAN_E2E_STUDENT = {
  id: "e2e0f1a0-0000-4000-8000-00000000a001",
  loginCode: "E2STUDVH",
  email: studentAliasEmail("E2STUDVH"),
  displayName: "Vihaan Pilot Fixture",
} as const;

export const VIHAAN_E2E_PARENT = {
  id: "e2e0f1a0-0000-4000-8000-00000000a002",
  email: `vihaan-pilot-parent@${FIXTURE_EMAIL_DOMAIN}`,
  displayName: "Vihaan Pilot Parent Fixture",
} as const;

/** The allowlist value the auth suite's server starts with: the student and the linked parent. */
export const VIHAAN_E2E_ALLOWLIST = `${VIHAAN_E2E_STUDENT.id},${VIHAAN_E2E_PARENT.id}`;
