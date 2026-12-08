/**
 * Idempotently creates the fixed-id Vihaan fixture student and parent (./vihaan-identities.ts) and links
 * them. Called from the Vihaan spec's beforeAll rather than the shared seed, so no other spec's fixture
 * set changes. Local Supabase only (createAdminClient enforces the environment guard).
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { e2eEnv } from "./env";
import { createAdminClient } from "./supabase-admin";
import { VIHAAN_E2E_PARENT, VIHAAN_E2E_STUDENT } from "./vihaan-identities";

async function ensureUserWithId(
  admin: SupabaseClient,
  user: { id: string; email: string; displayName: string },
  password: string,
  role: "student" | "parent",
): Promise<void> {
  const existing = await admin.auth.admin.getUserById(user.id);
  if (existing.data.user) return;
  const { error } = await admin.auth.admin.createUser({
    id: user.id,
    email: user.email,
    password,
    email_confirm: true,
    user_metadata: { display_name: user.displayName, role },
  });
  if (error) throw new Error(`Failed to create Vihaan fixture ${user.email}: ${error.message}`);
}

export async function ensureVihaanFixture(): Promise<void> {
  const admin = createAdminClient();
  await ensureUserWithId(admin, VIHAAN_E2E_PARENT, e2eEnv.fixturePassword, "parent");
  await ensureUserWithId(admin, VIHAAN_E2E_STUDENT, e2eEnv.fixturePin, "student");

  const link = await admin
    .from("parent_children")
    .upsert(
      { parent_id: VIHAAN_E2E_PARENT.id, child_id: VIHAAN_E2E_STUDENT.id },
      { onConflict: "parent_id,child_id" },
    );
  if (link.error) throw new Error(`Failed to link Vihaan fixture parent and child: ${link.error.message}`);

  const profile = await admin
    .from("profiles")
    .update({
      onboarding_completed_at: new Date().toISOString(),
      diagnostic_completed_at: new Date().toISOString(),
      weekly_goal_minutes: 60,
    })
    .eq("id", VIHAAN_E2E_STUDENT.id);
  if (profile.error) throw new Error(`Failed to prepare Vihaan fixture profile: ${profile.error.message}`);
}

/**
 * Removes the fixture student's earlier daily-session attempts, so each run starts today's session from
 * the beginning rather than resuming a run from earlier today. Touches only the fixed-id fixture.
 */
export async function resetVihaanDailySessions(): Promise<void> {
  const admin = createAdminClient();
  const sessions = await admin
    .from("exam_sessions")
    .select("id")
    // Every session of the fixture student (never a real account), so earlier specs' practice answers cannot
    // change which subject today's plan focuses on.
    .eq("student_id", VIHAAN_E2E_STUDENT.id);
  if (sessions.error) throw new Error(`Failed to list Vihaan fixture daily sessions: ${sessions.error.message}`);
  const ids = (sessions.data ?? []).map((row) => row.id as string);
  if (ids.length === 0) return;
  const attempts = await admin.from("exam_attempts").delete().in("session_id", ids);
  if (attempts.error) throw new Error(`Failed to clear Vihaan fixture daily attempts: ${attempts.error.message}`);
  const writing = await admin.from("writing_attempts").delete().eq("student_id", VIHAAN_E2E_STUDENT.id);
  if (writing.error) throw new Error(`Failed to clear Vihaan fixture writing attempts: ${writing.error.message}`);
  const removed = await admin.from("exam_sessions").delete().in("id", ids);
  if (removed.error) throw new Error(`Failed to clear Vihaan fixture daily sessions: ${removed.error.message}`);
}
