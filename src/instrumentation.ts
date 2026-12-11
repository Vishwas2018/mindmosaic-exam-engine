/**
 * Runs once when a server instance starts (Next.js instrumentation hook).
 *
 * Startup guard: a deployed or hosted build without Supabase authentication configured refuses to start, rather
 * than serving users in guest-only mode. Local and CI runs are unaffected. See src/lib/security/deploy-config-guard.ts.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { deployedAuthConfigProblem } = await import("@/lib/security/deploy-config-guard");
  const { isSupabaseConfigured } = await import("@/lib/supabase/config");
  const problem = deployedAuthConfigProblem(process.env, isSupabaseConfigured, "runtime");
  if (problem) {
    console.error(`[startup-guard] ${problem}`);
    // Next only reports a throwing hook as a 500 on each request while the process keeps listening; exiting makes the
    // platform see a failed start (Cloud Run keeps the previous revision, a container restarts and stays unhealthy).
    process.exit(1);
  }
}
