import "server-only";

import { isAdminPreviewEnabled } from "@/features/admin/preview-mode";
import { requireRole } from "@/features/auth/require-role";

/**
 * Page-level Admin gate. Every page under src/app/admin calls this first, before it reads any data.
 *
 * The admin layout also runs requireRole("admin"), but a layout is not a security boundary on its own: Next renders
 * layouts and pages separately, and a client-side (RSC) navigation request re-renders only the segments that changed,
 * so a shared layout is skipped. This was verified against a production build in the 2026-12-07 admin audit. Each
 * page therefore checks for itself.
 *
 * Outcomes: the loopback-only synthetic preview passes; a missing Supabase configuration is a 404 (requireRole fails
 * closed for admin); a guest goes to sign-in; a non-admin goes to their own workspace; an admin without the required
 * MFA level goes to /staff/mfa.
 */
export async function requireAdminPage(nextPath: string): Promise<void> {
  if (await isAdminPreviewEnabled()) return;
  await requireRole("admin", nextPath);
}
