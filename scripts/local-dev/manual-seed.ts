/**
 * LOCAL manual-testing extra, run after `npm run e2e:seed` by scripts/local-dev/setup.sh.
 *
 * Adds a dedicated subscribed student, E2SUBS01 (fixture PIN), linked to the paid `household-active-premium`
 * fixture, so a manual tester can sit a full-bank assessment as a child of a paying household. (The other fixture
 * students inherit their parents' 7-day trial, which starts when setup.sh seeds them.)
 *
 * Local stack only: refuses any Supabase URL that is not 127.0.0.1 / localhost. Idempotent.
 * The E2E suites do not need this and should run on a `setup.sh --e2e` reset.
 */
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const pin = process.env.E2E_FIXTURE_STUDENT_PIN ?? "";

const host = (() => {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
})();
if (host !== "127.0.0.1" && host !== "localhost") {
  throw new Error("manual-seed runs against the local Supabase stack only.");
}
if (!serviceKey || !/^\d{6}$/.test(pin)) throw new Error("Local service key or fixture PIN missing (.env.e2e.local).");

const PAID_PARENT = "household-active-premium@e2e.mindmosaic.local";
const SUBSCRIBED_STUDENT = { code: "E2SUBS01", name: "Student Subscribed" };

const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

async function userIdByEmail(email: string): Promise<string | null> {
  const { data, error } = await admin.auth.admin.listUsers({ page: 1, perPage: 500 });
  if (error) throw error;
  return data.users.find((u) => u.email === email)?.id ?? null;
}

async function main(): Promise<void> {
  const parentId = await userIdByEmail(PAID_PARENT);
  if (!parentId) throw new Error(`${PAID_PARENT} not found; run npm run e2e:seed first.`);

  const email = `childcode+${SUBSCRIBED_STUDENT.code.toLowerCase()}@students.mindmosaic.internal`;
  let studentId = await userIdByEmail(email);
  if (!studentId) {
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password: pin,
      email_confirm: true,
      user_metadata: { display_name: SUBSCRIBED_STUDENT.name, role: "student" },
    });
    if (error || !data.user) throw new Error(`Could not create ${SUBSCRIBED_STUDENT.code}: ${error?.message}`);
    studentId = data.user.id;
  }
  const { error: linkError } = await admin
    .from("parent_children")
    .upsert({ parent_id: parentId, child_id: studentId }, { onConflict: "parent_id,child_id" });
  if (linkError) throw new Error(`Link failed: ${linkError.message}`);
  const { error: profileError } = await admin
    .from("profiles")
    .update({
      onboarding_completed_at: new Date().toISOString(),
      diagnostic_completed_at: new Date().toISOString(),
      interests: ["Mathematics", "Reading"],
      weekly_goal_minutes: 60,
    })
    .eq("id", studentId);
  if (profileError) throw new Error(`Profile update failed: ${profileError.message}`);

  console.log(`Manual extra: ${SUBSCRIBED_STUDENT.code} linked to the paid household.`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
